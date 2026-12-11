// 伴走支援費なし（カードリーダーのみ・訪問支援なし）の見積もり（2026-12-10）を、Firestore エミュレータに対して実際に動かして確かめる。
// 進め方は scripts/test-own-reader-emu.mjs と同じ（.run() で直接呼ぶ・demo- プロジェクト）。
//
//   A. staffCreateQuote: 雪の華 #789（訪問・通所系・Bluetooth 3台）→ 伴走支援費 0・金額調整 −500・合計 43,000・助成金 43,000・自己負担 0
//   B. 入力の検査（追加台数・0台・上限超え・購入済みとの同時指定）は拒否・何も書かない
//   C. staffAcceptQuote: 出荷の明細は カードリーダー3台＋金額調整（−500）だけ（伴走支援費の行なし）。請求額 43,000
//   D. 値引き（setQuoteDiscount）は標準額が無いので入れられない
//   E. 改版（reviseQuote）: 3台 → 2台（金額調整なし 29,000）→ 伴走支援費あり（64,000）に戻すと、出荷の下書きも見積もりと同じ金額になる
//   F. 回帰: 伴走支援費ありの見積もり（3台 64,000）の金額・形は今までと同じ（noAccompany を持たない）・出荷の明細も今までと同じ
//
// 実行: firebase emulators:exec --only firestore --project demo-no-accompany-test "node scripts/test-no-accompany-emu.mjs"
//   （bash scripts/test-all.sh の2段目でも動く）
import { createRequire } from "node:module";
import path from "node:path";
import { fileURLToPath } from "node:url";

if (!process.env.FIRESTORE_EMULATOR_HOST) { console.error("FIRESTORE_EMULATOR_HOST がありません（emulators:exec で動かす）"); process.exit(2); }
process.env.GCLOUD_PROJECT ||= "demo-no-accompany-test";
if (!/^demo-/.test(process.env.GCLOUD_PROJECT)) { console.error("demo- のプロジェクトだけで動かす"); process.exit(2); }
process.env.APPCHECK_ENFORCE = "false";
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
const TS = admin.firestore.Timestamp;
const Pricing = require(path.join(FN_DIR, "estimate-pricing.js"));
const { invoiceTotals } = await import(path.join(REPO, "admin/js/invoice-doc.js"));

let pass = 0, fail = 0;
const results = [];
function check(label, cond, detail = "") {
  if (cond) { pass++; results.push(`  PASS ${label}`); }
  else { fail++; results.push(`  FAIL ${label} ${detail}`); }
}
function section(t) { results.push(`\n## ${t}`); console.error(`... ${t}`); }

const STAFF = "staff@tadakayo.jp", ADMIN = "admin@tadakayo.jp";
async function call(name, email, data) {
  try {
    const r = await fns[name].run({ auth: { uid: "uid-" + email, token: { email, name: email } }, data, rawRequest: {} });
    return { ok: true, r };
  } catch (e) { return { ok: false, code: e.code, msg: e.message }; }
}
const get = async (ref) => { const s = await ref.get(); return s.exists ? s.data() : null; };
const cd = (id) => db.collection("cases").doc(id);
const TODAY = new Date(Date.now() + 9 * 3600000).toISOString().slice(0, 10);
const quotesOf = async (caseId) => (await db.collection("quotes").where("caseId", "==", caseId).get()).docs.map((d) => ({ id: d.id, ...d.data() }));
const latestOf = async (caseId) => (await quotesOf(caseId)).sort((a, b) => b.version - a.version)[0];
const shipsOf = async (caseId) => (await db.collection("shipments").where("caseId", "==", caseId).get()).docs.map((d) => ({ id: d.id, ...d.data() }));
const actsOf = async (caseId) => (await db.collection("activities").where("caseId", "==", caseId).get()).docs.map((d) => d.data());
const movesCount = async () => (await db.collection("inventoryMovements").get()).size;
async function seed(items) { const b = db.batch(); for (const [ref, d] of items) b.set(ref, d); await b.commit(); }
const READER_SKUS = [Pricing.SKU.BT, Pricing.SKU.USB_A, Pricing.SKU.USB_C];
const accept = (quoteId) => call("staffAcceptQuote", STAFF, { quoteId, acceptedName: "長吉 太郎", channel: "phone", receivedDate: TODAY, payMethod: "after", sendMail: false });

await seed([
  [db.collection("users").doc(STAFF), { active: true, role: "staff", name: "職員" }],
  [db.collection("users").doc(ADMIN), { active: true, role: "admin", name: "管理 太郎" }],
  [db.collection("_counters").doc("shipments"), { value: 700 }],
  [db.collection("appConfig").doc("settings"), { orderByConsent: false }],
  [db.collection("locations").doc("L1"), { name: "東京倉庫", isDefault: true, active: true }],
  [db.collection("products").doc(Pricing.SKU.BT), { name: "CIR415A", stock: 10, stockByLocation: { L1: 10 } }],
  [db.collection("offices").doc("oN"), { officeName: "ナガヨシ福祉用具", corpName: "株式会社ナガヨシ", postalCode: "100-0001", prefecture: "東京都", city: "千代田区", addressDetail: "1-1", phone: "03-0000-0000" }],
]);
const moves0 = await movesCount();

