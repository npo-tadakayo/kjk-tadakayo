// 見積もりカードの「同じ法人の事業所とまとめる」「まとめから外す」の画面部品（2026-12-13 画面の改良 第4弾 U9a）
//
// 1件ずつ作った見積もりを、作り直さずに「まとめ見積もり」に入れる。版・金額は変わらず、メールも送らない。
// 判定は quote-group-join-rules.js（サーバーの staffJoinQuoteGroup / staffLeaveQuoteGroup も同じ判定。最終判断はサーバー）。
// このファイルは、同じ法人の案件を探す・入れる画面を出す・外す確認を出す、までを持つ。
//   ・純粋関数（rowsOf・joinModalHtml・leaveModalHtml・sameCorpNames）… 画面の中身を作る。scripts/test-quote-group-join-ui.mjs で確かめる
//   ・画面の部品（loadJoinContext・hasSameCorpCases・openJoinModal・openLeaveConfirm）… ブラウザだけで動く
import { esc } from "./html-escape.js";
import { yen } from "./money-format.js";
import { collection, query, where, getDocs } from "/js/fs.js";
import { httpsCallable } from "/js/fn.js";
import { checkJoinCandidates, groupOf, normalizeCorpName, corpOf, pickLatest, MAX_GROUP_SIZE } from "./quote-group-join-rules.js";
import { GROUP_WARNING, CORP_NAME_HINT } from "./quote-group-create-model.js"; // 警告の文は「まとめて作る」（U9b）と1か所で持つ

export const JOIN_BUTTON_LABEL = "同じ法人の事業所とまとめる";
export const LEAVE_BUTTON_LABEL = "まとめから外す";
export const JOIN_WARNING = GROUP_WARNING;
export const JOIN_NOMAIL = "まとめに入れても、メールは送りません。金額と版も変わりません。";
export const LEAVE_TEXT = "この事業所をまとめ見積もりから外します。見積もりの版・金額は変わらず、メールも送りません。残りが1事業所だけになるときは、まとめそのものがなくなります。";
const STATE_LABEL = { issued: "発行済み", accepted: "申し込み済み", superseded: "旧版", expired: "期限切れ" };

/** 案件の法人名で引くときの名前（そのままと、そろえた形。保存されている法人名と同じ綴りで引くため両方） */
export function sameCorpNames(corpName) {
  const raw = String(corpName == null ? "" : corpName).trim();
  const norm = normalizeCorpName(corpName);
  return [...new Set([raw, norm].filter(Boolean))];
}

/** 一覧の1行ぶんの表示データ。entries は loadJoinContext の結果の cands、check は checkJoinCandidates の結果 */
export function rowsOf(cands, check) {
  const byCase = new Map((check.results || []).map((r) => [r.caseId, r]));
  return cands.filter((c) => byCase.has(c.caseId)).map((c) => {
    const r = byCase.get(c.caseId);
    const latest = pickLatest(c);
    return {
      caseId: c.caseId, caseNumber: c.caseNumber || "", officeName: c.officeName || "（事業所名なし）",
      estNo: latest ? latest.estNo || "" : "", total: latest && latest.amounts ? latest.amounts.totalIncl : null,
      state: latest ? (STATE_LABEL[latest.status] || latest.status || "") : "見積もりなし",
      ok: !!r.ok, already: !!r.already, restamp: !!r.restamp, reason: r.reason || "",
    };
  });
}

