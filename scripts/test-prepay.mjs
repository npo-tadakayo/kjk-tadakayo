// 「前払い」の印（admin/js/prepay.js）のテスト。node scripts/test-prepay.mjs
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
const { isPrepay, prepayBadgeHtml } = await import("../admin/js/prepay.js");
let n = 0;
const t = (name, fn) => { try { fn(); n++; } catch (e) { console.error(`✗ ${name}`); throw e; } };
const before = { status: 3, payMethod: "before" }, after = { status: 3, payMethod: "after" };

t("案件が前払いなら出す", () => { assert.equal(isPrepay(before), true); assert.ok(prepayBadgeHtml(before).includes(">前払い<")); });
t("支援の後・記録なし・案件なしは出さない", () => {
  for (const c of [after, {}, { payMethod: null }, { payMethod: "" }, null, undefined]) { assert.equal(isPrepay(c), false); assert.equal(prepayBadgeHtml(c), ""); }
});
t("案件に記録が無いときは、出荷の記録で分かる（#764 の形）", () => {
  assert.equal(isPrepay({}, [{ status: "draft", payMethod: "before" }]), true);
  assert.equal(isPrepay({}, [{ status: "shipped", payMethod: "after" }, { status: "shipped" }]), false);
});
t("キャンセルした出荷の記録は使わない", () => assert.equal(isPrepay({}, [{ status: "canceled", payMethod: "before" }]), false));
t("受注の前（キャンセルで戻った案件）と失注には出さない。完了までは残す", () => {
  for (const status of [1, 2, 4]) assert.equal(isPrepay({ status, payMethod: "before" }, [{ status: "draft", payMethod: "before" }]), false, status);
  for (const status of [3, 5, 6, 7, 8, 9, 10, 11, 12, 13]) assert.equal(isPrepay({ status, payMethod: "before" }), true, status);
});
t("申込みが2回あって値が違うとき、まだ請求していない前払いの出荷があれば出す", () => {
  assert.equal(isPrepay(after, [{ status: "draft", payMethod: "before" }]), true);
  assert.equal(isPrepay(after, [{ status: "shipped", payMethod: "before" }]), true);
  for (const status of ["invoiced", "paid", "canceled"]) assert.equal(isPrepay(after, [{ status, payMethod: "before" }]), false, status);
  assert.equal(isPrepay(before, [{ status: "draft", payMethod: "after" }]), true);
});
t("出荷が届く前（null・空）でも落ちない", () => { assert.equal(isPrepay({}, null), false); assert.equal(isPrepay({}, []), false); });
t("一覧と詳細の両方につないである", () => {
  const read = (p) => readFileSync(new URL(`../admin/${p}`, import.meta.url), "utf8");
  assert.ok(read("js/cases.js").includes("${prepayCellHtml(c)}"));
  const d = read("js/case-detail.js");
  assert.equal((d.match(/^\s+renderPrepay\(\);/gm) || []).length, 2, "見出しを描くときと、出荷が届いたとき");
  assert.ok(read("case-detail.html").includes('id="prepayInfo"'));
  assert.ok(d.includes("else if (na.tab) showTabArea();"));
});
console.log(`合計: ${n}/${n} 合格（prepay）`);
