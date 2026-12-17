// 見積書を送る前の確認画面の「詳細を見る」＝ resendQuoteMail の dryRun（2026-12-13 画面の改良 第3弾 U8）を、Firestore・Storage のエミュレータで確かめる。
// 本番には繋がない（demo- プロジェクト・外への通信は止める・Gmail は送ったことにして中身を控えるだけ）。
//
//   A. 初回の下見（flow:"pdf"・PDF 未保存でも返る）: 宛先・cc・件名（【再送】なし）・本文・添付名を返し、何も送らず・何も書かず・1日の上限（_rateLimit）にも数えない
//      → そのあと本物の saveQuotePdf が送る件名・本文・添付名・宛先・cc が、下見とまったく同じ
//   B. 再送の下見（PDF 保存済み・送付済み）: 件名に【再送】。宛先は to の指定（案件のいまのメール）が優先。本物の resendQuoteMail が送る内容と同じ
//   C. 守り: PDF 未保存の再送の下見は本物と同じく断る・宛先の形が不正は断る・閲覧のみ・未登録は下見も使えない
//   D. 発注のアドレス（スイッチオン）が入る見積もりも、下見と本物の本文が同じ（読むだけの判定を共有している）
//   E. 期限切れ（status は issued のまま validUntil が今以前・2026-12-17）: resendQuoteMail は本送信も下見も断る。saveQuotePdf は mail:true だと
//      PDF は保存してメールは送らず status:"expired"・mailed:false を返す。mail:false（保存のみ）は今までどおり。期限内・延ばしたあとは送れる
//
// 実行: firebase emulators:exec --only firestore,storage --project demo-quote-send-preview-test "node scripts/test-quote-send-preview-emu.mjs"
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
process.env.GCLOUD_PROJECT ||= "demo-quote-send-preview-test";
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
const PDF64 = Buffer.from("%PDF-1.4\n1 0 obj<<>>endobj\ntrailer<<>>\n%%EOF\n", "latin1").toString("base64");
const subjectOf = (raw) => {
  const m = /\r\nSubject: =\?UTF-8\?B\?([^?]+)\?=/.exec(raw);
  return m ? Buffer.from(m[1], "base64").toString("utf8") : "";
};
const headerOf = (raw, name) => { const m = new RegExp(`\\r\\n${name}: ([^\\r]*)`).exec(raw); return m ? m[1] : ""; };
const attachOf = (raw) => { const m = /Content-Disposition: attachment; filename="([^"]+)"/.exec(raw); return m ? m[1] : ""; };
const caseDoc = (n, o = {}) => ({ caseNumber: n, status: 2, officeName: `事業所${n}`, corpName: "テスト法人", contactName: "担当 花子",
  contactEmail: `office${n}@example.test`, createdAt: TS.now(), updatedAt: TS.now(), ...o });
async function seed(items) { const b = db.batch(); for (const [ref, d] of items) b.set(ref, d); await b.commit(); }
const callAs = async (email, name, data) => {
  try { return { ok: true, r: await fns[name].run({ auth: { uid: "uid-" + email, token: { email, name: email } }, data, rawRequest: {} }) }; }
  catch (e) { return { ok: false, code: e.code, msg: e.message }; }
};
await seed([
  [db.collection("users").doc(STAFF), { active: true, role: "staff", name: "職員" }],
  [db.collection("users").doc("viewer@tadakayo.jp"), { active: true, role: "viewer", name: "閲覧" }],
  [db.collection("_counters").doc("shipments"), { value: 100 }],
  [cd("P1"), caseDoc(9101)], [cd("P2"), caseDoc(9102)],
]);
const create = async (caseId) => {
  const r = await call("staffCreateQuote", { caseId, plan: "houmon", btQty: 2, usbQty: 0, btExtra: 0, usbExtra: 0, sendMail: false });
  if (!r.ok) throw new Error("staffCreateQuote: " + r.msg);
  return { id: r.r.quoteId, ...(await get(qd(r.r.quoteId))) };
};
const count = async (col) => (await db.collection(col).get()).size;
const snapshotState = async (qid, caseId) => JSON.stringify([
  await get(qd(qid)), await count("activities"), await count("_rateLimit"), await get(cd(caseId)), sentMails.length,
], (k, v) => (v && typeof v.toMillis === "function" ? v.toMillis() : v));

