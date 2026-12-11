// 標準額より安い伴走支援費の出荷の見張り（2026-12-12 決定19・ズレ一覧 R3・CRM改良 2-1b）のテスト。
// 本体: functions/below-standard-watch.js（判定は functions/manual-support-fee.mjs＝正本 admin/js/manual-support-fee.js のコピー）、
//       functions/index.js の onShipmentBelowStandard（onDocumentWrittenWithAuthContext・shipments/{shipId}）。
//
// 止めない。管理者以外の職員が、任意の伴走支援費の行を標準額（助成区分の上限 − 先方購入費 − この出荷のカードリーダー代）より
// 安くして保存したら、記録（_belowStandardLog）を1件残し、管理者に Chat で1回知らせる。判定は画面の belowStandardCheck と同じ。
//
// 進め方は scripts/test-pm-discount-emu.mjs と同じ（Firestore エミュレータ・本番に繋がらない demo- プロジェクト）。
// トリガーのハンドラを .run(event) で直接呼ぶ（event の authType・authId・data.before/after・params を作って渡す）。
// Chat は外へ出さない: fetch を差し替えて PM の投稿先への送信を数える（送らない）。
//   A. 判定の純粋関数（findBelowStandard）が画面の belowStandardCheck と同じ答えを出す
//   B. スタッフが標準額より安く保存 → 記録1件・通知1回（中身: だれ・出荷・案件番号・入力額・標準額・先方購入費・メモ／利用者の情報なし）
//   C. 同じ書き込みの繰り返し（再配信・住所だけ直す保存）→ 記録も通知も増えない
//   D. 管理者・Functions（service_account）・標準額ちょうど・前から同じ額（unchanged）・伴走支援費の行なし・削除 → 何もしない
//   E. 先方購入費・カードリーダー代を引いた標準額・助成区分が出荷に無いときは案件の区分で決める
//   F. 書いた人のメールを Auth の uid から引く（ファクトリに差し替えの部品を渡して確かめる）・結線（index.js の export）
//
// 実行: firebase emulators:exec --only firestore --project demo-below-standard-test "node scripts/test-below-standard-emu.mjs"
//   （bash scripts/test-all.sh の2段目でも動く）
import { createRequire } from "node:module";
import path from "node:path";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

if (!process.env.FIRESTORE_EMULATOR_HOST) { console.error("FIRESTORE_EMULATOR_HOST がありません（emulators:exec で動かす）"); process.exit(2); }
process.env.GCLOUD_PROJECT ||= "demo-below-standard-test";
if (!process.env.GCLOUD_PROJECT.startsWith("demo-")) { console.error("demo- で始まるプロジェクトIDでだけ動かす"); process.exit(2); }
process.env.CHAT_WEBHOOK_URL = "";
const PM_HOOK = "https://chat.googleapis.com/v1/spaces/PMTEST/messages?key=k&token=t";
const posts = [];
const realFetch = globalThis.fetch;
globalThis.fetch = async (url, opts) => {
  const u = String(url);
  if (u.includes("127.0.0.1") || u.includes("localhost")) return realFetch(url, opts);
  if (u.startsWith("https://chat.googleapis.com/v1/spaces/PMTEST/")) { posts.push(JSON.parse(opts.body)); return new Response("{}", { status: 200 }); }
  return new Response("blocked in test", { status: 503 }); // 外へは出さない
};

const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const FN_DIR = path.join(REPO, "functions");
const require = createRequire(path.join(FN_DIR, "index.js"));
const fns = require(path.join(FN_DIR, "index.js"));
const admin = require("firebase-admin");
const db = admin.firestore();
const Pricing = require(path.join(FN_DIR, "estimate-pricing.js"));
const makeWatch = require(path.join(FN_DIR, "below-standard-watch.js"));
const MSF_FN = await import(path.join(FN_DIR, "manual-support-fee.mjs"));
const MSF_ADMIN = await import(path.join(REPO, "admin/js/manual-support-fee.js"));

let pass = 0, fail = 0;
const results = [];
function check(label, cond, detail = "") {
  if (cond) { pass++; results.push(`  PASS ${label}`); }
  else { fail++; results.push(`  FAIL ${label} ${detail}`); }
}
function section(t) { results.push(`\n## ${t}`); console.error(`... ${t}`); }

