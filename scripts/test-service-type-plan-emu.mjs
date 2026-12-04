// 見積もりページのサービス種別 → 助成金の区分（2026-12-04・案件 #539 の再発防止）を、Firestore エミュレータで
// 実際に webhookMitsumori を動かして確かめる。本番には繋がない（demo- プロジェクト・外への通信は止める）。
//
//   A. 短期入所生活介護（21）＋画面の plan=kyojyu（#539 と同じ取り違え）→ サーバーが houmon に決め直す。
//      見積もり・案件の plan は houmon・上限 64,000。見積もりに serviceType/serviceCode、案件に serviceType（CRM の事業種別）が入る。
//      対応記録に「サービス種別から決めた区分で作りました」
//   B. 表に無い種別（コード・名称）、コードと名称の食い違いは 400。何も書かない
//   C. 決めた区分の最大台数を超える補助対象の台数は 400（福祉用具貸与＝その他・最大1台に 2台）
//   D. 古い画面（種別なし）: 従来どおり plan で受ける。見積もりの serviceType は null。対応記録に「種別なし」
//   E. まとめ見積もり（offices[]）: 事業所ごとに種別から区分を決める。同じ事業所名でも別の種別は別の案件
//   F. 既存の案件の事業種別が空なら埋める
//   G. 介護福祉施設サービス（51）→ kyojyu・案件の事業種別は「介護老人福祉施設」。特定入所者介護サービス等（59）は案件の事業種別を入れない
//   H. 同じ事業所の別サービス: 新しい案件でも事業所の記録（offices）は使い回す・対応記録に「#N から分けた」（独立レビュー 中-1）
//   I. 台数: マイナス・小数・数字でない・追加11台は 400 で何も書かない（中-2）
//   J. 種別なし（古い画面）: 区分の最大台数を確かめる・閉じる日（appConfig mitsumoriLegacyCloseDate）以降は 400・Chat に「⚠ サービス種別なし」（中-3）
//   K. 継続リンクの案件の事業種別が違えば、リンクを使わない（低-1）
//
// 実行: firebase emulators:exec --only firestore --project demo-service-type-test "node scripts/test-service-type-plan-emu.mjs"
//   （bash scripts/test-all.sh の2段目でも動く）
import { createRequire } from "node:module";
import path from "node:path";
import { EventEmitter } from "node:events";
import { fileURLToPath } from "node:url";

if (!process.env.FIRESTORE_EMULATOR_HOST) { console.error("FIRESTORE_EMULATOR_HOST がありません（emulators:exec で動かす）"); process.exit(2); }
process.env.GCLOUD_PROJECT ||= "demo-service-type-test";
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
  intent: "download", corpName: "社会福祉法人テスト会", contactName: "試験 花子", phone: "03-0000-0000",
  postalCode: "100-0001", prefecture: "東京都", city: "千代田区", addressDetail: "千代田1-1",
  btSubsidyQty: 2, usbSubsidyQty: 0, btExtraQty: 0, usbExtraQty: 0, usbConnector: null, token: null,
  ...over,
});

// 閉じる日は遠い日付にしておく（この日付に左右されないように。J で過去の日付に切り替えて確かめる）
const SETTINGS = { orderByConsent: false, notifyQuoteChat: true, mitsumoriLegacyCloseDate: "2099-12-31",
  receptionChatWebhookUrl: "https://chat.googleapis.com/v1/spaces/TEST/messages?key=k&token=t" };
await db.collection("appConfig").doc("settings").set(SETTINGS);

