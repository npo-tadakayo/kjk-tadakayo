// admin/js/assignee-picker.js — 担当営業を「打って絞り込んで選ぶ」部品（案件一覧と案件の画面で共通・2026-12-20）
//
// 使い方:
//   ・ボタンに data-assignee-picker を付ける（一覧は assigneePickerButtonHtml、案件の画面は html に直接書く）。
//   ・attachAssigneePicker(root, { getContext(btn) → { choices, currentId }, onChoose(btn, id) → Promise }) で結ぶ。
//       choices は people-pick.js の peopleChoices(users, PURPOSE.ASSIGNEE, …) の結果（候補の決まりはそこだけ）。
//       先頭の「未割当」はこの部品が足す。保存は assignee-save.js（onChoose の中で呼ぶ）。
//       外せない人（振り分けた人・2026-12-21）は getContext に noUnassigned: true を返すと「未割当」を足さない。
//       label（既定「担当営業」）は窓の読み上げの名前（「振り分けた人を探す」など）。
//   ・探せるのは名前と、メールアドレスの @ の前（ローマ字）。全角・半角・大文字小文字のゆれは search-rules.js が吸収する。
// 絞り込みの決まり（filterAssignees）は DOM に依存しない（node で読める・scripts/test-assignee-picker.mjs）。
import { esc } from "./html-escape.js";
import { matchesSearch } from "./search-rules.js";

export const UNASSIGNED_ROW = Object.freeze({ id: "", name: "未割当" });

/** メールアドレスの @ の前（ローマ字で探すための部分）。メールでなければ空 */
export function emailLocalPart(id) {
  const s = String(id == null ? "" : id);
  const i = s.indexOf("@");
  return i > 0 ? s.slice(0, i) : "";
}

/** 先頭に「未割当」を足した並び（候補の並びは変えない）。omit が true なら足さない（外せない人を選ぶとき・2026-12-21） */
export function withUnassigned(choices, omit = false) {
  const list = Array.isArray(choices) ? choices : [];
  return omit ? [...list] : [UNASSIGNED_ROW, ...list];
}

/**
 * 打った言葉で候補を絞る。choices は {id, name, …} の並び（先頭の「未割当」を含んでよい＝id が空の行）。
 *   ・言葉が空なら全部。並びは変えない（自分→名前順のまま・「未割当」は先頭のまま）
 *   ・名前とメールの @ の前のどちらかに、スペースで区切った言葉が全部当たれば残す
 *   ・「未割当」の行は、言葉が空のときと「未割当」に当たるときだけ出す（打ったのに先頭が「未割当」になって Enter で誤って外れないように）
 */
export function filterAssignees(choices, query) {
  const list = Array.isArray(choices) ? choices : [];
  return list.filter((c) => matchesSearch([c.name, emailLocalPart(c.id)], query));
}

/** 一覧のセルに出すボタンの HTML。label は表示名（呼ぶ側で assigneeLabel を通す） */
export function assigneePickerButtonHtml(caseId, label, currentId) {
  return `<button type="button" class="assignee-picker-btn" data-assignee-picker data-case-id="${esc(caseId)}" data-current-id="${esc(currentId || "")}" aria-label="担当営業: ${esc(label)}（押すと選び直せます）"`
    + ` aria-haspopup="listbox" aria-expanded="false" data-viewer-lock>`
    + `<span class="assignee-picker-label">${esc(label)}</span><span class="assignee-picker-caret" aria-hidden="true">▾</span></button>`;
}

/** 既にあるボタンの表示を直す（案件の画面用） */
export function setAssigneePickerButton(btn, label, currentId) {
  if (!btn) return;
  btn.dataset.currentId = currentId || "";
  let l = btn.querySelector(".assignee-picker-label");
  if (!l) {
    btn.textContent = "";
    l = document.createElement("span"); l.className = "assignee-picker-label";
    const c = document.createElement("span"); c.className = "assignee-picker-caret"; c.setAttribute("aria-hidden", "true"); c.textContent = "▾";
    btn.append(l, c);
  }
  l.textContent = label;
}

// ===== ここから画面（ポップアップ）。同時に開くのは1つだけ =====
let seq = 0;
let cur = null; // { btn, pop, input, list, rows, active, currentId, cleanup }

