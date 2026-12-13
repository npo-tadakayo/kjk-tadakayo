// 伴走実績と報酬の数え方（admin/js/reward-core.js）の単体テスト。依存なし。node scripts/test-reward-core.mjs
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { DEFAULT_RATES, ratesFrom, completionOf, rewardLines, buildMonthlyReport, reportCsvRows } from "../admin/js/reward-core.js";

let n = 0;
const t = (name, fn) => { fn(); n++; };

const K = (id, extra = {}) => ({ _id: id, caseNumber: Number(id.replace(/\D/g, "")) || 1, officeName: "事業所" + id, serviceType: "居宅介護支援", ...extra });
const SH = (caseId, o = {}) => ({ caseId, status: "invoiced", invoicedAt: "2026-12-05", soNumber: "SH-0001", ...o });
const P = (o = {}) => ({ date: "2026-12-03", performerId: "A@x.jp", performerName: "A", mode: "solo", trainerId: null, ...o });

t("完了: 記録だけ", () => {
  const c = completionOf(K("c1"), P(), []);
  assert.equal(c.done, false); assert.equal(c.reason, "no-invoice"); assert.equal(c.month, null); assert.equal(c.recordDate, "2026-12-03");
});
t("完了: 請求書だけ", () => {
  const c = completionOf(K("c1"), null, [SH("c1")]);
  assert.equal(c.done, false); assert.equal(c.reason, "no-record"); assert.equal(c.invoiceDate, "2026-12-05"); assert.equal(c.invoiceNo, "INV-0001");
});
t("完了: 取り消しの請求書だけ・別案件の請求書・invoicedAt なしは数えない", () => {
  const c = completionOf(K("c1"), P(), [SH("c1", { status: "canceled" }), SH("c2"), SH("c1", { invoicedAt: "" }), SH("c1", { status: "shipped" })]);
  assert.equal(c.done, false); assert.equal(c.reason, "no-invoice");
});
t("完了: 両方そろう・paid も可", () => {
  assert.equal(completionOf(K("c1"), P(), [SH("c1")]).done, true);
  assert.equal(completionOf(K("c1"), P(), [SH("c1", { status: "paid" })]).done, true);
});
t("完了: supportChecklists の文書（.performance）でも読める", () => {
  assert.equal(completionOf(K("c1"), { performance: P() }, [SH("c1")]).done, true);
});
t("月は遅いほう", () => {
  assert.equal(completionOf(K("c1"), P({ date: "2026-11-28" }), [SH("c1", { invoicedAt: "2026-12-02" })]).month, "2026-12");
  assert.equal(completionOf(K("c1"), P({ date: "2026-12-02" }), [SH("c1", { invoicedAt: "2026-11-28" })]).month, "2026-12");
});
t("請求書が複数なら最初に発行したもの・取り消しは除く", () => {
  const c = completionOf(K("c1"), P({ date: "2026-11-01" }), [
    SH("c1", { invoicedAt: "2026-12-20", soNumber: "SH-0003" }),
    SH("c1", { invoicedAt: "2026-11-10", soNumber: "SH-0002" }),
    SH("c1", { invoicedAt: "2026-11-02", soNumber: "SH-0001", status: "canceled" }),
  ]);
  assert.equal(c.invoiceNo, "INV-0002"); assert.equal(c.month, "2026-11");
});
t("JST の月またぎ（UTC 15:00 以降は翌日・翌月）", () => {
  // 2026-11-30T15:00Z = JST 12/01 0:00
  assert.equal(completionOf(K("c1"), P({ date: "2026-11-01" }), [SH("c1", { invoicedAt: "2026-11-30T15:00:00Z" })]).month, "2026-12");
  assert.equal(completionOf(K("c1"), P({ date: "2026-11-01" }), [SH("c1", { invoicedAt: "2026-11-30T14:59:00Z" })]).month, "2026-11");
  // Firestore Timestamp 風
  const ts = { toDate: () => new Date("2026-11-30T16:00:00Z") };
  assert.equal(completionOf(K("c1"), P({ date: "2026-11-01" }), [SH("c1", { invoicedAt: ts })]).invoiceDate, "2026-12-01");
});

