// Chat 通知の分類と文面（functions/notify-text.mjs）のテスト。node scripts/test-notify-text.mjs
// 設計: docs/CRM改善_設計_20261021.md §3・§11
import assert from "node:assert/strict";
import * as N from "../functions/notify-text.mjs";
import * as C from "../admin/js/constants.js";
import * as FCadmin from "../admin/js/first-contact.js";
import * as FCfn from "../functions/first-contact.mjs";

let n = 0;
const t = (name, fn) => { fn(); n++; };

// JST 正午の Date
const d = (s, time = "12:00:00") => new Date(`${s}T${time}+09:00`);
const daysAgo = (now, k) => new Date(now.getTime() - k * 86400000);
const NOW = d("2026-10-21", "09:00:00"); // 水曜

// ===== 定数が admin/js/constants.js と一致する（コピーしていないことの担保）=====
t("定数の一致", () => {
  assert.deepEqual(N.STATUS_LABELS, C.STATUS_LABELS);
  assert.deepEqual(N.ENGAGED_STATUSES, C.ENGAGED_STATUSES);
  assert.deepEqual(N.TERMINAL, C.TERMINAL);
  assert.deepEqual(N.ACTIVE_PRE_APPLY, C.ACTIVE_PRE_APPLY);
  assert.equal(N.STALE_DAYS, C.STALE_DAYS);
  assert.equal(N.DEADLINE.getTime(), C.DEADLINE.getTime());
});

// ===== resolveDeadline は constants.js と同じ結果 =====
t("resolveDeadline", () => {
  for (const s of [undefined, null, {}, { subsidyDeadline: "2027-02-28" }, { subsidyDeadline: "2027/02/28" },
    { subsidyDeadline: "" }, { subsidyDeadline: 20270228 }, { subsidyDeadline: "2026-12-01" }]) {
    assert.equal(N.resolveDeadline(s).getTime(), C.resolveDeadline(s).getTime(), JSON.stringify(s));
  }
  assert.equal(N.resolveDeadline({ subsidyDeadline: "2027-02-28" }).toISOString(), "2027-02-28T14:59:59.000Z");
});

// ===== functions/first-contact.mjs が admin 側と同じ結果（既存 test-first-contact の代表点）=====
t("first-contact の同一性", () => {
  const pairs = [["2026-10-16", "2026-10-23"], ["2026-10-16", "2026-10-26"], ["2026-11-02", "2026-11-11"],
    ["2026-09-18", "2026-10-01"], ["2025-12-26", "2026-01-13"], ["2026-12-30", "2027-01-12"], ["2027-03-19", "2027-03-30"],
    ["2026-10-20", "2026-10-16"]];
  for (const [a, b] of pairs) {
    assert.equal(FCfn.countBusinessDaysOver(d(a), d(b)), FCadmin.countBusinessDaysOver(d(a), d(b)), `${a}→${b}`);
    assert.equal(FCfn.businessDaysElapsed(d(a), d(b)), FCadmin.businessDaysElapsed(d(a), d(b)), `${a}→${b}`);
  }
  assert.deepEqual(FCfn.JP_HOLIDAYS, FCadmin.JP_HOLIDAYS);
  assert.equal(FCfn.FIRST_CONTACT_LIMIT, FCadmin.FIRST_CONTACT_LIMIT);
  assert.equal(FCfn.countBusinessDaysOver(d("2026-10-16"), d("2026-10-26")), 1);
});

// ===== mentionOf =====
t("mentionOf", () => {
  assert.equal(N.mentionOf({ chatUserId: "12345", displayName: "次田" }), "<users/12345>");
  assert.equal(N.mentionOf({ chatUserId: "1".repeat(30) }), `<users/${"1".repeat(30)}>`);
  assert.equal(N.mentionOf({ chatUserId: 109876543210 }), "<users/109876543210>"); // 数値で入っていても数字なら可
  assert.equal(N.mentionOf({ chatUserId: " 12345 ", displayName: "次田" }), "<users/12345>");
  assert.equal(N.mentionOf({ chatUserId: "1234", displayName: "次田" }), "次田さん");        // 4桁は不可
  assert.equal(N.mentionOf({ chatUserId: "1".repeat(31), displayName: "次田" }), "次田さん"); // 31桁は不可
  assert.equal(N.mentionOf({ chatUserId: "users/12345", displayName: "次田" }), "次田さん");  // 数字のみ
  assert.equal(N.mentionOf({ chatUserId: "all", displayName: "次田" }), "次田さん");
  assert.equal(N.mentionOf({ displayName: "<b>*次田*</b>_~`" }), "b次田/bさん");             // 記号は除去
  assert.equal(N.mentionOf({ displayName: "<users/all>" }), "users/allさん");               // メンションに化けない
  assert.equal(N.mentionOf({ email: "sato@tadakayo.jp" }), "satoさん");                     // users に名前が無い→@の前
  assert.equal(N.mentionOf(null), "担当者さん");
  assert.ok(!N.mentionOf({ email: "sato@tadakayo.jp" }).includes("@"));
});

// ===== isLive =====
t("isLive", () => {
  assert.equal(N.isLive({ status: 1 }), true);
  assert.equal(N.isLive({ status: 1, archived: true }), false);
  assert.equal(N.isLive({ status: 1, archived: false }), true);
  assert.equal(N.isLive(null), false);
});

