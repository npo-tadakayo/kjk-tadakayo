// 振り分けた人を変える Callable（setCaseTriage・2026-12-21 決定3・4）を、Firestore エミュレータで実際に動かして確かめる。
// 進め方は scripts/test-reward-emu.mjs と同じ（.run() で直接呼ぶ・demo- プロジェクト・外への通信は止める）。
//
//   A. 締める前: 管理者・その県の振り分け担当は変えられる。ほかのスタッフ・閲覧のみ・練習生は止まる。県が分からない案件は unknownPref の人
//   B. 選べない人: いまと同じ人・無効の人・閲覧のみの人・登録の無い人
//   C. 完了月を締めたあと: 振り分け担当（管理者でない）は止まる。管理者は確かめ（confirmClosed）が無いと locked＋月、理由が無いと止まる。
//      確かめ＋理由で変えられ、対応記録に理由が残る。次の月の報酬の画面に「締め後の差分」（前の人 −／新しい人 ＋）が出る
//   D. triagedAt（最初に振り分けた時刻）は変わらない。変えた記録（triageChanged*）と対応記録が残る
//   E. 変えた書き込みで onCaseAssigned が動いても、担当の通知も振り分けの上書きもしない
//
// 実行: firebase emulators:exec --only firestore --project demo-triage-edit-test "node scripts/test-triage-edit-emu.mjs"
//   （bash scripts/test-all.sh の2段目でも動く）
import { createRequire } from "node:module";
import path from "node:path";
import { fileURLToPath } from "node:url";

if (!process.env.FIRESTORE_EMULATOR_HOST) { console.error("FIRESTORE_EMULATOR_HOST がありません（emulators:exec で動かす）"); process.exit(2); }
process.env.GCLOUD_PROJECT ||= "demo-triage-edit-test";
if (!/^demo-/.test(process.env.GCLOUD_PROJECT)) { console.error("demo- のプロジェクトだけで動かす"); process.exit(2); }
process.env.APPCHECK_ENFORCE = "false";
process.env.CHAT_WEBHOOK_URL = "";
const realFetch = globalThis.fetch;
let outbound = 0;
globalThis.fetch = async (url, opts) => {
  const u = String(url);
  if (u.includes("127.0.0.1") || u.includes("localhost")) return realFetch(url, opts);
  outbound++;
  return new Response("blocked in test", { status: 503 });
};

const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const FN_DIR = path.join(REPO, "functions");
const require = createRequire(path.join(FN_DIR, "index.js"));
const fns = require(path.join(FN_DIR, "index.js"));
const admin = require("firebase-admin");
const db = admin.firestore();
const TS = admin.firestore.Timestamp;

let pass = 0, fail = 0;
const results = [];
function check(label, cond, detail = "") {
  if (cond) { pass++; results.push(`  PASS ${label}`); }
  else { fail++; results.push(`  FAIL ${label} ${detail}`); }
}
function section(t) { results.push(`\n## ${t}`); console.error(`... ${t}`); }

const ADMIN = "admin@tadakayo.jp", TRI = "tri@tadakayo.jp", UNK = "unk@tadakayo.jp", STAFF = "staff@tadakayo.jp", OTHER = "other@tadakayo.jp";
const VIEWER = "viewer@tadakayo.jp", TRAINEE = "trainee@tadakayo.jp", GONE = "gone@tadakayo.jp";
await Promise.all([
  [ADMIN, { active: true, role: "admin", displayName: "管理 太郎" }],
  [TRI, { active: true, role: "staff", displayName: "大阪 振分" }],
  [UNK, { active: true, role: "staff", displayName: "不明 振分" }],
  [STAFF, { active: true, role: "staff", displayName: "職員 一郎" }],
  [OTHER, { active: true, displayName: "職員 二郎" }], // ロール未設定＝スタッフと同じ
  [VIEWER, { active: true, role: "viewer", displayName: "閲覧" }],
  [TRAINEE, { active: true, role: "trainee", displayName: "練習生" }],
  [GONE, { active: false, role: "staff", displayName: "やめた人" }],
].map(([e, d]) => db.collection("users").doc(e).set(d)));
await db.collection("appConfig").doc("settings").set({
  triageAssignees: { "大阪府": [TRI], "unknownPref": [UNK] },
  rewardRates: { performer: 15000, trainee: 5000, triage: 1200 },
});
await db.collection("offices").doc("oOsaka").set({ name: "大阪の事業所", prefecture: "大阪府" });
await db.collection("offices").doc("oAddr").set({ name: "住所だけの事業所", address: "大阪府大阪市北区1-1" });
await db.collection("offices").doc("oNone").set({ name: "県の分からない事業所" });