// ===== A =====
section("A. 短期入所生活介護＋画面の plan=kyojyu → サーバーが houmon に決め直す（#539）");
{
  const r = await http("webhookMitsumori", base({
    email: "a@example.jp", officeName: "ショートステイA", serviceCode: "21", serviceType: "短期入所生活介護",
    subsidyCategory: "kyojyu", subsidyPlan: "居住・入所系",
  }));
  check("200 で作れる", r.status === 200 && r.body.quoteId, JSON.stringify(r.body));
  const q = await get(qd(r.body.quoteId));
  check("見積もりの plan は houmon", q.plan === "houmon", q.plan);
  check("見積もりの planLabel は訪問・通所・短期滞在系", /訪問・通所・短期滞在系/.test(q.planLabel), q.planLabel);
  check("助成金の充当は 2台で上限 64,000 以内（居住・入所系の 55,000 ではない）", q.amounts.grantAmt > 55000 && q.amounts.grantAmt <= 64000, String(q.amounts.grantAmt));
  check("見積もりに serviceType・serviceCode", q.serviceType === "短期入所生活介護" && q.serviceCode === "21", `${q.serviceType}/${q.serviceCode}`);
  const c = await get(cd(r.body.caseId));
  check("案件の subsidyCategory は houmon", c.subsidyCategory === "houmon", c.subsidyCategory);
  check("案件の事業種別（serviceType）は短期入所生活介護", c.serviceType === "短期入所生活介護", c.serviceType);
  const acts = await actsOf(r.body.caseId);
  const memo = acts.find((a) => /見積もりを作成/.test(a.subject || ""));
  check("対応記録にサービス種別", memo && /サービス種別: 短期入所生活介護（21）/.test(memo.body), memo && memo.body);
  check("対応記録に区分を直したこと", memo && /画面の指定（居住・入所系）ではなく、サービス種別から決めた区分/.test(memo.body), memo && memo.body);

  // 名称だけ（コードなし）でも同じに決まる
  const r2 = await http("webhookMitsumori", base({
    email: "a2@example.jp", officeName: "ショートステイA2", serviceType: "短期入所療養介護（介護老人保健施設）", subsidyCategory: "other", btSubsidyQty: 3,
  }));
  const q2 = r2.body.quoteId ? await get(qd(r2.body.quoteId)) : null;
  check("名称だけでも決まる（短期入所療養介護（老健）→ houmon・3台まで）", r2.status === 200 && q2 && q2.plan === "houmon" && q2.serviceCode === "22", JSON.stringify(r2.body));
  const c2 = q2 ? await get(cd(r2.body.caseId)) : {};
  check("案件の事業種別は CRM の名前（短期入所療養介護）", c2.serviceType === "短期入所療養介護", c2.serviceType);
}

// ===== B =====
section("B. 表に無い種別・食い違いは 400（何も書かない）");
{
  const before = [await count("quotes"), await count("cases"), await count("offices")];
  const bad = [
    { serviceCode: "99" },
    { serviceType: "介護予防・日常生活支援総合事業（訪問型サービス）" },
    { serviceType: "特養" },
    { serviceCode: "21", serviceType: "介護福祉施設サービス" },
  ];
  for (const b of bad) {
    const r = await http("webhookMitsumori", base({ email: "b@example.jp", officeName: "事業所B", subsidyCategory: "houmon", ...b }));
    check(`400: ${JSON.stringify(b)}`, r.status === 400 && /一覧にありません/.test(r.body.message || ""), `${r.status} ${JSON.stringify(r.body)}`);
  }
  const r = await http("webhookMitsumori", {
    ...base({ email: "b@example.jp", corpName: "法人B" }),
    offices: [
      { officeName: "B1", serviceCode: "11", subsidyCategory: "houmon", btSubsidyQty: 1, postalCode: "100-0001", prefecture: "東京都", city: "千代田区", addressDetail: "1" },
      { officeName: "B2", serviceCode: "00", subsidyCategory: "houmon", btSubsidyQty: 1, postalCode: "100-0001", prefecture: "東京都", city: "千代田区", addressDetail: "1" },
    ],
  });
  check("まとめ見積もりで1件でも表に無ければ全体が 400", r.status === 400 && /B2/.test(r.body.message || ""), `${r.status} ${JSON.stringify(r.body)}`);
  const after = [await count("quotes"), await count("cases"), await count("offices")];
  check("何も書いていない", JSON.stringify(before) === JSON.stringify(after), `${before} → ${after}`);
}

// ===== C =====
section("C. 決めた区分の最大台数を超えたら 400");
{
  const r = await http("webhookMitsumori", base({ email: "c@example.jp", officeName: "福祉用具C", serviceCode: "17", subsidyCategory: "houmon", btSubsidyQty: 2 }));
  check("福祉用具貸与（その他・最大1台）に 2台は 400", r.status === 400 && /最大1台/.test(r.body.message || ""), `${r.status} ${JSON.stringify(r.body)}`);
  const ok = await http("webhookMitsumori", base({ email: "c@example.jp", officeName: "福祉用具C", serviceCode: "17", subsidyCategory: "houmon", btSubsidyQty: 1 }));
  const q = ok.body.quoteId ? await get(qd(ok.body.quoteId)) : {};
  check("1台なら作れて plan は other", ok.status === 200 && q.plan === "other", JSON.stringify(ok.body));
}