/** 「まとめに入れる」画面の HTML。model = { corpName, baseLabel, rows, maxNew, baseReason } */
export function joinModalHtml(model) {
  const { corpName, baseLabel, rows, maxNew, baseReason } = model;
  const list = rows.length ? rows.map((r, i) => {
    const id = `qgjRow${i}`;
    const disabled = !r.ok;
    const note = (r.already || r.restamp) ? `<span class="qgj-badge ok">${esc(r.reason)}</span>` : (r.reason ? `<span class="qgj-reason">${esc(r.reason)}</span>` : "");
    return `<li class="qgj-row${disabled ? " off" : ""}">
      <label for="${id}"><input type="checkbox" id="${id}" data-case="${esc(r.caseId)}" ${r.already ? "checked" : ""} ${disabled ? "disabled" : ""}>
        <span class="qgj-main"><b>#${esc(r.caseNumber)}　${esc(r.officeName)}</b>
          <span class="qgj-sub">${esc(r.estNo || "—")}　合計 ${r.total == null ? "—" : esc(yen(r.total))}（税込）　${esc(r.state)}</span></span></label>${note}</li>`;
  }).join("") : `<li class="qgj-row off"><span class="qgj-sub">同じ法人の事業所の案件が見つかりません。</span></li>`;
  return `
    <div class="qgj-overlay" id="qgjOverlay">
      <div class="qgj-modal" role="dialog" aria-modal="true" aria-labelledby="qgjTitle">
        <div class="qgj-head"><h3 id="qgjTitle">${esc(JOIN_BUTTON_LABEL)}</h3></div>
        <div class="qgj-body" id="qgjBody">
          <p class="qgj-note">法人: <b>${esc(corpName)}</b><br>この案件: ${esc(baseLabel)}</p>
          ${baseReason ? `<p class="qgj-err" role="alert">${esc(baseReason)}</p>` : ""}
          <p class="qgj-warn" role="note"><i class="ti ti-alert-triangle" aria-hidden="true"></i> ${esc(JOIN_WARNING)}</p>
          <p class="qgj-note">${esc(JOIN_NOMAIL)}</p>
          <p class="qgj-note">${esc(CORP_NAME_HINT)}</p>
          <p class="qgj-note">まとめに入れる事業所を選んでください（あと${esc(maxNew)}事業所まで・全部で${MAX_GROUP_SIZE}事業所まで）。</p>
          <ul class="qgj-list" id="qgjList">${list}</ul>
          <p class="qgj-err" id="qgjError" role="alert" hidden></p>
        </div>
        <div class="qgj-foot">
          <button type="button" class="qgj-btn" id="qgjCancel">やめる</button>
          <button type="button" class="qgj-btn primary" id="qgjGo" disabled>まとめに入れる</button>
        </div>
      </div>
    </div>`;
}

/** 入れたあとの本文（合計見積書へのリンク）。groupId は URL に入れる前に符号化する */
export function joinDoneHtml({ groupId, caseId, size, skipped = [] }) {
  const q = `group=${encodeURIComponent(groupId)}${caseId ? `&case=${encodeURIComponent(caseId)}` : ""}`;
  return `<p class="qgj-ok" role="status"><i class="ti ti-circle-check" aria-hidden="true"></i> まとめ見積もりに入れました（${esc(size)}事業所）。メールは送っていません。</p>
    ${skipped.length ? `<p class="qgj-note">入れられなかった事業所: ${skipped.map((s) => esc(s)).join("、")}</p>` : ""}
    <p><a class="qgj-btn primary" id="qgjDoc" href="/quote-group-print.html?${q}" target="_blank" rel="noopener" style="text-decoration:none;display:inline-block">合計見積書を開く</a></p>`;
}

/** 「まとめから外す」の確認の HTML */
export function leaveModalHtml() {
  return `
    <div class="qgj-overlay" id="qgjOverlay">
      <div class="qgj-modal" role="dialog" aria-modal="true" aria-labelledby="qgjTitle" style="width:min(460px,100%)">
        <div class="qgj-head"><h3 id="qgjTitle">${esc(LEAVE_BUTTON_LABEL)}</h3></div>
        <div class="qgj-body" id="qgjBody">
          <p class="qgj-note">${esc(LEAVE_TEXT)}</p>
          <p class="qgj-err" id="qgjError" role="alert" hidden></p>
        </div>
        <div class="qgj-foot">
          <button type="button" class="qgj-btn" id="qgjCancel">やめる</button>
          <button type="button" class="qgj-btn primary" id="qgjGo">${esc(LEAVE_BUTTON_LABEL)}</button>
        </div>
      </div>
    </div>`;
}

