// 同じ法人の事業所の見積もりをまとめて作る（staffCreateQuoteGroup・2026-12-13 U9b）と、
// 改版（reviseQuote）・1件ずつ作る（staffCreateQuote）がまとめの印を引き継ぐことを、Firestore エミュレータに対して実際に動かして確かめる。
// 進め方は scripts/test-quote-group-join-emu.mjs と同じ（.run() で直接呼ぶ・demo- プロジェクト）。
//
//   A. 3事業所を1つのまとめとして作る: 同じ groupId・size 3・index 0〜2・金額は staffCreateQuote の同じ入力と同じ・旧版は superseded・見積番号は引き継ぎ／新規・案件の更新・対応記録・メールは出ない・戻り値
//   B. 全部できるか1件も作らないか: 1件でも不正（プラン・台数・申し込み済み・別の法人・別のまとめ・対象外・案件なし）なら何も書かれず、見積番号の連番も進まない
//   C. 権限（閲覧のみ・練習生・未登録・@tadakayo.jp 以外）・入力の形（2件未満・重複・base が含まれない・20件超・0台/伴走なしは不可）
//   D. 基準がすでにまとめに入っている: 同じ groupId のまま新しい事業所を足す・既存の事業所は並びを守り、作り直さない分は groupSize だけ更新
//   E. 改版（reviseQuote）・1件ずつ作る（staffCreateQuote）が groupId・groupIndex・groupSize を新しい版へ引き継ぎ、承諾書の判定（checkAcceptGroup）が通り続ける
//
// 実行: firebase emulators:exec --only firestore --project demo-quote-group-create-test "node scripts/test-quote-group-create-emu.mjs"
//   （bash scripts/test-all.sh の2段目でも動く）
import { createRequire } from "node:module";
import path from "node:path";
import { fileURLToPath } from "node:url";

if (!process.env.FIRESTORE_EMULATOR_HOST) { console.error("FIRESTORE_EMULATOR_HOST がありません（emulators:exec で動かす）"); process.exit(2); }
process.env.GCLOUD_PROJECT ||= "demo-quote-group-create-test";
if (!/^demo-/.test(process.env.GCLOUD_PROJECT)) { console.error("demo- のプロジェクトだけで動かす"); process.exit(2); }
process.env.APPCHECK_ENFORCE = "false";
process.env.CHAT_WEBHOOK_URL = "";
let outbound = 0; // 外へ出ようとした通信（メール・Chat）の数。0 のままのはず
const realFetch = globalThis.fetch;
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
const Flow = require(path.join(FN_DIR, "accept-flow.js"));

let pass = 0, fail = 0;
const results = [];
function check(label, cond, detail = "") {
  if (cond) { pass++; results.push(`  PASS ${label}`); }
  else { fail++; results.push(`  FAIL ${label} ${detail}`); }
}
function section(t) { results.push(`\n## ${t}`); console.error(`... ${t}`); }

