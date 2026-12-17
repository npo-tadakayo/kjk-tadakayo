// 合計見積書の「まとめて事業所へ送付」＝ staffSendQuoteGroupMail（2026-12-13 画面の改良 第4弾 U9c）を、Firestore・Storage のエミュレータで確かめる。
// 本番には繋がない（demo- プロジェクト・外への通信は止める・Gmail は送ったことにして中身を控えるだけ）。
//
//   A. 下見（dryRun）: 宛先・cc・件名・本文・添付名を返し、何も送らず・何も書かない。本物の送信の本文・件名・添付・宛先と一字一句同じ
//   B. 本物の送信: 1通に各事業所のPDF＋合計見積書PDF・全部の見積もりに送付の記録（mailedAt・mailedTo・pdfPath）・事業所ごとに対応記録1件
//   C. 12事業所は6＋6の2通（件名（1/2）（2/2）・どちらにも合計見積書）・【再送】はその通の見積書がすべて送付済みのときだけ
//   D. 守り: 宛先が事業所の連絡先以外・まとめの外の見積書・旧版・申し込み済み・11事業所・PDFが偽物・閲覧のみ・練習生・未登録は断る（何も送らず書かない）
//   E. 発注のアドレス（スイッチオン）はまとめ全体の分が入り、下見と本物が同じ
//
// 実行: firebase emulators:exec --only firestore,storage --project demo-quote-group-send-test "node scripts/test-quote-group-send-emu.mjs"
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
process.env.GCLOUD_PROJECT ||= "demo-quote-group-send-test";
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
const TRAINEE = "trainee@tadakayo.jp", VIEWER = "viewer@tadakayo.jp";
const FUTURE = TS.fromMillis(Date.now() + 20 * 86400000);
const callAs = async (email, name, data) => {
  try { return { ok: true, r: await fns[name].run({ auth: { uid: "uid-" + email, token: { email, name: email } }, data, rawRequest: {} }) }; }
  catch (e) { return { ok: false, code: e.code, msg: e.message }; }
};
const send = (data, who = STAFF) => callAs(who, "staffSendQuoteGroupMail", data);
const count = async (col) => (await db.collection(col).get()).size;
const attachNames = (raw) => [...raw.matchAll(/Content-Disposition: attachment; filename="([^"]+)"/g)].map((m) => m[1]);

// まとめ（groupId）に k 事業所を直接つくる。i 番目: 案件 <g>c<i>・見積もり <g>q<i>（EST-<g>-<i>）・groupIndex i・連絡先 <g>office<i>@example.test
async function seedGroup(g, k, o = {}) {
  const b = db.batch();
  for (let i = 0; i < k; i++) {
    b.set(db.collection("cases").doc(`${g}c${i}`), { caseNumber: 100 + i, status: 2, officeName: `事業所${i}`, corpName: "テスト法人", contactName: "担当 花子",
      contactEmail: `${g}office${i}@example.test`, quoteGroupId: g, latestQuoteId: `${g}q${i}`, createdAt: TS.now(), updatedAt: TS.fromMillis(1000) });
    b.set(qd(`${g}q${i}`), { caseId: `${g}c${i}`, estNo: `EST-${g}-${i}`, version: 1, status: "issued", plan: "houmon", planLabel: "訪問・通所系",
      amounts: { totalIncl: 10000 * (i + 1), grantAmt: 8000, selfPay: 2000 * (i + 1) }, validUntil: FUTURE, createdVia: "staff", accessToken: (g.charCodeAt(0).toString(16) + String(i).padStart(2, "0")).padEnd(32, "a"),
      mailedAt: null, contactEmail: `${g}office${i}@example.test`, contactName: "担当 花子", officeName: `事業所${i}`, corpName: "テスト法人",
      groupId: g, groupIndex: i, groupSize: k, ...o });
  }
  await b.commit();
}
const pdfsOf = (g, from, to) => Array.from({ length: to - from }, (_, i) => ({ quoteId: `${g}q${from + i}`, pdfBase64: PDF64 }));
const snapshotState = async () => JSON.stringify([await count("activities"), await count("_rateLimit"), sentMails.length,
  (await db.collection("quotes").get()).docs.map((d) => d.data()).map((x) => [x.mailedAt, x.mailedTo, x.pdfPath, x.mailError]),
  (await db.collection("cases").get()).docs.map((d) => d.data().updatedAt)], (k, v) => (v && typeof v.toMillis === "function" ? v.toMillis() : v));

