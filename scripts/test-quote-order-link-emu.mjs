// 見積書メールのリンクから、承諾書に同意して発注する（2026-12-04）を、Firestore・Storage のエミュレータで実際に関数を動かして確かめる。
// 本番には繋がない（demo- プロジェクト・外への通信は止める・Gmail は送ったことにして中身を控えるだけ）。
//
//   A. スイッチがオフ: スタッフが作った見積もりのメール（saveQuotePdf）は今までの文面（アドレスなし）。getQuoteForOrder は中身を返さない
//   B. スイッチがオン: 再送（resendQuoteMail）のメールにアドレス。アドレスから getQuoteForOrder → 見積もりの内容と今の版（functions/consent-document.js の ORDER_CONSENT_DOCUMENT）の条文。鍵違いは 404
//   C. そのアドレスの見積もりで acceptQuote（承諾書の道）→ 受注確定・承諾書の記録（web_order）。もう一度開くと already（承諾書のアドレス）。
//      申込済みの見積もりの再送メールにはアドレスを載せない
//   D. 改版（reviseQuote）: 古い版のアドレスは同意できない（getQuoteForOrder ng・acceptQuote も断る）。新しい版のお知らせメールに新しいアドレス
//   E. 期限切れ: getQuoteForOrder ng expired・メールにアドレスを載せない・acceptQuote も断る
//   F. まとめ見積もり: 1通のメール（sendQuotePdf の pdfs[]）に全事業所の1つのアドレス → 全部を1回で受注確定（承諾書1件）
//   G. スタッフが作った案内メール（staffCreateQuote・sendMail）にもアドレス。メールのあとでスイッチを切ると、開いても発注できない
//
// 実行: firebase emulators:exec --only firestore,storage --project demo-quote-order-link-test "node scripts/test-quote-order-link-emu.mjs"
//   （bash scripts/test-all.sh の2段目でも動く）
import { createRequire } from "node:module";
import path from "node:path";
import { EventEmitter } from "node:events";
import { fileURLToPath } from "node:url";

if (!process.env.FIRESTORE_EMULATOR_HOST) { console.error("FIRESTORE_EMULATOR_HOST がありません（emulators:exec で動かす）"); process.exit(2); }
if (!process.env.FIREBASE_STORAGE_EMULATOR_HOST && !process.env.STORAGE_EMULATOR_HOST) {
  console.error("Storage のエミュレータがありません（--only firestore,storage で動かす。本番の Storage に書かないため止める）"); process.exit(2);
}
process.env.STORAGE_EMULATOR_HOST ||= "http://" + process.env.FIREBASE_STORAGE_EMULATOR_HOST;
process.env.GCLOUD_PROJECT ||= "demo-quote-order-link-test";
if (!String(process.env.GCLOUD_PROJECT).startsWith("demo-")) { console.error("demo- 以外のプロジェクトでは動かさない"); process.exit(2); }
process.env.GOOGLE_CLOUD_PROJECT = process.env.GCLOUD_PROJECT;
process.env.APPCHECK_ENFORCE = "false";
process.env.CHAT_WEBHOOK_URL = "";

const HOOK = "https://chat.example.test/hook";
const sentMails = [];
const realFetch = globalThis.fetch;
globalThis.fetch = async (url, opts) => {
  const u = String(url);
  if (u.includes("127.0.0.1") || u.includes("localhost")) return realFetch(url, opts);
  if (/^https:\/\/gmail\.googleapis\.com\/gmail\/v1\/users\/[^/]+\/messages\/send$/.test(u)) {
    const raw = JSON.parse(opts.body).raw;
    sentMails.push(Buffer.from(raw.replace(/-/g, "+").replace(/_/g, "/"), "base64").toString("utf8"));
    return new Response(JSON.stringify({ id: "m" + sentMails.length }), { status: 200 });
  }
  if (u.split("?")[0] === HOOK) return new Response("{}", { status: 200 });
  return new Response("blocked in test", { status: 503 });
};