// ===== D =====
section("D. 古い画面（種別なし）は従来どおり plan で受ける");
{
  const r = await http("webhookMitsumori", base({ email: "d@example.jp", officeName: "旧画面D", subsidyCategory: "kyojyu", btSubsidyQty: 2 }));
  check("200 で作れる", r.status === 200 && r.body.quoteId, JSON.stringify(r.body));
  const q = await get(qd(r.body.quoteId));
  check("plan は画面の指定のまま kyojyu", q.plan === "kyojyu", q.plan);
  check("見積もりの serviceType・serviceCode は null", q.serviceType === null && q.serviceCode === null);
  const c = await get(cd(r.body.caseId));
  check("案件の事業種別は入れない", !c.serviceType, c.serviceType);
  const memo = (await actsOf(r.body.caseId)).find((a) => /見積もりを作成/.test(a.subject || ""));
  check("対応記録に「種別なし」", memo && /サービス種別: なし（種別の欄が無い古い画面から/.test(memo.body), memo && memo.body);
  const bad = await http("webhookMitsumori", base({ email: "d@example.jp", officeName: "旧画面D", subsidyCategory: "xxx" }));
  check("種別もプランも不正なら 400（従来どおり）", bad.status === 400, String(bad.status));
}

// ===== E =====
section("E. まとめ見積もり: 事業所ごとに種別から区分・同じ事業所名でも別の種別は別の案件");
{
  const off = (o) => ({ postalCode: "100-0001", prefecture: "東京都", city: "千代田区", addressDetail: "1", btSubsidyQty: 1, ...o });
  const r = await http("webhookMitsumori", {
    ...base({ email: "e@example.jp", corpName: "法人E" }),
    offices: [
      off({ officeName: "総合ケアE", serviceCode: "21", subsidyCategory: "kyojyu" }),
      off({ officeName: "総合ケアE", serviceCode: "51", subsidyCategory: "houmon" }),
      off({ officeName: "総合ケアE", serviceCode: "17", subsidyCategory: "houmon" }),
    ],
  });
  check("200 ok", r.status === 200 && r.body.status === "ok", JSON.stringify(r.body));
  const qs = await Promise.all((r.body.quotes || []).map((x) => get(qd(x.quoteId))));
  check("区分は houmon / kyojyu / other", qs.map((q) => q && q.plan).join(",") === "houmon,kyojyu,other", qs.map((q) => q && q.plan).join(","));
  const caseIds = new Set((r.body.quotes || []).map((x) => x.caseId));
  check("3件とも別の案件（同じ事業所名でも上書きしない）", caseIds.size === 3, [...caseIds].join(","));
  const cs = await Promise.all([...caseIds].map((id) => get(cd(id))));
  check("3件とも事業所の記録（offices）は同じ1件（割らない）", new Set(cs.map((c) => c.officeId)).size === 1, cs.map((c) => c.officeId).join(","));
  const splitActs = (await Promise.all([...caseIds].map(actsOf))).flat().filter((a) => /新しい案件に分けました（事業所の記録は共通）/.test(a.body || ""));
  check("2件目・3件目の対応記録に「#N から分けた」", splitActs.length === 2, String(splitActs.length));
  check("案件の事業種別は 短期入所生活介護／介護老人福祉施設／福祉用具貸与",
    cs.map((c) => c.serviceType).sort().join(",") === ["介護老人福祉施設", "短期入所生活介護", "福祉用具貸与"].sort().join(","), cs.map((c) => c.serviceType).join(","));
  // 同じ種別でもう一度 → 同じ案件の次の版
  const r2 = await http("webhookMitsumori", base({ email: "e@example.jp", officeName: "総合ケアE", serviceCode: "51", subsidyCategory: "kyojyu", btSubsidyQty: 2 }));
  const kyojyuCase = (r.body.quotes || [])[1]?.caseId;
  check("同じ種別の見積もりは同じ案件の次の版", r2.status === 200 && r2.body.caseId === kyojyuCase && r2.body.version === 2, JSON.stringify(r2.body));
}