async function call(name, email, data) {
  try {
    const r = await fns[name].run({ auth: { uid: "uid-" + email, token: { email, name: email } }, data, rawRequest: {} });
    return { ok: true, r };
  } catch (e) { return { ok: false, code: e.code, msg: e.message, details: e.details }; }
}
const set = (who, data) => call("setCaseTriage", who, data);
const cd = (id) => db.collection("cases").doc(id);
const get = async (id) => (await cd(id).get()).data();
const T0 = TS.fromMillis(Date.UTC(2026, 9, 1, 0, 0, 0));
async function putCase(id, officeId, extra = {}) {
  await cd(id).set({
    caseNumber: Number(id.replace(/\D/g, "")) || 1, officeName: "事業所", officeId, serviceType: "訪問介護",
    assignedUserId: STAFF, assignedUserName: "職員 一郎", assignedBy: ADMIN, assignedAt: T0,
    triagedBy: ADMIN, triagedByName: "管理 太郎", triagedAt: T0, ...extra,
  });
}
const actsOf = async (caseId) => (await db.collection("activities").where("caseId", "==", caseId).get()).docs.map((d) => d.data());

section("A. 締める前に変えられる人（決定3）");
{
  await putCase("c1", "oOsaka");
  let r = await set(ADMIN, { caseId: "c1", userId: STAFF });
  let d = await get("c1");
  check("管理者は変えられる（締めていない・未完了）", r.ok && r.r.ok && !r.r.locked && d.triagedBy === STAFF && d.triagedByName === "職員 一郎", JSON.stringify(r));
  check("triagedAt は最初の時刻のまま", d.triagedAt && d.triagedAt.toMillis() === T0.toMillis(), String(d.triagedAt?.toMillis?.()));
  check("変えた記録（triageChangedAt・By・ByName）と updatedAt", d.triageChangedAt && d.triageChangedBy === ADMIN && d.triageChangedByName === "管理 太郎" && d.updatedAt, JSON.stringify(d));
  const acts = await actsOf("c1");
  check("対応記録: 振り分け変更 → 職員 一郎（変更前: 管理 太郎）", acts.length === 1 && acts[0].type === "memo" && acts[0].subject === "振り分け変更 → 職員 一郎" && acts[0].body === "変更前: 管理 太郎" && acts[0].userId === "uid-" + ADMIN && acts[0].userName === "管理 太郎" && Array.isArray(acts[0].attachmentUrls), JSON.stringify(acts));

  r = await set(TRI, { caseId: "c1", userId: TRI });
  d = await get("c1");
  check("大阪府の振り分け担当（スタッフ）は変えられる", r.ok && d.triagedBy === TRI && d.triagedByName === "大阪 振分", JSON.stringify(r));
  r = await set(OTHER, { caseId: "c1", userId: OTHER });
  check("ほかのスタッフは止まる（文言）", !r.ok && r.code === "permission-denied" && r.msg === "振り分けた人を変えられるのは、管理者と、この県の振り分け担当の人です", JSON.stringify(r));
  r = await set(UNK, { caseId: "c1", userId: UNK });
  check("県が分かる案件では、県が分からない問い合わせの担当は変えられない", !r.ok && r.code === "permission-denied", JSON.stringify(r));
  r = await set(VIEWER, { caseId: "c1", userId: STAFF });
  check("閲覧のみは止まる", !r.ok && r.code === "permission-denied", JSON.stringify(r));
  r = await set(TRAINEE, { caseId: "c1", userId: STAFF });
  check("練習生は止まる", !r.ok && r.code === "permission-denied", JSON.stringify(r));
  check("止まった呼び出しでは変わらない", (await get("c1")).triagedBy === TRI);

  await putCase("c2", "oAddr");
  r = await set(TRI, { caseId: "c2", userId: STAFF });
  check("事業所の住所から県（大阪府）を決める", r.ok && (await get("c2")).triagedBy === STAFF, JSON.stringify(r));
  await putCase("c3", "oNone");
  r = await set(UNK, { caseId: "c3", userId: STAFF });
  check("県が分からない案件は unknownPref の人が変えられる", r.ok && (await get("c3")).triagedBy === STAFF, JSON.stringify(r));
  r = await set(TRI, { caseId: "c3", userId: TRI });
  check("県が分からない案件は大阪府の担当は変えられない", !r.ok && r.code === "permission-denied", JSON.stringify(r));
  await putCase("c4", "oNone", { triagedBy: "", triagedByName: "", triagedAt: null });
  r = await set(ADMIN, { caseId: "c4", userId: OTHER });
  const acts4 = await actsOf("c4");
  check("まだ振り分けた人がいない案件にも入れられる（変更前: （なし））", r.ok && (await get("c4")).triagedBy === OTHER && acts4[0]?.body === "変更前: （なし）", JSON.stringify(acts4));
}

