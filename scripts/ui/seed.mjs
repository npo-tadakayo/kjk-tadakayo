// 画面テスト用のダミーデータをエミュレータに入れる（scripts/ui・2026-12-12）
//
// ・つなぐのはローカルのエミュレータだけ（Firestore 127.0.0.1:8080・Auth 127.0.0.1:9099）。
//   プロジェクトIDは demo-kjk 以外を受け付けない（demo- で始まるIDはエミュレータ専用で本番への経路を持たない）。
// ・入れる前に Firestore（本番DB・練習DBの両方）と Auth を空にする。何度動かしても同じ状態から始まる。
// ・ルールを通さずに書く（エミュレータの管理者用トークン "Bearer owner"）。画面の動きはルールどおりに確かめる。
// ・実在の人名・事業所名・電話番号は使わない。メールは CRM がログインを @tadakayo.jp に限っているため
//   uitest-*@tadakayo.jp（エミュレータの中だけのダミー）にする。
//
// 単体でも動く: node scripts/ui/seed.mjs（エミュレータが起動していること）

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

export const PROJECT = "demo-kjk";
const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..");
const FS = process.env.FIRESTORE_EMULATOR_HOST || "127.0.0.1:8080";
const AUTH = process.env.FIREBASE_AUTH_EMULATOR_HOST || "127.0.0.1:9099";

function assertLocal() {
  if (PROJECT !== "demo-kjk") throw new Error("seed: プロジェクトIDが demo-kjk ではない");
  for (const h of [FS, AUTH]) {
    if (!/^(127\.0\.0\.1|localhost):\d+$/.test(h)) throw new Error(`seed: エミュレータの宛先がローカルではない: ${h}`);
  }
}

export const USERS = {
  admin:   { email: "uitest-admin@tadakayo.jp",   name: "テスト管理者",   role: "admin" },
  staff:   { email: "uitest-staff@tadakayo.jp",   name: "テスト職員",     role: "staff" },
  trainee: { email: "uitest-trainee@tadakayo.jp", name: "テスト練習生",   role: "trainee" },
  viewer:  { email: "uitest-viewer@tadakayo.jp",  name: "テスト閲覧者",   role: "viewer" },
};

// 停止の人（2026-12-12 2-1d・ズレ一覧 R6）: active が false の人と、active の項目そのものが無い人。どちらも画面に入れない
export const STOPPED_USERS = {
  inactive: { email: "uitest-inactive@tadakayo.jp", name: "テスト停止",     role: "staff", active: false },
  noactive: { email: "uitest-noactive@tadakayo.jp", name: "テスト有効なし", role: "staff" },
};

export const OFFICES = {
  A: { id: "ui-office-a", corpName: "テスト法人A", officeName: "テスト事業所A", address: "東京都テスト区1-1-1" },
  B: { id: "ui-office-b", corpName: "テスト法人B", officeName: "テスト事業所B", address: "大阪府テスト市2-2-2" },
};

// A は訪問予定日あり（2026-12-12 2-1c: 案件詳細が訪問の時刻・形式の欄を「使える」に戻す道を通し、閲覧のみで止め直せるかを確かめる）
export const CASES = {
  A: { id: "ui-case-a", caseNumber: 1, office: OFFICES.A, status: 3, visitInDays: 7 },
// B は状態7に40日いる（既定の赤は30日以上）＝ホームの「止まっている案件」と ?stale= の確認用（2026-12-13 U2a）
  B: { id: "ui-case-b", caseNumber: 2, office: OFFICES.B, status: 7, stuckDays: 40 },
};

export const SHIPMENT = { id: "ui-ship-1", case: CASES.A };

// 有効な認定パートナー（2026-12-12 2-1a: パートナー管理タブのボタンの出し分けを確かめる。ダミー）
export const PARTNER = { email: "test-partner@example.com", partnerName: "テストパートナーA" };

// 認定パートナーからの受注（2026-12-12 2-1c: 受注の一覧の状態の選択欄が、閲覧のみで止まるかを確かめる。ダミー）
export const PARTNER_ORDER = { id: "ui-po-1", soNumber: "SO-UI-0001" };

// JS の値を Firestore REST の Value に直す（使う型だけ）
function val(v) {
  if (v === null || v === undefined) return { nullValue: null };
  if (v instanceof Date) return { timestampValue: v.toISOString() };
  if (Array.isArray(v)) return { arrayValue: { values: v.map(val) } };
  if (typeof v === "boolean") return { booleanValue: v };
  if (typeof v === "number") return Number.isInteger(v) ? { integerValue: String(v) } : { doubleValue: v };
  if (typeof v === "object") return { mapValue: { fields: fields(v) } };
  return { stringValue: String(v) };
}
function fields(o) { return Object.fromEntries(Object.entries(o).map(([k, v]) => [k, val(v)])); }

async function req(method, url, body) {
  const r = await fetch(url, {
    method,
    headers: { "Content-Type": "application/json", Authorization: "Bearer owner" },
    body: body ? JSON.stringify(body) : undefined,
  });
  if (!r.ok) throw new Error(`seed: ${method} ${url} → ${r.status} ${await r.text()}`);
  return r;
}

