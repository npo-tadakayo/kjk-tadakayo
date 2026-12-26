// 後払いの案件で、伴走支援が終わる前に請求書を出そうとしたときの確認の文（2026-12-26 次田さん決定）。
//
// きっかけ: 請求書を出せる条件は「発送済」だけで、支援が終わったか・前払いか後払いかを見ていなかった。
// 止めはしない（電話などであとから前払いに変わった案件があるため。例: #659）。
//
// 確かめるのは、次の全部に当てはまる出荷だけ。どれか分からないときは出さない（むやみに聞かない）
//   ・まだ請求済・入金済・キャンセルになっていない（請求済にしたあとの出し直しでは聞かない）
//   ・請求書をまだメールで送っていない（送るときに確かめてあるので、続けて請求済にするときは聞かない）
//   ・伴走支援費の行がある（カードリーダーだけの請求・認定パートナー向けの卸は対象外）
//   ・支払い方法が前払い（before）ではない。未設定も確かめる（通常は支援の後のため）
//   ・案件の状態が「伴走支援実施済」より前
import { supportFeeRows } from "./manual-support-fee.js";
import { isLocked } from "./ship-flow.js";
import { STATUS_LABELS } from "./constants.js";

// 伴走支援が終わったあとの状態（8 伴走支援実施済 〜 13 案件完了）
const SUPPORT_DONE_FROM = 8;
const LOST = 4; // 失注

/** お支払いの約束（"before" 前払い／"after" 支援の後／"" 記録なし）。その出荷の申込みの値を優先し、無ければ案件の値 */
export function payMethodOf(ship, kase) {
  return (ship && ship.payMethod) || (kase && kase.payMethod) || "";
}

/**
 * 請求書を出す（印刷・メール・請求済にする）前の確認の文。出さないときは null。
 * @param {object|null} ship  出荷（items・status・payMethod）
 * @param {object|null} kase  その出荷の案件（status・payMethod）。読めなかったときは null
 */
export function invoiceBeforeSupportConfirmText(ship, kase) {
  if (!ship || !kase || isLocked(ship) || ship.invoiceMailedAt) return null;
  if (!supportFeeRows(ship.items).length) return null;
  const pay = payMethodOf(ship, kase);
  if (pay === "before") return null;
  const st = Number(kase.status);
  if (!(st >= 1) || st >= SUPPORT_DONE_FROM) return null;
  if (st === LOST) return "この案件は「失注」になっています。このまま請求書を出しますか？";
  const head = pay === "after" ? "お支払いは「伴走支援の後」の案件です。" : "お支払い方法の記録がない案件です（通常は伴走支援の後にお支払い）。";
  return `${head}状態が「${STATUS_LABELS[st] || st}」で、伴走支援がまだ終わっていないようです。\n`
    + "このまま請求書を出しますか？\n\n"
    + "・事業所と「先にお支払い」に変える約束をしたとき、支援が終わっていて状態を進めていないだけのとき → ［OK］\n"
    + "・支援がまだのとき → ［キャンセル］を押し、支援のあとに出してください";
}