// ===== F =====
section("F. 既存の案件（事業種別が空）なら埋める");
{
  await db.collection("cases").doc("caseF").set({
    caseNumber: 9001, officeName: "既存F", contactEmail: "f@example.jp", status: 1, receivedAt: admin.firestore.Timestamp.now(),
  });
  const r = await http("webhookMitsumori", base({ email: "f@example.jp", officeName: "既存F", serviceCode: "43", subsidyCategory: "houmon", btSubsidyQty: 1 }));
  check("既存の案件に入る", r.status === 200 && r.body.caseId === "caseF", JSON.stringify(r.body));
  const c = await get(cd("caseF"));
  check("案件の事業種別が居宅介護支援で埋まる", c.serviceType === "居宅介護支援", c.serviceType);
}

// ===== G =====
section("G. 施設の代表例・CRM の一覧に無い種別");
{
  const r = await http("webhookMitsumori", base({ email: "g@example.jp", officeName: "特養G", serviceCode: "51", subsidyCategory: "houmon", btSubsidyQty: 2 }));
  const q = r.body.quoteId ? await get(qd(r.body.quoteId)) : {};
  check("介護福祉施設サービス → kyojyu", q.plan === "kyojyu", JSON.stringify(r.body));
  const c = r.body.caseId ? await get(cd(r.body.caseId)) : {};
  check("案件の事業種別は介護老人福祉施設", c.serviceType === "介護老人福祉施設", c.serviceType);
  const r2 = await http("webhookMitsumori", base({ email: "g2@example.jp", officeName: "G2", serviceCode: "59", subsidyCategory: "houmon", btSubsidyQty: 1 }));
  const q2 = r2.body.quoteId ? await get(qd(r2.body.quoteId)) : {};
  check("特定入所者介護サービス等 → kyojyu・見積もりに種別", q2.plan === "kyojyu" && q2.serviceCode === "59", JSON.stringify(r2.body));
  const c2 = r2.body.caseId ? await get(cd(r2.body.caseId)) : {};
  check("案件の事業種別は入れない（CRM の一覧に無い）", !c2.serviceType, c2.serviceType);
}

// ===== H =====
section("H. 同じ事業所の別サービス（1件ずつ）: 事業所の記録を使い回し、#N から分けたと残す");
{
  const r1 = await http("webhookMitsumori", base({ email: "h@example.jp", officeName: "総合ケアH", serviceCode: "11", subsidyCategory: "houmon", btSubsidyQty: 1 }));
  const r2 = await http("webhookMitsumori", base({ email: "h@example.jp", officeName: "総合ケアH", serviceCode: "17", subsidyCategory: "other", btSubsidyQty: 1 }));
  check("2件とも作れて別の案件", r1.status === 200 && r2.status === 200 && r1.body.caseId !== r2.body.caseId, JSON.stringify([r1.body, r2.body]));
  const c1 = await get(cd(r1.body.caseId)), c2 = await get(cd(r2.body.caseId));
  check("事業所の記録は同じ", c1.officeId && c1.officeId === c2.officeId, `${c1.officeId} / ${c2.officeId}`);
  const offs = (await db.collection("offices").where("officeName", "==", "総合ケアH").get()).size;
  check("offices は1件だけ", offs === 1, String(offs));
  const memo = (await actsOf(r2.body.caseId)).find((a) => /見積もりを作成/.test(a.subject || ""));
  check(`対応記録に「#${c1.caseNumber}（事業種別 訪問介護）…分けました」`, memo && memo.body.includes(`同じ事業所の案件 #${c1.caseNumber}（事業種別 訪問介護）とは別の事業種別のため、新しい案件に分けました（事業所の記録は共通）`), memo && memo.body);
}

