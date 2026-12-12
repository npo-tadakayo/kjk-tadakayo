// 円の表示の正本。2026-12-12 CRM改良 2-2b（ズレ一覧 M5／計画書の決定22・23）
//
// 決まり
//   ・形は「¥1,234,567」。桁区切りは Intl（toLocaleString）に頼らず付ける（Functions の実行環境でも同じ答えにする）
//   ・マイナスは「−¥1,000」（U+2212 を ¥ の前。決定22＝請求書・領収書・会計と同じ形）
//   ・小数は円単位に四捨五入する（「¥1,234.5」は出さない。.5 は絶対値で丸める＝正負で対称）
//   ・空（null・undefined・""）と数字でない値は「空」として扱う（「¥NaN」は出さない）
//   ・空と0円の見せ方は今の画面のまま（決定23）: 既定は「¥0」、会計は null・undefined を「未確認」、報告書は空も0も「—」
//
// 画面で円を表示するときは、ここの yen を通す（自前の yen を作らない・その場で "¥" を付けない。見張り: guard-ledger yen-single）。
// import を持たない（Node のテストからも画面からも読める）。
// Functions の写しは functions/money-format.js（CommonJS。同じ答えになることを scripts/test-money-format.mjs で確かめる）。
// 公開ページ（mitsumori.html・js/order-consent-page.js）は普通のスクリプトで読み込めないため、まだ自前（ズレ一覧 N9）。
const MINUS = "−";
const isBlank = (n) => n == null || n === "" || !Number.isFinite(Number(n));
function format(n, blank, zero) {
  if (isBlank(n)) return blank;
  const x = Number(n);
  const v = Math.sign(x) * Math.round(Math.abs(x)); // .5 は絶対値で四捨五入（−1,234.5 → −¥1,235。正負で対称）
  if (v === 0) return zero;
  return (v < 0 ? MINUS : "") + "¥" + String(Math.abs(v)).replace(/\B(?=(\d{3})+(?!\d))/g, ",");
}

/** 円の表示。空・数字でない値は「¥0」 */
export function yen(n) { return format(n, "¥0", "¥0"); }

/** 会計の画面・PDF。空は「未確認」（まだ数字が無い）として0円と分ける */
export function yenOrUnconfirmed(n) { return n == null ? "未確認" : yen(n); } // null・undefined だけ（以前の会計の画面と同じ。"" や数字でない値は ¥0）

/** 報告書。空も0も「—」（まだ入っていない） */
export function yenOrDash(n) { return format(n, "—", "—"); }