section("B. 選べない人");
{
  let r = await set(ADMIN, { caseId: "c1", userId: TRI });
  check("いまと同じ人は変えない", !r.ok && r.code === "invalid-argument", JSON.stringify(r));
  r = await set(ADMIN, { caseId: "c1", userId: "TRI@tadakayo.jp" });
  check("大文字小文字が違うだけでも同じ人", !r.ok && r.code === "invalid-argument", JSON.stringify(r));
  r = await set(ADMIN, { caseId: "c1", userId: GONE });
  check("無効の人は選べない", !r.ok && r.code === "invalid-argument", JSON.stringify(r));
  r = await set(ADMIN, { caseId: "c1", userId: VIEWER });
  check("閲覧のみの人は選べない", !r.ok && r.code === "invalid-argument", JSON.stringify(r));
  r = await set(ADMIN, { caseId: "c1", userId: TRAINEE });
  check("練習生は選べない", !r.ok && r.code === "invalid-argument", JSON.stringify(r));
  r = await set(ADMIN, { caseId: "c1", userId: "nobody@tadakayo.jp" });
  check("登録の無い人は選べない", !r.ok && r.code === "invalid-argument", JSON.stringify(r));
  r = await set(ADMIN, { caseId: "nope", userId: STAFF });
  check("無い案件は not-found", !r.ok && r.code === "not-found", JSON.stringify(r));
  r = await set(ADMIN, { caseId: "", userId: STAFF });
  check("案件の指定なしは invalid-argument", !r.ok && r.code === "invalid-argument", JSON.stringify(r));
  check("どれも変わらない", (await get("c1")).triagedBy === TRI);
}

