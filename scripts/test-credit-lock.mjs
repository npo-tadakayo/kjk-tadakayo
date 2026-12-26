// 過入金の充当に使った出荷で、お預かり金が合わなくなる操作を止める（2026-12-26）
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { creditLinkText, creditChangeBlock, creditUsedShortText, paymentRemovalOf, applyBankPayments } from "../admin/js/supply-rules.js";
import * as PM from "../admin/js/pm-discount.js";
import { invoiceTotals } from "../admin/js/invoice-doc.js";
let n = 0;
const t = async (name, f) => { await f(); n++; console.log("ok ", name); };
const src = readFileSync(new URL("../admin/js/supply.js", import.meta.url), "utf8");
const cut = (a, b) => { const i = src.indexOf(a), j = src.indexOf(b, i); assert.ok(i > 0 && j > i, a); return src.slice(i, j); };
// 請求 10,000円（税込）・入金 30,000円・うち 15,000円を他へ充当（残りの過入金 5,000円）
const SRC = { _id: "a", status: "paid", priceTaxIncluded: true, items: [{ sku: "x", qty: 1, unitPrice: 10000, taxIncluded: true }],
  payments: [{ amount: 10000, date: "2026-11-01" }, { amount: 20000, date: "2026-11-02" }], overpayUsed: 15000 };
const total = invoiceTotals(SRC).total; // 税の扱いは正本の計算に任せる
SRC.overpayUsed = 30000 - total - 5000;
const DST = { status: "invoiced", creditApplied: 15000, creditFrom: [{ soNumber: "SH-1", amount: 10000 }, { soNumber: "SH-1", amount: 5000 }] };

await t("充当した側・された側を見分け、理由に相手の番号と、できない操作を書く", () => {
  assert.match(creditLinkText(DST), /（SH-1）の過入金を充当/); assert.match(creditLinkText(SRC), /ほかの請求に充当/);
  assert.match(creditChangeBlock(DST, "キャンセルにする"), /キャンセルにすると.*できません/);
  for (const s of [null, {}, { overpayUsed: 0, creditApplied: 0 }, { payments: SRC.payments }]) assert.equal(creditChangeBlock(s, "金額を変える"), "");
});
await t("充当元: 回した分が足りなくなる入金の取消・返金だけ止める", () => {
  const p = SRC.payments, R = (amount) => [{ amount, date: "2026-12-01" }];
  assert.equal(creditUsedShortText(SRC, { payments: p, refunds: R(5000) }), "", "残りの過入金ちょうどの返金はできる");
  assert.match(creditUsedShortText(SRC, { payments: p, refunds: R(5001) }), /足りなくなる/);
  assert.match(creditUsedShortText(SRC, { payments: [p[0]], refunds: [] }), /足りなくなる/);
  assert.equal(creditUsedShortText(SRC, { payments: p.concat(R(100)), refunds: [] }), "", "入金の追加はできる");
  assert.equal(creditUsedShortText({ ...SRC, overpayUsed: 0 }, { payments: [], refunds: [] }), "", "充当していなければ今までどおり");
  const lack = { ...SRC, overpayUsed: SRC.overpayUsed + 9000 }; // すでに足りない
  assert.equal(creditUsedShortText(lack, { payments: p.concat(R(100)), refunds: [] }), "", "埋める入金は記録できる");
  assert.match(creditUsedShortText(lack, { payments: p, refunds: R(1) }), /足りなくなる/);
  const old = { ...SRC, payments: undefined, paymentAmount: 30000, paidAt: "2026-11-02" }; // 旧形式の入金
  assert.match(creditUsedShortText(old, { payments: [], refunds: [] }), /足りなくなる/);
  assert.throws(() => paymentRemovalOf(SRC, p[1], "2026-12-26"), /足りなくなる/);
  assert.equal(paymentRemovalOf({ ...SRC, overpayUsed: 0 }, p[1], "2026-12-26").patch.payments.length, 1);
  assert.ok(applyBankPayments({ ...SRC, status: "invoiced" }, R(100)).patch);
});

