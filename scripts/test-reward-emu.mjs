// 伴走実績・報酬の Callable（getRewardReport・closeRewardMonth・reopenRewardMonth・2026-12-14 第3段・第4段）を、
// Firestore エミュレータに対して実際に動かして確かめる。進め方は scripts/test-quote-group-join-emu.mjs と同じ（.run() で直接呼ぶ・demo- プロジェクト）。
//
//   A. 管理者には全員分（人ごと・OJT・あと一歩）。数え方は reward-core のとおり（完了＝記録と請求書の両方・遅いほうの月）
//   B. スタッフ・閲覧のみには自分の分だけ。ほかの人のメール・氏名・金額が1つも入らない。練習生・未登録・倉庫は呼べない
//   C. 月の締め: 管理者だけ・二重に締めない・形の検査・未来の月は締めない。固定した数字が rewardClosings に入る
//   D. 締めたあとに記録・請求書が変わっても、締めた月の数字は変わらず、次の月に「締め後の差分」が出る（スタッフには自分の分だけ）
//   E. 締めを外す: 管理者だけ・理由が要る・履歴が残る・外したあとは今の数字・もう一度締められる
//   F. 単価を変えても、締めた月との差分には出ない（締めたときの単価で数え直して比べる）。単価は管理者にだけ返る
//
// 実行: firebase emulators:exec --only firestore --project demo-reward-test "node scripts/test-reward-emu.mjs"
//   （bash scripts/test-all.sh の2段目でも動く）
import { createRequire } from "node:module";
import path from "node:path";
import { fileURLToPath } from "node:url";

if (!process.env.FIRESTORE_EMULATOR_HOST) { console.error("FIRESTORE_EMULATOR_HOST がありません（emulators:exec で動かす）"); process.exit(2); }
process.env.GCLOUD_PROJECT ||= "demo-reward-test";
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

let pass = 0, fail = 0;
const results = [];
function check(label, cond, detail = "") {
  if (cond) { pass++; results.push(`  PASS ${label}`); }
  else { fail++; results.push(`  FAIL ${label} ${detail}`); }
}
function section(t) { results.push(`\n## ${t}`); console.error(`... ${t}`); }

const ADMIN = "admin@tadakayo.jp", STAFF = "staff@tadakayo.jp", OTHER = "other@tadakayo.jp", TRIAGE = "triage@tadakayo.jp";
const VIEWER = "viewer@tadakayo.jp", TRAINEE = "trainee@tadakayo.jp", NOUSER = "nouser@tadakayo.jp", WH = "wh@tadakayo.jp";
async function call(name, email, data) {
  try {
    const r = await fns[name].run({ auth: { uid: "uid-" + email, token: { email, name: email } }, data, rawRequest: {} });
    return { ok: true, r };
  } catch (e) { return { ok: false, code: e.code, msg: e.message }; }
}
const get = async (ref) => { const s = await ref.get(); return s.exists ? s.data() : null; };
const MONTH = "2026-11", NEXT = "2026-12";
const report = (who, month = MONTH) => call("getRewardReport", who, { month });
const names = (r) => r.r.report.people.map((p) => p.userId).sort();

await Promise.all([
  [ADMIN, { active: true, role: "admin", name: "管理者" }], [STAFF, { active: true, role: "staff", name: "職員" }],
  [OTHER, { active: true, role: "staff", name: "ほか職員" }], [TRIAGE, { active: true, role: "staff", name: "振り分け太郎" }],
  [VIEWER, { active: true, role: "viewer", name: "閲覧" }], [TRAINEE, { active: true, role: "trainee", name: "練習生" }],
  [WH, { active: true, role: "warehouse", name: "倉庫" }],
].map(([e, d]) => db.collection("users").doc(e).set(d)));

