// admin/js/rewards.js — 「伴走実績・報酬」画面（2026-12-14 第3段・第4段）
// 数字はサーバーの Callable getRewardReport が数えて返す（管理者は全員分・それ以外は自分の分だけ。ほかの人の報酬は届かない）。
// 月の締め・締めを外すは管理者だけ（closeRewardMonth・reopenRewardMonth）。単価は appConfig/settings.rewardRates（管理者だけが書ける）。
// 数え方の正本は reward-core.js、画面の部品は reward-view.js（テスト: scripts/test-reward-view.mjs）。
// 練習モードでは Callable が練習用の代役（practice-stubs.js）に替わり、練習DBの記録から数える。月は締められない。
import { esc } from "./html-escape.js";
import { initializeApp } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-app.js";
import { getAuth, onAuthStateChanged, signOut } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-auth.js";
import { getFirestore, doc, setDoc, isPracticeMode } from "/js/fs.js";
import { getFunctions, httpsCallable } from "/js/fn.js";
import { gateRole, applyViewerMode } from "/js/role.js";
import { jstDateTimeStr } from "/js/jst-date.js";
import { yen } from "/js/money-format.js";
import { ROLE_LABEL, reportCsvRows, claimPeople, claimCsvRows, claimMonths, paidPeople, CLAIM_SLOT_LABEL } from "/js/reward-core.js";
import { filterClaims, dLabel, monthsHtml, peopleHtml as claimPeopleHtml, rowsHtml as claimRowsHtml } from "/js/reward-claims-view.js";
import { monthChoices, jstMonthOf, isMonth, monthLabel, csvText, csvFileName, parseRates, sortOjt, DIFF_LABEL, ALMOST_LABEL } from "/js/reward-view.js";

const app = initializeApp(firebaseConfig);
const auth = getAuth(app);
const db = getFirestore(app);
const functions = getFunctions(app, "asia-northeast1");
const getReportFn = httpsCallable(functions, "getRewardReport");
const closeFn = httpsCallable(functions, "closeRewardMonth");
const reopenFn = httpsCallable(functions, "reopenRewardMonth");
const getClaimsFn = httpsCallable(functions, "getRewardClaims");
const markFn = httpsCallable(functions, "markRewardClaimed");
const cancelFn = httpsCallable(functions, "cancelRewardClaim");
const paidFn = httpsCallable(functions, "markRewardPaid");
const unpaidFn = httpsCallable(functions, "undoRewardPaid");

export const ALMOST_SHOW = 100; // 「あと一歩」の一覧に出す最大の件数（残りは件数だけ）

let data = null;       // 最後に読んだ getRewardReport の結果
let loadSeq = 0;
let busy = false;
const nowMonth = jstMonthOf(Date.now());

const $ = (id) => document.getElementById(id);
function toast(m) { const t = $("toast"); t.textContent = m; t.style.display = "block"; clearTimeout(t._t); t._t = setTimeout(() => { t.style.display = "none"; }, 3200); }
const errText = (e) => String((e && e.message) || e).replace(/^FirebaseError:\s*/, "");

const caseLink = (id, num, office) =>
  `<a href="/case-detail.html?id=${esc(id)}" data-viewer-ok>#${esc(num)} ${esc(office || "（事業所名なし）")}</a>`;

// ===== 描く =====
function renderMonthSel(selected, closedMonths) {
  const sel = $("monthSel");
  const closed = new Set(closedMonths || []);
  const list = monthChoices(Date.now(), 24);
  if (!list.some((c) => c.value === selected)) list.push({ value: selected, label: monthLabel(selected) });
  sel.innerHTML = list.map((c) => `<option value="${esc(c.value)}"${c.value === selected ? " selected" : ""}>${esc(c.label)}${closed.has(c.value) ? "（締め済み）" : ""}</option>`).join("");
}

