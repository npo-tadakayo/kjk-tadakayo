// 独り立ちバッジとロールの決まり（CRM改良 2-4b・ズレ一覧 P3〜P6・R7・N13／計画書の決定30・31）。node scripts/test-badge-flow.mjs
// Firestore・エミュレータには触れない（サーバーの見張りの書き込みは scripts/test-badge-role-emu.mjs）。
//
// 確かめること:
//   1. バッジを付けられる相手は練習生だけ（有効でバッジのない人・決定31）。画面の候補（people-pick.js の BADGE）と保存の前（buildGrant）の両方
//   2. 練習モードの名簿（ロールが無い）では、保存の前の確かめでロールを見ない（練習で付与を試せる）
//   3. 付与の確認と付与のあとの文言: 練習生はスタッフに変わる（サーバーが変える・決定30）。練習モードでは変わらない
//   4. 付与に失敗したら理由を出す（R7）
//   5. サーバーの見張りの判定（functions/badge-role-watch.js の planRoleChange）: 練習生だけをスタッフに変える
//   6. トレーナーの候補・担当トレーナーの割り当ての「有効」は active が true のときだけ（N13・サーバーの権限と同じ）
//   7. 画面とサーバーの結線（バッジ台帳・評価シート・ユーザー管理・育成・index.js の見張り）
import assert from "node:assert/strict";
import fs from "node:fs";
import { createRequire } from "node:module";

const ROOT = new URL("../", import.meta.url);
const read = (p) => fs.readFileSync(new URL(p, ROOT), "utf8");
const SE = await import("../admin/js/support-evaluation.js");
const P = await import("../admin/js/people-pick.js");
const T = await import("../admin/js/trainer-rules.js");
const require = createRequire(import.meta.url);
let W = null;
try { W = require("../functions/badge-role-watch.js"); } catch (e) { W = null; }

const results = [];
const t = async (name, fn) => {
  try { await fn(); results.push({ name, ok: true }); }
  catch (e) { results.push({ name, ok: false, msg: String(e.message || e).split("\n")[0].slice(0, 220) }); }
};
const fnOk = (mod, ...names) => { for (const n of names) assert.equal(typeof mod[n], "function", `${n} が公開されていない`); };

const TRAINER = "tr@tadakayo.jp";
const USERS = [
  { _id: TRAINER, name: "トレーナー", role: "staff", active: true },
  { _id: "t@tadakayo.jp", name: "田中 練習", role: "trainee", active: true },
  { _id: "u@tadakayo.jp", name: "上田 練習", role: "trainee", active: true },
  { _id: "off@tadakayo.jp", name: "停止 練習", role: "trainee", active: false },
  { _id: "s@tadakayo.jp", name: "佐藤 職員", role: "staff", active: true },
  { _id: "a@tadakayo.jp", name: "青木 管理", role: "admin", active: true },
  { _id: "v@tadakayo.jp", name: "鈴木 閲覧", role: "viewer", active: true },
];
const ctx = (o = {}) => ({ users: USERS, rosterIds: [TRAINER], grants: [], evaluations: [], actorId: TRAINER, actor: "トレーナー", now: 1, ...o });
const disc = (userId) => ({ userId, date: "2026-12-14", basis: "discretion", reason: "テスト" });

await t("付与（保存の前）: 練習生には付けられる。スタッフ・管理者・閲覧のみ・停止中には付けられない（決定31・P3）", () => {
  const ok = SE.buildGrant(disc("t@tadakayo.jp"), ctx());
  assert.ok(!ok.error && ok.grant.userId === "t@tadakayo.jp", ok.error);
  for (const id of ["s@tadakayo.jp", "a@tadakayo.jp", "v@tadakayo.jp"]) {
    const r = SE.buildGrant(disc(id), ctx());
    assert.ok(r.error && /練習生/.test(r.error), `${id} に付けられてしまう`);
  }
  const off = SE.buildGrant(disc("off@tadakayo.jp"), ctx());
  assert.ok(off.error && /停止/.test(off.error), "停止中の練習生に付けられてしまう");
  const none = SE.buildGrant(disc("nobody@tadakayo.jp"), ctx());
  assert.ok(none.error, "名簿にいない人に付けられてしまう");
});

