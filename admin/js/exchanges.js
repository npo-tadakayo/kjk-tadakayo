// admin/js/exchanges.js — 「やりとり」画面（2026-12-13 画面の改良 第4弾 U10）
// メール・電話・訪問の対応記録を案件をまたいで新しい順に並べ、返事待ちの印を見せる。
// 読む量: 対応記録は最大 READ_LIMIT（500）件。「返事待ちだけ」のときは印が waiting のものだけ（最大 READ_LIMIT 件・期間は見ない）。
// 案件・ユーザーは案件一覧と同じく全件を1回読む（担当・事業所名・状態の判定のため）。
// 判定は reply-wait.js（純粋関数・テスト: scripts/test-reply-wait.mjs）、ボタンと書き込みは reply-wait-ui.js。
import { esc } from "./html-escape.js";
import { initializeApp } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-app.js";
import { getAuth, onAuthStateChanged, signOut } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-auth.js";
import { getFirestore, collection, query, where, orderBy, limit, getDocs, getDoc, doc, Timestamp } from "/js/fs.js";
import { gateRole, applyViewerMode, hasRole, ROLE } from "/js/role.js";
import { matchAssignee, fillAssigneeSelect, bindPrefSelect, ASSIGNEE_ME, ASSIGNEE_ALL, toMs } from "/js/assignee-filter.js";
import { assigneeLabel, userNameMap } from "/js/assignee-label.js";
import { jstDateTimeStr } from "/js/jst-date.js";
import { CONTACT_TYPES, CONTACT_LABELS, resolveReplyWaitConfig, REPLY_STATE, daysWaiting, collapseGroups, groupCaseSets } from "/js/reply-wait.js";
import { replyBadgeHtml, replyActionsHtml, replyViewOf, bindReplyActions } from "/js/reply-wait-ui.js";

const app = initializeApp(firebaseConfig);
const auth = getAuth(app);
const db = getFirestore(app);

export const READ_LIMIT = 500;
const DAY_MS = 86400000;

let myEmail = "", canAct = false, user = null;
let casesById = {}, userNames = new Map(), allCases = [];
let rows = [];           // 読んだ対応記録（{_id, ...}）
let readCapped = false;
let replyCfg = resolveReplyWaitConfig({});
let minDays = 0;         // ホームから ?minDays=N で開いたとき、返事待ちを N日以上に絞る（0=絞らない）
let loadSeq = 0;

const $ = (id) => document.getElementById(id);
function toast(m) { const t = $("toast"); t.textContent = m; t.style.display = "block"; clearTimeout(t._t); t._t = setTimeout(() => { t.style.display = "none"; }, 2800); }

// ===== 読む =====
async function loadActivities() {
  const seq = ++loadSeq;
  $("loadingEl").style.display = ""; $("listEl").style.display = "none";
  const waitingOnly = $("waitingOnly").checked;
  const type = $("typeFilter").value;
  let q;
  if (waitingOnly) {
    // 印が waiting のものだけ（期間は見ない。長く待っているものこそ見たいので）。新しい順に最大 READ_LIMIT 件（索引: awaitReply, replyState, occurredAt desc）
    q = query(collection(db, "activities"), where("awaitReply", "==", true), where("replyState", "==", REPLY_STATE.WAITING), orderBy("occurredAt", "desc"), limit(READ_LIMIT));
  } else {
    const since = Timestamp.fromMillis(Date.now() - Number($("periodFilter").value) * DAY_MS);
    const types = type ? [type] : CONTACT_TYPES.slice();
    q = query(collection(db, "activities"),
      type ? where("type", "==", type) : where("type", "in", types),
      where("occurredAt", ">=", since), orderBy("occurredAt", "desc"), limit(READ_LIMIT));
  }
  try {
    const snap = await getDocs(q);
    if (seq !== loadSeq) return; // 絞り込みが続けて変わったときは、最後の読み込みだけを使う
    rows = snap.docs.map((d) => ({ _id: d.id, ...d.data() }));
    readCapped = snap.size >= READ_LIMIT;
    render();
  } catch (e) {
    if (seq !== loadSeq) return;
    $("loadingEl").style.display = "none";
    $("listEl").style.display = "";
    $("listEl").innerHTML = `<div class="empty-state"><i class="ti ti-alert-triangle" aria-hidden="true"></i><p>やりとりを読み込めませんでした。通信を確かめて、画面を読み込み直してください。（${esc(e.code || e.message || e)}）</p></div>`;
  }
}

