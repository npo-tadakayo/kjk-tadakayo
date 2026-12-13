// 返事待ちの判定（admin/js/reply-wait.js）の単体テスト。依存なし。node scripts/test-reply-wait.mjs
// 画面とのつなぎ（ホーム・やりとり・案件詳細・設定・sidebar・Functions の印）は、読んで確かめる部分をこのファイルの後半に置く。
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  REPLY_STATE, REPLY_WAIT_DEFAULT_DAYS, CONTACT_TYPES, OUTBOUND_TYPES, REPLY_CHOICES, SEND_KINDS,
  isReplyMarkedSend, daysWaiting, validateReplyWaitDays, resolveReplyWaitConfig,
  replyMarkFields, replyMarkForSend, replyMarkForManual, isMarked, statusAdvanced, isWaiting, isDue, replyStatusOf, countDue,
  repliedPatch, closedPatch, buildReplyActivity,
} from "../admin/js/reply-wait.js";

let n = 0;
const t = (name, fn) => { try { fn(); n++; } catch (e) { console.error(`NG: ${name}\n${e.message}`); process.exit(1); } };
const read = (f) => readFileSync(new URL(`../${f}`, import.meta.url), "utf8");

// JST の日時から Date を作る（"2026-12-10 23:59" → JST）
const jst = (s) => new Date(`${s.replace(" ", "T")}:00+09:00`);
const act = (o = {}) => ({ awaitReply: true, replyState: "waiting", caseStatusAtMark: 2, occurredAt: jst("2026-12-10 10:00"), ...o });

t("日数は JST の暦の日で数える（土日も数える・同じ日は0）", () => {
  assert.equal(daysWaiting(act(), jst("2026-12-10 23:59")), 0);
  assert.equal(daysWaiting(act(), jst("2026-12-11 00:00")), 1);
  assert.equal(daysWaiting(act(), jst("2026-12-13 00:00")), 3); // 12/10（木）→ 12/13（日）＝土日を含めて3日
  assert.equal(daysWaiting(act({ occurredAt: jst("2026-12-10 23:59") }), jst("2026-12-13 00:01")), 3); // 24時間たっていなくても暦の日で3日
  assert.equal(daysWaiting(act({ occurredAt: jst("2026-12-10 00:00") }), jst("2026-12-12 23:59")), 2);
  assert.equal(daysWaiting(act({ occurredAt: jst("2026-12-10 00:00") }), jst("2026-12-13 00:00")), 3);
});
t("日数: 端末の時計の地域に左右されない・未来は0・読めなければ null", () => {
  // UTC の 12/10 16:00 は JST の 12/11 01:00
  assert.equal(daysWaiting({ occurredAt: new Date("2026-12-10T16:00:00Z") }, new Date("2026-12-11T14:59:00Z")), 0); // JST 12/11 → 12/11 23:59
  assert.equal(daysWaiting({ occurredAt: new Date("2026-12-10T16:00:00Z") }, new Date("2026-12-11T15:00:00Z")), 1); // JST 12/12 0:00
  assert.equal(daysWaiting(act({ occurredAt: jst("2026-12-14 10:00") }), jst("2026-12-13 10:00")), 0);
  assert.equal(daysWaiting({}, jst("2026-12-13 10:00")), null);
  assert.equal(daysWaiting({ occurredAt: "x" }, jst("2026-12-13 10:00")), null);
  assert.equal(daysWaiting(act({ occurredAt: { toMillis: () => jst("2026-12-10 10:00").getTime() } }), jst("2026-12-12 10:00")), 2); // Timestamp
  assert.equal(daysWaiting(act({ occurredAt: { seconds: jst("2026-12-10 10:00").getTime() / 1000 } }), jst("2026-12-12 10:00")), 2);
});