await t("付与（保存の前）: メールの大文字小文字が違っても練習生かどうかを確かめる", () => {
  const r = SE.buildGrant(disc("S@tadakayo.jp"), ctx());
  assert.ok(r.error && /練習生/.test(r.error), "スタッフに付けられてしまう");
});

await t("付与（保存の前）: 練習モードの名簿（ロールが無い）ではロールを見ない", () => {
  const PRACTICE = [{ _id: TRAINER, name: "自分", active: true }, { _id: "practice-taro@example.jp", name: "練習 太郎", active: true }];
  const r = SE.buildGrant(disc("practice-taro@example.jp"), ctx({ users: PRACTICE, practice: true }));
  assert.ok(!r.error, r.error);
});

await t("付与の相手の候補（people-pick.js の BADGE）: 有効でバッジのない練習生だけ", () => {
  assert.ok(P.PURPOSE.BADGE, "PURPOSE.BADGE が無い");
  const got = P.peopleChoices(USERS, P.PURPOSE.BADGE, { excludeIds: ["U@tadakayo.jp"] }).map((c) => c.id);
  assert.deepEqual(got, ["t@tadakayo.jp"]);
});

await t("付与の確認と、付与のあとの文言（決定30）", () => {
  fnOk(SE, "confirmGrantText", "roleAfterGrantText");
  const g = SE.buildGrant(disc("t@tadakayo.jp"), ctx()).grant;
  const c = SE.confirmGrantText(g, {});
  assert.match(c, /田中 練習さん/); assert.match(c, /スタッフに変わります/);
  assert.ok(!/スタッフに変わります/.test(SE.confirmGrantText(g, { practice: true })), "練習モードなのに変わると書いている");
  assert.match(SE.roleAfterGrantText(USERS[1], {}), /スタッフ/);
  assert.match(SE.roleAfterGrantText(USERS[1], { practice: true }), /練習モード/);
  assert.equal(SE.roleAfterGrantText(USERS[4], {}), "", "スタッフに文言を出している");
});

await t("付与（保存の前）: 大文字小文字の違う userId で、すでにバッジのある人に二重に付けない", () => {
  const r = SE.buildGrant(disc("t@tadakayo.jp"), ctx({ grants: [{ userId: "T@tadakayo.jp" }] }));
  assert.ok(r.error && /済み/.test(r.error), "二重に付けられる");
});

await t("付与に失敗したら理由を出す（R7）", () => {
  fnOk(SE, "grantErrorText");
  assert.match(SE.grantErrorText({ code: "permission-denied" }), /トレーナー名簿/);
  assert.match(SE.grantErrorText({ code: "unavailable" }), /通信/);
  assert.match(SE.grantErrorText({ code: "aborted", message: "x" }), /aborted/);
  assert.match(SE.grantErrorText(null), /不明/);
});

await t("サーバーの見張りの判定（planRoleChange）: 練習生だけをスタッフに変える（決定30・P4）", () => {
  assert.ok(W, "functions/badge-role-watch.js が読み込めない");
  fnOk(W, "planRoleChange");
  const badge = { userId: "t@tadakayo.jp", grantedById: TRAINER };
  assert.equal(W.planRoleChange(badge, { role: "trainee", active: true }).change, true);
  for (const role of ["staff", "admin", "viewer", "warehouse", undefined]) {
    assert.equal(W.planRoleChange(badge, { role, active: true }).change, false, String(role));
  }
  assert.equal(W.planRoleChange(badge, null).change, false, "users にいない人");
  assert.equal(W.planRoleChange({}, { role: "trainee" }).change, false, "userId が無いバッジ");
  // 作った人がいまの名簿にいるか（2-4b レビュー）
  const tr = { role: "trainee", active: true };
  assert.equal(W.planRoleChange(badge, tr, { rosterIds: [TRAINER.toUpperCase()] }).change, true);
  assert.equal(W.planRoleChange(badge, tr, { rosterIds: ["other@x"] }).reason, "not-trainer");
  assert.equal(W.planRoleChange(badge, tr, { rosterIds: null }).reason, "not-trainer", "名簿の文書が無い");
});