// ---- ここから下は画面の部品（DOM・Firestore が要る）----
const STYLE = `
.qgj-overlay{position:fixed;inset:0;background:rgba(0,0,0,.45);z-index:1000;display:flex;align-items:center;justify-content:center;padding:12px}
.qgj-modal{background:#fff;color:#2C2416;border-radius:12px;width:min(620px,100%);max-height:92vh;display:flex;flex-direction:column;box-shadow:0 8px 32px rgba(0,0,0,.25);font-size:13.5px;line-height:1.7}
.qgj-head{padding:14px 18px;border-bottom:1px solid #E8E4DC}
.qgj-head h3{margin:0;font-size:15px}
.qgj-body{padding:14px 18px;overflow:auto;display:grid;gap:10px}
.qgj-foot{padding:12px 18px;border-top:1px solid #E8E4DC;display:flex;gap:8px;justify-content:flex-end;flex-wrap:wrap}
.qgj-note{margin:0;font-size:13px}
.qgj-warn{margin:0;padding:8px 10px;background:#FFF4E0;border:1px solid #E8B86A;border-radius:8px;color:#8a5a1f;font-size:13px}
.qgj-err{margin:0;color:#c02828;font-size:13px}
.qgj-ok{margin:0;color:#1F7A4F;font-size:13.5px}
.qgj-list{list-style:none;margin:0;padding:0;display:grid;gap:6px}
.qgj-row{display:flex;align-items:center;gap:8px;justify-content:space-between;border:1px solid #E8E4DC;border-radius:8px;padding:8px 10px}
.qgj-row.off{background:#FAFAF8;color:#7d715b}
.qgj-row label{display:flex;gap:10px;align-items:center;cursor:pointer;flex:1;min-width:0}
.qgj-row input{width:18px;height:18px;flex:none}
.qgj-main{display:grid;min-width:0;word-break:break-all}
.qgj-sub{font-size:12px;color:#6a5e48}
.qgj-reason{font-size:12px;color:#c02828;white-space:nowrap}
.qgj-badge{font-size:12px;padding:2px 8px;border-radius:10px;background:#E8F3EC;color:#1F7A4F;white-space:nowrap}
.qgj-btn{border:1px solid #E8E4DC;background:#fff;color:#2C2416;border-radius:8px;padding:10px 18px;font-size:14px;cursor:pointer;min-height:44px}
.qgj-btn.primary{background:#c02828;border-color:#c02828;color:#fff}
.qgj-btn:disabled{opacity:.5;cursor:not-allowed}
`;
export function ensureStyle() {
  if (typeof document === "undefined" || document.getElementById("qgjStyle")) return;
  const el = document.createElement("style");
  el.id = "qgjStyle";
  el.textContent = STYLE;
  document.head.appendChild(el);
}

/** 案件ドキュメント → 判定の材料（quotes は別に渡す） */
export function entryOf(caseId, k, quotes) {
  return {
    caseId, corpName: k.corpName || "", officeName: k.officeName || "", caseNumber: k.caseNumber || "",
    quoteGroupId: k.quoteGroupId || "", latestQuoteId: k.latestQuoteId || "", quotes: quotes || [],
    officeId: k.officeId || "", serviceType: typeof k.serviceType === "string" ? k.serviceType : "", archived: !!k.archived, // まとめて作る（U9b）が使う
  };
}
export async function quotesOfCase(db, caseId) {
  const snap = await getDocs(query(collection(db, "quotes"), where("caseId", "==", caseId)));
  return snap.docs.map((d) => ({ _id: d.id, ...d.data() }));
}

// 同じ法人の他の案件（アーカイブ済みは除く）。法人名はそのままとそろえた形の2通りで引き、そろえた形が同じものだけ残す
export async function sameCorpCases(db, base) {
  const norm = normalizeCorpName(corpOf(base));
  if (!norm) return [];
  const seen = new Map();
  for (const name of sameCorpNames(corpOf(base))) {
    const snap = await getDocs(query(collection(db, "cases"), where("corpName", "==", name)));
    snap.docs.forEach((d) => seen.set(d.id, d.data()));
  }
  return [...seen.entries()]
    .filter(([id, k]) => id !== base.caseId && !k.archived && normalizeCorpName(k.corpName) === norm);
}