const STAFF = "staff@tadakayo.jp", ADMIN = "admin@tadakayo.jp", VIEWER = "viewer@tadakayo.jp", TRAINEE = "trainee@tadakayo.jp", NOUSER = "nouser@tadakayo.jp";
async function call(name, email, data) {
  try {
    const r = await fns[name].run({ auth: { uid: "uid-" + email, token: { email, name: email } }, data, rawRequest: {} });
    return { ok: true, r };
  } catch (e) { return { ok: false, code: e.code, msg: e.message }; }
}
const get = async (ref) => { const s = await ref.get(); return s.exists ? s.data() : null; };
const cd = (id) => db.collection("cases").doc(id);
const qd = (id) => db.collection("quotes").doc(id);
const quotesOf = async (caseId) => (await db.collection("quotes").where("caseId", "==", caseId).get()).docs.map((d) => ({ id: d.id, ...d.data() })).sort((a, b) => a.version - b.version);
const actsOf = async (caseId) => (await db.collection("activities").where("caseId", "==", caseId).get()).docs.map((d) => d.data());
const quoteCount = async () => (await db.collection("quotes").get()).size;
const YEAR = new Date().toLocaleDateString("sv-SE", { timeZone: "Asia/Tokyo" }).slice(0, 4);
const counter = async () => { const d = await get(db.collection("_counters").doc(`quotes_${YEAR}`)); return d ? d.value : 0; };
const FUTURE = TS.fromMillis(Date.now() + 20 * 86400000);
const CORP = "株式会社クリエイト";
async function seedCase(id, o = {}, qo = {}) { // 案件のみ（qo が null なら見積もり無し）。見積もりがあるときは q-<id>・v1
  await cd(id).set({ status: 1, caseNumber: Number(id.replace(/\D/g, "")) || 1, officeName: `事業所${id}`, corpName: CORP, contactEmail: "", updatedAt: TS.fromMillis(1000), serviceType: "訪問介護", ...o });
  if (qo === null) return;
  await cd(id).update({ latestQuoteId: `q-${id}` });
  await qd(`q-${id}`).set({ caseId: id, estNo: `EST-OLD-${id}`, version: 1, status: "issued", plan: "houmon", amounts: { totalIncl: 64000, grantAmt: 64000, selfPay: 0 },
    validUntil: FUTURE, createdVia: "staff", accessToken: "t".repeat(32), mailedAt: null, officeName: `事業所${id}`, corpName: CORP, ...qo });
}
const E = (caseId, o = {}) => ({ caseId, plan: "houmon", btQty: 1, usbQty: 0, btExtra: 0, usbExtra: 0, usbConnector: null, note: "", ...o });
const create = (base, entries, who = STAFF) => call("staffCreateQuoteGroup", who, { baseCaseId: base, entries });
const single = (caseId, o = {}, who = STAFF) => call("staffCreateQuote", who, { caseId, plan: "houmon", btQty: 1, usbQty: 0, btExtra: 0, usbExtra: 0, ...o });

await Promise.all([
  [STAFF, { active: true, role: "staff", name: "職員" }], [ADMIN, { active: true, role: "admin", name: "管理" }],
  [VIEWER, { active: true, role: "viewer", name: "閲覧" }], [TRAINEE, { active: true, role: "trainee", name: "練習" }],
].map(([e, d]) => db.collection("users").doc(e).set(d)));

