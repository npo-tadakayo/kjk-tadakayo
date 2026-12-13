// 「振り分け待ち」の判定（2026-12-14 第1段）。担当がいない・終わっていない案件を、その人の受け持ちの範囲で数える。
//   ・数える案件: 担当（assignedUserId）が空・対象外でない（archived・統合元でない）・失注／完了でない（constants.js の TERMINAL）
//   ・範囲: 管理者と次田さんは全部（県が分からない案件も）。ほかの振り分け担当の人は、自分が受け持つ県の案件だけ
//   ・案件の県は、案件→事業所の prefecture、無ければ住所から推定（area.js の areaOf）
// Firebase に依存しない。テスト: scripts/test-triage-wait.mjs
import { TERMINAL } from "./constants.js";
import { PREFECTURES, areaOf } from "./area.js";
import { prefecturesOfTriager, isTriageDefault } from "./triage-rules.js";

/** 担当がいなくて、まだ終わっていない案件か（範囲はまだ見ない） */
export function isTriageWaiting(c) {
  if (!c || c.archived || c.mergedInto) return false;
  if (String(c.assignedUserId == null ? "" : c.assignedUserId).trim()) return false;
  return !TERMINAL.includes(Number(c.status));
}

/** その人が見る範囲 { all: 全部か, prefectures: 受け持つ県 } */
export function triageScope({ settings, myEmail, isAdmin } = {}) {
  if (isAdmin || isTriageDefault(myEmail)) return { all: true, prefectures: [] };
  return { all: false, prefectures: prefecturesOfTriager(settings && settings.triageAssignees, myEmail, PREFECTURES) };
}

/** 案件がその範囲に入るか。prefecture は案件の県（分からなければ ""＝全部の範囲の人だけが見る） */
export function inTriageScope(prefecture, scope) {
  if (!scope) return false;
  if (scope.all) return true;
  return !!prefecture && scope.prefectures.includes(prefecture);
}

/** 案件の県（案件→事業所→住所の順）。officesById は { 事業所ID: 事業所 } */
export function prefectureOfCase(c, officesById) {
  return (areaOf(c, officesById || {}) || {}).prefecture || "";
}

/** 振り分け待ちの案件（その人の範囲だけ）。ctx: { settings, myEmail, isAdmin, officesById } */
export function triageWaitingCases(cases, ctx) {
  const scope = triageScope(ctx);
  return (Array.isArray(cases) ? cases : [])
    .filter((c) => isTriageWaiting(c) && inTriageScope(prefectureOfCase(c, ctx && ctx.officesById), scope));
}
