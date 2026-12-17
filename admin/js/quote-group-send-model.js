// 合計見積書の「まとめて事業所へ送付」の、送る前の確認の中身を作る（2026-12-13 第4弾 U9c）。純粋関数だけ（DOM・Firestore を使わない）。
// 判定そのものは quote-group-send-rules.js（サーバーの staffSendQuoteGroupMail と同じ）。ここは画面に出す形にするだけ。
// 画面の部品は quote-group-send-ui.js（PDF を作る・確認を出す・通ごとに送る）。
import { esc } from "./html-escape.js";
import { yen } from "./money-format.js";
import { normalizeEmail } from "./normalize.js"; // 宛先の整え方はサーバーと同じ
import { splitSendable, splitParts, recipientCandidates, groupMailSubject, isResendMail, expiredOffices, REASONS } from "./quote-group-send-rules.js";

/**
 * 合計見積書の画面のデータ（loadQuoteGroupData の rows）から、事業所の材料を作る。
 * 宛先の候補は案件のいまのメール（無ければ見積もりのメール）。
 */
export function officesFromRows(rows) {
  return (Array.isArray(rows) ? rows : []).filter((r) => r && r.quote).map((r) => ({
    caseId: r.kase && r.kase._id,
    officeName: r.quote.officeName || (r.kase && r.kase.officeName) || "",
    groupIndex: r.quote.groupIndex,
    contactEmail: (r.kase && r.kase.contactEmail) || "",
    quote: { ...r.quote, id: r.quote._id || r.quote.id },
  }));
}

// サーバー（staffSendQuoteGroupMail）の「1通のPDFの合計」の上限（base64 の文字数。10MB 相当）。サーバー側の値は変えない
export const MAX_PART_BASE64 = 13_400_000;

/**
 * 1通に付けるPDFの合計が上限を超える通を、事業所を半分ずつに分けて収める（1事業所になるまで）。
 * 合計見積書のPDF（totalLen）はどの通にも付くので、どの通でも足して数える。1事業所でも超えるなら、そのまま（サーバーが断る）。
 * @param {object[][]} chunks 通ごとの事業所
 * @param {(office:object)=>number} sizeOf 事業所1件の見積書PDF（base64）の文字数
 * @param {number} totalLen 合計見積書PDF（base64）の文字数
 * @returns {object[][]}
 */
export function fitParts(chunks, sizeOf, totalLen, limit = MAX_PART_BASE64) {
  const size = (ofs) => ofs.reduce((a, o) => a + (Number(sizeOf(o)) || 0), Number(totalLen) || 0);
  const split = (ofs) => {
    if (ofs.length <= 1 || size(ofs) <= limit) return [ofs];
    const mid = Math.ceil(ofs.length / 2);
    return [...split(ofs.slice(0, mid)), ...split(ofs.slice(mid))];
  };
  return (Array.isArray(chunks) ? chunks : []).flatMap(split);
}

const gi = (o) => (o.groupIndex == null || !Number.isFinite(Number(o.groupIndex)) ? 9999 : Number(o.groupIndex));

/** 合計見積書PDFの添付名。まとめ全体の先頭の見積番号から作る（サーバーと同じ決め方。どの通でも同じ名前） */
export function totalPdfName(offices) {
  const first = (Array.isArray(offices) ? offices : []).filter((o) => o && o.quote).sort((a, b) => gi(a) - gi(b))[0];
  return first ? `${first.quote.estNo}-total.pdf` : "";
}

/**
 * 送る計画。送る事業所と送らない事業所（理由つき）に分け、送る事業所を1通10事業所までに分ける（nowMs は期限の判定の現在時刻。fit があれば10MB超の通をさらに分ける）。
 * @returns {{ send:object[], skipped:object[], expired:{office:object, ymd:string}[], parts:{part:number, parts:number, offices:object[], resend:boolean, subject:string, attachmentNames:string[], total:number}[],
 *   candidates:{email:string, officeNames:string[], isDefault:boolean}[], totalName:string, grandTotal:number, count:number }}
 */