// ===== I =====
section("I. 台数は 0 以上の整数（マイナス・小数・数字でない・追加11台は 400）");
{
  const before = [await count("quotes"), await count("cases"), await count("offices")];
  const bad = [
    [{ btSubsidyQty: -2, usbSubsidyQty: 3 }, "0 以上の整数"],
    [{ btSubsidyQty: 1.5 }, "0 以上の整数"],
    [{ btSubsidyQty: "abc" }, "0 以上の整数"],
    [{ btSubsidyQty: 1, btExtraQty: -1 }, "0 以上の整数"],
    [{ btSubsidyQty: 1, usbExtraQty: 11 }, "10台まで"],
  ];
  for (const [q, msg] of bad) {
    const r = await http("webhookMitsumori", base({ email: "i@example.jp", officeName: "事業所I", serviceCode: "17", subsidyCategory: "other", btSubsidyQty: 0, ...q }));
    check(`400: ${JSON.stringify(q)}`, r.status === 400 && (r.body.message || "").includes(msg), `${r.status} ${JSON.stringify(r.body)}`);
  }
  const g = await http("webhookMitsumori", {
    ...base({ email: "i@example.jp", corpName: "法人I" }),
    offices: [
      { officeName: "I1", serviceCode: "11", btSubsidyQty: 1, postalCode: "100-0001", prefecture: "東京都", city: "千代田区", addressDetail: "1" },
      { officeName: "I2", serviceCode: "17", btSubsidyQty: -2, usbSubsidyQty: 3, postalCode: "100-0001", prefecture: "東京都", city: "千代田区", addressDetail: "1" },
    ],
  });
  check("まとめでも1件のマイナスで全体が 400", g.status === 400 && /I2/.test(g.body.message || ""), `${g.status} ${JSON.stringify(g.body)}`);
  const ok = await http("webhookMitsumori", base({ email: "i2@example.jp", officeName: "事業所I2", serviceCode: "11", btSubsidyQty: "2", btExtraQty: "10" }));
  check("数字の文字列（\"2\"・\"10\"）は受ける", ok.status === 200, JSON.stringify(ok.body));
  const after = [await count("quotes"), await count("cases"), await count("offices")];
  check("400 のときは何も書いていない（受けた1件の分だけ増える）", after[0] === before[0] + 1 && after[1] === before[1] + 1, `${before} → ${after}`);
}

// ===== J =====
section("J. 種別なし（古い画面）: 最大台数・閉じる日・Chat の注意");
{
  const r = await http("webhookMitsumori", base({ email: "j@example.jp", officeName: "旧画面J", subsidyCategory: "kyojyu", btSubsidyQty: 3 }));
  check("古い道でも区分の最大台数を確かめる（居住・入所系に3台は 400）", r.status === 400 && /最大2台/.test(r.body.message || ""), `${r.status} ${JSON.stringify(r.body)}`);
  chats.length = 0;
  const ok = await http("webhookMitsumori", base({ email: "j@example.jp", officeName: "旧画面J", subsidyCategory: "kyojyu", btSubsidyQty: 2 }));
  check("閉じる日より前は受ける", ok.status === 200, JSON.stringify(ok.body));
  check("Chat の本文に「⚠ サービス種別なし（古い画面）」", chats.some((t) => t.includes("⚠ サービス種別なし（古い画面）")), JSON.stringify(chats));
  chats.length = 0;
  const g = await http("webhookMitsumori", {
    ...base({ email: "j3@example.jp", corpName: "法人J" }),
    offices: [
      { officeName: "J1", subsidyCategory: "houmon", btSubsidyQty: 1, postalCode: "100-0001", prefecture: "東京都", city: "千代田区", addressDetail: "1" },
      { officeName: "J2", serviceCode: "17", btSubsidyQty: 1, postalCode: "100-0001", prefecture: "東京都", city: "千代田区", addressDetail: "1" },
    ],
  });
  const line1 = (chats[0] || "").split("\n").find((l) => l.includes("J1")) || "", line2 = (chats[0] || "").split("\n").find((l) => l.includes("J2")) || "";
  check("まとめの Chat は種別なしの行だけに ⚠", g.status === 200 && line1.includes("⚠ サービス種別なし（古い画面）") && !line2.includes("⚠"), JSON.stringify(chats));
  chats.length = 0;
  const withSvc = await http("webhookMitsumori", base({ email: "j4@example.jp", officeName: "新画面J4", serviceCode: "21", btSubsidyQty: 1 }));
  check("種別ありの Chat には ⚠ が出ない・種別が出る", withSvc.status === 200 && chats.some((t) => t.includes("サービス種別: 短期入所生活介護")) && !chats.some((t) => t.includes("⚠ サービス種別なし")), JSON.stringify(chats));

  // 閉じる日を今日にする → 種別なしは 400（設定は毎回読み直すので、すぐ効く）
  const todayJst = new Date(Date.now() + 9 * 3600 * 1000).toISOString().slice(0, 10);
  await db.collection("appConfig").doc("settings").set({ ...SETTINGS, mitsumoriLegacyCloseDate: todayJst });
  const before = await count("quotes");
  const closed = await http("webhookMitsumori", base({ email: "j5@example.jp", officeName: "旧画面J5", subsidyCategory: "houmon", btSubsidyQty: 1 }));
  check("閉じる日（今日）以降は種別なしを 400", closed.status === 400 && /サービス種別の指定がありません/.test(closed.body.message || ""), `${closed.status} ${JSON.stringify(closed.body)}`);
  const closedG = await http("webhookMitsumori", {
    ...base({ email: "j6@example.jp", corpName: "法人J6" }),
    offices: [
      { officeName: "J61", serviceCode: "11", btSubsidyQty: 1, postalCode: "100-0001", prefecture: "東京都", city: "千代田区", addressDetail: "1" },
      { officeName: "J62", subsidyCategory: "houmon", btSubsidyQty: 1, postalCode: "100-0001", prefecture: "東京都", city: "千代田区", addressDetail: "1" },
    ],
  });
  check("まとめでも種別なしが1件あれば全体が 400", closedG.status === 400 && /J62/.test(closedG.body.message || ""), `${closedG.status} ${JSON.stringify(closedG.body)}`);
  check("何も書いていない", (await count("quotes")) === before);
  const svcOk = await http("webhookMitsumori", base({ email: "j5@example.jp", officeName: "新画面J5", serviceCode: "11", btSubsidyQty: 1 }));
  check("閉じた後も種別ありは受ける", svcOk.status === 200, JSON.stringify(svcOk.body));
  // 明日にすれば開く／不正な値は既定（2026-12-21）
  const tomorrow = new Date(Date.now() + 33 * 3600 * 1000).toISOString().slice(0, 10);
  await db.collection("appConfig").doc("settings").set({ ...SETTINGS, mitsumoriLegacyCloseDate: tomorrow });
  const open = await http("webhookMitsumori", base({ email: "j7@example.jp", officeName: "旧画面J7", subsidyCategory: "houmon", btSubsidyQty: 1 }));
  check("閉じる日が明日なら、今日はまだ受ける", open.status === 200, JSON.stringify(open.body));
  await db.collection("appConfig").doc("settings").set({ ...SETTINGS, mitsumoriLegacyCloseDate: "12/21" });
  const def = await http("webhookMitsumori", base({ email: "j8@example.jp", officeName: "旧画面J8", subsidyCategory: "houmon", btSubsidyQty: 1 }));
  const expectClosed = todayJst >= "2026-12-21";
  check(`不正な値なら既定の 2026-12-21 で判定（今日 ${todayJst} は${expectClosed ? "閉じている" : "まだ開いている"}）`, def.status === (expectClosed ? 400 : 200), `${def.status}`);
  await db.collection("appConfig").doc("settings").set(SETTINGS);
}