const SKU_BT = Pricing.SKU.BT;
const noAcc = (caseId, extra = {}) => call("staffCreateQuote", STAFF, { caseId, plan: "houmon", btQty: 3, usbQty: 0, btExtra: 0, usbExtra: 0, noAccompany: true, sendMail: false, ...extra });
await seed([[cd("c789"), { status: 2, caseNumber: 789, officeName: "デイサービスセンター雪の華", corpName: "株式会社ライズリング", contactName: "小林", contactEmail: "" }]]);

// ---------- A ----------
section("A. 伴走支援費なしの見積もりを作る（雪の華 #789）");
let r = await noAcc("c789");
check("作れる（合計 43,000）", r.ok && r.r.ok && r.r.totalIncl === 43000, JSON.stringify(r).slice(0, 300));
const q1 = await latestOf("c789");
check("金額: 機器 43,500・伴走支援費 0・金額調整 500・合計 43,000・助成金 43,000・自己負担 0・印あり", q1 && q1.amounts.readers === 43500 && q1.amounts.accompanyFee === 0
  && q1.amounts.discount === 500 && q1.amounts.totalIncl === 43000 && q1.amounts.grantAmt === 43000 && q1.amounts.selfPay === 0 && q1.amounts.noAccompany === true, JSON.stringify(q1 && q1.amounts));
check("品目: Bluetooth 補助対象3台・追加0台", q1.items.length === 1 && q1.items[0].sku === SKU_BT && q1.items[0].subsidyQty === 3 && q1.items[0].extraQty === 0, JSON.stringify(q1.items));
const k1 = await get(cd("c789"));
check("案件: 合計 43,000・助成金 43,000・自己負担 0・特別割引 500", k1.totalAmount === 43000 && k1.expectedSubsidyAmount === 43000 && k1.selfPay === 0 && k1.specialDiscount === 500 && k1.subsidyCategory === "houmon", JSON.stringify(k1));
const act1 = (await actsOf("c789")).find((a) => /見積もりを作成/.test(a.subject));
check("活動: 伴走支援費なし・カードリーダーのみと金額", act1 && /伴走支援費なし・カードリーダーのみ/.test(act1.body) && /¥43,000/.test(act1.body), JSON.stringify(act1));

// ---------- B ----------
section("B. 入力の検査（拒否・何も書かない）");
await seed([[cd("cB"), { status: 2, caseNumber: 804 }]]);
const bad = [
  [{ btExtra: 1 }, /追加台数/], [{ usbExtra: 2 }, /追加台数/],
  [{ btQty: 0, usbQty: 0 }, /1台以上/], [{ btQty: 2, usbQty: 2 }, /最大3台/],
  [{ btQty: 1, ownReader: true, ownReaderIncl: 11800, btExtra: 0 }, /同時|0台/],
];
for (const [d, re] of bad) {
  r = await noAcc("cB", d);
  check(`拒否: ${JSON.stringify(d)}`, !r.ok && r.code === "invalid-argument" && re.test(r.msg), JSON.stringify(r));
}
r = await noAcc("cB", { plan: "other", btQty: 2 });
check("その他（最大1台）に2台は拒否", !r.ok && /最大1台/.test(r.msg), JSON.stringify(r));
check("拒否のあいだ見積もりは作られていない", (await quotesOf("cB")).length === 0);

// ---------- C ----------
section("C. 受注確定 → 出荷の明細（伴走支援費の行なし・金額調整 −500）");
r = await accept(q1.id);
check("受注確定できる", r.ok && r.r.ok && r.r.results.length === 1 && !r.r.results[0].noGoods, JSON.stringify(r).slice(0, 300));
const [s1] = await shipsOf("c789");
check("出荷は1件・下書き（カードリーダーは倉庫から出す）", s1 && s1.status === "draft", JSON.stringify(s1 && s1.status));
check("明細: カードリーダー3台（14,500）と金額調整（−500）だけ", s1.items.length === 2 && s1.items[0].sku === SKU_BT && s1.items[0].qty === 3 && s1.items[0].unitPrice === 14500
  && s1.items[1].sku === "discount" && s1.items[1].unitPrice === -500 && s1.items[1].noAccompany === true, JSON.stringify(s1.items));
check("伴走支援費の行が無い", !s1.items.some((i) => i.sku === "support-fee"));
check("請求額（invoiceTotals）は 43,000", invoiceTotals(s1).total === 43000 && invoiceTotals(s1).payable === 43000, JSON.stringify(invoiceTotals(s1)));
check("見積書の合計と出荷の請求額が一致", invoiceTotals(s1).total === q1.amounts.totalIncl);
const k2 = await get(cd("c789"));
check("案件は受注確定（3）", Number(k2.status) === 3 && k2.shipmentId === s1.id);

