// 「後から担当を登録」の移行（scripts/migrate-assigned-late.mjs）の計画づくりのテスト。本番には繋がない。
// node scripts/test-migrate-assigned-late.mjs
import assert from "node:assert/strict";
import { LATE, planAssignedLate } from "./migrate-assigned-late.mjs";
import { assignedLateOf } from "../admin/js/next-action.js";

let n = 0; const ok = (fn) => { fn(); n++; };
ok(() => assert.equal(Object.keys(LATE).length, 13)); // build_moushikomi_list.py の LATE と同じ13件
ok(() => assert.deepEqual(Object.keys(LATE).map(Number).sort((a, b) => a - b), [146, 226, 299, 300, 343, 394, 446, 458, 539, 548, 641, 659, 661]));
const cases = [
  { _id: "x226", caseNumber: 226, assignedUserId: "a@tadakayo.jp", assignedUserName: "島袋" },
  { _id: "x299", caseNumber: 299, assignedUserId: "a@tadakayo.jp", assignedLate: { at: "2026-11-30", reason: "既" } },
  { _id: "x300", caseNumber: 300, archived: true },
  { _id: "x343a", caseNumber: 343 }, { _id: "x343b", caseNumber: 343 },
  { _id: "x146", caseNumber: "146" },
];
const { plan, skip } = planAssignedLate(cases);
ok(() => assert.deepEqual(plan.map((p) => p.caseNumber).sort(), [146, 226]));
ok(() => assert.equal(plan.find((p) => p.caseNumber === 146).noAssignee, true));
ok(() => assert.equal(skip.find((s) => s.caseNumber === 299).why, "既に印がある"));
ok(() => assert.equal(skip.find((s) => s.caseNumber === 300).why, "アーカイブ済み"));
ok(() => assert.equal(skip.find((s) => s.caseNumber === 343).why, "同じ番号が2件"));
ok(() => assert.equal(skip.find((s) => s.caseNumber === 446).why, "見つからない"));
ok(() => assert.equal(plan.length + skip.length, 13));
// 書く値は画面がそのまま読める形
const v = plan.find((p) => p.caseNumber === 226).value;
ok(() => assert.deepEqual(assignedLateOf({ assignedLate: v }), { at: "2026-11-30", reason: LATE[226] }));
console.log(`OK test-migrate-assigned-late: 合計: ${n}/${n} 合格`);
