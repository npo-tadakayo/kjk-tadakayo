// functions/notify-text.mjs — Chat 通知（N1 担当決定・N2/N3 日次まとめ・N4 承諾書の署名完了）の分類と文面。
// 純粋 ESM（firebase に触れない）。index.js（CommonJS）からは import() で遅延ロードして使う。
// 設計: docs/CRM改善_設計_20261021.md §3。テスト: node scripts/test-notify-text.mjs
//
// 🔴 文面に入れてよいのは「案件番号・地域・事業所名・状態・日数」まで。
//    利用者の情報・事業所の連絡先（ご担当者名・電話・メール）・承諾書の確認者名は入れない（CRM で見られる）。
//
// 定数は admin/js/constants.js と同じ値（コピーではなくテストで一致を確かめる）。
// 初期連絡の判定は ./first-contact.mjs（admin/js/first-contact.js とバイト単位で同じ。scripts/check-shared-sync.sh で検査）。

import { countBusinessDaysOver, JP_HOLIDAYS, jstDateString } from "./first-contact.mjs";

// ===== 定数（admin/js/constants.js と一致させる。test-notify-text.mjs が検査）=====
export const STATUS_LABELS = {
  1: "新規受信", 2: "確認中", 3: "受注確定", 4: "失注",
  5: "担当営業決定", 6: "事前準備中", 7: "伴走支援待ち",
  8: "伴走支援実施済", 9: "書類準備完了・申請ガイド中",
  10: "申請完了・採択待ち", 11: "採択・入金待ち",
  12: "アフターフォロー中", 13: "案件完了",
};
export const ENGAGED_STATUSES = [3, 5, 6, 7, 8, 9, 10, 11, 12, 13]; // 受注確定以降（画面の「担当営業が決まっていない案件」と同じ）
export const TERMINAL = [4, 13];                                     // 失注・完了（停滞の対象外）
export const ACTIVE_PRE_APPLY = [1, 2, 3, 5, 6, 7, 8, 9];            // 未申請の進行中（期限間近の対象）
export const STALE_DAYS = 7;                                         // 停滞＝最終更新からこの日数以上
export const DEADLINE = new Date("2027-03-12T23:59:59+09:00");       // 申請期限の既定値（settings.subsidyDeadline で上書き）

// ===== 通知だけの定数 =====
export const AWAIT_DEPOSIT_DAYS = 14;   // 入金待ち(11)のまま、この日数以上更新なし
export const DEADLINE_NEAR_DAYS = 30;   // 申請期限まで残りこの日数以下で「期限間近」
export const SECTION_LIMIT = 10;
export const TASK_LIMIT = 5;            // 「残っていること」の節（担当ごと）に並べる件数の上限
// 伴走支援実施済。これ以降（失注を除く）で発送済のまま請求書が出ていない出荷を「請求書の出し忘れ」に載せる（2026-11-08）
export const SUPPORT_DONE = 8;        // 各節に並べる件数の上限（超えた分は「…ほか N 件」）
export const ADMIN_URL = "https://kjk-tadakayo-admin.web.app";

const DAY_MS = 86400000;

/** settings.subsidyDeadline（"YYYY-MM-DD"）があればその日の 23:59:59 JST、なければ既定値。constants.js と同じ規則。 */
export function resolveDeadline(settings) {
  const v = settings && settings.subsidyDeadline;
  if (typeof v === "string" && /^\d{4}-\d{2}-\d{2}$/.test(v)) return new Date(v + "T23:59:59+09:00");
  return DEADLINE;
}

// Firestore Timestamp（toDate / toMillis）・Date・文字列・数値 → ミリ秒。取れなければ null。
function toMs(v) {
  if (v == null || v === "") return null;
  if (typeof v.toMillis === "function") return v.toMillis();
  if (typeof v.toDate === "function") return v.toDate().getTime();
  const t = v instanceof Date ? v.getTime() : typeof v === "number" ? v : Date.parse(v);
  return Number.isNaN(t) ? null : t;
}
// now から見て何日前か（切り捨て。constants.js の daysSince と同じ数え方）。値が無ければ null。
function daysSinceAt(ts, nowMs) {
  const t = toMs(ts);
  return t == null ? null : Math.floor((nowMs - t) / DAY_MS);
}