const STAFF = "staff@tadakayo.jp", ADMIN = "admin@tadakayo.jp";
const LIMIT = Pricing.PLANS.houmon.limit; // 64,000
const BT = Pricing.SKU.BT, BT_PRICE = Pricing.BT_PRICE;
const sd = (id) => db.collection("shipments").doc(id);
const logsOf = async (shipId) => (await db.collection("_belowStandardLog").where("shipmentId", "==", shipId).get()).docs.map((d) => ({ id: d.id, ...d.data() }));
const manual = (amount, o = {}) => ({ sku: "support-fee", name: "接続サポート等経費（伴走支援費）", qty: 1, unitPrice: amount, nonStock: true,
  manual: true, manualBy: STAFF, manualAt: "2026-12-12T00:00:00.000Z", ...o });
const ship = (o = {}) => ({ soNumber: "SH-T-1", shipType: "direct", status: "requested", officeName: "テスト事業所", caseId: "c-bs",
  subsidyCategory: "houmon", items: [manual(50000)], createdBy: "職員", ...o });

// 書き込みを1回して、その前後のスナップショットで event を作る（Firestore のトリガーが受け取る形）
async function write(shipId, data, { authType = "unknown", authId = STAFF } = {}) {
  const ref = sd(shipId);
  const before = await ref.get();
  if (data === null) await ref.delete(); else await ref.set(data);
  const after = await ref.get();
  return { id: `ev-${shipId}-${Date.now()}-${Math.random()}`, authType, authId, params: { shipId }, data: { before, after } };
}
const run = (ev) => fns.onShipmentBelowStandard.run(ev);

await db.collection("users").doc(STAFF).set({ active: true, role: "staff", name: "職員" });
await db.collection("users").doc(ADMIN).set({ active: true, role: "admin", name: "管理" });
await db.collection("appConfig").doc("settings").set({ pmChatWebhookUrl: PM_HOOK });
await db.collection("cases").doc("c-bs").set({ caseNumber: 501, subsidyCategory: "houmon", officeName: "テスト事業所",
  contactName: "担当 花子", insuredNumber: "1234567890" });

// ===================================================================
section("A. 判定の純粋関数（画面の belowStandardCheck と同じ）");
{
  check("コピー functions/manual-support-fee.mjs は正本と同じ関数を出す",
    Object.keys(MSF_FN).sort().join() === Object.keys(MSF_ADMIN).sort().join());
  const f = (after, before = null, planLimit = LIMIT) => makeWatch.findBelowStandard(MSF_FN, { before, after, planLimit });
  check("標準額より安い → 1件（入力額・標準額）", (() => { const r = f(ship()); return r.length === 1 && r[0].amount === 50000 && r[0].standard === LIMIT; })());
  check("標準額ちょうど → なし", f(ship({ items: [manual(LIMIT)] })).length === 0);
  check("伴走支援費の行が無い → なし", f(ship({ items: [{ sku: BT, qty: 1, unitPrice: BT_PRICE }] })).length === 0);
  check("自動の伴走支援費（manual なし）→ なし", f(ship({ items: [{ sku: "support-fee", qty: 1, unitPrice: 1000, nonStock: true }] })).length === 0);
  check("区分が分からない（planLimit なし）→ なし（画面と同じく標準額を決めない）", f(ship(), null, null).length === 0);
  check("前から同じ額・同じ先方購入費（unchanged）→ なし", f(ship(), ship()).length === 0);
  check("前と金額が違う → あり", f(ship(), ship({ items: [manual(60000)] })).length === 1);
  check("前と先方購入費が違う → あり", f(ship({ items: [manual(50000, { priorBuyerReaderCost: 1000 })] }), ship()).length === 1);
  // 画面の判定と同じ答え（いくつかの組み合わせで突き合わせる）
  const combos = [];
  for (const amount of [1, 20000, 34499, 34500, 34501, 64000, 70000]) for (const prior of ["", 0, 5000]) for (const readers of [0, 2]) combos.push({ amount, prior, readers });
  let same = 0;
  for (const c of combos) {
    const items = [manual(c.amount, c.prior === "" ? {} : { priorBuyerReaderCost: c.prior })];
    if (c.readers) items.unshift({ sku: BT, qty: c.readers, unitPrice: BT_PRICE });
    const readerCost = MSF_ADMIN.readerCostOf(items.filter((i) => !i.manual), [Pricing.SKU.BT, Pricing.SKU.USB_A, Pricing.SKU.USB_C]);
    const ui = MSF_ADMIN.belowStandardCheck({ amount: c.amount, priorBuyerReaderCost: c.prior, planLimit: LIMIT, readerCost, isAdmin: false, memo: "", unchanged: false });
    const server = f(ship({ items }));
    if ((!ui.ok) === (server.length === 1) && (!server.length || server[0].standard === ui.standard)) same++;
  }
  check(`画面の belowStandardCheck と同じ答え（${combos.length}通り）`, same === combos.length, `${same}/${combos.length}`);
}