function peopleHtml(d) {
  const people = d.report.people || [];
  if (!people.length) return `<div class="empty-state"><i class="ti ti-report-money" aria-hidden="true"></i><p>${d.scope === "all" ? "この月に数えた報酬はありません。" : "この月に数えた、あなたの報酬はありません。"}</p></div>`;
  const linesTable = (lines) => `<table class="rw-lines"><thead><tr><th>案件</th><th>サービス種別</th><th>請求書番号</th><th>役</th><th class="num">金額</th></tr></thead><tbody>${
    lines.map((l) => `<tr><td>${caseLink(l.caseId, l.caseNumber, l.officeName)}</td><td>${esc(l.serviceType || "—")}</td><td>${esc(l.invoiceNo || "—")}</td><td>${esc(ROLE_LABEL[l.role] || l.role)}</td><td class="num">${yen(l.amount)}</td></tr>`).join("")
  }</tbody></table>`;
  if (d.scope === "self") {
    const p = people[0];
    return `<p style="margin:0;padding:12px 16px;font-weight:700">${esc(p.userName)}さん：${p.count}件・合計 ${yen(p.total)}</p>${linesTable(p.lines)}`;
  }
  return `<table id="rwPeople"><thead><tr><th>氏名</th><th class="num">件数</th><th class="num">報酬の合計</th><th>内訳</th></tr></thead><tbody>${
    people.map((p, i) => `<tr data-person="${esc(p.userId)}"><td>${esc(p.userName)}</td><td class="num">${p.count}</td><td class="num">${yen(p.total)}</td>
      <td><button class="btn btn-secondary" type="button" data-rw-toggle="${i}" aria-expanded="false" data-viewer-ok style="font-size:12px;padding:4px 10px">内訳を見る</button></td></tr>
      <tr class="rw-detail" data-rw-detail="${i}" hidden><td colspan="4">${linesTable(p.lines)}</td></tr>`).join("")
  }<tr class="rw-total"><td><strong>合計</strong></td><td class="num"><strong>${d.report.totals.count}</strong></td><td class="num"><strong>${yen(d.report.totals.total)}</strong></td><td></td></tr></tbody></table>`;
}

function ojtHtml(d) {
  const list = sortOjt(d.report.ojt || []);
  if (!list.length) return `<div class="empty-state"><p>練習生のトレーニングの記録はありません。</p></div>`;
  return `<table id="rwOjt"><thead><tr><th>練習生</th><th class="num">${esc(monthLabel(d.month))}</th><th class="num">累積</th><th></th></tr></thead><tbody>${
    list.map((o) => `<tr data-ojt="${esc(o.userId)}"${o.over ? ' data-over="1" style="background:#fde4e4"' : ""}><td>${esc(o.userName)}</td><td class="num">${(o.month && o.month[d.month]) || 0}回</td><td class="num">${o.cumulative}回</td>
      <td>${o.over ? '<span class="badge badge-reply-late">3回を超えています</span>' : ""}</td></tr>`).join("")
  }</tbody></table>`;
}

function almostHtml(d) {
  const list = d.report.almost || [];
  if (!list.length) return `<div class="empty-state"><p>ありません。</p></div>`;
  const shown = list.slice(0, ALMOST_SHOW);
  return `<div class="table-wrap"><table id="rwAlmost"><thead><tr><th>案件</th><th>足りないもの</th></tr></thead><tbody>${
    shown.map((a) => `<tr data-almost="${esc(a.caseId)}"><td>${caseLink(a.caseId, a.caseNumber, a.officeName)}</td><td>${esc(ALMOST_LABEL[a.reason] || a.reason)}</td></tr>`).join("")
  }</tbody></table></div>${list.length > shown.length ? `<p class="todo-hint" style="margin:8px 16px">ほか ${list.length - shown.length} 件（新しい記録・請求書が入ると入れ替わります）</p>` : ""}`;
}

