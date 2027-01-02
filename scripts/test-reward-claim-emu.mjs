// 報酬の請求の記録（getRewardClaims・markRewardClaimed・cancelRewardClaim・2027-01-01）を、Firestore エミュレータで動かして確かめる。
//   ロック（二重に請求できない・取り消しは管理者だけ）／本人の分だけ／締めた月は動かせない／締めに請求数が入る
// 実行: firebase emulators:exec --only firestore --project demo-reward-claim-test "node scripts/test-reward-claim-emu.mjs"
import { createRequire } from "node:module";
import path from "node:path";
import { fileURLToPath } from "node:url";

if (!process.env.FIRESTORE_EMULATOR_HOST) { console.error("FIRESTORE_EMULATOR_HOST がありません（emulators:exec で動かす）"); process.exit(2); }
process.env.GCLOUD_PROJECT ||= "demo-reward-claim-test";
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

await Promise.all([
  [ADMIN, { active: true, role: "admin", name: "管理者" }], [STAFF, { active: true, role: "staff", name: "職員" }],
  [OTHER, { active: true, role: "staff", name: "ほか職員" }], [TRIAGE, { active: true, role: "staff", name: "振り分け太郎" }],
  [VIEWER, { active: true, role: "viewer", name: "閲覧" }], [TRAINEE, { active: true, role: "trainee", name: "練習生" }],
  [WH, { active: true, role: "warehouse", name: "倉庫" }],
].map(([e, d]) => db.collection("users").doc(e).set(d)));

const putCase = (id, num, extra = {}) => db.collection("cases").doc(id).set({ caseNumber: num, officeName: `事業所${num}`, serviceType: "訪問介護", assignedUserId: STAFF, assignedUserName: "職員", ...extra });
const putPerf = (id, performance) => db.collection("supportChecklists").doc(id).set({ performance });
const putShip = (id, caseId, invoicedAt) => db.collection("shipments").doc(id).set({ caseId, status: "invoiced", invoicedAt, soNumber: `SH-${id}` });
const solo = (u, n) => ({ date: "2026-11-05", performerId: u, performerName: n, mode: "solo" });
for (const [id, n, u, nm] of [["c1", 101, STAFF, "職員"], ["c2", 102, OTHER, "ほか職員"], ["c4", 104, STAFF, "職員"], ["c5", 105, STAFF, "職員"]]) { await putCase(id, n); await putPerf(id, solo(u, nm)); await putShip("s" + id, id, "2026-11-10"); }
await putCase("c3", 103); await putPerf("c3", solo(STAFF, "職員")); // 請求書なし
const key = (c, u, s = "support") => `${c}__${u}__${s}`;
const list = async (who) => { const r = await call("getRewardClaims", who, {}); return r.ok ? { ...r.r, by: Object.fromEntries(r.r.rows.map((x) => [x.key, x])) } : r; };
const mark = (who, items, month = "2026-12") => call("markRewardClaimed", who, { items, month });
const count = async () => (await db.collection("rewardClaims").get()).size;

section("見える範囲");
let l = await list(ADMIN);
check("管理者は全員分", l.scope === "all" && l.by[key("c1", STAFF)].state === "unclaimed" && l.by[key("c2", OTHER)].state === "unclaimed" && l.by[key("c3", STAFF)].state === "waiting", JSON.stringify(l).slice(0, 300));
l = await list(STAFF);
check("スタッフは自分の分だけ（ほかの人のメール・名前が入らない）", l.scope === "self" && l.rows.length === 4 && !JSON.stringify(l).includes(OTHER) && !JSON.stringify(l).includes("ほか職員"), JSON.stringify(l).slice(0, 300));
l = await list(VIEWER); check("閲覧のみは請求できない印", l.ok && l.canClaim === false);
for (const w of [TRAINEE, NOUSER, WH]) { const r = await call("getRewardClaims", w, {}); check(`${w} は呼べない`, !r.ok && r.code === "permission-denied"); }