const done = (k, p, sh) => completionOf(k, p, sh);
t("報酬: solo は実施者に performer", () => {
  const k = K("c1"), p = P();
  const ls = rewardLines(k, p, done(k, p, [SH("c1")]), DEFAULT_RATES);
  assert.equal(ls.length, 1);
  assert.deepEqual([ls[0].userId, ls[0].role, ls[0].amount, ls[0].month, ls[0].invoiceNo], ["a@x.jp", "performer", 15000, "2026-12", "INV-0001"]);
});
t("報酬: training はトレーナーに performer・練習生に trainee", () => {
  const k = K("c1"), p = P({ mode: "training", performerId: "t@x.jp", performerName: "練", trainerId: "M@x.jp", trainerName: "師" });
  const ls = rewardLines(k, p, done(k, p, [SH("c1")]), DEFAULT_RATES);
  assert.deepEqual(ls.map((l) => [l.userId, l.role, l.amount]), [["m@x.jp", "trainer", 15000], ["t@x.jp", "trainee", 5000]]);
});
t("報酬: observe は実施者だけ（見学した人には付けない）", () => {
  const k = K("c1"), p = P({ mode: "observe", companions: "見学者" });
  const ls = rewardLines(k, p, done(k, p, [SH("c1")]), DEFAULT_RATES);
  assert.deepEqual(ls.map((l) => [l.role, l.amount]), [["performer", 15000]]);
});
t("報酬: 振り分けた人なし／あり／実施者と同じ人", () => {
  const p = P();
  let k = K("c1");
  assert.equal(rewardLines(k, p, done(k, p, [SH("c1")]), DEFAULT_RATES).length, 1);
  k = K("c1", { triagedBy: "Z@x.jp", triagedByName: "Z" });
  const ls = rewardLines(k, p, done(k, p, [SH("c1")]), DEFAULT_RATES);
  assert.deepEqual(ls.map((l) => [l.userId, l.role, l.amount]), [["a@x.jp", "performer", 15000], ["z@x.jp", "triage", 1000]]);
  k = K("c1", { triagedBy: "a@X.jp", triagedByName: "A" }); // 同じ人（大文字小文字違い）→ それぞれ足す
  const ls2 = rewardLines(k, p, done(k, p, [SH("c1")]), DEFAULT_RATES);
  assert.deepEqual(ls2.map((l) => [l.userId, l.role]), [["a@x.jp", "performer"], ["a@x.jp", "triage"]]);
});
t("報酬: 完了していなければ []", () => {
  const k = K("c1", { triagedBy: "z@x.jp" });
  assert.deepEqual(rewardLines(k, P(), done(k, P(), []), DEFAULT_RATES), []);
});
t("単価の設定", () => {
  assert.deepEqual(ratesFrom(null), DEFAULT_RATES);
  assert.deepEqual(ratesFrom({}), DEFAULT_RATES);
  assert.deepEqual(ratesFrom({ rewardRates: { performer: 20000, trainee: 0, triage: "x" } }), { performer: 20000, trainee: 5000, triage: 1000 });
  assert.deepEqual(ratesFrom({ rewardRates: { performer: 1.5, trainee: -1, triage: 500 } }), { performer: 15000, trainee: 5000, triage: 500 });
  const k = K("c1"), p = P(), r = ratesFrom({ rewardRates: { performer: 20000 } });
  assert.equal(rewardLines(k, p, done(k, p, [SH("c1")]), r)[0].amount, 20000);
});

// ---- 月次 ----
const cases = [
  K("c1", { triagedBy: "z@x.jp", triagedByName: "Z", assignedUserId: "s@x.jp" }),
  K("c2"), K("c3"), K("c4"), K("c5"),
];
const perfs = {
  c1: P(),                                                                                       // A solo 12月
  c2: P({ mode: "training", performerId: "T@x.jp", performerName: "練", trainerId: "m@x.jp", trainerName: "師" }), // OJT 12月
  c3: P({ date: "2026-11-10", mode: "training", performerId: "t@x.jp", performerName: "練", trainerId: "m@x.jp", trainerName: "師" }), // OJT 11月・請求書なし
  c4: P({ performerId: "b@x.jp", performerName: "B" }),                                          // 記録だけ
};
const ships = [SH("c1", { soNumber: "SH-1" }), SH("c2", { soNumber: "SH-2" }), SH("c5", { soNumber: "SH-5" })]; // c5 は請求書だけ
const rates = DEFAULT_RATES;
const rep = buildMonthlyReport({ cases, performances: perfs, shipments: ships, rates, month: "2026-12" });

