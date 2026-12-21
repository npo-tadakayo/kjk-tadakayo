// admin/js/triage-edit.js — 案件の画面の「振り分けた人」の決まり（純粋関数・2026-12-21 提案「担当の並びと振り分けの表示・変更・締め後のロック」決定2〜4）
// テスト: node scripts/test-triage-edit.mjs
//
//   ・変えられる人（決定3）: 管理者と、その案件の県の振り分け担当（settings.triageAssignees。県が分からない案件は unknownPref の人）。
//     画面はボタンを出すかどうかに使うだけ。正本はサーバー（Functions の setCaseTriage）が確かめる
//   ・練習モードでは変えない（練習DB には setCaseTriage が無い）。名前だけ出す
//   ・締めたあと（決定4）の警告の文言。単価は設定（reward-core の ratesFrom）から。1,000 円と書き込まない
import { triageEmailsFor } from "./triage-rules.js";
import { jstYmd } from "./jst-date.js";
import { yen } from "./money-format.js";

const low = (s) => String(s == null ? "" : s).trim().toLowerCase();

/** この人が振り分けた人を変えられるか（画面の表示用） */
export function canChangeTriage({ isAdmin, myEmail, settings, prefecture, practice }) {
  if (practice) return false;
  if (isAdmin) return true;
  const me = low(myEmail);
  if (!me) return false;
  return triageEmailsFor(settings && settings.triageAssignees, prefecture).map(low).includes(me);
}

/** 振り分けた日（JST・2026/12/14）。無ければ "" */
export function triagedDateText(triagedAt) {
  return triagedAt ? jstYmd(triagedAt, "/") : "";
}

/** 「12月」の形（"2026-12" → "12月"） */
export function monthLabel(month) {
  const m = Number(String(month || "").slice(5, 7));
  return m ? `${m}月` : "";
}

/** 締めた月の警告（モーダルの本文）。rate は振り分けの単価（ratesFrom(settings).triage） */
export function closedTriageWarning({ month, prevName, newName, rate }) {
  const r = yen(rate);
  return `${monthLabel(month)}分の報酬は締めてあります。変えると、次の締めで差分（${prevName || "（なし）"} −${r}／${newName} ＋${r}）として精算されます。`;
}

/** 保存できたときの知らせ */
export function triageToastText(name) {
  return `振り分けた人を「${name}」にしました`;
}
