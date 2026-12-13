// 返事待ちの判定（2026-12-13 画面の改良 第4弾 U10）
//
// 「返事待ち」は、送ったときに付ける印。機械で推測しない・受信箱も読まない（本番は Gmail送信 1,177件に対して メール受信の記録 90件しかなく、推測は役に立たない）。
// 印は対応記録（activities）の項目で持つ:
//   awaitReply: true               返事待ちの印を付けた
//   replyState: "waiting" | "replied" | "closed"   待っている／返事があった／対応不要にした
//   caseStatusAtMark: 印を付けたときの案件の状態（数）。案件の状態がこれより進んだら、返事待ちではなくなる（読むときに判定。書き換えない）
//   repliedAt / repliedBy / replyActivityId  返事があった・対応不要にした日時と人（返事があったときは、新しい対応記録の ID も）
//   quoteGroupId: 印を付けたときの案件が「まとめ見積もり」に入っていれば、そのまとめの ID（まとめの返事待ちは1件に畳んで数える・一度に外す）
//   closedReason: "superseded" / supersededBy  同じ案件に新しい返事待ちの印を付けたので、古い印を閉じた（1案件に生きている印は1つ）
//
// 純粋関数だけ（DOM・Firestore に触れない・import なし）。正本はこのファイル。functions/reply-wait.mjs はバイト単位で同じコピー
// （functions は CommonJS で ESM を require できないため。scripts/check-shared-sync.sh が一致を見張る）。
// テスト: node scripts/test-reply-wait.mjs
// 呼び出し元: dashboard.js（ホームの「返事待ち」）／exchanges.js（やりとり）／case-detail.js（対応記録の印とボタン）／functions/index.js（見積メールの印）

export const REPLY_STATE = Object.freeze({ WAITING: "waiting", REPLIED: "replied", CLOSED: "closed" });

// ホームに出す日数（送ってからの日数。土日も数える）。設定 appConfig/settings.replyWaitDays で変える（1〜30）
export const REPLY_WAIT_DEFAULT_DAYS = 3;
export const REPLY_WAIT_MIN_DAYS = 1;
export const REPLY_WAIT_MAX_DAYS = 30;

const LOST_STATUS = 4; // 失注（constants.js の LOST と同じ。import なしを保つためここに持つ）
const DAY_MS = 86400000;
const JST_MS = 9 * 3600000;

// ===== 「やりとり」に出す対応記録の種類 =====
export const CONTACT_TYPES = Object.freeze(["gmail_sent", "email_out", "email_in", "phone_out", "phone_in", "visit"]);
// 返事待ちの印を付けられる種類（こちらから連絡したもの）
export const OUTBOUND_TYPES = Object.freeze(["gmail_sent", "email_out", "phone_out"]);
export const CONTACT_LABELS = Object.freeze({
  gmail_sent: "Gmail送信", email_out: "メール（送信）", email_in: "メール（受信）",
  phone_out: "電話（発信）", phone_in: "電話（着信）", visit: "訪問・対面",
});
// 「返事があった」で選べる返事の種類（既定は先頭）
export const REPLY_CHOICES = Object.freeze([
  { type: "email_in", label: "メール（受信）" },
  { type: "phone_in", label: "電話（着信）" },
  { type: "visit", label: "訪問・対面" },
]);

// ===== どの送信に印を付けるか（functions/index.js の gmail_sent を書く場所と1対1）=====
// スタッフが見積書・見積もりの案内を事業所へ送ったものは、事業所のお返事（申し込み・ご相談）を待つので自動で印を付ける。
// 受注確定の確認・手で書く自由なメール・通知などは、返事を求めていないので付けない（手入力の記録は「返事を待つ」のチェックで決める）。
export const SEND_KINDS = Object.freeze({
  quote_web: false,         // 公開の見積もりページ → sendQuotePdf（1件）。自動で届くメールなので付けない（2026-12-13 次田さん決定）
  quote_web_group: false,   // 公開の見積もりページ → sendQuotePdf（まとめて1通）。同上
  quote_staff_notice: true, // 職員 staffCreateQuote の「内容のご案内」メール
  quote_staff_pdf: true,    // 職員 saveQuotePdf（PDF保存と同時に送る）
  quote_staff_resend: true, // 職員 resendQuoteMail（再送）
  quote_staff_group: true,  // 職員 staffSendQuoteGroupMail（合計見積書からまとめて送付）
  quote_revised: true,      // 職員 reviseQuote・setQuoteDiscount の「変更後のお見積もり」メール（相違があれば返信を求める文面）
  accept_confirm: false,    // 受注確定の確認メール（staffAcceptQuote）
  case_free_mail: false,    // 案件詳細の自由なメール（sendCaseEmail。承諾書の依頼など）
});
export function isReplyMarkedSend(kind) { return SEND_KINDS[kind] === true; }