// 案件・記録・請求書
async function putCase(id, num, extra = {}) {
  await db.collection("cases").doc(id).set({ caseNumber: num, officeName: `事業所${num}`, serviceType: "訪問介護", assignedUserId: STAFF, ...extra });
}
const putPerf = (id, performance) => db.collection("supportChecklists").doc(id).set({ performance });
const putShip = (id, caseId, invoicedAt, status = "invoiced") => db.collection("shipments").doc(id).set({ caseId, status, invoicedAt, soNumber: `SH-${id}` });
// c1: 単独（職員）・11/5 記録・11/10 請求・振り分け＝振り分け太郎 → 職員 15,000 ＋ 振り分け 1,000
await putCase("c1", 101, { triagedBy: TRIAGE, triagedByName: "振り分け太郎" });
await putPerf("c1", { date: "2026-11-05", performerId: STAFF, performerName: "職員", mode: "solo" });
await putShip("s1", "c1", "2026-11-10");
// c2: OJT（トレーナー＝ほか職員・練習生）・11/12 記録・11/20 請求 → トレーナー 15,000 ＋ 練習生 5,000
await putCase("c2", 102, { assignedUserId: OTHER });
await putPerf("c2", { date: "2026-11-12", performerId: TRAINEE, performerName: "練習生", mode: "training", trainerId: OTHER, trainerName: "ほか職員" });
await putShip("s2", "c2", "2026-11-20");
// c3: 記録だけ（職員の担当）→ あと一歩（請求書なし）
await putCase("c3", 103);
await putPerf("c3", { date: "2026-11-15", performerId: STAFF, performerName: "職員", mode: "solo" });
// c4: 請求書だけ（ほか職員の担当）→ あと一歩（記録なし）。職員には見えない
await putCase("c4", 104, { assignedUserId: OTHER });
await putShip("s4", "c4", "2026-11-18");
// c5: 記録は 11 月・請求書は 12 月 → 12 月に数える（11 月には入らない）
await putCase("c5", 105);
await putPerf("c5", { date: "2026-11-28", performerId: STAFF, performerName: "職員", mode: "solo" });
await putShip("s5", "c5", "2026-12-03");
// c0: 取り消した請求書だけ（数えない・あと一歩にも出ない）
await putCase("c0", 100);
await putPerf("c0", { date: "2026-11-02", performerId: OTHER, performerName: "ほか職員", mode: "solo" });
await putShip("s0", "c0", "2026-11-03", "canceled");

// ---------- A ----------
section("A. 管理者には全員分");
let r = await report(ADMIN);
check("呼べる・scope は all・月が返る・単価が返る（既定）", r.ok && r.r.scope === "all" && r.r.month === MONTH && r.r.rates && r.r.rates.performer === 15000 && r.r.rates.trainee === 5000 && r.r.rates.triage === 1000, JSON.stringify(r).slice(0, 300));
check("人ごと: 職員・ほか職員（トレーナー）・練習生・振り分けの4人", r.ok && names(r).join() === [OTHER, STAFF, TRAINEE, TRIAGE].sort().join(), r.ok ? names(r).join() : "");
const byId = (rr) => Object.fromEntries(rr.r.report.people.map((p) => [p.userId, p]));
let P = r.ok ? byId(r) : {};
check("金額: 職員 15,000・ほか職員 15,000・練習生 5,000・振り分け 1,000（合計 36,000・4件の人数分）", P[STAFF]?.total === 15000 && P[OTHER]?.total === 15000 && P[TRAINEE]?.total === 5000 && P[TRIAGE]?.total === 1000 && r.r.report.totals.total === 36000, JSON.stringify(r.r.report.totals));
check("内訳の行に 案件番号・事業所・サービス種別・請求書番号・役 が入る", (() => { const l = P[STAFF].lines[0]; return l.caseNumber === 101 && l.officeName === "事業所101" && l.serviceType === "訪問介護" && l.invoiceNo === "INV-s1" && l.role === "performer"; })(), JSON.stringify(P[STAFF]?.lines));
check("c5（請求書が12月）と取り消した請求書の c0 は11月に入らない", !r.r.report.people.some((p) => p.lines.some((l) => l.caseId === "c5" || l.caseId === "c0")));
check("OJT: 練習生 1回（11月）・累積 1・over でない", r.r.report.ojt.length === 1 && r.r.report.ojt[0].userId === TRAINEE && r.r.report.ojt[0].month[MONTH] === 1 && r.r.report.ojt[0].cumulative === 1 && r.r.report.ojt[0].over === false, JSON.stringify(r.r.report.ojt));
check("あと一歩: c3（請求書なし）・c4（記録なし）・c5（11月の終わりの時点では請求書なし）・c0（請求書を取り消した＝記録だけ）。そろった c1 は出ない", (() => {
  const a = Object.fromEntries(r.r.report.almost.map((x) => [x.caseId, x.reason]));
  return a.c3 === "no-invoice" && a.c4 === "no-record" && a.c5 === "no-invoice" && a.c0 === "no-invoice" && !("c1" in a) && !("c2" in a);
})(), JSON.stringify(r.r.report.almost));
check("締めていない・差分なし・締め済みの月の一覧は空", r.r.closing === null && Array.isArray(r.r.diffs) && r.r.diffs.length === 0 && r.r.closedMonths.length === 0);
r = await report(ADMIN, NEXT);
check("12月: c5 が入る（記録11/28・請求12/3 → 遅いほうの12月）", r.ok && byId(r)[STAFF]?.total === 15000 && byId(r)[STAFF].lines[0].caseId === "c5" && r.r.report.totals.total === 15000, JSON.stringify(r).slice(0, 300));