// ===== 分類の境界 =====
const base = (o) => ({ caseNumber: o.id, officeName: `事業所${o.id}`, updatedAt: NOW, receivedAt: d("2026-10-20"), ...o });

t("停滞 6日/7日", () => {
  const cls = N.classifyCases([
    base({ id: "a6", status: 5, assignedUserId: "a@tadakayo.jp", updatedAt: daysAgo(NOW, 6) }),
    base({ id: "a7", status: 5, assignedUserId: "a@tadakayo.jp", updatedAt: daysAgo(NOW, 7) }),
    base({ id: "u6", status: 2, updatedAt: daysAgo(NOW, 6) }),
    base({ id: "u7", status: 2, updatedAt: daysAgo(NOW, 7) }),
    base({ id: "t13", status: 13, assignedUserId: "a@tadakayo.jp", updatedAt: daysAgo(NOW, 30) }), // 完了は対象外
    base({ id: "t4", status: 4, updatedAt: daysAgo(NOW, 30) }),                                 // 失注は対象外
    base({ id: "nu", status: 6, assignedUserId: "a@tadakayo.jp", updatedAt: null }),           // 更新日なしは停滞にしない
  ], { now: NOW });
  assert.deepEqual(cls.assignees["a@tadakayo.jp"].taskSchedule.map((e) => e.c.id), ["a7"]);
  assert.equal(cls.assignees["a@tadakayo.jp"].taskSchedule[0].days, 7);
  assert.deepEqual(cls.overall.staleUnassigned.map((e) => e.c.id), ["u7"]);
  // Timestamp 相当（toMillis）も読める
  const ts = { toMillis: () => daysAgo(NOW, 8).getTime() };
  const cls2 = N.classifyCases([base({ id: "x", status: 6, assignedUserId: "a@tadakayo.jp", updatedAt: ts })], { now: NOW });
  assert.equal(cls2.assignees["a@tadakayo.jp"].taskSchedule[0].days, 8);
});

// ===== 担当ごとの「残っていること」（2026-12-26）=====
t("moneyStage: いちばん遅れている出荷に合わせる", () => {
  const m = N.moneyStage;
  assert.equal(m(null), null);        // 読んでいない
  assert.equal(m(undefined), null);
  assert.equal(m([]), "none");
  assert.equal(m([{ status: "canceled" }]), "none");
  assert.equal(m([{ status: "draft" }]), "ship");
  assert.equal(m([{ status: "requested" }]), "ship");
  assert.equal(m([{ status: "shipped" }]), "invoice");
  assert.equal(m([{}]), "invoice");   // 状態の無い古い出荷は発送済み扱い
  assert.equal(m([{ status: "invoiced" }]), "pay");
  assert.equal(m([{ status: "paid" }]), "receipt");
  assert.equal(m([{ status: "paid", receiptIssuedAt: "x" }]), "done");
  assert.equal(m([{ status: "canceled" }, { status: "paid", receiptIssuedAt: "x" }]), "done");
  assert.equal(m([{ status: "paid", receiptIssuedAt: "x" }, { status: "invoiced" }]), "pay");
});

t("remainingTaskOf: 状態・訪問予定日・お金から1つ決める", () => {
  const T = "2026-10-21", done = [{ status: "paid", receiptIssuedAt: "x" }];
  const f = (c, sh = done) => { const x = N.remainingTaskOf(c, sh, T); return x && [x.key, x.note]; };
  assert.deepEqual(f({ status: 2 }), ["taskReply", ""]);
  for (const st of [3, 5, 6, 7]) assert.deepEqual(f({ status: st }), ["taskSchedule", ""], `状態${st}`);
  for (const st of [2, 3, 5, 6, 7]) {
    assert.equal(f({ status: st, visitDate: "2026-10-21" }), null, "予定日の当日は出さない");
    assert.equal(f({ status: st, visitDate: "2026-11-05" }), null, "予定日を待っている案件は出さない");
    assert.deepEqual(f({ status: st, visitDate: "2026-10-05" }), ["taskRecord", "予定日 10/5"]);
  }
  assert.deepEqual(f({ status: 7, visitDate: "10月5日" }), ["taskSchedule", ""]); // 形の違う日付は無いものとして扱う
  // 助成金の申請だけが残っている案件は知らせない（2026-12-26 次田さん決定）
  for (const st of [8, 9, 10]) assert.equal(f({ status: st }), null, `状態${st}`);
  // お金が残っていれば知らせる
  assert.deepEqual(f({ status: 8 }, [{ status: "invoiced" }]), ["taskMoney", "入金の確認がまだ"]);
  assert.deepEqual(f({ status: 9 }, [{ status: "paid" }]), ["taskMoney", "領収証がまだ"]);
  assert.deepEqual(f({ status: 10 }, [{ status: "draft" }]), ["taskMoney", "発送の記録がまだ"]);
  assert.deepEqual(f({ status: 12 }, []), ["taskMoney", "出荷・請求の登録がない"]);
  assert.equal(f({ status: 8 }, [{ status: "shipped" }]), null, "「請求書を出していない」の節と二重にしない");
  assert.equal(f({ status: 8 }, null), null, "出荷を読んでいなければ決めつけない");
  assert.deepEqual(f({ status: 12 }), ["taskFinish", "支援・入金・領収証は済み"]);
  for (const st of [1, 4, 11, 13]) assert.equal(f({ status: st }), null, `状態${st}`);
  // 次の訪問が決まっていれば完了は促さない。お金は予定日に関係なく出す
  assert.equal(f({ status: 12, visitDate: "2026-11-05" }), null);
  assert.deepEqual(f({ status: 8, visitDate: "2026-11-05" }, [{ status: "invoiced" }]), ["taskMoney", "入金の確認がまだ"]);
  // 状態の無い古い出荷は「請求書を出していない」の節に載らないので、ここで出す（どこにも出ない穴を作らない）
  assert.deepEqual(f({ status: 8 }, [{}]), ["taskMoney", "請求書がまだ"]);
  assert.deepEqual(f({ status: 12 }, [{}, { status: "invoiced" }]), ["taskMoney", "請求書がまだ"]);
});