section("C. 完了月を締めたあと（決定4）");
{
  // c9: 大阪府・振り分けた人＝大阪 振分。10/5 記録・10/10 請求 → 10月に完了。10月を締める
  await putCase("c9", "oOsaka", { triagedBy: TRI, triagedByName: "大阪 振分" });
  await db.collection("supportChecklists").doc("c9").set({ performance: { date: "2026-10-05", performerId: STAFF, performerName: "職員 一郎", mode: "solo" } });
  await db.collection("shipments").doc("s9").set({ caseId: "c9", status: "invoiced", invoicedAt: "2026-10-10", soNumber: "SH-9" });
  // 締めていない月なら、完了していても振り分け担当が変えられる（c8: 11月に完了・11月は締めていない）
  await putCase("c8", "oOsaka", { triagedBy: TRI, triagedByName: "大阪 振分" });
  await db.collection("supportChecklists").doc("c8").set({ performance: { date: "2026-11-05", performerId: STAFF, performerName: "職員 一郎", mode: "solo" } });
  await db.collection("shipments").doc("s8").set({ caseId: "c8", status: "invoiced", invoicedAt: "2026-11-10", soNumber: "SH-8" });
  let r = await call("closeRewardMonth", ADMIN, { month: "2026-10" });
  check("10月を締める（準備）", r.ok, JSON.stringify(r));

  r = await set(TRI, { caseId: "c8", userId: STAFF });
  check("完了していても、その月を締めていなければ振り分け担当が変えられる", r.ok && !r.r.locked && r.r.month === "2026-11", JSON.stringify(r));

  r = await set(TRI, { caseId: "c9", userId: STAFF });
  check("締めたあと: 振り分け担当（管理者でない）は止まる（文言）", !r.ok && r.code === "failed-precondition" && r.msg === "10月分の報酬は締めてあります。締めた月の報酬に入っているため変えられません。管理者に頼んでください", JSON.stringify(r));
  r = await set(OTHER, { caseId: "c9", userId: STAFF });
  check("締めたあと: ほかのスタッフは権限で止まる", !r.ok && r.code === "permission-denied", JSON.stringify(r));
  r = await set(ADMIN, { caseId: "c9", userId: STAFF });
  check("締めたあと: 管理者でも確かめが無いと locked と月を返して止まる", !r.ok && r.code === "failed-precondition" && r.details && r.details.locked === true && r.details.month === "2026-10", JSON.stringify(r));
  r = await set(ADMIN, { caseId: "c9", userId: STAFF, confirmClosed: true, reason: "  " });
  check("締めたあと: 確かめても理由が空なら止まる", !r.ok && r.code === "invalid-argument" && r.msg === "理由を入れてください", JSON.stringify(r));
  check("止まった呼び出しでは変わらない", (await get("c9")).triagedBy === TRI && (await actsOf("c9")).length === 0);
  r = await set(ADMIN, { caseId: "c9", userId: STAFF, confirmClosed: true, reason: "受付を実際にしたのは職員 一郎" });
  const d = await get("c9");
  const acts = await actsOf("c9");
  check("締めたあと: 管理者が確かめ＋理由で変えられる", r.ok && r.r.locked === true && r.r.month === "2026-10" && d.triagedBy === STAFF, JSON.stringify(r));
  check("対応記録に締め済みと理由が残る", acts.length === 1 && acts[0].body === "変更前: 大阪 振分\n10月分は締め済み。次の締めで差分として精算。理由: 受付を実際にしたのは職員 一郎", JSON.stringify(acts));
  check("triagedAt は最初の時刻のまま", d.triagedAt.toMillis() === T0.toMillis());
  // 締めた10月の数字は変わらず、11月の画面に差分（前の人 −1,200／新しい人 ＋1,200）が出る
  r = await call("getRewardReport", ADMIN, { month: "2026-11" });
  const lines = r.ok ? r.r.diffs.flatMap((g) => g.lines).filter((l) => l.caseId === "c9" && l.role === "triage") : [];
  const added = lines.find((l) => l.kind === "added"), removed = lines.find((l) => l.kind === "removed");
  check("11月の報酬の画面: 締め後の差分に 前の人 −／新しい人 ＋（単価は設定の 1,200）", lines.length === 2 && removed?.userId === TRI && added?.userId === STAFF && added.amount === 1200 && removed.amount === 1200, JSON.stringify(r.r?.diffs));
}

section("E. onCaseAssigned との関係");
{
  // setCaseTriage の書き込み前後のスナップショットで onCaseAssigned を動かす（担当は変えていない）
  await putCase("c5", "oOsaka");
  const before = await cd("c5").get();
  const r = await set(ADMIN, { caseId: "c5", userId: OTHER });
  const after = await cd("c5").get();
  await fns.onCaseAssigned.run({ id: "ev-triage-edit-1", params: { caseId: "c5" }, data: { before, after } });
  const log = await db.collection("_notifyLog").doc("assign_ev-triage-edit-1").get();
  const d = await get("c5");
  check("担当を変えていないので、onCaseAssigned は通知の記録を作らない", r.ok && !log.exists, JSON.stringify(log.data()));
  check("onCaseAssigned は振り分けた人を書き戻さない", d.triagedBy === OTHER && d.triagedByName === "職員 二郎");
  // 担当が空の案件で振り分けた人を入れてから、初めて担当を付けても、変えた人は上書きされない
  await putCase("c6", "oOsaka", { assignedUserId: null, assignedUserName: "", assignedBy: "", assignedAt: null, triagedBy: "", triagedByName: "", triagedAt: null });
  await set(ADMIN, { caseId: "c6", userId: TRI });
  const b6 = await cd("c6").get();
  await cd("c6").update({ assignedUserId: STAFF, assignedUserName: "職員 一郎", assignedBy: STAFF, assignedAt: TS.fromMillis(Date.UTC(2026, 11, 1)) });
  const a6 = await cd("c6").get();
  await fns.onCaseAssigned.run({ id: "ev-triage-edit-2", params: { caseId: "c6" }, data: { before: b6, after: a6 } });
  check("先に入れた振り分けた人は、あとの最初の担当決めで上書きされない", (await get("c6")).triagedBy === TRI);
}

check("メール・Chat は外へ出ていない", outbound === 0, `outbound=${outbound}`);

console.log(results.join("\n"));
console.log(`\n合計: ${pass}/${pass + fail} 合格`);
process.exit(fail ? 1 : 0);