/** 同じ法人の他の案件が1件でもあるか（ボタンを出すかの判定。読めなければ false） */
const hasCache = new Map(); // 法人名（そろえた形）→ { at, v }
export async function hasSameCorpCases(db, base) {
  const key = normalizeCorpName(corpOf(base)) + "|" + base.caseId;
  const hit = hasCache.get(key);
  if (hit && Date.now() - hit.at < 60000) return hit.v;
  let v = false;
  try { v = (await sameCorpCases(db, base)).length > 0; } catch (e) { console.warn("group join: same corp load failed", e.message); }
  hasCache.set(key, { at: Date.now(), v });
  return v;
}

/** いまのまとめに入っている、この案件以外の事業所（見積もりつき）。外せるかの判定（申し込み済みの事業所がないか）に使う。まとめに入っていなければ空 */
export async function loadGroupMates(db, base) {
  const g = groupOf(base);
  if (!g.id) return [];
  const snap = await getDocs(query(collection(db, "cases"), where("quoteGroupId", "==", g.id)));
  return Promise.all(snap.docs.filter((d) => d.id !== base.caseId).map(async (d) => entryOf(d.id, d.data(), await quotesOfCase(db, d.id))));
}

/** 画面に出す材料を集める: 基準の案件・同じ法人の他の案件（見積もりつき）・いまのまとめの他の事業所 */
export async function loadJoinContext(db, base) {
  const others = await sameCorpCases(db, base);
  const cands = await Promise.all(others.map(async ([id, k]) => entryOf(id, k, await quotesOfCase(db, id))));
  const g = groupOf(base);
  let members = [];
  if (g.id) {
    const snap = await getDocs(query(collection(db, "cases"), where("quoteGroupId", "==", g.id)));
    members = await Promise.all(snap.docs.filter((d) => d.id !== base.caseId).map(async (d) => entryOf(d.id, d.data(), await quotesOfCase(db, d.id))));
  }
  return { cands, members };
}

// 共通: 重ねて出す・Esc・外側・フォーカスを中で回す
// opts.closeOnOverlay=false … 外側を押しても閉じない（入力の多い「まとめて作る」用）
export function mountModal(html, opts = {}) {
  ensureStyle();
  const prev = document.activeElement;
  const host = document.createElement("div");
  host.id = "qgjHost";
  host.innerHTML = html;
  document.body.appendChild(host);
  let closed = false;
  const api = { host, $: (id) => host.querySelector("#" + id), onClose: null };
  api.close = () => {
    if (closed) return;
    closed = true;
    document.removeEventListener("keydown", onKey, true);
    host.remove();
    if (prev && typeof prev.focus === "function" && document.contains(prev)) prev.focus();
    if (api.onClose) api.onClose();
  };
  function onKey(e) {
    if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); api.close(); return; }
    if (e.key === "Tab") {
      const items = [...host.querySelectorAll("button:not([disabled]),input:not([disabled]),select:not([disabled]),textarea:not([disabled]),a[href]")].filter((el) => !el.hidden && !el.closest("[hidden]"));
      if (!items.length) return;
      const first = items[0], last = items[items.length - 1];
      if (!items.includes(document.activeElement)) { e.preventDefault(); (e.shiftKey ? last : first).focus(); return; } // 見出し（段が変わるたびにフォーカスを置く）や外にいるときは、中の端へ入れる
      if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
      else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
    }
  }
  document.addEventListener("keydown", onKey, true);
  api.$("qgjCancel").addEventListener("click", api.close);
  if (opts.closeOnOverlay !== false) api.$("qgjOverlay").addEventListener("click", (e) => { if (e.target.id === "qgjOverlay") api.close(); });
  return api;
}

export function showError(api, text) {
  const el = api.$("qgjError");
  if (!el) return;
  el.textContent = text;
  el.hidden = false;
}

/**
 * 「同じ法人の事業所とまとめる」画面を出す。
 *   ctx … { db, caseId, functions, toast }  base … 基準の案件の材料（entry）  onDone … 入れたあとに呼ぶ
 */
