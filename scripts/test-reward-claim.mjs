// 報酬の請求の記録（2027-01-01）の、エミュレータが要らない確かめ。node scripts/test-reward-claim.mjs
import assert from "node:assert/strict";
import fs from "node:fs";
import { buildClaimRows, claimPeople, claimMonths, claimCsvRows, claimIdOf, paidPeople } from "../admin/js/reward-core.js";
import * as V from "../admin/js/reward-claims-view.js";
import { planImport, nameKey } from "./import-reward-claims.mjs";
let pass = 0, fail = 0;
const t = (l, f) => { try { f(); pass++; } catch (e) { fail++; console.log(`  NG ${l} — ${e.message.split("\n").slice(0, 6).join(" ")}`); } };
const K = (i, x = {}) => ({ _id: `c${i}`, caseNumber: i, officeName: `事業所${i}`, serviceType: "訪問介護", assignedUserId: "a@x", assignedUserName: "A", ...x });
const S = (i, d = "2026-12-10", s = "invoiced") => ({ caseId: `c${i}`, status: s, invoicedAt: d, soNumber: `SH-${i}` });
const solo = (u, d = "2026-12-05") => ({ date: d, performerId: u, performerName: u[0].toUpperCase(), mode: "solo" });
const ojt = { date: "2026-12-06", performerId: "b@x", performerName: "B", mode: "training", trainerId: "a@x", trainerName: "A" };
const C = (i, u, amount, month = "2026-12", x = {}) => ({ _id: claimIdOf(`c${i}`, u, "support"), caseId: `c${i}`, caseNumber: i, officeName: `事業所${i}`, userId: u, userName: u[0].toUpperCase(), slot: "support", amount, month, ...x });
const base = {
  cases: [K(1), K(2, { triagedBy: "T@x", triagedByName: "T" }), K(3), K(4), K(5), K(6), K(7), K(8)],
  performances: { c1: solo("A@x"), c2: ojt, c3: solo("a@x"), c5: solo("a@x"), c6: solo("a@x"), c7: solo("b@x"), c8: solo("a@x") },
  shipments: [S(1), S(2), S(4), S(5), S(6), S(7), S(8, "2026-12-11", "canceled")],
  claims: [C(5, "a@x", 15000, "2026-11"), C(6, "a@x", 15000), C(6, "a@x", 15000, "2026-12", { _id: "dup" }), C(7, "a@x", 15000), C(3, "a@x", 15000), C(2, "b@x", 15000), { _id: "u", caseId: "", userId: "b@x", userName: "B", slot: "support", amount: 5000, month: "2026-12" }],
};
const rows = buildClaimRows(base);
const R = (i, u, s = "support") => rows.find((r) => r.key === claimIdOf(`c${i}`, u, s));
t("未請求・請求済み・まだ請求できない", () => {
  assert.equal(R(1, "a@x").state, "unclaimed"); assert.equal(R(1, "a@x").due, 15000);
  assert.equal(R(5, "a@x").state, "claimed"); assert.equal(R(4, "a@x").state, "waiting"); assert.equal(R(4, "a@x").reason, "no-record");
  assert.equal(R(8, "a@x").state, "waiting"); assert.equal(R(8, "a@x").reason, "no-invoice");
});
t("トレーナー・練習生・振り分けは別の行", () => {
  assert.equal(R(2, "a@x").due, 15000); assert.equal(R(2, "a@x").state, "unclaimed"); assert.equal(R(2, "a@x").conflict, true); assert.equal(R(1, "a@x").conflict, false); // 練習生が 15,000円で請求している
  assert.equal(R(2, "t@x", "triage").due, 1000); assert.equal(R(2, "t@x", "triage").state, "unclaimed");
});
t("確かめる件: 金額違い・二重・人違い・記録か請求書なし・案件不明", () => {
  assert.equal(R(2, "b@x").state, "mismatch"); assert.equal(R(6, "a@x").state, "duplicate"); assert.equal(R(7, "a@x").state, "noline");
  assert.equal(R(3, "a@x").state, "notready"); assert.equal(rows.find((r) => !r.caseId).state, "nocase");
});
t("人違いの請求がある案件は、記録の人に印が付く（二重払いの歯止め）。本人だけに絞っても付く", () => {
  assert.equal(R(7, "b@x").state, "unclaimed"); assert.equal(R(7, "b@x").conflict, true);
  const own = buildClaimRows({ ...base, viewerId: "B@x" });
  assert.ok(own.every((r) => r.userId === "b@x")); assert.equal(own.find((r) => r.caseNumber === 7).conflict, true);
  assert.ok(!JSON.stringify(own).includes("a@x"));
});
t("振り分けた人・役が請求のあとで変わっても、2人目に印が付く（二重払いの歯止め）", () => {
  const T = (claims, perf, by) => buildClaimRows({ cases: [K(1, { triagedBy: by, triagedByName: by })], performances: { c1: perf }, shipments: [S(1)], claims });
  const tr = { ...C(1, "a@x", 1000), _id: "t", slot: "triage" };
  assert.equal(T([tr], solo("z@x"), "b@x").find((r) => r.userId === "b@x").conflict, true);
  assert.equal(T([tr], solo("z@x"), "b@x").find((r) => r.userId === "z@x").conflict, false); // 枠が違えば関係ない
  const sw = { ...ojt, performerId: "a@x", trainerId: "b@x" };
  assert.equal(T([C(1, "a@x", 15000)], sw, "").find((r) => r.userId === "b@x").conflict, true);
  assert.equal(T([C(1, "a@x", 5000)], sw, "").find((r) => r.userId === "b@x").conflict, false);
  assert.ok(V.rowsHtml(T([C(1, "a@x", 15000)], sw, ""), { admin: true, canClaim: true }).includes("data-rc-conflict"));
});
t("請求の金額は、行の数だけ一度ずつ数える（合計が請求の記録と合う）", () => {
  const total = base.claims.reduce((s, c) => s + c.amount, 0);
  assert.equal(claimPeople(rows).reduce((s, p) => s + p.claimedTotal, 0), total);
  assert.equal(claimMonths(rows).reduce((s, m) => s + m.total, 0), total);
  assert.equal(claimMonths(rows)[0].support, 6);
  assert.deepEqual(claimMonths(rows).map((m) => [m.month, m.count, m.people]), [["2026-12", 6, 2], ["2026-11", 1, 1]]);
});
t("表示: 絞り込み・選べるのは未請求だけ・別の人が請求した件は管理者だけが選べる", () => {
  assert.ok(V.filterClaims(rows, { state: "unclaimed" }).every((r) => r.state === "unclaimed"));
  assert.ok(V.filterClaims(rows, { month: "2026-11" }).length === 1);
  const staff = { admin: false, canClaim: true, closedMonths: [] }, adm = { ...staff, admin: true };
  assert.equal(V.canPick(R(5, "a@x"), adm), false); assert.equal(V.canPick(R(7, "b@x"), staff), false); assert.equal(V.canPick(R(7, "b@x"), adm), true);
  assert.equal(V.canPick(R(1, "a@x"), { ...adm, canClaim: false }), false);
  assert.ok(!V.rowsHtml(rows, staff).includes("data-rc-cancel"));
  const h = V.rowsHtml([R(5, "a@x")], { ...adm, closedMonths: ["2026-11"] }); assert.ok(!h.includes("data-rc-cancel") && h.includes("ti-lock"));
});
t("表示: 名前・事業所の記号は文字として出す", () => {
  const h = V.rowsHtml([{ ...R(1, "a@x"), officeName: '<img src=x onerror=1>', userName: '"><b>' }], { admin: true, canClaim: true });
  assert.ok(!h.includes("<img") && !h.includes('"><b>'));
});
t("CSV: 列の数がそろう", () => { const c = claimCsvRows(rows); assert.ok(c.every((r) => r.length === c[0].length)); assert.equal(c.length, rows.length + 1); });
t("取り込み: 名前の字の違い・二重・登録なし・案件なし", () => {
  assert.equal(nameKey("宮﨑 知也"), nameKey("宮崎　知也")); assert.equal(nameKey("斎藤 亜弓"), nameKey("齋藤亜弓"));
  const I = (o) => ({ caseNumber: 1, userName: "A", month: "2026-10", amount: 15000, slot: "support", date: "2026-10-05", ...o });
  const cs = [{ id: "c1", caseNumber: 1 }], us = [{ id: "A@x", name: "A" }];
  const p = planImport([I(), I({ userName: "Ａ" }), I({ userName: "Z" }), I({ caseNumber: 99 }), I({ caseNumber: null, amount: 5000 }), I({ slot: "triage", amount: 1000 }), I({ slot: undefined }), I({ date: "2026/10/05" })], cs, us);
  assert.deepEqual(p.docs.map((d) => d.id), ["c1__a@x__support", "c1__a@x__support__2", "unknown__a@x__support__2026-10-05", "c1__a@x__triage"]); assert.equal(p.errors.length, 4);
  assert.equal(planImport([I()], cs, us, ["c1__a@x__support"]).docs.length, 0); // 取り消した記録は戻さない
});
t("支払い済み: 月の件数・金額・日付、対象の人、絞り込み、表示", () => {
  const p = buildClaimRows({ ...base, claims: [C(5, "a@x", 15000, "2026-11", { paidDate: "2026-12-25" }), C(1, "a@x", 15000, "2026-11"), C(7, "b@x", 15000, "2026-11"), C(3, "a@x", 15000)] });
  const m = claimMonths(p).find((x) => x.month === "2026-11");
  assert.deepEqual([m.count, m.paidCount, m.paidTotal, m.paidDates], [3, 1, 15000, ["2026-12-25"]]); assert.equal(claimMonths(p)[0].paidCount, 0);
  assert.deepEqual(paidPeople(p, "2026-11", false).map((x) => [x.userId, x.ids.length, x.total, x.problems]), [["", 2, 30000, 0], ["a@x", 1, 15000, 0], ["b@x", 1, 15000, 0]]);
  assert.deepEqual(paidPeople(p, "2026-11", true).map((x) => x.userId), ["", "a@x"]); assert.deepEqual(paidPeople(p, "2026-12", true), []);
  const q = buildClaimRows({ ...base, claims: [C(5, "a@x", 15000, "2026-11", { _id: "i5", paidDate: "2026-12-25" }), C(1, "a@x", 15000, "2026-11", { _id: "i1", paidDate: "2027-01-10" }), C(7, "b@x", 15000, "2026-11", { _id: "i7", paidDate: "2027-01-10" })] }).map((r) => ({ ...r, claims: r.claims.map((c) => ({ ...c, id: c._id })) }));
  assert.deepEqual(paidPeople(q, "2026-11", true).map((x) => [x.userId, x.date, x.ids.slice().sort().join()]), [["", "", "i1,i5,i7"], ["", "2026-12-25", "i5"], ["", "2027-01-10", "i1,i7"], ["a@x", "", "i1,i5"], ["a@x", "2026-12-25", "i5"], ["a@x", "2027-01-10", "i1"], ["b@x", "", "i7"]]); // 支払った日ごとに取り消せる
  assert.equal(paidPeople(p, "2026-12", false)[0].problems, 1); // 記録か請求書なし
  assert.deepEqual(V.filterClaims(p, { state: "paid" }).map((r) => r.caseNumber), [5]); assert.equal(V.filterClaims(p, { state: "unpaid" }).length, 3);
  const adm = V.monthsHtml(p, ["2026-11"], { admin: true }), own = V.monthsHtml(p, [], {});
  assert.ok(adm.includes("一部だけ（1件・") && adm.includes('data-rc-paid="mark" data-month="2026-11"') && adm.includes('data-rc-paid="undo" data-month="2026-11"') && !adm.includes('data-rc-paid="undo" data-month="2026-12"'));
  assert.ok(!own.includes("data-rc-paid") && own.includes("2026/12/25"));
  const h = V.rowsHtml(p.filter((r) => r.caseNumber === 5), { admin: true, canClaim: true, closedMonths: [] });
  assert.ok(h.includes("支払い済み 2026/12/25") && !h.includes("data-rc-cancel")); // 支払い済みは請求を取り消せない
});
t("配線: Callable 5つ・ルール・代役・画面・エミュレータのテスト", () => {
  const rd = (f) => fs.readFileSync(new URL(`../${f}`, import.meta.url), "utf8");
  for (const n of ["getRewardClaims", "markRewardClaimed", "cancelRewardClaim", "markRewardPaid", "undoRewardPaid"]) {
    assert.ok(rd("functions/index.js").includes(`exports.${n} = RewardClaim.${n};`)); assert.match(rd("admin/js/practice-stubs.js"), new RegExp(`async ${n}\\(`)); assert.ok(rd("admin/js/rewards.js").includes(`httpsCallable(functions, "${n}")`));
  }
  const r = rd("firestore.rules");
  for (const c of ["rewardClaims", "rewardClaimHistory"]) { assert.match(r, new RegExp(`match /${c}/\\{document=\\*\\*\\} \\{\\s*allow read, write: if false;`)); assert.equal((r.match(new RegExp(`"${c}"`, "g")) || []).length, 4); }
  assert.ok((rd("scripts/test-all.sh").match(/test-reward-claim-emu\.mjs/g) || []).length >= 2);
});
console.log(`合計: ${pass}/${pass + fail} 合格`); process.exit(fail ? 1 : 0);