function closeHtml(d) {
  const m = d.month;
  if (d.closing) {
    const at = jstDateTimeStr(d.closing.closedAt) || "—";
    return `<div class="card-body" id="rwClosed"><p style="margin:0 0 8px"><i class="ti ti-lock" aria-hidden="true"></i> <strong>${esc(monthLabel(m))}は締め済みです</strong>（${esc(at)}・${esc(d.closing.closedByName || d.closing.closedBy)}さん）。いま出している数字は、締めたときのものです。</p>
      <button class="btn btn-secondary" id="reopenOpenBtn" type="button">締めを外す…</button>
      <div id="reopenForm" style="display:none;margin-top:10px">
        <label class="form-label" for="reopenReason">締めを外す理由（記録に残ります）</label>
        <textarea class="form-control" id="reopenReason" rows="2" maxlength="500"></textarea>
        <button class="btn btn-danger" id="reopenBtn" type="button" style="margin-top:8px">この月の締めを外す</button>
      </div></div>`;
  }
  if (m >= nowMonth) return `<div class="card-body" id="rwNotEnded"><p style="margin:0" class="todo-hint">${esc(monthLabel(m))}はまだ終わっていないので、締められません（月が終わった翌月1日から締められます）。</p></div>`;
  const dt = diffTotals(d.diffs);
  const carry = dt.count ? `<p style="margin:0 0 8px"><strong>締め後の差分（前の月までの分）${dt.count}件・合計 ${yen(dt.net)} も、この月の分として一緒に締めます。</strong></p>` : "";
  return `<div class="card-body" id="rwOpen"><p style="margin:0 0 8px">${esc(monthLabel(m))}は、まだ締めていません。締めると、いまの数字が固定されます（あとで記録や請求書が変わっても、この月の数字は変わりません）。</p>${carry}
    <button class="btn btn-primary" id="closeBtn" type="button"><i class="ti ti-lock" aria-hidden="true"></i> ${esc(String(Number(m.slice(5, 7))))}月を締める</button></div>`;
}

/** 差分の件数と金額（追加は足し・取り消しは引く） */
export function diffTotals(diffs) {
  let count = 0, added = 0, removed = 0;
  for (const g of diffs || []) for (const l of g.lines || []) { count++; if (l.kind === "removed") removed += l.amount; else added += l.amount; }
  return { count, added, removed, net: added - removed };
}

function diffHtml(d) {
  const groups = (d.diffs || []).filter((g) => g.lines.length);
  if (!groups.length) return "";
  const dt = diffTotals(groups);
  const closed = !!d.closing;
  return `<div class="card-header"><h2 style="font-size:16px;margin:0">締め後の差分（前の月までの分）</h2></div>
    <p class="todo-hint" style="margin:8px 16px">${closed ? "この月を締めたときに、一緒に固定した分です。" : "前の月を締めたあとに、記録や請求書が変わって増えた・減った分です。この月を締めると、この月の分として一緒に締めます。"}締めた月の数字は変えていません。</p>
    ${groups.map((g) => `<h3 style="font-size:14px;margin:8px 16px 0" data-diff-month="${esc(g.month)}">${esc(monthLabel(g.month))}分</h3>
    <div class="table-wrap"><table id="rwDiff-${esc(g.month)}" class="rw-diff"><thead><tr><th>案件</th><th>人</th><th>役</th><th class="num">金額</th><th></th></tr></thead><tbody>${
      g.lines.map((l) => `<tr data-diff="${esc(l.kind)}"><td>${caseLink(l.caseId, l.caseNumber, l.officeName)}</td><td>${esc(l.userName)}</td><td>${esc(ROLE_LABEL[l.role] || l.role)}</td><td class="num">${l.kind === "removed" ? "−" : ""}${yen(l.amount)}</td>
      <td><span class="badge ${l.kind === "added" ? "badge-3" : "badge-reply-late"}">${esc(DIFF_LABEL[l.kind])}</span>${l.movedTo ? ` <span class="todo-hint" data-moved-to="${esc(l.movedTo)}">（${esc(monthLabel(l.movedTo))}に移りました）</span>` : ""}</td></tr>`).join("")
    }</tbody></table></div>`).join("")}
    <p id="rwDiffTotal" style="margin:8px 16px;font-weight:700">差分の合計：${dt.count}件・${dt.net < 0 ? "−" : ""}${yen(Math.abs(dt.net))}（追加 ${yen(dt.added)} − 取り消し ${yen(dt.removed)}）</p>`;
}