t("お金が残る案件は、必ず1つの節だけに出る（出荷が混ざっていても）", () => {
  const A = "a@tadakayo.jp", kinds = [{}, { status: "draft" }, { status: "requested" }, { status: "shipped" }, { status: "invoiced" }, { status: "paid" }];
  for (const st of [8, 9, 10, 12]) for (const x of kinds) for (const y of kinds) {
    const cls = N.classifyCases([base({ id: "k", status: st, assignedUserId: A, updatedAt: daysAgo(NOW, 9) })],
      { now: NOW, shipments: [{ ...x, caseId: "k" }, { ...y, caseId: "k" }] });
    const b = cls.assignees[A];
    const where = b ? Object.keys(b).filter((k) => Array.isArray(b[k]) && b[k].length) : [];
    assert.equal(where.length, 1, `状態${st} ${JSON.stringify([x, y])} → ${where}`);
  }
});

t("発送・お渡しの記録がまだの案件は、7日を待たずに、選んだ内容に合わせて知らせる（2026-12-27）", () => {
  const A = "a@tadakayo.jp", draft = { status: "draft", soNumber: "SH-1" };
  const run = (c, ships = [draft]) => N.classifyCases([base({ id: "k", caseNumber: "7", assignedUserId: A, updatedAt: daysAgo(NOW, 0), ...c })],
    { now: NOW, shipments: ships.map((x) => ({ ...x, caseId: "k" })) });
  const left = (c, s) => run(c, s).assignees[A]?.handoverLeft.map((e) => e.note) || [];
  assert.deepEqual(left({ status: 8 }), ["渡したか、これから送るかを確かめる"]);
  assert.deepEqual(left({ status: 8, readerHandover: { choice: "handed" } }), ["渡した日と保管場所を記録する"]);
  assert.deepEqual(left({ status: 9, readerHandover: { choice: "later" } }, [{ status: "requested", soNumber: "SH-1" }]), ["倉庫の発送を待っている"]);
  assert.deepEqual(left({ status: 8, readerHandover: { choice: "later" } }), ["出荷を依頼する"]); // 下書きのままなら、待たせない
  assert.deepEqual(left({ status: 8, readerHandover: { choice: "own" } }, [{ status: "requested" }]), ["出荷の依頼を取り消して、見積もりを「事業所が購入」に直す"]);
  assert.deepEqual(left({ status: 8, readerHandover: { choice: "handed" } }, [{ status: "canceled" }]), ["出荷を登録する"]);
  for (const other of ["paid", "draft"]) assert.deepEqual(left({ status: 8, readerHandover: { choice: "handed" } }, [{ status: other }, { status: "draft" }]), ["重複した登録ならキャンセルし、渡した分だけ記録する"], other);
  assert.deepEqual(left({ status: 8, readerHandover: { choice: "handed" } }, [{ status: "canceled" }, { status: "draft" }]), ["渡した日と保管場所を記録する"]);
  assert.deepEqual(left({ status: 8 }, []), []);
  assert.deepEqual(left({ status: 8 }, [{ status: "draft", items: [{ sku: "support-fee", qty: 1 }] }]), []); // 物の無い下書き
  assert.deepEqual(left({ status: 12, readerHandover: { choice: "own" } }), ["見積もりを「事業所が購入」に直す"]);
  assert.deepEqual(left({ status: 7, readerHandover: { choice: "handed" } }), ["渡した日と保管場所を記録する"]); // 状態を進める前でも、渡したなら
  assert.deepEqual(left({ status: 7, readerHandover: { choice: "later" } }), []); // 支援はこれから
  for (const status of [4, 13]) assert.deepEqual(left({ status, readerHandover: { choice: "handed" } }), [], String(status));
  for (const s of ["shipped", "invoiced", "paid", "canceled"]) assert.deepEqual(left({ status: 8 }, [{ status: s }]), [], s);
  const m = N.buildAssigneeDigest({ displayName: "佐藤" }, run({ status: 8, readerHandover: { choice: "handed" } }).assignees[A], { regionOf: () => "" });
  assert.ok(m.includes("*📦 カードリーダーの発送・お渡しの記録がまだ（1件）*\n・#7 "), m);
  assert.ok(m.includes("SH-1：渡した日と保管場所を記録する"), m);
  const o = N.classifyCases([base({ id: "k", status: 8, assignedUserId: "", updatedAt: daysAgo(NOW, 0) })], { now: NOW, shipments: [{ ...draft, caseId: "k" }] });
  assert.equal(o.overall.handoverLeft.length, 1);
  assert.ok(N.buildOverallDigest(o, {}).includes("発送・お渡しの記録がまだ（担当なし）"));
});