// ---------- A ----------
section("A. 初回の下見（flow:pdf）と、本物の saveQuotePdf の同一性");
await setSwitch(false);
const qA = await create("P1");
{
  const before = await snapshotState(qA.id, "P1");
  const d = await call("resendQuoteMail", { quoteId: qA.id, dryRun: true, flow: "pdf" });
  check("下見が返る（PDF 未保存でも）", d.ok && d.r.dryRun === true && d.r.flow === "pdf", JSON.stringify(d));
  const r = d.r || {};
  check("宛先は見積もりの contactEmail・cc は事務局・添付は 見積番号.pdf", r.to === "office9101@example.test" && r.cc === "kjk-staff@tadakayo.jp" && r.attachmentName === `${qA.estNo}.pdf`, JSON.stringify(r).slice(0, 200));
  check("件名に【再送】なし・見積番号入り", r.subject === `【NPO法人タダカヨ】お見積書（${qA.estNo}）をお送りします`, r.subject);
  check("本文に見積番号・版・プラン・署名", String(r.text).includes(`見積番号: ${qA.estNo}（第${qA.version}版）`) && r.text.includes("kjk-staff@tadakayo.jp"));
  check("下見は何も送らない・何も書かない（見積もり・対応記録・案件・メール数）・1日の上限（_rateLimit）にも数えない", (await snapshotState(qA.id, "P1")) === before);
  const d2 = await call("resendQuoteMail", { quoteId: qA.id, dryRun: true, flow: "pdf" });
  check("下見を2回しても同じ・やはり何も増えない", d2.ok && d2.r.text === r.text && (await snapshotState(qA.id, "P1")) === before);
  check("rateLimit の文書は1件も無い", (await count("_rateLimit")) === 0);

  const real = await call("saveQuotePdf", { quoteId: qA.id, pdfBase64: PDF64 });
  check("本物の saveQuotePdf: 送った", real.ok && real.r.mailed === true && sentMails.length === 1, JSON.stringify(real));
  const raw = sentMails[0] || "";
  check("本物の件名＝下見の件名", subjectOf(raw) === r.subject, subjectOf(raw));
  check("本物の本文＝下見の本文（一字一句）", lastText() === r.text);
  check("本物の添付名・宛先・cc＝下見", attachOf(raw) === r.attachmentName && headerOf(raw, "To") === r.to && headerOf(raw, "Cc") === r.cc, `${attachOf(raw)} ${headerOf(raw, "To")} ${headerOf(raw, "Cc")}`);
}

// ---------- B ----------
section("B. 再送の下見（保存済み・送付済み）と、本物の resendQuoteMail の同一性");
{
  const qid = qA.id;
  const before = await snapshotState(qid, "P1");
  const d = await call("resendQuoteMail", { quoteId: qid, to: "  NEW@Example.test ", dryRun: true });
  const r = d.r || {};
  check("再送の下見: 件名の頭に【再送】", d.ok && r.flow === "resend" && r.subject === `【再送】【NPO法人タダカヨ】お見積書（${qA.estNo}）をお送りします`, JSON.stringify(d).slice(0, 200));
  check("宛先は to の指定が優先（空白なし）", r.to === "NEW@Example.test", r.to);
  check("送付済みの印（alreadyMailed）", r.alreadyMailed === true);
  check("下見は何も送らず・書かない", (await snapshotState(qid, "P1")) === before);
  const n0 = sentMails.length, acts0 = await count("activities");
  const real = await call("resendQuoteMail", { quoteId: qid, to: "NEW@Example.test" });
  check("本物の再送: 送れた・メール1通・対応記録1件", real.ok && sentMails.length === n0 + 1 && (await count("activities")) === acts0 + 1, JSON.stringify(real));
  const raw = sentMails[sentMails.length - 1];
  check("本物の件名・本文・宛先・添付名・cc＝下見", subjectOf(raw) === r.subject && lastText() === r.text && headerOf(raw, "To") === r.to && attachOf(raw) === r.attachmentName && headerOf(raw, "Cc") === r.cc);
  const dNoTo = await call("resendQuoteMail", { quoteId: qid, dryRun: true });
  check("to を省くと見積もりの contactEmail", dNoTo.ok && dNoTo.r.to === "office9101@example.test");
  const dPdfSent = await call("resendQuoteMail", { quoteId: qid, dryRun: true, flow: "pdf" });
  check("送付済みの見積もりを初回の流れで下見: 【再送】は付けない・alreadyMailed で知らせる（本物の saveQuotePdf は送らない）",
    dPdfSent.ok && !dPdfSent.r.subject.startsWith("【再送】") && dPdfSent.r.alreadyMailed === true);
}