// ---------- A ----------
section("A. 3事業所を1つのまとめとして作る");
await seedCase("a1", {}, null);                       // 見積もりなし・新規案件（status 1）
await seedCase("a2", { corpName: "　株式会社クリエイト " }, null); // 法人名の前後の空白の違いは同じ法人
await seedCase("a3");                                 // 発行中の見積もり v1 がある（新しい版が v2・旧版は superseded・番号は引き継ぐ）
const nBefore = await quoteCount(), cBefore = await counter();
let r = await create("a1", [
  E("a1", { plan: "houmon", btQty: 2, usbQty: 1, btExtra: 1, usbConnector: "C", note: "電話で相談" }),
  E("a2", { plan: "kyojyu", btQty: 1, usbQty: 1 }),
  E("a3", { plan: "other", btQty: 1 }),
]);
check("作れる（ok・size 3・groupId・3件の結果）", r.ok && r.r.ok && r.r.size === 3 && !!r.r.groupId && r.r.quotes.length === 3, JSON.stringify(r).slice(0, 400));
const gA = r.ok ? r.r.groupId : "";
const qa = await Promise.all(["a1", "a2", "a3"].map(async (id) => (await quotesOf(id)).at(-1)));
check("3件とも同じ groupId・size 3・index は 0,1,2（渡した順）", qa.every((q) => q.groupId === gA && q.groupSize === 3) && qa.map((q) => q.groupIndex).join() === "0,1,2", JSON.stringify(qa.map((q) => [q.groupId, q.groupIndex, q.groupSize])));
check("案件の quoteGroupId が3件に付き、latestQuoteId が新しい版・案件の合計金額が入る", (await Promise.all(["a1", "a2", "a3"].map((id) => get(cd(id))))).every((k, i) => k.quoteGroupId === gA && k.latestQuoteId === qa[i].id && k.totalAmount === qa[i].amounts.totalIncl));
// 金額は staffCreateQuote（1件ずつ）と同じ入力で同じ
await seedCase("s1", {}, null); await seedCase("s2", {}, null); await seedCase("s3", {}, null);
const s1 = await single("s1", { plan: "houmon", btQty: 2, usbQty: 1, btExtra: 1, usbConnector: "C", note: "電話で相談" });
const s2 = await single("s2", { plan: "kyojyu", btQty: 1, usbQty: 1 });
const s3 = await single("s3", { plan: "other", btQty: 1 });
const sq = await Promise.all(["s1", "s2", "s3"].map(async (id) => (await quotesOf(id)).at(-1)));
const same = (a, b) => JSON.stringify(a.amounts) === JSON.stringify(b.amounts) && JSON.stringify(a.items) === JSON.stringify(b.items) && a.plan === b.plan && a.planLabel === b.planLabel && a.note === b.note && a.status === b.status && a.createdVia === b.createdVia;
check("金額・明細・プラン・メモ・状態が、同じ入力の staffCreateQuote（1件ずつ）と同じ", s1.ok && s2.ok && s3.ok && [0, 1, 2].every((i) => same(qa[i], sq[i])), JSON.stringify([qa[0].amounts, sq[0].amounts]));
const ca = await Promise.all(["a1", "a3"].map((id) => get(cd(id)))), cs = await Promise.all(["s1", "s3"].map((id) => get(cd(id))));
const pick = (k) => ({ subsidyPlan: k.subsidyPlan, cardReaders: k.cardReaders, subsidyCategory: k.subsidyCategory, expectedSubsidyAmount: k.expectedSubsidyAmount, totalAmount: k.totalAmount, specialDiscount: k.specialDiscount, selfPay: k.selfPay, status: k.status });
check("案件の更新項目（プラン・カードリーダー・金額・状態）も 1件ずつ作る道と同じ（新規案件は確認中へ）", JSON.stringify(pick(ca[0])) === JSON.stringify(pick(cs[0])) && JSON.stringify(pick(ca[1])) === JSON.stringify(pick(cs[1])) && ca[0].status === 2, JSON.stringify([pick(ca[0]), pick(cs[0])]));
const q3 = await quotesOf("a3");
check("a3: 旧版 v1 は superseded・新しい版は v2・見積番号を引き継ぐ・supersedes が旧版", q3.length === 2 && q3[0].status === "superseded" && q3[1].version === 2 && q3[1].estNo === "EST-OLD-a3" && q3[1].supersedes === "q-a3" && q3[1].status === "issued");
const e1 = qa[0].estNo, e2 = qa[1].estNo;
check("見積番号: 版の無い2件は新規採番（EST-年-連番・別々・続き番号）", /^EST-\d{4}-\d{4}$/.test(e1) && /^EST-\d{4}-\d{4}$/.test(e2) && Number(e2.slice(-4)) === Number(e1.slice(-4)) + 1 && Number(e1.slice(-4)) === cBefore + 1, `${e1} ${e2} ${cBefore}`);
check("対応記録は1件ずつ（memo・ほかの事業所の名前・メールは送っていない旨・メモ）", (await Promise.all(["a1", "a2", "a3"].map(actsOf))).every((a) => a.filter((x) => /見積もりを作成/.test(x.subject)).length === 1)
  && (await actsOf("a1")).some((x) => x.type === "memo" && /まとめ見積もり（同じ法人の 3 事業所）/.test(x.body) && /事業所a2/.test(x.body) && /メールは送っていません/.test(x.body) && /メモ: 電話で相談/.test(x.body)));
