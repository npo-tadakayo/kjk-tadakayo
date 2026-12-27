// 出荷を直すとき、補助対象の台数（Bluetooth／USB）を商品の機種・台数に合わせる判定（2026-12-27）。
// 経緯: 案件 #795 で、機種を USB → Bluetooth に直しても補助対象が「USB 3台」のまま残り、
// Bluetooth 3台が補助対象外の追加とみなされて、請求額が 64,000円 → 88,000円 になった。
// 画面（supply.js）とテスト（scripts/test-subsidy-follow.mjs）が使う。DOM も Firestore も触らない。

import { yen } from "./money-format.js";

const num = (v) => { const n = Number(v); return Number.isFinite(n) && n > 0 ? Math.floor(n) : 0; };

/** 補助対象の台数の自動計算。Bluetooth を優先してプランの上限まで、残りの枠を USB に */
export function autoSubsidyTargets(prod, maxQty) {
  const max = num(maxQty), bt = Math.min(num(prod?.bt), max);
  return { bt, usb: Math.min(num(prod?.usb), max - bt) };
}

/** 補助対象の台数が、商品の台数より多い（機種が食い違っている） */
export const subsidyExceedsProducts = (sub, prod) => num(sub?.bt) > num(prod?.bt) || num(sub?.usb) > num(prod?.usb);

/**
 * 保存してある台数を開いたとき、商品の変更に合わせて自動で変えてよいか。
 * 自動計算と同じなら true。人がわざと変えた台数（自動と違う）は守る（false）。
 */
export function followsProducts(saved, prod, maxQty) {
  const a = autoSubsidyTargets(prod, maxQty);
  return num(saved?.bt) === a.bt && num(saved?.usb) === a.usb;
}

/** 保存の前の検査。空文字なら保存してよい。maxQty … 助成区分の上限の台数 */
export function subsidyQtyError(sub, prod, maxQty) {
  if (num(sub?.bt) + num(sub?.usb) > num(maxQty)) {
    return `補助対象台数が、助成区分の上限（${num(maxQty)}台）を超えています（Bluetooth ${num(sub?.bt)}台・USB ${num(sub?.usb)}台）。\n上限を超える分は自己負担になります。補助対象台数を減らしてください。`;
  }
  if (!subsidyExceedsProducts(sub, prod)) return "";
  return `補助対象台数が、商品の台数より多くなっています（補助対象: Bluetooth ${num(sub?.bt)}台・USB ${num(sub?.usb)}台／商品: Bluetooth ${num(prod?.bt)}台・USB ${num(prod?.usb)}台）。\n`
    + "このままだと請求額がずれます。補助対象台数を、商品の機種と台数に合わせてください。";
}

/**
 * 出荷の修正で請求額が変わるときの確認の文。確認が要らなければ空文字。
 * quoteTotal … もとの見積もりの合計（税込）。無い・読めないときは null
 */
export function amountChangeConfirm({ before, after, quoteTotal }) {
  if (before === after) return "";
  const q = quoteTotal == null || !Number.isFinite(Number(quoteTotal)) ? null : Number(quoteTotal);
  if (q !== null && q === after) return "";   // 見積もりと同じ額に直すときは聞かない
  return `請求額が変わります: ${yen(before)} → ${yen(after)}\n`
    + (q === null ? "" : `見積もりの合計: ${yen(q)}（直したあとの請求額と違います）\n`)
    + "先方が承諾した金額と合っていますか。このまま保存する場合は［OK］、見直す場合は［キャンセル］を押してください。";
}

/** 案件から新しく作る出荷の合計が、案件の見積もりと違うときの確認の文。要らなければ空文字 */
export function newShipQuoteConfirm({ total, quoteTotal }) {
  if (quoteTotal == null || !Number.isFinite(Number(quoteTotal)) || Number(quoteTotal) === total) return "";
  return `この出荷の合計が、案件の見積もりと違います。\n出荷: ${yen(total)}\n見積もり: ${yen(Number(quoteTotal))}\n`
    + "先方が承諾した金額と合っていますか。このまま進める場合は［OK］、見直す場合は［キャンセル］を押してください。";
}
