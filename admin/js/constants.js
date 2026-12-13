// admin/js/constants.js — 案件ステータス等の定義の単一情報源（SSOT / C1）
// 13ステータスの数値はそのまま。表示・整理のため 5 フェーズに束ねる。
// 旧: cases.js / kanban.js / dashboard.js に重複していた定義をここへ集約。

import { jstJaDate } from "./jst-date.js"; // 日付の組み立ての正本（JST固定・2026-12-13 第3段 3-3）
import { normalizeEmail, normalizePhone } from "./normalize.js"; // 重複判定キーに全角のゆれを持ち込まない
import { isDupExcludedPair } from "./service-types.js"; // 同じ事業所の別事業（事業種別が違う・コピーでつながった組）は重複にしない（2026-11-01）

export const STATUS_LABELS = {
  1: "新規受信", 2: "確認中", 3: "受注確定", 4: "失注",
  5: "担当営業決定", 6: "事前準備中", 7: "伴走支援待ち",
  8: "伴走支援実施済", 9: "書類準備完了・申請ガイド中",
  10: "申請完了・採択待ち", 11: "採択・入金待ち",
  12: "アフターフォロー中", 13: "案件完了",
};

// 前の名前（対応記録に「ステータス変更 → 前の名前」で残っている）。読むときだけ同じ状態として扱う。
// 2026-12-13 CRM改良 2-6b: 状態5「担当者決定」→「担当営業決定」（「担当者」は事業所の窓口の方の意味だけにする）
export const STATUS_LABEL_ALIASES = {
  5: ["担当者決定"],
};

export const STATUS_COLORS = {
  1: "#1d4ed8", 2: "#0369a1", 3: "#15803d", 4: "#6b7280", 5: "#0f766e",
  6: "#c2410c", 7: "#b45309", 8: "#4d7c0f", 9: "#7c3aed", 10: "#a21caf",
  11: "#be185d", 12: "#be123c", 13: "#065f46",
};

export const LOST = 4; // 失注（別枠・どのフェーズからも遷移しうる）

// 失注の理由（cases.lostReason にコード値で保存。メモは cases.lostReasonNote）。2026-10-19
// 失注にするときに必ず選ぶ。既存の失注案件は理由なし（未記入）のまま。
export const LOST_REASONS = {
  referred_partner: "他社紹介（認定パートナーへ）",
  declined: "辞退",
  same_day_cancel: "当日キャンセル",
  other: "その他",
};
// 失注案件の理由ラベル。理由なしは「未記入」。
export function lostReasonLabel(c) {
  return LOST_REASONS[c?.lostReason] || (c?.lostReason ? String(c.lostReason) : "未記入");
}

// 受注確定以降（失注除く）。ダッシュボードのファネル集計・「今日やること」の
// 「担当営業が決まっていない案件」判定など、複数画面で使う共通グルーピング。
export const ENGAGED_STATUSES = [3, 5, 6, 7, 8, 9, 10, 11, 12, 13];

// 5フェーズ（13ステータスを束ねる）。失注(4)は別枠。
export const PHASES = [
  { id: 1, label: "受付・受注",     color: "#1d4ed8", statuses: [1, 2, 3] },
  { id: 2, label: "準備",           color: "#0f766e", statuses: [5, 6] },
  { id: 3, label: "伴走支援",       color: "#15803d", statuses: [7, 8] },
  { id: 4, label: "申請・採択",     color: "#7c3aed", statuses: [9, 10, 11] },
  { id: 5, label: "完了・フォロー", color: "#065f46", statuses: [12, 13] },
];

const _statusToPhase = {};
PHASES.forEach((p) => p.statuses.forEach((s) => { _statusToPhase[s] = p; }));

// status番号 → フェーズ定義（失注など該当なしは null）
export function phaseOf(status) { return _statusToPhase[Number(status)] || null; }
// フェーズの先頭ステータス（フェーズ間ドラッグ時の遷移先）
export function phaseEntryStatus(phaseId) {
  const p = PHASES.find((x) => x.id === Number(phaseId));
  return p ? p.statuses[0] : null;
}