check("戻り値: quotes に caseId・quoteId・estNo・version・totalIncl", r.r.quotes.every((x, i) => x.caseId === ["a1", "a2", "a3"][i] && x.quoteId === qa[i].id && x.estNo === qa[i].estNo && x.version === qa[i].version) && r.r.quotes[2].version === 2);
check("メール・Chat は外へ出ていない（sendMail を付けても送らない）", outbound === 0, `outbound=${outbound}`);
await seedCase("a4", {}, null); await seedCase("a5", {}, null);
r = await call("staffCreateQuoteGroup", STAFF, { baseCaseId: "a4", entries: [{ ...E("a4"), sendMail: true }, { ...E("a5"), sendMail: true }] });
check("sendMail を付けても送らない", r.ok && outbound === 0 && (await quotesOf("a4")).at(-1).mailedAt === null && !("noticeMailedAt" in (await quotesOf("a4")).at(-1)));
const nA = await counter();
check("連番は作った分だけ進んでいる（a1・a2・a4・a5＋単体 s1〜s3 の7件）", nA === cBefore + 7, `${nA - cBefore}`);

// ---------- B ----------
section("B. 全部できるか、1件も作らないか");
await seedCase("b0", {}, null); await seedCase("b1", {}, null);
await seedCase("b-acc", {}, { status: "accepted" });
await seedCase("b-corp", { corpName: "別の会社" }, null);
await seedCase("b-grp", { quoteGroupId: "OTHER" }, { groupId: "OTHER", groupIndex: 0, groupSize: 2 });
await seedCase("b-arc", { archived: true }, null);
const nB = await quoteCount(), cB = await counter();
const untouched = async () => (await quoteCount()) === nB && (await counter()) === cB && (await get(cd("b0"))).latestQuoteId === undefined && (await get(cd("b1"))).quoteGroupId === undefined && (await actsOf("b0")).length === 0 && (await actsOf("b1")).length === 0;
for (const [label, entries, re, code] of [
  ["申し込み済みの案件", [E("b0"), E("b1"), E("b-acc")], /申し込み済み/, "failed-precondition"],
  ["別の法人", [E("b0"), E("b1"), E("b-corp")], /法人名が違います/, "failed-precondition"],
  ["別のまとめに入っている案件", [E("b0"), E("b1"), E("b-grp")], /別のまとめ/, "failed-precondition"],
  ["対象外（アーカイブ）の案件", [E("b0"), E("b1"), E("b-arc")], /対象外/, "failed-precondition"],
  ["存在しない案件", [E("b0"), E("b1"), E("nonexistent")], /見つかりません/, "not-found"],
  ["プランが不正", [E("b0"), E("b1", { plan: "zzz" })], /プランの指定が不正/, "invalid-argument"],
  ["補助対象が0台", [E("b0"), E("b1", { btQty: 0, usbQty: 0 })], null, "invalid-argument"],
  ["プランの上限を超える台数", [E("b0"), E("b1", { plan: "other", btQty: 2 })], null, "invalid-argument"],
]) {
  r = await create("b0", entries);
  check(`拒否（${label}）・何も書かれず、連番も進まない`, !r.ok && r.code === code && (!re || re.test(r.msg)) && await untouched(), JSON.stringify(r));
}
r = await create("b0", [E("b0"), E("b1", { plan: "zzz" })]);
check("入力の誤りは「どの事業所か」を添えて知らせる", !r.ok && /事業所b1/.test(r.msg), JSON.stringify(r));
check("基準の案件が申し込み済みなら拒否", await (async () => { r = await create("b-acc", [E("b-acc"), E("b0")]); return !r.ok && /申し込み済み/.test(r.msg) && await untouched(); })(), JSON.stringify(r));

