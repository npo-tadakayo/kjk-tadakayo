// 「伴走実績・報酬」画面の純粋関数（2026-12-14 第3段）。DOM・Firestore・import なし（node のテストからそのまま読める）。
// 数え方の正本は reward-core.js。ここは画面の部品（月の選択肢・CSV の文字列・単価の入力の検査・表示用の並べ替え）だけ。
// テスト: node scripts/test-reward-view.mjs

const pad2 = (n) => String(n).padStart(2, "0");
const JST_MS = 9 * 3600e3;

/** いまの月（JST）の "YYYY-MM" */
export function jstMonthOf(ms) {
  const t = new Date(ms + JST_MS);
  return `${t.getUTCFullYear()}-${pad2(t.getUTCMonth() + 1)}`;
}

/** 月の選択肢。いまの月から count か月ぶん新しい順。[{ value: "2026-12", label: "2026年12月" }] */
export function monthChoices(nowMs, count = 24) {
  const t = new Date(nowMs + JST_MS);
  let y = t.getUTCFullYear(), m = t.getUTCMonth() + 1;
  const out = [];
  for (let i = 0; i < count; i++) {
    out.push({ value: `${y}-${pad2(m)}`, label: `${y}年${m}月` });
    m -= 1;
    if (m === 0) { m = 12; y -= 1; }
  }
  return out;
}

/** "YYYY-MM" か（月は 01〜12） */
export function isMonth(v) {
  return typeof v === "string" && /^\d{4}-(0[1-9]|1[0-2])$/.test(v);
}

/** "2026-12" → "2026年12月"（読めなければそのまま） */
export function monthLabel(v) {
  return isMonth(v) ? `${v.slice(0, 4)}年${Number(v.slice(5, 7))}月` : String(v || "");
}

// CSV の1つの値。Excel で式として読まれない（= + - @ で始まる文字は先頭に ' を足す。数値の負の数はそのまま）。" ・ , ・改行は引用符で包む
function csvCell(v) {
  if (typeof v === "number") return Number.isFinite(v) ? String(v) : "";
  let s = v == null ? "" : String(v);
  if (/^[=+\-@\t\r]/.test(s)) s = "'" + s;
  return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

/** CSV の文字列（Excel で文字化けしないよう、先頭に BOM。改行は CRLF）。rows は reportCsvRows の戻り値 */
export function csvText(rows) {
  return "﻿" + (rows || []).map((r) => r.map(csvCell).join(",")).join("\r\n") + "\r\n";
}

/** CSV のファイル名 */
export function csvFileName(month) {
  return `伴走実績・報酬_${month}.csv`;
}

/** 単価の入力の検査。正の整数だけ（全角数字・カンマ・空は受けない）。戻り値 { ok, rates } か { ok:false, error } */
export function parseRates(input) {
  const labels = { performer: "実施者（単独・見学・トレーナー）", trainee: "練習生", triage: "振り分け" };
  const rates = {};
  for (const k of Object.keys(labels)) {
    const raw = String(input && input[k] != null ? input[k] : "").trim();
    if (!/^[1-9]\d{0,8}$/.test(raw)) return { ok: false, error: `「${labels[k]}」の単価は、1 以上の整数（半角の数字）で入れてください` };
    rates[k] = Number(raw);
  }
  return { ok: true, rates };
}

/** OJT の行を 累積の多い順→氏名順 に並べる（3回を超えた人が上に来る） */
export function sortOjt(list) {
  return [...(list || [])].sort((a, b) => (b.cumulative - a.cumulative) || (a.userName < b.userName ? -1 : a.userName > b.userName ? 1 : 0));
}

/** 差分の行の見出し語 */
export const DIFF_LABEL = Object.freeze({ added: "締め後に追加", removed: "締め後に取り消し" });

/** 「あと一歩」の理由の文 */
export const ALMOST_LABEL = Object.freeze({ "no-invoice": "記録はあるが、請求書がまだありません", "no-record": "請求書はあるが、実施の記録がありません" });