function closePicker(returnFocus) {
  if (!cur) return;
  const { btn, pop, cleanup } = cur;
  cur = null;
  cleanup();
  pop.remove();
  if (btn && btn.isConnected) {
    btn.setAttribute("aria-expanded", "false");
    btn.removeAttribute("aria-controls");
    if (returnFocus) btn.focus();
  }
}

function placePopover(btn, pop) {
  const r = btn.getBoundingClientRect();
  const vw = document.documentElement.clientWidth, vh = window.innerHeight;
  const width = Math.min(Math.max(r.width, 280), vw - 16);
  pop.style.width = `${width}px`;
  let left = Math.min(Math.max(8, r.left), vw - width - 8);
  pop.style.left = `${left}px`;
  const h = pop.offsetHeight;
  const below = vh - r.bottom - 8, above = r.top - 8;
  // 下に収まらず、上のほうが広ければ上に出す
  if (h > below && above > below) {
    pop.style.top = `${Math.max(8, r.top - h - 4)}px`;
  } else {
    pop.style.top = `${Math.min(r.bottom + 4, Math.max(8, vh - h - 8))}px`;
  }
}

function renderRows(state) {
  const { list, input } = state;
  list.textContent = "";
  if (!state.rows.length) {
    const empty = document.createElement("li");
    empty.className = "assignee-picker-empty"; empty.setAttribute("role", "presentation");
    empty.textContent = "該当する人がいません";
    list.appendChild(empty);
    input.removeAttribute("aria-activedescendant");
    return;
  }
  state.rows.forEach((c, i) => {
    const li = document.createElement("li");
    li.id = `${state.uid}-opt-${i}`;
    li.className = "assignee-picker-opt"; li.setAttribute("role", "option");
    li.setAttribute("aria-selected", c.id === state.currentId ? "true" : "false");
    li.dataset.idx = String(i);
    li.textContent = c.name;
    if (i === state.active) li.classList.add("is-active");
    if (c.id === state.currentId) li.classList.add("is-current");
    list.appendChild(li);
  });
  input.setAttribute("aria-activedescendant", `${state.uid}-opt-${state.active}`);
}

function setActive(state, i) {
  if (!state.rows.length) return;
  state.active = (i + state.rows.length) % state.rows.length;
  state.list.querySelectorAll(".assignee-picker-opt").forEach((el, k) => el.classList.toggle("is-active", k === state.active));
  const el = state.list.children[state.active];
  state.input.setAttribute("aria-activedescendant", el.id);
  if (el.scrollIntoView) el.scrollIntoView({ block: "nearest" });
}

