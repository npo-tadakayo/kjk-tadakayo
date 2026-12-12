// 独り立ちバッジ → ロールをスタッフに（2026-12-13 計画書の決定30・ズレ一覧 P4・CRM改良 2-4b）のテスト。
// 本体: functions/badge-role-watch.js、functions/index.js の onSupportBadgeCreated（onDocumentCreated・supportBadges/{badgeId}）。
//
// 進め方は scripts/test-below-standard-emu.mjs と同じ（Firestore エミュレータ・本番に繋がらない demo- プロジェクト）。
// トリガーのハンドラを .run(event) で直接呼ぶ（event の data＝作られたバッジのスナップショット・params を作って渡す）。
//   A. 練習生にバッジ → スタッフに変わり、どのバッジで変わったか（roleChangedByBadge）が users に残る
//   B. もう一度呼んでも同じ（再配信）。記録は最初のバッジのまま
//   C. スタッフ・管理者・閲覧のみ・停止中の練習生・users にいない人・userId の無いバッジ → 何もしない
//   D. バッジの userId が大文字まじりでも、users（文書ID は小文字）を見つけて変える
//   E. 結線（index.js の export・(default)・asia-northeast1・SA_BATCH）
//
// 実行: firebase emulators:exec --only firestore --project demo-badge-role-test "node scripts/test-badge-role-emu.mjs"
//   （bash scripts/test-all.sh の2段目でも動く）
import { createRequire } from "node:module";
import path from "node:path";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

if (!process.env.FIRESTORE_EMULATOR_HOST) { console.error("FIRESTORE_EMULATOR_HOST がありません（emulators:exec で動かす）"); process.exit(2); }
process.env.GCLOUD_PROJECT ||= "demo-badge-role-test";
if (!process.env.GCLOUD_PROJECT.startsWith("demo-")) { console.error("demo- で始まるプロジェクトIDでだけ動かす"); process.exit(2); }
process.env.CHAT_WEBHOOK_URL = "";
const realFetch = globalThis.fetch;
globalThis.fetch = async (url, opts) => {
  const u = String(url);
  if (u.includes("127.0.0.1") || u.includes("localhost")) return realFetch(url, opts);
  return new Response("blocked in test", { status: 503 }); // 外へは出さない
};

const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const FN_DIR = path.join(REPO, "functions");
const require = createRequire(path.join(FN_DIR, "index.js"));
const fns = require(path.join(FN_DIR, "index.js"));
const admin = require("firebase-admin");
const db = admin.firestore();

let pass = 0, fail = 0;
const results = [];
function check(label, cond, detail = "") {
  if (cond) { pass++; results.push(`  PASS ${label}`); }
  else { fail++; results.push(`  FAIL ${label} ${detail}`); }
}
function section(t) { results.push(`\n## ${t}`); console.error(`... ${t}`); }

const TR = "trainer@tadakayo.jp";
const badge = (userId, o = {}) => ({ userId, userName: "受講者", grantedDate: "2026-12-14", grantedById: TR, grantedByName: "トレーナー",
  basis: "discretion", reason: "テスト", recordedAt: 1, recordedBy: "トレーナー", ...o });
// バッジを作って、そのスナップショットで event を作る（onDocumentCreated が受け取る形）
async function create(badgeId, data) {
  const ref = db.collection("supportBadges").doc(badgeId);
  await ref.set(data);
  return { id: `ev-${badgeId}-${Math.random()}`, params: { badgeId }, data: await ref.get() };
}
const run = (ev) => fns.onSupportBadgeCreated.run(ev);
const userOf = async (id) => { const s = await db.collection("users").doc(id).get(); return s.exists ? s.data() : null; };

const PEOPLE = {
  "trainee@tadakayo.jp": { role: "trainee", active: true, name: "練習 生" },
  "staff@tadakayo.jp": { role: "staff", active: true, name: "職員" },
  "admin@tadakayo.jp": { role: "admin", active: true, name: "管理" },
  "viewer@tadakayo.jp": { role: "viewer", active: true, name: "閲覧" },
  "off@tadakayo.jp": { role: "trainee", active: false, name: "停止 練習" },
  "noactive@tadakayo.jp": { role: "trainee", name: "項目なし" },
  "mixed@tadakayo.jp": { role: "trainee", active: true, name: "大文字" },
};
for (const [id, d] of Object.entries(PEOPLE)) await db.collection("users").doc(id).set(d);
await db.collection("users").doc("granter2@tadakayo.jp").set({ role: "trainee", active: true, name: "名簿外の作成" });
await db.collection("appConfig").doc("supportTrainers").set({ ids: [TR] }); // 作った人がいまの名簿にいるか、サーバーも読み直す

