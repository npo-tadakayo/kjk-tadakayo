// 受注前の案件では、事前確認タブから「伴走支援だけの承諾書」を出せなくする（2026-12-02）のテスト。
// node scripts/test-support-consent-gate.mjs
// 背景: 新しい流れでは署名は発注の承諾書の1回だけ。#556 で受注前に伴走支援だけの承諾書へ署名をもらい、受注に進めなかった。
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("..", import.meta.url));
const S = await import("../admin/js/order-consent.js");
let n = 0;
const t = (name, fn) => { try { fn(); n++; } catch (e) { console.error(`NG ${name}`); throw e; } };
const gate = (orderByConsent, caseData) => S.supportConsentBlocked({ orderByConsent, caseData });

t("スイッチがオフなら今までどおり出せる", () => {
  for (const st of [1, 2, 3, 5, 6]) assert.equal(gate(false, { status: st }), false);
});
t("受注前（1 新規受信・2 確認中）は出せない", () => {
  assert.equal(gate(true, { status: 1 }), true);
  assert.equal(gate(true, { status: 2 }), true);
  assert.equal(gate(true, { status: "2" }), true);
});
t("受注後（3 以上）は出せる（承諾書なしで受注確定になった移行中の案件のため）", () => {
  for (const st of [3, 5, 6, 7, 8, 12]) assert.equal(gate(true, { status: st }), false);
});
t("失注・完了は、有効な受注が無いときだけ止める", () => {
  assert.equal(gate(true, { status: 4 }), true);
  assert.equal(gate(true, { status: 13 }), true);
  assert.equal(gate(true, { status: 4, orderedAt: "2026-10-01" }), false);
  assert.equal(gate(true, { status: 13, orderConsentToken: "x" }), false);
});
t("案件が読めていないときは止めない", () => {
  assert.equal(gate(true, null), false);
  assert.equal(gate(true, undefined), false);
});
t("案内文に発注の承諾書の出し方が入っている", () => {
  assert.match(S.SUPPORT_CONSENT_BEFORE_ORDER_TEXT, /承諾書を印刷/);
  assert.match(S.SUPPORT_CONSENT_BEFORE_ORDER_TEXT, /この内容で発注へ進む/);
  assert.match(S.SUPPORT_CONSENT_PENDING_BEFORE_ORDER_TEXT, /受注にはなりません/);
  assert.match(S.SUPPORT_CONSENT_SIGNED_BEFORE_ORDER_TEXT, /受注にはなりません/);
});
t("結線: カードは受注前に署名ボタンを出さず、発行・紙の記録も止める", () => {
  const src = readFileSync(root + "admin/js/consent-admin.js", "utf8");
  assert.match(src, /supportConsentBlocked\(/);
  assert.match(src, /} else if \(!r && blocked\) {/);
  const guards = src.match(/if \(beforeOrderBlocked\(\)\) { (e\.preventDefault\(\); )?alert\(SUPPORT_CONSENT_BLOCKED_ALERT\); return; }/g) || [];
  assert.equal(guards.length, 5, "発行・紙の記録・メール・二次元バーコード・署名ページの5つに止めが要る");
  assert.match(src, /} else if \(r\.status === "pending" && blocked\) {/, "受注前の署名待ちは取り消しだけ");
  assert.match(src, /export function refreshConsentCard\(\)/);
  const cd = readFileSync(root + "admin/js/case-detail.js", "utf8");
  assert.match(cd, /refreshConsentCard\(\); \/\/ 事前確認タブの承諾書カード/, "手で状態を変えたらカードを描き直す");
});
console.log(`OK ${n} 件`);