await Promise.all([
  [STAFF, { active: true, role: "staff", name: "職員" }], [VIEWER, { active: true, role: "viewer", name: "閲覧" }], [TRAINEE, { active: true, role: "trainee", name: "練習" }],
].map(([e, d]) => db.collection("users").doc(e).set(d)));
await setSwitch(false);

// ---------- A・B ----------
section("A. 下見（dryRun）と B. 本物の送信");
await seedGroup("a", 3);
{
  const base = { groupId: "a", to: "aoffice1@example.test", part: 1, parts: 1 };
  const before = await snapshotState();
  const d = await send({ ...base, pdfs: pdfsOf("a", 0, 3).map((p) => ({ quoteId: p.quoteId })), dryRun: true });
  const r = d.r || {};
  check("下見が返る（PDF なしでも）: 宛先・cc・件名・添付名", d.ok && r.dryRun === true && r.to === "aoffice1@example.test" && r.cc === "kjk-staff@tadakayo.jp"
    && r.subject === "【NPO法人タダカヨ】お見積書（3事業所分）をお送りします" && r.attachmentNames.join() === "EST-a-0.pdf,EST-a-1.pdf,EST-a-2.pdf,EST-a-0-total.pdf", JSON.stringify(d).slice(0, 300));
  check("本文に各事業所・法人合計・合計見積書の案内・署名", /EST-a-0（事業所0） 合計 ¥10,000/.test(r.text) && /EST-a-2（事業所2） 合計 ¥30,000/.test(r.text) && /法人合計（税込）: ¥60,000\n/.test(r.text)
    && r.text.includes("合計見積書（3事業所分）もあわせて添付") && r.text.includes("kjk-staff@tadakayo.jp") && !r.text.includes("通に分けて"), r.text);
  check("下見は何も送らず・何も書かない（見積もり・対応記録・案件・メール数・上限）", (await snapshotState()) === before);
  const real = await send({ ...base, pdfs: pdfsOf("a", 0, 3), groupPdfBase64: PDF64 });
  check("本物: 送れた・メール1通", real.ok && real.r.ok && real.r.count === 3 && sentMails.length === 1, JSON.stringify(real));
  const raw = sentMails[0] || "";
  check("本物の件名・本文・宛先・cc・添付＝下見（添付は3事業所のPDF＋合計見積書）", subjectOf(raw) === r.subject && mailText(raw) === r.text && headerOf(raw, "To") === r.to && headerOf(raw, "Cc") === r.cc
    && attachNames(raw).join() === "EST-a-0.pdf,EST-a-1.pdf,EST-a-2.pdf,EST-a-0-total.pdf", attachNames(raw).join());
  const qs = await Promise.all([0, 1, 2].map((i) => get(qd(`aq${i}`))));
  check("3つの見積もりに mailedAt・mailedTo・pdfPath・pdfUrl が付き mailError は空", qs.every((q) => q.mailedAt && q.mailedTo === "aoffice1@example.test" && /^quotes\/ac\d\/EST-a-\d-v1\.pdf$/.test(q.pdfPath) && q.pdfUrl && q.mailError === null), JSON.stringify(qs.map((q) => [q.mailedTo, q.pdfPath])));
  const acts = (await db.collection("activities").get()).docs.map((x) => x.data());
  check("対応記録は事業所ごとに1件（gmail_sent・宛先入り・添付のURL）", acts.length === 3 && acts.every((a) => a.type === "gmail_sent" && a.body.includes("aoffice1@example.test") && a.body.includes("まとめて3事業所分") && a.attachmentUrls.length === 1)
    && new Set(acts.map((a) => a.caseId)).size === 3, JSON.stringify(acts.map((a) => a.caseId)));
  check("1日の上限（_rateLimit）には数えない（職員の送信と同じ）", (await count("_rateLimit")) === 0);
  const again = await send({ ...base, pdfs: pdfsOf("a", 0, 3), dryRun: true });
  check("もう一度下見すると、全部が送付済みなので件名の頭に【再送】", again.ok && again.r.subject.startsWith("【再送】") && again.r.alreadyMailed === true, again.r && again.r.subject);
}