// ---------- D ----------
section("D. 値引きは入れられない（標準額が無い）");
r = await call("setQuoteDiscount", ADMIN, { quoteId: q1.id, amount: 100, reason: "テスト", sendMail: false });
check("値引きは拒否（伴走支援費が無い）", !r.ok, JSON.stringify(r).slice(0, 300));

// ---------- E ----------
section("E. 改版（3台 → 2台 → 伴走支援費あり）で、出荷の下書きも見積もりと同じ金額になる");
const q1a = await latestOf("c789");
r = await call("reviseQuote", STAFF, { quoteId: q1a.id, plan: "houmon", btQty: 2, usbQty: 0, btExtra: 0, usbExtra: 0, noAccompany: true, reason: "台数の変更", sendMail: false });
const q2 = await latestOf("c789");
check("2台: 合計 29,000・金額調整なし・印あり", r.ok && q2.amounts.totalIncl === 29000 && q2.amounts.discount === 0 && q2.amounts.noAccompany === true && q2.amounts.accompanyFee === 0, JSON.stringify(q2.amounts));
const [s2] = await shipsOf("c789");
check("出荷の下書きは2台のみ（金額調整の行なし）・請求額 29,000", s2.items.length === 1 && s2.items[0].qty === 2 && invoiceTotals(s2).total === 29000, JSON.stringify(s2.items));
r = await call("reviseQuote", STAFF, { quoteId: q2.id, plan: "houmon", btQty: 3, usbQty: 0, btExtra: 0, usbExtra: 0, reason: "伴走支援も受けることになった", sendMail: false });
const q3 = await latestOf("c789");
check("伴走支援費ありに戻すと 64,000・印が消える", r.ok && q3.amounts.totalIncl === 64000 && q3.amounts.accompanyFee === 50000 && !("noAccompany" in q3.amounts), JSON.stringify(q3.amounts));
const [s3] = await shipsOf("c789");
check("出荷の下書きも 伴走支援費あり（リーダー＋伴走支援費 50,000＋金額調整 −29,500）で請求額 64,000", invoiceTotals(s3).total === 64000
  && s3.items.some((i) => i.sku === "support-fee" && i.unitPrice === 50000) && s3.items.every((i) => !i.noAccompany), JSON.stringify(s3.items));
r = await call("reviseQuote", STAFF, { quoteId: q3.id, plan: "houmon", btQty: 3, usbQty: 0, btExtra: 0, usbExtra: 0, noAccompany: true, reason: "伴走支援は不要", sendMail: false });
const q4 = await latestOf("c789");
const [s4] = await shipsOf("c789");
check("もう一度 伴走支援費なしにすると 43,000・出荷の下書きも 43,000（伴走支援費の行が消える）", r.ok && q4.amounts.totalIncl === 43000 && invoiceTotals(s4).total === 43000
  && !s4.items.some((i) => i.sku === "support-fee"), JSON.stringify(s4.items));

// ---------- F ----------
section("F. 回帰: 伴走支援費ありの見積もりは今までと同じ");
await seed([[cd("cR"), { status: 2, caseNumber: 805 }]]);
r = await call("staffCreateQuote", STAFF, { caseId: "cR", plan: "houmon", btQty: 3, usbQty: 0, btExtra: 0, usbExtra: 0, sendMail: false });
const qR = await latestOf("cR");
check("3台 64,000（伴走支援費 50,000・金額調整 29,500）・noAccompany を持たない", r.ok && JSON.stringify(Object.keys(qR.amounts).sort()) === JSON.stringify(["accompanyFee", "discount", "extraPartTotal", "grantAmt", "readers", "selfPay", "subsidyPartTotal", "totalIncl"])
  && qR.amounts.totalIncl === 64000 && qR.amounts.accompanyFee === 50000 && qR.amounts.discount === 29500, JSON.stringify(qR.amounts));
r = await accept(qR.id);
const [sR] = await shipsOf("cR");
check("出荷の明細: リーダー・伴走支援費 50,000・金額調整 −29,500（印なし）・請求額 64,000", sR.items.length === 3 && sR.items[1].sku === "support-fee" && sR.items[1].unitPrice === 50000
  && sR.items[2].unitPrice === -29500 && !("noAccompany" in sR.items[2]) && invoiceTotals(sR).total === 64000, JSON.stringify(sR.items));
await seed([[cd("cR2"), { status: 2, caseNumber: 806 }]]);
r = await call("staffCreateQuote", STAFF, { caseId: "cR2", plan: "houmon", btQty: 3, noAccompany: "yes", sendMail: false });
check("noAccompany が true 以外（文字列）なら伴走支援費あり扱い（64,000）", r.ok && r.r.totalIncl === 64000, JSON.stringify(r).slice(0, 200));

console.log(results.join("\n"));
console.log(`\ntest-no-accompany-emu: 合計 ${pass + fail} 件中 ${pass} 件合格・${fail} 件不合格`);
process.exit(fail ? 1 : 0);