const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const FN_DIR = path.join(REPO, "functions");
const require = createRequire(path.join(FN_DIR, "index.js"));
// 承諾書の今の版は Functions の正本から読む（版を直書きすると、改版のたびにこのテストだけ古くなる。2026-12-12 v1.3 で実際に起きた）
const CUR_CONSENT = require(path.join(FN_DIR, "consent-document.js")).ORDER_CONSENT_DOCUMENT.version;
const { GoogleAuth } = require("google-auth-library");
GoogleAuth.prototype.getClient = async function () {
  return {
    async request(o) {
      const u = String(o.url || "");
      if (u.startsWith("https://iamcredentials.googleapis.com/")) return { data: { signedJwt: "test.jwt.sig" } };
      if (u === "https://oauth2.googleapis.com/token") return { data: { access_token: "test-access-token" } };
      throw new Error("テストでは外へ出さない: " + u);
    },
  };
};
const fns = require(path.join(FN_DIR, "index.js"));
const OrderLink = require(path.join(FN_DIR, "quote-order-link.js"));
const admin = require("firebase-admin");
const db = admin.firestore();
await db.collection("_probe").limit(1).get();
process.env.GOOGLE_APPLICATION_CREDENTIALS = "/nonexistent/kjk-test-no-credentials.json";
const TS = admin.firestore.Timestamp;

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
const STAFF = "staff@tadakayo.jp";
async function call(name, data) {
  try {
    const r = await fns[name].run({ auth: { uid: "uid-staff", token: { email: STAFF, name: STAFF } }, data, rawRequest: {} });
    return { ok: true, r };
  } catch (e) { return { ok: false, code: e.code, msg: e.message }; }
}
const get = async (ref) => { const s = await ref.get(); return s.exists ? s.data() : null; };
const qd = (id) => db.collection("quotes").doc(id);
const cd = (id) => db.collection("cases").doc(id);
const setSwitch = (on) => db.collection("appConfig").doc("settings").set({ orderByConsent: on, chatWebhookUrl: HOOK }, { merge: true });
const consentsOf = async (caseId) => (await db.collection("consentRequests").where("caseIds", "array-contains", caseId).get()).docs.map((d) => ({ id: d.id, ...d.data() }));