// ===== 日時 =====
function toMs(input) {
  if (input == null || input === "") return null;
  let ms;
  if (typeof input === "number") ms = input;
  else if (input instanceof Date) ms = input.getTime();
  else if (typeof input === "string") ms = Date.parse(input.trim());
  else if (typeof input === "object") {
    if (typeof input.toMillis === "function") ms = input.toMillis();
    else if (typeof input.toDate === "function") ms = input.toDate().getTime();
    else if (typeof input.seconds === "number") ms = input.seconds * 1000;
    else if (typeof input._seconds === "number") ms = input._seconds * 1000;
    else if (typeof input._ts === "string") ms = Date.parse(input._ts);
    else return null;
  } else return null;
  return Number.isFinite(ms) ? ms : null;
}
/** JST の暦の日の通し番号（0時で区切る） */
const jstDayNo = (ms) => Math.floor((ms + JST_MS) / DAY_MS);

/** 送ってから何日か。JST の暦の日で数える（土日も数える）。同じ日は 0。読めなければ null */
export function daysWaiting(activity, now = new Date()) {
  const a = toMs(activity && activity.occurredAt);
  const n = toMs(now);
  if (a == null || n == null) return null;
  return Math.max(0, jstDayNo(n) - jstDayNo(a));
}

// ===== 設定 =====
/** 日数の検査（設定の画面）。{ ok, value, message }。整数で 1〜30 だけ通す（空は既定に戻す扱いではなく、エラーにする） */
export function validateReplyWaitDays(v) {
  const s = typeof v === "string" ? v.trim() : v;
  if (s === "" || s == null) return { ok: false, value: null, message: "返事待ちの日数を入れてください（1〜30）" };
  const n = Number(s);
  if (!Number.isInteger(n) || n < REPLY_WAIT_MIN_DAYS || n > REPLY_WAIT_MAX_DAYS) {
    return { ok: false, value: null, message: `返事待ちの日数は ${REPLY_WAIT_MIN_DAYS}〜${REPLY_WAIT_MAX_DAYS} の整数で入れてください` };
  }
  return { ok: true, value: n, message: "" };
}

/** 設定（appConfig/settings.replyWaitDays）→ { days }。1〜30 の整数のときだけ採り、それ以外は既定（3日） */
export function resolveReplyWaitConfig(settings) {
  const r = validateReplyWaitDays(settings && settings.replyWaitDays);
  return { days: r.ok ? r.value : REPLY_WAIT_DEFAULT_DAYS };
}

// ===== 印を付ける =====
/** 印を付けるときに対応記録へ書く項目。caseStatus は案件のいまの状態（読めなければ null＝「状態が進んだ」では外れない） */
export function replyMarkFields(caseStatus, quoteGroupId = null) {
  const n = Number(caseStatus);
  const f = { awaitReply: true, replyState: REPLY_STATE.WAITING, caseStatusAtMark: Number.isFinite(n) && caseStatus !== null && caseStatus !== "" ? n : null };
  if (typeof quoteGroupId === "string" && quoteGroupId) f.quoteGroupId = quoteGroupId; // まとめに入っている案件だけ（入っていなければ項目を作らない）
  return f;
}
/** 送信の種類ごとに、付ける項目（付けない種類は空のオブジェクト） */
export function replyMarkForSend(kind, caseStatus, quoteGroupId = null) {
  return isReplyMarkedSend(kind) ? replyMarkFields(caseStatus, quoteGroupId) : {};
}
/** 手入力の記録（種類・チェック）→ 付ける項目。返事を待てるのはこちらから連絡した種類だけ */
export function replyMarkForManual(type, checked, caseStatus, quoteGroupId = null) {
  return checked === true && OUTBOUND_TYPES.includes(type) ? replyMarkFields(caseStatus, quoteGroupId) : {};
}

