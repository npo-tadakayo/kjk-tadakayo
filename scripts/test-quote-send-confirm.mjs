// 見積書を送る前の確認画面（admin/js/quote-send-confirm.js・2026-12-13 U8）のテスト。node scripts/test-quote-send-confirm.mjs
// Firebase・エミュレータには触れない。確かめること:
//   1. 確認の中身（宛先・件名・添付名・見積番号・版・合計・プラン・押せるか・押せない理由）
//   2. 件名がサーバー（functions/index.js の quoteMailText）の件名と同じ文字になる（ソースから本物の関数を取り出して比べる）
//   3. 画面の結線: 「送付／再送」と「PDFを保存して送付」が確認を通る・作成/変更/値引きに宛先の行・サーバーの dryRun
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { confirmSummary, mailSubject, confirmHtml, PDF_NO_EMAIL_REASON, NO_EMAIL_REASON, BAD_EMAIL_REASON, DETAIL_ERROR_TEXT } from "../admin/js/quote-send-confirm.js";
import { yen } from "../admin/js/money-format.js";

const require = createRequire(import.meta.url);
const rd = (p) => readFileSync(new URL(`../${p}`, import.meta.url), "utf8");
let n = 0;
const t = (name, fn) => { try { fn(); n++; } catch (e) { console.error(`NG ${name}`); throw e; } };

const Q = { _id: "q1", estNo: "EST-2026-0452", version: 2, plan: "houmon", planLabel: "訪問・通所・短期滞在系", amounts: { totalIncl: 123456 }, contactEmail: "old@example.test" };
const K = { contactEmail: " NEW@Example.test " };

t("初回の送付: 宛先は案件のいまのメール（前後の空白なし・全角は半角へ。サーバーと同じ整え方）・件名に【再送】なし・添付は 見積番号.pdf", () => {
  const s = confirmSummary(Q, K, { resend: false });
  assert.equal(s.to, "NEW@Example.test");
  assert.equal(s.subject, "【NPO法人タダカヨ】お見積書（EST-2026-0452）をお送りします");
  assert.equal(s.attachmentName, "EST-2026-0452.pdf");
  assert.equal(s.estNo, "EST-2026-0452");
  assert.equal(s.version, 2);
  assert.equal(s.total, yen(123456));
  assert.equal(s.planLabel, "訪問・通所・短期滞在系");
  assert.equal(s.canSend, true);
  assert.equal(s.reason, "");
});
t("再送: 件名の頭に【再送】", () => {
  const s = confirmSummary(Q, K, { resend: true });
  assert.equal(s.subject, "【再送】【NPO法人タダカヨ】お見積書（EST-2026-0452）をお送りします");
  assert.equal(s.resend, true);
});
t("resend を省くと、送付済み（mailedAt）なら再送・未送付なら初回", () => {
  assert.equal(confirmSummary({ ...Q, mailedAt: { seconds: 1 } }, K).resend, true);
  assert.equal(confirmSummary(Q, K).resend, false);
});
t("宛先が空: 押せない・理由は決めた文", () => {
  for (const k of [{ contactEmail: "" }, {}, null]) {
    const s = confirmSummary({ ...Q, contactEmail: "" }, k, { resend: false });
    assert.equal(s.canSend, false);
    assert.equal(s.to, "");
    assert.equal(s.reason, "連絡先のメールが未登録のため送れません。『連絡先を直す』から入れてください。");
    assert.equal(s.reason, NO_EMAIL_REASON);
  }
});
t("宛先の形が正しくない: 押せない・別の理由", () => {
  const s = confirmSummary(Q, { contactEmail: "not-an-email" });
  assert.equal(s.canSend, false);
  assert.equal(s.reason, BAD_EMAIL_REASON);
});
t("案件にメールが無くても、見積もりに残るメールがあれば再送の宛先にする（サーバーの to ‖ contactEmail と同じ）", () => {
  assert.equal(confirmSummary(Q, {}).to, "old@example.test");
});
t("PDFを保存して送る流れ（flow:pdf）: 宛先は見積もりの contactEmail（サーバーの saveQuotePdf と同じ）・【再送】は付けない", () => {
  const s = confirmSummary({ ...Q, mailedAt: { seconds: 1 } }, K, { flow: "pdf" });
  assert.equal(s.to, "old@example.test");
  assert.equal(s.resend, false);
  assert.ok(!s.subject.startsWith("【再送】"));
});
t("プランの名前: 保存した planLabel が無ければ plan から", () => {
  assert.equal(confirmSummary({ ...Q, planLabel: "" }, K).planLabel, "訪問・通所・短期滞在系（居宅介護支援を含む）");
  assert.equal(confirmSummary({ ...Q, planLabel: "", plan: "" }, K).planLabel, "");
});

// ---- 件名はサーバーと同じ ----
// functions/index.js の quoteMailText を、ソースから取り出して本物のまま動かす（写しを作らない）
const ix = rd("functions/index.js");
const i0 = ix.indexOf("function quoteMailText("), i1 = ix.indexOf("async function quoteMailPlan(");
assert.ok(i0 > 0 && i1 > i0, "quoteMailText の位置");
const src = ix.slice(i0, i1).replace(/\/\/ 職員の送付[\s\S]*$/, "");
const QuoteGuard = require("../functions/quote-mail-guard.js");
const OrderLink = require("../functions/quote-order-link.js");
const serverText = new Function("QuoteGuard", "OrderLink", "yen", `${src}\nreturn quoteMailText;`)(QuoteGuard, OrderLink, yen);
t("件名: サーバーの quoteMailText の件名と同じ文字（初回・再送・長い見積番号・改行の混じった見積番号・絵文字）", () => {
  const nos = ["EST-2026-0452", "", "A".repeat(60), "EST-1\r\nBcc: x@example.test", "あ😀い".repeat(20), "  空白  ", "EST\t2"];
  for (const estNo of nos) for (const resend of [false, true]) {
    const q = { ...Q, estNo };
    assert.equal(mailSubject(estNo, resend), serverText(q, { resend }).subject, JSON.stringify([estNo, resend]));
    assert.equal(confirmSummary(q, K, { resend }).subject, serverText(q, { resend }).subject);
  }
});

