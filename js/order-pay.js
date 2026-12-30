// js/order-pay.js — 見積もりページ（mitsumori.html）の「お支払い方法」の選択と確認（2026-12-30 次田さん指示）。
// きっかけ: 支払い方法が1つのプルダウンで、選んだあとの確認が無く、前払いのつもりが無いのに前払いで申し込まれることがあった。
// 決まり: ①最初はどちらも選ばれていない（必ず選んでもらう） ②選んだ方法を送信ボタンのすぐ上に出し続ける
//         ③前払いのときだけ、送る前にもう一度確かめる ④受け付けたあとの表示にも支払い方法を出す
// サーバーへ送る値は今までと同じ "after" / "before"。文言の部品と判定だけを置く（scripts/test-order-pay.mjs）。
(function (root) {
  "use strict";
  // 短い呼び名。長い名前は functions/index.js の PAY_LABELS（確認メール）と意味をそろえる
  var NAMES = { after: "後払い（伴走支援の後にお支払い）", before: "前払い（伴走支援の前にお支払い）" };
  // カードリーダーのみ（伴走支援費なし）のご注文では、伴走支援に触れない言い方にする
  var GOODS_NAMES = { after: "後払い（カードリーダーの発送の後にお支払い）", before: "前払い（カードリーダーの発送の前にお支払い）" };
  function namesOf(goodsOnly) { return goodsOnly === true ? GOODS_NAMES : NAMES; }
  /** 選択のカード・確認の文。goodsOnly=カードリーダーのみのご注文 */
  function cardTexts(goodsOnly) {
    return goodsOnly === true ? {
      afterName: GOODS_NAMES.after, afterFlow: "発送 → 請求書 → お振り込み → 領収証", afterNote: "カードリーダーを発送してから、請求書をお送りします。",
      beforeName: GOODS_NAMES.before, beforeFlow: "請求書 → お振り込み → 領収証 → 発送", beforeNote: "カードリーダーを発送する前に請求書をお送りします。先にお振り込みが必要です。",
      confirm: "カードリーダーを発送する前に請求書をお送りします。先に、お振り込みをお願いします。",
    } : null; // 通常のご注文は、画面（mitsumori.html）に書いてある文のまま
  }
  /** 確認を開いた直後（続けて2回押したとき）の「前払いで進む」は受け付けない */
  var CONFIRM_GUARD_MS = 600;
  function confirmAccepted(openedAt, now) { return Number(now) - Number(openedAt) >= CONFIRM_GUARD_MS; }
  var TEXT = {
    missing: "お支払い方法を、「後払い」か「前払い」から選んでください",
    barEmpty: "お支払い方法：まだ選ばれていません",
  };
  function isPay(v) { return v === "after" || v === "before"; }
  function nameOf(v, goodsOnly) { return isPay(v) ? namesOf(goodsOnly)[v] : ""; }
  /** 送信ボタンのすぐ上に出す1行 */
  function barText(v, goodsOnly) { return isPay(v) ? "お支払い方法：" + namesOf(goodsOnly)[v] : TEXT.barEmpty; }
  /** 送信の前に何をするか: missing=選んでもらう ／ confirm=前払いの確認を出す ／ go=そのまま送る */
  function nextStep(v, confirmed) {
    if (!isPay(v)) return "missing";
    return v === "before" && confirmed !== true ? "confirm" : "go";
  }
  /** 受け付けたあとの表示に足す1行（すでに受付済みのときは、前に選んだ方法と違うことがあるので出さない） */
  function doneLine(v, already, goodsOnly, contact) { // contact=連絡先（電話番号はページ側に置く・T3-2）
    if (!isPay(v) || already === true) return "";
    return "<br><b>お支払い方法：" + namesOf(goodsOnly)[v] + "</b><br>"
      + (goodsOnly === true
        ? (v === "before" ? "請求書をお送りします。カードリーダーの発送の前にお振り込みください。" : "請求書は、カードリーダーの発送の後にお送りします。")
        : (v === "before" ? "請求書をお送りします。伴走支援の日までにお振り込みください。" : "請求書は、伴走支援の後にお送りします。"))
      + (contact ? "変更をご希望の場合は、" + contact + "へご連絡ください。" : "");
  }
  root.OrderPay = { NAMES: NAMES, TEXT: TEXT, isPay: isPay, nameOf: nameOf, barText: barText, nextStep: nextStep, cardTexts: cardTexts, confirmAccepted: confirmAccepted, CONFIRM_GUARD_MS: CONFIRM_GUARD_MS, doneLine: doneLine };
})(typeof window !== "undefined" ? window : globalThis);