// ===== 判定 =====
/** 印が付いているか（待っている・返事があった・対応不要のどれでも） */
export function isMarked(activity) { return !!activity && activity.awaitReply === true; }

/**
 * 案件の状態が、印を付けたときより進んだか（失注・対象外になったときも、もう待たない）。案件が無い・印の状態が無いときは false
 * 失注（4）→戻し: 印を付けたあと失注になり、また戻した場合は「失注」でなくなるので、印を付けたときの状態より進んでいない限り、返事待ちに戻って見える。
 * （失注の間は外れて見え、書き換えはしないため。戻して再び待つのが自然なので、この挙動のままにする）
 */
export function statusAdvanced(activity, kase) {
  if (!activity || !kase) return false;
  if (kase.archived === true) return true;
  const st = Number(kase.status);
  if (!Number.isFinite(st)) return false;
  if (st === LOST_STATUS) return true;
  const at = activity.caseStatusAtMark;
  if (at == null || at === "") return false;
  const m = Number(at);
  if (!Number.isFinite(m)) return false;
  return st > m;
}

/** いま返事待ちか（印あり・replyState が waiting・案件の状態が進んでいない）。案件が読めないときは待ちにしない。cfg は使わない（日数の判定は isDue） */
export function isWaiting(activity, kase, now = new Date(), cfg = null) { // eslint-disable-line no-unused-vars
  if (!isMarked(activity)) return false;
  if (activity.replyState !== REPLY_STATE.WAITING) return false;
  if (!kase) return false;
  return !statusAdvanced(activity, kase);
}

/** 返事待ちで、cfg.days 日以上たっているか（ホームに出す条件） */
export function isDue(activity, kase, now = new Date(), cfg = null) {
  if (!isWaiting(activity, kase, now)) return false;
  const d = daysWaiting(activity, now);
  const limit = cfg && Number.isInteger(cfg.days) ? cfg.days : REPLY_WAIT_DEFAULT_DAYS;
  return d != null && d >= limit;
}

/** 表の1行ぶんの状態: "waiting"（待ち）／"replied"（返事があった）／"closed"（対応不要）／"advanced"（状態が進んだので外れた）／""（印なし） */
export function replyStatusOf(activity, kase) {
  if (!isMarked(activity)) return "";
  if (activity.replyState === REPLY_STATE.REPLIED) return "replied";
  if (activity.replyState === REPLY_STATE.CLOSED) return "closed";
  if (!kase) return "waiting";
  return statusAdvanced(activity, kase) ? "advanced" : "waiting";
}

/** 数える単位のキー: まとめに入っていた印は「まとめ」で1つ、そうでなければ案件で1つ */
export function unitKeyOf(activity) {
  return activity && activity.quoteGroupId ? `g:${activity.quoteGroupId}` : `c:${activity && activity.caseId}`;
}
/** 条件に合う記録の「単位のキー」の集合（まとめ1つ・案件1つで数える） */
export function dueUnitKeys(activities, casesById, now, cfg, opts = {}) {
  const match = typeof opts.match === "function" ? opts.match : () => true;
  const keys = new Set();
  for (const a of activities || []) {
    const k = casesById && casesById[a.caseId];
    if (k && match(k) && isDue(a, k, now, cfg)) keys.add(unitKeyOf(a));
  }
  return keys;
}
/** 案件ごとに1件で数える（同じ案件の印が複数残っていても1つ）。条件に合う記録の案件 ID の一覧 */
export function dueCaseIds(activities, casesById, now, cfg, opts = {}) {
  const match = typeof opts.match === "function" ? opts.match : () => true;
  const ids = new Set();
  for (const a of activities || []) {
    const k = casesById && casesById[a.caseId];
    if (k && match(k) && isDue(a, k, now, cfg)) ids.add(a.caseId);
  }
  return ids;
}

/**
 * 一覧の行を畳む。list … 表に出す対応記録（新しい順）。待ちの印でまとめ（quoteGroupId）が付いたものは、同じまとめで1行にする。
 * 戻り値: [{ act, members, groupId, caseCount, days }]。act は代表（いちばん古い記録）、members は畳んだ記録すべて、
 * caseCount はまとめの返事待ちがある案件の数（totals が渡されれば、表に出ていないものも含めた数）、days はいちばん古い記録の日数。まとめでない行は members が自分だけ・groupId は null
 */
