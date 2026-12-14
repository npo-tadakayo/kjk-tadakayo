// 「振り分け待ち」の判定（2026-12-14 第1段）。担当がいない・終わっていない案件を、その人の受け持ちの範囲で数える。
//   ・数える案件: 担当（assignedUserId）が空・対象外でない（archived・統合元でない）・失注／完了でない（constants.js の TERMINAL）
//   ・範囲: 管理者は全部（県が分からない案件も）。振り分け担当の人は、自分が受け持つ県の案件だけ（「県が分からない問い合わせ」の担当なら、県が分からない案件も）
//   ・案件の県は、案件→事業所の prefecture、無ければ住所から推定（area.js の areaOf）
// Firebase に依存しない。テスト: scripts/test-triage-wait.mjs
import { TERMINAL } from "./constants.js";
import { PREFECTURES, areaOf } from "./area.js";
import { prefecturesOfTriager, triagerCoversUnknown } from "./triage-rules.js";

/** 担当がいなくて、まだ終わっていない案件か（範囲はまだ見ない） */
export function isTriageWaiting(c) {
  if (!c || c.archived || c.mergedInto) return false;
  if (String(c.assignedUserId == null ? "" : c.assignedUserId).trim()) return false;
  return !TERMINAL.includes(Number(c.status));
}

/** その人が見る範囲 { all: 全部か, prefectures: 受け持つ県, unknown: 県が分からない分も見るか } */
export function triageScope({ settings, myEmail, isAdmin } = {}) {
  if (isAdmin) return { all: true, prefectures: [], unknown: true };
  const map = settings && settings.triageAssignees;
  return { all: false, prefectures: prefecturesOfTriager(map, myEmail, PREFECTURES), unknown: triagerCoversUnknown(map, myEmail) };
}

/** 案件がその範囲に入るか。prefecture は案件の県（分からなければ ""＝管理者と「県が分からない問い合わせ」の担当だけが見る） */
export function inTriageScope(prefecture, scope) {
  if (!scope) return false;
  if (scope.all) return true;
  if (!prefecture) return !!scope.unknown;
  return scope.prefectures.includes(prefecture);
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