// ---------- B ----------
section("B. スタッフ・閲覧のみには自分の分だけ（ほかの人の情報は1つも入らない）");
r = await report(STAFF);
const json = JSON.stringify(r);
check("スタッフ: scope は self・人は自分だけ・金額 15,000・単価は返らない", r.ok && r.r.scope === "self" && names(r).join() === STAFF && r.r.report.totals.total === 15000 && r.r.rates === null, json.slice(0, 300));
check("ほかの人のメール・氏名（ほか職員・練習生・振り分け太郎）が1つも入っていない", [OTHER, TRAINEE, TRIAGE, "ほか職員", "練習生", "振り分け太郎", ADMIN].every((w) => !json.includes(w)), json.slice(0, 300));
check("OJT はスタッフ自身の分だけ（スタッフは練習生でないので空）", r.r.report.ojt.length === 0);
check("あと一歩は自分が実施者・担当の案件だけ（c3 は出る・c4〔ほか職員の担当〕は出ない）", (() => { const ids = r.r.report.almost.map((x) => x.caseId); return ids.includes("c3") && !ids.includes("c4"); })(), JSON.stringify(r.r.report.almost));
r = await report(OTHER);
check("ほか職員（トレーナー）: 自分の 15,000 だけ。練習生の行・氏名は無い", r.ok && names(r).join() === OTHER && r.r.report.totals.total === 15000 && !JSON.stringify(r).includes("練習生") && !JSON.stringify(r).includes(TRAINEE), JSON.stringify(r).slice(0, 300));
r = await call("getRewardReport", TRIAGE, { month: MONTH });
check("振り分けた人: 自分の 1,000 だけ", r.ok && names(r).join() === TRIAGE && r.r.report.totals.total === 1000 && r.r.report.totals.people === 1, JSON.stringify(r).slice(0, 300));
r = await report(VIEWER);
check("閲覧のみ: 呼べて、自分の分は空（ほかの人の分は入らない）", r.ok && r.r.scope === "self" && r.r.report.people.length === 0 && r.r.report.totals.total === 0 && r.r.report.almost.length === 0 && !JSON.stringify(r.r.report).includes("@"), JSON.stringify(r).slice(0, 200));
for (const [label, who] of [["練習生", TRAINEE], ["未登録", NOUSER], ["倉庫", WH]]) {
  r = await report(who);
  check(`${label}は呼べない`, !r.ok && r.code === "permission-denied", JSON.stringify(r));
}
r = await call("getRewardReport", ADMIN, { month: "2026-13" });
check("月の形が正しくないと拒否", !r.ok && r.code === "invalid-argument", JSON.stringify(r));
r = await call("getRewardReport", ADMIN, {});
check("月が無いと拒否", !r.ok && r.code === "invalid-argument");