// ===================================================================
section("A. 練習生にバッジ → スタッフ");
{
  await run(await create("b-a", badge("trainee@tadakayo.jp")));
  const u = await userOf("trainee@tadakayo.jp");
  check("ロールが staff になる", u.role === "staff", JSON.stringify(u));
  check("どのバッジで変わったかが残る（badgeId・認定した人・付与日・根拠）",
    u.roleChangedByBadge && u.roleChangedByBadge.badgeId === "b-a" && u.roleChangedByBadge.grantedById === TR
    && u.roleChangedByBadge.grantedDate === "2026-12-14" && u.roleChangedByBadge.basis === "discretion", JSON.stringify(u.roleChangedByBadge));
  check("元のロール（trainee）と変えた時刻が残る", u.roleChangedFrom === "trainee" && !!u.roleChangedAt && !!u.updatedAt);
  check("ほかの項目（有効・名前）は変えない", u.active === true && u.name === "練習 生");
}

section("B. もう一度呼んでも同じ");
{
  const ev = await create("b-b", badge("trainee@tadakayo.jp"));
  await run(ev);
  await run(ev);
  const u = await userOf("trainee@tadakayo.jp");
  check("スタッフのまま・記録は最初のバッジ（b-a）のまま", u.role === "staff" && u.roleChangedByBadge.badgeId === "b-a", JSON.stringify(u.roleChangedByBadge));
}

section("C. 何もしないとき");
{
  for (const id of ["staff@tadakayo.jp", "admin@tadakayo.jp", "viewer@tadakayo.jp", "off@tadakayo.jp", "noactive@tadakayo.jp"]) {
    await run(await create(`b-c-${id.split("@")[0]}`, badge(id)));
    const u = await userOf(id);
    check(`${id.split("@")[0]}: ロールも記録も変えない`, u.role === PEOPLE[id].role && !u.roleChangedByBadge && !u.roleChangedAt, JSON.stringify(u));
  }
  await run(await create("b-c-missing", badge("nobody@tadakayo.jp")));
  check("users にいない人: 文書を作らない", (await userOf("nobody@tadakayo.jp")) === null);
  let threw = false;
  try { await run(await create("b-c-noid", badge(""))); } catch (e) { threw = true; }
  check("userId の無いバッジ: 落ちずに何もしない", !threw);
}

section("C2. 作った人が名簿にいない・名簿が無い");
{
  await run(await create("b-c2-out", badge("granter2@tadakayo.jp", { grantedById: "someone@tadakayo.jp" })));
  check("名簿にいない人が作ったバッジ: ロールを変えない", (await userOf("granter2@tadakayo.jp")).role === "trainee");
  await db.collection("appConfig").doc("supportTrainers").delete();
  await run(await create("b-c2-none", badge("granter2@tadakayo.jp")));
  check("名簿の文書が無い: ロールを変えない", (await userOf("granter2@tadakayo.jp")).role === "trainee");
  await db.collection("appConfig").doc("supportTrainers").set({ ids: [TR.toUpperCase()] });
  await run(await create("b-c2-case", badge("granter2@tadakayo.jp")));
  check("名簿のメールの大文字小文字が違っても名簿にいると見る", (await userOf("granter2@tadakayo.jp")).role === "staff");
  await db.collection("appConfig").doc("supportTrainers").set({ ids: [TR] });
}

section("D. 大文字まじりの userId");
{
  await run(await create("b-d", badge("Mixed@tadakayo.jp")));
  const u = await userOf("mixed@tadakayo.jp");
  check("小文字の文書を見つけてスタッフに変える", u.role === "staff" && u.roleChangedByBadge.badgeId === "b-d", JSON.stringify(u));
  check("大文字の文書を新しく作らない", (await userOf("Mixed@tadakayo.jp")) === null);
}

section("E. 結線");
{
  const idx = readFileSync(path.join(FN_DIR, "index.js"), "utf8");
  const i = idx.indexOf("exports.onSupportBadgeCreated =");
  const b = i < 0 ? "" : idx.slice(i, idx.indexOf("\n);", i));
  check("index.js が onSupportBadgeCreated を onDocumentCreated で出している", /= onDocumentCreated\(/.test(b));
  check("supportBadges/{badgeId}・(default)・asia-northeast1・SA_BATCH",
    /document: "supportBadges\/\{badgeId\}"/.test(b) && /database: "\(default\)"/.test(b) && /region: "asia-northeast1"/.test(b)
    && /serviceAccount: SA_BATCH/.test(b), b.slice(0, 300));
  check("一時的な失敗は再試行（retry: true）", /retry: true/.test(b));
  check("export のハンドラを呼べる", typeof fns.onSupportBadgeCreated?.run === "function");
}

console.log(results.join("\n"));
console.log(`\n合計: ${pass}/${pass + fail} 合格`);
process.exit(fail ? 1 : 0);
