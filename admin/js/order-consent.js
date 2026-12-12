// admin/js/order-consent.js — 「見積もり必須・承諾書のサイン＝発注」の画面側の判定と文面（2026-11-12）。
// 設計: 06_介護情報基盤事業/docs/改善1_承諾書で発注_設計書_20261112.md（決定は CRM改善2_計画_20261112.md §2.1 発1〜発6）。
// 純粋関数だけを置く（DOM・Firestore に触れない）。テスト: node scripts/test-order-consent.mjs
// 呼び出し元: quote-admin.js（承諾書の印刷・紙の受け取り）／case-detail.js・kanban.js（状態の選択の制限）／consent-admin.js（表示）
//
// スイッチ appConfig/settings.orderByConsent（既定オフ）が切れているあいだ、ここの関数はどれも「今までどおり」を返す。
// 練習モードでは練習DBの appConfig/settings を読む（fs.js が練習DBへ切り替える。本番の設定は読まない・変えない）。
import { orderByConsentOn, ORDER_RECEIVED_VIA, isValidYmd, cleanSignedName } from "./order-consent-rules.js";
import { yen } from "./money-format.js"; // 円の表示の正本（2026-12-12 CRM改良 2-2b・決定22・23）

export { orderByConsentOn, ORDER_RECEIVED_VIA };

// ===== 状態の選択の制限（発5）=====
// 受注前（1 新規受信・2 確認中）の案件を、3〜12 に手で進める選択肢を選べなくする（3 だけ止めても 5 に飛ばせば抜けられるため）。
// すでに 3 以上の案件の操作は今までどおり。管理者だけ、理由を書けば変えられる（対応記録に残す）。
// 4（失注）・13（完了）からも、受注前のまま（発注の承諾書 orderConsentToken も受注日 orderedAt も無い）なら 3〜12 へは進めない
// （失注・完了をはさむと承諾書なしで受注確定に進めてしまうため・2026-11-12 レビュー 中-1）。
// 新しい流れを入れる前から受注していた進行中の案件（orderConsentToken は無いが orderedAt がある）は止めない。
export const ORDER_GATED_FROM = [1, 2];
export const ORDER_REOPEN_FROM = [4, 13];
export const ORDER_GATED_TO = [3, 5, 6, 7, 8, 9, 10, 11, 12];
export const STATUS_BLOCKED_TEXT =
  "受注前（新規受信・確認中、または承諾書も受注日も無い失注・完了）の案件は、手で受注確定より先に進められません。"
  + "見積もりカードの「署名済みの承諾書を受け取った（受注確定にする）」で受注確定にしてください（管理者は理由を書けば変えられます）";
export const STATUS_REASON_PROMPT =
  "受注前の案件を、承諾書なしで手で進めます（管理者の例外）。\n理由を入れてください（対応記録に「手動で状態を変更（理由: …）」と残ります）";

/**
 * 有効な受注（発注の承諾書か受注日）があるか。
 * 出荷をキャンセルして見積もり確認中に戻した案件（cases.shipCancelRevert・点検9・ship-cancel-case.js）は、
 * 戻したあとに新しい受注が入る（受注日 orderedAt が入り直す）までは、残っている承諾書のトークンを「有効な発注の承諾」と数えない
 * （トークンは履歴として残す。「確認中→失注→受注確定」で承諾書なしに抜けられないように・2026-11-12 PR #81 検収）。
 */
export function hasActiveOrder(caseData) {
  if (!caseData) return false;
  if (caseData.orderedAt) return true;
  if (caseData.shipCancelRevert) return false;
  return !!caseData.orderConsentToken;
}

/** 受注前として扱うか（1・2 は常に。4・13 は有効な受注〔発注の承諾書か受注日〕が無いとき） */
export function isBeforeOrder(from, caseData) {
  const f = Number(from) || 1;
  if (ORDER_GATED_FROM.includes(f)) return true;
  if (ORDER_REOPEN_FROM.includes(f)) return !hasActiveOrder(caseData);
  return false;
}