export async function openJoinModal({ ctx, base, onDone }) {
  const { cands, members } = await loadJoinContext(ctx.db, base);
  const check = checkJoinCandidates({ base, candidates: cands, members, nowMs: Date.now() });
  const latest = pickLatest(base);
  const api = mountModal(joinModalHtml({
    corpName: corpOf(base), baseLabel: `#${base.caseNumber || ""}　${base.officeName || ""}${latest && latest.estNo ? `（${latest.estNo}）` : ""}`,
    rows: rowsOf(cands, check), maxNew: check.maxNew, baseReason: check.baseOk ? "" : check.baseReason,
  }));
  const boxes = () => [...api.host.querySelectorAll('input[type="checkbox"][data-case]')];
  const picked = () => boxes().filter((b) => b.checked && !b.disabled).map((b) => b.getAttribute("data-case"));
  const go = api.$("qgjGo");
  const refresh = () => {
    const n = picked().length;
    go.disabled = !check.baseOk || n < 1 || n > check.maxNew;
    // 上限（全部で20事業所）に達したら、ほかのチェックは入れられない
    boxes().forEach((b) => { const row = check.results.find((r) => r.caseId === b.getAttribute("data-case")); if (row && row.ok) b.disabled = !b.checked && n >= check.maxNew; });
    if (n > check.maxNew) showError(api, `1つのまとめに入れられるのは${MAX_GROUP_SIZE}事業所までです`);
  };
  api.host.addEventListener("change", refresh);
  refresh();
  let busy = false;
  go.addEventListener("click", async () => {
    if (busy) return;
    busy = true; go.disabled = true; api.$("qgjCancel").disabled = true;
    api.$("qgjError").hidden = true;
    try {
      const r = await httpsCallable(ctx.functions, "staffJoinQuoteGroup")({ baseCaseId: base.caseId, caseIds: picked() });
      const d = r.data || {};
      const nameOf = (id) => { const c = cands.find((x) => x.caseId === id); return c ? c.officeName : id; };
      api.$("qgjBody").innerHTML = joinDoneHtml({ groupId: d.groupId, caseId: base.caseId, size: d.size, skipped: (d.skipped || []).filter((s) => !(check.results.find((x) => x.caseId === s.caseId) || {}).already).map((s) => `${nameOf(s.caseId)}（${s.reason}）`) });
      go.hidden = true;
      api.$("qgjCancel").disabled = false; api.$("qgjCancel").textContent = "閉じる";
      api.$("qgjDoc")?.focus();
      if (ctx.toast) ctx.toast(`まとめ見積もりに入れました（${d.size}事業所）`);
      if (onDone) onDone(d);
    } catch (e) {
      busy = false; api.$("qgjCancel").disabled = false;
      showError(api, (e && e.message) || "まとめに入れられませんでした。通信を確かめて、もう一度押してください。");
      refresh();
    }
  });
  (go.disabled ? api.$("qgjCancel") : go).focus();
  return api;
}

/** 「まとめから外す」の確認を出す。ctx … { functions, toast }  */
export function openLeaveConfirm({ ctx, caseId, onDone }) {
  const api = mountModal(leaveModalHtml());
  let busy = false;
  const go = api.$("qgjGo");
  go.addEventListener("click", async () => {
    if (busy) return;
    busy = true; go.disabled = true; api.$("qgjCancel").disabled = true;
    api.$("qgjError").hidden = true;
    try {
      const r = await httpsCallable(ctx.functions, "staffLeaveQuoteGroup")({ caseId });
      api.close();
      if (ctx.toast) ctx.toast(r.data && r.data.dissolved ? "まとめから外しました（まとめ見積もりはなくなりました）" : "まとめから外しました");
      if (onDone) onDone(r.data || {});
    } catch (e) {
      busy = false; go.disabled = false; api.$("qgjCancel").disabled = false;
      showError(api, (e && e.message) || "外せませんでした。通信を確かめて、もう一度押してください。");
    }
  });
  api.$("qgjCancel").focus();
  return api;
}
