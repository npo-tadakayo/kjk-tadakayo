// 売上シミュレーターの計算（純粋関数。Firebase と画面に触れない）。テスト: scripts/test-simulator-model.mjs
// 2026-12-12 CRM改良 2-2c（ズレ一覧 M3／計画書の決定24・25）。
//
// ・定価・助成金の上限・最大台数は、料金の正本 estimate-pricing.js（画面では window.EstimatePricing）から読む。
//   ここにもシミュレーターにも料金の数字を書かない。
// ・1件の売上は見積もりと同じ computeAmounts で出す（補助対象の台数だけ・対象外の追加は無し）。
// ・仕入値は商品マスタ（products）の卸値の「31台〜」の段（決定25）。保存はしない（決定24。いつも商品マスタから読む）。
// ・会員報酬・寄付は正本が無い前提の数字なので、画面の入力のまま（ここでは扱わない）。
import { exclOfIncl } from "./money-rules.js";
import { unitPriceFor } from "./supply-pricing.js";
import { yen } from "./money-format.js";

// 区分の並び（画面の上から）
export const PLAN_ORDER = ["houmon", "kyojyu", "other"];

// 組み合わせ（[ラベル, BT台数, USB台数]）。
// ⚠ 並び順を変えない。保存済みの件数（appConfig/simulator の counts）のキーが「区分_並び順」のため、
//   並びを変えると保存した件数が別の組み合わせに付く。足すときは末尾に足す。
// 各区分の組み合わせが「1台〜最大台数（PLANS[].maxQty）」の全部とちょうど合うことは、テストで確かめる。
export const COMBOS = {
  houmon: [["USB×1", 0, 1], ["BT×1", 1, 0], ["USB×2", 0, 2], ["BT×1+USB×1", 1, 1], ["USB×3", 0, 3], ["BT×2", 2, 0], ["BT×1+USB×2", 1, 2], ["BT×2+USB×1", 2, 1], ["BT×3", 3, 0]],
  kyojyu: [["USB×1", 0, 1], ["BT×1", 1, 0], ["USB×2", 0, 2], ["BT×1+USB×1", 1, 1], ["BT×2", 2, 0]],
  other: [["USB×1", 0, 1], ["BT×1", 1, 0]],
};

// 仕入値に使う卸値の段（31台〜。決定25）と、商品マスタの品番（USB は Type-A）
export const COST_TIER_QTY = 31;
export const COST_SKU = { bt: "cir415a-01", usb: "cir315a-02" };

// 区分ごとの表示用の情報。上限・最大台数・区分名は料金の正本から。
// combos は [ラベル, BT台数, USB台数, COMBOS の中の並び順]。保存の件数のキーには4つ目（元の並び順）を使う
// （最大台数が減って途中の組み合わせが外れても、後ろの組み合わせのキーがずれないように）
export function buildGroups(EP) {
  return PLAN_ORDER.map((key) => {
    const p = EP.PLANS[key];
    return {
      key,
      label: `${p.label}／上限${yen(p.limit)}・最大${p.maxQty}台`,
      cap: p.limit,
      maxQty: p.maxQty,
      combos: COMBOS[key].map((c, i) => [...c, i]).filter(([, b, u]) => b + u <= p.maxQty),
    };
  });
}

// 商品マスタ（{ 品番: 商品のデータ }）から仕入値（税別）。発注と同じ unitPriceFor で段を選ぶ。
// 商品が無い・卸値が0のときは null（画面は空欄にして、読めなかったことを知らせる）
export function costsFromProducts(products) {
  const pick = (sku) => {
    const p = products && products[sku];
    const v = p ? unitPriceFor(p, COST_TIER_QTY) : 0;
    return Number.isFinite(v) && v > 0 ? v : null;
  };
  return { bt: pick(COST_SKU.bt), usb: pick(COST_SKU.usb) };
}

// 1件あたりの数字。売上は税込、仕入・純利益は税別
export function caseFigures(EP, planKey, nBT, nUSB, { costBT, costUSB, reward } = {}) {
  const a = EP.computeAmounts(planKey, nBT, nUSB, 0, 0);
  const crSales = a.devSubsidyIncl;          // カードリーダー売上（定価×台数）
  const sales = a.subsidyPartTotal;          // 1件の売上合計（助成金の上限に収めた額）
  const banSales = sales - crSales;          // 伴走支援売上
  const crCost = a.btQty * (Number(costBT) || 0) + a.usbQty * (Number(costUSB) || 0);
  const perBase = exclOfIncl(sales) - crCost - (Number(reward) || 0); // 寄付抜きの純利益
  return { crSales, banSales, sales, crCost, perBase };
}

// 画面の前提の説明文（金額は料金の正本から）
export function priceNote(EP) {
  const caps = PLAN_ORDER.map((k) => `${EP.PLANS[k].label} ${yen(EP.PLANS[k].limit)}`).join("／");
  return `定価：BT ${yen(EP.BT_PRICE)}／USB ${yen(EP.USB_PRICE)}（税込）。補助金上限：${caps}。粗利は税別（売上から消費税を除いた額）で計算。`;
}
