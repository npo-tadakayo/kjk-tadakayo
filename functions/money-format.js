// 円の表示（Functions 用の写し）。正本は admin/js/money-format.js（2026-12-12 CRM改良 2-2b・ズレ一覧 M5／決定22・23）
// Functions は CommonJS で、ESM の正本を require できないため、同じ中身を CommonJS で置く。
// 同じ答えになることは scripts/test-money-format.mjs が約2,400の値で確かめる（変えるときは両方直す）。
// 画面と共有する .mjs（pm-discount.mjs・manual-support-fee.mjs）は import { yen } from "./money-format.js" でここを読む
// （module.exports の書き方を変えると、.mjs からの名前つきの読み込みが壊れる。テストで確かめている）。
// 桁区切りは Intl に頼らない（以前の index.js の fmtNum と同じ。Cloud Functions の実行環境で toLocaleString が桁区切りを付けないことがあった・2026-09-14）。
"use strict";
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
function yen(n) { return format(n, "¥0", "¥0"); }

/** 会計の画面・PDF。空は「未確認」 */
function yenOrUnconfirmed(n) { return n == null ? "未確認" : yen(n); } // null・undefined だけ（以前の会計の画面と同じ。"" や数字でない値は ¥0）

/** 報告書。空も0も「—」 */
function yenOrDash(n) { return format(n, "—", "—"); }

module.exports = { yen, yenOrUnconfirmed, yenOrDash };
