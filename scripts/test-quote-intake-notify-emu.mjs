// 見積もりフォームで「新しい案件ができたとき」だけ、設定 notifyQuoteChat がオフでも【見積】の受付通知を送る（2026-12-20 次田さん決定）。
// Firestore エミュレータで webhookMitsumori を実際に動かし、Chat に出る投稿を数える。本番には繋がない（demo- プロジェクト・外への通信は止める）。
//
//   1. 1事業所・新しい案件 → 1通（🧭 振り分け担当のメンションつき）
//   2. 同じ事業所の作り直し（既存の案件）→ 0通（設定オフのまま）
//   3. まとめ・2事業所とも新規 → 1通に2件
//   4. まとめ・1件は既存・1件は新規 → 1通に新規の1件だけ
//   5. まとめ・2件とも既存 → 0通
//
// 実行: firebase emulators:exec --only firestore --project demo-quote-intake-test "node scripts/test-quote-intake-notify-emu.mjs"
//   （bash scripts/test-all.sh の2段目でも動く）
import { createRequire } from "node:module";
import path from "node:path";
import { EventEmitter } from "node:events";
import { fileURLToPath } from "node:url";

if (!process.env.FIRESTORE_EMULATOR_HOST) { console.error("FIRESTORE_EMULATOR_HOST がありません（emulators:exec で動かす）"); process.exit(2); }
process.env.GCLOUD_PROJECT ||= "demo-quote-intake-test";
if (!/^demo-/.test(process.env.GCLOUD_PROJECT)) { console.error("demo- のプロジェクトだけで動かす"); process.exit(2); }
process.env.APPCHECK_ENFORCE = "false";
process.env.CHAT_WEBHOOK_URL = "";
const HOOK = "https://chat.googleapis.com/v1/spaces/TEST/messages?key=k&token=t";
const realFetch = globalThis.fetch;
const chats = [];
globalThis.fetch = async (url, opts) => {
  const u = String(url);
  if (u.includes("127.0.0.1") || u.includes("localhost")) return realFetch(url, opts);
  if (u.startsWith("https://chat.googleapis.com/v1/spaces/TEST/")) { chats.push(JSON.parse(opts.body).text || ""); return new Response("{}", { status: 200 }); }
  return new Response("blocked in test", { status: 503 });
};

const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const FN_DIR = path.join(REPO, "functions");
const require = createRequire(path.join(FN_DIR, "index.js"));
const fns = require(path.join(FN_DIR, "index.js"));
const admin = require("firebase-admin");
const db = admin.firestore();
const TS = admin.firestore.Timestamp;

let pass = 0, fail = 0;
const results = [];
function check(label, cond, detail = "") {
  if (cond) { pass++; results.push(`  PASS ${label}`); }
  else { fail++; results.push(`  FAIL ${label} ${detail}`); }
}
function section(t) { results.push(`\n## ${t}`); console.error(`... ${t}`); }

const ADMIN = "admin@example.test", TRI = "triager@example.test";
await db.collection("users").doc(ADMIN).set({ active: true, role: "admin", displayName: "管理 太郎", chatUserId: "111111" });
await db.collection("users").doc(TRI).set({ active: true, role: "staff", displayName: "振分 花子", chatUserId: "333333" });
await db.collection("appConfig").doc("settings").set({
  receptionChatWebhookUrl: HOOK, lpLegacyCloseDate: "2099-12-31",
  notifyQuoteChat: false, orderByConsent: false, mitsumoriLegacyCloseDate: "2099-12-31",
  triageAssignees: { "大阪府": [TRI], "東京都": [ADMIN], "unknownPref": [ADMIN] },
});

function http(name, body) {
  return new Promise((resolve, reject) => {
    const headers = { "content-type": "application/json", "user-agent": "TestUA", origin: "https://kjk.tadakayo.jp" };
    const req = { method: "POST", body, headers, url: "/", originalUrl: "/", path: "/", get: (h) => headers[String(h).toLowerCase()], header: (h) => headers[String(h).toLowerCase()] };
    const done = (o) => { resolve({ status: res.statusCode, body: o }); res.headersSent = true; res.emit("finish"); };
    const res = Object.assign(new EventEmitter(), {
      statusCode: 200, _h: {}, headersSent: false,
      setHeader(k, v) { this._h[String(k).toLowerCase()] = v; }, getHeader(k) { return this._h[String(k).toLowerCase()]; },
      removeHeader(k) { delete this._h[String(k).toLowerCase()]; }, set(k, v) { this.setHeader(k, v); return this; }, vary() { return this; },
      status(c) { this.statusCode = c; return this; }, json(o) { done(o); return this; }, send(o) { done(o); return this; }, end(o) { done(o ?? null); return this; },
    });
    Promise.resolve(fns[name](req, res)).catch(reject);
  });
}
const NOCHAT = "（Chat の投稿が控えられていません）";
const mitsu = (over = {}) => ({
  intent: "download", corpName: "社会福祉法人見積テスト", contactName: "試験 花子", phone: "03-0000-0000",
  postalCode: "530-0001", prefecture: "大阪府", city: "大阪市北区", addressDetail: "梅田1-1",
  btSubsidyQty: 1, usbSubsidyQty: 0, btExtraQty: 0, usbExtraQty: 0, usbConnector: null, token: null,
  serviceCode: "11", serviceType: "訪問介護", subsidyCategory: "houmon", ...over,
});
const office = (name, pref, qty = 1) => ({ officeName: name, serviceCode: "11", subsidyCategory: "houmon", btSubsidyQty: qty,
  postalCode: pref === "東京都" ? "100-0001" : "530-0001", prefecture: pref, city: pref === "東京都" ? "千代田区" : "大阪市北区", addressDetail: "1" });

