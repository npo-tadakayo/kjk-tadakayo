// admin/js/html-escape.js — HTML の文字の置き換え（エスケープ）の正本（2026-12-13 CRM改良 2-7・ズレ一覧 M7）。
// 画面に事業所名・メモなど外から来た文字を入れるときは、必ずこの esc を通す（本文にも属性 title="..." にも使える）。
// 決まり（12/13 次田さん決定）: & < > " ' の5文字を置き換える。空にするのは null と undefined だけ（0 は「0」）。
// 以前は画面の JS に約46個の自前の関数があり、" や > を置き換えないもの、0 を空にするものが混じっていた。
// 公開の承諾書ページ js/order-consent-page.js は import できない普通のスクリプトなので、同じ中身の写しを持つ
// （scripts/test-html-escape.mjs が同じ答えになるか確かめる）。
export function esc(v) {
  return v == null ? "" : String(v)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}