function openPicker(btn, ctx, choose) {
  closePicker(false);
  const all = withUnassigned(ctx.choices, !!ctx.noUnassigned);
  const what = ctx.label || "担当営業";
  const uid = `assignee-picker-${++seq}`;
  const pop = document.createElement("div");
  pop.className = "assignee-picker-pop"; pop.id = uid;
  const input = document.createElement("input");
  input.type = "text"; input.className = "assignee-picker-input"; input.autocomplete = "off";
  input.placeholder = "名前・ローマ字で探す";
  input.setAttribute("role", "combobox"); input.setAttribute("aria-label", `${what}を探す`);
  input.setAttribute("aria-expanded", "true"); input.setAttribute("aria-controls", `${uid}-list`);
  input.setAttribute("aria-autocomplete", "list");
  const list = document.createElement("ul");
  list.id = `${uid}-list`; list.className = "assignee-picker-list"; list.setAttribute("role", "listbox");
  list.setAttribute("aria-label", `${what}の候補`);
  pop.append(input, list);
  document.body.appendChild(pop);

  const state = { btn, pop, input, list, uid, rows: all, active: 0, currentId: ctx.currentId || "" };
  // 一覧が描き直されてボタンが消えたら、窓も閉じる（左上へ飛ばない・レビュー小4）
  const refresh = () => { if (!btn.isConnected) { closePicker(false); return; } state.rows = filterAssignees(all, input.value); state.active = 0; renderRows(state); placePopover(btn, pop); };

  const onInput = () => refresh();
  const onKey = (e) => {
    // 日本語の変換中の Enter・矢印は変換に使う。Safari は変換を決める Enter の前に変換を終えるので keyCode 229 も見る（レビュー重2）
    if (e.isComposing || e.keyCode === 229) return;
    if (e.key === "ArrowDown") { e.preventDefault(); setActive(state, state.active + 1); }
    else if (e.key === "ArrowUp") { e.preventDefault(); setActive(state, state.active - 1); }
    else if (e.key === "Enter") { e.preventDefault(); e.stopPropagation(); const c = state.rows[state.active]; if (c) choose(btn, c.id, state.currentId); }
    else if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); closePicker(true); }
    else if (e.key === "Tab") { closePicker(true); }
  };
  const onListDown = (e) => { e.preventDefault(); }; // 入力欄から焦点を外さない
  const onListClick = (e) => {
    const li = e.target.closest(".assignee-picker-opt"); if (!li) return;
    const c = state.rows[Number(li.dataset.idx)]; if (c) choose(btn, c.id, state.currentId);
  };
  const onListMove = (e) => {
    const li = e.target.closest(".assignee-picker-opt"); if (!li) return;
    const i = Number(li.dataset.idx);
    if (i !== state.active) setActive(state, i);
  };
  const onDocDown = (e) => { if (!pop.contains(e.target) && !btn.contains(e.target)) closePicker(false); };
  // 画面や表が送られたら、閉じずにボタンの位置へ付け直す（開いた直後の焦点の移動などで閉じてしまわないように）。
  // ボタンが消えたとき・見えなくなったときだけ閉じる。ポップアップの中の送りでは何もしない
  const onScroll = (e) => {
    if (pop.contains(e.target)) return;
    if (!btn.isConnected) { closePicker(false); return; }
    const r = btn.getBoundingClientRect();
    if (r.bottom < 0 || r.top > window.innerHeight) { closePicker(false); return; }
    placePopover(btn, pop);
  };
  const onResize = () => closePicker(false);

  input.addEventListener("input", onInput);
  input.addEventListener("keydown", onKey);
  list.addEventListener("mousedown", onListDown);
  list.addEventListener("click", onListClick);
  list.addEventListener("mousemove", onListMove);
  document.addEventListener("mousedown", onDocDown, true);
  document.addEventListener("touchstart", onDocDown, true);
  window.addEventListener("scroll", onScroll, true);
  window.addEventListener("resize", onResize);
  state.cleanup = () => {
    document.removeEventListener("mousedown", onDocDown, true);
    document.removeEventListener("touchstart", onDocDown, true);
    window.removeEventListener("scroll", onScroll, true);
    window.removeEventListener("resize", onResize);
  };

  cur = state;
  btn.setAttribute("aria-expanded", "true");
  btn.setAttribute("aria-controls", uid);
  renderRows(state);
  placePopover(btn, pop);
  // いまの人の行を見える位置に（先頭の行が既定の選びなので、動かすのは見えるようにするだけ）
  input.focus({ preventScroll: true });
}

/**
 * root の中の [data-assignee-picker] ボタンを、このポップアップで開くようにする（イベントは root で受ける＝あとから描かれたボタンにも効く）。
 *   getContext(btn) → { choices, currentId, noUnassigned?, label? }（なければ null で何もしない）
 *   onChoose(btn, id) → Promise。保存と知らせは呼ぶ側。失敗は投げる（部品は握りつぶさず、ボタンを元に戻すだけ）
 */
export function attachAssigneePicker(root, { getContext, onChoose }) {
  const choose = async (btn, id, currentId) => {
    closePicker(true);
    if (!btn.isConnected) return; // 描き直しで消えたボタンからは保存しない（選び直してもらう・レビュー小4）
    if ((id || "") === (currentId || "")) return; // 変わらないときは何も保存しない
    btn.disabled = true;
    try { await onChoose(btn, id || ""); }
    finally { if (btn.isConnected) btn.disabled = false; }
  };
  const open = (btn) => {
    if (btn.disabled) return;
    if (cur && cur.btn === btn) { closePicker(true); return; }
    const ctx = getContext(btn);
    if (ctx) openPicker(btn, ctx, choose);
  };
  root.addEventListener("click", (e) => {
    const btn = e.target.closest && e.target.closest("[data-assignee-picker]");
    if (btn && root.contains(btn)) open(btn);
  });
  root.addEventListener("keydown", (e) => {
    const btn = e.target.closest && e.target.closest("[data-assignee-picker]");
    if (btn && root.contains(btn) && e.key === "ArrowDown") { e.preventDefault(); e.stopPropagation(); open(btn); }
  });
}