// ルールを読み込ませる。
// 本番は DB ごとにルールが違う（(default)＝firestore.rules／practice＝firestore.practice.rules）が、
// Firestore エミュレータは DB ごとのルールを持てない（1つのルールを全DBに当てる）。そこで画面テストでは
//   本番DBのルール（そのまま）＋ 練習DBのルールの中身（database == "practice" のときだけ効くように絞る）
// を1つにして読み込ませる。Firestore のルールは「どれか1つの match が許せば通る」ので、
//   ・(default) は本番DBのルールそのもの（練習DBの分は database 条件で効かない）
//   ・practice は練習DBのルール ＋ 本番DBのルールの許可（練習DBに users は無いので実質同じ）
// になる。元のルールファイルは書き換えない（ここで文字列として組み立てるだけ）。
export function mergedRules(repoRoot) {
  const read = (f) => fs.readFileSync(path.join(repoRoot, f), "utf8");
  const main = read("firestore.rules");
  const prac = read("firestore.practice.rules");
  const open = "match /databases/{database}/documents {";
  const i = prac.indexOf(open);
  if (i < 0 || !main.includes(open)) throw new Error("seed: ルールの形が想定と違う（match /databases/{database}/documents が無い）");
  // 練習DBのルールの中身（最後の2つの } ＝ documents と service の閉じを除く）
  let body = prac.slice(i + open.length);
  body = body.replace(/\}\s*\}\s*$/, "");
  if (!/function isTadakayoStaff\(\)\s*\{\s*return /.test(body)) throw new Error("seed: 練習DBのルールに isTadakayoStaff() が無い");
  body = body.replace(/isTadakayoStaff\(\)/g, "uiPracticeStaff()")
    .replace(/function uiPracticeStaff\(\)\s*\{\s*return /, "function uiPracticeStaff() {\n      return database == 'practice' && ");
  // 練習DBの users・_notifyLog の if false はそのまま残る（本番のルールと OR になるだけ）
  const j = main.lastIndexOf("}", main.lastIndexOf("}") - 1); // documents の閉じ
  return main.slice(0, j) + "\n    // ===== ここから練習DB（scripts/ui/seed.mjs が足した・database == 'practice' のときだけ） =====\n"
    + body + "\n  " + main.slice(j);
}

export async function loadRules(repoRoot) {
  assertLocal();
  const content = mergedRules(repoRoot);
  await req("PUT", `http://${FS}/emulator/v1/projects/${PROJECT}:securityRules`,
    { rules: { files: [{ name: "firestore.rules", content }] } });
}

export async function clearAll() {
  assertLocal();
  for (const db of ["(default)", "practice"]) {
    await req("DELETE", `http://${FS}/emulator/v1/projects/${PROJECT}/databases/${db}/documents`);
  }
  await req("DELETE", `http://${AUTH}/emulator/v1/projects/${PROJECT}/accounts`);
}

export async function seed() {
  await loadRules(REPO);
  await clearAll();
  const base = `projects/${PROJECT}/databases/(default)/documents`;
  const now = new Date();
  const daysAgo = (n) => new Date(now.getTime() - n * 86400000);
  const ymdJst = (d) => new Date(d.getTime() + 9 * 3600000).toISOString().slice(0, 10);
  const docs = [];
  const put = (path, data) => docs.push({ update: { name: `${base}/${path}`, fields: fields(data) } });

  for (const u of Object.values(USERS)) {
    put(`users/${u.email}`, { role: u.role, active: true, name: u.name });
  }
  for (const u of Object.values(STOPPED_USERS)) {
    put(`users/${u.email}`, "active" in u ? { role: u.role, active: u.active, name: u.name } : { role: u.role, name: u.name });
  }
  // トレーナー名簿（2026-12-13 2-4a）: 管理者・スタッフ・練習生。練習生は名簿にいてもトレーナーの候補に出ないことを見る
  // 練習生の育成コースの進み具合（2026-12-13 U2b）: STEP1 の動画 L-A だけ見終わり＝ホームのカードは「STEP1 はじめに」・次は動画 L-B
  put(`learningProgress/${USERS.trainee.email}`, { name: USERS.trainee.name, startedAt: now.getTime(),
    videos: { "L-A": { maxPos: 100, duration: 100, doneAt: now.getTime() } } });
  put("appConfig/supportTrainers", { ids: [USERS.admin.email, USERS.staff.email, USERS.trainee.email] });
  for (const o of Object.values(OFFICES)) {
    put(`offices/${o.id}`, {
      corpName: o.corpName, officeName: o.officeName, address: o.address,
      phone: "050-0000-0000", createdAt: daysAgo(10), updatedAt: daysAgo(10),
    });
  }
  for (const c of Object.values(CASES)) {
    put(`cases/${c.id}`, {
      caseNumber: c.caseNumber, officeId: c.office.id, officeName: c.office.officeName, corpName: c.office.corpName,
      contactName: "テスト 担当", contactEmail: "contact@example.com", contactPhone: "050-0000-0000",
      source: "manual", status: c.status, assignedUserId: USERS.staff.email, assignedUserName: USERS.staff.name,
      referralSource: null, receivedAt: daysAgo(5 + c.caseNumber), updatedAt: daysAgo(1), cardReaders: [],
      subsidyCategory: null, expectedSubsidyAmount: null, lostReason: null, orderedAt: null, completedAt: null,
      ...(c.stuckDays != null ? { statusChangedAt: daysAgo(c.stuckDays), statusChangedTo: c.status } : {}),
      ...(c.visitInDays != null ? { visitDate: ymdJst(daysAgo(-c.visitInDays)) } : {}),
    });
  }
  const sc = SHIPMENT.case;
  put(`shipments/${SHIPMENT.id}`, {
    caseId: sc.id, officeId: sc.office.id, officeName: sc.office.officeName, corpName: sc.office.corpName,
    shipType: "direct", status: "shipped", items: [{ sku: "UI-TEST-SKU", qty: 1, unitPrice: 1000 }],
    shippingFee: 0, createdAt: daysAgo(2), updatedAt: daysAgo(2), shippedAt: daysAgo(2),
  });

  put(`partners/${PARTNER.email}`, {
    email: PARTNER.email, partnerName: PARTNER.partnerName, corpName: "テスト法人P", postal: "000-0000",
    address: "東京都テスト区3-3-3", phone: "050-0000-0000", contactEmail: PARTNER.email, contacts: [],
    active: true, createdAt: daysAgo(3), updatedAt: daysAgo(3),
  });

  put(`partnerOrders/${PARTNER_ORDER.id}`, {
    soNumber: PARTNER_ORDER.soNumber, partnerEmail: PARTNER.email, partnerName: PARTNER.partnerName, status: "received",
    items: [{ sku: "UI-TEST-SKU", qty: 1 }], shipping: { officeName: OFFICES.A.officeName, company: OFFICES.A.corpName },
    createdAt: daysAgo(1), updatedAt: daysAgo(1),
  });

  await req("POST", `http://${FS}/v1/${base}:commit`, { writes: docs });
  return { docs: docs.length };
}

// 売上シミュレーターの確認用（2026-12-12 CRM改良 2-2c・決定24・25）。
// ほかの画面の確認が全部終わってから入れる（出荷・請求の商品一覧などを変えないため。screens.test.mjs の runSimulator）。
// 卸値の段は本番の商品マスタと同じ形。前に保存した仕入値（costBT・costUSB）は、画面が使わず、保存で消えることを見るためのもの
export const SIM_PRODUCTS = {
  // BT の 31台〜 は本番では 11〜30台 と同じ 7,050。段の選び違い（11〜30台を使う）を見分けるため、ここでは別の値にする
  "cir415a-01": { name: "テスト用 BT", wholesale1: 7650, wholesale2_10: 7520, wholesale11_30: 7050, wholesale31: 7000 },
  "cir315a-02": { name: "テスト用 USB（Type-A）", wholesale1: 3580, wholesale2_10: 3490, wholesale11_30: 3000, wholesale31: 2950 },
};
export const SIM_SAVED = { costBT: 9999, costUSB: 8888, reward: 10000, donation: 3000, counts: { houmon_4: 2, other_1: 1 } };
export async function seedSimulator() {
  assertLocal();
  const base = `projects/${PROJECT}/databases/(default)/documents`;
  const writes = [
    ...Object.entries(SIM_PRODUCTS).map(([sku, d]) => ({ update: { name: `${base}/products/${sku}`, fields: fields(d) } })),
    { update: { name: `${base}/appConfig/simulator`, fields: fields(SIM_SAVED) } },
  ];
  await req("POST", `http://${FS}/v1/${base}:commit`, { writes });
}

// 「募集のご案内」（説明資料）の確認用（2026-12-12 CRM改良 2-2e・N10・決定28）。
// 種の最初は appConfig/settings が無い（＝卸価格が読めない）。確認の途中で卸価格だけを入れる（ほかの設定は触らない）。
// 値は 12/12 の本番の料金・送料設定と同じ（税別・[1台, 2〜10台, 11〜30台, 31台〜]）
export const BRIEF_PARTNER_PRICING = {
  "cir415a-01": [8000, 8000, 8000, 8000],
  "cir315a-02": [4000, 4000, 3510, 3460],
  "cir315a-04": [4000, 4000, 3670, 3610],
};
// 説明資料の「お申し込み・お問い合わせ」の担当・連絡先（2026-12-13 2-6c・M8。設定に無ければ説明資料を作らない）
export const BRIEF_PARTNER_CONTACT = { partnerContactName: "テスト 担当", partnerContactEmail: "kjk-staff@tadakayo.jp", partnerContactPhone: "050-8894-9502" };
export async function seedPartnerPricing({ contact = false } = {}) {
  assertLocal();
  const base = `projects/${PROJECT}/databases/(default)/documents`;
  const data = contact ? { partnerPricing: BRIEF_PARTNER_PRICING, ...BRIEF_PARTNER_CONTACT } : { partnerPricing: BRIEF_PARTNER_PRICING };
  const writes = [{
    update: { name: `${base}/appConfig/settings`, fields: fields(data) },
    updateMask: { fieldPaths: Object.keys(data) },
  }];
  await req("POST", `http://${FS}/v1/${base}:commit`, { writes });
}

if (import.meta.url === `file://${process.argv[1]}`) {
  seed().then((r) => console.log(`seed: ${r.docs} 件を入れた（project=${PROJECT}）`))
    .catch((e) => { console.error(e.message); process.exit(1); });
}

// 事業種別が空の案件（2026-12-13 U6・見積もりを作る画面が事業種別を先に聞くことの確認用）。
// 一覧の件数などを変えないよう、seed には入れず、確かめる直前に足して直後に消す
export const NOSVC_CASE = { id: "ui-case-nosvc", caseNumber: 99, office: OFFICES.A };
const DOCS = () => `http://${FS}/v1/projects/${PROJECT}/databases/(default)/documents`;
export async function putNoServiceCase() {
  assertLocal();
  const c = NOSVC_CASE, now = new Date();
  await req("PATCH", `${DOCS()}/cases/${c.id}`, { fields: fields({
    caseNumber: c.caseNumber, officeId: c.office.id, officeName: "【確認用】事業種別なし", corpName: c.office.corpName,
    contactName: "テスト 担当", contactEmail: "contact@example.com", contactPhone: "050-0000-0000",
    source: "manual", status: 3, assignedUserId: USERS.staff.email, assignedUserName: USERS.staff.name,
    referralSource: null, receivedAt: now, updatedAt: now, cardReaders: [], serviceType: null,
  }) });
}
export async function readCaseServiceType() {
  assertLocal();
  const r = await req("GET", `${DOCS()}/cases/${NOSVC_CASE.id}`);
  const f = (await r.json()).fields || {};
  return f.serviceType?.stringValue || null;
}
export async function deleteNoServiceCase() {
  assertLocal();
  await req("DELETE", `${DOCS()}/cases/${NOSVC_CASE.id}`).catch(() => {});
}

// 住所が未登録の案件（2026-12-22・都道府県の絞り込みの確認用）。事業所の無い案件を、確かめる直前に足して直後に消す
const NOAREA_ID = "ui-case-noarea";
export async function putNoAreaCase() {
  assertLocal();
  const now = new Date();
  await req("PATCH", `${DOCS()}/cases/${NOAREA_ID}`, { fields: fields({
    caseNumber: 97, officeName: "【確認用】住所なし", corpName: "【確認用】法人", source: "manual", status: 3,
    assignedUserId: USERS.staff.email, assignedUserName: USERS.staff.name, receivedAt: now, updatedAt: now, cardReaders: [],
  }) });
}
export async function deleteNoAreaCase() {
  assertLocal();
  await req("DELETE", `${DOCS()}/cases/${NOAREA_ID}`).catch(() => {});
}

// 保存済みの見積書PDFがある見積もり（2026-12-13 U8・送付ボタンの確認画面の確認用）。
// 一覧の件数などを変えないよう、seed には入れず、確かめる直前に足して直後に消す。まだ送っていない（mailedAt なし）
export const SENDQ = { caseId: "ui-case-sendq", quoteId: "ui-quote-sendq", caseNumber: 98, estNo: "EST-UI-0098", totalIncl: 123456, email: "contact@example.com", office: OFFICES.A };
export async function putSendQuoteCase() {
  assertLocal();
  const c = SENDQ, now = new Date(), until = new Date(Date.now() + 30 * 86400000);
  await req("PATCH", `${DOCS()}/cases/${c.caseId}`, { fields: fields({
    caseNumber: c.caseNumber, officeId: c.office.id, officeName: "【確認用】送付の確認", corpName: c.office.corpName,
    contactName: "テスト 担当", contactEmail: c.email, contactPhone: "050-0000-0000",
    source: "manual", status: 3, assignedUserId: USERS.staff.email, assignedUserName: USERS.staff.name,
    referralSource: null, receivedAt: now, updatedAt: now, cardReaders: [], serviceType: "訪問介護",
  }) });
  await req("PATCH", `${DOCS()}/quotes/${c.quoteId}`, { fields: fields({
    caseId: c.caseId, officeId: c.office.id, caseNumber: c.caseNumber, estNo: c.estNo, version: 1, status: "issued",
    plan: "houmon", planLabel: "訪問・通所・短期滞在系", items: [], amounts: { totalIncl: c.totalIncl, selfPay: 0, grantAmt: c.totalIncl },
    contactEmail: c.email, corpName: c.office.corpName, officeName: "【確認用】送付の確認", contactName: "テスト 担当",
    pdfPath: "quotes/ui-case-sendq/EST-UI-0098-v1.pdf", pdfUrl: null, createdAt: now, validUntil: until, accessToken: "0".repeat(32),
  }) });
}
export async function readSendQuote() {
  assertLocal();
  const r = await req("GET", `${DOCS()}/quotes/${SENDQ.quoteId}`);
  const f = (await r.json()).fields || {};
  return { mailedAt: f.mailedAt?.timestampValue || null };
}
export async function deleteSendQuoteCase() {
  assertLocal();
  await req("DELETE", `${DOCS()}/quotes/${SENDQ.quoteId}`).catch(() => {});
  await req("DELETE", `${DOCS()}/cases/${SENDQ.caseId}`).catch(() => {});
}

// 「同じ法人の事業所とまとめる」（2026-12-13 U9a）の確認用。基準の案件 A と、同じ法人の B（入れられる）・C（申し込み済み）・D（期限切れ）。
// 一覧の件数などを変えないよう、seed には入れず、確かめる直前に足して直後に消す
export const GRPJ = {
  base: { caseId: "ui-case-grpj-a", quoteId: "ui-quote-grpj-a", caseNumber: 91, office: "【確認用】まとめA" },
  cands: [
    { caseId: "ui-case-grpj-b", quoteId: "ui-quote-grpj-b", caseNumber: 92, office: "【確認用】まとめB", status: "issued", days: 30 },
    { caseId: "ui-case-grpj-c", quoteId: "ui-quote-grpj-c", caseNumber: 93, office: "【確認用】まとめC", status: "accepted", days: 30 },
    { caseId: "ui-case-grpj-d", quoteId: "ui-quote-grpj-d", caseNumber: 94, office: "【確認用】まとめD", status: "issued", days: -2 },
  ],
  corp: OFFICES.A.corpName,
};
export async function putGroupJoinCases() {
  assertLocal();
  const now = new Date();
  for (const c of [{ ...GRPJ.base, status: "issued", days: 30 }, ...GRPJ.cands]) {
    await req("PATCH", `${DOCS()}/cases/${c.caseId}`, { fields: fields({
      caseNumber: c.caseNumber, officeId: OFFICES.A.id, officeName: c.office, corpName: GRPJ.corp,
      contactName: "テスト 担当", contactEmail: "contact@example.com", contactPhone: "050-0000-0000",
      source: "manual", status: 3, assignedUserId: USERS.staff.email, assignedUserName: USERS.staff.name,
      referralSource: null, receivedAt: now, updatedAt: now, cardReaders: [], serviceType: "訪問介護", latestQuoteId: c.quoteId,
    }) });
    await req("PATCH", `${DOCS()}/quotes/${c.quoteId}`, { fields: fields({
      caseId: c.caseId, officeId: OFFICES.A.id, caseNumber: c.caseNumber, estNo: `EST-UI-${c.caseNumber}`, version: 1, status: c.status,
      plan: "houmon", planLabel: "訪問・通所・短期滞在系", items: [], amounts: { totalIncl: 64000, selfPay: 0, grantAmt: 64000 },
      contactEmail: "contact@example.com", corpName: GRPJ.corp, officeName: c.office, contactName: "テスト 担当",
      pdfPath: null, pdfUrl: null, createdAt: now, validUntil: new Date(Date.now() + c.days * 86400000), accessToken: "0".repeat(32),
    }) });
  }
}
export async function readGroupJoinBase() {
  assertLocal();
  const q = (await (await req("GET", `${DOCS()}/quotes/${GRPJ.base.quoteId}`)).json()).fields || {};
  const k = (await (await req("GET", `${DOCS()}/cases/${GRPJ.base.caseId}`)).json()).fields || {};
  return { groupId: q.groupId?.stringValue || null, quoteGroupId: k.quoteGroupId?.stringValue || null };
}
export async function deleteGroupJoinCases() {
  assertLocal();
  for (const c of [GRPJ.base, ...GRPJ.cands]) {
    await req("DELETE", `${DOCS()}/quotes/${c.quoteId}`).catch(() => {});
    await req("DELETE", `${DOCS()}/cases/${c.caseId}`).catch(() => {});
  }
}

// 「同じ法人の事業所をまとめて見積もる」（2026-12-13 U9b）の確認用。ほかの案件と混ざらないよう法人名を専用にする。
// 基準 A（訪問介護・発行中の見積もりあり）・B（事業種別が空・見積もりなし）・C（申し込み済み）・案件の無い事業所 D（offices だけ）。
// 一覧の件数などを変えないよう、seed には入れず、確かめる直前に足して直後に消す
export const GRPC = {
  corp: "【確認用】まとめ法人",
  base: { caseId: "ui-case-grpc-a", quoteId: "ui-quote-grpc-a", caseNumber: 81, office: "【確認用】作るA" },
  b: { caseId: "ui-case-grpc-b", caseNumber: 82, office: "【確認用】作るB" },
  c: { caseId: "ui-case-grpc-c", quoteId: "ui-quote-grpc-c", caseNumber: 83, office: "【確認用】作るC（申し込み済み）" },
  noCaseOffice: { id: "ui-office-grpc-d", office: "【確認用】案件なしの事業所D" },
};
export async function putGroupCreateCases() {
  assertLocal();
  const now = new Date();
  const kase = (c, extra) => ({
    caseNumber: c.caseNumber, officeId: `office-${c.caseId}`, officeName: c.office, corpName: GRPC.corp,
    contactName: "テスト 担当", contactEmail: "contact@example.com", contactPhone: "050-0000-0000",
    source: "manual", status: 3, assignedUserId: USERS.staff.email, assignedUserName: USERS.staff.name,
    referralSource: null, receivedAt: now, updatedAt: now, cardReaders: [], ...extra,
  });
  const quote = (c, status) => ({
    caseId: c.caseId, officeId: `office-${c.caseId}`, caseNumber: c.caseNumber, estNo: `EST-UI-${c.caseNumber}`, version: 1, status,
    plan: "houmon", planLabel: "訪問・通所・短期滞在系", items: [], amounts: { totalIncl: 64000, selfPay: 0, grantAmt: 64000 },
    contactEmail: "contact@example.com", corpName: GRPC.corp, officeName: c.office, contactName: "テスト 担当",
    pdfPath: null, pdfUrl: null, createdAt: now, validUntil: new Date(Date.now() + 30 * 86400000), accessToken: "0".repeat(32),
  });
  await req("PATCH", `${DOCS()}/cases/${GRPC.base.caseId}`, { fields: fields(kase(GRPC.base, { serviceType: "訪問介護", latestQuoteId: GRPC.base.quoteId })) });
  await req("PATCH", `${DOCS()}/quotes/${GRPC.base.quoteId}`, { fields: fields(quote(GRPC.base, "issued")) });
  await req("PATCH", `${DOCS()}/cases/${GRPC.b.caseId}`, { fields: fields(kase(GRPC.b, { serviceType: null })) });
  await req("PATCH", `${DOCS()}/cases/${GRPC.c.caseId}`, { fields: fields(kase(GRPC.c, { serviceType: "訪問介護", latestQuoteId: GRPC.c.quoteId })) });
  await req("PATCH", `${DOCS()}/quotes/${GRPC.c.quoteId}`, { fields: fields(quote(GRPC.c, "accepted")) });
  await req("PATCH", `${DOCS()}/offices/${GRPC.noCaseOffice.id}`, { fields: fields({ corpName: GRPC.corp, officeName: GRPC.noCaseOffice.office }) });
}
// 作ったか・書かれたかの確かめ: 基準の案件のまとめの印と最新の見積もり、B の事業種別
export async function readGroupCreateState() {
  assertLocal();
  const k = (await (await req("GET", `${DOCS()}/cases/${GRPC.base.caseId}`)).json()).fields || {};
  const kb = (await (await req("GET", `${DOCS()}/cases/${GRPC.b.caseId}`)).json()).fields || {};
  return { baseGroupId: k.quoteGroupId?.stringValue || null, baseLatest: k.latestQuoteId?.stringValue || null, bServiceType: kb.serviceType?.stringValue || null, bLatest: kb.latestQuoteId?.stringValue || null };
}
export async function deleteGroupCreateCases() {
  assertLocal();
  for (const id of [GRPC.base.quoteId, GRPC.c.quoteId]) await req("DELETE", `${DOCS()}/quotes/${id}`).catch(() => {});
  for (const id of [GRPC.base.caseId, GRPC.b.caseId, GRPC.c.caseId]) await req("DELETE", `${DOCS()}/cases/${id}`).catch(() => {});
  await req("DELETE", `${DOCS()}/offices/${GRPC.noCaseOffice.id}`).catch(() => {});
}

// 事業所の「都道府県が未入力」（2026-12-14 U11）の確認用。県が入っている事業所1件と、県が未入力で住所に県が無い事業所1件
// （seed の OFFICES は県が未入力で住所に県が書いてある）。一覧の件数を変えないよう、確かめる直前に足して直後に消す
export const PREFO = {
  withPref: { id: "ui-office-pref-a", office: "【確認用】県あり事業所", address: "静岡県袋井市1-1", prefecture: "静岡県", city: "袋井市" },
  noPref: { id: "ui-office-pref-b", office: "【確認用】県なし事業所", address: "テスト不明市3-3-3" },
};
export async function putPrefOffices() {
  assertLocal();
  const now = new Date();
  await req("PATCH", `${DOCS()}/offices/${PREFO.withPref.id}`, { fields: fields({ corpName: "【確認用】県法人", officeName: PREFO.withPref.office, address: PREFO.withPref.address, prefecture: PREFO.withPref.prefecture, city: PREFO.withPref.city, addressDetail: "1-1", phone: "050-0000-0000", createdAt: now, updatedAt: now }) });
  await req("PATCH", `${DOCS()}/offices/${PREFO.noPref.id}`, { fields: fields({ corpName: "【確認用】県法人", officeName: PREFO.noPref.office, address: PREFO.noPref.address, phone: "050-0000-0000", createdAt: now, updatedAt: now }) });
}
export async function deletePrefOffices() {
  assertLocal();
  for (const o of Object.values(PREFO)) await req("DELETE", `${DOCS()}/offices/${o.id}`).catch(() => {});
}

// 合計見積書の「まとめて事業所へ送付」（2026-12-13 U9c）の確認用。法人専用の3事業所のまとめ（quoteGroupId が同じ）。
// 宛先は2種類（0番と1番は同じアドレス）。一覧の件数などを変えないよう、seed には入れず、確かめる直前に足して直後に消す
export const GRPS = {
  corp: "【確認用】送付まとめ法人",
  groupId: "ui-grps-group",
  offices: [
    { caseId: "ui-case-grps-0", quoteId: "ui-quote-grps-0", caseNumber: 71, office: "【確認用】送付0", email: "kyotsu@example.com" },
    { caseId: "ui-case-grps-1", quoteId: "ui-quote-grps-1", caseNumber: 72, office: "【確認用】送付1", email: "kyotsu@example.com" },
    { caseId: "ui-case-grps-2", quoteId: "ui-quote-grps-2", caseNumber: 73, office: "【確認用】送付2", email: "betsu@example.com" },
  ],
};
export async function putGroupSendCases() {
  assertLocal();
  const now = new Date();
  for (const [i, c] of GRPS.offices.entries()) {
    await req("PATCH", `${DOCS()}/cases/${c.caseId}`, { fields: fields({
      caseNumber: c.caseNumber, officeId: `office-${c.caseId}`, officeName: c.office, corpName: GRPS.corp,
      contactName: "テスト 担当", contactEmail: c.email, contactPhone: "050-0000-0000",
      source: "manual", status: 3, assignedUserId: USERS.staff.email, assignedUserName: USERS.staff.name,
      referralSource: null, receivedAt: now, updatedAt: now, cardReaders: [], serviceType: "訪問介護",
      latestQuoteId: c.quoteId, quoteGroupId: GRPS.groupId,
    }) });
    await req("PATCH", `${DOCS()}/quotes/${c.quoteId}`, { fields: fields({
      caseId: c.caseId, officeId: `office-${c.caseId}`, caseNumber: c.caseNumber, estNo: `EST-UI-${c.caseNumber}`, version: 1, status: "issued",
      plan: "houmon", planLabel: "訪問・通所・短期滞在系", items: [], amounts: { totalIncl: 64000 + i * 1000, selfPay: 0, grantAmt: 64000 + i * 1000 },
      contactEmail: c.email, corpName: GRPS.corp, officeName: c.office, contactName: "テスト 担当",
      pdfPath: null, pdfUrl: null, mailedAt: null, createdAt: now, validUntil: new Date(Date.now() + 30 * 86400000), accessToken: "0".repeat(32),
      groupId: GRPS.groupId, groupIndex: i, groupSize: 3,
    }) });
  }
}
// 書かれたかの確かめ: 各見積もりの mailedAt（送っていなければ null）と、対応記録の件数
export async function readGroupSendState() {
  assertLocal();
  const out = [];
  for (const c of GRPS.offices) {
    const q = (await (await req("GET", `${DOCS()}/quotes/${c.quoteId}`)).json()).fields || {};
    out.push({ mailedAt: q.mailedAt?.timestampValue || null, pdfPath: q.pdfPath?.stringValue || null });
  }
  return out;
}
export async function deleteGroupSendCases() {
  assertLocal();
  for (const c of GRPS.offices) {
    await req("DELETE", `${DOCS()}/quotes/${c.quoteId}`).catch(() => {});
    await req("DELETE", `${DOCS()}/cases/${c.caseId}`).catch(() => {});
  }
}

// 「やりとり」と返事待ち（2026-12-13 U10）の確認用の対応記録。一覧・時間線の件数を変えないよう、seed には入れず、
// 確かめる直前に足して直後に消す（返事があったで増える記録も、まとめて消す）。案件は種の A（状態3）と B（状態7）。担当はどちらもスタッフ。
//   w1: A・見積書メール・5日前・返事待ち（ホームの既定3日を過ぎている）   w2: B・メール送信・5日前・返事待ち（同）
//   w3: A・電話発信・1日前・返事待ち（まだホームには出ない）              n1: A・電話着信・印なし
//   adv: A・6日前・印を付けたときの状態が2（いまは3＝進んだので外れている）
export const REPLYW = {
  w1: "ui-act-w1", w2: "ui-act-w2", w3: "ui-act-w3", n1: "ui-act-n1", adv: "ui-act-adv",
  subjects: { w1: "メール送信: お見積書（UI-0001）", w2: "メールを送りました（UI確認）", w3: "電話で確認（UI確認）", n1: "電話を受けました（UI確認）", adv: "古い見積書メール（UI確認）" },
};
export async function putReplyWaitActivities() {
  assertLocal();
  const now = Date.now(), ago = (d) => new Date(now - d * 86400000);
  const rows = [
    [REPLYW.w1, CASES.A, "gmail_sent", "w1", 5, { awaitReply: true, replyState: "waiting", caseStatusAtMark: 3 }],
    [REPLYW.w2, CASES.B, "email_out", "w2", 5, { awaitReply: true, replyState: "waiting", caseStatusAtMark: 7 }],
    [REPLYW.w3, CASES.A, "phone_out", "w3", 1, { awaitReply: true, replyState: "waiting", caseStatusAtMark: 3 }],
    [REPLYW.n1, CASES.A, "phone_in", "n1", 2, {}],
    [REPLYW.adv, CASES.A, "gmail_sent", "adv", 6, { awaitReply: true, replyState: "waiting", caseStatusAtMark: 2 }],
  ];
  for (const [id, c, type, key, d, mark] of rows) {
    await req("PATCH", `${DOCS()}/activities/${id}`, { fields: fields({
      caseId: c.id, type, subject: REPLYW.subjects[key], body: "", occurredAt: ago(d),
      userId: USERS.staff.email, userName: USERS.staff.name, attachmentUrls: [], ...mark,
    }) });
  }
}
/** 対応記録を全部読む（画面の書き込みの確かめ用）: [{ id, type, replyState, replyToActivityId, body }] */
export async function readActivities() {
  assertLocal();
  const r = await req("GET", `${DOCS()}/activities?pageSize=100`);
  const j = await r.json();
  return (j.documents || []).map((d) => ({
    id: d.name.split("/").pop(), type: d.fields?.type?.stringValue || "", replyState: d.fields?.replyState?.stringValue || "",
    awaitReply: d.fields?.awaitReply?.booleanValue === true, replyToActivityId: d.fields?.replyToActivityId?.stringValue || "",
    body: d.fields?.body?.stringValue || "", subject: d.fields?.subject?.stringValue || "", caseId: d.fields?.caseId?.stringValue || "",
    closedReason: d.fields?.closedReason?.stringValue || "", quoteGroupId: d.fields?.quoteGroupId?.stringValue || "", supersededBy: d.fields?.supersededBy?.stringValue || "",
  }));
}
/** まとめ見積もりの返事待ち（同じ quoteGroupId の印が案件 A・B に1件ずつ・6日前）を足す。まとめの1行表示と、一度に外す確認用。ids は { a, b }（記録の ID）。deleteReplyWaitData でまとめて消える */
export async function putGroupReplyMarks(gid, ids) {
  assertLocal();
  const ago = new Date(Date.now() - 6 * 86400000);
  for (const [id, c, st] of [[ids.a, CASES.A, 3], [ids.b, CASES.B, 7]]) {
    await req("PATCH", `${DOCS()}/activities/${id}`, { fields: fields({
      caseId: c.id, type: "gmail_sent", subject: `まとめの見積書メール（UI確認 ${id}）`, body: "", occurredAt: ago,
      userId: USERS.staff.email, userName: USERS.staff.name, attachmentUrls: [], awaitReply: true, replyState: "waiting", caseStatusAtMark: st, quoteGroupId: gid,
    }) });
  }
}
/** 案件が無い（消えた）案件に付いた返事待ちの記録を1件足す（やりとりの画面で、ボタンを出さないことの確認用。deleteReplyWaitData でまとめて消える） */
export const MISSING_CASE_ACT = "ui-act-miss";
export async function putMissingCaseReply() {
  assertLocal();
  await req("PATCH", `${DOCS()}/activities/${MISSING_CASE_ACT}`, { fields: fields({
    caseId: "ui-case-gone", type: "gmail_sent", subject: "案件が消えた記録（UI確認）", body: "", occurredAt: new Date(Date.now() - 6 * 86400000),
    userId: USERS.staff.email, userName: USERS.staff.name, attachmentUrls: [], awaitReply: true, replyState: "waiting", caseStatusAtMark: 3,
  }) });
}
/** 対応記録を全部消す・設定（appConfig/settings）も消す（種に対応記録・settings は無いので、元の状態に戻る） */
export async function deleteReplyWaitData() {
  assertLocal();
  for (const a of await readActivities()) await req("DELETE", `${DOCS()}/activities/${a.id}`).catch(() => {});
  await req("DELETE", `${DOCS()}/appConfig/settings`).catch(() => {});
}
export async function readReplyWaitDays() {
  assertLocal();
  const r = await fetch(`${DOCS()}/appConfig/settings`, { headers: { Authorization: "Bearer owner" } });
  if (!r.ok) return null;
  const f = (await r.json()).fields || {};
  return f.replyWaitDays?.integerValue != null ? Number(f.replyWaitDays.integerValue) : (f.replyWaitDays?.stringValue ?? null);
}

// 伴走実績・報酬の単価（2026-12-14 第3段）: 画面が appConfig/settings.rewardRates に保存した値を読む・片付ける
export async function readRewardRates() {
  assertLocal();
  const r = await fetch(`${DOCS()}/appConfig/settings`, { headers: { Authorization: "Bearer owner" } });
  if (!r.ok) return null;
  const m = (await r.json()).fields?.rewardRates?.mapValue?.fields;
  if (!m) return null;
  return Object.fromEntries(Object.entries(m).map(([k, v]) => [k, Number(v.integerValue)]));
}
export async function deleteRewardRates() {
  assertLocal();
  await req("DELETE", `${DOCS()}/appConfig/settings`).catch(() => {});
}
// 振り分け担当と「振り分け待ち」（2026-12-14 第1段）の確認用。担当がいない案件を県ごとに足し、設定に振り分け担当（大阪府＝スタッフ）を入れる。
// 他の確認の件数を変えないよう、seed には入れず、確かめる直前に足して直後に消す（deleteTriageData が設定も消す＝種の最初は設定が無い）
export const TRIAGE = {
  osakaTriager: "staff", // 大阪府の振り分け担当（USERS のキー）
  cases: [
    { id: "ui-tri-tokyo", n: 81, office: "【確認用】振分東京", prefecture: "東京都", status: 2 },
    { id: "ui-tri-osaka", n: 82, office: "【確認用】振分大阪", prefecture: "大阪府", status: 1 },
    { id: "ui-tri-unknown", n: 83, office: "【確認用】振分不明", address: "テスト不明市9-9-9", status: 1 }, // 県が分からない
    { id: "ui-tri-done", n: 84, office: "【確認用】振分完了", prefecture: "東京都", status: 13 },          // 完了は数えない
    { id: "ui-tri-lost", n: 85, office: "【確認用】振分失注", prefecture: "大阪府", status: 4 },            // 失注は数えない
    { id: "ui-tri-taken", n: 86, office: "【確認用】振分担当あり", prefecture: "大阪府", status: 1, assigned: true }, // 担当がいる
  ],
};
export async function putTriageData() {
  assertLocal();
  const now = new Date();
  for (const c of TRIAGE.cases) {
    await req("PATCH", `${DOCS()}/offices/office-${c.id}`, { fields: fields({
      corpName: "【確認用】振分法人", officeName: c.office, phone: "050-0000-0000", createdAt: now, updatedAt: now,
      ...(c.prefecture ? { prefecture: c.prefecture, city: "テスト市", address: `${c.prefecture}テスト市1-1` } : { address: c.address }),
    }) });
    await req("PATCH", `${DOCS()}/cases/${c.id}`, { fields: fields({
      caseNumber: c.n, officeId: `office-${c.id}`, officeName: c.office, corpName: "【確認用】振分法人",
      contactName: "テスト 担当", contactEmail: "contact@example.com", contactPhone: "050-0000-0000",
      source: "manual", status: c.status,
      assignedUserId: c.assigned ? USERS.admin.email : null, assignedUserName: c.assigned ? USERS.admin.name : null,
      referralSource: null, receivedAt: now, updatedAt: now, cardReaders: [],
    }) });
  }
  await req("PATCH", `${DOCS()}/appConfig/settings`, { fields: fields({ triageAssignees: { "大阪府": [USERS[TRIAGE.osakaTriager].email] } }) });
}
export async function deleteTriageData() {
  assertLocal();
  for (const c of TRIAGE.cases) {
    await req("DELETE", `${DOCS()}/cases/${c.id}`).catch(() => {});
    await req("DELETE", `${DOCS()}/offices/office-${c.id}`).catch(() => {});
  }
  await req("DELETE", `${DOCS()}/appConfig/settings`).catch(() => {});
}
// 設定に保存された triageAssignees を { 県: [メール] } で返す（無ければ null）
export async function readTriageSettings() {
  assertLocal();
  const r = await fetch(`${DOCS()}/appConfig/settings`, { headers: { Authorization: "Bearer owner" } });
  if (!r.ok) return null;
  const m = (await r.json()).fields?.triageAssignees?.mapValue?.fields;
  if (!m) return null;
  return Object.fromEntries(Object.entries(m).map(([k, v]) => [k, (v.arrayValue?.values || []).map((x) => x.stringValue)]));
}

// 「前払い」の印と、「次にやること」からタブへ移る動き（2026-12-28）。
// before = 案件に前払いの記録・次の行き先が出荷タブだけ ／ after = 支援の後 ／ old = 案件に記録が無く、出荷の記録だけが前払い（#764 の形）
export const PREPAY = {
  before: { id: "ui-case-prepay", caseNumber: 81, name: "【確認用】前払いの案件" },
  after: { id: "ui-case-postpay", caseNumber: 82, name: "【確認用】後払いの案件" },
  old: { id: "ui-case-prepay-old", caseNumber: 83, name: "【確認用】出荷だけ前払い" },
};
const prepayDocs = () => {
  const now = new Date(), o = OFFICES.A, out = {};
  for (const [k, c] of Object.entries(PREPAY)) {
    out[`cases/${c.id}`] = { caseNumber: c.caseNumber, officeId: o.id, officeName: c.name, corpName: o.corpName, contactName: "テスト 担当", contactEmail: "contact@example.com",
      contactPhone: "050-0000-0000", source: "manual", status: 6, assignedUserId: USERS.staff.email, assignedUserName: USERS.staff.name, referralSource: null,
      receivedAt: now, updatedAt: now, cardReaders: [], ...(k === "old" ? {} : { payMethod: k }) };
    out[`shipments/ui-ship-${c.id}`] = { caseId: c.id, officeId: o.id, officeName: c.name, company: o.corpName, soNumber: `SH-UI-08${c.caseNumber}`, shipType: "direct", status: "requested", // 事前準備中＋依頼済み＝「次にやること」の行き先が出荷タブだけになる（#794 の形）
      payMethod: k === "after" ? "after" : "before", shippingFee: 0, createdAt: now, updatedAt: now, items: [{ sku: "cir415a-01", name: "テスト用 BT", qty: 3, unitPrice: 14500 }] };
  }
  return out;
};
export async function putPrepayCases() {
  assertLocal();
  const base = `projects/${PROJECT}/databases/(default)/documents`;
  await req("POST", `http://${FS}/v1/${base}:commit`, { writes: Object.entries(prepayDocs()).map(([k, d]) => ({ update: { name: `${base}/${k}`, fields: fields(d) } })) });
}
export async function deletePrepayCases() {
  assertLocal();
  const base = `projects/${PROJECT}/databases/(default)/documents`;
  await req("POST", `http://${FS}/v1/${base}:commit`, { writes: Object.keys(prepayDocs()).map((k) => ({ delete: `${base}/${k}` })) });
}

// 出荷の機種を直したときの補助対象台数と請求額（案件 #795・2026-12-27）。runSimulator のあと（商品 BT・USB が入ってから）に使う。
// 見積もり 64,000円・USB 3台で作った依頼前の出荷。screens.test.mjs の runSubsidyFollow が BT 3台に直す
export const SUBF = { shipId: "ui-ship-subf", quoteId: "ui-quote-subf", soNumber: "SH-UI-0795", total: 64000, noAccId: "ui-ship-subf-na" };
export async function putSubsidyFollowShip() {
  assertLocal();
  const base = `projects/${PROJECT}/databases/(default)/documents`, c = CASES.A;
  const docs = {
    [`quotes/${SUBF.quoteId}`]: { caseId: c.id, estNo: "EST-UI-0795", version: 1, status: "accepted", plan: "houmon", amounts: { totalIncl: SUBF.total } },
    [`shipments/${SUBF.shipId}`]: {
      caseId: c.id, officeId: c.office.id, officeName: c.office.officeName, company: c.office.corpName, quoteId: SUBF.quoteId, soNumber: SUBF.soNumber,
      shipType: "direct", status: "draft", subsidyCategory: "houmon", subsidyQty: { bt: 0, usb: 3 }, shippingFee: 0, createdAt: new Date(), updatedAt: new Date(),
      items: [
        { sku: "cir315a-02", name: "テスト用 USB（Type-A）", qty: 3, unitPrice: 6500 },
        { sku: "support-fee", name: "接続サポート等経費（伴走支援費・補助対象3台）", qty: 1, unitPrice: 50000, nonStock: true },
        { sku: "discount", name: "金額調整", qty: 1, unitPrice: -5500, nonStock: true },
      ],
    },
    // 伴走支援費なし（カードリーダーのみ・29,000円）。住所だけ直しても、区分と台数が残ること
    [`shipments/${SUBF.noAccId}`]: {
      caseId: c.id, officeId: c.office.id, officeName: c.office.officeName, company: c.office.corpName, soNumber: "SH-UI-0796",
      shipType: "direct", status: "draft", noAccompany: true, subsidyCategory: "houmon", subsidyQty: { bt: 3, usb: 0 }, shippingFee: 0, createdAt: new Date(), updatedAt: new Date(),
      items: [{ sku: "cir415a-01", name: "テスト用 BT", qty: 3, unitPrice: 14500 }, { sku: "discount", name: "金額調整", qty: 1, unitPrice: -500, nonStock: true, noAccompany: true }],
    },
  };
  // 定価（出荷の単価）。シミュレーターの商品には入っていないので、ここで足す
  const prices = { "cir415a-01": 14500, "cir315a-02": 6500 };
  await req("POST", `http://${FS}/v1/${base}:commit`, { writes: [
    ...Object.entries(docs).map(([k, d]) => ({ update: { name: `${base}/${k}`, fields: fields(d) } })),
    ...Object.entries(prices).map(([k, listPrice]) => ({ update: { name: `${base}/products/${k}`, fields: fields({ listPrice }) }, updateMask: { fieldPaths: ["listPrice"] } })),
  ] });
}
export async function readSubsidyFollowShip(id = SUBF.shipId) {
  const r = await req("GET", `http://${FS}/v1/projects/${PROJECT}/databases/(default)/documents/shipments/${id}`);
  const f = (typeof r?.json === "function" ? await r.json() : r).fields, num = (v) => Number(v?.integerValue ?? v?.doubleValue ?? 0);
  const items = f.items.arrayValue.values.map((v) => v.mapValue.fields).map((i) => ({ sku: i.sku.stringValue, qty: num(i.qty), unitPrice: num(i.unitPrice) }));
  const q = f.subsidyQty.mapValue.fields;
  return { items, total: items.reduce((a, i) => a + i.qty * i.unitPrice, 0), bt: num(q.bt), usb: num(q.usb), address: f.address?.stringValue || "", plan: f.subsidyCategory?.stringValue || "" };
}
export async function deleteSubsidyFollowShip() {
  assertLocal();
  const base = `projects/${PROJECT}/databases/(default)/documents`;
  await req("POST", `http://${FS}/v1/${base}:commit`, { writes: [`shipments/${SUBF.shipId}`, `shipments/${SUBF.noAccId}`, `quotes/${SUBF.quoteId}`].map((k) => ({ delete: `${base}/${k}` })) });
}