// ---------- C ----------
section("C. 月の締め（管理者だけ・二重に締めない）");
for (const [label, who] of [["スタッフ", STAFF], ["閲覧のみ", VIEWER], ["練習生", TRAINEE]]) {
  r = await call("closeRewardMonth", who, { month: MONTH });
  check(`${label}は締められない`, !r.ok && r.code === "permission-denied", JSON.stringify(r));
}
check("拒否のあいだ何も書かれていない", (await db.collection("rewardClosings").get()).size === 0);
r = await call("closeRewardMonth", ADMIN, { month: "2026-1" });
check("月の形が正しくないと拒否", !r.ok && r.code === "invalid-argument");
r = await call("closeRewardMonth", ADMIN, { month: "2099-01" });
check("まだ来ていない月は締められない", !r.ok && r.code === "failed-precondition" && /まだ終わっていない/.test(r.msg), JSON.stringify(r));
const thisMonth = new Date(Date.now() + 9 * 3600e3).toISOString().slice(0, 7);
r = await call("closeRewardMonth", ADMIN, { month: thisMonth });
check("当月（JST）は締められない（月が終わってから）・何も書かれない", !r.ok && r.code === "failed-precondition" && /まだ終わっていない/.test(r.msg) && (await get(db.collection("rewardClosings").doc(thisMonth))) === null, JSON.stringify(r));
r = await call("closeRewardMonth", ADMIN, { month: MONTH });
check("管理者は締められる（人数・合計が返る）", r.ok && r.r.ok && r.r.totals.people === 4 && r.r.totals.total === 36000, JSON.stringify(r));
const cl = await get(db.collection("rewardClosings").doc(MONTH));
check("rewardClosings/2026-11 に { month・report（人ごとの行・OJT・合計・単価）・closedAt・closedBy } が入る", cl && cl.month === MONTH && cl.report.people.length === 4 && cl.report.totals.total === 36000 && cl.report.rates.performer === 15000
  && cl.closedBy === ADMIN && cl.closedByName === "管理者" && !!cl.closedAt && !("almost" in cl.report) && Array.isArray(cl.carried) && cl.carried.length === 0, JSON.stringify(cl).slice(0, 300));
r = await call("closeRewardMonth", ADMIN, { month: MONTH });
check("二重には締められない（すでに締めてあります）", !r.ok && r.code === "already-exists", JSON.stringify(r));
check("二重に押しても締めの文書は変わらない（締めた人・日時はそのまま）", (await get(db.collection("rewardClosings").doc(MONTH))).closedAt.isEqual(cl.closedAt));
r = await report(ADMIN);
check("締めた月を開くと closing（日時・誰）が付く・締め済みの月の一覧に入る", r.ok && r.r.closing && r.r.closing.closedBy === ADMIN && r.r.closing.closedByName === "管理者" && !!r.r.closing.closedAt && r.r.closedMonths.join() === MONTH, JSON.stringify(r).slice(0, 300));
r = await report(STAFF);
check("スタッフが締めた月を開いても、自分の分だけ（締めた数字・ほかの人は入らない）", r.ok && r.r.closing && names(r).join() === STAFF && r.r.report.totals.total === 15000 && ![OTHER, TRAINEE, TRIAGE].some((w) => JSON.stringify(r).includes(w)), JSON.stringify(r).slice(0, 300));
check("L4: スタッフには締めた管理者のメールを返さない（名前と日時だけ）", r.ok && r.r.closing.closedBy === "" && r.r.closing.closedByName === "管理者" && !!r.r.closing.closedAt && !JSON.stringify(r).includes(ADMIN), JSON.stringify(r.r?.closing));
check("M3: スタッフが締め済みの月を見るときは読み込みを省く（あと一歩は出さない印）", r.ok && r.r.almostSkipped === true && r.r.report.almost.length === 0);

