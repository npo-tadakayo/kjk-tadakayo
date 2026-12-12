// 役割（ロール）の判定の正本 admin/js/role-rules.js のテスト。node scripts/test-role-rules.mjs
// 2026-12-12 CRM改良 2-1d（ズレ一覧 M10・R6・R9・R10）。Firestore・エミュレータには触れない。
//
// 確かめること:
//   1. 画面の roleAllows が、サーバー（functions/accept-flow.js の roleAllows＝Callable の requireStaff）と
//      全組み合わせで同じ答えを返す（どちらかを直したら、もう一方とずれたことがここで分かる）
//   2. 倉庫の画面の判定（roleAllows "warehouse"）が、保管場所の判定 canUseLocation のロールの部分と同じ
//   3. R6: users の登録の active が true のときだけ有効（項目が無い・文字列の "true" は無効＝firestore.rules と同じ）
//   4. 画面のコードが、ロールの文字列を直接比べずに role-rules.js を使っている（書き換えた画面ごと）
//   5. R9: 出荷の通知（notifyShipment）が共通の権限判定 requireStaff を使う
import assert from "node:assert/strict";
import fs from "node:fs";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const R = await import("../admin/js/role-rules.js");
const F = require("../functions/accept-flow.js");
const W = await import("../admin/js/warehouse-rules.js");
const read = (p) => fs.readFileSync(new URL(`../${p}`, import.meta.url), "utf8");

let n = 0;
const t = (name, fn) => { try { fn(); n++; } catch (e) { console.error(`NG: ${name}`); throw e; } };

// ---------- 1. ロールの名前 ----------
t("ROLE: 5つのロールの値", () => {
  assert.deepEqual({ ...R.ROLE }, { ADMIN: "admin", STAFF: "staff", VIEWER: "viewer", TRAINEE: "trainee", WAREHOUSE: "warehouse" });
  assert.ok(Object.isFrozen(R.ROLE));
});

// ---------- 2. サーバーと同じ答えか（全組み合わせ） ----------
const ROLES = [undefined, null, "", "admin", "staff", "viewer", "trainee", "warehouse", "unknown", "Admin", 0, ["admin"]];
const ACTIVES = [true, false, undefined, null, "true", 1];
const ALLOWS = ["viewer", "editor", "admin", "warehouse", "bogus", undefined];
const users = [];
for (const role of ROLES) for (const active of ACTIVES) {
  const u = {};
  if (role !== undefined) u.role = role;
  if (active !== undefined) u.active = active;
  users.push(u);
}
users.push(null, undefined);

t("roleAllows: 画面とサーバー（accept-flow.js）が全組み合わせで同じ", () => {
  let k = 0;
  for (const u of users) for (const a of ALLOWS) {
    const screen = a === undefined ? R.roleAllows(u) : R.roleAllows(u, a);
    const server = a === undefined ? F.roleAllows(u) : F.roleAllows(u, a);
    assert.equal(screen, server, `roleAllows(${JSON.stringify(u)}, ${a}) 画面=${screen} サーバー=${server}`);
    k++;
  }
  assert.ok(k > 400);
});

t("roleAllows: 代表的な答え（表）", () => {
  const on = (role) => (role === undefined ? { active: true } : { active: true, role });
  //                  viewer editor admin warehouse
  const table = {
    admin:     [true,  true,  true,  true],
    staff:     [true,  true,  false, true],
    unset:     [true,  true,  false, true],  // ロール未設定はスタッフと同じ
    viewer:    [true,  false, false, false],
    trainee:   [false, false, false, false],
    warehouse: [false, false, false, true],
  };
  for (const [k, row] of Object.entries(table)) {
    const u = on(k === "unset" ? undefined : k);
    ["viewer", "editor", "admin", "warehouse"].forEach((a, i) => assert.equal(R.roleAllows(u, a), row[i], `${k} × ${a}`));
    for (const a of ["viewer", "editor", "admin", "warehouse"]) assert.equal(R.roleAllows({ ...u, active: false }, a), false, `無効な ${k} × ${a}`);
  }
  assert.equal(R.roleAllows({ active: true, role: "admin" }, "bogus"), false); // 知らない指定は通さない
});

t("isAdmin・canEdit・canUseWarehouse は roleAllows の別名", () => {
  for (const u of users) {
    assert.equal(R.isAdmin(u), R.roleAllows(u, "admin"));
    assert.equal(R.canEdit(u), R.roleAllows(u, "editor"));
    assert.equal(R.canUseWarehouse(u), R.roleAllows(u, "warehouse"));
  }
});

t("canUseWarehouse は保管場所の判定 canUseLocation のロールの部分と同じ", () => {
  for (const u of users) {
    if (!u) continue;
    // 倉庫の人は、その場所を割り当てられていれば使える＝ロールとしては使える
    const withLoc = { ...u, locationIds: ["L1"] };
    assert.equal(R.canUseWarehouse(withLoc), W.canUseLocation(withLoc, "L1"), `canUseWarehouse(${JSON.stringify(u)})`);
  }
});