// ===== K =====
section("K. 継続リンクの案件の事業種別が違えば、リンクを使わない");
{
  await db.collection("cases").doc("caseK").set({
    caseNumber: 9002, officeName: "LP事業所K", contactEmail: "k@example.jp", status: 1, serviceType: "訪問介護", receivedAt: admin.firestore.Timestamp.now(),
  });
  const tok = "a".repeat(32);
  await db.collection("leadTokens").doc(tok).set({ caseId: "caseK", officeId: "", email: "k@example.jp", prefill: {},
    expiresAt: admin.firestore.Timestamp.fromDate(new Date(Date.now() + 86400000)), usedFor: [] });
  const r = await http("webhookMitsumori", base({ email: "k@example.jp", officeName: "LP事業所K", serviceCode: "17", btSubsidyQty: 1, token: tok }));
  check("別の案件になる（#9002 の版にしない）", r.status === 200 && r.body.caseId !== "caseK", JSON.stringify(r.body));
  const memo = r.body.caseId ? (await actsOf(r.body.caseId)).find((a) => /見積もりを作成/.test(a.subject || "")) : null;
  check("対応記録に「継続リンクの案件 #9002 …入れていません」", memo && /継続リンクの案件 #9002（事業種別 訪問介護）とは種別が違うため/.test(memo.body), memo && memo.body);
  const same = await http("webhookMitsumori", base({ email: "k@example.jp", officeName: "LP事業所K", serviceCode: "11", btSubsidyQty: 1, token: tok }));
  check("同じ種別ならリンクの案件に入る", same.status === 200 && same.body.caseId === "caseK", JSON.stringify(same.body));
}

console.log(results.join("\n"));
console.log(`\n合計: ${pass} 合格 / ${fail} 不合格`);
process.exit(fail ? 1 : 0);