/** 手で状態を変えてよいか。{kind:"ok"} ／ {kind:"reason"}（管理者・理由が要る）／ {kind:"blocked", message}。caseData は案件（4・13 の判定に使う） */
export function statusChangeGuard({ from, to, orderByConsent, isAdmin, caseData } = {}) {
  if (!orderByConsent) return { kind: "ok" };
  const t = Number(to);
  if (!isBeforeOrder(from, caseData) || !ORDER_GATED_TO.includes(t)) return { kind: "ok" };
  if (isAdmin) return { kind: "reason", message: STATUS_REASON_PROMPT };
  return { kind: "blocked", message: STATUS_BLOCKED_TEXT };
}

/** 選べなくする状態の番号（管理者は選べる＝空。スイッチが切れていれば空） */
export function blockedStatusOptions({ from, orderByConsent, isAdmin, caseData } = {}) {
  if (!orderByConsent || isAdmin) return [];
  return isBeforeOrder(from, caseData) ? [...ORDER_GATED_TO] : [];
}

// ===== 事前確認タブの「伴走支援だけの承諾書」（2026-12-02）=====
// 新しい流れでは、署名は発注の承諾書（伴走支援および機器購入・発注書を兼ねる）の1回だけ。
// 受注前の案件で伴走支援だけの承諾書に署名をもらっても受注にはならず、発注の承諾書をもう一度もらうことになる
// （#556 で起きた取り違え）。受注前の案件では、事前確認タブから伴走支援だけの承諾書を出せなくする。
// 承諾書なしで受注確定になっている移行中の案件（3 以上）は今までどおり出せる。
export const SUPPORT_CONSENT_BEFORE_ORDER_TEXT =
  "この案件はまだ受注前です。承諾書は、見積もりの承諾（発注）のときに「発注の承諾書」で1回だけいただきます"
  + "（伴走支援の承諾も兼ねます）。対応記録タブの見積もりカードの「承諾書を印刷」か、事業所に見積もりページの"
  + "「この内容で発注へ進む」から署名してもらってください。";
export const SUPPORT_CONSENT_PENDING_BEFORE_ORDER_TEXT =
  "この署名依頼は伴走支援だけの承諾書で、署名をもらっても受注にはなりません。"
  + "依頼を取り消して、見積もりカードの「承諾書を印刷」（発注の承諾書）に切り替えてください。";
export const SUPPORT_CONSENT_SIGNED_BEFORE_ORDER_TEXT =
  "署名済みですが、これは伴走支援だけの承諾書なので受注にはなりません。"
  + "見積もりカードの「承諾書を印刷」で発注の承諾書をいただくと、受注確定になります。";
export const SUPPORT_CONSENT_BLOCKED_ALERT =
  "受注前の案件では、ここから承諾書を出せません。見積もりカードの「承諾書を印刷」（発注の承諾書）を使ってください。";

/** 事前確認タブから伴走支援だけの承諾書を出せなくするか（スイッチがオンで、受注前の案件のとき） */
export function supportConsentBlocked({ orderByConsent, caseData } = {}) {
  if (!orderByConsent || !caseData) return false;
  return isBeforeOrder(caseData.status, caseData);
}

/** 管理者の例外のとき、対応記録に足す1行 */
export function manualStatusNote(reason) {
  return `手動で状態を変更（理由: ${String(reason || "").trim()}）`;
}

// ===== 紙の承諾書の受け取り（発2）=====
export const RECEIVED_VIA_OPTIONS = Object.entries(ORDER_RECEIVED_VIA).map(([value, label]) => ({ value, label }));

/**
 * 「署名済みの承諾書を受け取った（受注確定にする）」の入力 → staffAcceptQuote に渡す値（検査に通らなければ {error}）。
 * 申込者名・受付日は承諾書の署名者名・受け取った日と同じにする（サーバーも承諾書の値で上書きする）。
 */