t("同じ日数なら案件番号順・日付の境目は日本時間", () => {
  const A = "a@tadakayo.jp";
  const mk = (id, o = {}) => base({ id, caseNumber: id, status: 6, assignedUserId: A, updatedAt: daysAgo(NOW, 9), ...o });
  const cls = N.classifyCases([mk("30"), mk("4"), mk("12")], { now: NOW });
  assert.deepEqual(cls.assignees[A].taskSchedule.map((e) => e.c.id), ["4", "12", "30"]);
  // 日本時間 10/21 00:30（UTC では 10/20）。10/20 の予定は「過ぎた」、10/21 は当日
  const early = d("2026-10-21", "00:30:00");
  const c2 = N.classifyCases([mk("1", { visitDate: "2026-10-20" }), mk("2", { visitDate: "2026-10-21" })], { now: early });
  assert.deepEqual(c2.assignees[A].taskRecord.map((e) => e.c.id), ["1"]);
  assert.equal(c2.assignees[A].taskSchedule.length, 0);
});

t("担当ごとの1通: 節の見出しがやること・日数と申請の言葉を出さない・長く止まっている順・5件まで", () => {
  const A = "a@tadakayo.jp", mk = (id, status, k, o = {}) => base({ id, caseNumber: id, status, assignedUserId: A, updatedAt: daysAgo(NOW, k), ...o });
  const cases = [mk("101", 2, 8), mk("102", 2, 20), mk("201", 7, 9, { visitDate: "2026-10-05" }), mk("301", 8, 9), mk("302", 8, 9), mk("401", 12, 9),
    ...Array.from({ length: 7 }, (_, i) => mk(String(501 + i), 6, 10))];
  const shipments = [{ caseId: "301", status: "invoiced" }, { caseId: "302", status: "paid", receiptIssuedAt: "x" }, { caseId: "401", status: "paid", receiptIssuedAt: "x" }];
  const cls = N.classifyCases(cases, { now: NOW, shipments });
  const m = N.buildAssigneeDigest({ displayName: "佐藤" }, cls.assignees[A], { regionOf: () => "【滋賀県 大津市】" });
  assert.ok(m.startsWith("🗓 佐藤さん、担当案件で残っていることがあります"), m);
  assert.ok(m.includes("*📞 先方に連絡して、お返事を確かめる（2件）*\n・#102 【滋賀県 大津市】事業所102\n・#101 "), m);
  assert.ok(m.includes("*📅 伴走支援の日程を決める（7件）*"), m);
  assert.ok(m.includes("・#505 ") && !m.includes("・#506 ") && m.includes("…ほか 2 件"), m);
  assert.ok(m.includes("・#201 【滋賀県 大津市】事業所201（予定日 10/5）"), m);
  assert.ok(m.includes("・#301 【滋賀県 大津市】事業所301（入金の確認がまだ）"), m);
  assert.ok(!m.includes("#302"), "お金まで済んだ伴走支援実施済は出さない");
  assert.ok(m.includes("・#401 【滋賀県 大津市】事業所401（支援・入金・領収証は済み）"), m);
  assert.ok(!/更新なし|申請/.test(m), m);
  // 出荷を渡さなければお金の節は作らない
  const c2 = N.classifyCases(cases, { now: NOW });
  assert.equal(c2.assignees[A].taskMoney.length + c2.assignees[A].taskFinish.length, 0);
});

t("入金待ち 13日/14日", () => {
  const cls = N.classifyCases([
    base({ id: "p13", status: 11, assignedUserId: "a@tadakayo.jp", updatedAt: daysAgo(NOW, 13) }),
    base({ id: "p14", status: 11, assignedUserId: "a@tadakayo.jp", updatedAt: daysAgo(NOW, 14) }),
    base({ id: "q14", status: 10, assignedUserId: "a@tadakayo.jp", updatedAt: daysAgo(NOW, 14) }), // 11 以外は対象外
  ], { now: NOW });
  assert.deepEqual(cls.assignees["a@tadakayo.jp"].awaitingDeposit.map((e) => e.c.id), ["p14"]);
});

t("期限 31日/30日", () => {
  const cases = [
    base({ id: "s1", status: 9, assignedUserId: "a@tadakayo.jp" }),
    base({ id: "s2", status: 10, assignedUserId: "a@tadakayo.jp" }), // 申請済は対象外
    base({ id: "s3", status: 2 }),                                   // 担当なし（全体の件数には入る）
  ];
  const at = (days) => new Date(NOW.getTime() + days * 86400000);
  const c31 = N.classifyCases(cases, { now: NOW, deadline: at(31) });
  assert.equal(c31.deadlineDays, 31);
  assert.equal(c31.assignees["a@tadakayo.jp"], undefined); // 他に何も無いので担当の入れ物も無い
  assert.equal(c31.deadlineNearAll, 0);
  const c30 = N.classifyCases(cases, { now: NOW, deadline: at(30) });
  assert.equal(c30.deadlineDays, 30);
  assert.deepEqual(c30.assignees["a@tadakayo.jp"].deadlineNear.map((e) => e.c.id), ["s1"]);
  assert.equal(c30.deadlineNearAll, 2);
  // 残り日数は切り上げ（画面の daysUntilDeadline と同じ）
  assert.equal(N.classifyCases([], { now: NOW, deadline: new Date(NOW.getTime() + 29.5 * 86400000) }).deadlineDays, 30);
  // 設定値の期限で全体1通の見出しが変わる
  const msg = N.buildOverallDigest(N.classifyCases([base({ id: "z", status: 1 })], { now: NOW,
    deadline: N.resolveDeadline({ subsidyDeadline: "2027-02-28" }) }), {});
  assert.ok(msg.includes("申請期限 2027年2月28日 まで残り 131 日"), msg);
});

