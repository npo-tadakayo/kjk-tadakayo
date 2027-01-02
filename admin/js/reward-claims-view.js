// 「伴走実績・報酬」画面の「請求の状況」（2027-01-01）。担当者ごと・案件ごとに、請求済みか未請求かを出す。
// 純粋関数（HTML の文字列を作るだけ）。読み書きは rewards.js。テスト: scripts/test-reward-claim.mjs
import { ROLE_LABEL, CLAIM_SLOT_LABEL, CLAIM_STATE_LABEL, CLAIM_PROBLEM, claimPeople, claimMonths } from "./reward-core.js";
import { esc } from "./html-escape.js";
import { yen } from "./money-format.js";

/** 支払った日の表示（2027-01-15 → 2027/1/15） */
export const dLabel = (d) => (/^\d{4}-\d{2}-\d{2}$/.test(d || "") ? `${d.slice(0, 4)}/${Number(d.slice(5, 7))}/${Number(d.slice(8))}` : "—");
const mLabel = (m) => (/^\d{4}-\d{2}$/.test(m || "") ? `${m.slice(0, 4)}年${Number(m.slice(5))}月` : "—");
export const CLAIM_SHOW = 300; // 一覧に一度に出す件数（残りは件数だけ。人や状態で絞って見る）
export const REASON_TEXT = Object.freeze({ "no-invoice": "請求書がまだありません", "no-record": "実施の記録がありません" });

/** 絞り込み。state は "" 全部／"problem" 確かめる件／"unpaid" 支払い待ち／"paid" 支払い済み／状態の名前。month は請求した月 */
export function filterClaims(rows, f = {}) {
  return (rows || []).filter((r) => (!f.slot || r.slot === f.slot) && (!f.userId || r.userId === f.userId)
    && (!f.state || (f.state === "paid" ? r.claims.some((c) => c.paidDate) : f.state === "unpaid" ? r.claims.some((c) => !c.paidDate) : f.state === "problem" ? CLAIM_PROBLEM.includes(r.state) || r.conflict : r.state === f.state))
    && (!f.month || r.claims.some((c) => c.month === f.month)));
}

/** 月ごとの表の「支払い」の欄。ボタンは管理者だけ */
function paidCell(m, admin) {
  const days = m.paidDates.map(dLabel).join("・");
  const text = !m.paidCount ? "まだ" : m.paidCount === m.count ? `<span class="badge badge-3">支払い済み</span> ${esc(days)}`
    : `一部だけ（${m.paidCount}件・${yen(m.paidTotal)}）${esc(days)}`;
  const b = (kind, label) => ` <button class="btn btn-secondary" type="button" data-rc-paid="${kind}" data-month="${esc(m.month)}" style="font-size:11px;padding:2px 8px">${label}</button>`;
  return text + (admin ? (m.paidCount < m.count ? b("mark", "支払い済みにする…") : "") + (m.paidCount ? b("undo", "支払いを取り消す…") : "") : "");
}

/** 請求した月ごとの件数（毎月の締めの確認に使う） */
export function monthsHtml(rows, closedMonths, { admin } = {}) {
  const closed = new Set(closedMonths || []);
  const list = claimMonths(rows);
  if (!list.length) return `<p class="todo-hint" style="margin:8px 16px">請求済みの記録は、まだありません。</p>`;
  return `<div class="table-wrap"><table id="rcMonths"><thead><tr><th>請求した月</th><th class="num">伴走支援</th><th class="num">振り分け</th><th class="num">請求数の合計</th><th class="num">金額</th><th class="num">人数</th><th>締め</th><th>支払い</th></tr></thead><tbody>${
    list.map((m) => `<tr data-claim-month="${esc(m.month)}"><td>${esc(mLabel(m.month))}</td><td class="num">${m.support}件</td><td class="num">${m.triage}件</td><td class="num">${m.count}件</td><td class="num">${yen(m.total)}</td><td class="num">${m.people}人</td><td>${closed.has(m.month) ? "締め済み" : "まだ"}</td><td>${paidCell(m, admin)}</td></tr>`).join("")
  }</tbody></table></div>`;
}