// ---------- D ----------
section("D. 締めたあとの変更: 締めた月は変わらず、次の月に差分が出る");
await putCase("c6", 106);
await putPerf("c6", { date: "2026-11-25", performerId: STAFF, performerName: "職員", mode: "solo" });
await putShip("s6", "c6", "2026-11-28");      // 締めたあとに11月分として追加（遅れて入った記録）
await db.collection("shipments").doc("s1").update({ status: "canceled" }); // c1 の請求書を取り消した
r = await report(ADMIN);
P = r.ok ? byId(r) : {};
check("締めた月の数字は変わらない（職員 15,000・振り分け 1,000・合計 36,000・c6 は入らない・c1 は残る）", r.ok && r.r.report.totals.total === 36000 && P[STAFF].lines.length === 1 && P[STAFF].lines[0].caseId === "c1" && !r.r.report.people.some((p) => p.lines.some((l) => l.caseId === "c6")), JSON.stringify(r.r.report.totals));
r = await report(ADMIN, NEXT);
const dl = r.ok && r.r.diffs && r.r.diffs[0] ? r.r.diffs[0].lines : [];
check("次の月（12月）に diffs が付く: 11月分の差分・各行に元の月", r.ok && r.r.diffs.length === 1 && r.r.diffs[0].month === MONTH && dl.every((l) => l.fromMonth === MONTH), JSON.stringify(r.r.diffs).slice(0, 200));
check("差分: c6 の職員 15,000 が「締め後に追加」・c1 の職員 15,000 と振り分け 1,000 が「締め後に取り消し」（計3行）", dl.length === 3
  && dl.some((l) => l.kind === "added" && l.caseId === "c6" && l.userId === STAFF && l.role === "performer" && l.amount === 15000)
  && dl.some((l) => l.kind === "removed" && l.caseId === "c1" && l.userId === STAFF && l.role === "performer" && l.amount === 15000)
  && dl.some((l) => l.kind === "removed" && l.caseId === "c1" && l.userId === TRIAGE && l.role === "triage" && l.amount === 1000), JSON.stringify(dl));
check("差分の行に 案件番号・事業所・人の名前・役・金額 が入る", dl.length > 0 && dl.every((l) => l.caseNumber !== undefined && l.officeName && l.userName && l.role && Number.isInteger(l.amount)));
check("12月の数字そのもの（人ごと）には差分は混ざらない（c5 の 15,000 だけ）", r.r.report.totals.total === 15000);
r = await report(STAFF, NEXT);
const sj = JSON.stringify(r);
check("スタッフの12月: 差分は自分の行だけ（c6 追加・c1 取り消しの2行）。振り分け太郎・ほかの人は入らない", r.ok && r.r.diffs.length === 1 && r.r.diffs[0].lines.length === 2 && r.r.diffs[0].lines.every((l) => l.userId === STAFF) && !sj.includes(TRIAGE) && !sj.includes("振り分け太郎"), sj.slice(0, 300));
r = await report(ADMIN, "2027-01");
check("M1: 2か月あとの月にも、まだ払っていない11月の差分が出る（直前の月でなくても取りこぼさない）", r.ok && r.r.diffs.length === 1 && r.r.diffs[0].month === MONTH && r.r.diffs[0].lines.length === 3, JSON.stringify(r.r?.diffs).slice(0, 200));
r = await report(ADMIN, "2026-10");
check("前の月たちが締めてなければ差分なし・10月は空", r.ok && r.r.diffs.length === 0 && r.r.report.people.length === 0);

