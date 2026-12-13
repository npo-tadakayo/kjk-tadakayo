// 返事待ちの印（2026-12-13 画面の改良 第4弾 U10）を、Firestore・Storage のエミュレータで確かめる。
// 本番には繋がない（demo- プロジェクト・外への通信は止める・Gmail は送ったことにして中身を控えるだけ）。
//
//   A. 見積書・見積もりの案内を事業所へ送る道は、対応記録（gmail_sent）に awaitReply: true・replyState: "waiting"・caseStatusAtMark（案件のそのときの状態）を書く
//        staffCreateQuote（内容のご案内）・saveQuotePdf・resendQuoteMail・reviseQuote・setQuoteDiscount・staffSendQuoteGroupMail（まとめて事業所へ送付）
//        （公開の見積もりページの sendQuotePdf は付けない＝A4）
//   B. 返事を求めない送信（受注確定の確認メール staffAcceptQuote・自由なメール sendCaseEmail）には印を付けない
//   C. メールを送らない呼び出し（sendMail:false）は対応記録を書かない（印も無い）
//   D. 1案件に生きている印は1つ: 同じ案件に2回目を送ると、1回目の印は closed（closedReason: "superseded"・supersededBy は新しい記録）になる。
//      まとめて送付は案件ごとに古い印を閉じる。手入力の「返事を待つ」の道（画面の部品）は scripts/ui の画面テストで確かめる
//
// 実行: firebase emulators:exec --only firestore,storage --project demo-reply-mark-test "node scripts/test-reply-mark-emu.mjs"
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
process.env.GCLOUD_PROJECT ||= "demo-reply-mark-test";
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
// ---------- 準備 ----------
const ADMIN = "admin@tadakayo.jp";
const actsOf = async (caseId) => (await db.collection("activities").where("caseId", "==", caseId).get()).docs.map((d) => ({ _id: d.id, ...d.data() }));
const sent = async (caseId) => (await actsOf(caseId)).filter((a) => a.type === "gmail_sent");
const marked = (a, st) => a && a.awaitReply === true && a.replyState === "waiting" && a.caseStatusAtMark === st;
// 印は付いた（awaitReply・状態）。古い印は新しい送信で閉じられていてもよい（閉じた印は superseded）
const wasMarked = (a, st) => a && a.awaitReply === true && a.caseStatusAtMark === st && (a.replyState === "waiting" || (a.replyState === "closed" && a.closedReason === "superseded"));
const waitingOf = (list) => list.filter((a) => a.awaitReply === true && a.replyState === "waiting");
const unmarked = (a) => a && !("awaitReply" in a) && !("replyState" in a) && !("caseStatusAtMark" in a);
const PRICE = { plan: "houmon", btQty: 2, usbQty: 0, btExtra: 0, usbExtra: 0 };

await seed([
  [db.collection("users").doc(STAFF), { active: true, role: "staff", name: "職員" }],
  [db.collection("users").doc(ADMIN), { active: true, role: "admin", name: "管理 太郎" }],
  [db.collection("_counters").doc("shipments"), { value: 100 }],
  [db.collection("appConfig").doc("settings"), { orderByConsent: false, chatWebhookUrl: HOOK }],
  [cd("R1"), caseDoc(9201)], [cd("R2"), caseDoc(9202, { status: 3 })], [cd("R3"), caseDoc(9203)], [cd("R4"), caseDoc(9204)],
]);

