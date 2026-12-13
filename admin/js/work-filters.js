// admin/js/work-filters.js — サイドメニューの「業務の区分」（?work=）の判定（2026-12-13 U1・純粋関数）
// メニューの「新しい問い合わせ・担当待ち」などは /cases.html?work=intake のように案件一覧を絞り込んで開く。
// 区分の中身はここ1か所だけで持つ（sidebar.js の見出しとは独立。メニューの文字はあちらで持つ）。
// 既存の ?status=N ・ ?assigned=none ・ ?assignee= とは別の仕組みで、そちらは今までどおり動く。
import { ENGAGED_STATUSES } from "./constants.js";

// 担当営業が決まっていない案件＝受注確定以降（失注を除く）で assignedUserId なし。
// 「?assigned=none」と同じ判定（ENGAGED_STATUSES が正本）
export function isAssigneeUndecided(kase) {
  return ENGAGED_STATUSES.includes(Number(kase?.status)) && !kase?.assignedUserId;
}

const inRange = (s, from, to) => Number.isFinite(s) && s >= from && s <= to;

export const WORK_FILTERS = {
  intake: { label: "受付・担当", desc: "状態1・2 と担当未決",
    match: (k, s) => s === 1 || s === 2 || isAssigneeUndecided(k) },
  quote: { label: "見積・発注", desc: "状態2・3",
    match: (k, s) => s === 2 || s === 3 },
  visit: { label: "訪問・伴走支援", desc: "状態5〜8",
    match: (k, s) => inRange(s, 5, 8) },
  apply: { label: "申請・完了", desc: "状態9〜13",
    match: (k, s) => inRange(s, 9, 13) },
};
// 失注（状態4）はどの区分にも入らない（担当未決も ENGAGED_STATUSES に失注が無いので入らない）

// 区分の名前から表示用の {label, desc} だけを返す（未知・空は null）
export function workInfo(key) {
  const w = WORK_FILTERS[key];
  return w ? { label: w.label, desc: w.desc } : null;
}

// kase が区分 key に入るか。未知・空の key は絞り込まない（true）。status は文字列でも数値でも可
export function matchWork(kase, key) {
  const w = WORK_FILTERS[key];
  if (!w) return true;
  return w.match(kase, Number(kase?.status));
}