export function buildPaperConsentPayload(form, todayYmd) {
  const f = form || {};
  const signedName = cleanSignedName(f.signedName);
  if (!signedName) return { error: "承諾書に署名した方のお名前を入れてください" };
  if (signedName.length > 100) return { error: "署名者のお名前は100文字までにしてください" };
  if (!isValidYmd(f.receivedDate)) return { error: "承諾書を受け取った日を正しく入れてください（YYYY-MM-DD）" };
  if (isValidYmd(todayYmd) && f.receivedDate > todayYmd) return { error: "承諾書を受け取った日が未来の日付になっています" };
  const receivedVia = Object.prototype.hasOwnProperty.call(ORDER_RECEIVED_VIA, f.receivedVia) ? f.receivedVia : "other";
  if (f.preferredDate && !isValidYmd(f.preferredDate)) return { error: "希望日を正しく入れてください（YYYY-MM-DD）" };
  const channel = receivedVia === "fax" ? "fax" : receivedVia === "email" ? "email" : "other";
  const consent = { signedName: signedName.slice(0, 100), receivedDate: f.receivedDate, receivedVia };
  if (f.reconsent) return { payload: { quoteId: f.quoteId, reconsent: true, consent } };
  return {
    payload: {
      quoteId: f.quoteId,
      acceptedName: consent.signedName, channel, receivedDate: f.receivedDate,
      payMethod: f.payMethod === "before" ? "before" : "after",
      preferredDate: f.preferredDate || "",
      note: String(f.note || "").trim().slice(0, 1000),
      sendMail: !!f.sendMail,
      groupQuoteIds: [...new Set((f.groupQuoteIds || []).filter((id) => id && id !== f.quoteId))],
      consent,
    },
  };
}

// ===== 受注確認のご連絡（承諾書 v1.2 §6・2026-11-12 スイッチ前の点検）=====
// §6「当法人が受注確認のご連絡をお送りした時点で、発注の内容による契約が成立します」。紙の道では、確認メールが
// 受注確認のご連絡になる。メールを送らない・送れなかったときは、手で連絡するよう画面に出す（サーバーは Chat にも出す）。
export const PAPER_MAIL_LABEL = "受注確認のメール（承諾書のアドレス入り）を事業所へ送る";
export const PAPER_MAIL_NOTE = "承諾書 第6条では、当法人からの「受注確認のご連絡」で契約が成立します。メールを送らない場合は、電話などで受注を確認した旨を事業所へお伝えください。";
/**
 * 紙の承諾書で受注確定にしたあと、受注確認のご連絡を手でするよう促す文。要らなければ ""。
 * @param {{consentNo?:string, ok?:boolean, mail?:"sent"|"failed"|"off"}} sum  summarizeAcceptResult の結果に consentNo を足したもの
 */
export function orderConfirmFollowupText(sum) {
  const s = sum || {};
  if (!s.consentNo || s.ok === false || s.mail === "sent") return "";
  return "事業所へ受注確認のメールを送っていません（または送れませんでした）。承諾書 第6条では「受注確認のご連絡」で契約が成立します。"
    + "電話などで受注を確認した旨を事業所へお伝えし、対応記録に残してください。";
}

// ===== 発注の承諾書の表示 =====
const METHOD_LABEL = { paper_order: "紙", web_order: "オンライン", paper: "紙", web: "オンライン" };
export function consentMethodLabel(method) { return METHOD_LABEL[method] || "—"; }
export function isOrderConsent(r) { return !!r && r.kind === "order"; }

const ymdOf = (ts) => {
  try {
    const d = ts?.toDate ? ts.toDate() : (ts instanceof Date ? ts : (ts ? new Date(ts) : null));
    if (!d || Number.isNaN(d.getTime())) return "";
    return d.toLocaleDateString("sv-SE", { timeZone: "Asia/Tokyo" });
  } catch { return ""; }
};

/**
 * 発注の承諾書（consentRequests の kind:"order"）→ 案件詳細に出す1行の材料。
 * 日付は紙なら受け取った日、オンラインなら署名の日時（JST）。
 */
export function orderConsentLine(rec) {
  if (!isOrderConsent(rec)) return null;
  const s = rec.signed || {};
  const paper = s.method === "paper_order";
  const date = paper ? (s.receivedDate || "") : ymdOf(s.signedAt);
  const quotes = (Array.isArray(rec.quotes) ? rec.quotes : []).map((q) => `${q.estNo || "見積"} 第${q.version || "—"}版`);
  const via = paper && s.receivedVia ? `・${ORDER_RECEIVED_VIA[s.receivedVia] || "その他"}` : "";
  return {
    displayNo: rec.displayNo || "",
    signer: s.name || "",
    date,
    method: `${consentMethodLabel(s.method)}${via}`,
    quotes,
    version: (rec.document && rec.document.version) || "",
    retake: !!rec.retakeOf,
    text: `署名者 ${s.name || "—"}／${paper ? "受け取った日" : "署名日"} ${date || "—"}／${consentMethodLabel(s.method)}${via}／${quotes.join("・") || "—"}／条文の版 ${(rec.document && rec.document.version) || "—"}`,
  };
}