// ---------- A ----------
section("A. 見積書・見積もりの案内を事業所へ送る道は印を付ける");
let qR1;
{
  // staffCreateQuote（内容のご案内メール）
  const a = await callAs(STAFF, "staffCreateQuote", { caseId: "R1", ...PRICE, sendMail: true });
  check("staffCreateQuote（sendMail）が通る・メール1通", a.ok && a.r.mailed === true && sentMails.length === 1, JSON.stringify(a));
  qR1 = a.r && a.r.quoteId;
  const caseSt = (await get(cd("R1"))).status;
  const g = await sent("R1");
  check("対応記録は1件・印あり（waiting・そのときの案件の状態）", g.length === 1 && marked(g[0], caseSt), JSON.stringify(g[0]));

  // saveQuotePdf（PDF保存と同時に送る）
  const b = await callAs(STAFF, "saveQuotePdf", { quoteId: qR1, pdfBase64: PDF64 });
  const g2 = await sent("R1");
  check("saveQuotePdf: 送れて、2件目の gmail_sent に印", b.ok && b.r.mailed === true && g2.length === 2 && g2.every((x) => wasMarked(x, caseSt)) && waitingOf(g2).length === 1, JSON.stringify(b).slice(0, 200));

  // resendQuoteMail
  const c = await callAs(STAFF, "resendQuoteMail", { quoteId: qR1 });
  const g3 = await sent("R1");
  check("resendQuoteMail: 3件目に印", c.ok && g3.length === 3 && g3.every((x) => wasMarked(x, caseSt)) && waitingOf(g3).length === 1, JSON.stringify(c).slice(0, 200));

  // dryRun は何も書かない
  const dr = await callAs(STAFF, "resendQuoteMail", { quoteId: qR1, dryRun: true });
  check("下見（dryRun）は何も書かない", dr.ok && (await sent("R1")).length === 3);

  // reviseQuote（変更後のお知らせ）
  const d = await callAs(STAFF, "reviseQuote", { quoteId: qR1, ...PRICE, btQty: 3, reason: "台数の変更", sendMail: true });
  const g4 = await sent("R1");
  check("reviseQuote（sendMail）: 「変更後」の記録に印", d.ok && g4.length === 4 && waitingOf(g4).length === 1 && g4.filter((x) => /変更後/.test(x.subject)).every((x) => marked(x, caseSt)) && g4.filter((x) => /変更後/.test(x.subject)).length === 1, JSON.stringify(d).slice(0, 200));

  // setQuoteDiscount（管理者・メールあり）
  const latest = d.r && d.r.quoteId;
  const e = await callAs(ADMIN, "setQuoteDiscount", { quoteId: latest, amount: 1000, reason: "PM判断", sendMail: true });
  const g5 = await sent("R1");
  check("setQuoteDiscount（sendMail）: 「変更後」の記録がもう1件・印あり", e.ok && g5.filter((x) => /変更後/.test(x.subject)).length === 2 && g5.every((x) => wasMarked(x, caseSt)) && waitingOf(g5).length === 1 && /変更後/.test(waitingOf(g5)[0].subject), JSON.stringify(e).slice(0, 200));
}

// ---------- 状態を覚える ----------
section("A2. 印のときの案件の状態が記録される（状態3の案件）");
{
  const a = await callAs(STAFF, "staffCreateQuote", { caseId: "R2", ...PRICE, sendMail: true });
  const st = (await get(cd("R2"))).status;
  const g = await sent("R2");
  check("案件の状態に合わせた caseStatusAtMark（読んだ状態と同じ）", a.ok && g.length === 1 && g[0].awaitReply === true && g[0].caseStatusAtMark === st && typeof st === "number", JSON.stringify([a, g[0]]).slice(0, 300));
}

// ---------- まとめて送付 ----------
section("A3. 合計見積書からまとめて事業所へ送付（staffSendQuoteGroupMail）");
const FUTURE = TS.fromMillis(Date.now() + 20 * 86400000);
{
  const g = "z";
  const b = db.batch();
  for (let i = 0; i < 2; i++) {
    b.set(cd(`${g}c${i}`), { caseNumber: 300 + i, status: 2, officeName: `事業所${i}`, corpName: "テスト法人", contactName: "担当 花子",
      contactEmail: `${g}office${i}@example.test`, quoteGroupId: g, latestQuoteId: `${g}q${i}`, createdAt: TS.now(), updatedAt: TS.fromMillis(1000) });
    b.set(qd(`${g}q${i}`), { caseId: `${g}c${i}`, estNo: `EST-${g}-${i}`, version: 1, status: "issued", plan: "houmon", planLabel: "訪問・通所系",
      amounts: { totalIncl: 10000 * (i + 1), grantAmt: 8000, selfPay: 2000 * (i + 1) }, validUntil: FUTURE, createdVia: "staff", accessToken: "fa" + String(i).padStart(2, "0") + "a".repeat(28),
      mailedAt: null, contactEmail: `${g}office${i}@example.test`, contactName: "担当 花子", officeName: `事業所${i}`, corpName: "テスト法人",
      groupId: g, groupIndex: i, groupSize: 2 });
  }
  await b.commit();
  const r = await callAs(STAFF, "staffSendQuoteGroupMail", { groupId: g, to: "zoffice0@example.test", part: 1, parts: 1,
    pdfs: [0, 1].map((i) => ({ quoteId: `${g}q${i}`, pdfBase64: PDF64 })), groupPdfBase64: PDF64 });
  check("staffSendQuoteGroupMail が通る", r.ok && r.r.ok, JSON.stringify(r).slice(0, 200));
  const a0 = await sent("zc0"), a1 = await sent("zc1");
  check("事業所ごとの対応記録（各1件）に印・まとめの ID（quoteGroupId）も残る", a0.length === 1 && a1.length === 1 && marked(a0[0], 2) && marked(a1[0], 2) && a0[0].quoteGroupId === "z" && a1[0].quoteGroupId === "z", JSON.stringify([a0, a1]).slice(0, 300));
}