function mailText(raw) {
  const [, ...rest] = raw.split("\r\n\r\n");
  const all = rest.join("\r\n\r\n");
  const parts = all.split("--tadakayo_po_mixed_boundary");
  const textPart = parts.find((p) => p.includes("Content-Type: text/plain"));
  if (textPart) return Buffer.from(textPart.split("\r\n\r\n").slice(1).join("").replace(/\r\n/g, "").trim(), "base64").toString("utf8");
  // 添付なしのメール（本文だけ）
  const body = all.replace(/\r\n/g, "").trim();
  try { const d = Buffer.from(body, "base64").toString("utf8"); if (/[ぁ-んァ-ン一-龥]/.test(d)) return d; } catch { /* そのまま */ }
  return all;
}
const lastText = () => mailText(sentMails[sentMails.length - 1] || "");
const linkOf = (text) => { const m = /https:\/\/kjk\.tadakayo\.jp\/mitsumori\.html#order=([A-Za-z0-9.\-]+)/.exec(text); return m ? m[1] : ""; };
const pairsOf = (text) => OrderLink.parseQuoteOrderParam(linkOf(text));
const PDF64 = Buffer.from("%PDF-1.4\n1 0 obj<<>>endobj\ntrailer<<>>\n%%EOF\n", "latin1").toString("base64");
const DELIVERY = { company: "テスト法人", officeName: "事業所", postalCode: "100-0001", address: "東京都千代田区1-1", contactName: "担当", phone: "0300000000" };
const acceptBody = (pair, o = {}) => ({ quoteId: pair.quoteId, quoteToken: pair.quoteToken, agreedName: "発注 太郎", agreedPolicy: true,
  payMethod: "after", delivery: DELIVERY, consent: { agreed: true, version: CUR_CONSENT }, ...o });
const latestQuoteOfCase = async (caseId) => {
  const s = await db.collection("quotes").where("caseId", "==", caseId).get();
  return s.docs.map((d) => ({ id: d.id, ...d.data() })).sort((a, b) => (b.version || 0) - (a.version || 0))[0];
};

const caseDoc = (n, o = {}) => ({ caseNumber: n, status: 2, officeName: `事業所${n}`, corpName: "テスト法人", contactName: "担当 花子",
  contactEmail: `office${n}@example.test`, createdAt: TS.now(), updatedAt: TS.now(), ...o });
async function seed(items) { const b = db.batch(); for (const [ref, d] of items) b.set(ref, d); await b.commit(); }
await seed([
  [db.collection("users").doc(STAFF), { active: true, role: "staff", name: "職員" }],
  [db.collection("_counters").doc("shipments"), { value: 100 }],
  [cd("S1"), caseDoc(9001)], [cd("S2"), caseDoc(9002)], [cd("S3"), caseDoc(9003)], [cd("S4"), caseDoc(9004)],
  [cd("G1"), caseDoc(9011, { contactEmail: "group@example.test" })], [cd("G2"), caseDoc(9012, { contactEmail: "group@example.test" })],
]);
const create = async (caseId, sendMail = false) => {
  const r = await call("staffCreateQuote", { caseId, plan: "houmon", btQty: 2, usbQty: 0, btExtra: 0, usbExtra: 0, sendMail });
  if (!r.ok) throw new Error("staffCreateQuote: " + r.msg);
  return { id: r.r.quoteId, ...(await get(qd(r.r.quoteId))) };
};

// ---------- A ----------
section("A. スイッチがオフ: 今までどおり");
await setSwitch(false);
{
  const q = await create("S1");
  check("スタッフが作った見積もりに鍵（accessToken）がある", /^[0-9a-f]{32}$/.test(q.accessToken || ""));
  const before = sentMails.length;
  const r = await call("saveQuotePdf", { quoteId: q.id, pdfBase64: PDF64 });
  check("saveQuotePdf: メールを送った", r.ok && r.r.mailed === true && sentMails.length === before + 1, JSON.stringify(r));
  const text = lastText();
  check("オフ: アドレスなし・今までの締めの文（ご返信いただければ承ります）", !linkOf(text) && text.includes("ご返信いただければ承ります") && text.includes(OrderLink.quoteMailOrderGuide({})), text.slice(-400));
  const g = await http("getQuoteForOrder", { quotes: [{ quoteId: q.id, quoteToken: q.accessToken }] });
  check("getQuoteForOrder（オフ）: ng order_by_consent_off・見積もりの中身も条文も返さない",
    g.status === 200 && g.body.status === "ng" && g.body.code === "order_by_consent_off" && !g.body.entries && !g.body.consentDocument, JSON.stringify(g.body));
}

// ---------- B・C ----------
section("B・C. スイッチがオン: 再送メールのアドレスから開いて、承諾書に同意して発注");
await setSwitch(true);
{
  const q = await latestQuoteOfCase("S1");
  const r = await call("resendQuoteMail", { quoteId: q.id });
  check("resendQuoteMail: 送れた", r.ok, JSON.stringify(r));
  const text = lastText();
  const pairs = pairsOf(text);
  check("オン: メールに発注のアドレス（この見積もりのIDと鍵）", pairs && pairs.length === 1 && pairs[0].quoteId === q.id && pairs[0].quoteToken === q.accessToken, linkOf(text));
  check("オン: 紙の承諾書も可・有効期限・転送しない、の案内", text.includes("紙の承諾書でのご発注も承ります") && /有効期限（\d{4}-\d{2}-\d{2}）まで/.test(text) && text.includes("転送しないでください"));
  check("オン: 「ご返信いただければ承ります」の文は無い", !text.includes("ご返信いただければ承ります"));

  const bad = await http("getQuoteForOrder", { quotes: [{ quoteId: q.id, quoteToken: "0".repeat(32) }] });
  check("鍵違い: 404 not_found（中身を返さない）", bad.status === 404 && bad.body.code === "not_found" && !bad.body.entries, JSON.stringify(bad.body));
  const none = await http("getQuoteForOrder", { quotes: [{ quoteId: "nosuchquote", quoteToken: q.accessToken }] });
  check("無い見積もり: 404 not_found（鍵違いと同じ応答）", none.status === 404 && none.body.code === "not_found");
  const shape = await http("getQuoteForOrder", { quotes: [{ quoteId: q.id, quoteToken: "tok" }] });
  check("形が違う: 400", shape.status === 400);

  const g = await http("getQuoteForOrder", { quotes: pairs });
  const e = (g.body.entries || [])[0] || {};
  check("getQuoteForOrder: ok・今の版の条文の全文・見積もりの内容（見積番号・金額）", g.body.status === "ok" && g.body.orderByConsent === true
    && g.body.consentDocument && g.body.consentDocument.version === CUR_CONSENT && Array.isArray(g.body.consentDocument.sections)
    && e.estNo === q.estNo && e.amounts && e.amounts.totalIncl === q.amounts.totalIncl && !!e.validUntil, JSON.stringify(g.body).slice(0, 300));
  check("getQuoteForOrder: 鍵・連絡先を応答に入れない", !JSON.stringify(g.body).includes(q.accessToken) && !JSON.stringify(g.body).includes("office9001@"));

  const a = await http("acceptQuote", acceptBody(pairs[0]));
  check("acceptQuote（リンクの見積もり）: ok・承諾書のアドレス", a.status === 200 && a.body.status === "ok" && /\/consent\?t=/.test(a.body.consentUrl || ""), JSON.stringify(a.body));
  const q2 = await get(qd(q.id));
  check("見積もりは accepted（承諾書の道 consent_web）", q2.status === "accepted" && q2.acceptedVia === "consent_web", `${q2.status} ${q2.acceptedVia}`);
  const cs = await consentsOf("S1");
  check("承諾書の記録が1件（web_order・署名者名・見積もりの焼き込み）", cs.length === 1 && cs[0].signed.method === "web_order" && cs[0].signed.name === "発注 太郎"
    && cs[0].quotes[0].quoteId === q.id, JSON.stringify(cs.map((c) => c.signed)));
  const c = await get(cd("S1"));
  check("案件は受注確定（状態3）", Number(c.status) === 3, String(c.status));

  const again = await http("getQuoteForOrder", { quotes: pairs });
  check("もう一度開く: already・承諾書のアドレス", again.body.status === "already" && again.body.consentUrl === a.body.consentUrl, JSON.stringify(again.body));
  const twice = await http("acceptQuote", acceptBody(pairs[0]));
  check("二重送信: already（2件目の承諾書を作らない）", twice.body.status === "already" && (await consentsOf("S1")).length === 1, JSON.stringify(twice.body));
  await call("resendQuoteMail", { quoteId: q.id });
  check("申込済みの見積もりの再送メールにはアドレスを載せない", !linkOf(lastText()) && lastText().includes("ご返信いただければ承ります"));
}

// ---------- D ----------
section("D. 改版: 古い版のアドレスでは同意できない・新しい版のお知らせに新しいアドレス");
{
  const v1 = await create("S2");
  const oldPair = { quoteId: v1.id, quoteToken: v1.accessToken };
  const before = sentMails.length;
  const r = await call("reviseQuote", { quoteId: v1.id, plan: "houmon", btQty: 3, usbQty: 0, btExtra: 0, usbExtra: 0, reason: "台数の変更", sendMail: true });
  check("reviseQuote: ok・お知らせメールを送った", r.ok && r.r.mailed === true && sentMails.length === before + 1, JSON.stringify(r));
  const pairs = pairsOf(lastText());
  check("お知らせメールに新しい版のアドレス", pairs && pairs[0].quoteId === r.r.quoteId && pairs[0].quoteId !== v1.id, linkOf(lastText()));
  const g = await http("getQuoteForOrder", { quotes: [oldPair] });
  check("古い版のアドレス: ng（not_issued）", g.body.status === "ng" && g.body.code === "not_issued" && !g.body.consentDocument, JSON.stringify(g.body));
  const a = await http("acceptQuote", acceptBody(oldPair));
  check("古い版で acceptQuote: 断る（409 not_issued）・承諾書なし", a.status === 409 && a.body.code === "not_issued" && (await consentsOf("S2")).length === 0, JSON.stringify(a.body));
  const gNew = await http("getQuoteForOrder", { quotes: pairs });
  check("新しい版のアドレス: ok", gNew.body.status === "ok" && gNew.body.entries[0].version === 2, JSON.stringify(gNew.body).slice(0, 200));
}

// ---------- E ----------
section("E. 期限切れ");
{
  const q = await create("S3");
  await qd(q.id).update({ validUntil: TS.fromMillis(Date.now() - 60000) });
  const pair = { quoteId: q.id, quoteToken: q.accessToken };
  const g = await http("getQuoteForOrder", { quotes: [pair] });
  check("getQuoteForOrder: ng expired", g.body.status === "ng" && g.body.code === "expired", JSON.stringify(g.body));
  // 2026-12-17: 期限切れの見積もりは事業所へ送らない（PDFは保存し、メールは送らずに status:"expired" を返す）
  const before = sentMails.length;
  const sv = await call("saveQuotePdf", { quoteId: q.id, pdfBase64: PDF64 });
  check("期限切れの見積もりはメールを送らない（status expired・mailed false）", sv.ok && sv.r.status === "expired" && sv.r.mailed === false && sentMails.length === before, JSON.stringify(sv));
  const a = await http("acceptQuote", acceptBody(pair));
  check("acceptQuote: 断る（409 expired）", a.status === 409 && a.body.code === "expired", JSON.stringify(a.body));
}

// ---------- F ----------
section("F. まとめ見積もり: 1通のメールに1つのアドレス → 全事業所を1回で受注確定");
{
  const tokA = "a".repeat(32), tokB = "b".repeat(32);
  const base = (caseId, n, tok, idx) => ({
    caseId, caseNumber: n, estNo: `EST-G-${n}`, version: 1, status: "issued", plan: "houmon", planLabel: "訪問系",
    items: [{ sku: "cir415a-01", connector: null, subsidyQty: 2, extraQty: 0 }],
    amounts: { readers: 46200, accompanyFee: 33000, discount: 0, subsidyPartTotal: 79200, extraPartTotal: 0, totalIncl: 79200, grantAmt: 64000, selfPay: 15200 },
    validUntil: TS.fromMillis(Date.now() + 10 * 86400000), contactEmail: "group@example.test", contactName: "担当 花子",
    officeName: `事業所${n}`, corpName: "テスト法人", officeId: null, accessToken: tok, groupId: "GRP1", groupIndex: idx, groupSize: 2,
    pdfPath: null, pdfUrl: null, mailedAt: null, mailedTo: null, createdVia: "web", createdAt: TS.now(),
  });
  await seed([[qd("GA"), base("G1", 9011, tokA, 0)], [qd("GB"), base("G2", 9012, tokB, 1)]]);
  const r = await http("sendQuotePdf", { pdfs: [{ quoteId: "GA", quoteToken: tokA, pdfBase64: PDF64 }, { quoteId: "GB", quoteToken: tokB, pdfBase64: PDF64 }] });
  check("sendQuotePdf（まとめ）: 1通送った", r.status === 200 && r.body.mailed === true, JSON.stringify(r.body));
  const text = lastText();
  const pairs = pairsOf(text);
  check("まとめ: 1つのアドレスに2事業所", pairs && pairs.length === 2 && pairs[0].quoteId === "GA" && pairs[1].quoteId === "GB", linkOf(text));
  check("まとめ: 「このお見積もり（2事業所分）」", text.includes("このお見積もり（2事業所分）の内容"));
  const g = await http("getQuoteForOrder", { quotes: pairs });
  check("getQuoteForOrder（まとめ）: ok・2件", g.body.status === "ok" && g.body.entries.length === 2, JSON.stringify(g.body).slice(0, 200));
  const a = await http("acceptQuote", { quotes: pairs, deliveryMode: "each", delivery: {}, agreedName: "発注 花子", agreedPolicy: true,
    payMethod: "after", consent: { agreed: true, version: CUR_CONSENT } });
  check("acceptQuote（まとめ）: ok・2件", a.status === 200 && a.body.status === "ok" && a.body.results.length === 2, JSON.stringify(a.body));
  const cs = await consentsOf("G1");
  check("承諾書は1件に2事業所", cs.length === 1 && cs[0].quotes.length === 2 && cs[0].caseIds.includes("G2"), JSON.stringify(cs.map((c) => c.caseIds)));
  check("2件とも accepted", (await get(qd("GA"))).status === "accepted" && (await get(qd("GB"))).status === "accepted");
}

// ---------- G ----------
section("G. スタッフの案内メールにもアドレス・メールのあとでスイッチを切ると発注できない");
{
  const before = sentMails.length;
  const q = await create("S4", true);
  check("staffCreateQuote（sendMail）: 案内メールを送った", sentMails.length === before + 1);
  const text = lastText();
  const pairs = pairsOf(text);
  check("案内メールにこの見積もりのアドレス・紙の承諾書の案内", pairs && pairs[0].quoteId === q.id && text.includes("紙の承諾書でのご発注や、ご相談は"), text.slice(-500));
  await setSwitch(false);
  const g = await http("getQuoteForOrder", { quotes: pairs });
  check("スイッチを切ったあと: getQuoteForOrder は order_by_consent_off", g.body.status === "ng" && g.body.code === "order_by_consent_off");
  const a = await http("acceptQuote", acceptBody(pairs[0]));
  check("スイッチを切ったあと: 同意の印つきの acceptQuote は 409（設定が変わった）・承諾書なし",
    a.status === 409 && a.body.code === "order_by_consent_off" && (await consentsOf("S4")).length === 0 && (await get(qd(q.id))).status === "issued", JSON.stringify(a.body));
  const before2 = sentMails.length;
  await call("staffCreateQuote", { caseId: "S4", plan: "houmon", btQty: 1, usbQty: 0, btExtra: 0, usbExtra: 0, sendMail: true });
  const t2 = lastText();
  check("オフ: 案内メールは今までの文面（アドレスなし）", sentMails.length === before2 + 1 && !linkOf(t2) && t2.includes("このメールへの返信でご相談・お申し込みを承ります。"));
}

console.log(results.join("\n"));
console.log(`\n合計: ${pass}/${pass + fail} 合格`);
process.exit(fail ? 1 : 0);