function ratesHtml(d) {
  const r = d.rates || {};
  const practice = isPracticeMode();
  const f = (id, label, v) => `<div class="form-group" style="margin:0"><label class="form-label" for="${id}">${esc(label)}</label><input class="form-control" id="${id}" inputmode="numeric" value="${esc(v)}" style="width:140px"${practice ? " disabled" : ""}> 円</div>`;
  return `<div class="card-header"><h2 style="font-size:16px;margin:0">単価（1件あたり）</h2></div>
    <div class="card-body"><div style="display:flex;gap:20px;flex-wrap:wrap;align-items:flex-end">
      ${f("ratePerformer", "実施者（単独・見学・トレーナー）", r.performer)}${f("rateTrainee", "練習生", r.trainee)}${f("rateTriage", "振り分け", r.triage)}
      <button class="btn btn-primary" id="rateSaveBtn" type="button"${practice ? " disabled" : ""}><i class="ti ti-device-floppy" aria-hidden="true"></i> 単価を保存</button></div>
      <p class="todo-hint" style="margin:10px 0 0">${practice ? "練習モードでは単価を変えられません。" : "保存すると、まだ締めていない月の金額に反映されます（締めた月の数字は変わりません）。1 以上の整数で入れてください。"}</p></div>`;
}

function render() {
  const d = data;
  const admin = d.scope === "all";
  renderMonthSel(d.month, d.closedMonths);
  $("rwScope").textContent = admin ? "全員分を表示しています" : "あなたの分だけを表示しています";
  $("peopleTitle").textContent = admin ? "人ごとの報酬" : "あなたの報酬";
  $("ojtTitle").textContent = admin ? "OJT（練習生のトレーニング）" : "あなたのOJT（練習生のトレーニング）";
  $("peopleEl").innerHTML = peopleHtml(d);
  $("ojtCard").style.display = admin || (d.report.ojt || []).length ? "" : "none";
  $("ojtEl").innerHTML = ojtHtml(d);
  $("almostEl").innerHTML = d.almostSkipped ? `<div class="empty-state"><p>締め済みの月では出していません。</p></div>` : almostHtml(d);
  $("csvBtn").style.display = admin ? "" : "none";
  $("csvBtn").disabled = !((d.report.people || []).length || diffTotals(d.diffs).count);

  const closeEl = $("closeEl");
  closeEl.style.display = admin ? "" : "none";
  closeEl.innerHTML = admin ? closeHtml(d) : "";
  const diff = diffHtml(d);
  $("diffEl").style.display = diff ? "" : "none";
  $("diffEl").innerHTML = diff;
  const ratesEl = $("ratesEl");
  ratesEl.style.display = admin && d.rates ? "" : "none";
  ratesEl.innerHTML = admin && d.rates ? ratesHtml(d) : "";

  const notes = [];
  if (!admin && d.closing) notes.push(`${monthLabel(d.month)}は締め済みです（${jstDateTimeStr(d.closing.closedAt) || "—"}）。締めたときの数字を出しています。`);
  if (d.almostSkipped) notes.push("締め済みの月では「あと一歩」は出していません（いまの状況は、まだ締めていない月で見られます）。");
  $("rwNote").textContent = notes.join(" ");
  $("loadingEl").style.display = "none";
  $("errEl").style.display = "none";
  $("bodyEl").style.display = "";
}

// ===== 読む =====
async function load(month) {
  const seq = ++loadSeq;
  $("loadingEl").style.display = ""; $("bodyEl").style.display = "none"; $("errEl").style.display = "none";
  try {
    const r = await getReportFn({ month });
    if (seq !== loadSeq) return; // 月が続けて変わったときは、最後の読み込みだけを使う
    data = r.data;
    render();
  } catch (e) {
    if (seq !== loadSeq) return;
    $("loadingEl").style.display = "none"; $("bodyEl").style.display = "none";
    $("errEl").style.display = "";
    $("errEl").innerHTML = `<div class="empty-state"><i class="ti ti-alert-triangle" aria-hidden="true"></i><p>報酬を読み込めませんでした。通信を確かめて、画面を読み込み直してください。（${esc(errText(e))}）</p></div>`;
  }
}

