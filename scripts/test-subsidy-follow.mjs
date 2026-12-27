// 出荷の機種を直したとき、補助対象の台数と請求額がずれないことのテスト（案件 #795・2026-12-27）
// node scripts/test-subsidy-follow.mjs
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { autoSubsidyTargets, subsidyExceedsProducts, followsProducts, subsidyQtyError, amountChangeConfirm, newShipQuoteConfirm } from "../admin/js/subsidy-follow.js";
const EP = createRequire(import.meta.url)("../functions/estimate-pricing.js");
const src = readFileSync(new URL("../admin/js/supply.js", import.meta.url), "utf8");
let n = 0; const t = (name, f) => { try { f(); n++; } catch (e) { console.error("NG:", name); throw e; } };
// 出荷の明細の合計（supply.js の resolveShipItems と同じ: 入っている商品 ＋ 伴走支援費 − 金額調整）
const total = (sub, prod) => {
  const a = EP.computeAmounts("houmon", sub.bt, sub.usb, Math.max(0, prod.bt - sub.bt), Math.max(0, prod.usb - sub.usb));
  return prod.bt * EP.BT_PRICE + prod.usb * EP.USB_PRICE + a.accFeeIncl - a.discount;
};

t("#795 の再現: 台数が残ると 88,000円、合わせると 64,000円", () => {
  const usb3 = { bt: 0, usb: 3 }, bt3 = { bt: 3, usb: 0 };
  assert.equal(total(usb3, bt3), 88000);
  assert.equal(followsProducts(usb3, usb3, 3), true);          // 開いたとき（もとは USB 3台）→ 追従する
  assert.deepEqual(autoSubsidyTargets(bt3, 3), bt3);           // Bluetooth に直す → 補助対象も Bluetooth 3台
  assert.equal(total(autoSubsidyTargets(bt3, 3), bt3), 64000);
});
t("自動の台数はプランの上限まで・Bluetooth 優先", () => {
  assert.deepEqual(autoSubsidyTargets({ bt: 5, usb: 1 }, 3), { bt: 3, usb: 0 });
  assert.deepEqual(autoSubsidyTargets({ bt: 1, usb: 4 }, 3), { bt: 1, usb: 2 });
  assert.deepEqual(autoSubsidyTargets({ bt: "2", usb: "" }, 2), { bt: 2, usb: 0 });
  assert.deepEqual(autoSubsidyTargets(null, undefined), { bt: 0, usb: 0 });
});
t("人がわざと変えた台数は守る", () => {
  assert.equal(followsProducts({ bt: 1, usb: 0 }, { bt: 3, usb: 0 }, 3), false);
  assert.equal(followsProducts({ bt: "3", usb: "0" }, { bt: 3, usb: 0 }, 3), true);
});
t("商品より多い補助対象は保存させない。少ないのはよい", () => {
  assert.equal(subsidyExceedsProducts({ bt: 0, usb: 3 }, { bt: 3, usb: 0 }), true);
  assert.match(subsidyQtyError({ bt: 0, usb: 3 }, { bt: 3, usb: 0 }, 3), /USB 3台／商品: Bluetooth 3台・USB 0台/);
  assert.match(subsidyQtyError({ bt: 3, usb: 3 }, { bt: 3, usb: 3 }, 3), /上限（3台）を超えています/);
  assert.equal(subsidyQtyError({ bt: 2, usb: 0 }, { bt: 3, usb: 0 }, 3), "");
  assert.equal(subsidyQtyError({ bt: 3, usb: 0 }, { bt: 3, usb: 0 }, 3), "");
});
t("請求額が変わり、見積もりとも違うときだけ聞く", () => {
  assert.match(amountChangeConfirm({ before: 64000, after: 88000, quoteTotal: 64000 }), /¥64,000 → ¥88,000\n見積もりの合計: ¥64,000/);
  assert.equal(amountChangeConfirm({ before: 88000, after: 64000, quoteTotal: 64000 }), "");
  assert.equal(amountChangeConfirm({ before: 64000, after: 64000, quoteTotal: 55000 }), "");  // 送付先だけの修正では聞かない
  const m = amountChangeConfirm({ before: 64000, after: 55000, quoteTotal: null });
  assert.match(m, /¥64,000 → ¥55,000/); assert.doesNotMatch(m, /見積もりの合計/);
});
t("案件から新しく作る出荷: 見積もりと違うときだけ聞く", () => {
  assert.match(newShipQuoteConfirm({ total: 64000, quoteTotal: 78500 }), /出荷: ¥64,000\n見積もり: ¥78,500/);
  assert.equal(newShipQuoteConfirm({ total: 64000, quoteTotal: 64000 }), "");
  assert.equal(newShipQuoteConfirm({ total: 64000, quoteTotal: null }), "");
});
t("画面とのつなぎ: 開くときの追従・新規と修正の検査・保存の前の確認", () => {
  assert.ok(/from "\/js\/subsidy-follow\.js"/.test(src), "読み込み");
  const restore = src.slice(src.indexOf("function restoreSubsidyFromShip"), src.indexOf("// ===== 伴走支援費の PM 値引き"));
  assert.equal((restore.match(/markSubsidyFollow\(/g) || []).length, 2, "保存値と見積もりからの2か所");
  assert.equal((src.match(/subsidyQtyProblem\(\)/g) || []).length, 3, "定義と、新規・修正の2か所");
  const edit = src.slice(src.indexOf("async function saveShipEdit"), src.indexOf("// 案件（事業所の申し込み）→ 直接出荷フォームに取り込み"));
  assert.ok(edit.indexOf("confirmAmountChange(") > 0 && edit.indexOf("confirmAmountChange(") < edit.indexOf("runTransaction("), "書く前に聞く");
});
console.log(`OK test-subsidy-follow: ${n} 件合格`);