// ---------- E ----------
section("E. 締めを外す（管理者だけ・理由つき・履歴が残る）");
for (const [label, who] of [["スタッフ", STAFF], ["閲覧のみ", VIEWER]]) {
  r = await call("reopenRewardMonth", who, { month: MONTH, reason: "x" });
  check(`${label}は締めを外せない`, !r.ok && r.code === "permission-denied", JSON.stringify(r));
}
r = await call("reopenRewardMonth", ADMIN, { month: MONTH });
check("理由が無いと拒否", !r.ok && r.code === "invalid-argument", JSON.stringify(r));
r = await call("reopenRewardMonth", ADMIN, { month: MONTH, reason: "   " });
check("理由が空白だけでも拒否", !r.ok && r.code === "invalid-argument");
r = await call("reopenRewardMonth", ADMIN, { month: MONTH, reason: "あ".repeat(501) });
check("理由が501字だと拒否", !r.ok && r.code === "invalid-argument");
check("拒否のあいだ締めはそのまま", (await get(db.collection("rewardClosings").doc(MONTH))) !== null);
r = await call("reopenRewardMonth", ADMIN, { month: MONTH, reason: "  請求書の取り消しを反映するため  " });
check("管理者は外せる", r.ok && r.r.ok, JSON.stringify(r));
check("締めの文書が無くなる", (await get(db.collection("rewardClosings").doc(MONTH))) === null);
const hist = (await db.collection("rewardClosings").doc(MONTH).collection("history").get()).docs.map((d) => d.data());
check("履歴が1件: 外した日時・外した人・理由（前後の空白は取る）・外す前の締め（締めた人・日時・数字）", hist.length === 1 && hist[0].reopenedBy === ADMIN && hist[0].reopenedByName === "管理者" && !!hist[0].reopenedAt
  && hist[0].reason === "請求書の取り消しを反映するため" && hist[0].previous.closedBy === ADMIN && !!hist[0].previous.closedAt && hist[0].previous.report.totals.total === 36000, JSON.stringify(hist).slice(0, 300));
r = await call("reopenRewardMonth", ADMIN, { month: MONTH, reason: "もう一度" });
check("締めてない月は外せない（履歴も増えない）", !r.ok && r.code === "failed-precondition" && (await db.collection("rewardClosings").doc(MONTH).collection("history").get()).size === 1, JSON.stringify(r));
r = await report(ADMIN);
P = r.ok ? byId(r) : {};
check("外したあとは今の数字（c1 は消え・c6 が入る＝職員 15,000・ほか職員 15,000・練習生 5,000）・closing なし", r.ok && r.r.closing === null && P[STAFF]?.total === 15000 && P[STAFF].lines[0].caseId === "c6" && !P[TRIAGE] && r.r.report.totals.total === 35000, JSON.stringify(r.r.report.totals));
r = await report(ADMIN, NEXT);
check("12月の差分も無くなる（前の月が締め済みでなくなったため）", r.ok && r.r.diffs.length === 0);
r = await call("closeRewardMonth", ADMIN, { month: MONTH });
check("外したあとは、もう一度締められる（いまの数字 35,000）", r.ok && r.r.totals.total === 35000, JSON.stringify(r));

// ---------- F ----------
section("F. 単価: 管理者にだけ返る・変えても差分に出ない・金額は新しい単価");
await db.collection("appConfig").doc("settings").set({ rewardRates: { performer: 20000, trainee: 6000, triage: 2000 } });
r = await report(ADMIN, NEXT);
check("単価を変えても、締めた月の差分には出ない（締めたときの単価で数え直す）", r.ok && r.r.diffs.length === 0, JSON.stringify(r.r?.diffs).slice(0, 200));
check("12月の金額は新しい単価（職員 c5 = 20,000）・単価が管理者に返る", r.ok && r.r.report.totals.total === 20000 && r.r.rates.performer === 20000 && r.r.rates.trainee === 6000 && r.r.rates.triage === 2000, JSON.stringify(r.r?.rates));
r = await report(ADMIN);
check("締めた11月は、単価を変えても締めたときの数字のまま（35,000）", r.ok && r.r.report.totals.total === 35000 && r.r.closing, JSON.stringify(r.r?.report.totals));
await db.collection("appConfig").doc("settings").set({ rewardRates: { performer: -1, trainee: "x", triage: 0 } });
r = await report(ADMIN, NEXT);
check("単価が正の整数でないときは既定の単価で数える", r.ok && r.r.rates.performer === 15000 && r.r.rates.trainee === 5000 && r.r.rates.triage === 1000);