// ===== 請求の状況（2027-01-01）=====
let claims = null;          // 最後に読んだ getRewardClaims の結果
const cf = { slot: "support", state: "unclaimed", userId: "", month: "" }; // 絞り込み（最初は未請求だけ）
const claimOpt = () => ({ admin: claims.scope === "all", canClaim: claims.canClaim, closedMonths: claims.closedMonths });
const option = (v, label, cur) => `<option value="${esc(v)}"${v === cur ? " selected" : ""}>${esc(label)}</option>`;

function renderClaims() {
  const el = $("claimEl");
  const { admin, canClaim } = claimOpt();
  const inSlot = filterClaims(claims.rows, { slot: cf.slot });
  const rows = filterClaims(claims.rows, cf);
  const openMonths = monthChoices(Date.now(), 12).filter((m) => !claims.closedMonths.includes(m.value));
  $("claimCsvBtn").style.display = admin ? "" : "none";
  el.innerHTML = `<h3 style="font-size:14px;margin:8px 16px 0">月ごとの請求数</h3>${monthsHtml(claims.rows, claims.closedMonths, { admin })}
    ${admin ? `<div id="rcPaidForm" style="display:none;margin:12px 16px"></div>` : ""}
    ${admin ? `<h3 style="font-size:14px;margin:16px 16px 0">担当者ごと</h3>` : ""}${claimPeopleHtml(inSlot)}
    <h3 style="font-size:14px;margin:16px 16px 0" id="rcListTitle">案件ごと</h3>
    <div class="filter-bar" data-viewer-ok style="margin:8px 16px">
      <select id="rcState" aria-label="状態で絞る">${[["", "すべての状態"], ["unclaimed", "未請求"], ["claimed", "請求済み"], ["unpaid", "請求済み・支払い待ち"], ["paid", "支払い済み"], ["waiting", "まだ請求できない"], ["problem", "確かめる件"]].map(([v, l]) => option(v, l, cf.state)).join("")}</select>
      ${admin ? `<select id="rcUser" aria-label="担当者で絞る">${option("", "すべての担当者", cf.userId)}${claimPeople(inSlot).map((p) => option(p.userId, p.userName, cf.userId)).join("")}</select>` : ""}
      <select id="rcMonth" aria-label="請求した月で絞る">${option("", "請求した月：すべて", cf.month)}${claimMonths(inSlot).map((m) => option(m.month, `${monthLabel(m.month)}に請求`, cf.month)).join("")}</select>
      <select id="rcSlot" aria-label="区分">${Object.entries(CLAIM_SLOT_LABEL).map(([v, l]) => option(v, l, cf.slot)).join("")}</select>
      <span class="todo-hint" id="rcCount" style="margin:0">${rows.length}件・${yen(rows.reduce((s, r) => s + (r.claims.length ? r.claimed : r.due), 0))}</span>
    </div>
    ${claimRowsHtml(rows, claimOpt())}
    ${canClaim && rows.some((r) => r.state === "unclaimed") ? `<div class="filter-bar" id="rcBar" style="margin:12px 16px">
      <label for="rcClaimMonth" style="font-size:13px">請求した月（業務報告に入れた月）</label>
      <select id="rcClaimMonth">${openMonths.map((m) => option(m.value, m.label, openMonths[0].value)).join("")}</select>
      <button class="btn btn-primary" id="rcMark" type="button" disabled><i class="ti ti-lock" aria-hidden="true"></i> <span id="rcMarkText">選んだ件を請求済みにする</span></button></div>` : ""}
    <div id="rcCancelForm" style="display:none;margin:12px 16px">
      <label class="form-label" for="rcReason" id="rcReasonLabel">請求の記録を取り消す理由（記録に残ります）</label>
      <textarea class="form-control" id="rcReason" rows="2" maxlength="500"></textarea>
      <button class="btn btn-danger" id="rcCancelBtn" type="button" style="margin-top:8px">請求の記録を取り消す</button></div>`;
}
// 支払いの記録（2027-01-02・管理者だけ）。月ごとの表のボタンで開く。人は「全員」か1人
let paidForm = null; // { kind: "mark" | "undo", month, people }
function openPaidForm(kind, month) {
  const people = paidPeople(claims.rows, month, kind === "undo");
  if (!people.length) return;
  paidForm = { kind, month, people };
  const undo = kind === "undo";
  const el = $("rcPaidForm");
  el.style.display = "";
  el.innerHTML = `<p style="font-weight:700;margin:0 0 8px" id="rcPaidTitle">${esc(monthLabel(month))}に請求した分${undo ? "の、支払いの記録を取り消す" : "を、支払い済みにする"}</p>
    <div class="filter-bar" style="margin:0 0 8px"><label for="rcPaidUser" style="font-size:13px">対象</label>
      <select id="rcPaidUser">${people.map((p, i) => option(String(i), `${p.userName}（${p.ids.length}件・${yen(p.total)}${undo ? `・${p.dates.map(dLabel).join("と")}` : ""}）`, "0")).join("")}</select>
      ${undo ? "" : `<label for="rcPaidDate" style="font-size:13px">支払った日</label><input class="form-control" id="rcPaidDate" type="date" min="${esc(month)}-01" style="width:auto">`}</div>
    ${undo ? `<label class="form-label" for="rcPaidReason">取り消す理由（記録に残ります）</label><textarea class="form-control" id="rcPaidReason" rows="2" maxlength="500"></textarea>` : ""}
    <div style="margin-top:8px"><button class="btn ${undo ? "btn-danger" : "btn-primary"}" id="rcPaidBtn" type="button">${undo ? "支払いの記録を取り消す" : "支払い済みにする"}</button>
      <button class="btn btn-secondary" id="rcPaidClose" type="button">やめる</button></div>`;
  $("rcPaidUser").focus();
}
function submitPaid(btn) {
  const { kind, month, people } = paidForm;
  const p = people[Number($("rcPaidUser").value)];
  const base = { month, claimIds: p.ids, total: p.total };
  const who = `${monthLabel(month)}に請求した ${p.userId ? `${p.userName}さんの分` : "全員の分"}（${p.ids.length}件・合計 ${yen(p.total)}）`;
  if (kind === "undo") {
    const reason = $("rcPaidReason").value.trim();
    if (!reason) { toast("取り消す理由を入れてください"); return; }
    if (!confirm(`${who}の、${p.dates.map(dLabel).join("と")} に支払い済みにした記録を取り消し、支払い待ちに戻します。よろしいですか？`)) return;
    runClaim(btn, () => unpaidFn({ ...base, reason }), "支払いの記録を取り消しました");
    return;
  }
  const paidDate = $("rcPaidDate").value;
  if (!paidDate) { toast("支払った日を入れてください"); return; }
  const warn = p.problems ? `【注意】「確かめる件」が ${p.problems}件 入っています。\n\n` : "";
  if (!confirm(`${warn}${who}を、${dLabel(paidDate)} に支払い済みにします。\n\n振込が終わっていることを確かめましたか？ご本人の画面にも「支払い済み」と出ます。`)) return;
  runClaim(btn, () => paidFn({ ...base, paidDate }), `${p.ids.length}件を支払い済みにしました`);
}
const pickedKeys = () => [...document.querySelectorAll("[data-rc-pick]:checked")].map((x) => x.dataset.rcPick);
function updatePicked() {
  const keys = new Set(pickedKeys());
  const sum = claims.rows.filter((r) => keys.has(r.key)).reduce((s, r) => s + r.due, 0);
  if ($("rcMark")) $("rcMark").disabled = !keys.size;
  if ($("rcMarkText")) $("rcMarkText").textContent = keys.size ? `選んだ ${keys.size}件（${yen(sum)}）を請求済みにする` : "選んだ件を請求済みにする";
}
async function loadClaims() {
  try {
    claims = (await getClaimsFn({})).data;
    renderClaims();
  } catch (e) {
    claims = null;
    $("claimCsvBtn").style.display = "none";
    $("claimEl").innerHTML = `<div class="empty-state"><p>請求の状況を読み込めませんでした。画面を読み込み直してください。（${esc(errText(e))}）</p></div>`;
  }
}
async function runClaim(btn, fn, okMsg) {
  if (busy) return;
  busy = true; btn.disabled = true;
  try {
    const r = await fn();
    toast(r && r.data && r.data.practice ? "練習モードのため、実際には変えていません" : okMsg);
    await loadClaims();
  } catch (e) {
    toast(errText(e));
    await loadClaims(); // ほかの人が先に変えていることがあるので、いまの状態に戻す
  } finally { busy = false; }
}