// 案件ステータス → 次の一手（案件詳細ヘッダーのガイドとマニュアル §0 が同じ内容を指す。2026-09-14）
export const NEXT_ACTION = {
  1:  { text: "内容を確認し、重複がないか見ます",                 tab: "timeline",  button: "対応記録を見る" },
  2:  { text: "電話・メールで確認し、対応記録を残します",           tab: "timeline",  button: "対応記録を追加", focus: "addActivityBtn" },
  3:  { text: "担当営業を決めます",                                 tab: null,        button: "担当営業を選ぶ", focus: "assigneeSelect" },
  5:  { text: "承諾書の署名依頼と、事前準備のご案内を送ります",     tab: "pre",       button: "事前確認へ" },
  6:  { text: "訪問・オンライン支援の日程を決めます",               tab: "onsite",    button: "当日タブへ" },
  7:  { text: "当日の工程を実施し、伴走支援を記録します",           tab: "onsite",    button: "当日タブへ" },
  8:  { text: "申請書類をそろえます",                               tab: "documents", button: "書類チェックへ" },
  9:  { text: "申請日を記録します",                                 tab: "subsidy",   button: "申請情報へ" },
  10: { text: "採択の結果を待ち、届いたら記録します",               tab: "subsidy",   button: "申請情報へ" },
  11: { text: "振込を確認し、アフターフォローへ進みます",           tab: "after",     button: "アフターへ" },
  12: { text: "出荷側の請求・入金・領収証が済んでいるか確かめ、完了にします", tab: "shipping", button: "出荷・請求・入金へ" },
  // 13 完了・4 失注 は表示しない
};

// 承諾書のサイン＝発注（2026-11-12・設定 appConfig/settings.orderByConsent がオンのとき）の次の一手の差し替え。
// 状態2 は「見積もりの承諾（発注）を待つ」。状態5 の「承諾書の署名依頼」は、発注の承諾書がある案件（cases.orderConsentToken）では出さない
// （発注の承諾書が伴走支援の承諾も兼ねるため）。発注の承諾書が無い進行中の案件は、従来どおり署名依頼を出す（移行）。
export const NEXT_ACTION_ORDER_BY_CONSENT = {
  2:  { text: "見積もりの承諾（発注）を待ちます。署名済みの承諾書を受け取ったら、見積もりから受注確定にします", tab: "timeline", button: "見積もりを見る", focus: "quoteCard" },
  5:  { text: "事前準備のご案内を送ります（承諾書は発注のときにいただき済み）", tab: "pre", button: "事前確認へ" },
};
/** 案件の次の一手（スイッチが切れていれば NEXT_ACTION のまま） */
export function nextActionFor(status, kase, { orderByConsent = false } = {}) {
  const st = Number(status);
  if (orderByConsent) {
    if (st === 2) return NEXT_ACTION_ORDER_BY_CONSENT[2];
    if (st === 5 && kase && kase.orderConsentToken) return NEXT_ACTION_ORDER_BY_CONSENT[5];
  }
  return NEXT_ACTION[st] || null;
}

// パイプライン順（フェーズ1→5、失注は末尾）。サブ状態の順序も保持。
export const STATUS_ORDER = [1, 2, 3, 5, 6, 7, 8, 9, 10, 11, 12, 13, 4];

export const SOURCE_LABELS = {
  lp_inquiry: "LP問い合わせ", mitsumori_quote: "見積もり作成", manual: "手動登録",
};

// LP問い合わせフォームの「ご希望」（2026-09-05 MTG §6・決定事項10）。
// SOURCE_LABELS（流入経路）とは別物。cases.inquiryIntent に入る値のラベル。
export const INQUIRY_INTENT_LABELS = {
  consult: "まず相談したい", quote: "見積書がほしい", order: "正式に申込みたい",
};

// 紹介元（どこ経由で来た案件か。2026-08-21 次田さん要望）。
// ⚠️ SOURCE_LABELS（流入経路＝LP問い合わせ/見積もり作成/手動登録）とは別物。
//    こちらは「営業上、誰の紹介で来たか」を表す。未設定は null（決め打ちしない）。
// 既定はこの2件。設定画面（appConfig/settings.referralSources）で増やせる。
export const REFERRAL_DEFAULTS = [
  { id: "tadakayo", name: "タダカヨ", order: 10, active: true },
  { id: "direct", name: "直接（飛び込み）", order: 20, active: true },
];

/** 設定（appConfig/settings.referralSources）があればそれ、無ければ既定を返す */
export function referralOptions(settings) {
  const rows = Array.isArray(settings?.referralSources) && settings.referralSources.length
    ? settings.referralSources : REFERRAL_DEFAULTS;
  return rows.filter((r) => r && r.active !== false)
    .slice().sort((a, b) => (a.order ?? 0) - (b.order ?? 0));
}

/** 紹介元ID → 表示名（無効化済み・未知のIDもそのまま出せるように全件から引く） */
export function referralLabel(id, settings) {
  if (!id) return "";
  const rows = Array.isArray(settings?.referralSources) && settings.referralSources.length
    ? settings.referralSources : REFERRAL_DEFAULTS;
  const hit = rows.find((r) => r && r.id === id);
  return hit ? hit.name : id;
}