t("月次: 人ごとの件数と合計（メールは小文字でまとめる）", () => {
  const byId = Object.fromEntries(rep.people.map((p) => [p.userId, p]));
  assert.deepEqual(Object.keys(byId).sort(), ["a@x.jp", "m@x.jp", "t@x.jp", "z@x.jp"]);
  assert.deepEqual([byId["a@x.jp"].count, byId["a@x.jp"].total], [1, 15000]);
  assert.deepEqual([byId["m@x.jp"].count, byId["m@x.jp"].total], [1, 15000]);
  assert.deepEqual([byId["t@x.jp"].count, byId["t@x.jp"].total], [1, 5000]);
  assert.deepEqual([byId["z@x.jp"].count, byId["z@x.jp"].total], [1, 1000]);
  assert.deepEqual(rep.totals, { count: 4, total: 36000, people: 4 });
  assert.equal(rep.month, "2026-12");
});
t("月次: 別の月の完了は入らない", () => {
  const r = buildMonthlyReport({ cases, performances: perfs, shipments: ships, rates, month: "2026-11" });
  assert.equal(r.people.length, 0);
});
t("月次: あと一歩（記録だけ・請求書だけ。どちらも無い案件は出さない）", () => {
  assert.deepEqual(rep.almost.map((a) => [a.caseId, a.reason]).sort(), [["c3", "no-invoice"], ["c4", "no-invoice"], ["c5", "no-record"]]);
});
t("OJT: 月ごと・累積・完了を問わない・見学と単独は数えない", () => {
  assert.equal(rep.ojt.length, 1);
  const o = rep.ojt[0];
  assert.equal(o.userId, "t@x.jp");
  assert.deepEqual(o.month, { "2026-12": 1, "2026-11": 1 });
  assert.equal(o.cumulative, 2); assert.equal(o.over, false);
});
t("OJT: 3回を超えたら over（3回ちょうどは over でない）", () => {
  const mk = (n) => {
    const cs = [], ps = {};
    for (let i = 1; i <= n; i++) { cs.push(K("x" + i)); ps["x" + i] = P({ date: `2026-1${i % 2}-1${i}`, mode: "training", performerId: "t@x.jp", trainerId: "m@x.jp" }); }
    return buildMonthlyReport({ cases: cs, performances: ps, shipments: [], rates, month: "2026-12" }).ojt[0];
  };
  assert.equal(mk(3).over, false);
  assert.equal(mk(4).over, true);
  assert.equal(mk(4).cumulative, 4);
});
t("viewerId: 自分の行だけ（他人の報酬・OJT・あと一歩が出ない）", () => {
  const r = buildMonthlyReport({ cases, performances: perfs, shipments: ships, rates, month: "2026-12", viewerId: "A@X.jp" });
  assert.deepEqual(r.people.map((p) => p.userId), ["a@x.jp"]);
  assert.equal(r.people[0].lines.every((l) => l.userId === "a@x.jp"), true);
  assert.deepEqual(r.totals, { count: 1, total: 15000, people: 1 });
  assert.equal(r.ojt.length, 0);
  assert.equal(r.almost.length, 0); // A は c3・c4・c5 の実施者でも担当でもない
  const s = buildMonthlyReport({ cases, performances: perfs, shipments: ships, rates, month: "2026-12", viewerId: "s@x.jp" });
  assert.equal(s.people.length, 0); assert.equal(s.almost.length, 0); // c1 は完了済み
  const b = buildMonthlyReport({ cases, performances: perfs, shipments: ships, rates, month: "2026-12", viewerId: "b@x.jp" });
  assert.deepEqual(b.almost.map((a) => a.caseId), ["c4"]);
  const tr = buildMonthlyReport({ cases, performances: perfs, shipments: ships, rates, month: "2026-12", viewerId: "t@x.jp" });
  assert.equal(tr.ojt.length, 1); assert.deepEqual(tr.almost.map((a) => a.caseId), ["c3"]);
});
t("performances は配列の形でも読める", () => {
  const arr = Object.entries(perfs).map(([caseId, performance]) => ({ caseId, performance }));
  const r = buildMonthlyReport({ cases, performances: arr, shipments: ships, rates, month: "2026-12" });
  assert.deepEqual(r.totals, rep.totals);
});
t("CSV: 見出し＋行（月・氏名・役・案件番号・事業所・サービス種別・請求書番号・金額）", () => {
  const rows = reportCsvRows(rep);
  assert.deepEqual(rows[0], ["月", "氏名", "役", "案件番号", "事業所", "サービス種別", "請求書番号", "金額"]);
  assert.equal(rows.length, 1 + 4); // c1: 実施者＋振り分け・c2: トレーナー＋練習生
});
t("CSV の中身", () => {
  const rows = reportCsvRows(rep).slice(1);
  const a = rows.find((r) => r[1] === "A");
  assert.deepEqual(a, ["2026-12", "A", "実施者", 1, "事業所c1", "居宅介護支援", "INV-1", 15000]);
  assert.equal(rows.reduce((s, r) => s + r[7], 0), 36000);
  assert.deepEqual(reportCsvRows(null), [["月", "氏名", "役", "案件番号", "事業所", "サービス種別", "請求書番号", "金額"]]);
});
t("CSV: 締め後の差分の行（役の列は「差分（◯月分）」・取り消しはマイナス・元の月）", () => {
  const dl = (kind, amount) => ({ kind, caseId: "c9", caseNumber: 9, officeName: "事業所9", userId: "a", userName: "A", role: "performer", amount, month: "2026-11", invoiceNo: "INV-9" });
  const rows = reportCsvRows(rep, [{ month: "2026-11", lines: [dl("added", 15000), dl("removed", 1000)] }]);
  assert.equal(rows.length, 1 + 4 + 2);
  assert.deepEqual(rows[5], ["2026-11", "A", "差分（11月分）実施者", 9, "事業所9", "", "INV-9", 15000]);
  assert.deepEqual(rows[6], ["2026-11", "A", "差分（11月分）実施者・取り消し", 9, "事業所9", "", "INV-9", -1000]);
  assert.equal(reportCsvRows(rep, []).length, 5);
});
t("正本と写しが同じ", () => {
  assert.ok(readFileSync(new URL("../admin/js/reward-core.js", import.meta.url)).equals(readFileSync(new URL("../functions/reward-core.mjs", import.meta.url))));
});

console.log(`OK: reward-core ${n} テスト合格`);