// ---------- G ----------
section("G. 締め後の差分の台帳（M1）・移った月（M2）・読む量（M3）");
await db.collection("appConfig").doc("settings").delete();
await putCase("g1", 201); await putPerf("g1", { date: "2026-08-05", performerId: STAFF, performerName: "職員", mode: "solo" }); await putShip("sg1", "g1", "2026-08-10");
await putCase("g2", 202, { assignedUserId: OTHER }); await putPerf("g2", { date: "2026-09-05", performerId: OTHER, performerName: "ほか職員", mode: "solo" }); await putShip("sg2", "g2", "2026-09-10");
r = await call("closeRewardMonth", ADMIN, { month: "2026-08" });
check("8月を締める（g1 の 15,000・持ち越しなし）", r.ok && r.r.totals.total === 15000 && r.r.carriedCount === 0, JSON.stringify(r));
await putCase("g3", 203); await putPerf("g3", { date: "2026-08-20", performerId: STAFF, performerName: "職員", mode: "solo" }); await putShip("sg3", "g3", "2026-08-25"); // 8月分が締め後に増えた
r = await report(ADMIN, "2026-09");
check("9月の画面に、8月の差分（g3 追加 15,000・元の月 8月）が出る", r.ok && r.r.diffs.length === 1 && r.r.diffs[0].month === "2026-08" && r.r.diffs[0].lines.length === 1
  && r.r.diffs[0].lines[0].kind === "added" && r.r.diffs[0].lines[0].caseId === "g3" && r.r.diffs[0].lines[0].fromMonth === "2026-08" && r.r.report.totals.total === 15000, JSON.stringify(r.r?.diffs));