// ---------- C ----------
section("C. 権限・入力の形");
await seedCase("c1", {}, null); await seedCase("c2", {}, null);
const nC = await quoteCount();
for (const [who, label] of [[VIEWER, "閲覧のみ"], [TRAINEE, "練習生"], [NOUSER, "未登録"]]) {
  r = await create("c1", [E("c1"), E("c2")], who);
  check(`${label}は作れない（permission-denied・何も書かない）`, !r.ok && r.code === "permission-denied" && (await quoteCount()) === nC, JSON.stringify(r));
}
r = await call("staffCreateQuoteGroup", "someone@example.com", { baseCaseId: "c1", entries: [E("c1"), E("c2")] });
check("@tadakayo.jp 以外は作れない", !r.ok && r.code === "permission-denied");
for (const [label, data, re] of [
  ["baseCaseId なし", { baseCaseId: "", entries: [E("c1"), E("c2")] }, /baseCaseId/],
  ["1事業所だけ", { baseCaseId: "c1", entries: [E("c1")] }, /2つ以上/],
  ["entries が配列でない", { baseCaseId: "c1", entries: "x" }, /2つ以上/],
  ["同じ事業所が2回", { baseCaseId: "c1", entries: [E("c1"), E("c1")] }, /2回/],
  ["基準の案件が含まれない", { baseCaseId: "c1", entries: [E("c2"), E("c-x")] }, /含めて/],
  ["caseId が文字列でない", { baseCaseId: "c1", entries: [E("c1"), { caseId: 5 }] }, /caseId/],
  ["0台（事業所が購入）は不可", { baseCaseId: "c1", entries: [E("c1"), { ...E("c2"), ownReader: true, ownReaderIncl: 11800 }] }, /0台/],
  ["伴走支援費なしは不可", { baseCaseId: "c1", entries: [E("c1"), { ...E("c2"), noAccompany: true }] }, /伴走支援費なし/],
]) {
  r = await call("staffCreateQuoteGroup", STAFF, data);
  check(`入力の形: ${label} → invalid-argument`, !r.ok && r.code === "invalid-argument" && re.test(r.msg), JSON.stringify(r));
}
for (let i = 0; i < 21; i++) await seedCase(`m${i}`, {}, null);
r = await create("m0", Array.from({ length: 21 }, (_, i) => E(`m${i}`)));
check("21事業所は拒否（20事業所まで）", !r.ok && /20事業所まで/.test(r.msg), JSON.stringify(r));
r = await create("m0", Array.from({ length: 20 }, (_, i) => E(`m${i}`)));
check("ちょうど20事業所は作れる（20件の版・index 0〜19・連番は20進む）", r.ok && r.r.size === 20 && (await Promise.all(Array.from({ length: 20 }, (_, i) => quotesOf(`m${i}`)))).every((l, i) => l.at(-1).groupIndex === i && l.at(-1).groupSize === 20), JSON.stringify(r).slice(0, 200));
r = await create(ADMIN === "" ? "c1" : "c1", [E("c1"), E("c2")], ADMIN);
check("管理者も作れる", r.ok && r.r.size === 2, JSON.stringify(r));

