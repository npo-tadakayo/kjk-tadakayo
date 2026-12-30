// お支払い方法の選択と確認（js/order-pay.js・mitsumori.html）。node scripts/test-order-pay.mjs
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import vm from "node:vm";
const rd = (p) => readFileSync(new URL("../" + p, import.meta.url), "utf8");
const ctx = { window: {} }; vm.runInNewContext(rd("js/order-pay.js"), ctx);
const P = ctx.window.OrderPay, h = rd("mitsumori.html");
let n = 0; const ok = (c, m) => { assert.ok(c, m); n++; }, eq = (a, b, m) => { assert.equal(a, b, m); n++; };

// 判定
for (const v of ["", undefined, null, "x"]) { eq(P.nextStep(v, false), "missing"); eq(P.nextStep(v, true), "missing"); eq(P.doneLine(v), ""); }
eq(P.nextStep("after", false), "go"); eq(P.nextStep("before", false), "confirm"); eq(P.nextStep("before", "yes"), "confirm"); eq(P.nextStep("before", true), "go");
// 文言
eq(P.barText(""), "お支払い方法：まだ選ばれていません");
ok(P.barText("before").includes("前払い（伴走支援の前")); ok(P.barText("after").includes("後払い（伴走支援の後"));
ok(/日までにお振り込み/.test(P.doneLine("before"))); ok(/後にお送りします/.test(P.doneLine("after")));
eq(P.doneLine("before", true), "", "受付済みのときは出さない");
ok(P.doneLine("after", false, false, "窓口（電話）").includes("窓口（電話）へご連絡ください")); ok(!/変更をご希望/.test(P.doneLine("after")));
ok(/const PAY_CONTACT = '介護情報基盤伴走支援サポートデスク（/.test(h)); eq(h.split("payGoodsOnly(), PAY_CONTACT)").length - 1, 2);
// 続けて2回押したときは進まない・カードリーダーのみのご注文では伴走支援に触れない
eq(P.confirmAccepted(1000, 1599), false); eq(P.confirmAccepted(1000, 1600), true);
eq(h.split("if (!OrderPay.confirmAccepted(").length - 1, 2);
eq(h.split("getElementById('odPayField').disabled = true").length - 1, 2); eq(h.split("getElementById('odPayField').disabled = false").length - 1, 2);
eq(P.cardTexts(false), null); ok(!/支援/.test(Object.values(P.cardTexts(true)).join("")));
for (const v of ["after", "before"]) { ok(!/支援の/.test(P.barText(v, true))); ok(!/伴走支援の(後|日|前)/.test(P.doneLine(v, false, true))); }
// 画面: 最初はどちらも選ばれていない・値は今までと同じ2つ・黙って後払いにしない
const radios = [...h.matchAll(/<input type="radio" name="odPay" value="(\w+)"([^>]*)>/g)];
assert.deepEqual(radios.map((m) => m[1]), ["after", "before"]); n++;
ok(radios.every((m) => !/checked/.test(m[2])), "はじめから選ばれている");
ok(!h.includes("v('odPay')") && !h.includes('id="odPay"'), "前のプルダウンが残っている");
eq(h.split("payMethod: pay,").length - 1, 3); eq(h.split("const pay = payValue();").length - 1, 2); eq(h.split("if (!payReady(show)) return;").length - 1, 2);
eq(h.split("OrderPay.doneLine(pay, ").length - 1, 2); eq(h.split("    refreshPay();\n    document.getElementById('orderModal').classList.add('open');").length - 1, 2);
// 確認は送信（通信）の前
for (const f of ["async function submitOrder()", "async function submitLinkOrder()"]) {
  const b = h.slice(h.indexOf(f)); ok(b.indexOf("payReady(show)") > 0 && b.indexOf("payReady(show)") < b.indexOf("fetch(ACCEPT_QUOTE_URL"), f);
}
ok(/js\/order-pay\.js\?v=\d{8}[a-z]/.test(h));
// 確認メールの名前と向きが合っている
const lab = /const PAY_LABELS = (\{[^}]*\})/.exec(rd("functions/index.js"))[1];
ok(/after: "伴走支援の後/.test(lab) && /before: ".*前払い/.test(lab));
console.log(`OK test-order-pay: ${n} 件合格`);