t("初期連絡の超過（金曜受付→翌々週で超過・状態2は対象外）", () => {
  const cases = [
    base({ id: "f1", status: 1, receivedAt: d("2026-10-16") }),                                  // 金曜受付・担当なし
    base({ id: "f2", status: 1, receivedAt: d("2026-10-16"), assignedUserId: "a@tadakayo.jp" }), // 金曜受付・担当あり
    base({ id: "f3", status: 2, receivedAt: d("2026-10-01") }),                                  // 確認中は対象外
    base({ id: "f4", status: 1, receivedAt: null, createdAt: d("2026-10-16") }),                 // receivedAt が無ければ createdAt
  ];
  const fri = N.classifyCases(cases, { now: d("2026-10-23", "18:00:00") }); // 翌週の金曜＝ちょうど5営業日
  assert.equal(fri.overall.firstContactOver.length, 0);
  const mon = N.classifyCases(cases, { now: d("2026-10-26", "09:00:00") }); // 翌々週の月曜＝6営業日目
  assert.deepEqual(mon.overall.firstContactOver.map((e) => e.c.id), ["f1", "f2", "f4"]);
  assert.equal(mon.overall.firstContactOver[0].days, 1);
  assert.deepEqual(mon.assignees["a@tadakayo.jp"].firstContactOver.map((e) => e.c.id), ["f2"]);
  // 祝日の表を渡せる（空の表なら 10-12 が平日扱いになり早く超過する）
  const c = [base({ id: "h", status: 1, receivedAt: d("2026-10-09") })];
  assert.equal(N.classifyCases(c, { now: d("2026-10-19") }).overall.firstContactOver.length, 0);
  assert.equal(N.classifyCases(c, { now: d("2026-10-19"), holidays: [] }).overall.firstContactOver.length, 1);
});

t("archived 除外", () => {
  const cls = N.classifyCases([
    base({ id: "x1", status: 1, archived: true, receivedAt: d("2026-09-01"), updatedAt: daysAgo(NOW, 30) }),
    base({ id: "x2", status: 3, archived: true }),
    base({ id: "x3", status: 11, archived: true, assignedUserId: "a@tadakayo.jp", updatedAt: daysAgo(NOW, 30) }),
  ], { now: NOW, deadline: new Date(NOW.getTime() + 5 * 86400000) });
  const o = cls.overall;
  assert.equal(o.firstContactOver.length + o.newUnassigned.length + o.engagedUnassigned.length + o.staleUnassigned.length, 0);
  assert.deepEqual(cls.assignees, {});
  assert.equal(cls.deadlineNearAll, 0);
  assert.equal(N.buildOverallDigest(cls, {}), null);
});

t("状態1未割当と状態3未割当の振り分け", () => {
  const cls = N.classifyCases([
    base({ id: "n1", status: 1 }),
    base({ id: "n2", status: 2 }),                                 // 確認中・未割当はどちらでもない
    base({ id: "n3", status: 3 }),
    base({ id: "n5", status: 5, assignedUserId: "" }),             // 空文字も未割当
    base({ id: "n13", status: 13 }),                               // 画面と同じ定義（ENGAGED に 13 が入っている）
    base({ id: "n4", status: 4 }),                                 // 失注は対象外
    base({ id: "a1", status: 1, assignedUserId: "a@tadakayo.jp" }), // 担当ありの新規は担当の通知へ
    base({ id: "a3", status: 3, assignedUserId: "a@tadakayo.jp" }),
  ], { now: NOW });
  assert.deepEqual(cls.overall.newUnassigned.map((e) => e.c.id), ["n1"]);
  assert.deepEqual(cls.overall.engagedUnassigned.map((e) => e.c.id), ["n3", "n5", "n13"]);
  assert.deepEqual(cls.assignees["a@tadakayo.jp"].newReceived.map((e) => e.c.id), ["a1"]);
});

t("担当別（大文字小文字違いのメール・users に無い担当）", () => {
  const cls = N.classifyCases([
    base({ id: "m1", status: 1, assignedUserId: "Sato@tadakayo.jp" }),
    base({ id: "m2", status: 1, assignedUserId: " sato@TADAKAYO.jp " }),
    base({ id: "m3", status: 1, assignedUserId: "ghost@tadakayo.jp" }),
  ], { now: NOW });
  assert.deepEqual(Object.keys(cls.assignees).sort(), ["ghost@tadakayo.jp", "sato@tadakayo.jp"]);
  assert.equal(cls.assignees["sato@tadakayo.jp"].newReceived.length, 2);
  // users にいる人（Chat ID あり）→ メンション
  const users = { "sato@tadakayo.jp": { email: "sato@tadakayo.jp", displayName: "佐藤", chatUserId: "112233445566" } };
  const m1 = N.buildAssigneeDigest(users["sato@tadakayo.jp"], cls.assignees["sato@tadakayo.jp"], { deadlineDays: 142 });
  assert.ok(m1.startsWith("🗓 <users/112233445566> さん、"), m1);
  assert.ok(m1.includes("*📥 新規受信のまま（2件）*"));
  // users に無い担当 → メンションにせず「@の前さん」。メールアドレスは載せない
  const m2 = N.buildAssigneeDigest(undefined, cls.assignees["ghost@tadakayo.jp"], {});
  assert.ok(m2.startsWith("🗓 ghostさん、"), m2);
  assert.ok(!m2.includes("@"));
  assert.ok(!m2.includes("<users/"));
});

