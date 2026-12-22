// 振り分け担当（2026-12-14 第1段）を、Firestore エミュレータで実際に関数を動かして確かめる。本番には繋がない（demo- プロジェクト・外への通信は止める）。
//
//   A. onCaseAssigned が「振り分けた人」を書く（決定1）
//      ・担当が空→人（画面の担当保存＝assignedBy・assignedAt あり）で triagedBy・triagedByName・triagedAt を書く
//      ・自分で自分を担当にしたときも書く（通知は送らない）
//      ・一度入ったら上書きしない（付け替え・未割当に戻して選び直し）
//      ・統合（assignedBy・assignedAt なし）・対象外では書かない
//      ・書き込みで onCaseAssigned 自身が二重に動かない（shouldNotifyAssign が false）
//   B. 受付通知に「伺える方」「振り分け担当」の行が付く（決定2）: LP の【新規】【追記】で、実際の投稿文を確かめる
//
// 実行: firebase emulators:exec --only firestore --project demo-triage-test "node scripts/test-triage-emu.mjs"
//   （bash scripts/test-all.sh の2段目でも動く）
import { createRequire } from "node:module";
import path from "node:path";
import { EventEmitter } from "node:events";
import { fileURLToPath } from "node:url";

if (!process.env.FIRESTORE_EMULATOR_HOST) { console.error("FIRESTORE_EMULATOR_HOST がありません（emulators:exec で動かす）"); process.exit(2); }
process.env.GCLOUD_PROJECT ||= "demo-triage-test";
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

const ADMIN = "admin@example.test"; // 管理者（東京都と「県が分からない問い合わせ」の振り分け担当）
const STAFF = "staff@example.test", OTHER = "other@example.test", TRI = "triager@example.test", AREA = "area@example.test";
await db.collection("users").doc(ADMIN).set({ active: true, role: "admin", displayName: "管理 太郎", chatUserId: "111111" });
await db.collection("users").doc(STAFF).set({ active: true, role: "staff", displayName: "職員 一郎", chatUserId: "222222" });
await db.collection("users").doc(OTHER).set({ active: true, role: "staff", displayName: "職員 二郎" });
await db.collection("users").doc(TRI).set({ active: true, role: "staff", displayName: "振分 花子", chatUserId: "333333" });
await db.collection("users").doc(AREA).set({ active: true, role: "staff", displayName: "伺え 太郎", chatUserId: "444444", serviceAreas: ["大阪府"] });
await db.collection("appConfig").doc("settings").set({
  receptionChatWebhookUrl: HOOK, lpLegacyCloseDate: "2099-12-31",
  notifyQuoteChat: true, orderByConsent: false, mitsumoriLegacyCloseDate: "2099-12-31",
  triageAssignees: { "大阪府": [TRI, STAFF], "東京都": [ADMIN], "unknownPref": [ADMIN] }, // 北海道は空（未設定 → 県が分からない問い合わせの担当が代わり）
});

const cd = (id) => db.collection("cases").doc(id);
let evSeq = 0;
const at = (ms) => TS.fromMillis(ms);
// 書き込み 1 回ぶんの前後のスナップショットでトリガーのハンドラを動かす（_notifyLog の二重防止は event.id ごと）
async function change(caseId, patch) {
  const before = await cd(caseId).get();
  await cd(caseId).set({ ...before.data(), ...patch });
  const after = await cd(caseId).get();
  await fns.onCaseAssigned.run({ id: `ev-tri-${++evSeq}`, params: { caseId }, data: { before, after } });
  return (await cd(caseId).get()).data();
}
async function seed(caseId, data) { await cd(caseId).set(data); return data; }

