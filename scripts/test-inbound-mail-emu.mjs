// 受け取ったメールの取り込み（pollInboundMail）をエミュレーターで通しで動かすテスト（2026-11-30）。
//   firebase emulators:exec --project demo-inbound-mail-test --only firestore "node scripts/test-inbound-mail-emu.mjs"
//   （bash scripts/test-all.sh の2段目でも動く）
// Gmail の受信箱・トークン・Chat は代役（外へは出さない）。データは架空。本番には繋がない（demo- だけ）。
import { createRequire } from "node:module";
import path from "node:path";
import { fileURLToPath } from "node:url";

if (!process.env.FIRESTORE_EMULATOR_HOST) { console.error("FIRESTORE_EMULATOR_HOST がありません（emulators:exec で動かす）"); process.exit(2); }
process.env.GCLOUD_PROJECT ||= "demo-inbound-mail-test";
if (!String(process.env.GCLOUD_PROJECT).startsWith("demo-")) { console.error("demo- 以外のプロジェクトでは動かさない"); process.exit(2); }
process.env.GOOGLE_CLOUD_PROJECT = process.env.GCLOUD_PROJECT;
process.env.CHAT_WEBHOOK_URL = "";

const b64u = (s) => Buffer.from(s, "utf8").toString("base64").replace(/\+/g, "-").replace(/\//g, "_");
const T0 = Date.now() - 3600e3;
// 受信箱の中身（架空）
const INBOX = {
  "kjk-staff@tadakayo.jp": [
    { id: "b1", internalDate: String(T0 + 1000), payload: { mimeType: "multipart/report", headers: [
      { name: "From", value: "Mail Delivery Subsystem <mailer-daemon@googlemail.com>" }, { name: "Subject", value: "Delivery Status Notification (Failure)" }, { name: "Message-ID", value: "<b1@x>" }],
      parts: [{ mimeType: "text/plain", body: { data: b64u("bad@sakura.example.jp にメールを配信できませんでした。\nThe email account that you tried to reach does not exist.") } },
        { mimeType: "text/rfc822-headers", body: { data: b64u("To: bad@sakura.example.jp\nX-Tadakayo-Ref: ml_LOGBOUNCE01\n") } }] } },
    { id: "r1", internalDate: String(T0 + 2000), payload: { mimeType: "text/plain", headers: [
      { name: "From", value: "山田 <yamada@matsuzaki.example.jp>" }, { name: "Subject", value: "Re: お見積書" }, { name: "Message-ID", value: "<r1@x>" }],
      body: { data: b64u("お世話になります。今年度は見送りとさせていただきます。\n> 以前のメール\n") } } },
    { id: "a1", internalDate: String(T0 + 2500), payload: { mimeType: "text/plain", headers: [
      { name: "From", value: "jimu@houjin.example.jp" }, { name: "Subject", value: "Re: ご案内" }, { name: "Message-ID", value: "<a1@x>" }],
      body: { data: b64u("来年度に検討します") } } },
    { id: "o1", internalDate: String(T0 + 2600), payload: { mimeType: "text/plain", headers: [
      { name: "From", value: "kaigo@matsuzaki.example.jp" }, { name: "Subject", value: "自動応答: お見積書" }, { name: "Auto-Submitted", value: "auto-replied" }, { name: "Message-ID", value: "<o1@x>" }],
      body: { data: b64u("不在です。中止") } } },
    // Google グループ kjk@ 宛ての返事が、メンバーの kjk-staff@ に配られたもの（From が書き換わり、本来の差出人は X-Original-Sender）
    { id: "g1", internalDate: String(T0 + 2700), payload: { mimeType: "text/plain", headers: [
      { name: "From", value: "'佐藤' via タダカヨ介護情報基盤支援 <kjk@tadakayo.jp>" }, { name: "To", value: "kjk@tadakayo.jp" },
      { name: "Reply-To", value: "佐藤 <sato@group-office.example.jp>" }, { name: "X-Original-Sender", value: "sato@group-office.example.jp" },
      { name: "List-Id", value: "<kjk.tadakayo.jp>" }, { name: "Subject", value: "Re: お見積書" }, { name: "Message-ID", value: "<g1@x>" }],
      body: { data: b64u("訪問日は12/3でお願いします。\n\n-- \nこのメールは Google グループのグループ「タダカヨ介護情報基盤支援」の登録者に送られています。\nこのグループから退会し、グループからのメールの配信を停止するには kjk+unsubscribe@tadakayo.jp にメールを送信してください。\n") } } },
    { id: "u1", internalDate: String(T0 + 3000), payload: { mimeType: "text/plain", headers: [
      { name: "From", value: "ad@unknown.example.com" }, { name: "Subject", value: "広告" }, { name: "Message-ID", value: "<u1@x>" }], body: { data: b64u("広告") } } },
  ],
};
const chats = [];
let tokenMode = "ok"; // ok | noscope
const realFetch = globalThis.fetch;
globalThis.fetch = async (url, opts) => {
  const u = String(url);
  if (u.includes("127.0.0.1") || u.includes("localhost")) return realFetch(url, opts);
  let m = u.match(/^https:\/\/gmail\.googleapis\.com\/gmail\/v1\/users\/([^/]+)\/messages\?/);
  if (m) { const box = decodeURIComponent(m[1]); return new Response(JSON.stringify({ messages: [...(INBOX[box] || [])].reverse().map((x) => ({ id: x.id })) }), { status: 200 }); }
  m = u.match(/^https:\/\/gmail\.googleapis\.com\/gmail\/v1\/users\/([^/]+)\/messages\/([^?]+)\?format=full$/);
  if (m) { const box = decodeURIComponent(m[1]); const x = (INBOX[box] || []).find((y) => y.id === decodeURIComponent(m[2])); return new Response(JSON.stringify(x), { status: x ? 200 : 404 }); }
  if (u.startsWith("https://chat.example.test/")) { chats.push(JSON.parse(opts.body).text); return new Response("{}", { status: 200 }); }
  return new Response("blocked in test", { status: 503 });
};
const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const FN_DIR = path.join(REPO, "functions");
const require = createRequire(path.join(FN_DIR, "index.js"));
const { GoogleAuth } = require("google-auth-library");
GoogleAuth.prototype.getClient = async function () {
  return { async request(o) {
    const u = String(o.url || "");
    if (u.startsWith("https://iamcredentials.googleapis.com/")) {
      const claims = JSON.parse(o.data.payload);
      return { data: { signedJwt: `jwt.${claims.sub}.${claims.scope}` } };
    }
    if (u === "https://oauth2.googleapis.com/token") {
      const sub = String(o.data).match(/assertion=jwt\.([^.&]+(?:\.[^.&]+)*?)\.https/);
      if (/kjk%40tadakayo\.jp|jwt\.kjk@tadakayo\.jp/.test(String(o.data))) { const e = new Error("invalid_grant"); e.response = { data: { error: "invalid_grant" } }; throw e; }
      if (tokenMode === "noscope") { const e = new Error("unauthorized_client"); e.response = { data: { error: "unauthorized_client" } }; throw e; }
      void sub; return { data: { access_token: "test-token" } };
    }
    throw new Error("テストでは外へ出さない: " + u);
  } };
};
const fns = require(path.join(FN_DIR, "index.js"));
const admin = require("firebase-admin");
const db = admin.firestore();

let pass = 0, fail = 0;
const check = (label, cond, detail = "") => { if (cond) { pass++; console.log(`  PASS ${label}`); } else { fail++; console.log(`  FAIL ${label} ${detail}`); } };

// 準備: 設定・案件・送信記録
await db.collection("appConfig").doc("settings").set({ dailyChatWebhookUrl: "https://chat.example.test/daily" });
await db.collection("users").doc("tanto@tadakayo.jp").set({ active: true, role: "staff", name: "担当", chatUserId: "123456789" });
await db.collection("cases").doc("cSakura").set({ caseNumber: 101, officeName: "さくら", contactEmail: "bad@sakura.example.jp", status: 3, assignedUserId: "tanto@tadakayo.jp", assignedUserName: "担当" });
await db.collection("cases").doc("cMatsu").set({ caseNumber: 69, officeName: "松崎", contactEmail: "kaigo@matsuzaki.example.jp", status: 1, updatedAt: admin.firestore.Timestamp.fromMillis(T0 - 86400e3) });
await db.collection("cases").doc("cGroup").set({ caseNumber: 301, officeName: "グループ経由の事業所", contactEmail: "sato@group-office.example.jp", status: 2 });
await db.collection("cases").doc("cH1").set({ caseNumber: 201, officeName: "法人の事業所1", contactEmail: "a@houjin.example.jp", status: 1 });
await db.collection("cases").doc("cH2").set({ caseNumber: 202, officeName: "法人の事業所2", contactEmail: "b@houjin.example.jp", status: 1 });
await db.collection("quotes").doc("qSakura").set({ caseId: "cSakura", estNo: "E-1" });
await db.collection("mailLog").doc("LOGBOUNCE01").set({ to: "bad@sakura.example.jp", subject: "お見積書", caseIds: ["cSakura"], quoteIds: ["qSakura"], consentIds: [], status: "sent", sentAtMs: T0 - 600e3 });

const run = () => fns.pollInboundMail.run({ scheduleTime: new Date().toISOString() });

console.log("## 権限が無いとき（gmail.readonly が委任に無い）");
tokenMode = "noscope";
await run().then(() => check("落ちずに終わる", true), (e) => check("落ちずに終わる", false, e.message));
const st0 = (await db.collection("_mailPoll").doc("kjk-staff@tadakayo.jp").get()).data() || {};
check("ログ用に「権限なし」を残す", /権限なし/.test(st0.lastError || ""), st0.lastError);
check("何も取り込まない", (await db.collection("mailInbound").get()).size === 0);

console.log("## 取り込み");
tokenMode = "ok";
await run();
const sak = (await db.collection("cases").doc("cSakura").get()).data();
check("不達: 案件に mailBounce（宛先・理由）", sak.mailBounce && sak.mailBounce.to === "bad@sakura.example.jp" && /does not exist/.test(sak.mailBounce.reason), JSON.stringify(sak.mailBounce));
const log = (await db.collection("mailLog").doc("LOGBOUNCE01").get()).data();
check("不達: 送信記録が bounced（参照ヘッダーで突き合わせ）", log.status === "bounced" && log.bounce.matchedBy === "ref", JSON.stringify(log.bounce));
check("不達: 見積に mailBounce", !!(await db.collection("quotes").doc("qSakura").get()).data().mailBounce);
const acts = (await db.collection("activities").get()).docs.map((d) => d.data());
check("不達: 活動「メールが届いていません」", acts.some((a) => a.caseId === "cSakura" && a.type === "mail_bounced" && /メールが届いていません/.test(a.subject)));
const mat = (await db.collection("cases").doc("cMatsu").get()).data();
check("返事: 同じドメインの案件に活動 email_in（要旨・引用は除く）", acts.some((a) => a.caseId === "cMatsu" && a.type === "email_in" && /今年度は見送り/.test(a.body) && !/以前のメール/.test(a.body)));
check("返事: 見送りの印", mat.replyFlag === "decline" && mat.replyFlagWords.includes("見送"), JSON.stringify(mat.replyFlagWords));
check("返事: updatedAt は動かさない", mat.updatedAt.toMillis() === T0 - 86400e3);
check("同じドメインで2件以上なら案件には書かない", !acts.some((a) => a.caseId === "cH1" || a.caseId === "cH2"));
check("その場合は PM に「どの案件か決められません」", chats.some((c) => /どの案件か決められません/.test(c) && /#201/.test(c)), JSON.stringify(chats));
check("自動応答は取り込まない", !acts.some((a) => /自動応答/.test(a.subject || "")) && !String((await db.collection("cases").doc("cMatsu").get()).data().lastReplySubject || "").includes("自動応答"));
check("活動の ID は「取り込みID_案件ID」（やり直しても二重にならない）", (await db.collection("activities").get()).docs.every((d) => /^[0-9a-f]{40}_c/.test(d.id)));
const gAct = acts.find((a) => a.caseId === "cGroup" && a.type === "email_in");
check("グループ kjk@ 経由の返事も、本来の差出人で案件に記録する", !!gAct && /差出人: sato@group-office\.example\.jp/.test(gAct.body), JSON.stringify(gAct));
check("グループ経由の印と、グループのフッターは要旨に入れない", !!gAct && /グループ（kjk@tadakayo\.jp）宛て/.test(gAct.body) && !/登録者に送られています|unsubscribe/.test(gAct.body));
check("グループのフッターの語（配信を停止）で見送りの印を付けない", !(await db.collection("cases").doc("cGroup").get()).data().replyFlag);
check("知らない差出人は取り込まない", !acts.some((a) => /広告/.test(a.subject || "")));
check("Chat: 担当にメンション（不達）", chats.some((c) => /メールが届いていません/.test(c) && /<users\/123456789>/.test(c)), JSON.stringify(chats));
check("Chat: 担当がいなければ PM 宛（返事）", chats.some((c) => /見送り・辞退の語あり/.test(c) && /PM の方/.test(c)));
const st1 = (await db.collection("_mailPoll").doc("kjk-staff@tadakayo.jp").get()).data();
check("処理済みの位置を保存", st1.afterSec === Math.floor((T0 + 3000) / 1000), String(st1.afterSec));
check("書き込みの無いメール（自動応答・知らない差出人）は mailInbound を作らない", (await db.collection("mailInbound").get()).size === 4);
check("既定では kjk-staff@ だけを読む（kjk@ は Google グループで受信箱が無い）", !(await db.collection("_mailPoll").doc("kjk@tadakayo.jp").get()).exists);

console.log("## 二度目は取り込まない");
const before = (await db.collection("activities").get()).size; const chatsBefore = chats.length;
await db.collection("_mailPoll").doc("kjk-staff@tadakayo.jp").set({ afterSec: 0 }, { merge: true }); // 位置を戻しても
await run();
check("同じメールは二重に取り込まない（Message-ID）", (await db.collection("activities").get()).size === before);
check("Chat も二重に出さない", chats.length === chatsBefore);

console.log("## 途中で失敗したらやり直す（同じ文書を同じ値で書くだけ）");
const replyClaim = (await db.collection("mailInbound").where("kind", "==", "reply").get()).docs[0];
await replyClaim.ref.update({ status: "error", failures: 1 });
await db.collection("_mailPoll").doc("kjk-staff@tadakayo.jp").set({ afterSec: 0 }, { merge: true });
const chats2 = chats.length;
await run();
check("やり直しても活動は増えない", (await db.collection("activities").get()).size === before);
check("やり直して済みになる", (await replyClaim.ref.get()).data().status === "done");
check("やり直した分の Chat は1回だけ", chats.length === chats2 + 1, String(chats.length - chats2));
await replyClaim.ref.update({ status: "error", failures: 3 });
await db.collection("_mailPoll").doc("kjk-staff@tadakayo.jp").set({ afterSec: 0 }, { merge: true });
await run();
check("3回失敗したメールは飛ばす（受信箱の取り込みを止めない）", (await replyClaim.ref.get()).data().status === "failed");

console.log("## 設定で kjk@（グループ）を足しても落ちない");
await db.collection("appConfig").doc("settings").set({ inboundMailboxes: ["kjk-staff@tadakayo.jp", "kjk@tadakayo.jp"] }, { merge: true });
await run().then(() => check("落ちずに終わる", true), (e) => check("落ちずに終わる", false, e.message));
const stKjk = (await db.collection("_mailPoll").doc("kjk@tadakayo.jp").get()).data() || {};
check("kjk@ は「受信箱を読めません（…Google グループ…）」とログに残して飛ばす", /受信箱を読めません.*Google グループ/.test(stKjk.lastError || ""), stKjk.lastError);

console.log(`合計: ${pass}/${pass + fail} 合格`);
process.exit(fail ? 1 : 0);
