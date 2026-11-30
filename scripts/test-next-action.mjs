// 案件の「次にやること」（admin/js/next-action.js）のテスト。node scripts/test-next-action.mjs
//
// scripts/fixtures/next-action-parity.json は、分け方の正本の Python（経理月次レポート_試作_202610/build_moushikomi_list.py）を
// 同じ入力（案件27件・出荷17件・today=2026-11-30）で実際に動かし、出てきた「分類」「出荷日を過ぎている」を expected に写したもの（2026-11-30）。
// Python の規則を変えたら、同じ手順で expected を作り直す。
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  classifyNextAction, classifyAll, countByAction, countTodoByAssignee, groupShipmentsByCase,
  duplicateCandidates, assignedLateOf, mailFlagsOf, nextActionCsvRows, NEXT_ACTION_CSV_HEADERS, toCsv, todayJst, NEXT_ACTIONS, isTodoAction,
} from "../admin/js/next-action.js";

let n = 0;
const ok = (fn, name) => { fn(); n++; };

// --- Python と同じ分類になるか ---
const fx = JSON.parse(readFileSync(new URL("./fixtures/next-action-parity.json", import.meta.url), "utf8"));
const results = classifyAll(fx.cases, fx.shipments, { today: fx.today });
for (const c of fx.cases) {
  const exp = fx.expected[String(c.caseNumber)];
  const got = results.get(c._id);
  if (!exp) { ok(() => assert.equal(got, undefined, `#${c.caseNumber} はアーカイブなので分類しない`)); continue; }
  ok(() => assert.equal(got?.label, exp.label, `#${c.caseNumber} の分類`));
  ok(() => assert.equal(!!got?.pastShipDate, exp.pastShipDate, `#${c.caseNumber} の出荷日を過ぎている`));
}
ok(() => assert.equal(results.size, Object.keys(fx.expected).length));

// --- 件数 ---
const cnt = countByAction(results);
ok(() => assert.equal(Object.values(cnt).reduce((a, b) => a + b, 0), results.size));
ok(() => assert.equal(cnt.assign, 3));
ok(() => assert.equal(cnt.ship, 7));
ok(() => assert.deepEqual(Object.keys(cnt), NEXT_ACTIONS.map((a) => a.key)));
const byWho = countTodoByAssignee(fx.cases, results);
ok(() => assert.deepEqual(byWho.find(([w]) => w === "（未定）"), ["（未定）", 4])); // ①3件＋担当なしの受注後(#7)
ok(() => assert.ok(byWho.every(([, k]) => k > 0)));
ok(() => assert.equal(isTodoAction("awaitPayment"), false));
ok(() => assert.equal(isTodoAction("assign"), true));

// --- 個別の境目 ---
const T = "2026-11-30";
ok(() => assert.equal(classifyNextAction({ status: 3 }, [], { today: T }).key, "assign"));
ok(() => assert.equal(classifyNextAction({ status: "3", assignee: "x" }, [], { today: T }).key, "ship")); // 古い項目 assignee も担当あり
ok(() => assert.equal(classifyNextAction({ status: 4 }, [], { today: T }).key, "doneLost"));
ok(() => assert.equal(classifyNextAction({ status: 8, assignedUserId: "a" }, [{ status: "canceled" }], { today: T }).key, "checkShipInvoice")); // 取消だけ＝出荷なし
ok(() => assert.equal(classifyNextAction({ status: 6, assignedUserId: "a" }, [{ status: "draft", shipDate: "2026-11-30" }], { today: T }).pastShipDate, false)); // 当日は過ぎていない
ok(() => assert.equal(classifyNextAction({ status: 6, assignedUserId: "a" }, [{ status: "draft" }], { today: T }).pastShipDate, false)); // 日付なしは過ぎていない（Python の '9'）
ok(() => assert.equal(classifyNextAction({ status: 6, archived: true }, [], { today: T }), null));
ok(() => assert.equal(todayJst(new Date("2026-11-29T15:30:00Z")), "2026-11-30")); // JST の日付
ok(() => assert.equal(groupShipmentsByCase([{ caseId: "a", status: "canceled" }]).size, 0));