// ---------- D ----------
section("D. 基準がすでにまとめに入っている");
await seedCase("d1", {}, { groupId: "G1", groupIndex: 0, groupSize: 3, createdVia: "web" }); await cd("d1").update({ quoteGroupId: "G1" });
await seedCase("d2", {}, { groupId: "G1", groupIndex: 1, groupSize: 3, createdVia: "web" }); await cd("d2").update({ quoteGroupId: "G1" });
await seedCase("d3", {}, { groupId: "G1", groupIndex: 2, groupSize: 3, createdVia: "web" }); await cd("d3").update({ quoteGroupId: "G1" });
await seedCase("d4", {}, null); await seedCase("d5", {}, null);
r = await create("d1", [E("d1", { btQty: 2 }), E("d2"), E("d4"), E("d5")]);
check("同じ groupId（G1）のまま・size 5", r.ok && r.r.groupId === "G1" && r.r.size === 5, JSON.stringify(r));
const dq = await Promise.all(["d1", "d2", "d3", "d4", "d5"].map(async (id) => (await quotesOf(id)).at(-1)));
check("作り直した d1・d2 は同じ位置（0・1）・新しい d4・d5 は3・4・今回作らない d3 は位置2のまま・全員 groupSize 5・groupId G1", dq.map((q) => q.groupIndex).join() === "0,1,2,3,4" && dq.every((q) => q.groupSize === 5 && q.groupId === "G1"), JSON.stringify(dq.map((q) => [q.groupIndex, q.groupSize])));
check("d3 は版も金額もそのまま（v1・見積番号・発行中）・対応記録も増えない", (await quotesOf("d3")).length === 1 && dq[2].version === 1 && dq[2].estNo === "EST-OLD-d3" && (await actsOf("d3")).length === 0);
check("d1・d2 の旧版は superseded・新しい版は v2", (await quotesOf("d1")).map((q) => q.status).join() === "superseded,issued" && dq[0].version === 2 && dq[1].version === 2);
check("案件の quoteGroupId は全員 G1", (await Promise.all(["d1", "d2", "d3", "d4", "d5"].map((id) => get(cd(id))))).every((k) => k.quoteGroupId === "G1"));
// 既存のまとめに申し込み済みの事業所がある → 作れない
await seedCase("x1", {}, { groupId: "X1", groupIndex: 0, groupSize: 2 }); await cd("x1").update({ quoteGroupId: "X1" });
await seedCase("x2", {}, { groupId: "X1", groupIndex: 1, groupSize: 2, status: "accepted" }); await cd("x2").update({ quoteGroupId: "X1" });
await seedCase("x3", {}, null);
const nD = await quoteCount();
r = await create("x1", [E("x1"), E("x3")]);
check("既存のまとめに申し込み済みの事業所があれば作れない・何も書かない", !r.ok && /申し込み済みの事業所/.test(r.msg) && (await quoteCount()) === nD, JSON.stringify(r));
for (let i = 1; i <= 16; i++) await seedCase(`n${i}`, {}, null);
r = await create("d1", Array.from({ length: 17 }, (_, i) => E(i === 0 ? "d1" : `n${i}`)));
check("既存のまとめ（5事業所）に16事業所を足して21事業所になる作り方は拒否", !r.ok && /20事業所まで/.test(r.msg), JSON.stringify(r));