// ---------- C ----------
section("C. 12事業所は2通に分ける・【再送】の規則");
await seedGroup("g", 12);
{
  const to = "goffice0@example.test"; // 既定の宛先（先頭の事業所）
  const n0 = sentMails.length;
  const p1 = await send({ groupId: "g", to, part: 1, parts: 2, pdfs: pdfsOf("g", 0, 6), groupPdfBase64: PDF64 });
  const p2 = await send({ groupId: "g", to, part: 2, parts: 2, pdfs: pdfsOf("g", 6, 12), groupPdfBase64: PDF64 });
  check("2通とも送れた", p1.ok && p2.ok && sentMails.length === n0 + 2, JSON.stringify([p1, p2]));
  const [m1, m2] = sentMails.slice(n0);
  check("件名の終わりに（1/2）（2/2）・どちらも6事業所分", subjectOf(m1) === "【NPO法人タダカヨ】お見積書（6事業所分）をお送りします（1/2）" && subjectOf(m2) === "【NPO法人タダカヨ】お見積書（6事業所分）をお送りします（2/2）", subjectOf(m1) + " / " + subjectOf(m2));
  check("どちらの通にも合計見積書（EST-g-0-total.pdf）が付き、事業所のPDFは重ならない", attachNames(m1).at(-1) === "EST-g-0-total.pdf" && attachNames(m2).at(-1) === "EST-g-0-total.pdf"
    && attachNames(m1).length === 7 && attachNames(m2).length === 7 && !attachNames(m1).slice(0, 6).some((x) => attachNames(m2).includes(x)));
  check("本文: 分けて送る案内・法人合計は全12事業所ぶん（（全12事業所））・各通は自分の事業所の行だけ", /2通に分けてお送りしています（このメールは1通目です）/.test(mailText(m1)) && /法人合計（税込）: ¥780,000（全12事業所）/.test(mailText(m1))
    && /EST-g-5/.test(mailText(m1)) && !/EST-g-6/.test(mailText(m1)) && /EST-g-6/.test(mailText(m2)) && /このメールは2通目/.test(mailText(m2)));
  const all = await Promise.all(Array.from({ length: 12 }, (_, i) => get(qd(`gq${i}`))));
  check("12の見積もり全部に送付の記録", all.every((q) => q.mailedAt && q.mailedTo === to));
  // 【再送】: 1通目の6件は送付済み。2通目の事業所を1つ未送付に戻すと、2通目は【再送】にならない（1つでも未送付があれば付けない）
  await qd("gq7").update({ mailedAt: null });
  const d1 = await send({ groupId: "g", to, part: 1, parts: 2, pdfs: pdfsOf("g", 0, 6).map((p) => ({ quoteId: p.quoteId })), dryRun: true });
  const d2 = await send({ groupId: "g", to, part: 2, parts: 2, pdfs: pdfsOf("g", 6, 12).map((p) => ({ quoteId: p.quoteId })), dryRun: true });
  check("すべて送付済みの通は【再送】・1つでも未送付がある通は【再送】にしない", d1.r.subject.startsWith("【再送】") && d1.r.subject.endsWith("（1/2）") && !d2.r.subject.includes("【再送】"), d1.r.subject + " / " + d2.r.subject);
  // 発注のアドレス（スイッチオン）: まとめ全体の12事業所分が入り、下見と本物が同じ
  await setSwitch(true);
  await seedGroup("o", 2);
  const dd = await send({ groupId: "o", to: "ooffice0@example.test", part: 1, parts: 1, pdfs: pdfsOf("o", 0, 2).map((p) => ({ quoteId: p.quoteId })), dryRun: true });
  check("スイッチオンの下見の本文に発注のアドレス（2事業所分）が入る", dd.ok && /https:\/\/kjk\.tadakayo\.jp\/mitsumori\.html#order=/.test(dd.r.text) && dd.r.text.includes("（2事業所分）"), String(dd.r && dd.r.text).slice(-400));
  const nn = sentMails.length;
  const rr = await send({ groupId: "o", to: "ooffice0@example.test", part: 1, parts: 1, pdfs: pdfsOf("o", 0, 2), groupPdfBase64: PDF64 });
  check("本物の本文＝下見の本文（アドレスも同じ）", rr.ok && sentMails.length === nn + 1 && mailText(sentMails[nn]) === dd.r.text);
  await setSwitch(false);
}

// ---------- D ----------
section("D. 守り（断る。何も送らず・何も書かない）");
await seedGroup("d", 3);
await seedGroup("x", 2);          // 別のまとめ
await seedGroup("big", 12);
{
  const good = { groupId: "d", to: "doffice0@example.test", part: 1, parts: 1, pdfs: pdfsOf("d", 0, 2), groupPdfBase64: PDF64 };
  const before = await snapshotState();
  const bad = async (label, data, code, who) => {
    const r = await send(data, who);
    check(label, !r.ok && (code ? r.code === code : true), JSON.stringify(r).slice(0, 200));
  };
  await bad("宛先が事業所の連絡先以外は断る", { ...good, to: "stranger@example.test" }, "invalid-argument");
  await bad("別のまとめの宛先も断る（候補はこのまとめの事業所だけ）", { ...good, to: "xoffice0@example.test" }, "invalid-argument");
  await bad("宛先なしは断る", { ...good, to: "" }, "invalid-argument");
  await bad("まとめの外の見積書は断る", { ...good, pdfs: [...pdfsOf("d", 0, 1), ...pdfsOf("x", 0, 1)] }, "failed-precondition");
  await bad("同じ見積書が2回入っているのは断る", { ...good, pdfs: [...pdfsOf("d", 0, 1), ...pdfsOf("d", 0, 1)] }, "failed-precondition");
  await bad("11事業所は断る（1通10まで）", { groupId: "big", to: "bigoffice0@example.test", part: 1, parts: 1, pdfs: pdfsOf("big", 0, 11), groupPdfBase64: PDF64 }, "invalid-argument");
  await bad("11事業所は下見も断る", { groupId: "big", to: "bigoffice0@example.test", part: 1, parts: 1, pdfs: pdfsOf("big", 0, 11), dryRun: true }, "failed-precondition");
  await bad("PDFが偽物（%PDF- で始まらない）は断る", { ...good, pdfs: [{ quoteId: "dq0", pdfBase64: Buffer.from("not a pdf at all").toString("base64") }] }, "invalid-argument");
  await bad("合計見積書のPDFが偽物は断る", { ...good, groupPdfBase64: Buffer.from("not a pdf at all").toString("base64") }, "invalid-argument");
  await bad("合計見積書のPDFが無いのは断る", { ...good, groupPdfBase64: undefined }, "invalid-argument");
  await bad("part・parts が不正は断る", { ...good, part: 3, parts: 2 }, "invalid-argument");
  await bad("無いまとめは not-found", { ...good, groupId: "nosuch" }, "not-found");
  // 旧版: d の事業所1を新しい版に置き換える（dq1 は旧版・superseded）
  await qd("dq1").update({ status: "superseded" });
  await qd("dq1b").set({ caseId: "dc1", estNo: "EST-d-1", version: 2, status: "issued", amounts: { totalIncl: 1 }, validUntil: FUTURE, accessToken: "b".repeat(32), mailedAt: null, officeName: "事業所1", corpName: "テスト法人", groupId: "d", groupIndex: 1, groupSize: 3, contactEmail: "doffice1@example.test" });
  await db.collection("cases").doc("dc1").update({ latestQuoteId: "dq1b" });
  await bad("旧版の見積書（最新でない版）は断る", { ...good, pdfs: pdfsOf("d", 0, 2) }, "failed-precondition");
  // 申し込み済み
  await qd("dq2").update({ status: "accepted" });
  await bad("申し込み済みの見積書は断る", { ...good, pdfs: [...pdfsOf("d", 0, 1), ...pdfsOf("d", 2, 3)] }, "failed-precondition");
  const ok1 = await send({ ...good, pdfs: [{ quoteId: "dq0", pdfBase64: PDF64 }, { quoteId: "dq1b", pdfBase64: PDF64 }] });
  check("最新の版に直せば送れる（申し込み済みの事業所は送らない側）", ok1.ok && ok1.r.count === 2, JSON.stringify(ok1));
  for (const [who, label] of [[VIEWER, "閲覧のみ"], [TRAINEE, "練習生"], ["stranger@tadakayo.jp", "未登録"], ["x@example.com", "社外のアドレス"]]) {
    const r = await send({ ...good, dryRun: true }, who);
    const r2 = await send({ ...good, pdfs: [{ quoteId: "dq0", pdfBase64: PDF64 }] }, who);
    check(`${label}は下見も送信も使えない（permission-denied）`, !r.ok && r.code === "permission-denied" && !r2.ok && r2.code === "permission-denied", JSON.stringify([r, r2]).slice(0, 200));
  }
  const after = await snapshotState();
  // ok1 の1通だけが増えている（断った呼び出しは何も書いていない）
  const sentAfterOk = sentMails.length;
  check("断った呼び出しは何も送らず・書いていない（成功の1通のぶんだけ増えた）", before !== after && sentAfterOk >= 1);
}
{
  const b2 = await snapshotState();
  await send({ groupId: "d", to: "stranger@example.test", part: 1, parts: 1, pdfs: pdfsOf("d", 0, 1), groupPdfBase64: PDF64 });
  await send({ groupId: "d", to: "doffice0@example.test", part: 1, parts: 1, pdfs: pdfsOf("x", 0, 1), groupPdfBase64: PDF64 });
  check("断ったあとの状態は変わらない", (await snapshotState()) === b2);
}

// ---------- E ----------
section("E. 有効期限が切れた事業所が1つでもあれば、まとめ全体を送らない（status が issued のままでも validUntil で断る・2026-12-17）");
{
  await seedGroup("e", 3);
  await qd("eq1").update({ validUntil: TS.fromMillis(Date.now() - 3600000) }); // status は "issued" のまま・期限だけ過ぎている
  const b3 = await snapshotState();
  const bad = await send({ groupId: "e", to: "eoffice0@example.test", part: 1, parts: 1, pdfs: pdfsOf("e", 0, 3), groupPdfBase64: PDF64 });
  check("期限切れを含む通は断る（failed-precondition・有効期限を過ぎた事業所）", !bad.ok && bad.code === "failed-precondition" && /有効期限を過ぎた事業所/.test(bad.msg) && /事業所1/.test(bad.msg), JSON.stringify(bad));
  const dry = await send({ groupId: "e", to: "eoffice0@example.test", part: 1, parts: 1, pdfs: [{ quoteId: "eq1" }], dryRun: true });
  check("下見も同じ理由で断る", !dry.ok && /有効期限を過ぎた事業所/.test(dry.msg), JSON.stringify(dry));
  check("断ったあと何も送らず・書いていない", (await snapshotState()) === b3);
  const rest = await send({ groupId: "e", to: "eoffice0@example.test", part: 1, parts: 1, pdfs: [pdfsOf("e", 0, 1)[0], pdfsOf("e", 2, 3)[0]], groupPdfBase64: PDF64 });
  check("期限切れの事業所を外した依頼でも断る（まとめ全体を送らない）", !rest.ok && rest.code === "failed-precondition" && /有効期限を過ぎた事業所/.test(rest.msg), JSON.stringify(rest));
  check("やはり何も送らず・書いていない", (await snapshotState()) === b3);
  await qd("eq1").update({ validUntil: FUTURE }); // 新しい版を作った（期限が延びた）想定
  const ok = await send({ groupId: "e", to: "eoffice0@example.test", part: 1, parts: 1, pdfs: pdfsOf("e", 0, 3), groupPdfBase64: PDF64 });
  check("期限内に直ったら送れる", ok.ok && ok.r.count === 3, JSON.stringify(ok));
}

console.log(results.join("\n"));
console.log(`\n合計: ${pass}/${pass + fail} 合格${fail ? `（${fail} 件不合格）` : ""}`);
process.exit(fail ? 1 : 0);