section("A. 振り分けた人の記録（onCaseAssigned）");
{
  const base = { caseNumber: 1, officeName: "事業所A", status: 1, assignedUserId: null };
  await seed("c1", base);
  let d = await change("c1", { assignedUserId: STAFF, assignedUserName: "職員 一郎", assignedBy: ADMIN, assignedAt: at(1000) });
  check("空→人: triagedBy は決めた人（assignedBy）", d.triagedBy === ADMIN, JSON.stringify(d));
  check("  triagedByName は users の表示名", d.triagedByName === "管理 太郎", String(d.triagedByName));
  check("  triagedAt は assignedAt と同じ時刻", d.triagedAt && d.triagedAt.toMillis() === 1000, String(d.triagedAt));

  d = await change("c1", { assignedUserId: OTHER, assignedUserName: "職員 二郎", assignedBy: STAFF, assignedAt: at(2000) });
  check("付け替え: triagedBy は最初の人のまま", d.triagedBy === ADMIN && d.triagedByName === "管理 太郎" && d.triagedAt.toMillis() === 1000, JSON.stringify(d));

  await change("c1", { assignedUserId: null, assignedUserName: null, assignedBy: STAFF, assignedAt: at(3000) });
  d = await change("c1", { assignedUserId: TRI, assignedUserName: "振分 花子", assignedBy: OTHER, assignedAt: at(4000) });
  check("未割当に戻して選び直しても、triagedBy は最初の人のまま", d.triagedBy === ADMIN && d.triagedAt.toMillis() === 1000, JSON.stringify(d));
}
{
  chats.length = 0;
  await seed("c2", { caseNumber: 2, officeName: "事業所B", status: 1, assignedUserId: null });
  const d = await change("c2", { assignedUserId: STAFF, assignedUserName: "職員 一郎", assignedBy: STAFF, assignedAt: at(5000) });
  check("自分で自分を担当: triagedBy を書く", d.triagedBy === STAFF && d.triagedByName === "職員 一郎", JSON.stringify(d));
  check("  通知は送らない（今までどおり）", chats.length === 0, JSON.stringify(chats));
}
{
  const base = { caseNumber: 3, officeName: "事業所C", status: 2, assignedUserId: null };
  await seed("c3", base);
  const d = await change("c3", { assignedUserId: STAFF, assignedUserName: "職員 一郎" });
  check("統合（assignedBy なし）: 書かない", d.triagedBy === undefined && d.triagedAt === undefined, JSON.stringify(d));
  await seed("c4", { ...base, caseNumber: 4, assignedBy: ADMIN, assignedAt: at(1) });
  const d2 = await change("c4", { assignedUserId: STAFF, assignedUserName: "職員 一郎" });
  check("assignedAt が変わっていない（古い assignedBy が残っているだけ）: 書かない", d2.triagedBy === undefined, JSON.stringify(d2));
  await seed("c5", { ...base, caseNumber: 5, archived: true });
  const d3 = await change("c5", { assignedUserId: STAFF, assignedBy: ADMIN, assignedAt: at(9) });
  check("対象外（archived）: 書かない", d3.triagedBy === undefined, JSON.stringify(d3));
  await seed("c6", { ...base, caseNumber: 6 });
  const d4 = await change("c6", { assignedUserId: STAFF, assignedBy: "ghost@example.test", assignedAt: at(11) });
  check("users にいない人: 名前の代わりにメール（止めない）", d4.triagedBy === "ghost@example.test" && d4.triagedByName === "ghost@example.test", JSON.stringify(d4));
  await seed("c7", { ...base, caseNumber: 7, triagedBy: "old@example.test", triagedByName: "前の人", triagedAt: at(1) });
  const d5 = await change("c7", { assignedUserId: STAFF, assignedBy: ADMIN, assignedAt: at(13) });
  check("すでに入っている: 上書きしない", d5.triagedBy === "old@example.test" && d5.triagedByName === "前の人", JSON.stringify(d5));
}
{
  chats.length = 0;
  await seed("c8", { caseNumber: 8, officeName: "事業所H", status: 1, assignedUserId: null });
  await change("c8", { assignedUserId: STAFF, assignedUserName: "職員 一郎", assignedBy: ADMIN, assignedAt: at(15) });
  check("他の人が担当にしたとき【担当】の通知は今までどおり", chats.length === 1 && chats[0].includes("【担当】"), JSON.stringify(chats));
  // triagedBy の書き込みで起こる再発火: 「triagedBy 系の書き込みだけが変わった before → after」を渡す（担当は変わらない）。通知も記録も増えない
  const cur = (await cd("c8").get()).data();
  const { triagedBy, triagedByName, triagedAt, ...withoutTriage } = cur;
  check("  （前提）c8 には triagedBy が入っている", !!triagedBy && !!triagedAt, JSON.stringify(cur));
  const snap = (obj) => ({ exists: true, data: () => obj });
  const notifyLogsBefore = (await db.collection("_notifyLog").get()).size;
  await fns.onCaseAssigned.run({ id: `ev-tri-${++evSeq}`, params: { caseId: "c8" }, data: { before: snap(withoutTriage), after: snap(cur) } });
  check("triagedBy の書き込みだけが変わった再発火: 通知は増えない", chats.length === 1, JSON.stringify(chats));
  check("  記録（triagedBy・triagedAt）は変わらない", (await cd("c8").get()).data().triagedBy === triagedBy && (await cd("c8").get()).data().triagedAt.toMillis() === triagedAt.toMillis());
  check("  通知の記録（_notifyLog）も増えない", (await db.collection("_notifyLog").get()).size === notifyLogsBefore);
}