/** 担当者ごとの 請求済み・未請求 */
export function peopleHtml(rows) {
  const list = claimPeople(rows);
  if (!list.length) return "";
  const s = (k) => list.reduce((a, p) => a + p[k], 0);
  return `<div class="table-wrap"><table id="rcPeople"><thead><tr><th>担当者</th><th class="num">請求済み</th><th class="num">未請求</th><th class="num">まだ請求できない</th><th class="num">確かめる件</th><th></th></tr></thead><tbody>${
    list.map((p) => `<tr data-claim-person="${esc(p.userId)}"><td>${esc(p.userName)}</td><td class="num">${p.claimedCount}件・${yen(p.claimedTotal)}</td><td class="num"${p.unclaimedCount ? ' style="font-weight:700"' : ""}>${p.unclaimedCount}件・${yen(p.unclaimedTotal)}</td><td class="num">${p.waiting}件</td><td class="num">${p.problems}件</td>
      <td><button class="btn btn-secondary" type="button" data-rc-person="${esc(p.userId)}" data-viewer-ok style="font-size:12px;padding:4px 10px">案件を見る</button></td></tr>`).join("")
  }<tr class="rw-total"><td><strong>合計</strong></td><td class="num"><strong>${s("claimedCount")}件・${yen(s("claimedTotal"))}</strong></td><td class="num"><strong>${s("unclaimedCount")}件・${yen(s("unclaimedTotal"))}</strong></td><td class="num"><strong>${s("waiting")}件</strong></td><td class="num"><strong>${s("problems")}件</strong></td><td></td></tr></tbody></table></div>`;
}

/** この行を、いま見ている人が請求済みにできるか（別の人の請求がある案件は管理者だけ） */
export const canPick = (r, { canClaim, admin }) => !!canClaim && r.state === "unclaimed" && (admin || !r.conflict);

const badge = (r) => {
  const cls = r.state === "claimed" ? "badge-3" : CLAIM_PROBLEM.includes(r.state) ? "badge-reply-late" : "";
  const lock = r.claims.length ? '<i class="ti ti-lock" aria-hidden="true"></i> ' : "";
  return `<span class="badge ${cls}" data-claim-state="${esc(r.state)}">${lock}${esc(CLAIM_STATE_LABEL[r.state] || r.state)}</span>${
    r.conflict ? ' <span class="badge badge-reply-late">別の人が請求済み</span>' : ""}${
    r.reason && REASON_TEXT[r.reason] ? `<br><span class="todo-hint">${esc(REASON_TEXT[r.reason])}</span>` : ""}`;
};

/** 案件ごとの一覧 */
export function rowsHtml(rows, opt) {
  const { admin, closedMonths } = opt;
  const closed = new Set(closedMonths || []);
  if (!rows.length) return `<div class="empty-state"><p>当てはまる案件はありません。</p></div>`;
  const shown = rows.slice(0, CLAIM_SHOW);
  const pickable = shown.some((r) => canPick(r, opt) && !r.conflict); // 「別の人が請求済み」の件は、まとめて選べない（1件ずつ）
  return `<div class="table-wrap"><table id="rcRows"><thead><tr><th>${pickable ? '<input type="checkbox" id="rcAll" aria-label="出ている未請求の件をすべて選ぶ">' : ""}</th><th>案件</th>${admin ? "<th>担当者</th>" : ""}<th>役</th><th>実施日</th><th>請求書の日</th><th class="num">報酬</th><th>状態</th><th>請求した月</th></tr></thead><tbody>${
    shown.map((r) => `<tr data-claim-key="${esc(r.key)}"><td>${canPick(r, opt) ? `<input type="checkbox" data-rc-pick="${esc(r.key)}"${r.conflict ? " data-rc-conflict" : ""} aria-label="#${esc(r.caseNumber)} ${esc(r.officeName)} を選ぶ">` : ""}</td>
      <td>${r.caseId ? `<a href="/case-detail.html?id=${esc(encodeURIComponent(r.caseId))}" data-viewer-ok>#${esc(r.caseNumber)} ${esc(r.officeName || "（事業所名なし）")}</a>` : esc(r.officeName || "（案件が不明）")}${r.serviceType ? `<br><span class="todo-hint">${esc(r.serviceType)}</span>` : ""}</td>
      ${admin ? `<td>${esc(r.userName)}</td>` : ""}<td>${esc(r.roles.map((x) => ROLE_LABEL[x] || x).join("・") || (r.slot === "triage" ? CLAIM_SLOT_LABEL.triage : "—"))}</td>
      <td>${esc(r.recordDate || "—")}</td><td>${esc(r.invoiceDate || "—")}</td>
      <td class="num">${r.due ? yen(r.due) : "—"}${r.claims.length && r.claimed !== r.due ? `<br><span class="todo-hint">請求 ${yen(r.claimed)}</span>` : ""}</td><td>${badge(r)}</td>
      <td>${r.claims.map((c) => `${esc(mLabel(c.month))}${c.paidDate ? `<br><span class="badge badge-3" data-rc-paid-date="${esc(c.paidDate)}">支払い済み ${esc(dLabel(c.paidDate))}</span>` : ""}${admin && !c.paidDate && !closed.has(c.month) ? ` <button class="btn btn-secondary" type="button" data-rc-cancel="${esc(c.id)}" style="font-size:11px;padding:2px 8px">取り消す…</button>` : ""}`).join("<br>") || "—"}</td></tr>`).join("")
  }</tbody></table></div>${rows.length > shown.length ? `<p class="todo-hint" style="margin:8px 16px">ほか ${rows.length - shown.length} 件。担当者や状態で絞ると出ます。</p>` : ""}`;
}