// ---------- C ----------
section("C. 守り");
{
  const q = await create("P2");
  const before = await snapshotState(q.id, "P2");
  const noPdf = await call("resendQuoteMail", { quoteId: q.id, dryRun: true });
  const realNoPdf = await call("resendQuoteMail", { quoteId: q.id });
  check("PDF 未保存の再送の下見は、本物と同じく断る（failed-precondition）", !noPdf.ok && noPdf.code === "failed-precondition" && !realNoPdf.ok && realNoPdf.code === noPdf.code, JSON.stringify([noPdf, realNoPdf]));
  const bad = await call("resendQuoteMail", { quoteId: q.id, dryRun: true, flow: "pdf", to: "x" });
  check("flow:pdf の宛先は見積もりのメール（to の指定は読まない）", bad.ok && bad.r.to === "office9102@example.test", JSON.stringify(bad));
  await qd(q.id).update({ contactEmail: "not-an-email" });
  const bad2 = await call("resendQuoteMail", { quoteId: q.id, dryRun: true, flow: "pdf" });
  check("宛先の形が不正は断る（invalid-argument）", !bad2.ok && bad2.code === "invalid-argument", JSON.stringify(bad2));
  const none = await call("resendQuoteMail", { quoteId: "nosuch", dryRun: true });
  check("無い見積もりは not-found", !none.ok && none.code === "not-found");
  const v = await callAs("viewer@tadakayo.jp", "resendQuoteMail", { quoteId: q.id, dryRun: true, flow: "pdf" });
  check("閲覧のみは下見も使えない（permission-denied）", !v.ok && v.code === "permission-denied", JSON.stringify(v));
  const u = await callAs("stranger@tadakayo.jp", "resendQuoteMail", { quoteId: q.id, dryRun: true, flow: "pdf" });
  check("未登録は下見も使えない", !u.ok && u.code === "permission-denied");
  const o = await callAs("x@example.com", "resendQuoteMail", { quoteId: q.id, dryRun: true });
  check("社外のアドレスは使えない", !o.ok && o.code === "permission-denied");
  check("断った呼び出しは何も書いていない（メール数・上限）", sentMails.length === 2 && (await count("_rateLimit")) === 0 && before.length > 0);
  const strict = await call("resendQuoteMail", { quoteId: q.id, dryRun: "true", flow: "pdf" });
  check("dryRun は真偽値 true のときだけ（文字列 \"true\" で下見扱いにしない＝本物の送信の道へ。PDF 無しなので断られ、送らない）", !strict.ok && sentMails.length === 2, JSON.stringify(strict));
}