// ---- 画面の HTML ----
t("確認の HTML: dialog・aria-modal・aria-labelledby・4項目・2つのボタン・詳細を見る。押せないときは理由と無効のボタン。値はエスケープ", () => {
  const h = confirmHtml(confirmSummary({ ...Q, estNo: "<b>1</b>" }, K), { hasFix: true });
  assert.match(h, /role="dialog" aria-modal="true" aria-labelledby="qscTitle"/);
  assert.match(h, /id="qscTitle"/);
  for (const id of ["qscTo", "qscSubject", "qscAttach", "qscSend", "qscCancel", "qscFix", "qscDetailBtn"]) assert.ok(h.includes(`id="${id}"`), id);
  assert.ok(h.includes("この内容で送る") && h.includes("やめる") && h.includes("連絡先を直す") && h.includes("詳細を見る"));
  assert.ok(!h.includes("<b>1</b>") && h.includes("&lt;b&gt;1&lt;/b&gt;"), "見積番号をエスケープ");
  assert.ok(!/id="qscSend" disabled/.test(h) && !h.includes("qscReason"));
  const ng = confirmHtml(confirmSummary({ ...Q, contactEmail: "" }, {}), { hasFix: false });
  assert.ok(/id="qscSend" disabled/.test(ng) && ng.includes(NO_EMAIL_REASON) && !ng.includes("qscFix"));
  assert.ok(/id="qscDetailBtn"[^>]*disabled/.test(ng), "送れないときは「詳細を見る」も押せない");
  assert.ok(!/id="qscDetailBtn"[^>]*disabled/.test(h), "送れるときは押せる");
  const sp = confirmSummary({ ...Q, contactEmail: "" }, { contactEmail: "x@a.jp" }, { flow: "pdf" });
  assert.equal(sp.canSend, false);
  assert.equal(sp.reason, "見積もりに宛先のメールがありません。案件詳細の『連絡先を直す』で入れてから、この画面を開き直してください。");
  assert.equal(sp.reason, PDF_NO_EMAIL_REASON);
  assert.ok(DETAIL_ERROR_TEXT.split("。").filter(Boolean).length === 2, "取り寄せの失敗の文は2文");
});

// ---- 結線 ----
const qa = rd("admin/js/quote-admin.js"), qp = rd("admin/quote-print.html"), cd = rd("admin/js/case-detail.js"), ps = rd("admin/js/practice-stubs.js");
t("結線: 見積もりカードの送付/再送のボタンは確認を通り、「この内容で送る」で初めて resend する。直接 resend を呼ぶボタンは無い", () => {
  assert.match(qa, /data-resend-id\]"\)\.forEach\(\(btn\) => \{\s*btn\.addEventListener\("click", \(\) => confirmResend\(/);
  assert.ok(!/addEventListener\("click", \(\) => resend\(/.test(qa));
  assert.match(qa, /onSend: \(\) => resend\(quoteId\)/);
  assert.match(qa, /dryRun: true/);
  assert.match(qa, /ctx\.openEditContact/);
  assert.match(cd, /openEditContact: openEditContactModal/);
});
t("結線: 見積書の画面の「PDFを保存して事業所へ送付」は確認を通る。「PDFを保存のみ」は今のまま", () => {
  assert.match(qp, /getElementById\("sendBtn"\)\.addEventListener\("click", confirmThenSend\)/);
  assert.match(qp, /getElementById\("saveOnlyBtn"\)\.addEventListener\("click", \(\) => saveOrSend\(false\)\)/);
  assert.match(qp, /onSend: \(\) => saveOrSend\(true\)/);
  assert.match(qp, /dryRun: true, flow: "pdf"/);
});
t("結線: 作成・変更・値引きの「メールで知らせる」の下に宛先の行（別の確認画面は出さない）", () => {
  assert.equal((qa.match(/\$\{mailToLineHtml\(/g) || []).length, 3);
  assert.ok(qa.includes("宛先が未登録です"));
});
t("結線: サーバー（resendQuoteMail）は dryRun で送らず・書かず、送る道と同じ quoteMailPlan を通る。練習モードの代役も dryRun は送らない", () => {
  const fn = ix.slice(ix.indexOf("exports.resendQuoteMail = onCall("), ix.indexOf("// ===== スタッフが電話等で受けた相談から"));
  const dry = fn.slice(fn.indexOf("if (dryRun === true) {"), fn.indexOf("try {"));
  assert.ok(dry.includes("return { dryRun: true") && !/sendGmail|\.update\(|\.add\(|\.set\(/.test(dry));
  assert.ok(fn.indexOf("quoteMailPlan(q, { flow, toOverride })") < fn.indexOf("if (dryRun === true)"), "下見も送る道も同じ作り方");
  assert.ok(!/reserveQuoteMailSlot|QuoteRateLimit/.test(fn), "職員の再送は1日の上限に数えない（今のまま）");
  const stub = ps.slice(ps.indexOf("async resendQuoteMail("), ps.indexOf("async saveQuotePdf("));
  const sd = stub.slice(stub.indexOf("if (dryRun === true) {"), stub.indexOf("if (!q.pdfPath)"));
  assert.ok(sd.includes("return { dryRun: true") && !/updateDoc|activity\(|logSent/.test(sd));
});

console.log(`OK test-quote-send-confirm: ${n} 件合格`);