export function buildSendPlan(offices, nowMs, fit) {
  const list = (Array.isArray(offices) ? offices : []).filter(Boolean);
  const { send, skipped } = splitSendable(list, nowMs);
  // 1事業所でも期限切れがあれば、まとめ全体を送らない（2026-12-17）。画面は計画の expired を見て直し方の窓を出し、PDFも作らない
  const expired = expiredOffices(list, nowMs);
  let chunks = splitParts(send);
  // PDFを作ったあとは、10MBを超える通を自動で分け直す（fit = { sizeOf, totalLen, limit? }）
  if (fit && typeof fit.sizeOf === "function") chunks = fitParts(chunks, fit.sizeOf, fit.totalLen, fit.limit);
  const totalName = totalPdfName(list);
  const parts = chunks.map((ofs, i) => {
    const quotes = ofs.map((o) => o.quote);
    const resend = isResendMail(quotes);
    return {
      part: i + 1, parts: chunks.length, offices: ofs, resend,
      subject: groupMailSubject({ count: ofs.length, part: i + 1, parts: chunks.length, resend }),
      attachmentNames: [...quotes.map((q) => `${q.estNo}.pdf`), totalName],
      total: quotes.reduce((a, q) => a + (Number(q.amounts && q.amounts.totalIncl) || 0), 0),
    };
  });
  return {
    send, skipped, parts, totalName, expired,
    candidates: recipientCandidates(list, normalizeEmail),
    grandTotal: parts.reduce((a, p) => a + p.total, 0),
    count: send.length,
  };
}

/** 確認の画面（quote-send-confirm.js の confirmHtml）に渡す中身。HTML はエスケープ済み */
export function groupConfirmSummary(plan) {
  const p = plan || { parts: [], candidates: [], skipped: [], count: 0, grandTotal: 0, totalName: "" };
  let canSend = true, reason = "";
  if (!p.count) { canSend = false; reason = REASONS.no_quotes; }
  else if (!p.candidates.length) { canSend = false; reason = REASONS.no_recipient; }
  const toHtml = p.candidates.length
    ? `<span id="qscToChoices" role="radiogroup" aria-label="宛先" style="display:grid;gap:4px">${p.candidates.map((c, i) =>
      `<label style="display:flex;gap:6px;align-items:flex-start;cursor:pointer"><input type="radio" name="qscTo" value="${esc(c.email)}"${c.isDefault ? " checked" : ""} data-idx="${i}">`
      + `<span><b>${esc(c.email)}</b>${c.officeNames.length ? `<br><small>${esc(c.officeNames.join("、"))} の連絡先</small>` : ""}</span></label>`).join("")}</span>`
    : `<b id="qscTo" style="color:#c02828">未登録</b>`;
  const many = p.parts.length > 1;
  const subjectHtml = `<span id="qscSubject">${p.parts.map((x) => `<span style="display:block">${many ? `${x.part}通目: ` : ""}${esc(x.subject)}</span>`).join("")}</span>`;
  const attachHtml = `<span id="qscAttach">${p.parts.map((x) =>
    `<span style="display:block">${many ? `${x.part}通目（${x.offices.length}事業所）: ` : ""}${esc(x.attachmentNames.join("、"))}</span>`).join("")}`
    + `<small style="display:block">※${esc(p.totalName)} が合計見積書です${many ? "（どの通にも付けます）" : ""}</small></span>`;
  const officeLines = p.parts.flatMap((x) => x.offices.map((o) => `${esc(o.officeName || "（事業所名未登録）")} ${esc(yen(o.quote.amounts && o.quote.amounts.totalIncl))}`));
  const estHtml = `<span id="qscEst">${p.count}事業所／合計 ${esc(yen(p.grandTotal))}（税込）`
    + (many ? `／${p.parts.length}通に分けて送ります` : "")
    + `<small style="display:block">${officeLines.join("<br>")}</small></span>`;
  const skippedHtml = p.skipped.length
    ? `<br><b>送らない事業所:</b> ${p.skipped.map((s) => `${esc(s.office.officeName || "（事業所名未登録）")}（${esc(s.reason)}）`).join("、")}`
    : "";
  const resendHtml = p.parts.some((x) => x.resend) ? `<br>すでに送った見積書だけの通は、件名の頭に【再送】が付きます。` : "";
  return {
    title: many ? `まとめて事業所へ送ります（${p.parts.length}通）` : "まとめて事業所へ送ります",
    noteHtml: `送る前に、宛先と内容をご確認ください。送った記録は各事業所の対応記録に残り、取り消せません。${resendHtml}${skippedHtml}`,
    toHtml, subjectHtml, attachHtml, estHtml,
    resend: false, canSend, reason,
  };
}