// ===== 承諾書の印刷（見積番号・版・品目・台数・金額入り。まとめ見積もりは全事業所を1枚に）=====
// 品番 → 表示名（functions/index.js の PRODUCT_NAMES と同じ）
export const PRODUCT_NAMES = {
  "cir415a-01": "介護情報基盤 汎用カードリーダ CIR415A",
  "cir315a-02": "介護情報基盤 汎用カードリーダ CIR315A（Type-A）",
  "cir315a-04": "介護情報基盤 汎用カードリーダ CIR315A（Type-C）",
};
const escH = (s) => String(s ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

/** 見積もり1件の品目の行（「CIR415A … 補助対象 2台＋追加 1台」） */
export function itemsText(items, nameOf = (sku) => PRODUCT_NAMES[sku] || sku) {
  const list = Array.isArray(items) ? items : [];
  const rows = list.map((i) => {
    const sub = Number(i && i.subsidyQty) || 0, ext = Number(i && i.extraQty) || 0;
    if (sub + ext <= 0) return "";
    return `${nameOf(i.sku)}：${sub + ext}台（補助対象 ${sub}台${ext ? `＋追加 ${ext}台` : ""}）`;
  }).filter(Boolean);
  return rows.length ? rows.join("、") : "—";
}

/**
 * 印刷用の承諾書の HTML（新しいタブに書き込む。外部の読み込みなし）。
 * @param {object} p
 * @param {object} p.document  条文（admin/js/consent-document.js の CONSENT_DOCUMENT＝現行の版）
 * @param {object[]} p.quotes  見積もり（_id または id・estNo・version・officeName・corpName・items・amounts・validUntil）
 * @param {string} [p.printedYmd]
 * @param {(sku:string)=>string} [p.nameOf]
 * @param {boolean} [p.practice] 練習モードの印を付ける
 */
export function buildOrderConsentPrintHtml({ document: d, quotes, printedYmd = "", nameOf, practice = false } = {}) {
  const list = Array.isArray(quotes) ? quotes : [];
  const corp = (list.find((q) => q && q.corpName) || {}).corpName || "";
  const total = list.reduce((s, q) => s + (Number(q && q.amounts && q.amounts.totalIncl) || 0), 0);
  const self = list.reduce((s, q) => s + (Number(q && q.amounts && q.amounts.selfPay) || 0), 0);
  const rows = list.map((q) => `
      <tr>
        <td>${escH(q.estNo || "")}<br><span class="sub">第${escH(q.version ?? "—")}版${ymdOf(q.validUntil) ? `・有効期限 ${escH(ymdOf(q.validUntil))}` : ""}</span></td>
        <td>${escH(q.officeName || "")}</td>
        <td>${escH(Number(q.amounts && q.amounts.ownReaderIncl) > 0
          // カードリーダーは事業所が自分で購入（0台・2026-11-28）。品目の欄に購入済みと伴走支援費だけであることを書く
          ? `カードリーダーは事業所で購入済み（${yen(q.amounts.ownReaderIncl)}・税込）・接続サポート等経費（伴走支援費）のみ`
          : (q.amounts && q.amounts.noAccompany === true) ? `${itemsText(q.items, nameOf)}（接続サポート等経費（伴走支援費）なし・カードリーダーのみ）` : itemsText(q.items, nameOf))}</td>
        <td class="num">${yen(q.amounts && q.amounts.totalIncl)}<br><span class="sub">自己負担 ${yen(q.amounts && q.amounts.selfPay)}</span></td>
      </tr>`).join("");
  const sections = (d && Array.isArray(d.sections) ? d.sections : [])
    .map((s) => `<h3>${escH(s.title)}</h3><p>${escH(s.body)}</p>`).join("");
  return `<!doctype html><html lang="ja"><head><meta charset="utf-8"><title>${escH(d && d.title)}</title>
<style>
  @page { size: A4; margin: 14mm; }
  body { font-family: "Hiragino Sans","Noto Sans JP",sans-serif; color:#1a1613; font-size:10.5pt; line-height:1.7; margin:0; }
  .wrap { max-width: 182mm; margin: 0 auto; padding: 8mm 0; }
  h1 { font-size: 14pt; text-align:center; margin: 0 0 4mm; }
  h2 { font-size: 11pt; margin: 5mm 0 2mm; border-bottom:1px solid #999; }
  h3 { font-size: 10.5pt; margin: 3mm 0 1mm; }
  p { margin: 0 0 2mm; }
  table { width:100%; border-collapse: collapse; font-size: 9.5pt; }
  th, td { border:1px solid #999; padding: 4px 6px; vertical-align: top; text-align:left; }
  th { background:#f1eee7; }
  td.num { text-align:right; white-space:nowrap; }
  .sub { font-size: 8.5pt; color:#555; }
  .to { font-size: 11pt; margin-bottom: 3mm; }
  .sign { margin-top: 5mm; border:1.5px solid #333; padding: 4mm 5mm; break-inside: avoid; page-break-inside: avoid; }
  .sign-block { break-inside: avoid; page-break-inside: avoid; }
  .sign-block h2 { break-after: avoid; page-break-after: avoid; }
  .sign .line { display:flex; gap:6mm; margin: 3mm 0; align-items:flex-end; }
  .sign .line span.l { min-width: 28mm; }
  .sign .line span.b { flex:1; border-bottom: 1px solid #333; height: 7mm; }
  .note { font-size: 9pt; color:#444; }
  .practice { border:2px solid #C99A00; background:#FFF4C2; padding: 2mm 4mm; font-weight:700; margin-bottom: 3mm; }
  .tools { text-align:right; margin-bottom: 4mm; }
  @media print { .tools { display:none; } }
</style></head><body><div class="wrap">
  <div class="tools"><button type="button" onclick="window.print()">印刷する</button></div>
  ${practice ? `<div class="practice">練習モードで作った承諾書です（本番の発注には使えません）</div>` : ""}
  <h1>${escH(d && d.title)}</h1>
  <div class="to">${escH(corp)} 御中${list.length > 1 ? `（${list.length}事業所）` : list[0] && list[0].officeName ? `　${escH(list[0].officeName)}` : ""}</div>
  <h2>本書に表示する見積書（発注の内容）</h2>
  <table>
    <thead><tr><th style="width:22%">見積番号・版</th><th style="width:22%">事業所</th><th>品目・台数</th><th style="width:18%">金額（税込）</th></tr></thead>
    <tbody>${rows}</tbody>
    ${list.length > 1 ? `<tfoot><tr><th colspan="3" style="text-align:right">合計（${list.length}事業所）</th><td class="num"><strong>${yen(total)}</strong><br><span class="sub">自己負担 ${yen(self)}</span></td></tr></tfoot>` : ""}
  </table>
  <p class="note">見積書の内容（品目・台数・金額）が変わった場合は、変更後の見積書であらためて本書をいただきます。</p>
  ${d && d.preamble ? `<p>${escH(d.preamble)}</p>` : ""}
  ${sections}
  <div class="sign-block">
  <h2>確認・承諾</h2>
  <p>${escH(d && d.consent_statement)}</p>
  <p class="note">利用規約: ${escH(d && d.terms_url)}　／　プライバシーポリシー: ${escH(d && d.privacy_url)}</p>
  <div class="sign">
    <div class="line"><span class="l">署名日</span><span class="b"></span><span>年</span><span class="b" style="flex:.4"></span><span>月</span><span class="b" style="flex:.4"></span><span>日</span></div>
    <div class="line"><span class="l">事業所名</span><span class="b"></span></div>
    <div class="line"><span class="l">ご署名（お名前）</span><span class="b"></span></div>
    <div class="line"><span class="l">役職</span><span class="b"></span></div>
  </div>
  </div>
  <p class="note" style="margin-top:3mm">ご署名のうえ、FAX・郵送・メール（読み取った画像）のいずれかでお送りください。届いた日をもって発注を受け付け、受注確認のご連絡をお送りします。</p>
  <p class="note">${escH(d && d.issuer)}<br>${escH(d && d.issuer_detail)}</p>
  <p class="note">条文の版 ${escH(d && d.version)}${printedYmd ? `　／　印刷日 ${escH(printedYmd)}` : ""}</p>
</div></body></html>`;
}