// ===================================================================
section("B. スタッフが標準額より安く保存 → 記録1件・通知1回");
const ev1 = await write("s-b1", ship({ items: [manual(50000, { priorBuyerReaderCost: 0, manualMemo: "先方と相談済み" })] }));
await run(ev1);
{
  const logs = await logsOf("s-b1");
  check("記録が1件", logs.length === 1, JSON.stringify(logs));
  const L = logs[0] || {};
  check("記録: だれ（メール）・出荷のID/番号・案件番号", L.byEmail === STAFF && L.shipmentId === "s-b1" && L.soNumber === "SH-T-1" && L.caseNumber === 501, JSON.stringify(L));
  check("記録: 入力額・標準額・先方購入費・メモ", L.amount === 50000 && L.standard === LIMIT && L.priorBuyerReaderCost === 0 && L.memo === "先方と相談済み", JSON.stringify(L));
  check("記録: いつ（サーバー時刻）・通知の結果", L.at && typeof L.at.toMillis === "function" && L.notify === "posted", JSON.stringify(L));
  check("記録: 利用者の個人情報（氏名・被保険者証番号）を入れない", !JSON.stringify(L).includes("担当 花子") && !JSON.stringify(L).includes("1234567890"));
  check("通知が1回（PM の投稿先）", posts.length === 1, `posts=${posts.length}`);
  const text = (posts[0] && posts[0].text) || "";
  check("通知の本文: 事業所名・出荷番号・金額・だれ", text.includes("テスト事業所") && text.includes("SH-T-1") && text.includes("¥50,000") && text.includes("¥64,000") && text.includes(STAFF), text);
  check("通知の本文: メモ・案件の連絡先・被保険者証番号は書かない", !text.includes("先方と相談済み") && !text.includes("担当 花子") && !text.includes("1234567890"), text);
}

// ===================================================================
section("C. 同じ書き込みの繰り返しでは増えない");
await run(ev1); // 同じ event の再配信
{
  check("再配信: 記録は1件のまま", (await logsOf("s-b1")).length === 1);
  check("再配信: 通知は1回のまま", posts.length === 1, `posts=${posts.length}`);
}
const evAddr = await write("s-b1", ship({ address: "住所を直した", items: [manual(50000, { priorBuyerReaderCost: 0, manualMemo: "先方と相談済み" })] }));
await run(evAddr);
{
  check("住所だけ直す保存（行は前と同じ）: 記録は1件のまま", (await logsOf("s-b1")).length === 1);
  check("住所だけ直す保存: 通知は1回のまま", posts.length === 1, `posts=${posts.length}`);
}
// 別の額に下げ直す → 新しい記録・通知。同じ額に戻すのを繰り返しても、同じ出荷・同じ金額は1回だけ
await run(await write("s-b1", ship({ items: [manual(40000)] })));
await run(await write("s-b1", ship({ items: [manual(50000)] })));
await run(await write("s-b1", ship({ items: [manual(40000)] })));
{
  const logs = await logsOf("s-b1");
  check("額を変えたら別の記録（50,000・40,000 の2件）", logs.length === 2 && logs.map((l) => l.amount).sort().join() === "40000,50000", JSON.stringify(logs.map((l) => l.amount)));
  check("通知は金額ごとに1回（計2回）", posts.length === 2, `posts=${posts.length}`);
}