// ---------- 公開の見積もりページ ----------
section("A4. 公開の見積もりページの sendQuotePdf（1件・まとめて1通）は印を付けない");
{
  const wq = (caseId, o = {}) => ({
    caseId, caseNumber: 500, estNo: `EST-RM-${caseId}`, version: 1, status: "issued", plan: "houmon", planLabel: "訪問系",
    items: [{ sku: "cir415a-01", connector: null, subsidyQty: 2, extraQty: 0 }],
    amounts: { readers: 46200, accompanyFee: 33000, discount: 0, subsidyPartTotal: 79200, extraPartTotal: 0, totalIncl: 79200, grantAmt: 64000, selfPay: 15200 },
    validUntil: TS.fromMillis(Date.now() + 10 * 86400000), contactEmail: `${caseId}@example.test`, contactName: "担当 花子",
    officeName: "事業所", corpName: "テスト法人", officeId: null, accessToken: "tok-" + caseId,
    pdfPath: null, pdfUrl: null, mailedAt: null, mailedTo: null, createdVia: "web", createdAt: TS.now(), ...o });
  await seed([
    [cd("W1"), { contactEmail: "w1@example.test", officeName: "事業所W1", status: 1 }], [qd("W1"), wq("W1")],
    [cd("W2"), { contactEmail: "w2@example.test", officeName: "事業所W2", status: 2 }], [qd("W2"), wq("W2")],
    [cd("W3"), { contactEmail: "w3@example.test", officeName: "事業所W3", status: 2 }], [qd("W3"), wq("W3")],
  ]);
  const r1 = await http("sendQuotePdf", { quoteId: "W1", quoteToken: "tok-W1", pdfBase64: PDF64 });
  const w1 = await sent("W1");
  check("1件: 200・mailed・記録はあるが印は無い", r1.status === 200 && r1.body.mailed === true && w1.length === 1 && unmarked(w1[0]), JSON.stringify([r1.body, w1[0]]).slice(0, 300));
  const r2 = await http("sendQuotePdf", { pdfs: [{ quoteId: "W2", quoteToken: "tok-W2", pdfBase64: PDF64 }, { quoteId: "W3", quoteToken: "tok-W3", pdfBase64: PDF64 }] });
  const w2 = await sent("W2"), w3 = await sent("W3");
  check("まとめて1通: 事業所ごとに記録はあるが印は無い", r2.status === 200 && r2.body.mailed === true && w2.length === 1 && w3.length === 1 && unmarked(w2[0]) && unmarked(w3[0]), JSON.stringify([r2.body, w2[0]]).slice(0, 300));
  const r3 = await http("sendQuotePdf", { quoteId: "W1", quoteToken: "tok-W1", pdfBase64: PDF64, mail: false });
  check("mail:false（保存だけ）は記録を足さない", r3.status === 200 && (await sent("W1")).length === 1);
}

// ---------- 付けない ----------
section("B. 返事を求めない送信には印を付けない");
{
  const a = await callAs(STAFF, "staffCreateQuote", { caseId: "R3", ...PRICE, sendMail: false });
  check("sendMail:false は対応記録（gmail_sent）を書かない", a.ok && (await sent("R3")).length === 0);
  const acc = await callAs(STAFF, "staffAcceptQuote", { quoteId: a.r.quoteId, acceptedName: "長吉 太郎", channel: "phone", receivedDate: new Date(Date.now() + 9 * 3600000).toISOString().slice(0, 10), payMethod: "after", sendMail: true });
  const g = await sent("R3");
  check("staffAcceptQuote（受注確定の確認メール）: メールが出て記録はあるが印は無い", acc.ok && acc.r.mailed === true && g.length === 1 && unmarked(g[0]), JSON.stringify([acc.ok && acc.r.mailed, g[0]]).slice(0, 300));
  const f = await callAs(STAFF, "sendCaseEmail", { to: "free@example.test", subject: "ご連絡", body: "本文", caseId: "R4" });
  const g4 = await sent("R4");
  check("sendCaseEmail（自由なメール）: 記録はあるが印は無い（返事を待つかは手入力の記録で決める）", f.ok && f.r.sent === true && g4.length === 1 && unmarked(g4[0]), JSON.stringify([f, g4[0]]).slice(0, 300));
}