// ===== 描く =====
function visibleRows(now) {
  const waitingOnly = $("waitingOnly").checked;
  const type = $("typeFilter").value;
  const who = $("assigneeFilter").value;
  const list = rows.filter((a) => {
    if (!CONTACT_TYPES.includes(a.type)) return false;
    if (type && a.type !== type) return false;
    const k = casesById[a.caseId];
    if (who && who !== ASSIGNEE_ALL && !(k && matchAssignee(k.assignedUserId, who, myEmail))) return false;
    if (waitingOnly && replyViewOf(a, k, now).status !== "waiting") return false;
    if (waitingOnly && minDays > 0) { const d = daysWaiting(a, now); if (d == null || d < minDays) return false; }
    return true;
  });
  list.sort((a, b) => toMs(b.occurredAt) - toMs(a.occurredAt));
  return list;
}

function render() {
  const now = new Date();
  const visible = visibleRows(now);
  // まとめ見積もりの返事待ちは1行に畳む（件数・一覧とも「まとめ」で1つ）。まとめの事業所数は、表に出ていないものも含めて数える
  const totals = groupCaseSets(rows.filter((a) => replyViewOf(a, casesById[a.caseId], now).status === "waiting"));
  const list = collapseGroups(visible, casesById, now, totals);
  const waitingOnly = $("waitingOnly").checked;
  $("periodFilter").disabled = waitingOnly; // 「返事待ちだけ」は期間を見ない
  $("loadingEl").style.display = "none";
  const el = $("listEl");
  el.style.display = "";
  // 返事待ちは案件ごとに1件で数える（同じ案件の印が複数残っていても1つ）
  const waitingCount = list.filter((r) => replyViewOf(r.act, casesById[r.act.caseId], now).status === "waiting").length;
  $("exNote").textContent = `${list.length}件（うち返事待ち ${waitingCount}件・まとめ見積もりは1件で数えます）`
    + (waitingOnly ? `・返事待ちのものは期間に関係なく出しています${minDays > 0 ? `（${minDays}日以上）` : ""}` : "")
    + (readCapped ? `・新しい順に最大${READ_LIMIT}件までを読んでいます。多いときは期間か種類を絞ってください` : "");
  if (!list.length) {
    el.innerHTML = `<div class="empty-state"><i class="ti ti-messages" aria-hidden="true"></i><p>${waitingOnly ? "返事待ちのものはありません。" : "条件に合うやりとりはありません。期間や担当を変えてみてください。"}</p></div>`;
    return;
  }
  el.innerHTML = `<div class="card"><div class="table-wrap"><table id="exTable">
    <thead><tr><th>日時</th><th>案件</th><th>種類</th><th>件名</th><th>担当</th><th>返事待ち</th></tr></thead>
    <tbody>${list.map((r) => rowHtml(r, now)).join("")}</tbody></table></div></div>`;
}

function rowHtml(r, now) {
  const a = r.act;
  const k = casesById[a.caseId];
  const v = replyViewOf(a, k, now);
  const caseCell = r.groupId
    ? `<span data-group-row>${esc((k && k.corpName) || "（法人名なし）")}　<span class="badge badge-reply">まとめ ${r.caseCount}事業所</span></span>`
    : k
    ? `<a href="/case-detail.html?id=${esc(a.caseId)}" data-viewer-ok>#${esc(k.caseNumber ?? "")} ${esc([k.corpName, k.officeName].filter(Boolean).join(" ") || "（事業所名なし）")}</a>`
    : `<span style="color:var(--color-ink-muted)">（案件が見つかりません）</span>`;
  const subject = a.subject || String(a.body || "").split("\n")[0] || "（件名なし）";
  const badge = replyBadgeHtml(v.status, v.days, replyCfg.days);
  // 案件が見つからない記録には、書き込みのボタンを出さない（案件を更新できないため）
  const actions = v.status === "waiting" ? (k ? replyActionsHtml(a._id, canAct) : `<span class="todo-hint" data-no-case>案件が見つかりません</span>`) : "";
  return `<tr style="cursor:default" data-act-id="${esc(a._id)}" data-reply-status="${esc(v.status)}"${r.groupId ? ` data-group-id="${esc(r.groupId)}"` : ""}>
    <td style="white-space:nowrap">${esc(jstDateTimeStr(a.occurredAt) || "—")}</td>
    <td>${caseCell}</td>
    <td style="white-space:nowrap">${esc(CONTACT_LABELS[a.type] || a.type)}</td>
    <td>${esc(subject)}</td>
    <td style="white-space:nowrap">${k ? esc(assigneeLabel(k, userNames)) : "—"}</td>
    <td>${badge}${actions}</td>
  </tr>`;
}