t("日数の設定の検査: 1〜30 の整数だけ", () => {
  for (const ok of [1, 3, 30, "7", " 10 "]) assert.equal(validateReplyWaitDays(ok).ok, true, String(ok));
  for (const bad of [0, 31, -1, 1.5, "abc", "", null, undefined, NaN, "3.5"]) {
    const r = validateReplyWaitDays(bad);
    assert.equal(r.ok, false, String(bad)); assert.ok(r.message.length > 0);
  }
  assert.equal(validateReplyWaitDays("7").value, 7);
});
t("設定 → 日数（正しくなければ既定の3日）", () => {
  assert.equal(REPLY_WAIT_DEFAULT_DAYS, 3);
  assert.deepEqual(resolveReplyWaitConfig({}), { days: 3 });
  assert.deepEqual(resolveReplyWaitConfig(null), { days: 3 });
  assert.deepEqual(resolveReplyWaitConfig({ replyWaitDays: 5 }), { days: 5 });
  assert.deepEqual(resolveReplyWaitConfig({ replyWaitDays: "10" }), { days: 10 });
  for (const bad of [0, 31, 2.5, "x", null, ""]) assert.deepEqual(resolveReplyWaitConfig({ replyWaitDays: bad }), { days: 3 }, String(bad));
});

t("どの送信に印を付けるか（見積書・見積もりの案内は付ける・受注確定の確認・自由なメールは付けない）", () => {
  for (const k of ["quote_web", "quote_web_group", "quote_staff_notice", "quote_staff_pdf", "quote_staff_resend", "quote_staff_group", "quote_revised"]) assert.equal(isReplyMarkedSend(k), true, k);
  for (const k of ["accept_confirm", "case_free_mail", "unknown", "", undefined]) assert.equal(isReplyMarkedSend(k), false, String(k));
  assert.deepEqual(replyMarkForSend("quote_staff_pdf", 2), { awaitReply: true, replyState: "waiting", caseStatusAtMark: 2 });
  assert.deepEqual(replyMarkForSend("accept_confirm", 3), {});
});
t("印の項目: 状態が読めなければ null", () => {
  assert.deepEqual(replyMarkFields(2), { awaitReply: true, replyState: "waiting", caseStatusAtMark: 2 });
  assert.equal(replyMarkFields(null).caseStatusAtMark, null);
  assert.equal(replyMarkFields(undefined).caseStatusAtMark, null);
  assert.equal(replyMarkFields("3").caseStatusAtMark, 3);
});
t("手入力: こちらから連絡した種類でチェックしたときだけ", () => {
  assert.deepEqual(replyMarkForManual("email_out", true, 2), { awaitReply: true, replyState: "waiting", caseStatusAtMark: 2 });
  assert.deepEqual(replyMarkForManual("phone_out", true, 5), { awaitReply: true, replyState: "waiting", caseStatusAtMark: 5 });
  assert.deepEqual(replyMarkForManual("email_out", false, 2), {}); // 既定オフ
  assert.deepEqual(replyMarkForManual("email_out", undefined, 2), {});
  for (const ty of ["email_in", "phone_in", "visit", "memo"]) assert.deepEqual(replyMarkForManual(ty, true, 2), {}, ty);
});

t("案件の状態が進んだら外れる（印のときの状態より大きくなったとき）", () => {
  assert.equal(statusAdvanced(act(), { status: 2 }), false);
  assert.equal(statusAdvanced(act(), { status: 3 }), true);
  assert.equal(statusAdvanced(act({ caseStatusAtMark: 3 }), { status: 3 }), false);
  assert.equal(statusAdvanced(act({ caseStatusAtMark: 3 }), { status: 2 }), false); // 戻ったら待ちのまま
  assert.equal(statusAdvanced(act({ caseStatusAtMark: 3 }), { status: 13 }), true);
  assert.equal(statusAdvanced(act({ caseStatusAtMark: null }), { status: 9 }), false); // 状態の記録が無い印は、状態では外さない
  assert.equal(statusAdvanced(act({ caseStatusAtMark: undefined }), { status: 9 }), false);
  assert.equal(statusAdvanced(act(), { status: "3" }), true);
  assert.equal(statusAdvanced(act(), null), false);
});
t("失注・対象外になったら、もう待たない（状態の大小に関わらず）", () => {
  assert.equal(statusAdvanced(act({ caseStatusAtMark: 7 }), { status: 4 }), true); // 失注（4）は 7 より小さいが外れる
  assert.equal(statusAdvanced(act({ caseStatusAtMark: 2 }), { status: 2, archived: true }), true);
});