// 対象外（アーカイブ）理由。テスト送信・重複・スパム・採用しない 等を非表示にする。
export const ARCHIVE_REASONS = {
  test: "テスト送信", duplicate: "重複", spam: "スパム",
  not_adopted: "採用しない", other: "その他",
};

// 重複判定キー（メール／電話の数字のみ／事業所名）。1件が複数キーを持ちうる。
export function dupKeys(c) {
  const keys = [];
  const e = normalizeEmail(c.contactEmail).toLowerCase(); if (e) keys.push("e:" + e);
  const p = normalizePhone(c.contactPhone).replace(/[^0-9]/g, "");  if (p) keys.push("p:" + p);
  const o = (c.officeName || "").trim();                     if (o) keys.push("o:" + o);
  return keys;
}

// 2件の案件IDから順不同のペアキーを作る（「重複ではない」確定の記録キー）
export function pairKey(a, b) { return a < b ? `${a}__${b}` : `${b}__${a}`; }

// 共有キーで連結した重複グループ（union-find）。2件以上のグループのみ返す。
// dismissed: 「重複ではない」と確定したペアキーの Set。その組は連結しない。
// 事業種別（serviceType）が両方入っていて違う組、コピーでつながった組（copiedFrom.caseId が相手）も連結しない
// （1事業＝1案件で意図して分けた案件・2026-11-01）。ただし第三の案件を介して同じグループに入ることはある（union-find のため）。
export function computeDuplicateGroups(cases, dismissed) {
  const dis = dismissed || new Set();
  const parent = {};
  const find = (x) => (parent[x] === x ? x : (parent[x] = find(parent[x])));
  cases.forEach((c) => { parent[c._id] = c._id; });
  // 同一キーを持つ案件どうしをペアで連結（「重複ではない」確定の組はスキップ）
  const byKey = {};
  const byId = {};
  cases.forEach((c) => { byId[c._id] = c; });
  cases.forEach((c) => dupKeys(c).forEach((k) => { (byKey[k] = byKey[k] || []).push(c._id); }));
  Object.values(byKey).forEach((ids) => {
    for (let i = 0; i < ids.length; i++) {
      for (let j = i + 1; j < ids.length; j++) {
        if (isDupExcludedPair(byId[ids[i]], byId[ids[j]])) continue;
        if (!dis.has(pairKey(ids[i], ids[j]))) parent[find(ids[i])] = find(ids[j]);
      }
    }
  });
  const groups = {};
  cases.forEach((c) => { const r = find(c._id); (groups[r] = groups[r] || []).push(c); });
  return Object.values(groups).filter((g) => g.length > 1);
}
export const SOURCE_LABELS_SHORT = {
  lp_inquiry: "LP", mitsumori_quote: "見積", manual: "手動",
};

// 申請期限の既定値（settings.subsidyDeadline で上書き可＝B4）
export const DEADLINE = new Date("2027-03-12T23:59:59+09:00");
export const STALE_DAYS = 7;                          // 停滞とみなす最終更新からの日数
export const TERMINAL = [4, 13];                      // 失注・完了（停滞/アラート対象外）
export const ACTIVE_PRE_APPLY = [1, 2, 3, 5, 6, 7, 8, 9]; // 未申請の進行中

// settings.subsidyDeadline（"YYYY-MM-DD"）があればその日付を、なければ既定値を返す
export function resolveDeadline(settings) {
  const v = settings && settings.subsidyDeadline;
  if (typeof v === "string" && /^\d{4}-\d{2}-\d{2}$/.test(v)) return new Date(v + "T23:59:59+09:00");
  return DEADLINE;
}
// 期限の和文ラベル（例: 2027年3月12日）
export function deadlineLabel(deadline) {
  const d = deadline instanceof Date ? deadline : DEADLINE;
  return jstJaDate(d); // 端末の時計ではなく JST で組み立てる（2026-12-13 3-3）
}
// 共通ヘルパ（引数で期限を渡せる。未指定なら既定値 DEADLINE）
export function daysUntilDeadline(deadline) {
  const d = deadline instanceof Date ? deadline : DEADLINE;
  return Math.ceil((d - new Date()) / 86400000);
}
export function daysSince(ts) {
  if (!ts) return null;
  const d = ts.toDate ? ts.toDate() : new Date(ts);
  return Math.floor((Date.now() - d.getTime()) / 86400000);
}