// ---------- 3. R6: 有効かどうか・登録の読み方 ----------
t("R6: active は true のときだけ有効", () => {
  assert.equal(R.isActiveUser({ active: true }), true);
  for (const a of [false, undefined, null, "true", 1]) assert.equal(R.isActiveUser(a === undefined ? {} : { active: a }), false, `active=${a}`);
  assert.equal(R.isActiveUser(null), false);
});

t("R6: roleInfoOf（getMyRole が使う）。active が無い登録は無効、ロール未設定はスタッフ", () => {
  assert.deepEqual(R.roleInfoOf({ role: "admin", active: true, name: "管理" }), { role: "admin", active: true, name: "管理" });
  assert.deepEqual(R.roleInfoOf({ role: "staff" }), { role: "staff", active: false, name: "" }); // 以前の画面は active: true だった（サーバーは拒否）
  assert.deepEqual(R.roleInfoOf({ active: "true" }), { role: "staff", active: false, name: "" });
  assert.deepEqual(R.roleInfoOf({ active: true }), { role: "staff", active: true, name: "" });
  assert.deepEqual(R.roleInfoOf({ active: true, role: "" }), { role: "staff", active: true, name: "" });
  // 画面で通る人（gateRole の active）と、サーバーで通る人（rules の isRegistered＝roleAllows "viewer"・練習生と倉庫を除く）がそろう
  for (const u of users) {
    if (!u) continue;
    const info = R.roleInfoOf(u);
    const role = R.roleOf(u);
    if (role === "trainee" || role === "warehouse") continue; // 練習生は練習DB・倉庫は倉庫の画面（どちらも本番DBは読まない）
    if (typeof role !== "string") continue;                   // 文字でないロールはありえない（登録の画面が選択欄）
    assert.equal(info.active, R.roleAllows(u, "viewer"), `画面とサーバーがずれる: ${JSON.stringify(u)}`);
  }
});

t("hasRole・roleOf", () => {
  assert.equal(R.roleOf({ role: "viewer" }), "viewer");
  assert.equal(R.roleOf({}), "");
  assert.equal(R.roleOf(null), "");
  assert.equal(R.hasRole({ role: "trainee" }, R.ROLE.TRAINEE), true);
  assert.equal(R.hasRole({ role: "trainee" }, R.ROLE.ADMIN, R.ROLE.STAFF), false);
  assert.equal(R.hasRole({ role: "staff" }, R.ROLE.ADMIN, R.ROLE.STAFF), true);
  assert.equal(R.hasRole(null, R.ROLE.ADMIN), false);
  assert.equal(R.hasRole({ role: ["admin"] }, R.ROLE.ADMIN), false); // 文字でないものは一致させない
});