section("B. 受付通知の「伺える方」「振り分け担当」（LP の【新規】【追記】）");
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
let seq = 0;
const lp = (over = {}) => ({
  corpName: "社会福祉法人LPテスト", officeName: `LP事業所${++seq}`, name: "問合 太郎", phone: "03-0000-0000", email: `tri${seq}@example.test`,
  postalCode: "530-0001", prefecture: "大阪府", city: "大阪市北区", addressDetail: "梅田1-1",
  message: "【サービス種別】訪問介護\nテスト", intent: "consult", serviceCode: "11", serviceType: "訪問介護", ...over,
});
const NOCHAT = "（Chat の投稿が控えられていません）";
{
  chats.length = 0;
  const r = await http("webhookLpInquiry", lp());
  const t = chats[0] || NOCHAT;
  check("【新規】200", r.status === 200 && r.body.caseId, JSON.stringify(r));
  check("  📍 伺える方（大阪府）: 伺え 太郎さん（メンションなし）", t.includes("📍 伺える方（大阪府）: 伺え 太郎さん"), t);
  check("  🧭 振り分け担当（大阪府）: 設定した2人", t.includes("🧭 振り分け担当（大阪府）: <users/333333> <users/222222>"), t);
  check("  担当の行は出ない（作ったばかりで担当がいない）", !t.includes("👤"), t);
}
{
  chats.length = 0;
  await http("webhookLpInquiry", lp({ prefecture: "北海道", city: "札幌市", postalCode: "060-0001" }));
  const t = chats[0] || NOCHAT;
  // その県が空なら「県が分からない問い合わせ」の担当（ADMIN）を代わりに鳴らす（2026-12-23 次田さん決定）。それも空なら「未設定」（単体テストで確認）
  check("空の県: 「県が分からない問い合わせ」の担当を代わりに鳴らす", t.includes("🧭 振り分け担当（北海道・未設定のため代わり）: <users/111111>"), t);
  check("  伺える方がいなければ 📍 の行は出ない", !t.includes("📍"), t);
}
{
  const body = lp({ prefecture: "東京都", city: "千代田区", postalCode: "100-0001" });
  const r1 = await http("webhookLpInquiry", body);
  await cd(r1.body.caseId).update({ receivedAt: TS.fromMillis(Date.now() - 3600 * 1000) }); // 5分以内の同じ送信は重複として止めるので、受付を1時間前にする
  chats.length = 0;
  const r2 = await http("webhookLpInquiry", { ...body });
  const t2 = chats[0] || NOCHAT;
  check("【追記】は既存の案件に付く", r2.body.existing === true && t2.includes("【追記】"), t2);
  check("  担当がまだいなければ 🧭（東京都は設定した管理者）", t2.includes("🧭 振り分け担当（東京都）: <users/111111>"), t2);
  await cd(r1.body.caseId).update({ assignedUserId: STAFF, assignedUserName: "職員 一郎" });
  chats.length = 0;
  await http("webhookLpInquiry", { ...body });
  const t3 = chats[0] || NOCHAT;
  // STAFF の chatUserId の有無に依らないよう、行の頭と 📍・🧭 の有無で確かめる
  check("  担当が決まっていれば「👤 担当: 」だけ（📍 なし・振り分けの記録が無ければ 🧭 なし）", t3.includes("👤 担当: ") && !t3.includes("📍") && !t3.includes("🧭"), t3);
  await cd(r1.body.caseId).update({ triagedBy: ADMIN, triagedByName: "管理 太郎" });
  chats.length = 0;
  await http("webhookLpInquiry", { ...body });
  const t4 = chats[0] || NOCHAT;
  check("  振り分けの記録があれば「🧭 振り分け: 管理 太郎さん」（名前だけ）", t4.includes("👤 担当: ") && t4.includes("🧭 振り分け: 管理 太郎さん") && !t4.includes("📍") && !t4.includes("<users/111111>"), t4);
}