// ---------- D ----------
section("D. 1案件に生きている印は1つ（新しい送信で、古い返事待ちは superseded で閉じる）");
{
  // R1（上で5回送った）: 待ちは最新の1件だけ・残りは closed/superseded で、supersededBy は新しい記録のどれか
  const g = await sent("R1");
  const w = waitingOf(g), closed = g.filter((x) => x.replyState === "closed");
  check("R1: 待ちは1件・残り4件は closed（superseded）で、supersededBy が実在の記録", w.length === 1 && closed.length === g.length - 1 && closed.every((x) => x.closedReason === "superseded" && g.some((y) => y._id === x.supersededBy) && x.repliedAt), JSON.stringify(g.map((x) => [x.replyState, x.closedReason])));
  check("まとめに入っていない案件の印には quoteGroupId が無い", g.every((x) => !("quoteGroupId" in x)));
  check("R1: 最新の送信（時刻が最後）が待ち", g.every((x) => x._id === w[0]._id || x.occurredAt.toMillis() <= w[0].occurredAt.toMillis()));

  // 別の案件の印は閉じない（R2 は1件のまま待ち）
  const r2 = await sent("R2");
  check("別の案件の待ちは閉じない", r2.length === 1 && marked(r2[0], 3));

  // 2回目（R2 にもう1通）
  const again = await callAs(STAFF, "staffCreateQuote", { caseId: "R2", ...PRICE, sendMail: true });
  const r2b = await sent("R2");
  const wn = waitingOf(r2b), cl = r2b.filter((x) => x.replyState === "closed");
  check("R2: 2通目を送ると、1通目は closed/superseded・待ちは2通目だけ", again.ok && r2b.length === 2 && wn.length === 1 && cl.length === 1 && cl[0].closedReason === "superseded" && cl[0].supersededBy === wn[0]._id, JSON.stringify(r2b.map((x) => [x.replyState, x.closedReason, x.supersededBy])));
  // 印のない送信（受注確定の確認など）は、待ちを閉じない
  const noMark = await callAs(STAFF, "sendCaseEmail", { to: "free@example.test", subject: "ご連絡", body: "本文", caseId: "R2" });
  const r2c = await sent("R2");
  check("印を付けない送信（自由なメール）は、待ちを閉じない", noMark.ok && r2c.length === 3 && waitingOf(r2c).length === 1);
  // 練習の対象外: 付けない種類の記録を足しても、待ちの数は変わらない
  // まとめて送付（A3）の2事業所へ、もう1回まとめて送る → 事業所ごとに1回目が閉じる
  const rr = await callAs(STAFF, "staffSendQuoteGroupMail", { groupId: "z", to: "zoffice0@example.test", part: 1, parts: 1,
    pdfs: [0, 1].map((i) => ({ quoteId: `zq${i}`, pdfBase64: PDF64 })), groupPdfBase64: PDF64 });
  const z0 = await sent("zc0"), z1 = await sent("zc1");
  check("まとめて送付をもう1回: 事業所ごとに、1回目は closed/superseded・待ちは1件ずつ", rr.ok && z0.length === 2 && z1.length === 2
    && waitingOf(z0).length === 1 && waitingOf(z1).length === 1
    && z0.every((x) => x.quoteGroupId === "z") && z0.filter((x) => x.closedReason === "superseded").length === 1 && z1.filter((x) => x.closedReason === "superseded").length === 1, JSON.stringify([rr, z0.map((x) => x.replyState), z1.map((x) => x.replyState)]).slice(0, 300));
}

console.log(results.join("\n"));
console.log(`\n合計: ${pass}/${pass + fail} 合格${fail ? `（${fail} 件不合格）` : ""}`);
process.exit(fail ? 1 : 0);