t("いま返事待ちか", () => {
  const now = jst("2026-12-13 09:00");
  assert.equal(isWaiting(act(), { status: 2 }, now), true);
  assert.equal(isWaiting(act(), { status: 3 }, now), false);                       // 状態が進んだ
  assert.equal(isWaiting(act({ replyState: "replied" }), { status: 2 }, now), false);
  assert.equal(isWaiting(act({ replyState: "closed" }), { status: 2 }, now), false);
  assert.equal(isWaiting(act({ awaitReply: false }), { status: 2 }, now), false);
  assert.equal(isWaiting({ type: "gmail_sent" }, { status: 2 }, now), false);      // 印なし
  assert.equal(isWaiting(act(), null, now), false);                                 // 案件が読めない
  assert.equal(isMarked(act({ replyState: "replied" })), true);
  assert.equal(isMarked({}), false);
});
t("ホームに出す条件: 設定の日数以上（3日ちょうどから）", () => {
  const cfg = { days: 3 };
  const a = act({ occurredAt: jst("2026-12-10 23:59") });
  assert.equal(isDue(a, { status: 2 }, jst("2026-12-12 23:59"), cfg), false); // 2日
  assert.equal(isDue(a, { status: 2 }, jst("2026-12-13 00:00"), cfg), true);  // 3日（暦の日）
  assert.equal(isDue(a, { status: 2 }, jst("2026-12-13 00:00"), { days: 4 }), false);
  assert.equal(isDue(a, { status: 2 }, jst("2026-12-13 00:00"), { days: 1 }), true);
  assert.equal(isDue(a, { status: 3 }, jst("2026-12-20 00:00"), cfg), false);     // 状態が進んだら日数に関わらず外れる
  assert.equal(isDue(a, { status: 2 }, jst("2026-12-13 00:00")), true);           // cfg なしは既定の3日
});
t("1行の状態（バッジの材料）", () => {
  assert.equal(replyStatusOf({}, { status: 2 }), "");
  assert.equal(replyStatusOf(act(), { status: 2 }), "waiting");
  assert.equal(replyStatusOf(act(), { status: 3 }), "advanced");
  assert.equal(replyStatusOf(act({ replyState: "replied" }), { status: 3 }), "replied");
  assert.equal(replyStatusOf(act({ replyState: "closed" }), { status: 2 }), "closed");
});
t("ホームの件数: 担当・日数・状態・案件なしを見る", () => {
  const now = jst("2026-12-13 09:00");
  const cases = { c1: { status: 2, assignedUserId: "me@x" }, c2: { status: 2, assignedUserId: "you@x" }, c3: { status: 5, assignedUserId: "me@x" }, c4: { status: 2, archived: true } };
  const acts = [
    act({ caseId: "c1" }),                                  // 数える
    act({ caseId: "c1", occurredAt: jst("2026-12-12 10:00") }), // 1日（まだ）
    act({ caseId: "c2" }),                                  // 数える（全員）
    act({ caseId: "c3" }),                                  // 状態が進んだ（2 → 5）
    act({ caseId: "c4" }),                                  // 対象外
    act({ caseId: "none" }),                                // 案件なし
  ];
  assert.equal(countDue(acts, cases, now, { days: 3 }), 2);
  assert.equal(countDue(acts, cases, now, { days: 3 }, { match: (k) => k.assignedUserId === "me@x" }), 1);
  assert.equal(countDue([], cases, now, { days: 3 }), 0);
  assert.equal(countDue(null, cases, now, { days: 3 }), 0);
});