section("C. 【見積】の通知に振り分けの行が入る（1事業所・まとめ）");
{
  const mitsu = (over = {}) => ({
    intent: "download", corpName: "社会福祉法人見積テスト", contactName: "試験 花子", phone: "03-0000-0000",
    postalCode: "530-0001", prefecture: "大阪府", city: "大阪市北区", addressDetail: "梅田1-1",
    btSubsidyQty: 1, usbSubsidyQty: 0, btExtraQty: 0, usbExtraQty: 0, usbConnector: null, token: null,
    serviceCode: "11", serviceType: "訪問介護", subsidyCategory: "houmon", ...over,
  });
  chats.length = 0;
  const r = await http("webhookMitsumori", mitsu({ email: "q1@example.test", officeName: "見積事業所1" }));
  const t = chats[0] || NOCHAT;
  check("【見積】1事業所: 200", r.status === 200 && r.body.caseId, JSON.stringify(r.body));
  check("  本文に intakeLinesFor の結果（📍 伺える方・🧭 振り分け担当）が入る", t.includes("【見積】") && t.includes("📍 伺える方（大阪府）: 伺え 太郎さん") && t.includes("🧭 振り分け担当（大阪府）: <users/333333> <users/222222>"), t);

  chats.length = 0;
  const g = await http("webhookMitsumori", {
    ...mitsu({ email: "q2@example.test" }), corpName: "社会福祉法人まとめ",
    offices: [
      { officeName: "まとめ大阪", serviceCode: "11", subsidyCategory: "houmon", btSubsidyQty: 1, postalCode: "530-0001", prefecture: "大阪府", city: "大阪市北区", addressDetail: "1" },
      { officeName: "まとめ東京", serviceCode: "11", subsidyCategory: "houmon", btSubsidyQty: 1, postalCode: "100-0001", prefecture: "東京都", city: "千代田区", addressDetail: "1" },
    ],
  });
  const tg = chats[0] || NOCHAT;
  check("【見積】まとめ: 200", g.status === 200, JSON.stringify(g.body));
  check("  県が違う2件は「案件 #番号」の見出しで分かれる", /案件 #\d+\n📍 伺える方（大阪府）[^\n]*\n🧭 振り分け担当（大阪府）[^\n]*\n案件 #\d+\n🧭 振り分け担当（東京都）: <users\/111111>/.test(tg), tg);
}

console.log(results.join("\n"));
console.log(`\n合計: ${pass}/${pass + fail} 合格`);
process.exit(fail ? 1 : 0);