section("1. 1事業所・新しい案件 → 1通（振り分け担当のメンションつき）");
chats.length = 0;
const r1 = await http("webhookMitsumori", mitsu({ email: "n1@example.test", officeName: "新規事業所1" }));
const t1 = chats[0] || NOCHAT;
check("200・案件ができる", r1.status === 200 && r1.body.status === "ok" && r1.body.caseId, JSON.stringify(r1.body));
check("Chat は1通", chats.length === 1, String(chats.length));
check("  【見積】・新規・🧭 振り分け担当（大阪府）: <users/333333>", t1.includes("【見積】") && t1.includes("・新規]") && t1.includes("🧭 振り分け担当（大阪府）: <users/333333>"), t1);

section("2. 同じ事業所の作り直し（既存の案件）→ 0通");
chats.length = 0;
const r2 = await http("webhookMitsumori", mitsu({ email: "n1@example.test", officeName: "新規事業所1", btSubsidyQty: 2 }));
check("200・同じ案件", r2.status === 200 && r2.body.caseId === r1.body.caseId && r2.body.version === 2, JSON.stringify(r2.body));
check("Chat は0通（設定オフ）", chats.length === 0, chats.join("\n---\n"));

section("3. まとめ・2事業所とも新規 → 1通に2件");
chats.length = 0;
const g1 = await http("webhookMitsumori", { ...mitsu({ email: "g@example.test" }), corpName: "社会福祉法人まとめ",
  offices: [office("まとめ大阪", "大阪府"), office("まとめ東京", "東京都")] });
const tg1 = chats[0] || NOCHAT;
check("200", g1.status === 200 && g1.body.status === "ok", JSON.stringify(g1.body));
check("Chat は1通", chats.length === 1, String(chats.length));
check("  2事業所とも載る・振り分け担当は県ごと", tg1.includes("（2事業所・") && tg1.includes("まとめ大阪") && tg1.includes("まとめ東京")
  && tg1.includes("🧭 振り分け担当（大阪府）: <users/333333>") && tg1.includes("🧭 振り分け担当（東京都）: <users/111111>"), tg1);

section("4. まとめ・1件は既存・1件は新規 → 新規の1件だけ");
chats.length = 0;
const g2 = await http("webhookMitsumori", { ...mitsu({ email: "g@example.test" }), corpName: "社会福祉法人まとめ",
  offices: [office("まとめ大阪", "大阪府", 2), office("まとめ京都", "大阪府")] });
const tg2 = chats[0] || NOCHAT;
check("200", g2.status === 200 && g2.body.status === "ok", JSON.stringify(g2.body));
check("  既存の まとめ大阪 は同じ案件", g2.body.quotes?.[0]?.caseId === g1.body.quotes?.[0]?.caseId, JSON.stringify(g2.body.quotes));
check("Chat は1通・新規の まとめ京都 だけ", chats.length === 1 && tg2.includes("（1事業所・") && tg2.includes("まとめ京都") && !tg2.includes("まとめ大阪"), tg2);

section("5. まとめ・2件とも既存 → 0通");
chats.length = 0;
const g3 = await http("webhookMitsumori", { ...mitsu({ email: "g@example.test" }), corpName: "社会福祉法人まとめ",
  offices: [office("まとめ大阪", "大阪府", 3), office("まとめ京都", "大阪府", 2)] });
check("200", g3.status === 200 && g3.body.status === "ok", JSON.stringify(g3.body));
check("Chat は0通（設定オフ）", chats.length === 0, chats.join("\n---\n"));

console.log(results.join("\n"));
console.log(`\n合計: ${pass}/${pass + fail} 合格`);
process.exit(fail ? 1 : 0);