t("返事があった／対応不要の書き込み", () => {
  const ts = { serverTs: 1 };
  assert.deepEqual(repliedPatch({ by: "山田", ts, replyActivityId: "n1" }), { replyState: "replied", repliedAt: ts, repliedBy: "山田", replyActivityId: "n1" });
  assert.deepEqual(closedPatch({ by: "山田", ts }), { replyState: "closed", repliedAt: ts, repliedBy: "山田" });
  const a = buildReplyActivity({ caseId: "c1", choice: "phone_in", note: " 来週で調整 ", userId: "u1", userName: "山田", ts, source: { id: "a1", subject: "メール送信: お見積書（EST-1）" } });
  assert.equal(a.type, "phone_in"); assert.equal(a.caseId, "c1"); assert.equal(a.body, "来週で調整");
  assert.equal(a.subject, "電話（着信）: 「お見積書（EST-1）」への返事"); assert.equal(a.replyToActivityId, "a1");
  assert.equal(buildReplyActivity({ caseId: "c1", choice: "bogus", ts }).type, "email_in"); // 知らない値は既定（メール受信）
  assert.equal(buildReplyActivity({ caseId: "c1", ts }).type, "email_in");
  assert.deepEqual(REPLY_CHOICES.map((c) => c.type), ["email_in", "phone_in", "visit"]);
  assert.ok(CONTACT_TYPES.includes("visit") && OUTBOUND_TYPES.every((x) => CONTACT_TYPES.includes(x)));
});

// ---- つなぎ（読んで確かめる）----
t("Functions: 印を付ける送信・付けない送信が reply-wait.js の分類どおり（gmail_sent を書く9か所）", () => {
  const src = read("functions/index.js");
  assert.equal((src.match(/type: "gmail_sent"/g) || []).length, 9, "gmail_sent を書く場所が増減した。reply-wait.js の SEND_KINDS に分類を足す");
  const used = [...src.matchAll(/replyMarkFor\("([a-z_]+)"/g)].map((m) => m[1]).sort();
  assert.deepEqual(used, ["quote_revised", "quote_staff_group", "quote_staff_notice", "quote_staff_pdf", "quote_staff_resend", "quote_web", "quote_web_group"]);
  for (const k of used) assert.equal(SEND_KINDS[k], true, k);
  assert.equal(SEND_KINDS.accept_confirm, false); assert.equal(SEND_KINDS.case_free_mail, false);
  assert.ok(src.includes('import("./reply-wait.mjs")'));
});
t("画面: ホーム・やりとり・案件詳細・設定が同じ部品を使い、ボタンは閲覧のみに出さない", () => {
  const dash = read("admin/js/dashboard.js");
  assert.match(dash, /countDue\(/); assert.match(dash, /resolveReplyWaitConfig\(appSettings\)/); assert.match(dash, /\/exchanges\.html\?waiting=1/);
  const ex = read("admin/js/exchanges.js");
  assert.match(ex, /replyActionsHtml\(a\._id, canAct\)/); assert.match(ex, /canAct = !hasRole\(myRole, ROLE\.VIEWER\)/); assert.match(ex, /limit\(READ_LIMIT\)/);
  const ui = read("admin/js/reply-wait-ui.js");
  assert.ok((ui.match(/data-viewer-lock/g) || []).length >= 3, "ボタンに data-viewer-lock が無い");
  const cd = read("admin/js/case-detail.js");
  assert.match(cd, /replyMarkForManual\(/); assert.match(cd, /bindReplyActions\(/);
  const st = read("admin/js/settings.js");
  assert.match(st, /validateReplyWaitDays\(\$\("replyWaitDays"\)\.value\)/); assert.match(st, /replyWaitDays: rwd\.value/);
  assert.match(read("admin/js/sidebar.js"), /"\/exchanges\.html", "ti-messages"/);
  assert.match(read("admin/exchanges.html"), /\/js\/exchanges\.js/);
});
t("索引: やりとりの読み取り（type と occurredAt）があり、返事待ちの読み取りは索引を増やさない作り", () => {
  const idx = JSON.parse(read("firestore.indexes.json")).indexes;
  const ok = idx.some((i) => i.collectionGroup === "activities" && i.fields.length === 2 && i.fields[0].fieldPath === "type" && i.fields[1].fieldPath === "occurredAt" && i.fields[1].order === "DESCENDING");
  assert.ok(ok, "activities の (type, occurredAt desc) の索引が無い");
  const ex = read("admin/js/exchanges.js");
  const waiting = ex.slice(ex.indexOf("if (waitingOnly) {"), ex.indexOf("} else {", ex.indexOf("if (waitingOnly) {")));
  assert.ok(!/orderBy\(/.test(waiting), "返事待ちの読み取りに orderBy があると複合索引が要る");
});

console.log(`ok reply-wait（${n}件）`);