section("請求済みにする・ロック");
let r = await mark(STAFF, [key("c2", OTHER)]); check("スタッフはほかの人の分を請求できない", !r.ok && r.code === "permission-denied" && (await count()) === 0, JSON.stringify(r));
r = await mark(VIEWER, [key("c1", STAFF)]); check("閲覧のみは請求できない", !r.ok && r.code === "permission-denied");
r = await mark(STAFF, [key("c1", STAFF), key("c3", STAFF)]); check("請求書がない件が混ざると、1件も書かない", !r.ok && r.code === "failed-precondition" && (await count()) === 0, JSON.stringify(r));
for (const bad of [[[], "2026-12"], [[key("c1", STAFF)], "2026-13"], [[key("c1", STAFF)], "2999-01"], [[{}], "2026-12"], [Array(101).fill("x"), "2026-12"]]) { r = await mark(STAFF, ...bad); check(`形の検査 ${JSON.stringify(bad).slice(0, 40)}`, !r.ok && ["invalid-argument", "failed-precondition"].includes(r.code) && (await count()) === 0); }
r = await call("markRewardClaimed", STAFF, { items: [key("c1", STAFF)], month: "2026-12", amount: 999999 });
let doc1 = await get(db.collection("rewardClaims").doc(key("c1", STAFF)));
check("請求済みになる・金額はサーバーの額（15,000）", r.ok && r.r.total === 15000 && doc1.amount === 15000 && doc1.month === "2026-12" && doc1.claimedBy === STAFF, JSON.stringify(r));
r = await mark(STAFF, [key("c1", STAFF)], "2026-11"); check("同じ件はもう一度請求できない（月を変えても）", !r.ok && r.code === "failed-precondition" && (await count()) === 1, JSON.stringify(r));
const two = await Promise.all([mark(STAFF, [key("c4", STAFF)]), mark(ADMIN, [key("c4", STAFF)])]);
check("同時に押しても1件だけ", two.filter((x) => x.ok).length === 1 && (await count()) === 2, JSON.stringify(two));
await putPerf("c1", solo(OTHER, "ほか職員"));
l = await list(ADMIN); check("請求のあとで実施者が変わっても請求は残り、両方に印が付く", l.by[key("c1", STAFF)].state === "noline" && l.by[key("c1", OTHER)].conflict === true, JSON.stringify(l.rows).slice(0, 400));
r = await mark(OTHER, [key("c1", OTHER)]); check("別の人が請求済みの案件は、本人は請求できない", !r.ok && r.code === "failed-precondition" && /管理者/.test(r.msg), JSON.stringify(r));
await putPerf("c1", solo(STAFF, "職員"));

section("取り消し");
r = await call("cancelRewardClaim", STAFF, { claimId: key("c1", STAFF), reason: "x" }); check("スタッフは自分の請求も取り消せない", !r.ok && r.code === "permission-denied" && (await count()) === 2);
r = await call("cancelRewardClaim", ADMIN, { claimId: key("c1", STAFF), reason: " " }); check("理由が要る", !r.ok && r.code === "invalid-argument");
r = await call("cancelRewardClaim", ADMIN, { claimId: key("c1", STAFF), reason: "月の間違い" });
let h = (await db.collection("rewardClaimHistory").get()).docs.map((d) => d.data());
check("管理者は取り消せる・元の記録と理由が残る", r.ok && (await count()) === 1 && h.length === 1 && h[0].previous.amount === 15000 && h[0].reason === "月の間違い" && h[0].canceledBy === ADMIN);
r = await mark(STAFF, [key("c1", STAFF)], "2026-11"); check("取り消したあとは請求し直せる", r.ok, JSON.stringify(r));

section("月の締め");
r = await call("closeRewardMonth", ADMIN, { month: "2026-11" });
const cl = await get(db.collection("rewardClosings").doc("2026-11"));
check("締めに、その月の請求数・金額・人ごとが入る", r.ok && r.r.claims.count === 1 && cl.claims.count === 1 && cl.claims.total === 15000 && cl.claims.people[0].userId === STAFF, JSON.stringify(cl && cl.claims));
r = await mark(STAFF, [key("c5", STAFF)], "2026-11"); check("締めた月には請求を足せない", !r.ok && r.code === "failed-precondition" && /締めて/.test(r.msg) && (await count()) === 2);
r = await call("cancelRewardClaim", ADMIN, { claimId: key("c1", STAFF), reason: "x" }); check("締めた月の請求は、管理者でも取り消せない", !r.ok && r.code === "failed-precondition" && (await count()) === 2);
r = await mark(STAFF, [key("c5", STAFF)], "2026-12"); check("締めていない月には請求できる", r.ok, JSON.stringify(r));
r = await call("reopenRewardMonth", ADMIN, { month: "2026-11", reason: "直す" });
h = (await db.collection("rewardClosings").doc("2026-11").collection("history").get()).docs.map((d) => d.data());
check("締めを外した履歴に、請求数も残る", r.ok && h[0].previous.claims.count === 1);

