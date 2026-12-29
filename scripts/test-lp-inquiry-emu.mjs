// LP の問い合わせ webhookLpInquiry の「都道府県・サービス種別の必須」（2026-12-13 画面の改良 第3弾 P1）を、
// Firestore エミュレータで実際に関数を動かして確かめる。本番には繋がない（demo- プロジェクト・外への通信は止める）。
//
//   A. 都道府県が空（欠落・空文字・空白）は 400・「都道府県が入っていません…」。案件も事業所も作らない・案件番号も払い出さない
//   B. 正しい種別（コード＋名称）は案件の serviceType に CRM の事業種別の名前（訪問介護 など）で保存。メッセージの【サービス種別】はそのまま残る
//      通所介護（15）・コードだけ・CRM に無い種別（59）は serviceType なし（null）
//   C. 表に無い種別・コードと名称の食い違いは 400（何も書かない）
//   D. 種別なし（古い LP のページ）: 閉じる日の前は受ける（serviceType は空・本文の【サービス種別】は残る）。
//      閉じる日（appConfig/settings.lpLegacyCloseDate）以降は 400・「サービス種別の指定がありません…」
//   E. 同じ事業所の動いている案件に追記するときも都道府県は必須。事業種別が空の案件は埋める・入っていれば変えない
//
// 実行: firebase emulators:exec --only firestore --project demo-lp-inquiry-test "node scripts/test-lp-inquiry-emu.mjs"
//   （bash scripts/test-all.sh の2段目でも動く）
import { createRequire } from "node:module";
import path from "node:path";
import { EventEmitter } from "node:events";
import { fileURLToPath } from "node:url";

