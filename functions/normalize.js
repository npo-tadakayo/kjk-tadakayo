// functions/normalize.js — admin/js/normalize.js と同じ規則の CommonJS 版（正本は admin 側）。
// 同じ結果になることは scripts/test-normalize.mjs が同じケースで検査する。
function normalizeEmail(s) {
  return String(s ?? "").replace(/[\u02D7\u058A\u2010-\u2015\u2043\u2212\u2500\u2501\u30FC\u4E00\uFE58\uFE63\uFF0D\uFF70]/g, "-")
    .normalize("NFKC").replace(/[\u00AD\u200B-\u200F\u202A-\u202E\u2060\uFEFF]/g, "").replace(/[。｡]/g, ".").replace(/\s+/g, "").trim();
}
function normalizePhone(s) {
  return String(s ?? "").normalize("NFKC")
    .replace(/[ー−‐‑‒–—―－ｰ]/g, "-")
    .replace(/\s+/g, "")
    .replace(/-{2,}/g, "-")
    .replace(/^-+|-+$/g, "");
}
module.exports = { normalizeEmail, normalizePhone };