// ===== 起動 =====
function readUrl() {
  const p = new URLSearchParams(location.search);
  const sel = $("assigneeFilter");
  const a = p.get("assignee");
  if (a === "me") { sel.value = ASSIGNEE_ME; sel.dataset.pref = ASSIGNEE_ME; }
  else if (a === "all") { sel.value = ASSIGNEE_ALL; sel.dataset.pref = ASSIGNEE_ALL; }
  if (p.get("waiting") === "1") $("waitingOnly").checked = true;
  const md = Number(p.get("minDays"));
  minDays = Number.isInteger(md) && md > 0 && md <= 30 ? md : 0;
}

onAuthStateChanged(auth, async (u) => {
  if (!u || !u.email?.endsWith("@tadakayo.jp")) { location.href = "/index.html"; return; }
  const myRole = await gateRole(db, u);
  if (!myRole) return;
  applyViewerMode(myRole);
  user = u; myEmail = u.email;
  canAct = !hasRole(myRole, ROLE.VIEWER); // 閲覧のみは見るだけ（練習生は練習DBで操作できる）
  $("userEmail").textContent = u.displayName || u.email;
  $("logoutBtn").addEventListener("click", () => signOut(auth).then(() => location.href = "/index.html"));

  // 初めて開く人は「自分」から（ホームと同じ）。選んだことがあれば覚えた値。ホームからの ?assignee= が優先
  const sel = $("assigneeFilter");
  sel.value = ASSIGNEE_ME;
  bindPrefSelect(sel, "exchanges.assignee", render);
  readUrl();
  $("periodFilter").addEventListener("change", loadActivities);
  $("typeFilter").addEventListener("change", loadActivities);
  $("waitingOnly").addEventListener("change", loadActivities);

  bindReplyActions($("listEl"), {
    db,
    getAct: (id) => rows.find((r) => r._id === id),
    hasCase: (act) => !!casesById[act.caseId],
    caseLabel: (id) => { const k = casesById[id]; return k ? `#${k.caseNumber ?? ""} ${[k.corpName, k.officeName].filter(Boolean).join(" ") || "（事業所名なし）"}` : id; },
    getUser: () => ({ uid: u.uid, name: u.displayName || u.email }),
    onDone: async (kind) => { toast(kind === "replied" ? "返事を記録して、返事待ちから外しました" : "対応不要にしました"); await loadActivities(); },
    onError: (m) => toast(m),
  });

  // 設定（日数）・ユーザー・案件
  try { const ss = await getDoc(doc(db, "appConfig", "settings")); if (ss.exists()) replyCfg = resolveReplyWaitConfig(ss.data()); } catch (_) { /* 既定の日数 */ }
  try { userNames = userNameMap((await getDocs(collection(db, "users"))).docs.map((d) => ({ _id: d.id, ...d.data() }))); } catch (_) { userNames = new Map(); }
  try {
    allCases = (await getDocs(collection(db, "cases"))).docs.map((d) => ({ _id: d.id, ...d.data() }));
    casesById = Object.fromEntries(allCases.map((c) => [c._id, c]));
  } catch (e) {
    $("loadingEl").style.display = "none"; $("listEl").style.display = "";
    $("listEl").innerHTML = `<div class="empty-state"><i class="ti ti-alert-triangle" aria-hidden="true"></i><p>案件を読み込めませんでした。画面を読み込み直してください。（${esc(e.code || e.message || e)}）</p></div>`;
    return;
  }
  fillAssigneeSelect(sel, allCases.filter((c) => !c.archived), u.email, userNames);
  await loadActivities();
});