// ===== 操作 =====
function csvDownload() {
  saveCsv(reportCsvRows({ people: data.report.people }, data.diffs), csvFileName(data.month));
}
function saveCsv(rows, name) {
  const blob = new Blob([csvText(rows)], { type: "text/csv;charset=utf-8" });
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = name;
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}

async function run(btn, fn, okMsg) {
  if (busy) return;
  busy = true; btn.disabled = true;
  try {
    const r = await fn();
    toast(r && r.data && r.data.practice ? "練習モードのため、実際には変えていません" : okMsg);
    await Promise.all([load(data.month), loadClaims()]);
  } catch (e) {
    toast(errText(e));
    btn.disabled = false;
  } finally { busy = false; }
}

function bindActions() {
  $("monthSel").addEventListener("change", () => {
    const m = $("monthSel").value;
    history.replaceState(null, "", `?month=${encodeURIComponent(m)}`);
    load(m);
  });
  $("csvBtn").addEventListener("click", csvDownload);
  $("claimCsvBtn").addEventListener("click", () => { if (claims) saveCsv(claimCsvRows(claims.rows), `報酬の請求の状況_${claims.nowMonth}.csv`); });
  $("claimEl").addEventListener("change", (ev) => {
    const t = ev.target;
    const key = { rcState: "state", rcUser: "userId", rcMonth: "month", rcSlot: "slot" }[t.id];
    if (key) {
      cf[key] = t.value;
      if (key === "slot") { cf.userId = ""; cf.month = ""; }
      if (key === "month" && t.value && ["unclaimed", "waiting"].includes(cf.state)) cf.state = ""; // 未請求には請求した月が無い＝必ず0件になる
      if (key === "state" && ["unclaimed", "waiting"].includes(t.value)) cf.month = "";
      renderClaims();
      $(t.id)?.focus();
      return;
    }
    if (t.id === "rcAll") document.querySelectorAll("[data-rc-pick]:not([data-rc-conflict])").forEach((x) => { x.checked = t.checked; });
    if (t.id === "rcAll" || t.dataset.rcPick) updatePicked();
  });
  document.addEventListener("click", (ev) => {
    const t = ev.target.closest && ev.target.closest("button");
    if (!t) return;
    if (t.dataset.rwToggle != null) {
      const row = document.querySelector(`tr[data-rw-detail="${t.dataset.rwToggle}"]`);
      const open = row.hidden;
      row.hidden = !open;
      t.setAttribute("aria-expanded", String(open));
      t.textContent = open ? "内訳を閉じる" : "内訳を見る";
    } else if (t.id === "closeBtn") {
      const m = data.month;
      const dt = diffTotals(data.diffs);
      const carryMsg = dt.count ? `\n\n締め後の差分（前の月までの分）${dt.count}件・合計 ${dt.net < 0 ? "−" : ""}${yen(Math.abs(dt.net))} も、この月の分として締めます。` : "";
      if (!claims) { toast("請求の状況を読み込めていないので、締められません。画面を読み込み直してください"); return; }
      const cm = claimMonths(claims.rows).find((x) => x.month === m) || { count: 0, total: 0 };
      const claimMsg = `\n\nこの月に請求済みの ${cm.count}件・合計 ${yen(cm.total)} も固定され、請求の追加も取り消しもできなくなります。`;
      if (!confirm(`${monthLabel(m)}を締めます。いまの数字（${data.report.totals.people}人・${data.report.totals.count}件・合計 ${yen(data.report.totals.total)}）が固定されます。${carryMsg}${claimMsg}\n\nよろしいですか？`)) return;
      run(t, () => closeFn({ month: m }), `${monthLabel(m)}を締めました`);
    } else if (t.id === "reopenOpenBtn") {
      $("reopenForm").style.display = "";
      $("reopenReason").focus();
    } else if (t.id === "reopenBtn") {
      const reason = $("reopenReason").value.trim();
      if (!reason) { toast("締めを外す理由を入れてください"); return; }
      if (!confirm(`${monthLabel(data.month)}の締めを外します。外した記録（理由つき）は残ります。よろしいですか？`)) return;
      run(t, () => reopenFn({ month: data.month, reason }), `${monthLabel(data.month)}の締めを外しました`);
    } else if (t.dataset.rcPerson) {
      cf.userId = claims.scope === "all" ? t.dataset.rcPerson : ""; cf.state = ""; cf.month = "";
      renderClaims();
      $("rcListTitle").scrollIntoView({ behavior: "smooth", block: "start" });
    } else if (t.id === "rcMark") {
      const items = pickedKeys(), m = $("rcClaimMonth").value;
      if (!items.length) { toast("請求済みにする件を選んでください"); return; }
      if (items.length > 100) { toast("一度に選べるのは100件までです"); return; }
      const rs = claims.rows.filter((r) => items.includes(r.key));
      const sum = rs.reduce((s, r) => s + r.due, 0);
      const dup = rs.filter((r) => r.conflict).map((r) => `#${r.caseNumber} ${r.officeName}`);
      const warn = dup.length ? `【注意】次の件は、別の人がもう請求しています。二重払いにならないか確かめてください。\n${dup.join("\n")}\n\n` : "";
      if (!confirm(`${warn}${items.length}件・合計 ${yen(sum)} を、${monthLabel(m)}に請求済みにします。\n\n請求済みにすると、ロックされます（取り消せるのは管理者だけです）。業務報告シートには入れましたか？`)) return;
      runClaim(t, () => markFn({ items, month: m }), `${items.length}件を請求済みにしました`);
    } else if (t.dataset.rcPaid) {
      openPaidForm(t.dataset.rcPaid, t.dataset.month);
    } else if (t.id === "rcPaidClose") {
      $("rcPaidForm").style.display = "none"; $("rcPaidForm").innerHTML = ""; paidForm = null;
    } else if (t.id === "rcPaidBtn") {
      submitPaid(t);
    } else if (t.dataset.rcCancel) {
      const row = claims.rows.find((r) => r.claims.some((c) => c.id === t.dataset.rcCancel));
      $("rcCancelForm").style.display = ""; $("rcCancelBtn").dataset.claimId = t.dataset.rcCancel;
      $("rcReasonLabel").textContent = `#${row.caseNumber} ${row.officeName}（${row.userName}さん）の請求の記録を取り消す理由（記録に残ります）`;
      $("rcReason").focus();
    } else if (t.id === "rcCancelBtn") {
      const reason = $("rcReason").value.trim();
      if (!reason) { toast("取り消す理由を入れてください"); return; }
      if (!confirm("請求の記録を取り消し、未請求に戻します。業務報告シートに入れた分は、別に直してください。よろしいですか？")) return;
      runClaim(t, () => cancelFn({ claimId: t.dataset.claimId, reason }), "請求の記録を取り消しました");
    } else if (t.id === "rateSaveBtn") {
      const p = parseRates({ performer: $("ratePerformer").value, trainee: $("rateTrainee").value, triage: $("rateTriage").value });
      if (!p.ok) { toast(p.error); return; }
      run(t, () => setDoc(doc(db, "appConfig", "settings"), { rewardRates: p.rates }, { merge: true }), "単価を保存しました");
    }
  });
}

// ===== 起動 =====
onAuthStateChanged(auth, async (u) => {
  if (!u || !u.email?.endsWith("@tadakayo.jp")) { location.href = "/index.html"; return; }
  const myRole = await gateRole(db, u);
  if (!myRole) return;
  applyViewerMode(myRole);
  $("userEmail").textContent = u.displayName || u.email;
  $("logoutBtn").addEventListener("click", () => signOut(auth).then(() => location.href = "/index.html"));
  bindActions();
  const q = new URLSearchParams(location.search).get("month");
  const month = isMonth(q) ? q : nowMonth;
  renderMonthSel(month, []);
  await Promise.all([load(month), loadClaims()]);
});