await t("トレーナー・担当トレーナーの割り当ての「有効」は active が true のときだけ（N13）", () => {
  assert.equal(T.isCandidateUser({ role: "staff" }), false, "active の項目が無い人が候補になる");
  assert.equal(T.isCandidateUser({ role: "staff", active: "true" }), false);
  assert.equal(T.isCandidateUser({ role: "staff", active: true }), true);
  const stale = T.staleRosterEntries([{ _id: "x@x", name: "項目なし", role: "staff" }], ["x@x"]);
  assert.equal(stale.length === 1 && stale[0].why, "inactive");
  const learner = { id: "x@x", name: "項目なし", role: "trainee" };
  const r = T.buildAssign({ action: "take", userId: "x@x" },
    { actor: { id: TRAINER, name: "トレーナー", isAdmin: false, isTrainer: true }, learner, trainer: null, now: 1, current: null, trainerInRoster: true });
  assert.ok(r.error, "active の項目が無い受講者に担当を付けられる");
});

// ---------- 結線 ----------
await t("バッジ台帳: 相手の候補は BADGE、確認と失敗の文言は部品、一覧にロールの列（P3・P6・R7）", () => {
  const js = read("admin/js/badges.js"), html = read("admin/badges.html");
  assert.match(js, /PURPOSE\.BADGE/, "候補を BADGE で作っていない");
  assert.match(js, /confirmGrantText\(/); assert.match(js, /grantErrorText\(/); assert.match(js, /roleAfterGrantText\(/);
  assert.ok(!/u\.role !== "trainee"/.test(js), "古いロールの直書きが残っている");
  assert.match(html, /<th[^>]*>ロール<\/th>/, "台帳の表にロールの列が無い");
});

await t("評価シートからの付与: 確認・失敗・付与のあとの文言が部品から（決定30・R7）", () => {
  const js = read("admin/js/support-checklist.js");
  assert.match(js, /confirmGrantText\(/); assert.match(js, /grantErrorText\(/); assert.match(js, /roleAfterGrantText\(/);
  assert.match(js, /practice\s*:\s*isPracticeMode\(\)/);
  assert.ok(!/u\.role === "trainee"/.test(js), "古いロールの直書きが残っている");
});

await t("ユーザー管理: 新しく作る人の既定は練習生（いまの人のロールは変えない）・独り立ちの列（P5・P6）", () => {
  const js = read("admin/js/users.js"), html = read("admin/users.html");
  assert.match(js, /\$\("uRole"\)\.value\s*=\s*roleForForm\(u\)/);
  const m = /const roleForForm\s*=\s*\(u\)\s*=>([^;]+);/.exec(js);
  assert.ok(m, "roleForForm が無い");
  assert.match(m[1], /ROLE\.TRAINEE/); assert.match(m[1], /ROLE\.STAFF/);
  assert.match(html, /<option value="trainee" selected>/, "選択欄の既定が練習生でない");
  assert.ok(!/<option value="staff" selected>/.test(html));
  assert.match(html, /<th>独り立ち<\/th>/, "一覧に独り立ちの列が無い");
  assert.match(js, /collection\(db,\s*"supportBadges"\)/, "バッジを読んでいない");
});

await t("サーバー: index.js が本番の supportBadges の作成を見張る（練習DB では動かない）", () => {
  const idx = read("functions/index.js");
  const m = /exports\.onSupportBadgeCreated\s*=\s*onDocumentCreated\(\s*\{([\s\S]*?)\},\s*\(event\)/.exec(idx);
  assert.ok(m, "onSupportBadgeCreated が無い");
  assert.match(m[1], /document:\s*"supportBadges\/\{badgeId\}"/);
  assert.match(m[1], /database:\s*"\(default\)"/);
});

await t("育成: 担当トレーナーの割り当ての対象をロールの直書きで判定していない（M10）", () => {
  const js = read("admin/js/learning.js");
  assert.ok(!/\["", "staff", "admin", "trainee"\]\.includes/.test(js));
});

const ng = results.filter((r) => !r.ok);
for (const r of ng) console.error(`NG: ${r.name} — ${r.msg}`);
if (ng.length) { console.error(`NG test-badge-flow: ${results.length - ng.length}/${results.length} 合格`); process.exit(1); }
console.log(`OK test-badge-flow: ${results.length} 件 合計: ${results.length}/${results.length} 合格`);