// savePayments の実物を動かす
const saveCode = cut("async function savePayments(", "// 返金の記録（過入金を返した");
async function save(open, latest, list, refunds) {
  let w = null; const env = { payingShip: open, db: {}, currentUser: { email: "t" }, toast() {}, today: () => "2026-12-26", serverTimestamp: () => "ts",
    document: { getElementById: () => ({ classList: { remove() {} } }) }, doc: () => "ref", creditUsedShortText,
    runTransaction: async (_d, f) => f({ get: async () => ({ exists: () => !!latest, data: () => latest }), update: (_r, p) => { w = p; } }),
    payList: (s) => s.payments || [], refundList: (s) => s.refunds || [], shipStatusOf: (s) => s.status, shipTotalIncl: (s) => invoiceTotals(s).total, creditApplied: (s) => Number(s.creditApplied) || 0 };
  let error = ""; try { await new Function(...Object.keys(env), "a", `${saveCode}\nreturn savePayments(...a);`)(...Object.values(env), [open, list, "m", refunds]); } catch (e) { error = e.message; }
  return { w, error };
}
await t("入金・返金の記録: 最新の内容で決め、変わっていたら書かない", async () => {
  const base = { ...SRC, status: "invoiced", payments: [], overpayUsed: 0 }, add = [{ amount: total, date: "2026-12-20" }];
  let r = await save(base, base, add); assert.equal(r.error, ""); assert.equal(r.w.status, "paid"); assert.equal(r.w.paidAt, "2026-12-20");
  r = await save(base, { ...base, creditApplied: 1000 }, [{ amount: total - 1000, date: "2026-12-20" }]); assert.equal(r.w.status, "paid", "開いている間の充当も数える");
  r = await save({ ...base, status: "shipped" }, { ...base, status: "shipped" }, add); assert.equal(r.w.status, "shipped");
  r = await save({ ...base, status: "shipped" }, base, add); assert.equal(r.w.status, "paid", "開いている間に請求済になっていたら、発送済へ戻さない");
  for (const latest of [{ ...base, payments: [{ amount: 1, date: "x" }] }, { ...base, status: "canceled" }, null]) { r = await save(base, latest, add); assert.ok(r.error); assert.equal(r.w, null); }
  const p1 = { amount: 500, date: "2026-12-01" }; r = await save({ ...base, payments: [p1] }, { ...base, payments: [{ date: "2026-12-01", amount: 500 }] }, [p1, ...add]); assert.equal(r.error, "", "項目の並び順だけの違いは同じとみなす");
  r = await save(SRC, SRC, SRC.payments, [{ amount: 6000, date: "2026-12-20" }]); assert.match(r.error, /足りなくなる/); assert.equal(r.w, null);
});
await t("値引きを入れる・外す: 充当に使った出荷では止める（本番の関数と練習モードの両方・書き込みの前）", () => {
  assert.equal(PM.shipmentPmBlockedByCredit(SRC), true); assert.equal(PM.shipmentPmBlockedByCredit(DST), true);
  for (const s of [null, {}, { overpayUsed: 0 }]) assert.equal(PM.shipmentPmBlockedByCredit(s), false);
  for (const [f, head] of [["functions/index.js", "exports.setShipmentDiscount"], ["admin/js/practice-stubs.js", "async setShipmentDiscount(d)"]]) {
    const c = readFileSync(new URL(`../${f}`, import.meta.url), "utf8"), b = c.slice(c.indexOf(head));
    const i = b.indexOf("PM.shipmentPmBlockedByCredit(s)"); assert.ok(i > 0 && i < b.indexOf("tx.update(ref"), f);
  }
});
await t("画面: キャンセル・金額の修正・種別の変更は、書き込む前に最新の内容で確かめる", () => {
  const c = cut("async function doCancelShipment(){", "orderPlan.kind===\"ask\"){"); assert.ok(c.indexOf('creditChangeBlock(cur, "キャンセルにする")') > c.indexOf("runTransaction"));
  const e = cut("async function saveShipEdit(){", "tx.update(shipRef"); assert.match(e, /if\(items && shipTotalIncl\(\{ \.\.\.cur, \.\.\.patch \}\)!==shipTotalIncl\(cur\)\)\{ const bad=creditChangeBlock\(cur/);
  const k = cut("async function doChangeShipType(){", "tx.update(ref, patch)"); assert.match(k, /creditChangeBlock\(snap\.data\(\), "請求先を変える"\)/);
  for (const f of ["openCancelShipModal", "openShipTypeModal"]) assert.match(src.slice(src.indexOf(`function ${f}(`)).slice(0, 900), /creditChangeBlock\(s, /, f);
});
console.log(`OK test-credit-lock: ${n} 件合格`);
