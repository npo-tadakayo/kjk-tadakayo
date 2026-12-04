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

await db.collection("appConfig").doc("settings").set({ orderByConsent: false, notifyQuoteChat: false });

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

console.log(results.join("\n"));
console.log(`\n合計: ${pass} 合格 / ${fail} 不合格`);
process.exit(fail ? 1 : 0);