t("0件なら null", () => {
  const cls = N.classifyCases([], { now: NOW });
  assert.equal(N.buildOverallDigest(cls, {}), null);
  assert.equal(N.buildAssigneeDigest({ displayName: "佐藤" }, undefined, {}), null);
  assert.equal(N.buildAssigneeDigest({ displayName: "佐藤" },
    { email: "s", newReceived: [], taskReply: [], awaitingDeposit: [], deadlineNear: [], firstContactOver: [] }, {}), null);
  // 担当済みで動いている案件だけなら全体は null
  const cls2 = N.classifyCases([base({ id: "ok", status: 6, assignedUserId: "a@tadakayo.jp" })], { now: NOW });
  assert.equal(N.buildOverallDigest(cls2, {}), null);
  assert.deepEqual(cls2.assignees, {});
});

t("10件超で「ほか」", () => {
  const many = (k) => Array.from({ length: k }, (_, i) => base({ id: `c${i + 1}`, status: 1 }));
  const m10 = N.buildOverallDigest(N.classifyCases(many(10), { now: NOW }), {});
  assert.ok(!m10.includes("ほか"));
  assert.ok(m10.includes("#c10 "));
  const m12 = N.buildOverallDigest(N.classifyCases(many(12), { now: NOW }), {});
  assert.ok(m12.includes("*⏳ 未割当の新規案件（12件）*"));
  assert.ok(m12.includes("#c10 ") && !m12.includes("#c11 "));
  assert.ok(m12.includes("…ほか 2 件"));
});

// ===== 文面に連絡先・確認者名・利用者情報が入らない =====
const SECRET = {
  contactName: "山田花子", contactEmail: "hanako@example.jp", contactPhone: "090-1234-5678", phone: "06-1111-2222",
  email: "office@example.jp", signerName: "確認者太郎", confirmerName: "確認者太郎", userName: "利用者一郎",
  address: "大阪府豊中市1-2-3", message: "利用者一郎さんの件",
};
const leaks = (text) => Object.values(SECRET).filter((v) => text.includes(v));

t("文面に連絡先・確認者名を含めない", () => {
  const cases = [
    base({ id: "L1", status: 1, receivedAt: d("2026-10-01"), updatedAt: daysAgo(NOW, 20), ...SECRET }),
    base({ id: "L2", status: 11, assignedUserId: "a@tadakayo.jp", updatedAt: daysAgo(NOW, 20), ...SECRET }),
    base({ id: "L3", status: 1, assignedUserId: "a@tadakayo.jp", receivedAt: d("2026-10-01"), ...SECRET }),
  ];
  const cls = N.classifyCases(cases, { now: NOW, deadline: new Date(NOW.getTime() + 10 * 86400000) });
  const regionOf = () => "【大阪府 豊中市】";
  const all = N.buildOverallDigest(cls, { regionOf });
  const mine = N.buildAssigneeDigest({ displayName: "佐藤", chatUserId: "123456" }, cls.assignees["a@tadakayo.jp"],
    { regionOf, deadlineDays: cls.deadlineDays });
  const kase = { id: "CASEID", caseNumber: 123, officeName: "○○訪問介護事業所", status: 3, ...SECRET };
  const assign = N.assigneeNoticeText({ kase, assignee: { email: "a@tadakayo.jp", displayName: "佐藤", chatUserId: "123456" },
    assignedBy: { email: "t@tadakayo.jp", displayName: "次田" }, regionLabel: "【大阪府 豊中市】" });
  const consent = N.consentSignedText({ kase: { ...kase, status: 5 }, assignee: { displayName: "佐藤", chatUserId: "123456" },
    regionLabel: "【大阪府 豊中市】" });
  for (const text of [all, mine, assign, consent]) {
    assert.deepEqual(leaks(text), [], text);
    assert.ok(!/\d{2,4}-\d{2,4}-\d{3,4}/.test(text), "電話番号の形が入っている: " + text);
    assert.ok(!/[\w.+-]+@[\w-]+\.[\w.]+/.test(text), "メールアドレスが入っている: " + text);
  }
  assert.ok(all.includes("・#L1 【大阪府 豊中市】事業所L1（新規受信） 初期連絡"), all);
  assert.ok(mine.includes("💰 入金待ちが14日以上（1件）"));
  assert.ok(mine.includes("📋 申請期限が近い未申請（申請期限まで残り 10 日）"));
});