// ---------- 4. 画面のコードが role-rules.js を使っている ----------
// ロールの文字列を直接比べる書き方（例: role.role === "admin"・"admin" === r・["warehouse","admin","staff"]・.includes("viewer")）。
// scripts/guard-ledger.mjs の role-literal-count と同じ正規表現（ロールでない allow・createdVia は外す）
const Q = `["'](admin|staff|viewer|trainee|warehouse)["']`;
const LITERAL = new RegExp(`(?<![!=])(?<!\\b(?:allow|createdVia)\\s*)[!=]==?\\s*${Q}|${Q}\\s*[!=]==?|\\[\\s*(?:["'][^"']*["']\\s*,\\s*)*${Q}\\s*[,\\]]|\\.includes\\(\\s*${Q}\\s*\\)|ALLOWED_ROLES`);
t("直書きの正規表現が狙いどおり拾う（陽性・陰性の対照）", () => {
  for (const s of [`x.role === "admin"`, `"admin" === r`, `["warehouse"]`, `[ "", "staff" ]`, `.includes("viewer")`, `r !== "trainee"`, `currentRole() !== "admin"`, `const ALLOWED_ROLES = []`])
    assert.ok(LITERAL.test(s), `拾えていない: ${s}`);
  for (const s of [`allow === "admin"`, `q.createdVia === "staff"`, `it[3] === "adminOnly"`, `(s.fulfillment || "warehouse") !== "direct"`, `$("uRole").value===ROLE.WAREHOUSE`, `hasRole(u, ROLE.ADMIN)`])
    assert.ok(!LITERAL.test(s), `拾ってはいけないものを拾った: ${s}`);
});
const CONVERTED = [
  "admin/js/role.js", "admin/js/mode.js", "admin/js/warehouse.js", "admin/js/warehouse-print.js",
  "admin/js/analytics.js", "admin/js/kanban.js", "admin/js/case-detail.js", "admin/js/supply.js",
  "admin/js/learning.js", "admin/js/trainer-course.js", "admin/js/trainer-badges.js", "admin/js/users.js",
  "admin/js/practice-stubs.js", "admin/js/practice-stubs-trainer.js",
  "admin/js/badges.js", "admin/js/support-evaluation.js", // 2-4b（12/13）: バッジの相手・付与のあとの文言
];
// 2-4（人の選び方）に回した候補の絞り込み。どちらも直したので空（guard-ledger の role-literal-count の上限でも見張る）
// （supply.js の持ち出す人の候補は 2-4a〔12/13〕で people-pick.js の PICKUP に、learning.js の担当トレーナーの割り当ての対象は
//   2-4b〔12/13〕で trainer-rules.js の isAssignableLearnerRole に移した）
const LEFT_FOR_2_4 = [];
t("M10: 書き換えた画面にロールの直書きの比較が残っていない（コメント行・2-4 に回した候補の絞り込みを除く）", () => {
  for (const f of CONVERTED) {
    const lines = read(f).split("\n");
    lines.forEach((ln, i) => {
      if (ln.trim().startsWith("//")) return;
      if (LEFT_FOR_2_4.some((x) => ln.includes(x))) return;
      const code = ln.replace(/\/\/.*$/, ""); // 行末のコメントも除く
      assert.ok(!LITERAL.test(code), `${f}:${i + 1} にロールの直書き: ${ln.trim().slice(0, 120)}`);
    });
  }
});
t("M10: 2-4 に回した2か所に直書きが戻っていない（2-4a 持ち出す人・2-4b 担当トレーナーの割り当ての対象）", () => {
  assert.ok(!read("admin/js/learning.js").includes(`["", "staff", "admin", "trainee"].includes`), "learning.js に割り当ての対象の直書きが戻っている（trainer-rules.js の isAssignableLearnerRole を使う）");
  assert.match(read("admin/js/learning.js"), /T\.isAssignableLearnerRole\(r\.role\)/);
  assert.ok(!read("admin/js/supply.js").includes(`["admin","staff","warehouse"].includes`), "supply.js に持ち出す人の候補の直書きが戻っている（people-pick.js の PICKUP を使う）");
});
t("M10: 書き換えた画面は role-rules.js の判定を読み込んで使っている（role.js 経由を含む）", () => {
  const USE = /\b(hasRole|isAdmin|isAdminRole|canEdit|canUseWarehouse|roleAllows|isActiveUser|roleInfoOf|isViewer)\(/;
  for (const f of CONVERTED) {
    const src = read(f);
    // node からも読む純粋な部品（support-evaluation.js など）は相対の "./role-rules.js"
    assert.ok(/from "(\/js\/|\.\/)role-rules\.js"|from "\/js\/role\.js"/.test(src), `${f} が role-rules.js も role.js も読んでいない`);
    const code = src.split("\n").filter((l) => !l.trim().startsWith("//") && !/^\s*(import|export)\b/.test(l)).join("\n");
    assert.ok(USE.test(code), `${f} が role-rules.js の判定を呼んでいない`);
  }
  assert.match(read("admin/js/role.js"), /from "\/js\/role-rules\.js"/);
});
t("role-rules.js は純粋（import なし）", () => {
  assert.ok(!/^\s*import\s/m.test(read("admin/js/role-rules.js")));
});

// ---------- 5. R9: 出荷の通知が共通の権限判定を使う ----------
t("R9: notifyShipment は requireStaff(editor) を使い、独自の判定を持たない", () => {
  const src = read("functions/index.js");
  const i = src.indexOf("exports.notifyShipment");
  assert.ok(i > 0);
  const head = src.slice(i, src.indexOf("const { shipmentId, resend }", i));
  assert.match(head, /await requireStaff\(request, \{ allow: "editor" \}\)/);
  assert.ok(!/ud\.role|rejectTrainee/.test(head), "独自の権限判定が残っている");
  assert.ok(!/async function rejectTrainee/.test(src), "使われなくなった rejectTrainee が残っている");
});

// ---------- R10: 「今すぐ更新」は管理者だけ（コメントと実装をそろえる） ----------
t("R10: collectAnalyticsNow のコメントが実装（管理者だけ）と合っている", () => {
  const src = read("functions/analytics.js");
  const i = src.indexOf("exports.collectAnalyticsNow");
  const before = src.slice(src.lastIndexOf("\n\n", i), i);
  assert.ok(!/登録スタッフのみ/.test(before), "コメントが「登録スタッフのみ」のまま");
  assert.match(src.slice(i, i + 1500), /roleAllows\(.*, "admin"\)\) throw new HttpsError\("permission-denied", "この操作は管理者だけができます"\)/);
});

console.log(`OK test-role-rules: ${n} 件 合計: ${n}/${n} 合格`);