// ---------- E ----------
section("E. 改版・1件ずつ作る道が、まとめの印を新しい版へ引き継ぐ");
await seedCase("r1", {}, null); await seedCase("r2", {}, null);
r = await create("r1", [E("r1"), E("r2", { btQty: 2 })]);
const gR = r.r.groupId;
const rq2 = (await quotesOf("r2")).at(-1);
const rv = await call("reviseQuote", STAFF, { quoteId: rq2.id, plan: "houmon", btQty: 1, usbQty: 0, btExtra: 0, usbExtra: 0, reason: "台数の調整", sendMail: false });
const rq2b = (await quotesOf("r2")).at(-1);
check("reviseQuote: 新しい版（v2）に groupId・groupIndex・groupSize が残り、案件の quoteGroupId もそのまま", rv.ok && rq2b.version === 2 && rq2b.groupId === gR && rq2b.groupIndex === 1 && rq2b.groupSize === 2 && (await get(cd("r2"))).quoteGroupId === gR, JSON.stringify([rv, rq2b.groupId, rq2b.groupIndex, rq2b.groupSize]));
const rqs = await Promise.all(["r1", "r2"].map(async (id) => ({ id: (await quotesOf(id)).at(-1).id, ...(await quotesOf(id)).at(-1) })));
const ag = Flow.checkAcceptGroup(rqs, rqs.map((x) => x.id));
check("改版したあとも、まとめの承諾書の判定（checkAcceptGroup）が通る", ag.ok === true && ag.groupId === gR, JSON.stringify(ag));
// 案件の quoteGroupId だけがあり、前の版に groupId が無い（古い改版が落とした旧データ）→ まとめに戻さない（2026-12-13 レビュー指摘3）
await seedCase("r3", { quoteGroupId: "LEGACY" }, {});
const rv3 = await call("reviseQuote", STAFF, { quoteId: "q-r3", plan: "houmon", btQty: 2, usbQty: 0, btExtra: 0, usbExtra: 0, reason: "調整", sendMail: false });
const rq3 = (await quotesOf("r3")).at(-1);
check("reviseQuote: 案件にだけ quoteGroupId があり前の版に groupId が無い案件は、新しい版に groupId を足さない（勝手にまとめに戻さない）", rv3.ok && rq3.version === 2 && !("groupId" in rq3) && !("groupIndex" in rq3) && !("groupSize" in rq3), JSON.stringify(rq3));
check("reviseQuote: その案件の quoteGroupId は消えない（今までどおり）", (await get(cd("r3"))).quoteGroupId === "LEGACY");
// 同じく staffCreateQuote（1件ずつ作る）も、欠けた案件を戻さない
await seedCase("r6", { quoteGroupId: "LEGACY2" }, {});
const r6 = await single("r6", { btQty: 2, plan: "houmon" });
const rq6 = (await quotesOf("r6")).at(-1);
check("staffCreateQuote: 前の版に groupId が無い案件は、新しい版に groupId を足さない", r6.ok && rq6.version === 2 && !("groupId" in rq6) && (await get(cd("r6"))).quoteGroupId === "LEGACY2", JSON.stringify(rq6.groupId));
// 案件の quoteGroupId と前の版の groupId が別のまとめ → 何も写さない
await seedCase("r7", { quoteGroupId: "CASE-SIDE" }, { groupId: "OTHER-SIDE", groupIndex: 1, groupSize: 3 });
await call("reviseQuote", STAFF, { quoteId: "q-r7", plan: "houmon", btQty: 2, usbQty: 0, btExtra: 0, usbExtra: 0, reason: "調整", sendMail: false });
const rq7 = (await quotesOf("r7")).at(-1);
check("reviseQuote: 案件と前の版のまとめが食い違うときも、何も写さない", rq7.version === 2 && !("groupId" in rq7) && !("groupIndex" in rq7), JSON.stringify(rq7.groupId));
// まとめに入っていない案件には何も足さない
await seedCase("r4", {}, {});
await call("reviseQuote", STAFF, { quoteId: "q-r4", plan: "houmon", btQty: 2, usbQty: 0, btExtra: 0, usbExtra: 0, reason: "調整", sendMail: false });
const rq4 = (await quotesOf("r4")).at(-1);
check("reviseQuote: まとめに入っていない案件の新しい版には groupId を足さない", rq4.version === 2 && !("groupId" in rq4) && !("quoteGroupId" in (await get(cd("r4")))));
// staffCreateQuote（1件ずつ作る）: まとめに入っている案件の見積もりを作り直すと、まとめに残る
r = await single("r1", { btQty: 3, plan: "houmon" });
const rq1b = (await quotesOf("r1")).at(-1);
check("staffCreateQuote: 作り直した新しい版にも groupId・groupIndex・groupSize が残る", r.ok && rq1b.version === 2 && rq1b.groupId === gR && rq1b.groupIndex === 0 && rq1b.groupSize === 2 && (await get(cd("r1"))).quoteGroupId === gR, JSON.stringify([r, rq1b.groupId]));
const rqs2 = await Promise.all(["r1", "r2"].map(async (id) => ({ id: (await quotesOf(id)).at(-1).id, ...(await quotesOf(id)).at(-1) })));
check("1件ずつ作り直したあとも checkAcceptGroup が通る", Flow.checkAcceptGroup(rqs2, rqs2.map((x) => x.id)).ok === true);
// まとめに入っていない案件を1件ずつ作る道は今までどおり（groupId なし）
await seedCase("r5", {}, null); await single("r5");
check("staffCreateQuote: まとめに入っていない案件は今までどおり（groupId なし）", !("groupId" in (await quotesOf("r5")).at(-1)) && !("quoteGroupId" in (await get(cd("r5")))));
check("結線: Callable が index.js から出ている・メールは出ていない", typeof fns.staffCreateQuoteGroup === "function" && outbound === 0, `outbound=${outbound}`);

console.log(results.join("\n"));
console.log(`\n合計: ${pass}/${pass + fail} 合格`);
process.exit(fail ? 1 : 0);