// --- 後から担当を登録 ---
ok(() => assert.deepEqual(assignedLateOf({ assignedLate: { at: "2026-11-30", reason: "理由" } }), { at: "2026-11-30", reason: "理由" }));
ok(() => assert.equal(assignedLateOf({}), null));
ok(() => assert.equal(assignedLateOf({ assignedLate: { at: { toDate: () => new Date("2026-11-30T01:00:00Z") }, reason: "" } }).at, "2026-11-30"));

// --- 重複の候補 ---
const dc = duplicateCandidates([
  { _id: "a", caseNumber: 1, corpName: "法人Ａ", officeName: "さくら 苑" },
  { _id: "b", caseNumber: 2, corpName: "法人A", officeName: "さくら苑" },          // 全角半角・空白の違いは同じ名前
  { _id: "c", caseNumber: 3, corpName: "法人A", officeName: "さくら苑", archived: true }, // まとめた（アーカイブ）ものは数えない
  { _id: "d", caseNumber: 4, corpName: "法人B", officeName: "ひまわり", quoteGroupId: "g1" },
  { _id: "e", caseNumber: 5, corpName: "法人B", officeName: "ひまわり", quoteGroupId: "g1" }, // まとめ見積もりは重複ではない
  { _id: "f", caseNumber: 6, corpName: "法人C", officeName: "" },
  { _id: "g", caseNumber: 7, corpName: "法人C", officeName: "" },                  // 事業所名なしは対象外
]);
ok(() => assert.deepEqual([...dc.keys()].sort(), ["a", "b"]));
ok(() => assert.deepEqual(dc.get("a"), [2]));

// --- メールの印（2026-11-30） ---
const ts = (iso) => ({ toMillis: () => Date.parse(iso) });
ok(() => assert.deepEqual(mailFlagsOf({ status: 1, lastReplyAt: ts("2026-11-30T01:00:00Z"), updatedAt: ts("2026-11-29T00:00:00Z") }), ["checkReply"]));
ok(() => assert.deepEqual(mailFlagsOf({ status: 1, lastReplyAt: ts("2026-11-30T01:00:00Z"), updatedAt: ts("2026-11-30T02:00:00Z") }), [])); // 返事のあとに動いた
ok(() => assert.deepEqual(mailFlagsOf({ status: 1, lastReplyAt: ts("2026-11-30T01:00:00Z"), updatedAt: ts("2026-11-29T00:00:00Z"), statusChangedAt: ts("2026-11-30T03:00:00Z") }), []));
ok(() => assert.deepEqual(mailFlagsOf({ status: 2, contactEmail: "A@x.jp", mailBounce: { to: "a@x.jp" } }), ["mailBounced"]));
ok(() => assert.deepEqual(mailFlagsOf({ status: 2, contactEmail: "new@x.jp", mailBounce: { to: "a@x.jp" } }), [])); // アドレスを直せば消える
ok(() => assert.deepEqual(mailFlagsOf({ status: 2, replyFlag: "decline" }), ["decline"]));
ok(() => assert.deepEqual(mailFlagsOf({ status: 4, replyFlag: "decline" }), [])); // 失注にしたら出さない
ok(() => assert.deepEqual(mailFlagsOf({ status: 2, replyFlag: "decline", archived: true }), []));
ok(() => assert.deepEqual(mailFlagsOf({ status: 1, lastReplyAt: { _ts: "2026-11-30T01:00:00Z" } }), ["checkReply"])); // REST の値も読める

// --- CSV ---
const rows = nextActionCsvRows(fx.cases.filter((c) => results.has(c._id)), results, { statusLabels: { 1: "新規受信" } });
ok(() => assert.equal(rows.length, results.size));
ok(() => assert.equal(rows[0].length, NEXT_ACTION_CSV_HEADERS.length));
ok(() => assert.equal(toCsv(["a", "b"], [["x,y", 'q"']]), 'a,b\r\n"x,y","q"""'));

console.log(`OK test-next-action: 合計: ${n}/${n} 合格`);