// ===== N1 担当決定の文面 =====
t("assigneeNoticeText", () => {
  const kase = { caseNumber: 123, officeName: "○○訪問介護事業所", status: 3 };
  const s = N.assigneeNoticeText({ kase, caseId: "abc", regionLabel: "【大阪府 豊中市】",
    assignee: { email: "Sato@tadakayo.jp", displayName: "佐藤", chatUserId: "123456789" },
    assignedBy: { email: "tsukuda@tadakayo.jp", displayName: "次田" } });
  assert.equal(s, [
    "【担当】担当営業が決まりました [案件 #123]",
    "<users/123456789> さん、担当をお願いします（設定: 次田）",
    "事業所: 【大阪府 豊中市】○○訪問介護事業所（受注確定）",
    "👉 https://kjk-tadakayo-admin.web.app/case-detail.html?id=abc",
  ].join("\n"));
  // 自分で自分を担当にした → メンションしない（メールの大文字小文字は同一視）
  const self = N.assigneeNoticeText({ kase, caseId: "abc",
    assignee: { email: "Sato@tadakayo.jp", displayName: "佐藤", chatUserId: "123456789" },
    assignedBy: { email: "sato@tadakayo.jp", displayName: "佐藤" } });
  assert.ok(!self.includes("<users/"), self);
  assert.ok(self.includes("佐藤さんが担当になりました（ご自身で設定）"));
  // Chat ID なし → 名前さん。設定者が文字列でもよい
  const noid = N.assigneeNoticeText({ kase, assignee: { email: "x@tadakayo.jp", displayName: "小谷" }, assignedBy: "次田" });
  assert.ok(noid.includes("小谷さん、担当をお願いします（設定: 次田）"), noid);
  assert.ok(!noid.includes("さんさん"));
  // 事業所名の記号はメンション・太字に化けない
  const bad = N.assigneeNoticeText({ kase: { ...kase, officeName: "<users/all> *太字*" }, assignee: { displayName: "佐藤" } });
  assert.ok(!bad.includes("<users/all>") && !bad.includes("*"), bad);
});

// ===== 自分で自分を担当にしたか（true なら Chat に送らない・2026-11-30）=====
t("isSelfAssign", () => {
  const a = { email: "Sato@tadakayo.jp", displayName: "佐藤" };
  assert.equal(N.isSelfAssign(a, { email: "sato@tadakayo.jp" }), true);        // 大文字小文字・前後の空白は同一視
  assert.equal(N.isSelfAssign(a, { email: " SATO@tadakayo.jp " }), true);
  assert.equal(N.isSelfAssign(a, { email: "tsukuda@tadakayo.jp" }), false);    // 他の人が割り当てた → 送る
  assert.equal(N.isSelfAssign(a, null), false);                                // 設定した人が分からない → 送る
  assert.equal(N.isSelfAssign(a, "佐藤"), false);                              // 名前だけ（メールが無い）→ 送る
  assert.equal(N.isSelfAssign(a, { displayName: "佐藤" }), false);
  assert.equal(N.isSelfAssign(null, { email: "sato@tadakayo.jp" }), false);
  assert.equal(N.isSelfAssign({ email: "" }, { email: "" }), false);           // どちらも空は「自分」にしない
});

// ===== N4 承諾書の署名完了 =====
t("consentSignedText", () => {
  const kase = { caseNumber: 7, officeName: "△△", status: 5, id: "cid" };
  const s = N.consentSignedText({ kase, assignee: { displayName: "佐藤", chatUserId: "99999" }, regionLabel: "【滋賀県 大津市】" });
  assert.equal(s, [
    "【署名】承諾書にオンラインで署名されました [案件 #7]",
    "<users/99999> さん、内容をご確認ください",
    "事業所: 【滋賀県 大津市】△△（担当営業決定）",
    "👉 https://kjk-tadakayo-admin.web.app/case-detail.html?id=cid",
  ].join("\n"));
  const none = N.consentSignedText({ kase, assignee: null });
  assert.ok(none.includes("担当: 未割当"));
});

// ===== holidaysCover =====
t("holidaysCover", () => {
  assert.equal(N.holidaysCover("2026-10-21"), true);
  assert.equal(N.holidaysCover("2027-12-31"), true);
  assert.equal(N.holidaysCover("2028-01-05"), false);
  assert.equal(N.holidaysCover(d("2027-06-01")), true);
  assert.equal(N.holidaysCover(new Date("2027-12-31T15:30:00Z")), false); // JST では 2028-01-01
  assert.equal(N.holidaysCover("でたらめ"), false);
});

