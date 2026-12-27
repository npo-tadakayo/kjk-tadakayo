// 「前払い」の印（2026-12-28 藤田博之さん・齋藤さんの要望）。
// きっかけ: 支払い方法は受付の通知にしか出ず、案件の一覧・詳細では前払いと分からなかった。途中で担当になった人が気づかず、請求書が遅れた。
// 判定だけを置く（DOM・Firestore に触れない）。前払い以外（支援の後・記録なし）は何も出さない。
// 呼び出し元: cases.js（一覧のステータスの下）／case-detail.js（ヘッダーのステータスの横）
import { payMethodOf } from "./invoice-support-rules.js";
import { isLocked, shipStatusOf } from "./ship-flow.js";
import { LOST } from "./constants.js";

// 印を出さない状態: 受注の前（1 新規受信・2 確認中。出荷を全部キャンセルして戻った案件にも、前の支払い方法が残る）と失注
const HIDE = new Set([1, 2, Number(LOST)]);

/**
 * 前払いの案件か。案件の記録（最後の申込みの値）が前払いなら true。
 * 案件が前払いでなくても、まだ請求済でない出荷に前払いの記録があれば true（詳細だけ。古い受注 #764 の形と、申込みが2回あって値が違う案件）。
 * @param {object|null} kase
 * @param {object[]} [ships] その案件の出荷（一覧では読まないので省略）
 */
export function isPrepay(kase, ships = []) {
  if (!kase || HIDE.has(Number(kase.status))) return false;
  if (kase.payMethod === "before") return true;
  return (Array.isArray(ships) ? ships : []).some((s) =>
    shipStatusOf(s) !== "canceled" && payMethodOf(s, null) === "before" && (!kase.payMethod || !isLocked(s)));
}

/** 印の HTML（前払いでなければ ""）。文字は固定なので置き換えは要らない */
export function prepayBadgeHtml(kase, ships = []) {
  return isPrepay(kase, ships)
    ? '<span class="badge badge-1 prepay-badge" title="伴走支援の前にお支払いいただく約束の案件です。請求書は、支援や発送を待たずにメールで送れます（「請求済にする」は発送済になってから押します）">前払い</span>'
    : "";
}
