// 過入金の充当: 請求書を出した出荷だけに、最新の内容で、充当元と充当先を1回で書く（2026-12-26）
// supply.js の canApplyCredit〜doApplyCredit をそのまま切り出し、書き込む内容を確かめる
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
let n = 0;
const t = async (name, f) => { await f(); n++; console.log("ok ", name); };
const src = readFileSync(new URL("../admin/js/supply.js", import.meta.url), "utf8");
const from = src.indexOf("async function doApplyCredit(){"), head = src.indexOf("const CREDIT_NOT_INVOICED_MSG="), to = src.indexOf("// ===== 未集金の催促メール", from);
assert.ok(head > 0 && from > head && to > from);
const sum = (a) => (a || []).reduce((x, r) => x + (Number(r.amount) || 0), 0);

async function apply(target, amount, latest = {}) {
  const SRC = { _id: "src", soNumber: "SH-1", bill: "A", total: 10000, payments: [{ amount: 60000, date: "2026-11-01" }], status: "paid" };
  const writes = {}, toasts = [], els = {};
  const el = (id) => (els[id] ||= { style: {}, classList: { add() {}, remove() {} }, textContent: "" });
  const tr = { dataset: { id: "src" }, querySelector: (q) => (q === ".cs-use" ? { checked: true } : { value: String(amount) }) };
  const total = (s) => s.total, applied = (s) => Number(s.creditApplied) || 0, net = (s) => sum(s.payments) - sum(s.refunds);
  const env = {
    creditTargetShip: target, payingShip: null, shipments: [SRC, target], db: {}, currentUser: { email: "t@example.com" },
    document: { getElementById: el, querySelectorAll: () => [tr] }, confirm: () => true, toast: (m) => toasts.push(m),
    payRemain: (s) => Math.max(0, total(s) - applied(s) - net(s)), creditBalanceOf: (s) => net(s) - total(s) - (s.overpayUsed || 0),
    billToKey: (s) => s.bill, billToOf: (s) => s.bill, yen: (v) => `¥${v}`, today: () => "2026-12-26", serverTimestamp: () => "ts",
    doc: (_d, _c, id) => id,
    runTransaction: async (_d, f) => { const buf = {}; // 失敗したら何も書かない
      const r = await f({ get: async (id) => { assert.equal(Object.keys(buf).length, 0, "読むのは書く前"); const base = id === "src" ? SRC : target; return { exists: () => true, data: () => ({ ...base, ...(latest[id] || {}) }) }; }, update: (id, p) => { buf[id] = p; } });
      Object.assign(writes, buf); return r; },
    creditApplied: applied, shipTotalIncl: total, netPaid: net, payList: (s) => s.payments || [], shipStatusOf: (s) => s.status,
  };
  await new Function(...Object.keys(env), `${src.slice(head, src.indexOf("function openCreditModal(s){"))}\n${src.slice(from, to)}\nreturn doApplyCredit();`)(...Object.values(env));
  return { write: writes.dst, source: writes.src, toast: toasts[0], error: els.creditError?.textContent || "" };
}
const dst = (o = {}) => ({ _id: "dst", soNumber: "SH-2", bill: "A", total: 30000, status: "shipped", payments: [], ...o });

await t("発送済・下書き・キャンセル済みには充当しない（何も書かず、理由を出す）", async () => {
  for (const status of ["shipped", "draft", "requested", "canceled"]) {
    const r = await apply(dst({ status }), 10000);
    assert.equal(r.write, undefined, status); assert.equal(r.source, undefined, status); assert.match(r.error, /請求済にする/); assert.equal(r.toast, undefined);
  }
  assert.match(src, /function openCreditModal\(s\)\{\n  if\(!canApplyCredit\(s\)\)\{ alert/);
});
await t("入金の履歴の窓: 発送済ではボタンを出さず、順番を案内する", () => {
  assert.match(src, /if\(!canApplyCredit\(s\)\) cbox\.innerHTML \+= /); assert.match(src, /cbtn\.style\.display = canApplyCredit\(s\) \? "" : "none";/);
});
await t("開いている間に変わっていたら、充当元も充当先も書かない", async () => {
  const inv = dst({ status: "invoiced" });
  for (const latest of [{ dst: { status: "canceled" } }, { dst: { total: 5000 } }, { dst: { bill: "B" } }, { src: { overpayUsed: 45000 } }, { src: { bill: "B" } }]) {
    const r = await apply(inv, 10000, latest); assert.ok(r.error, JSON.stringify(latest)); assert.equal(r.write, undefined); assert.equal(r.source, undefined);
  }
});
await t("ほかの人の充当があとから入っていても消さず、足し合わせる", async () => {
  const r = await apply(dst({ status: "invoiced" }), 10000, { dst: { creditApplied: 5000, creditFrom: [{ soNumber: "SH-9", amount: 5000 }] }, src: { overpayUsed: 3000 } });
  assert.equal(r.write.creditApplied, 15000); assert.equal(r.write.creditFrom.length, 2); assert.equal(r.source.overpayUsed, 13000);
});
await t("請求済への充当は今までどおり（残額あり→請求済・残額0→入金済と入金日）", async () => {
  let r = await apply(dst({ status: "invoiced" }), 10000); assert.equal(r.error, ""); assert.equal(r.write.status, "invoiced"); assert.equal(r.write.paidAt, ""); assert.equal(r.source.overpayUsed, 10000);
  r = await apply(dst({ status: "invoiced" }), 30000); assert.equal(r.write.status, "paid"); assert.equal(r.write.paidAt, "2026-12-26");
  assert.match(r.toast, /入金済になりました/);
  r = await apply(dst({ status: "invoiced", payments: [{ amount: 20000, date: "2026-12-01" }] }), 10000); assert.equal(r.write.paidAt, "2026-12-01");
});
await t("「請求済にする」の直後に開く充当の画面には、請求済になった内容を渡す", () => {
  assert.match(src, /cur = \{ \.\.\.r\.latest, \.\.\.r\.patch \};/); assert.match(src, /creditBalanceForBillTo\(cur\)>0\) openCreditModal\(cur\)/);
});
console.log(`OK test-credit-apply: ${n} 件合格`);