export function collapseGroups(list, casesById, now = new Date(), totals = null) {
  const out = [];
  const byGroup = new Map();
  for (const a of list || []) {
    const waiting = replyStatusOf(a, casesById && casesById[a.caseId]) === "waiting";
    if (!waiting || !a.quoteGroupId) { out.push({ act: a, members: [a], groupId: null, caseCount: 1, days: daysWaiting(a, now) }); continue; }
    let g = byGroup.get(a.quoteGroupId);
    if (!g) { g = { act: a, members: [], groupId: a.quoteGroupId, caseCount: 0, days: null }; byGroup.set(a.quoteGroupId, g); out.push(g); }
    g.members.push(a);
    if (toMs(a.occurredAt) < toMs(g.act.occurredAt)) g.act = a; // 代表はいちばん古い記録
  }
  for (const g of byGroup.values()) {
    const src = totals && totals.get ? totals.get(g.groupId) : null;
    g.caseCount = src ? src.size : new Set(g.members.map((m) => m.caseId)).size;
    g.days = daysWaiting(g.act, now);
  }
  return out;
}
/** まとめごとの「返事待ちのある案件」の集合（collapseGroups の totals）。waitingActs は待ちの記録すべて */
export function groupCaseSets(waitingActs) {
  const m = new Map();
  for (const a of waitingActs || []) {
    if (!a.quoteGroupId) continue;
    if (!m.has(a.quoteGroupId)) m.set(a.quoteGroupId, new Set());
    m.get(a.quoteGroupId).add(a.caseId);
  }
  return m;
}

/**
 * ホームの件数（案件ごとに1件・まとめ見積もりの返事待ちは「まとめ」で1件）。activities … 印が waiting の対応記録／casesById … { caseId: 案件 }／opts.match … 案件を受け取り「この担当の分か」を返す関数（無ければ全員）
 * 案件が無い（消えた）記録は数えない
 */
export function countDue(activities, casesById, now, cfg, opts = {}) {
  return dueUnitKeys(activities, casesById, now, cfg, opts).size;
}

// ===== 書くもの =====
/** 「返事があった」: 印の更新（replyActivityId は新しく作る対応記録の ID）。ts は serverTimestamp() など */
export function repliedPatch({ by, ts, replyActivityId = null }) {
  return { replyState: REPLY_STATE.REPLIED, repliedAt: ts, repliedBy: by || "", replyActivityId };
}
/** 同じ案件に新しい印を付けたので、古い「返事待ち」を閉じる。byActivityId は新しい対応記録の ID。ts は serverTimestamp() など */
export function supersededPatch({ ts, byActivityId = null }) {
  return { replyState: REPLY_STATE.CLOSED, closedReason: "superseded", supersededBy: byActivityId, repliedAt: ts, repliedBy: "system" };
}
/** 「対応不要にする」: 印の更新（間違って付けた・もう待たないとき） */
export function closedPatch({ by, ts }) {
  return { replyState: REPLY_STATE.CLOSED, repliedAt: ts, repliedBy: by || "" };
}
/** まとめの返事で、対応記録の本文の先頭に入れる一言 */
export const groupReplyNote = (n) => `まとめ（${n}事業所）の返事`;
/**
 * 「返事があった」で足す対応記録。choice は REPLY_CHOICES の type（知らない値は email_in）。note は任意のメモ。
 * source … 元の対応記録（件名を添える）
 */
export function buildReplyActivity({ caseId, choice, note = "", userId, userName, ts, source = null, groupCount = 1 }) {
  const type = REPLY_CHOICES.some((c) => c.type === choice) ? choice : REPLY_CHOICES[0].type;
  const label = (REPLY_CHOICES.find((c) => c.type === type) || REPLY_CHOICES[0]).label;
  const origin = source && source.subject ? `「${String(source.subject).replace(/^メール送信:\s*/, "")}」への返事` : "返事";
  return {
    caseId, type, occurredAt: ts, userId: userId || null, userName: userName || "",
    subject: `${label}: ${origin}`,
    body: [groupCount > 1 ? groupReplyNote(groupCount) : "", String(note || "").trim()].filter(Boolean).join("\n"),
    attachmentUrls: [],
    replyToActivityId: source && source.id ? source.id : null,
  };
}