r = await call("closeRewardMonth", ADMIN, { month: "2026-09" });
check("9月を締める（9月の数字 15,000・持ち越し1件）", r.ok && r.r.totals.total === 15000 && r.r.carriedCount === 1, JSON.stringify(r));
const c9 = await get(db.collection("rewardClosings").doc("2026-09"));
check("9月の締めに carried（g3・added・fromMonth 8月・movedTo は保存しない）が入る", c9.carried.length === 1 && c9.carried[0].caseId === "g3" && c9.carried[0].kind === "added" && c9.carried[0].fromMonth === "2026-08" && c9.carried[0].amount === 15000 && !("movedTo" in c9.carried[0]) && c9.report.totals.total === 15000, JSON.stringify(c9.carried));
r = await report(ADMIN, "2026-10");
check("M1: 9月に持ち越した8月の差分は、10月の画面には出ない（払い済み・二重に払わない）", r.ok && r.r.diffs.length === 0, JSON.stringify(r.r?.diffs));
r = await report(ADMIN, "2026-09");
check("締めた9月を開くと、保存した持ち越しをそのまま返す（数字は 15,000 のまま）", r.ok && r.r.closing && r.r.diffs.length === 1 && r.r.diffs[0].month === "2026-08" && r.r.diffs[0].lines[0].caseId === "g3" && r.r.report.totals.total === 15000, JSON.stringify(r.r?.diffs));
r = await report(STAFF, "2026-09");
check("スタッフ（g3 は職員の行）: 持ち越しは自分の行だけ・締めた管理者のメールは無い・読み込みを省く", r.ok && r.r.diffs.length === 1 && r.r.diffs[0].lines.every((l) => l.userId === STAFF) && r.r.closing.closedBy === "" && r.r.almostSkipped === true && !JSON.stringify(r).includes(ADMIN), JSON.stringify(r).slice(0, 300));
r = await report(OTHER, "2026-09");
check("ほか職員（g2 の人）: 持ち越し（職員の行）は1つも入らない", r.ok && r.r.diffs.length === 0 && !JSON.stringify(r).includes(STAFF) && !JSON.stringify(r).includes("g3"), JSON.stringify(r).slice(0, 300));
// 9月を締めたあとの変更: g3 の請求書を取り消し（8月の払った分が消える）・g2 の請求書を取り消して10月に出し直し（9月の分が10月へ移る）
await db.collection("shipments").doc("sg3").update({ status: "canceled" });
await db.collection("shipments").doc("sg2").update({ status: "canceled" });
await putShip("sg2b", "g2", "2026-10-03");
r = await report(ADMIN, "2026-10");
const byFrom = r.ok ? Object.fromEntries(r.r.diffs.map((g) => [g.month, g.lines])) : {};
check("10月の画面: 8月分（g3 取り消し）と9月分（g2 取り消し）が月ごとに出る。8月に先に追加した分を二重に出さない", r.ok && r.r.diffs.map((g) => g.month).join() === "2026-08,2026-09" && byFrom["2026-08"].length === 1 && byFrom["2026-08"][0].kind === "removed" && byFrom["2026-08"][0].caseId === "g3" && byFrom["2026-09"].length === 1 && byFrom["2026-09"][0].kind === "removed" && byFrom["2026-09"][0].caseId === "g2", JSON.stringify(r.r?.diffs));
check("M2: 取り消し→出し直しで10月に移った g2 には movedTo=2026-10。移っていない g3 には付かない", byFrom["2026-09"]?.[0]?.movedTo === "2026-10" && !("movedTo" in (byFrom["2026-08"]?.[0] || {})), JSON.stringify(r.r?.diffs));
check("10月の数字は g2 の 15,000（出し直しの請求書で10月に数える）", r.r.report.totals.total === 15000 && byId(r)[OTHER]?.lines[0].caseId === "g2", JSON.stringify(r.r?.report.totals));
r = await report(STAFF, "2026-10");
check("スタッフの10月: 差分は自分の行（8月 g3）だけ・ほか職員の g2 は入らない", r.ok && r.r.diffs.length === 1 && r.r.diffs[0].month === "2026-08" && r.r.diffs[0].lines.every((l) => l.userId === STAFF) && !JSON.stringify(r).includes("ほか職員") && !JSON.stringify(r).includes(OTHER), JSON.stringify(r).slice(0, 300));
r = await call("closeRewardMonth", ADMIN, { month: "2026-10" });
const c10 = await get(db.collection("rewardClosings").doc("2026-10"));
check("10月を締める: 10月の数字 15,000 と、持ち越し2件（8月 g3 取り消し・9月 g2 取り消し）を固定", r.ok && r.r.carriedCount === 2 && c10.carried.length === 2 && c10.carried.every((l) => l.kind === "removed" && l.fromMonth) && c10.report.totals.total === 15000, JSON.stringify(c10.carried).slice(0, 300));
r = await report(ADMIN, "2026-12");
check("M1: 10月に持ち越した分は、12月には出ない（8月・9月・10月とも払い済み）。11月は動いていない", r.ok && r.r.diffs.length === 0, JSON.stringify(r.r?.diffs));
// 払い済みの台帳: g3 の請求書を出し直すと、8月の払った分（取り消し済み）が「追加」として戻る
await putShip("sg3b", "g3", "2026-08-28");
r = await report(ADMIN, "2026-12");
check("取り消した行がまた現れたら「追加」として出る（払った台帳＝スナップショット＋持ち越しで比べる）", r.ok && r.r.diffs.length === 1 && r.r.diffs[0].month === "2026-08" && r.r.diffs[0].lines.length === 1 && r.r.diffs[0].lines[0].kind === "added" && r.r.diffs[0].lines[0].caseId === "g3", JSON.stringify(r.r?.diffs));
r = await report(ADMIN, "2026-08");
check("締めた8月自身には差分は出ない（締めたときの持ち越しは空）", r.ok && r.r.closing && r.r.diffs.length === 0 && r.r.report.totals.total === 15000);

check("メール・Chat は外へ出ていない", outbound === 0, `outbound=${outbound}`);

console.log(results.join("\n"));
console.log(`\n合計: ${pass}/${pass + fail} 合格`);
process.exit(fail ? 1 : 0);