if (!process.env.FIRESTORE_EMULATOR_HOST) { console.error("FIRESTORE_EMULATOR_HOST がありません（emulators:exec で動かす）"); process.exit(2); }
process.env.GCLOUD_PROJECT ||= "demo-lp-inquiry-test";
if (!/^demo-/.test(process.env.GCLOUD_PROJECT)) { console.error("demo- のプロジェクトだけで動かす"); process.exit(2); }
process.env.APPCHECK_ENFORCE = "false";
process.env.CHAT_WEBHOOK_URL = "";
const realFetch = globalThis.fetch;
const chats = []; // Chat の投稿は送らずに本文だけ控える
globalThis.fetch = async (url, opts) => {
  const u = String(url);
  if (u.includes("127.0.0.1") || u.includes("localhost")) return realFetch(url, opts);
  if (u.startsWith("https://chat.googleapis.com/v1/spaces/TEST/")) { chats.push(JSON.parse(opts.body).text || ""); return new Response("{}", { status: 200 }); }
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

function http(name, body) {
  return new Promise((resolve, reject) => {
    const headers = { "content-type": "application/json", "user-agent": "TestUA", origin: "https://kjk.tadakayo.jp" };
    const req = {
      method: "POST", body, headers, url: "/", originalUrl: "/", path: "/",
      get: (h) => headers[String(h).toLowerCase()], header: (h) => headers[String(h).toLowerCase()],
    };
    const done = (o) => { resolve({ status: res.statusCode, body: o }); res.headersSent = true; res.emit("finish"); };
    const res = Object.assign(new EventEmitter(), {
      statusCode: 200, _h: {}, headersSent: false,
      setHeader(k, v) { this._h[String(k).toLowerCase()] = v; }, getHeader(k) { return this._h[String(k).toLowerCase()]; },
      removeHeader(k) { delete this._h[String(k).toLowerCase()]; }, set(k, v) { this.setHeader(k, v); return this; },
      vary() { return this; },
      status(c) { this.statusCode = c; return this; },
      json(o) { done(o); return this; }, send(o) { done(o); return this; }, end(o) { done(o ?? null); return this; },
    });
    Promise.resolve(fns[name](req, res)).catch(reject);
  });
}
const get = async (ref) => { const s = await ref.get(); return s.exists ? s.data() : null; };
const qd = (id) => db.collection("quotes").doc(id);
const cd = (id) => db.collection("cases").doc(id);
const actsOf = async (caseId) => (await db.collection("activities").where("caseId", "==", caseId).get()).docs.map((d) => d.data());
const count = async (col) => (await db.collection(col).get()).size;


const base = (over = {}) => ({
  corpName: "社会福祉法人LPテスト", officeName: "LP事業所", name: "問合 太郎", phone: "03-0000-0000", email: "lp@example.test",
  postalCode: "100-0001", prefecture: "東京都", city: "千代田区", addressDetail: "千代田1-1",
  message: "【サービス種別】訪問介護\nテスト", intent: "consult",
  ...over,
});
let seq = 0;
const uniq = (over = {}) => base({ email: `lp${++seq}@example.test`, officeName: `LP事業所${seq}`, ...over });
const SET = (extra = {}) => db.collection("appConfig").doc("settings").set({ lpLegacyCloseDate: "2099-12-31", ...extra });
await SET();
const counter = async () => (await get(db.collection("_counters").doc("cases")))?.value || 0;

const NO_PREF = "都道府県が入っていません。ページを開き直してから、もう一度送ってください。";
const NO_SVC = "サービス種別の指定がありません。ページを開き直してから、もう一度送ってください。";

section("A. 都道府県が空は 400");
for (const [label, over] of [["欠落", { prefecture: undefined }], ["空文字", { prefecture: "" }], ["空白", { prefecture: "  " }]]) {
  const c0 = await count("cases"), o0 = await count("offices"), n0 = await counter();
  const r = await http("webhookLpInquiry", uniq({ ...over, serviceCode: "11", serviceType: "訪問介護" }));
  check(`都道府県が${label}は 400`, r.status === 400, JSON.stringify(r));
  check(`  理由の文（${label}）`, r.body.message === NO_PREF, JSON.stringify(r.body));
  check(`  案件・事業所を作らず、案件番号も払い出さない（${label}）`, (await count("cases")) === c0 && (await count("offices")) === o0 && (await counter()) === n0);
}
{
  // 実例 #536（11/18・全項目空）と同じ形
  const r = await http("webhookLpInquiry", { intent: "consult" });
  check("全項目空（#536 の形）も 400", r.status === 400 && r.body.message === NO_PREF, JSON.stringify(r));
}

section("B. 正しい種別は案件の serviceType に保存");
{
  const r = await http("webhookLpInquiry", uniq({ serviceCode: "11", serviceType: "訪問介護" }));
  check("200 で作れる", r.status === 200 && r.body.caseId, JSON.stringify(r));
  const c = await get(cd(r.body.caseId));
  check("案件の serviceType は「訪問介護」（CRM の事業種別の名前）", c.serviceType === "訪問介護", String(c.serviceType));
  check("本文の【サービス種別】は残る", /【サービス種別】訪問介護/.test(c.message || ""), c.message);
  const o = await get(db.collection("offices").doc(c.officeId));
  check("事業所に都道府県・市区町村・address", o.prefecture === "東京都" && o.city === "千代田区" && o.address === "東京都千代田区千代田1-1", JSON.stringify(o));
  const t = await http("webhookLpInquiry", uniq({ serviceCode: "15", serviceType: "通所介護" }));
  check("通所介護（15）は「通所介護」", (await get(cd(t.body.caseId))).serviceType === "通所介護");
  const onlyCode = await http("webhookLpInquiry", uniq({ serviceCode: "21" }));
  check("コードだけでも決まる（21→短期入所生活介護）", onlyCode.status === 200 && (await get(cd(onlyCode.body.caseId))).serviceType === "短期入所生活介護");
  const none = await http("webhookLpInquiry", uniq({ serviceCode: "59", serviceType: "特定入所者介護サービス等" }));
  check("CRM の一覧に無い種別（59）は 200・serviceType は空", none.status === 200 && !(await get(cd(none.body.caseId))).serviceType);
}

section("C. 表に無い種別は 400");
for (const [label, over] of [["コードが表に無い", { serviceCode: "99" }], ["名称が表に無い", { serviceType: "ふしぎな種別" }],
  ["コードと名称の食い違い", { serviceCode: "11", serviceType: "通所介護" }]]) {
  const c0 = await count("cases"), n0 = await counter();
  const r = await http("webhookLpInquiry", uniq(over));
  check(`${label}は 400`, r.status === 400 && /サービス種別が、対象サービスの一覧にありません/.test(r.body.message || ""), JSON.stringify(r));
  check(`  何も書かない（${label}）`, (await count("cases")) === c0 && (await counter()) === n0);
}

section("D. 種別なし（古い LP のページ）: 閉じる日まで受ける");
{
  const r = await http("webhookLpInquiry", uniq({ message: "【サービス種別】訪問介護\n古いページ" }));
  check("閉じる日の前は 200", r.status === 200 && r.body.caseId, JSON.stringify(r));
  const c = await get(cd(r.body.caseId));
  check("案件の serviceType は空", !c.serviceType, String(c.serviceType));
  check("本文の【サービス種別】は残る", /【サービス種別】訪問介護/.test(c.message || ""), c.message);
  const todayJst = new Date(Date.now() + 9 * 3600 * 1000).toISOString().slice(0, 10);
  await SET({ lpLegacyCloseDate: todayJst });
  const c0 = await count("cases");
  const closed = await http("webhookLpInquiry", uniq());
  check("閉じる日（今日）以降は 400", closed.status === 400 && closed.body.message === NO_SVC, JSON.stringify(closed));
  check("  何も書かない", (await count("cases")) === c0);
  const withSvc = await http("webhookLpInquiry", uniq({ serviceCode: "11", serviceType: "訪問介護" }));
  check("種別つきなら閉じる日を過ぎても 200", withSvc.status === 200, JSON.stringify(withSvc));
  const tomorrow = new Date(Date.now() + 33 * 3600 * 1000).toISOString().slice(0, 10);
  await SET({ lpLegacyCloseDate: tomorrow });
  check("閉じる日が明日ならまだ 200", (await http("webhookLpInquiry", uniq())).status === 200);
  await SET({ lpLegacyCloseDate: "12/21" });
  const expectClosed = todayJst >= "2026-12-21";
  check(`不正な値は既定の 2026-12-21 で判定（今日 ${todayJst}）`, (await http("webhookLpInquiry", uniq())).status === (expectClosed ? 400 : 200));
  await SET();
}

section("E. 同じ事業所の動いている案件への追記");
{
  // 前の案件は1日前に受けたことにする（5分以内の重複判定に当たらないように）
  await db.collection("cases").doc("caseE").set({
    caseNumber: 9101, officeName: "E事業所", contactEmail: "e@example.test", status: 2, source: "lp_inquiry", message: "最初",
    receivedAt: admin.firestore.Timestamp.fromDate(new Date(Date.now() - 86400000)),
  });
  const noPref = await http("webhookLpInquiry", base({ email: "e@example.test", officeName: "E事業所", prefecture: "", serviceCode: "11", serviceType: "訪問介護" }));
  check("追記でも都道府県が空は 400", noPref.status === 400 && noPref.body.message === NO_PREF, JSON.stringify(noPref));
  check("  案件は変わらない", !(await get(cd("caseE"))).serviceType);
  const again = await http("webhookLpInquiry", base({ email: "e@example.test", officeName: "E事業所", message: "再", serviceCode: "11", serviceType: "訪問介護" }));
  check("追記される（existing）", again.status === 200 && again.body.existing === true && again.body.caseId === "caseE", JSON.stringify(again));
  check("事業種別が空の案件は、選ばれた種別で埋まる", (await get(cd("caseE"))).serviceType === "訪問介護");
  await db.collection("cases").doc("caseE").update({ receivedAt: admin.firestore.Timestamp.fromDate(new Date(Date.now() - 86400000)) });
  // 1事業＝1案件: 同じメール・事業所でも、事業種別が違えば新しい案件（既存の種別は変えない）
  const other = await http("webhookLpInquiry", base({ email: "e@example.test", officeName: "E事業所", message: "別", serviceCode: "15", serviceType: "通所介護" }));
  check("種別が違えば別の案件になる（追記しない）", other.status === 200 && other.body.existing !== true && other.body.caseId && other.body.caseId !== "caseE", JSON.stringify(other));
  check("  既存案件の種別は変わらない", (await get(cd("caseE"))).serviceType === "訪問介護");
  check("  新しい案件に選んだ種別が入る", other.body.caseId && (await get(cd(other.body.caseId))).serviceType === "通所介護");
  // 同じ種別なら追記される（5分以内の重複判定に当たらないよう、新しく出来た案件も1日前に戻す）
  const old1 = admin.firestore.Timestamp.fromDate(new Date(Date.now() - 86400000));
  if (other.body.caseId) await db.collection("cases").doc(other.body.caseId).update({ receivedAt: old1, status: 2 });
  await db.collection("cases").doc("caseE").update({ receivedAt: admin.firestore.Timestamp.fromDate(new Date(Date.now() - 86400000)) });
  const same = await http("webhookLpInquiry", base({ email: "e@example.test", officeName: "E事業所", message: "同じ種別", serviceCode: "11", serviceType: "訪問介護" }));
  check("同じ種別なら追記される", same.status === 200 && same.body.existing === true && same.body.caseId === "caseE", JSON.stringify(same));
}

section("F. メールアドレスの打ち間違い（2026-12-29）");
{
  const before = await count("cases");
  const ng = await http("webhookLpInquiry", base({ email: "info.example.test", officeName: "F事業所", serviceCode: "11", serviceType: "訪問介護" }));
  check("形の誤りは 400・code bad_email", ng.status === 400 && ng.body.code === "bad_email" && /「@」がありません/.test(ng.body.message), JSON.stringify(ng));
  const ngM = await http("webhookMitsumori", { email: "info@example", officeName: "F事業所", serviceCode: "11", serviceType: "訪問介護" });
  check("見積もりの受け口も 400・code bad_email", ngM.status === 400 && ngM.body.code === "bad_email", JSON.stringify(ngM));
  check("  案件は作らない", (await count("cases")) === before);
  const ok1 = await http("webhookLpInquiry", base({ email: "info−k＠example.test", officeName: "F事業所", serviceCode: "11", serviceType: "訪問介護" }));
  check("似た記号は半角に直して保存する", ok1.status === 200 && (await get(cd(ok1.body.caseId))).contactEmail === "info-k@example.test", JSON.stringify(ok1));
}

console.log(results.join("\n"));
console.log(`\n合計: ${pass} 合格 / ${fail} 不合格`);
process.exit(fail ? 1 : 0);