section("支払い済み");
// いまの請求: 11月＝c1（職員）、12月＝c4・c5（職員）。12月に ほか職員 の c2 を足す
r = await mark(OTHER, [key("c2", OTHER)]); check("準備: ほか職員の12月分", r.ok, JSON.stringify(r));
const claimDoc = (c, u) => get(db.collection("rewardClaims").doc(key(c, u)));
const today = new Date(Date.now() + 9 * 3600e3).toISOString().slice(0, 10);
const paid = (who, x = {}) => call("markRewardPaid", who, { month: "2026-12", paidDate: today, claimIds: [key("c2", OTHER), key("c4", STAFF), key("c5", STAFF)], total: 45000, ...x });
const paidN = async () => (await db.collection("rewardClaims").get()).docs.filter((d) => d.data().paidDate).length;
for (const w of [STAFF, VIEWER, TRAINEE, NOUSER]) { r = await paid(w); check(`${w} は支払い済みにできない`, !r.ok && r.code === "permission-denied" && (await paidN()) === 0, JSON.stringify(r)); }
for (const bad of [{ month: "2026-13" }, { paidDate: "" }, { paidDate: "2026-02-31" }, { paidDate: "2999-01-01" }, { paidDate: "2026-11-30" }, { paidDate: 20261225 }]) { r = await paid(ADMIN, bad); check(`形の検査 ${JSON.stringify(bad)}`, !r.ok && ["invalid-argument", "failed-precondition"].includes(r.code) && (await paidN()) === 0, JSON.stringify(r)); }
for (const bad of [{ total: 30000 }, { claimIds: [key("c2", OTHER), key("c4", STAFF), key("zz", STAFF)] }, { claimIds: [key("c2", OTHER), key("c4", STAFF), key("c1", STAFF)] }]) { r = await paid(ADMIN, bad); check(`画面の件・金額と違えば（無い件・別の月の件）1件も書かない ${JSON.stringify(bad)}`, !r.ok && r.code === "aborted" && (await paidN()) === 0, JSON.stringify(r)); }
r = await paid(ADMIN, { claimIds: [key("c2", OTHER)], total: 15000 }); check("1人だけ支払い済みにできる", r.ok && (await paidN()) === 1 && (await claimDoc("c2", OTHER)).paidDate === today, JSON.stringify(r));
l = await list(STAFF); check("本人の画面に、ほかの人の支払いは届かない", l.rows.every((x) => x.claims.every((c) => !c.paidDate)) && !JSON.stringify(l).includes(OTHER));
r = await paid(ADMIN); check("もう支払い済みの件が混ざっていれば、1件も書かない", !r.ok && r.code === "aborted" && (await paidN()) === 1);
r = await paid(ADMIN, { claimIds: [key("c4", STAFF), key("c5", STAFF)], total: 30000 }); check("残りの全員を支払い済みにできる（金額・請求した月は変わらない）", r.ok && r.r.count === 2 && (await paidN()) === 3 && (await claimDoc("c4", STAFF)).amount === 15000 && (await claimDoc("c4", STAFF)).month === "2026-12", JSON.stringify(r));
check("ほかの月（11月）には付かない", !(await claimDoc("c1", STAFF)).paidDate);
l = await list(STAFF); check("本人の画面に、自分の支払った日が届く", l.by[key("c4", STAFF)].claims[0].paidDate === today);
for (const claimIds of [[], undefined, [1]]) { r = await paid(ADMIN, { claimIds, total: 0 }); check("対象の件が無ければ止める", !r.ok && r.code === "invalid-argument"); }
r = await call("cancelRewardClaim", ADMIN, { claimId: key("c4", STAFF), reason: "x" }); check("支払い済みの請求は取り消せない", !r.ok && /支払い済み/.test(r.msg) && !!(await claimDoc("c4", STAFF)), JSON.stringify(r));
const undo = (who, x = {}) => call("undoRewardPaid", who, { month: "2026-12", claimIds: [key("c4", STAFF), key("c5", STAFF)], total: 30000, reason: "日付の間違い", ...x });
r = await undo(STAFF); check("スタッフは支払いを取り消せない", !r.ok && r.code === "permission-denied");
r = await undo(ADMIN, { reason: " " }); check("支払いの取り消しは理由が要る", !r.ok && r.code === "invalid-argument");
r = await undo(ADMIN); h = (await db.collection("rewardClaimHistory").where("kind", "==", "paid-undo").get()).docs.map((d) => d.data());
check("取り消すと支払い待ちに戻り、前の日付と理由が残る", r.ok && (await paidN()) === 1 && !("paidDate" in (await claimDoc("c4", STAFF))) && h.length === 1 && h[0].previous.length === 2 && h[0].previous[0].paidDate === today && h[0].reason === "日付の間違い", JSON.stringify(r));
await call("closeRewardMonth", ADMIN, { month: "2026-11" });
r = await paid(ADMIN, { month: "2026-11", claimIds: [key("c1", STAFF)], total: 15000 }); check("締めた月にも、支払い済みは付けられる", r.ok && (await claimDoc("c1", STAFF)).paidDate === today, JSON.stringify(r));
check("メール・Chat は外へ出ていない", outbound === 0);

console.log(results.join("\n"));
console.log(`\n合計: ${pass}/${pass + fail} 合格`);
process.exit(fail ? 1 : 0);