// ---------- D ----------
section("D. 発注のアドレス（スイッチオン）が入る見積もりも、下見と本物が同じ");
await setSwitch(true);
{
  await seed([[cd("P3"), caseDoc(9103)]]);
  const q = await create("P3");
  const d = await call("resendQuoteMail", { quoteId: q.id, dryRun: true, flow: "pdf" });
  check("下見の本文に発注のアドレスが入る", d.ok && /https:\/\/kjk\.tadakayo\.jp\/mitsumori\.html#order=/.test(d.r.text), String(d.r && d.r.text).slice(-300));
  const real = await call("saveQuotePdf", { quoteId: q.id, pdfBase64: PDF64 });
  check("本物の本文＝下見の本文（アドレスも同じ）", real.ok && lastText() === d.r.text);
}

// ---------- E ----------
section("E. 期限切れの見積もりは送らない（resendQuoteMail・saveQuotePdf）");
await setSwitch(false);
{
  await seed([[cd("P4"), caseDoc(9104)]]);
  const q = await create("P4");
  const PAST = TS.fromMillis(Date.now() - 3600000), FUT = TS.fromMillis(Date.now() + 10 * 86400000);
  await qd(q.id).update({ validUntil: PAST, pdfPath: "quotes/P4/dummy.pdf" }); // status は issued のまま
  const n0 = sentMails.length, acts0 = await count("activities");
  const real = await call("resendQuoteMail", { quoteId: q.id });
  check("本送信は断る（failed-precondition・有効期限（YYYY-MM-DD）を過ぎている・「内容を変更する」）", !real.ok && real.code === "failed-precondition" && /有効期限（\d{4}-\d{2}-\d{2}）を過ぎているため送れません/.test(real.msg) && /内容を変更する/.test(real.msg), JSON.stringify(real));
  const dry = await call("resendQuoteMail", { quoteId: q.id, dryRun: true });
  check("下見も断る", !dry.ok && dry.code === "failed-precondition", JSON.stringify(dry));
  const dryPdf = await call("resendQuoteMail", { quoteId: q.id, dryRun: true, flow: "pdf" });
  check("初回の流れの下見も断る", !dryPdf.ok && dryPdf.code === "failed-precondition", JSON.stringify(dryPdf));
  check("断ったあと何も送らず・書いていない", sentMails.length === n0 && (await count("activities")) === acts0 && !(await get(qd(q.id))).mailedAt);
  const mailTrue = await call("saveQuotePdf", { quoteId: q.id, pdfBase64: PDF64 });
  check("saveQuotePdf mail:true: PDFは保存・メールは送らない（status expired・code expired・mailed false・理由の文）",
    mailTrue.ok && mailTrue.r.status === "expired" && mailTrue.r.code === "expired" && mailTrue.r.mailed === false && /有効期限（\d{4}-\d{2}-\d{2}）を過ぎている/.test(mailTrue.r.message) && !!mailTrue.r.pdfUrl, JSON.stringify(mailTrue));
  const after = await get(qd(q.id));
  check("PDFの保存先は書いた・送付済みの印は付けない・メール0通・対応記録0件", !!after.pdfPath && after.pdfPath !== "quotes/P4/dummy.pdf" && !after.mailedAt && sentMails.length === n0 && (await count("activities")) === acts0, JSON.stringify(after));
  const saveOnly = await call("saveQuotePdf", { quoteId: q.id, pdfBase64: PDF64, mail: false });
  check("saveQuotePdf mail:false（保存のみ）は期限切れでも今までどおり", saveOnly.ok && saveOnly.r.status === "ok" && saveOnly.r.mailed === false, JSON.stringify(saveOnly));
  // 申し込み済み（accepted）は期限切れに数えない（再送の道は今のまま）
  await qd(q.id).update({ status: "accepted" });
  const acc = await call("resendQuoteMail", { quoteId: q.id, dryRun: true });
  check("申し込み済みは期限が過ぎていても断らない", acc.ok, JSON.stringify(acc));
  // 新しい版（期限を延ばした）なら送れる
  await qd(q.id).update({ status: "issued", validUntil: FUT });
  const ok = await call("saveQuotePdf", { quoteId: q.id, pdfBase64: PDF64 });
  check("期限内なら saveQuotePdf は送る", ok.ok && ok.r.mailed === true && sentMails.length === n0 + 1, JSON.stringify(ok));
  const ok2 = await call("resendQuoteMail", { quoteId: q.id, dryRun: true });
  check("期限内なら下見も返る", ok2.ok && ok2.r.dryRun === true, JSON.stringify(ok2));
  // 古い版（superseded・2026-12-17 次田さん決定）: 送らない。期限切れでも「新しい版があります」を先に出す
  const SUP = "新しい版があります。新しい版をお送りください（この見積もりは古い版です）";
  await qd(q.id).update({ status: "superseded", mailedAt: null, validUntil: PAST });
  const m1 = sentMails.length, a1 = await count("activities");
  const sReal = await call("resendQuoteMail", { quoteId: q.id });
  const sDry = await call("resendQuoteMail", { quoteId: q.id, dryRun: true });
  check("古い版は本送信も下見も断る（期限切れでも古い版の文）", !sReal.ok && sReal.code === "failed-precondition" && sReal.msg === SUP && !sDry.ok && sDry.msg === SUP, JSON.stringify([sReal, sDry]));
  const sMail = await call("saveQuotePdf", { quoteId: q.id, pdfBase64: PDF64 });
  check("古い版の saveQuotePdf mail:true: PDFは保存・メールは送らない（status・code superseded・文）", sMail.ok && sMail.r.status === "superseded" && sMail.r.code === "superseded" && sMail.r.mailed === false && sMail.r.message === SUP, JSON.stringify(sMail));
  check("古い版: 何も送らず・対応記録も送付済みの印も無い", sentMails.length === m1 && (await count("activities")) === a1 && !(await get(qd(q.id))).mailedAt);
  const sOnly = await call("saveQuotePdf", { quoteId: q.id, pdfBase64: PDF64, mail: false });
  check("古い版でも「PDFを保存のみ」はできる", sOnly.ok && sOnly.r.status === "ok", JSON.stringify(sOnly));
}

console.log(results.join("\n"));
console.log(`\n合計: ${pass}/${pass + fail} 合格${fail ? `（${fail} 件不合格）` : ""}`);
process.exit(fail ? 1 : 0);
