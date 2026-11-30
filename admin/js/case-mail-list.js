// 案件詳細の「送ったメール／受け取ったメール」の一覧（2026-11-30・受け取ったメールの取り込み）。
// 送ったメール＝送信記録 mailLog（Functions が送るたびに書く。caseIds に案件の ID）、
// 受け取ったメール＝対応記録のうち、受信箱から自動で取り込んだもの（type email_in・source inbound_mail）。
// 純粋関数（DOM・Firestore に触らない部分）と、描く関数だけを置く。テスト: scripts/test-case-mail-list.mjs
//
// 状態: 送信済／届いていない（mailLog.status === 'bounced'）／返事あり（送ったあとに受け取ったメールがある）。受け取ったメールは「受信」。
// ⚠ 一覧に出るのは、この仕組みを本番に出したあとに送った・受け取ったメールだけ（それ以前の送信は対応記録の「Gmail送信」で見る）。

const ms = (v) => {
  if (!v) return 0;
  if (typeof v.toMillis === "function") return v.toMillis();
  if (typeof v.seconds === "number") return v.seconds * 1000;
  const t = new Date(v).getTime();
  return Number.isFinite(t) ? t : 0;
};

/** 一覧の行を作る（新しい順） */
export function mailListRows(mailLogs, activities) {
  const inbound = (activities || []).filter((a) => a && a.type === "email_in" && a.source === "inbound_mail")
    .map((a) => ({
      at: ms(a.occurredAt), dir: "in", state: "受信",
      who: (String(a.body || "").match(/^差出人:\s*(.+)$/m) || [])[1] || "",
      subject: String(a.subject || "").replace(/^メール受信:\s*/, ""),
    }));
  const outs = (mailLogs || []).map((l) => {
    const at = l.sentAtMs || ms(l.sentAt);
    let state = "送信済";
    if (l.status === "bounced") state = "届いていない";
    else if (inbound.some((i) => i.at > at)) state = "返事あり";
    return { at, dir: "out", state, who: l.to || "", subject: l.subject || "",
      note: l.status === "bounced" && l.bounce ? (l.bounce.reason || "") : "" };
  });
  return [...outs, ...inbound].sort((a, b) => b.at - a.at);
}

const esc = (s) => String(s ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
const fmt = (t) => (t ? new Date(t).toLocaleString("ja-JP", { timeZone: "Asia/Tokyo", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit" }) : "—");
const BADGE = { "送信済": "mail-st-sent", "届いていない": "mail-st-bounced", "返事あり": "mail-st-replied", "受信": "mail-st-in" };

/** 一覧の HTML（表。スマホ幅では横にスクロール） */
export function mailListHtml(rows) {
  if (!rows.length) return `<p class="mail-list-empty">まだありません（この一覧は 2026-11-30 の改修を本番に出したあとのメールから記録します。それより前の送信は対応記録の「Gmail送信」を見てください）</p>`;
  return `<div class="table-wrap"><table class="mail-list"><thead><tr><th>日時</th><th>向き</th><th>相手</th><th>件名</th><th>状態</th></tr></thead><tbody>`
    + rows.map((r) => `<tr><td>${esc(fmt(r.at))}</td><td>${r.dir === "out" ? "送った" : "受け取った"}</td><td>${esc(r.who)}</td>`
      + `<td>${esc(r.subject)}</td><td><span class="mail-st ${BADGE[r.state] || ""}"${r.note ? ` title="${esc(r.note)}"` : ""}>${esc(r.state)}</span>`
      + `${r.note ? `<div class="mail-st-note">${esc(r.note)}</div>` : ""}</td></tr>`).join("")
    + `</tbody></table></div>`;
}