// ===== 請求書の出し忘れ（2026-11-08）=====
t("伴走支援実施済以降で発送済のまま → 担当ごと／担当なしの節に載る", () => {
  const ships = [
    { caseId: "p8", soNumber: "SH-8", status: "shipped", shippedAt: daysAgo(NOW, 3) },
    { caseId: "p7", soNumber: "SH-7", status: "shipped", shippedAt: daysAgo(NOW, 3) },  // 7 はまだ対象外
    { caseId: "pinv", soNumber: "SH-9", status: "invoiced" },                            // 請求済は対象外
    { caseId: "pnone", soNumber: "SH-10" },                                              // 状態が空の古い出荷は数えない
    { caseId: "pun", soNumber: "SH-11", status: "shipped" },
    { caseId: "plost", soNumber: "SH-12", status: "shipped" },
  ];
  const cls = N.classifyCases([
    base({ id: "p8", status: 8, assignedUserId: "a@tadakayo.jp" }),
    base({ id: "p7", status: 7, assignedUserId: "a@tadakayo.jp" }),
    base({ id: "pinv", status: 11, assignedUserId: "a@tadakayo.jp" }),
    base({ id: "pnone", status: 12, assignedUserId: "a@tadakayo.jp" }),
    base({ id: "pun", status: 13 }),
    base({ id: "plost", status: 4, assignedUserId: "a@tadakayo.jp" }),
  ], { now: NOW, shipments: ships });
  assert.deepEqual(cls.assignees["a@tadakayo.jp"].invoicePending.map((e) => e.c.id), ["p8"]);
  assert.equal(cls.assignees["a@tadakayo.jp"].invoicePending[0].days, 3);
  assert.deepEqual(cls.overall.invoicePending.map((e) => e.c.id), ["pun"]);
  const msg = N.buildAssigneeDigest({ email: "a@tadakayo.jp", displayName: "テスト" },
    cls.assignees["a@tadakayo.jp"], { deadlineDays: 100 });
  assert.ok(msg.includes("請求書を出していない") && msg.includes("SH-8（発送から3日）"), msg);
  assert.ok(N.buildOverallDigest(cls).includes("SH-11"));
});
t("shipments を渡さなければ請求書の節は出ない（従来どおり）", () => {
  const cls = N.classifyCases([base({ id: "q", status: 8, assignedUserId: "a@tadakayo.jp" })], { now: NOW });
  assert.equal(cls.assignees["a@tadakayo.jp"], undefined);
  assert.equal(cls.overall.invoicePending.length, 0);
});
t("SUPPORT_DONE は constants.js の「伴走支援実施済」", () => {
  assert.equal(C.STATUS_LABELS[N.SUPPORT_DONE], "伴走支援実施済");
});


// ===== 伺える地域のメンション（2026-12-04）=====
t("canTakeArea: 有効なスタッフ・管理者・ロール未設定で、その県を選んでいる人だけ", () => {
  const P = "大阪府";
  assert.equal(N.canTakeArea({ active: true, role: "staff", serviceAreas: [P] }, P), true);
  assert.equal(N.canTakeArea({ active: true, role: "admin", serviceAreas: [P, "京都府"] }, P), true);
  assert.equal(N.canTakeArea({ active: true, serviceAreas: [P] }, P), true);
  assert.equal(N.canTakeArea({ active: true, role: "trainee", serviceAreas: [P] }, P), false);
  assert.equal(N.canTakeArea({ active: true, role: "viewer", serviceAreas: [P] }, P), false);
  assert.equal(N.canTakeArea({ active: true, role: "warehouse", serviceAreas: [P] }, P), false);
  assert.equal(N.canTakeArea({ active: false, role: "staff", serviceAreas: [P] }, P), false);
  assert.equal(N.canTakeArea({ active: true, role: "staff", serviceAreas: ["京都府"] }, P), false);
  assert.equal(N.canTakeArea({ active: true, role: "staff", serviceAreas: [] }, P), false);
  assert.equal(N.canTakeArea({ active: true, role: "staff" }, P), false);
  assert.equal(N.canTakeArea({ active: true, role: "staff", serviceAreas: [P] }, ""), false);
  assert.equal(N.canTakeArea(null, P), false);
});
t("areaNameLine: 該当者をメール順に名前だけで出す（Chat ID があってもメンションしない）", () => {
  const us = [
    { email: "b@tadakayo.jp", active: true, role: "staff", serviceAreas: ["大阪府"], chatUserId: "123456789" },
    { email: "a@tadakayo.jp", active: true, role: "staff", serviceAreas: ["大阪府"], displayName: "山田" },
    { email: "c@tadakayo.jp", active: true, role: "trainee", serviceAreas: ["大阪府"], chatUserId: "99999999" },
  ];
  assert.equal(N.areaNameLine(us, "大阪府"), "📍 伺える方（大阪府）: 山田さん bさん");
});
t("areaNameLine: 名前に仕込んだ <users/all> はメンションにならない", () => {
  const us = [{ email: "a@tadakayo.jp", active: true, role: "staff", serviceAreas: ["大阪府"], displayName: "<users/all>" }];
  assert.equal(N.areaNameLine(us, "大阪府"), "📍 伺える方（大阪府）: users/allさん");
});
t("areaNameLine: 該当者がいない・県が空なら空文字", () => {
  const us = [{ email: "a@tadakayo.jp", active: true, role: "staff", serviceAreas: ["京都府"] }];
  assert.equal(N.areaNameLine(us, "大阪府"), "");
  assert.equal(N.areaNameLine(us, ""), "");
  assert.equal(N.areaNameLine([], "大阪府"), "");
  assert.equal(N.areaNameLine(null, "大阪府"), "");
});
t("areaNameLine: 上限を超えた分は「ほか◯名」", () => {
  const us = Array.from({ length: 13 }, (_, i) => ({ email: `u${String(i).padStart(2, "0")}@tadakayo.jp`, active: true, role: "staff", serviceAreas: ["沖縄県"], chatUserId: String(10000 + i), displayName: `P${i}` }));
  const line = N.areaNameLine(us, "沖縄県");
  assert.equal((line.match(/さん/g) || []).length, N.AREA_MENTION_MAX);
  assert.ok(!line.includes("<users/"), line);
  assert.ok(line.endsWith(" ほか3名"), line);
  assert.ok(N.areaNameLine(us, "沖縄県", { max: 2 }).endsWith(" ほか11名"));
});

console.log(`OK test-notify-text: ${n} 件合格`);
