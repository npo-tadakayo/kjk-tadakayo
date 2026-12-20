// 担当の名前の出し方（assignee-label.js）と、止まっている案件の件数（case-progress.js の countStale）のテスト
// node scripts/test-assignee-label.mjs
import assert from "node:assert/strict";
import { assigneeLabel, userNameMap, buildUserNames, UNASSIGNED_LABEL, UNKNOWN_ASSIGNEE_LABEL } from "../admin/js/assignee-label.js";
import { countStale, caseStaleLevel, resolveStaleConfig } from "../admin/js/case-progress.js";

let n = 0;
const eq = (a, b, m) => { assert.deepEqual(a, b, m); n++; };

const users = [{ _id: "Yoshinao@tadakayo.jp", name: "次田芳尚（新）" }, { _id: "noname@tadakayo.jp" }];
const names = userNameMap(users);

eq(assigneeLabel({ assignedUserId: null, assignedUserName: "古い名前" }, names), UNASSIGNED_LABEL, "ID が無ければ、写しの名前が残っていても未割当");
eq(assigneeLabel({}, names), "未割当");
eq(assigneeLabel(null, names), "未割当");
eq(assigneeLabel({ assignedUserId: "yoshinao@tadakayo.jp", assignedUserName: "次田芳尚（旧）" }, names), "次田芳尚（新）", "ユーザーが見つかれば、写しより users の名前（大文字小文字は同じ人）");
eq(assigneeLabel({ assignedUserId: "gone@tadakayo.jp", assignedUserName: "退職 太郎" }, names), "退職 太郎", "ユーザーが見つからなければ写しの名前");
eq(assigneeLabel({ assignedUserId: "gone@tadakayo.jp", assignedUserName: "" }, names), UNKNOWN_ASSIGNEE_LABEL, "ユーザーも写しも無ければ（不明）");
eq(assigneeLabel({ assignedUserId: "gone@tadakayo.jp" }, names), "（不明）");
eq(assigneeLabel({ assignedUserId: "noname@tadakayo.jp", assignedUserName: "写し" }, names), "写し", "users に name が無ければ写し");
eq(assigneeLabel({ assignedUserId: "gone@tadakayo.jp", assignedUserName: "gone@tadakayo.jp" }, names), "（不明）", "写しにメールが入っていても出さない");
eq(assigneeLabel({ assignedUserId: "a@tadakayo.jp", assignedUserName: "阿佐野" }, null), "阿佐野", "対応表が無い（users が読めない）ときは写し");
eq(assigneeLabel({ assignedUserId: "a@tadakayo.jp", assignedUserName: "阿佐野" }, new Map()), "阿佐野");
eq(buildUserNames(users, [{ assignedUserId: "k@tadakayo.jp", assignedUserName: "紺井" }]).get("k@tadakayo.jp"), "紺井", "buildUserNames: users に無い人は案件の写しで補う");

// 止まっている案件（ホーム）: 案件一覧の進み具合の帯と同じ判定
const now = new Date("2026-12-13T03:00:00Z");
const ago = (d) => new Date(now.getTime() - d * 86400000);
const mk = (status, days, extra = {}) => ({ status, statusChangedTo: status, statusChangedAt: ago(days), ...extra });
const cfg = resolveStaleConfig({}); // 黄14日・赤30日
const cases = [mk(7, 40), mk(7, 20), mk(7, 3), mk(10, 99), mk(7, 50, { archived: true }), { status: 7 }];
const r = countStale(cases, now, cfg);
eq([r.alert, r.warn, r.total], [1, 1, 2], "赤1・黄1（完了待ちの段階・対象外・日数不明は数えない）");
eq(caseStaleLevel(mk(7, 14), now, cfg).level, "warn", "14日ちょうどは黄");
eq(caseStaleLevel(mk(7, 30), now, cfg).level, "alert", "30日ちょうどは赤");
eq(caseStaleLevel({ status: 7 }, now, cfg), { days: null, level: "unknown" });
eq(countStale(cases, now, { warnDays: 5, alertDays: 25 }).alert, 1, "設定の日数に従う");
eq(countStale(null, now, cfg).total, 0);

console.log(`assignee-label: ${n} 件 OK`);

// ===== 担当の選択欄の名前もユーザー一覧から引く（2026-12-13 U2a レビュー）=====
{
  const AF = await import("../admin/js/assignee-filter.js");
  const L = await import("../admin/js/assignee-label.js");
  const sel = { value: "", dataset: {}, innerHTML: "" };
  const cases = [{ assignedUserId: "Sato@Example.jp", assignedUserName: "旧い名前" }, { assignedUserId: "me@example.jp", assignedUserName: "自分" }];
  AF.fillAssigneeSelect(sel, cases, "me@example.jp", L.userNameMap([{ _id: "sato@example.jp", name: "佐藤 新" }]));
  if (!sel.innerHTML.includes("担当：佐藤 新") || sel.innerHTML.includes("旧い名前")) throw new Error("選択欄の名前がユーザー一覧から引かれていない");
  AF.fillAssigneeSelect(sel, cases, "me@example.jp"); // 一覧が無ければ写しの名前
  if (!sel.innerHTML.includes("担当：旧い名前")) throw new Error("一覧が無いときに写しの名前に戻らない");
  console.log("OK 担当の選択欄の名前");
}

// ===== 振り分けた人の名前（2026-12-21 決定2）=====
{
  const L = await import("../admin/js/assignee-label.js");
  const names = L.userNameMap([{ _id: "tri@example.jp", name: "振分 花子" }]);
  const eq = (a, b, m) => { if (a !== b) throw new Error(`${m}: ${JSON.stringify(a)} !== ${JSON.stringify(b)}`); };
  eq(L.triagedLabel({}, names), "", "振り分けた人がいない → 空");
  eq(L.triagedLabel({ triagedBy: "TRI@example.jp", triagedByName: "旧い名前" }, names), "振分 花子", "ユーザー一覧の名前を優先");
  eq(L.triagedLabel({ triagedBy: "x@example.jp", triagedByName: "写しの名前" }, names), "写しの名前", "一覧に無ければ写し");
  eq(L.triagedLabel({ triagedBy: "x@example.jp", triagedByName: "x@example.jp" }, names), "（不明）", "写しがメールなら（不明）");
  eq(L.triagedLabel({ triagedBy: "x@example.jp" }, null), "（不明）", "一覧も写しも無い");
  console.log("OK 振り分けた人の名前");
}