/** Chat に載せる文字列から書式・メンションに化ける記号を除く（< > * _ ~ `）。 */
export function cleanText(s) {
  return String(s ?? "").replace(/[<>*_~`]/g, "").trim();
}

// 表示名（メールの @ より前を最後の手段にする。アドレスそのものは出さない）
function nameOf(user) {
  if (!user) return "";
  const n = cleanText(user.displayName || user.name || "");
  if (n) return n;
  return cleanText(String(user.email || "").split("@")[0]);
}

/**
 * 本人へのメンション。users/{email}.chatUserId が数字5〜30桁のときだけ `<users/ID>`。
 * それ以外（未設定・形式違い）は「名前さん」（メンションにならない普通の文字）。
 */
export function mentionOf(user) {
  const id = String((user && user.chatUserId) ?? "").trim();
  if (/^\d{5,30}$/.test(id)) return `<users/${id}>`;
  const n = nameOf(user);
  return n ? `${n}さん` : "担当者さん";
}
// メンションなら「<users/ID> さん」、名前ならそのまま（「名前さん」に さん を重ねない）
function calleeOf(user) {
  const m = mentionOf(user);
  return m.startsWith("<users/") ? `${m} さん` : m;
}

/** 通知・集計の対象か（対象外＝アーカイブ済みは除く。統合で畳まれた案件も archived になっている） */
export function isLive(c) {
  return !!c && !c.archived;
}

const emailKey = (e) => String(e || "").trim().toLowerCase();

// ===== 担当ごとの「残っていること」（2026-12-26 次田さん決定。「N日以上更新なし」は何をすればよいか分からないため置き換え）=====
/**
 * 出荷からお金の進み具合を出す。取り消しは数えない。いちばん遅れている出荷に合わせる。
 * @returns {"none"|"ship"|"invoice"|"pay"|"receipt"|"done"|null} null = 出荷を読んでいない（分からない）
 */
export function moneyStage(shipments) {
  if (!Array.isArray(shipments)) return null;
  const live = shipments.filter((s) => s && s.status !== "canceled");
  if (!live.length) return "none";
  const stageOf = (s) => {
    if (s.status === "paid") return s.receiptIssuedAt ? "done" : "receipt"; // 完了のときの確認（case-complete-check.js）と同じ条件
    if (s.status === "invoiced") return "pay";
    if (s.status === "draft" || s.status === "requested") return "ship";
    return "invoice"; // shipped・状態の無い古い出荷（発送済み扱い。case-progress.js の shipStageOf と同じ）
  };
  const order = ["ship", "invoice", "pay", "receipt", "done"];
  return order[Math.min(...live.map((s) => order.indexOf(stageOf(s))))];
}
const MONEY_LEFT = {
  none: "出荷・請求の登録がない", ship: "発送の記録がまだ", invoice: "請求書がまだ",
  pay: "入金の確認がまだ", receipt: "領収証がまだ",
};

// 伴走支援が終わったのに、カードリーダーの発送・お渡しの記録が無い出荷（2026-12-27）。7日を待たずに毎朝知らせる。
// 対象: 伴走支援実施済(8)〜アフターフォロー中(12)、または案件で「渡した」を選んだのに記録がまだの案件（失注・完了は除く）
// 案件で選んだ内容（cases.readerHandover.choice・admin/js/reader-handover.js）で、次にすることを変える
export const HANDOVER_LEFT = {
  handed: "渡した日と保管場所を記録する", later: "出荷を依頼する", own: "見積もりを「事業所が購入」に直す",
};
// 物（カードリーダー）のある出荷か。明細を読んでいない出荷は、あるものとして扱う（ship-flow.js の shipQtySummary と同じ決まり）
const hasGoods = (s) => !Array.isArray(s.items)
  || s.items.some((i) => i && !i.nonStock && !["support-fee", "discount"].includes(String(i.sku || "")) && Number(i.qty) > 0);
export function handoverLeftOf(c, shipments) {
  const st = Number(c && c.status);
  if (TERMINAL.includes(st) || !Array.isArray(shipments)) return null;
  const choice = String((c.readerHandover && c.readerHandover.choice) || "");
  if (st < SUPPORT_DONE && choice !== "handed") return null;
  // 選んだのに出荷の登録が無いまま
  if (Object.hasOwn(HANDOVER_LEFT, choice) && !shipments.some((s) => s && s.status !== "canceled")) return { sos: [], note: "出荷を登録する" };
  const wait = shipments.filter((s) => s && (s.status === "draft" || s.status === "requested") && hasGoods(s));
  if (!wait.length) return null;
  const allRequested = wait.every((s) => s.status === "requested"), anyRequested = wait.some((s) => s.status === "requested");
  let note = Object.hasOwn(HANDOVER_LEFT, choice) ? HANDOVER_LEFT[choice] : "渡したか、これから送るかを確かめる";
  // 重複の登録かもしれない（画面の maybeDuplicate と同じ決まり）。言われるまま記録すると、在庫が二重に引かれる
  const sent = shipments.some((s) => s && !["draft", "requested", "canceled"].includes(s.status) && hasGoods(s));
  if (choice === "handed" && (wait.length > 1 || sent)) note = "重複した登録ならキャンセルし、渡した分だけ記録する";
  if (choice === "later" && allRequested) note = "倉庫の発送を待っている";
  if (choice === "own" && anyRequested) note = "出荷の依頼を取り消して、見積もりを「事業所が購入」に直す";
  return { sos: wait.map((s) => cleanText(s.soNumber) || "番号なし"), note };
}

/**
 * 7日以上動いていない担当案件に、いま残っていること（1案件1つ）。知らせるものが無ければ null。
 * 🔴 助成金の申請（書類・申請日・採択の結果）は知らせない（2026-12-26 次田さん決定・当面）。
 *    8・9・10 は、お金（請求・入金・領収証）が残っているときだけ載せる。
 * 1 は「新規受信のまま」、11 は「入金待ち」、発送済で請求書がまだの 8 以降は「請求書を出していない」の節にあるので、ここには載せない。
 * @param {string} today 日本時間の "YYYY-MM-DD"
 */
export function remainingTaskOf(c, shipments, today) {
  const st = Number(c && c.status);
  const visit = /^\d{4}-\d{2}-\d{2}$/.test(String((c && c.visitDate) || "")) ? c.visitDate : "";
  if ([2, 3, 5, 6, 7].includes(st)) {
    if (visit && visit >= today) return null; // 予定が決まっていて、その日を待っている
    if (visit) return { key: "taskRecord", note: `予定日 ${Number(visit.slice(5, 7))}/${Number(visit.slice(8, 10))}` };
    return { key: st === 2 ? "taskReply" : "taskSchedule", note: "" };
  }
  if ([8, 9, 10, 12].includes(st)) {
    const m = moneyStage(shipments);
    if (m == null) return null;
    // 発送済のままの出荷が1つでもあれば「請求書を出していない」の節に載る（二重に出さない。同じ条件 status === "shipped"）
    if (shipments.some((s) => s && s.status === "shipped")) return null;
    if (m !== "done") return { key: "taskMoney", note: MONEY_LEFT[m] };
    // お金は予定日に関係なく知らせる。完了の確認は、次の訪問が決まっていれば出さない
    return st === 12 && !(visit && visit >= today) ? { key: "taskFinish", note: "支援・入金・領収証は済み" } : null;
  }
  return null;
}
const TASK_KEYS = ["taskReply", "taskSchedule", "taskRecord", "taskMoney", "taskFinish"];

/**
 * 案件を日次まとめの節に振り分ける。
 * @param {object[]} cases  cases のドキュメント（id か _id・status・assignedUserId・updatedAt・receivedAt/createdAt・archived …）
 * @param {{now?:Date, deadline?:Date, holidays?:string[], shipments?:object[]}} opts
 *   shipments … 出荷（caseId・status・soNumber・shippedAt・receiptIssuedAt）。全部の状態を渡す。
 *     省略時は請求書の節と、お金の「残っていること」を作らない（出荷が無いのか、読んでいないのか分からないため）
 * @returns {{deadline:Date, deadlineDays:number, deadlineNearAll:number,
 *   overall:{firstContactOver:Entry[], newUnassigned:Entry[], engagedUnassigned:Entry[], staleUnassigned:Entry[]},
 *   assignees:Object<string,{email:string, newReceived:Entry[], taskReply:Entry[], taskSchedule:Entry[], taskRecord:Entry[], taskMoney:Entry[], taskFinish:Entry[], awaitingDeposit:Entry[], deadlineNear:Entry[], firstContactOver:Entry[], invoicePending:Entry[]}>}}
 *   overall.invoicePending・assignees[].invoicePending の Entry は { c, days: 発送からの日数|null, sos: 出荷番号[] }
 *   Entry = { c: 案件, days: number|null }（days は節ごとの日数: 超過営業日・更新なしの日数）
 */
export function classifyCases(cases, { now = new Date(), deadline = DEADLINE, holidays = JP_HOLIDAYS, shipments = null } = {}) {
  const nowMs = now.getTime();
  const today = jstDateString(now);
  const deadlineDays = Math.ceil((deadline.getTime() - nowMs) / DAY_MS);
  const deadlineNear = deadlineDays <= DEADLINE_NEAR_DAYS;
  const overall = { firstContactOver: [], newUnassigned: [], engagedUnassigned: [], staleUnassigned: [], invoicePending: [], handoverLeft: [] };
  // 案件ごとの「発送済のまま請求書を出していない出荷」（状態が空の古い出荷は数えない＝昔の記録で騒がないため）
  const shippedByCase = new Map();
  const allByCase = new Map(); // 案件ごとの全部の出荷（お金の進み具合に使う）
  for (const sh of shipments || []) {
    if (!sh || !sh.caseId) continue;
    const k = String(sh.caseId);
    if (!allByCase.has(k)) allByCase.set(k, []);
    allByCase.get(k).push(sh);
    if (sh.status !== "shipped") continue;
    if (!shippedByCase.has(k)) shippedByCase.set(k, []);
    shippedByCase.get(k).push(sh);
  }
  const assignees = {};
  let deadlineNearAll = 0;
  const bucketOf = (email) => (assignees[emailKey(email)] ||= {
    email: String(email).trim(), newReceived: [], awaitingDeposit: [], deadlineNear: [], firstContactOver: [],
    invoicePending: [], handoverLeft: [], ...Object.fromEntries(TASK_KEYS.map((k) => [k, []])),
  });

  for (const c of cases || []) {
    if (!isLive(c)) continue;
    const st = Number(c.status);
    const assigned = emailKey(c.assignedUserId) !== "";
    const since = daysSinceAt(c.updatedAt, nowMs);
    // 初期連絡の超過: 新規受信(1)のままの案件だけ（確認中(2)以降は連絡済みとみなす）。申込日は receivedAt → createdAt
    const fcOver = st === 1 ? countBusinessDaysOver(c.receivedAt || c.createdAt, now, holidays) : 0;
    const isStale = !TERMINAL.includes(st) && since != null && since >= STALE_DAYS;
    const isNear = deadlineNear && ACTIVE_PRE_APPLY.includes(st);
    if (isNear) deadlineNearAll++;

    if (fcOver > 0) overall.firstContactOver.push({ c, days: fcOver });
    // 請求書の出し忘れ: 伴走支援実施済(8)以降（失注を除く）で、発送済のまま請求書を出していない出荷がある
    const pend = st >= SUPPORT_DONE && st !== 4 ? (shippedByCase.get(String(c.id || c._id || "")) || []) : [];
    const invEntry = pend.length ? { c, days: oldestDays(pend, nowMs), sos: pend.map((x) => cleanText(x.soNumber) || "番号なし") } : null;
    const own = Array.isArray(shipments) ? (allByCase.get(String(c.id || c._id || "")) || []) : null;
    const left = invEntry ? null : handoverLeftOf(c, own); // 請求書の出し忘れがあれば、そちらを先に（1つの案件は1つの節だけ）
    const leftEntry = left ? { c, days: null, ...left } : null;
    if (!assigned) {
      if (invEntry) overall.invoicePending.push(invEntry);
      if (leftEntry) overall.handoverLeft.push(leftEntry);
      if (st === 1) overall.newUnassigned.push({ c, days: null });
      if (ENGAGED_STATUSES.includes(st)) overall.engagedUnassigned.push({ c, days: null });
      if (isStale) overall.staleUnassigned.push({ c, days: since });
      continue;
    }
    const b = bucketOf(c.assignedUserId);
    if (st === 1) b.newReceived.push({ c, days: null });
    if (isStale && !leftEntry) { // 発送・お渡しの記録の節に載る案件は、二重に出さない
      const task = remainingTaskOf(c, own, today);
      if (task) b[task.key].push({ c, days: since, note: task.note });
    }
    if (st === 11 && since != null && since >= AWAIT_DEPOSIT_DAYS) b.awaitingDeposit.push({ c, days: since });
    if (isNear) b.deadlineNear.push({ c, days: null });
    if (fcOver > 0) b.firstContactOver.push({ c, days: fcOver });
    if (invEntry) b.invoicePending.push(invEntry);
    if (leftEntry) b.handoverLeft.push(leftEntry);
  }
  // 「残っていること」は、長く止まっているものを上に（同じなら案件番号の順）
  for (const b of Object.values(assignees)) {
    for (const k of TASK_KEYS) b[k].sort((x, y) => y.days - x.days || (Number(x.c.caseNumber) || 0) - (Number(y.c.caseNumber) || 0));
  }
  // 担当ごとの空の入れ物は作らないが、念のため全部空のものは落とす
  for (const k of Object.keys(assignees)) if (!assigneeHasItems(assignees[k])) delete assignees[k];
  return { deadline, deadlineDays, deadlineNearAll, overall, assignees };
}

const ASSIGNEE_KEYS = ["newReceived", ...TASK_KEYS, "awaitingDeposit", "deadlineNear", "firstContactOver", "invoicePending", "handoverLeft"];

// 出荷のうち、発送済にしてからいちばん日数がたったもの（shippedAt が無ければ null）
function oldestDays(list, nowMs) {
  const ds = list.map((x) => daysSinceAt(x.shippedAt, nowMs)).filter((v) => v != null);
  return ds.length ? Math.max(...ds) : null;
}
function assigneeHasItems(b) { return !!b && ASSIGNEE_KEYS.some((k) => (b[k] || []).length > 0); }

// 1行: ・#123 【大阪府 豊中市】○○事業所（新規受信）…補足
function lineOf(entry, regionOf, extra) {
  const c = entry.c;
  const region = typeof regionOf === "function" ? cleanText(regionOf(c) || "") : "";
  const office = cleanText(c.officeName) || "(名称未登録)";
  const label = STATUS_LABELS[Number(c.status)] || "?";
  const ex = extra ? extra(entry) : "";
  return `・#${cleanText(c.caseNumber) || "?"} ${region}${office}（${label}）${ex}`;
}
function section(title, entries, regionOf, extra) {
  if (!entries || !entries.length) return "";
  const shown = entries.slice(0, SECTION_LIMIT).map((e) => lineOf(e, regionOf, extra)).join("\n");
  const more = entries.length > SECTION_LIMIT ? `\n…ほか ${entries.length - SECTION_LIMIT} 件` : "";
  return `\n*${title}（${entries.length}件）*\n${shown}${more}`;
}
const fcExtra = (e) => ` 初期連絡 ${e.days}営業日超過`;
const staleExtra = (e) => ` ${e.days}日更新なし`;
const leftExtra = (e) => ` ${(e.sos || []).length ? `${e.sos.join("・")}：` : ""}${e.note}`;
const invExtra = (e) => ` ${(e.sos || []).join("・")}${e.days != null ? `（発送から${e.days}日）` : ""}`;

// 「残っていること」の1行: ・#123 【大阪府 豊中市】○○事業所（補足）。状態の名前と日数は出さない（節の見出しがやること）
function taskSection(title, entries, regionOf) {
  if (!entries || !entries.length) return "";
  const line = ({ c, note }) => {
    const region = typeof regionOf === "function" ? cleanText(regionOf(c) || "") : "";
    return `・#${cleanText(c.caseNumber) || "?"} ${region}${cleanText(c.officeName) || "(名称未登録)"}${note ? `（${note}）` : ""}`;
  };
  const more = entries.length > TASK_LIMIT ? `\n…ほか ${entries.length - TASK_LIMIT} 件` : "";
  return `\n*${title}（${entries.length}件）*\n${entries.slice(0, TASK_LIMIT).map(line).join("\n")}${more}`;
}

/** 申請期限の和文（JST）。例: 2027年3月12日 */
export function deadlineText(deadline) {
  const ymd = jstDateString(deadline instanceof Date ? deadline : DEADLINE) || "";
  const [y, m, d] = ymd.split("-").map(Number);
  return y ? `${y}年${m}月${d}日` : "";
}

/**
 * 全体1通（担当なし・全員で見るもの）。載せるものが無ければ null。
 * @param {ReturnType<typeof classifyCases>} cls
 * @param {{regionOf?:(c:object)=>string}} opts  regionOf は呼び出し側（index.js の offices から【都道府県 市区町村】を作る関数）
 */
export function buildOverallDigest(cls, { regionOf } = {}) {
  const o = cls.overall;
  const body = [
    section("🚨 初期連絡が申込から5営業日を超えた新規受信", o.firstContactOver, regionOf, fcExtra),
    section("⏳ 未割当の新規案件", o.newUnassigned, regionOf),
    section("👤 受注確定以降で担当営業が決まっていない案件", o.engagedUnassigned, regionOf),
    section(`⚠️ 担当なしで${STALE_DAYS}日以上更新なし`, o.staleUnassigned, regionOf, staleExtra),
    section("📦 カードリーダーの発送・お渡しの記録がまだ（担当なし）", o.handoverLeft || [], regionOf, leftExtra),
    section("🧾 伴走支援が終わったのに請求書を出していない（担当なし）", o.invoicePending || [], regionOf, invExtra),
  ].filter(Boolean);
  if (!body.length) return null;
  const near = cls.deadlineDays <= DEADLINE_NEAR_DAYS ? `・未申請 ${cls.deadlineNearAll} 件` : "";
  return [
    `🗓 *タダカヨCRM 日次フォローアップ*（申請期限 ${deadlineText(cls.deadline)} まで残り ${cls.deadlineDays} 日${near}）`,
    ...body,
    `\n👉 案件一覧: ${ADMIN_URL}/cases.html`,
  ].join("\n");
}

/**
 * 担当ごとの1通（その人の未対応が1件以上のときだけ）。無ければ null。
 * @param {{email?:string, displayName?:string, chatUserId?:string}|null|undefined} user  users/{email}（無い担当は undefined でよい）
 * @param {object} bucket  classifyCases().assignees[メール小文字]
 */
export function buildAssigneeDigest(user, bucket, { regionOf, deadlineDays } = {}) {
  if (!assigneeHasItems(bucket)) return null;
  const who = user || { email: bucket.email };
  const days = Number.isFinite(deadlineDays) ? `（申請期限まで残り ${deadlineDays} 日）` : "";
  const body = [
    section("🚨 初期連絡の期限超過", bucket.firstContactOver, regionOf, fcExtra),
    section("📥 新規受信のまま", bucket.newReceived, regionOf),
    taskSection("📞 先方に連絡して、お返事を確かめる", bucket.taskReply, regionOf),
    taskSection("📅 伴走支援の日程を決める", bucket.taskSchedule, regionOf),
    taskSection("🤝 予定日を過ぎた支援の結果を記録する", bucket.taskRecord, regionOf),
    taskSection("🧾 請求・入金・領収証を確かめる", bucket.taskMoney, regionOf),
    taskSection("✅ 案件完了にしてよいか確かめる", bucket.taskFinish, regionOf),
    section(`💰 入金待ちが${AWAIT_DEPOSIT_DAYS}日以上`, bucket.awaitingDeposit, regionOf, staleExtra),
    section(`📋 申請期限が近い未申請${days}`, bucket.deadlineNear, regionOf),
    section("📦 カードリーダーの発送・お渡しの記録がまだ", bucket.handoverLeft || [], regionOf, leftExtra),
    section("🧾 伴走支援が終わったのに請求書を出していない", bucket.invoicePending || [], regionOf, invExtra),
  ].filter(Boolean);
  return [
    `🗓 ${calleeOf(who)}、担当案件で残っていることがあります`,
    ...body,
    `\n👉 自分の担当: ${ADMIN_URL}/cases.html?assignee=me`,
  ].join("\n");
}

/**
 * 自分で自分を担当にしたか（設定した人のメール＝担当のメール）。true なら Chat に送らない（2026-11-30 決定）。
 * 設定した人が分からない（assignedBy が無い・メールが無い）ときは false（＝送る。誰が割り当てたか分からないので知らせる）
 */
export function isSelfAssign(assignee, assignedBy) {
  const by = typeof assignedBy === "string" ? null : (assignedBy || null);
  return !!(by && assignee && emailKey(by.email) && emailKey(by.email) === emailKey(assignee.email));
}

/**
 * N1 担当が決まったときの本人への通知。見出しは【担当】（2026-11-30 見出しの統一）。
 * 自分で自分を担当にしたときは index.js が isSelfAssign で送らない（文面は念のため残す）。
 * @param {{kase:object, assignee?:object, assignedBy?:object|string, regionLabel?:string, caseId?:string}} p
 *   assignee   … users/{担当のメール}（無ければ {email}）
 *   assignedBy … 設定した人（users のドキュメントか表示名）。担当本人と同じなら「自分で設定」としてメンションしない
 */
export function assigneeNoticeText({ kase, assignee, assignedBy, regionLabel, caseId } = {}) {
  const c = kase || {};
  const by = typeof assignedBy === "string" ? { displayName: assignedBy } : (assignedBy || null);
  const self = isSelfAssign(assignee, by);
  const head = `【担当】担当営業が決まりました [案件 #${cleanText(c.caseNumber) || "?"}]`;
  const who = self
    ? `${nameOf(assignee) || "担当者"}さんが担当になりました（ご自身で設定）`
    : `${calleeOf(assignee || {})}、担当をお願いします${by && nameOf(by) ? `（設定: ${nameOf(by)}）` : ""}`;
  return [head, who, officeLine(c, regionLabel), linkLine(caseId ?? c.id ?? c._id)].filter(Boolean).join("\n");
}

/**
 * N4 承諾書にオンラインで署名されたときの通知。確認者名（署名した人の名前）は載せない。見出しは【署名】（2026-11-30）。
 * @param {{kase:object, assignee?:object|null, regionLabel?:string, caseId?:string}} p
 */
export function consentSignedText({ kase, assignee, regionLabel, caseId } = {}) {
  const c = kase || {};
  const who = assignee ? `${calleeOf(assignee)}、内容をご確認ください` : "担当: 未割当（担当を決めてください）";
  return [
    `【署名】承諾書にオンラインで署名されました [案件 #${cleanText(c.caseNumber) || "?"}]`,
    who, officeLine(c, regionLabel), linkLine(caseId ?? c.id ?? c._id),
  ].filter(Boolean).join("\n");
}

function officeLine(c, regionLabel) {
  const label = STATUS_LABELS[Number(c.status)];
  return `事業所: ${cleanText(regionLabel || "")}${cleanText(c.officeName) || "(名称未登録)"}${label ? `（${label}）` : ""}`;
}
function linkLine(id) {
  return id ? `👉 ${ADMIN_URL}/case-detail.html?id=${encodeURIComponent(String(id))}` : "";
}

/**
 * 祝日の表がその日の年まで入っているか（未登録の年は祝日が平日扱いになり、初期連絡の超過が早く出る）。
 * 日次まとめで false のときは管理者向けに「祝日の表を更新して」と添える用途。
 * @param {string|Date} day  "YYYY-MM-DD" または Date（JST で年を取る）
 */
export function holidaysCover(day, holidays = JP_HOLIDAYS) {
  const ymd = typeof day === "string" ? day : jstDateString(day);
  const y = Number(String(ymd || "").slice(0, 4));
  if (!y) return false;
  return (holidays || []).some((h) => Number(String(h).slice(0, 4)) === y);
}

// ===== 伺える地域のスタッフへのメンション（2026-12-04 決定）=====
// 新しい案件の受付通知（【新規】【新規・ご発注】）に、その都道府県を「伺える地域」（users.serviceAreas）に
// 選んでいるスタッフを @メンションする1行を足す。対象は本番の操作ができる人（有効・管理者／スタッフ／ロール未設定）。
// 練習生・閲覧のみ・倉庫・無効は外す（accept-flow.js の roleAllows(user,"editor") と同じ考え方）。
// 該当者がいなければ空文字（今までどおりの投稿）。多いときは先頭 max 人まで出し、残りは「ほか◯名」。
export const AREA_MENTION_MAX = 10;

/** その都道府県の案件に声をかけてよいスタッフか */
export function canTakeArea(user, prefecture) {
  const p = cleanText(prefecture);
  if (!user || !p || user.active !== true) return false;
  const role = user.role == null ? "" : String(user.role);
  if (!(role === "" || role === "staff" || role === "admin")) return false;
  return Array.isArray(user.serviceAreas) && user.serviceAreas.includes(p);
}

/**
 * 「📍 伺える方（◯◯県）: 山田さん 佐藤さん ほか3名」の1行（名前だけ。メンションはしない）。該当者がいなければ ""。
 * @param {object[]} users  users の文書（email を含む）
 * @param {string} prefecture  案件の都道府県（例 "大阪府"）
 */
export function areaNameLine(users, prefecture, { max = AREA_MENTION_MAX } = {}) {
  const hits = (users || []).filter((u) => canTakeArea(u, prefecture))
    .sort((a, b) => String(a.email || "").localeCompare(String(b.email || "")));
  if (!hits.length) return "";
  const shown = hits.slice(0, Math.max(1, max)).map((u) => `${nameOf(u) || "担当者"}さん`);
  const rest = hits.length - shown.length;
  return `📍 伺える方（${cleanText(prefecture)}）: ${shown.join(" ")}${rest > 0 ? ` ほか${rest}名` : ""}`;
}

// ===== 受付通知の「人」の行（2026-12-14 第1段・決定2／2026-12-23 出し分けを変更）=====
// 【新規】【新規・ご発注】【追記】【見積】【受注】の5種類に同じ行を付ける。順番は「人の行（👤 か 📍）→ 🧭」。
//  担当がすでに決まっている案件（📍 の行は出さない）:
//   👤 担当: @…                              … 担当本人にメンション（Chat のIDが無い人は「名前さん」）
//   🧭 振り分け: ◯◯さん                       … 振り分けた人の名前だけ（メンションしない）。記録が無い古い案件は行を出さない
//  担当がまだいない案件（メンションするのは 🧭 の振り分け担当だけ）:
//   📍 伺える方（◯◯県）: 山田さん 佐藤さん    … 名前だけ。県が分かり、伺える人がいるときだけ（areaNameLine）
//   🧭 振り分け担当（◯◯県）: @…
//   🧭 振り分け担当（県が不明）: @…            … 県が分からない案件（「県が分からない問い合わせ」の担当。伺える方の行は出さない）
//   🧭 振り分け担当（◯◯県・未設定のため代わり）: @… … その県にだれもいないとき、「県が分からない問い合わせ」の担当へ（2026-12-23）
//   🧭 振り分け担当（◯◯県）: 未設定            … そこにもだれもいないとき（メンションは付けない）
/** 「🧭 振り分け担当（◯◯県）: <users/1> …」。県が空なら「県が不明」。substitute なら「（◯◯県・未設定のため代わり）」。担当の人が空なら "" */
export function triageMentionLine(triageUsers, prefecture, { max = AREA_MENTION_MAX, substitute = false } = {}) {
  const list = (triageUsers || []).filter(Boolean);
  if (!list.length) return "";
  const p = cleanText(prefecture);
  const shown = list.slice(0, Math.max(1, max)).map((u) => mentionOf(u));
  const rest = list.length - shown.length;
  const label = (p || "県が不明") + (substitute && p ? "・未設定のため代わり" : "");
  return `🧭 振り分け担当（${label}）: ${shown.join(" ")}${rest > 0 ? ` ほか${rest}名` : ""}`;
}

/** 振り分け担当がだれも入っていないとき: 「🧭 振り分け担当（◯◯県）: 未設定」（メンションは付けない）。県が空なら「県が不明」 */
export function triageUnsetLine(prefecture) {
  return `🧭 振り分け担当（${cleanText(prefecture) || "県が不明"}）: 未設定`;
}

/** 「👤 担当: <users/1>」。chatUserId が無い人は「👤 担当: 名前さん」。担当（users の文書か {name}）が無ければ "" */
export function assigneeLine(user) {
  return user ? `👤 担当: ${mentionOf(user)}` : "";
}

/** 「🧭 振り分け: ◯◯さん」。名前だけでメンションしない。名前が無ければ "" */
export function triagedLine(name) {
  const n = cleanText(name);
  return n ? `🧭 振り分け: ${n}さん` : "";
}

/**
 * 受付通知に足す行（配列）。
 * @param {{prefecture?:string, areaUsers?:object[], triageUsers?:object[], assignee?:object|null, triagedName?:string, assignedName?:string}} p
 *   assignee     … すでに決まっている担当（users の文書。無ければ {name}）。空なら担当なし
 *   triagedName  … 振り分けた人の名前（担当があるときだけ使う）
 *   assignedName … 名前だけで担当を渡す形（assignee が無いとき）
 *   areaUsers    … 担当なしのとき: 伺える地域にその県を選んでいる人（users の文書・email 付き。名前だけ出す）
 *   triageUsers  … 担当なしのとき: その県の振り分け担当（settings.triageAssignees → users の文書。県が不明なら「県が分からない問い合わせ」の人たち。だれもいなければ空＝「未設定」と出す）
 */
export function intakeAssignLines({ prefecture, areaUsers, triageUsers, triageSubstitute = false, assignee, triagedName, assignedName } = {}) {
  const who = assignee || (cleanText(assignedName) ? { name: assignedName } : null);
  if (who) return [assigneeLine(who), triagedLine(triagedName)].filter(Boolean);
  const p = cleanText(prefecture);
  const area = p ? areaNameLine(areaUsers, p) : "";
  return [area, triageMentionLine(triageUsers, p, { substitute: triageSubstitute }) || triageUnsetLine(p)].filter(Boolean);
}

/**
 * 複数の事業所（まとめ見積もり・まとめ受注）の行をまとめる。全部同じ行なら1組だけ、違うときは案件ごとに「案件 #番号」の見出しを付ける
 * （県が違う・担当が違うことがあるので、混ぜずに案件ごとに分ける）。
 * @param {{caseNumber?:any, lines:string[]}[]} items
 * @returns {string[]}
 */
export function groupIntakeLines(items) {
  const list = (items || []).filter((i) => i && Array.isArray(i.lines) && i.lines.length);
  if (!list.length) return [];
  const key = (i) => i.lines.join("\n");
  if (list.every((i) => key(i) === key(list[0]))) return list[0].lines.slice();
  return list.flatMap((i) => [`案件 #${cleanText(i.caseNumber) || "?"}`, ...i.lines]);
}
