// 後払いの案件で伴走支援がまだのときの請求書の確認（admin/js/invoice-support-rules.js・2026-12-26）
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { invoiceBeforeSupportConfirmText as ask, payMethodOf } from "../admin/js/invoice-support-rules.js";
let n = 0;
const t = (name, f) => { f(); n++; console.log("ok ", name); };
const read = (p) => readFileSync(new URL(`../${p}`, import.meta.url), "utf8");
const FEE = [{ sku: "cir415a-01", qty: 3 }, { sku: "support-fee", qty: 1 }];
const ship = (o = {}) => ({ status: "shipped", payMethod: "after", items: FEE, ...o });

t("後払い・支援がまだ → 聞く。状態の名前と、進んでよい場合を書く", () => {
  for (const status of [1, 2, 3, 5, 6, 7]) assert.match(ask(ship(), { status, payMethod: "after" }), /お支払いは「伴走支援の後」の案件です/, `状態${status}`);
  assert.match(ask(ship(), { status: 4 }), /「失注」になっています/);
  const x = ask(ship(), { status: 7, payMethod: "after" });
  assert.match(x, /「伴走支援待ち」/); assert.match(x, /先にお支払い/); assert.match(x, /［キャンセル］/);
  assert.ok(ask(ship(), { status: "7", payMethod: "after" }), "状態が文字でも同じ");
});
t("支援が終わっていれば聞かない", () => {
  for (const status of [8, 9, 10, 11, 12, 13]) assert.equal(ask(ship(), { status, payMethod: "after" }), null, `状態${status}`);
});
t("前払いは聞かない。その出荷の申込みの値を優先し、無ければ案件の値", () => {
  assert.equal(ask(ship({ payMethod: "before" }), { status: 7, payMethod: "after" }), null);
  assert.equal(ask(ship({ payMethod: null }), { status: 7, payMethod: "before" }), null);
  assert.ok(ask(ship({ payMethod: "after" }), { status: 7, payMethod: "before" }), "2回目の申込みで案件の値が変わっても、先の出荷は後払いのまま");
  assert.match(ask(ship({ payMethod: null }), { status: 7 }), /お支払い方法の記録がない/);
  assert.equal(payMethodOf(null, null), "");
});
t("請求書をメールで送ったあと、続けて請求済にするときは聞かない", () => {
  assert.equal(ask(ship({ invoiceMailedAt: "2026-12-26" }), { status: 7 }), null);
});
t("伴走支援費が無い請求・請求済み・案件が読めないときは聞かない", () => {
  assert.equal(ask(ship({ items: [{ sku: "cir415a-01", qty: 3 }] }), { status: 7 }), null);
  assert.equal(ask(ship({ items: undefined }), { status: 7 }), null);
  for (const status of ["invoiced", "paid", "canceled"]) assert.equal(ask(ship({ status }), { status: 7 }), null, status);
  assert.equal(ask(ship(), null), null); assert.equal(ask(null, { status: 7 }), null);
  assert.equal(ask(ship(), {}), null, "状態が無い");
});
t("請求書を出す3つの場所（請求済にする・メール・印刷）が、書き込みの前に聞く", () => {
  const sup = read("admin/js/supply.js"), prt = read("admin/js/supply-print.js");
  const a = sup.indexOf("if(supAsk && !confirm(supAsk)) return;");
  assert.ok(a > sup.indexOf("async function doInvoiceReport") && a < sup.indexOf("const r = await markInvoiced(db, s._id"));
  const fn = sup.slice(sup.indexOf("async function doInvoiceReport"), a);
  assert.ok(!/await getDoc\(doc\(db,"cases"/.test(fn), "押したあとに案件を読んで待たせない");
  assert.match(sup, /invReportCtx\.kase = kase;/);
  assert.ok(prt.includes('if(kind==="invoice" && !confirmInvoiceBeforeSupport()) return;'), "メール");
  assert.ok(prt.includes('if(type==="invoice" && !confirmInvoiceBeforeSupport()) return;'), "印刷");
  assert.ok(prt.includes('docInvoiceCase = type==="invoice" ? ci.kase : null;'), "案件を渡す");
});
t("動き: ［キャンセル］で止まる・［OK］で進む・別の出荷の案件は使わない・後追い報告では聞かない", () => {
  const sup = read("admin/js/supply.js"), from = sup.indexOf("  // 後払いの案件で伴走支援がまだなら確かめる"), to = sup.indexOf("  // 請求書の発行日（2026-10-19 #6）", from);
  assert.ok(from > 0 && to > from);
  const run = (answer, { ctxId = "s1", only = false } = {}) => { const asked = [];
    const ret = new Function("invoiceBeforeSupportConfirmText", "s", "invReportCtx", "invReportOnly", "confirm", `${sup.slice(from, to)}\nreturn "続行";`)(
      ask, { _id: "s1", ...ship() }, { id: ctxId, kase: { status: 7 } }, only, (m) => { asked.push(m); return answer; });
    return [ret, asked.length]; };
  assert.deepEqual(run(false), [undefined, 1]); assert.deepEqual(run(true), ["続行", 1]);
  assert.deepEqual(run(false, { ctxId: "s2" }), ["続行", 0]); assert.deepEqual(run(false, { only: true }), ["続行", 0]);
});
console.log(`OK test-invoice-support-rules: ${n} 件合格`);