// ===================================================================
section("D. 何もしないとき");
const before = posts.length;
await run(await write("s-d1", ship(), { authId: ADMIN }));
check("管理者の書き込み → 記録なし", (await logsOf("s-d1")).length === 0);
await run(await write("s-d2", ship(), { authType: "service_account", authId: "fn-batch-sa@kjk-tadakayo.iam.gserviceaccount.com" }));
check("Functions（service_account）の書き込み → 記録なし", (await logsOf("s-d2")).length === 0);
await run(await write("s-d3", ship(), { authType: "system", authId: "" }));
check("system の書き込み → 記録なし", (await logsOf("s-d3")).length === 0);
await run(await write("s-d4", ship({ items: [manual(LIMIT)] })));
check("標準額ちょうど → 記録なし", (await logsOf("s-d4")).length === 0);
await run(await write("s-d5", ship({ items: [manual(70000)] })));
check("標準額より高い（上限超え・画面で止まる）→ 記録なし", (await logsOf("s-d5")).length === 0);
// unchanged: 管理者が下げた出荷を、スタッフが（行はそのまま）ステータスだけ進めて保存
await sd("s-d6").set(ship({ items: [manual(30000, { manualMemo: "管理者の値引き" })] }));
await run(await write("s-d6", ship({ status: "shipped", items: [manual(30000, { manualMemo: "管理者の値引き" })] })));
check("前から同じ額（unchanged）のまま保存 → 記録なし", (await logsOf("s-d6")).length === 0);
await run(await write("s-d7", ship({ items: [{ sku: BT, qty: 2, unitPrice: BT_PRICE }, { sku: "support-fee", name: "x", qty: 1, unitPrice: 20000, nonStock: true }] })));
check("自動の伴走支援費（任意の行なし）→ 記録なし", (await logsOf("s-d7")).length === 0);
await sd("s-d8").set(ship());
await run(await write("s-d8", null));
check("出荷の削除 → 記録なし", (await logsOf("s-d8")).length === 0);
check("D のどれでも通知していない", posts.length === before, `posts=${posts.length - before}`);

// ===================================================================
section("E. 標準額の材料（先方購入費・カードリーダー代・区分）");
{
  // BT 2台（29,000）＋先方購入費 5,000 → 標準額 64,000 − 34,000 = 30,000
  const items = (amount) => [{ sku: BT, qty: 2, unitPrice: BT_PRICE }, manual(amount, { priorBuyerReaderCost: 5000 })];
  await run(await write("s-e1", ship({ items: items(30000) })));
  check("標準額ちょうど（30,000＝64,000−29,000−5,000）→ 記録なし", (await logsOf("s-e1")).length === 0);
  await run(await write("s-e2", ship({ items: items(29999) })));
  const L = (await logsOf("s-e2"))[0] || {};
  check("1円下 → 記録（標準額 30,000・先方購入費 5,000・カードリーダー代 29,000）", L.amount === 29999 && L.standard === 30000 && L.priorBuyerReaderCost === 5000 && L.readerCost === 2 * BT_PRICE, JSON.stringify(L));
  // 区分の上限が違う（その他 42,000）
  await run(await write("s-e3", ship({ subsidyCategory: "other", items: [manual(42000)] })));
  check("区分「その他」で 42,000 → 記録なし", (await logsOf("s-e3")).length === 0);
  await run(await write("s-e4", ship({ subsidyCategory: "other", items: [manual(41000)] })));
  check("区分「その他」で 41,000 → 記録（標準額 42,000）", ((await logsOf("s-e4"))[0] || {}).standard === Pricing.PLANS.other.limit);
  // 出荷に区分が無い（画面の外から書いた）→ 案件の区分（houmon）で決める
  await run(await write("s-e5", ship({ subsidyCategory: "", items: [manual(50000)] })));
  const L5 = (await logsOf("s-e5"))[0] || {};
  check("出荷に区分が無いときは案件の区分で標準額を決める（planSource: case）", L5.standard === LIMIT && L5.planKey === "houmon" && L5.planSource === "case", JSON.stringify(L5));
  await run(await write("s-e6", ship({ subsidyCategory: "", caseId: "", items: [manual(50000)] })));
  check("区分が出荷にも案件にも無い → 記録なし（標準額が決まらない・画面と同じ）", (await logsOf("s-e6")).length === 0);
}

// ===================================================================
section("F. 書いた人の見分け（uid → メール）・結線");
{
  const fakePosts = [];
  const watch = makeWatch({
    db, admin,
    getWebhook: async (kind) => (kind === "pm" ? "https://example.invalid/pm" : ""),
    postChatText: async (url, text) => { fakePosts.push({ url, text }); },
    fmtNum: (n) => String(n).replace(/\B(?=(\d{3})+(?!\d))/g, ","),
    maskUrl: (e) => String(e && e.message || e),
    authEmailOf: async (uid) => ({ "uid-staff": STAFF, "uid-admin": ADMIN }[uid] || ""),
  });
  await watch.handleShipmentWrite(await write("s-f1", ship({ soNumber: "SH-F-1" }), { authId: "uid-staff" }));
  const L = (await logsOf("s-f1"))[0] || {};
  check("uid（スタッフ）→ メールを引いて記録・通知", L.byEmail === STAFF && L.byRole === "staff" && fakePosts.length === 1, JSON.stringify(L));
  await watch.handleShipmentWrite(await write("s-f2", ship({ soNumber: "SH-F-2" }), { authId: "uid-admin" }));
  check("uid（管理者）→ 記録なし", (await logsOf("s-f2")).length === 0 && fakePosts.length === 1);
  await watch.handleShipmentWrite(await write("s-f3", ship({ soNumber: "SH-F-3" }), { authId: "uid-unknown" }));
  const L3 = (await logsOf("s-f3"))[0] || {};
  check("メールが引けない人 → 止めずに記録・通知（だれは不明として）", L3.byEmail === "" && fakePosts.length === 2 && fakePosts[1].text.includes("不明"), JSON.stringify(L3));
  // 通知に失敗しても記録は残る（結果を記録に書く）
  const watchNg = makeWatch({ db, admin, getWebhook: async () => "https://example.invalid/pm",
    postChatText: async () => { throw new Error("Chat投稿に失敗しました（500）"); },
    fmtNum: String, maskUrl: (e) => String(e && e.message || e), authEmailOf: async () => "" });
  await watchNg.handleShipmentWrite(await write("s-f4", ship({ soNumber: "SH-F-4" })));
  const L4 = (await logsOf("s-f4"))[0] || {};
  check("通知に失敗 → 記録は残り notify: error", L4.notify === "error" && /500/.test(L4.notifyError || ""), JSON.stringify(L4));

  const idx = readFileSync(path.join(FN_DIR, "index.js"), "utf8");
  const i = idx.indexOf("exports.onShipmentBelowStandard =");
  const b = i < 0 ? "" : idx.slice(i, idx.indexOf("\n);", i));
  check("結線: index.js が onShipmentBelowStandard を onDocumentWrittenWithAuthContext で出している", /= onDocumentWrittenWithAuthContext\(/.test(b));
  check("結線: shipments/{shipId}・(default)・asia-northeast1・SA_BATCH・Secret CHAT_WEBHOOK_URL",
    /document: "shipments\/\{shipId\}"/.test(b) && /database: "\(default\)"/.test(b) && /region: "asia-northeast1"/.test(b)
    && /serviceAccount: SA_BATCH/.test(b) && /secrets: \[CHAT_WEBHOOK_URL\]/.test(b), b.slice(0, 300));
  check("結線: 通知先は PM（空・停止なら CRM 通知の投稿先）", /getWebhook\("pm"\)\)\s*\|\|\s*\(await getWebhook\("crm"\)\)/.test(readFileSync(path.join(FN_DIR, "below-standard-watch.js"), "utf8")));
  check("結線: export のハンドラを呼べる", typeof fns.onShipmentBelowStandard?.run === "function");
}

console.log(results.join("\n"));
console.log(`\n合計: ${pass}/${pass + fail} 合格`);
process.exit(fail ? 1 : 0);
