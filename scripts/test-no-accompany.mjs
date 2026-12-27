// 伴走支援費なし（カードリーダーのみ・訪問支援なし）の見積もり（2026-12-10）の、エミュレータの要らないテスト。
//   ① 料金: computeReaderOnlyAmounts・calcFromInput・quoteAmounts・calcOfSavedQuote。3つの写しが同じ
//   ② 回帰: 今までの見積もり（伴走支援費あり・0台＋事業所が購入）の金額が、この機能の前の main（0172ac9）と
//      全部の組み合わせ（456通り）で1円も変わらない（固定の出力 scripts/fixtures/pricing-regression.json と照合）
//   ③ 帳票: 見積書・まとめ見積書・承諾書（印刷・ページ）・オンライン発注ページ・請求書の出荷の明細が、伴走支援費なしの金額で矛盾なく出る
//   ④ 確認メール・出荷の明細・サーバーの配線
//
// 実行: node scripts/test-no-accompany.mjs
import { autoSubsidyTargets } from "../admin/js/subsidy-follow.js";
import assert from "node:assert/strict";
import { readFileSync, mkdtempSync, writeFileSync, rmSync } from "node:fs";
import { createRequire } from "node:module";
import os from "node:os";
import path from "node:path";
import vm from "node:vm";
import { fileURLToPath, pathToFileURL } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const require = createRequire(import.meta.url);
const read = (p) => readFileSync(path.join(root, p), "utf8");
let n = 0;
const t = (name, fn) => { try { fn(); n++; } catch (e) { console.error(`NG ${name}`); throw e; } };

const P = require(path.join(root, "functions/estimate-pricing.js"));
const pricingGrid = require(path.join(root, "scripts/lib/pricing-grid.cjs"));

// ---------- ① 料金 ----------
t("3つの写しが同じ（functions・公開ページ・管理画面）", () => {
  const a = read("functions/estimate-pricing.js");
  assert.equal(read("js/estimate-pricing.js"), a);
  assert.equal(read("admin/js/estimate-pricing.js"), a);
});
t("雪の華 #789: 訪問・通所・短期滞在系＋Bluetooth 3台 → 合計 43,000・助成金 43,000・自己負担 0・金額調整 −500・伴走支援費 0", () => {
  const ci = P.calcFromInput("houmon", { btQty: 3, usbQty: 0, btExtra: 0, usbExtra: 0, noAccompany: true });
  assert.equal(ci.ok, true);
  const c = ci.calc;
  assert.equal(c.devSubsidyIncl, 43500); assert.equal(c.accFeeIncl, 0); assert.equal(c.discount, 500);
  assert.equal(c.totalIncl, 43000); assert.equal(c.grantAmt, 43000); assert.equal(c.selfPay, 0); assert.equal(c.noAccompany, true);
  assert.deepEqual(P.quoteAmounts(c), { readers: 43500, accompanyFee: 0, discount: 500, subsidyPartTotal: 43000, extraPartTotal: 0,
    totalIncl: 43000, grantAmt: 43000, selfPay: 0, noAccompany: true });
});
t("助成金の交付額は 要綱 第4条: 経費と上限の少ない方・1,000円未満切り捨て（端数は金額調整で落とす）", () => {
  const cases = [
    // [区分, BT, USB, 経費, 交付額, 金額調整]
    ["houmon", 3, 0, 43500, 43000, 500], ["houmon", 2, 1, 35500, 35000, 500], ["houmon", 0, 3, 19500, 19000, 500],
    ["houmon", 1, 0, 14500, 14000, 500], ["houmon", 0, 1, 6500, 6000, 500], ["houmon", 0, 2, 13000, 13000, 0],
    ["kyojyu", 2, 0, 29000, 29000, 0], ["other", 1, 0, 14500, 14000, 500], ["other", 0, 1, 6500, 6000, 500],
  ];
  for (const [plan, bt, usb, dev, grant, disc] of cases) {
    const c = P.computeReaderOnlyAmounts(plan, bt, usb);
    assert.equal(c.devSubsidyIncl, dev, `${plan} ${bt}/${usb}`);
    assert.equal(c.grantAmt, grant); assert.equal(c.discount, disc);
    assert.equal(c.totalIncl, grant); assert.equal(c.selfPay, 0); assert.equal(c.accFeeIncl, 0);
    assert.equal(c.devSubsidyIncl - c.discount, c.totalIncl);
    assert.ok(c.grantAmt <= P.PLANS[plan].limit && c.grantAmt % 1000 === 0);
  }
});
t("calcFromInput: 追加台数・同時指定・台数の範囲・形は断る", () => {
  const no = (d, re) => { const r = P.calcFromInput("houmon", { noAccompany: true, ...d }); assert.equal(r.ok, false, JSON.stringify(d)); assert.match(r.error, re); };
  no({ btQty: 1, btExtra: 1 }, /追加台数/);
  no({ btQty: 1, usbExtra: 2 }, /追加台数/);
  no({ btQty: 0, usbQty: 0 }, /1台以上/);
  no({ btQty: 2, usbQty: 2 }, /最大3台/);
  no({ btQty: -1, usbQty: 2 }, /整数/);
  no({ btQty: 1.5 }, /整数/);
  no({ btQty: 1, ownReader: true, ownReaderIncl: 11800 }, /同時/);
  assert.equal(P.calcFromInput("other", { noAccompany: true, btQty: 2 }).ok, false); // その他は最大1台
  assert.equal(P.calcFromInput("other", { noAccompany: true, btQty: 1 }).ok, true);
  // true 以外（"true"・1）は今までの見積もり（伴走支援費あり）として計算する
  assert.equal(P.calcFromInput("houmon", { noAccompany: "true", btQty: 3 }).calc.totalIncl, 64000);
});
t("calcOfSavedQuote: 保存済みの伴走支援費なしの見積もりは伴走支援費なしで出し直す（値引き・照合用）", () => {
  const ci = P.calcFromInput("houmon", { btQty: 2, usbQty: 1, noAccompany: true });
  const q = { plan: "houmon", items: P.buildItems({ btQty: 2, usbQty: 1, btExtra: 0, usbExtra: 0, usbConnector: "A" }), amounts: P.quoteAmounts(ci.calc) };
  const c = P.calcOfSavedQuote(q);
  assert.equal(c.accFeeIncl, 0); assert.equal(c.totalIncl, 35000); assert.equal(c.discount, 500);
  assert.deepEqual(P.quoteAmounts(c), q.amounts);
  // 印が無ければ今までどおり（伴走支援費あり）
  assert.equal(P.calcOfSavedQuote({ ...q, amounts: { ...q.amounts, noAccompany: undefined } }).accFeeIncl, 50000);
});

// ---------- ② 回帰 ----------
const SNAP = JSON.parse(readFileSync(path.join(root, "scripts/fixtures/pricing-regression.json"), "utf8"));
t(`回帰: 今までの見積もり ${SNAP.n} 通りの金額が ${SNAP.rev} と1円も変わらない`, () => {
  const now = JSON.parse(JSON.stringify(pricingGrid(P)));
  assert.equal(now.length, SNAP.n);
  for (let i = 0; i < now.length; i++) assert.deepEqual(now[i], SNAP.grid[i], `組み合わせ ${now[i].k}`);
});
t("回帰: 今までの金額の形に noAccompany が混ざらない・既存の代表値", () => {
  const a = P.quoteAmounts(P.computeAmounts("houmon", 3, 0, 0, 0));
  assert.equal("noAccompany" in a, false);
  assert.deepEqual(a, { readers: 43500, accompanyFee: 50000, discount: 29500, subsidyPartTotal: 64000, extraPartTotal: 0, totalIncl: 64000, grantAmt: 64000, selfPay: 0 });
  assert.equal("noAccompany" in P.quoteAmounts(P.computeOwnReaderAmounts("other", 11800)), false);
});

// ---------- ③ 帳票 ----------
const tmp = mkdtempSync(path.join(os.tmpdir(), "kjk-no-acc-"));
process.on("exit", () => { try { rmSync(tmp, { recursive: true, force: true }); } catch { /* 片付けの失敗は無視 */ } });
writeFileSync(path.join(tmp, "fs-stub.mjs"), "export const doc=()=>{};export const getDoc=async()=>({exists:()=>false});export const collection=()=>{};export const getDocs=async()=>({docs:[]});export const query=()=>{};export const where=()=>{};export const orderBy=()=>{};export const limit=()=>{};export const setDoc=async()=>{};export const updateDoc=async()=>{};export const addDoc=async()=>{};export const serverTimestamp=()=>{};export const deleteField=()=>{};export const Timestamp={};export const onSnapshot=()=>()=>{};\n");
const adminUrl = (f) => pathToFileURL(path.join(root, "admin/js", f)).href;
function loadable(src, name) {
  const s = src.replace(/from "\/js\/fs\.js"/g, `from "${pathToFileURL(path.join(tmp, "fs-stub.mjs")).href}"`)
    .replace(/from "\/js\/([\w-]+\.js)"/g, (_, f) => `from "${adminUrl(f)}"`)
    .replace(/from "\.\/([\w-]+\.js)"/g, (_, f) => `from "${adminUrl(f)}"`);
  const p = path.join(tmp, name);
  writeFileSync(p, s);
  return import(pathToFileURL(p).href);
}
globalThis.window = { EstimatePricing: P };
const QD = await loadable(read("admin/js/quote-doc.js"), "quote-doc-new.mjs");
const QGD = await loadable(read("admin/js/quote-group-doc.js"), "quote-group-doc-new.mjs");
const OC = await import(adminUrl("order-consent.js"));
const OCV = await import(adminUrl("order-consent-view.js"));
const OCR = await import(adminUrl("order-consent-rules.js"));
const ACC = require(path.join(root, "functions/accept-rules.js"));

const created = new Date("2026-12-10T00:00:00+09:00"), until = new Date("2027-01-09T00:00:00+09:00");
const ci789 = P.calcFromInput("houmon", { btQty: 3, noAccompany: true });
const noAccQ = { _id: "q789", id: "q789", estNo: "EST-2026-0600", version: 1, plan: "houmon", planLabel: P.PLANS.houmon.label,
  items: P.buildItems({ btQty: 3, usbQty: 0, btExtra: 0, usbExtra: 0, usbConnector: null }), amounts: P.quoteAmounts(ci789.calc),
  createdAt: created, validUntil: until, corpName: "株式会社ライズリング", officeName: "デイサービスセンター雪の華", contactName: "小林",
  createdVia: "staff", createdBy: "staff@tadakayo.jp", caseId: "c789", caseNumber: 789 };
const rowsOf = (html) => (html.match(/<tbody>([\s\S]*?)<\/tbody>/) || [])[1] || "";
const CONSENT_DOC = { title: "承諾書", sections: [{ title: "第1条", body: "本文" }] };

t("見積書: カードリーダーの行（3台・14,500円）と金額調整 −500 だけ。伴走支援費の行は出ない。合計 43,000・助成金 −43,000・自己負担 ¥0", () => {
  const h = QD.renderQuoteDocHtml({ quote: noAccQ, kase: null, office: null, products: [], settings: { quoteDefaultStaff: "担当テスト" } });
  const body = rowsOf(h);
  assert.equal((body.match(/<tr/g) || []).length, 2, body); // リーダー1行＋金額調整1行
  assert.ok(body.includes("3台") && body.includes("¥14,500") && body.includes("¥43,500"), body);
  assert.ok(body.includes("金額調整") && body.includes("−¥500"), body);
  assert.ok(!body.includes("接続サポート等経費（伴走支援費）</td>") && !body.includes("申請手続きの支援を含む") && !body.includes("初期登録"), body);
  assert.ok(body.includes("カードリーダーのみ"));
  assert.ok(h.includes("¥43,000") && h.includes("−¥43,000"));
  assert.ok(!h.includes("¥64,000") && !h.includes("¥50,000"));
  assert.ok(h.includes("自己負担 ¥0"));
  assert.ok(!h.includes("支援の日程調整") && !h.includes("申請手続きの支援を行います"));
  assert.ok(h.includes("カードリーダーのみのお見積り"));
});
t("見積書: 保存値と合わない（金額が書き換わった）ときは簡易の形になり、伴走支援費の行（¥0）を出さない", () => {
  const bad = { ...noAccQ, amounts: { ...noAccQ.amounts, totalIncl: 99999 } };
  const h = QD.renderQuoteDocHtml({ quote: bad, kase: null, office: null, products: [], settings: { quoteDefaultStaff: "担当テスト" } });
  assert.ok(!h.includes("接続サポート等経費（伴走支援費）・税込"), "簡易の形に伴走支援費の¥0の行が出ている");
});
t("見積書: 伴走支援費ありの見積書は今までと同じ（伴走支援費の行・日程調整の一文）", () => {
  const q = { ...noAccQ, amounts: P.quoteAmounts(P.computeAmounts("houmon", 3, 0, 0, 0)) };
  const h = QD.renderQuoteDocHtml({ quote: q, kase: null, office: null, products: [], settings: { quoteDefaultStaff: "担当テスト" } });
  assert.ok(h.includes("¥50,000") && h.includes("¥64,000") && h.includes("支援の日程調整") && h.includes("申請手続きの支援を行います"));
  assert.ok(!h.includes("カードリーダーのみ"));
});
t("まとめ見積書: 伴走支援費なしだけのグループは伴走支援費の合計行を出さない・混在なら出す", () => {
  const mk = (q) => ({ quote: q, kase: {}, office: {} });
  const normal = { ...noAccQ, _id: "qn", estNo: "EST-2026-0601", amounts: P.quoteAmounts(P.computeAmounts("houmon", 3, 0, 0, 0)) };
  const sumNo = QGD.sumGroupAmounts([mk(noAccQ), mk({ ...noAccQ, _id: "q2" })]);
  assert.equal(sumNo.accompanyFee, 0); assert.equal(sumNo.totalIncl, 86000);
  const only = QGD.renderQuoteGroupDocHtml({ groupId: "g", corpName: "株式会社ライズリング", contactName: "", contactEmail: "", contactTel: "", settings: { quoteDefaultStaff: "担当テスト" }, rows: [mk(noAccQ), mk({ ...noAccQ, _id: "q2", estNo: "EST-2026-0602" })] });
  assert.ok(!only.includes("接続サポート等経費（伴走支援費）・税込"));
  assert.ok(only.includes("カードリーダーのみ"));
  const mixed = QGD.renderQuoteGroupDocHtml({ groupId: "g", corpName: "株式会社ライズリング", contactName: "", contactEmail: "", contactTel: "", settings: { quoteDefaultStaff: "担当テスト" }, rows: [mk(noAccQ), mk(normal)] });
  assert.ok(mixed.includes("接続サポート等経費（伴走支援費）・税込") && mixed.includes("¥50,000"));
});
t("承諾書に焼き込む記録（サーバー・管理画面の2か所）: noAccompany の印が入る。伴走支援費ありの記録の形は今までと同じ", () => {
  for (const f of [ACC.orderConsentQuoteEntry || null, OCR.orderConsentQuoteEntry || null]) if (f) {
    assert.equal(f(noAccQ).amounts.noAccompany, true);
    const normal = f({ ...noAccQ, amounts: P.quoteAmounts(P.computeAmounts("houmon", 3, 0, 0, 0)) });
    assert.equal("noAccompany" in normal.amounts, false);
  }
  const rec = ACC.buildOrderConsentRecord({ document: { version: "t" }, quotes: [noAccQ], groupId: null, signed: { name: "小林", method: "web_order" } });
  assert.equal(rec.quotes[0].amounts.noAccompany, true); assert.equal(rec.quotes[0].amounts.totalIncl, 43000);
});
t("承諾書（印刷・署名済みページ）: 品目に「伴走支援費なし・カードリーダーのみ」・合計 43,000・自己負担 0", () => {
  const entry = ACC.buildOrderConsentRecord({ document: { version: "t" }, quotes: [noAccQ], groupId: null, signed: { name: "小林", method: "web_order" } }).quotes[0];
  const html = OC.buildOrderConsentPrintHtml({ document: CONSENT_DOC, quotes: [noAccQ], printedYmd: "2026-12-10" });
  assert.ok(html.includes("カードリーダーのみ") && html.includes("¥43,000") && html.includes("自己負担 ¥0"));
  const view = OCV.orderQuotesTableHtml({ quotes: [entry] });
  assert.ok(view.includes("カードリーダーのみ") && view.includes("¥43,000") && view.includes("自己負担 ¥0"));
  // 伴走支援費ありは今までどおり（印の文言が出ない）
  const normalEntry = ACC.buildOrderConsentRecord({ document: { version: "t" }, quotes: [{ ...noAccQ, amounts: P.quoteAmounts(P.computeAmounts("houmon", 3, 0, 0, 0)) }], groupId: null, signed: { name: "小林", method: "web_order" } }).quotes[0];
  assert.ok(!OCV.orderQuotesTableHtml({ quotes: [normalEntry] }).includes("カードリーダーのみ"));
});

// 公開ページ（オンライン発注ページ・js/order-consent-page.js）
const ctx = { window: {}, document: undefined, console };
ctx.self = ctx.window; vm.createContext(ctx);
vm.runInContext(read("js/order-consent-page.js"), ctx);
const OP = ctx.window.OrderConsentPage || ctx.OrderConsentPage;
t("オンライン発注ページ: 伴走支援費なしは「うち接続サポート等経費 ¥0」と書かず、カードリーダーのみ・金額調整 −¥500・合計 ¥43,000", () => {
  const entry = ACC.buildOrderConsentRecord({ document: { version: "t" }, quotes: [noAccQ], groupId: null, signed: { name: "小林", method: "web_order" } }).quotes[0];
  const h = OP.quotesHtml([entry]);
  assert.ok(h.includes("43,000") && h.includes("カードリーダーのみ") && h.includes("金額調整 −") && h.includes("500"), h);
  assert.ok(!h.includes("（うち接続サポート等経費"), h);
  const normalEntry = ACC.buildOrderConsentRecord({ document: { version: "t" }, quotes: [{ ...noAccQ, amounts: P.quoteAmounts(P.computeAmounts("houmon", 3, 0, 0, 0)) }], groupId: null, signed: { name: "小林", method: "web_order" } }).quotes[0];
  const hn = OP.quotesHtml([normalEntry]);
  assert.ok(hn.includes("うち接続サポート等経費（伴走支援費） ¥50,000") && !hn.includes("カードリーダーのみ"), hn);
});
t("オンライン発注ページ: 完了の文面は、伴走支援費なしのときだけ「伴走支援の日程」を外す", () => {
  const base = { label: "お見積書 EST-2026-0600", consentUrl: "", email: "a@example.com", mailed: true };
  assert.ok(OP.doneHtml({ ...base, noAccompany: true }).includes("カードリーダーの発送についてご連絡します。"));
  assert.ok(!OP.doneHtml({ ...base, noAccompany: true }).includes("伴走支援の日程"));
  assert.ok(OP.doneHtml(base).includes("カードリーダーの発送と伴走支援の日程についてご連絡します。"));
  assert.ok(OP.doneHtml({ ...base, noAccompany: false }).includes("伴走支援の日程"));
});

// ---------- ④ サーバー（Functions）の配線・確認メール・出荷の明細 ----------
const idx = read("functions/index.js");
t("reviseQuote・staffCreateQuote が noAccompany を受け取り、calcFromInput に true のときだけ渡す", () => {
  // staffCreateQuote は共通部品 buildStaffQuoteInput（staffCreateQuoteGroup と共用・2026-12-13 U9b）経由で受け取る
  assert.equal((idx.match(/ownReader, ownReaderIncl, ownReaderBasis, noAccompany \} = request\.data/g) || []).length, 1);
  assert.equal((idx.match(/ownReader, ownReaderIncl, ownReaderBasis, noAccompany \} = input \|\| \{\}/g) || []).length, 1);
  assert.match(idx, /const built = buildStaffQuoteInput\(request\.data \|\| \{\}, \{ isAdmin:/);
  assert.equal((idx.match(/ownReader, ownReaderIncl, noAccompany: noAccompany === true \}\)/g) || []).length, 2);
});
function extract(src, from, to) { const i = src.indexOf(from), j = src.indexOf(to, i); assert.ok(i >= 0 && j > i, `${from}〜${to} が見つからない`); return src.slice(i, j); }
const { yen } = require(path.join(root, "functions/money-format.js")); // 円の表示（2-2b から index.js は money-format.js の yen を使う）
t("確認メール: 伴走支援費なしは「カードリーダーの発送について」だけ。ありは今までと同じ", () => {
  const body = extract(idx, "function ownReaderLine(", "// 受付の Chat の最後の1行");
  const fn = new vm.Script(`(function(yen){ ${body}; return { afterContactText, isNoAccompany }; })`).runInThisContext()(yen);
  const noAcc = { amounts: { noAccompany: true } }, normal = { amounts: {} }, own = { amounts: { ownReaderIncl: 11800 } };
  assert.equal(fn.afterContactText(noAcc), "カードリーダーの発送についてご連絡します");
  assert.equal(fn.afterContactText(normal), "カードリーダーの発送と伴走支援の日程についてご連絡します");
  assert.equal(fn.afterContactText(own), "伴走支援の日程についてご連絡します");
  assert.equal(fn.afterContactText([noAcc, noAcc]), "カードリーダーの発送についてご連絡します");
  assert.equal(fn.afterContactText([noAcc, normal]), "カードリーダーの発送と伴走支援の日程についてご連絡します"); // 混在は今までの文
});
t("出荷の明細: 伴走支援費の行を作らず、金額調整（−500）に noAccompany の印を付ける。ありの見積もりは行も印も今までと同じ", () => {
  const body = extract(idx, "function shipmentItemsFromQuote(", "// カードリーダーは事業所が自分で購入した見積もりの、伴走支援費の1行");
  const mk = new vm.Script(`(function(Pricing, PRODUCT_NAMES, CONNECTION_LABELS, supportFeeItemName, ownReaderSupportItem, _pmMod){ ${body}; return shipmentItemsFromQuote; })`).runInThisContext();
  const f = mk(P, {}, {}, (k) => `接続サポート等経費（伴走支援費・補助対象${k}台）`, () => ({}), null);
  const a = f(noAccQ);
  assert.deepEqual(a.map((i) => [i.sku, i.qty, i.unitPrice]), [["cir415a-01", 3, 14500], ["discount", 1, -500]]);
  assert.equal(a[1].noAccompany, true); assert.equal(a.reduce((s, i) => s + i.qty * i.unitPrice, 0), 43000);
  const nq = { ...noAccQ, amounts: P.quoteAmounts(P.computeAmounts("houmon", 3, 0, 0, 0)) };
  const b = f(nq);
  assert.deepEqual(b.map((i) => [i.sku, i.qty, i.unitPrice]), [["cir415a-01", 3, 14500], ["support-fee", 1, 50000], ["discount", 1, -29500]]);
  assert.ok(b.every((i) => !("noAccompany" in i))); assert.equal(b.reduce((s, i) => s + i.qty * i.unitPrice, 0), 64000);
});
t("供給管理（出荷の修正）: 台数を直しても金額調整が消えず、台数に合わせて出し直される（請求書が見積書と合う）", () => {
  const sup = read("admin/js/supply.js");
  const body = extract(sup, "function noAccompanyAdjustItems(", "function pmDiscountItems(");
  const run = (ship, items, auto = false, manual = false) => new vm.Script(`(function(editingShip, subsidyEnabled, manualEnabled, window, prefillNoAcc){ ${body}; return noAccompanyAdjustItems; })`)
    .runInThisContext()(ship, () => auto, () => manual, { EstimatePricing: P }, null)(items);
  const ship = { subsidyCategory: "houmon", items: [{ sku: "cir415a-01", qty: 3, unitPrice: 14500 }, { sku: "discount", name: "金額調整", qty: 1, unitPrice: -500, nonStock: true, noAccompany: true }] };
  assert.deepEqual(run(ship, [{ sku: "cir415a-01", qty: 3 }]).map((i) => i.unitPrice), [-500]);   // 43,500 → 43,000
  assert.deepEqual(run(ship, [{ sku: "cir415a-01", qty: 2 }]), []);                               // 29,000 は端数なし → 金額調整なし
  assert.deepEqual(run(ship, [{ sku: "cir415a-01", qty: 1 }]).map((i) => i.unitPrice), [-500]);   // 14,500 → 14,000
  assert.deepEqual(run(ship, [{ sku: "cir415a-01", qty: 2 }, { sku: "cir315a-02", qty: 1 }]).map((i) => i.unitPrice), [-500]); // 35,500
  // 自動・任意の伴走支援費を入れたときは出さない（そちらが金額調整を持つ）／ 印の無い出荷・新規は何もしない
  assert.deepEqual(run(ship, [{ sku: "cir415a-01", qty: 3 }], true), []);
  assert.deepEqual(run(ship, [{ sku: "cir415a-01", qty: 3 }], false, true), []);
  assert.deepEqual(run({ ...ship, items: [{ sku: "discount", qty: 1, unitPrice: -29500 }] }, [{ sku: "cir415a-01", qty: 3 }]), []);
  assert.deepEqual(run(null, [{ sku: "cir415a-01", qty: 3 }]), []);
  // 区分が分からない出荷は、保存済みの行をそのまま残す
  assert.deepEqual(run({ ...ship, subsidyCategory: "" }, [{ sku: "cir415a-01", qty: 3 }]).map((i) => i.unitPrice), [-500]);
});
t("供給管理: 出荷そのものの印（noAccompany）があれば、端数の出ない台数（金額調整の行なし）から3台に直しても金額調整が付く", () => {
  const sup = read("admin/js/supply.js");
  const body = extract(sup, "function noAccompanyAdjustItems(", "function pmDiscountItems(");
  const run = (ship, items) => new vm.Script(`(function(editingShip, subsidyEnabled, manualEnabled, window, prefillNoAcc){ ${body}; return noAccompanyAdjustItems; })`)
    .runInThisContext()(ship, () => false, () => false, { EstimatePricing: P }, null)(items);
  const ship = { noAccompany: true, subsidyCategory: "houmon", items: [{ sku: "cir415a-01", qty: 2, unitPrice: 14500 }] };
  assert.deepEqual(run(ship, [{ sku: "cir415a-01", qty: 3 }]).map((i) => i.unitPrice), [-500]);
  // 補助対象の上限（3台）を超えた分は対象外: 5台に直しても金額調整は3台分（−500）
  assert.deepEqual(run(ship, [{ sku: "cir415a-01", qty: 5 }]).map((i) => i.unitPrice), [-500]);
  // 伴走支援費の行がある出荷には出さない
  assert.deepEqual(run({ ...ship, items: [...ship.items, { sku: "support-fee", qty: 1, unitPrice: 50000 }] }, [{ sku: "cir415a-01", qty: 3 }]), []);
});
t("案件から手で作る新規出荷: 見積もりが伴走支援費なしなら、伴走支援費を自動で入れず、金額調整と noAccompany・区分・補助対象台数が付く（請求書が43,000円になる）", () => {
  const sup = read("admin/js/supply.js");
  const adj = extract(sup, "function noAccompanyAdjustItems(", "function pmDiscountItems(");
  const patch = extract(sup, "function readerQtyOfItems(", "function subsidyProductQty(") + extract(sup, "function noAccShipPatch(", "// 補助対象の台数が");
  const mk = (pre, auto = false, manual = false) => new vm.Script(`(function(editingShip, subsidyEnabled, manualEnabled, window, prefillNoAcc, autoSubsidyTargets){ ${adj}; ${patch}; return { adjust: noAccompanyAdjustItems, patch: noAccShipPatch }; })`)
    .runInThisContext()(null, () => auto, () => manual, { EstimatePricing: P }, pre, autoSubsidyTargets);
  const three = [{ sku: "cir415a-01", qty: 3 }];
  const f = mk({ plan: "houmon" });
  assert.deepEqual(f.adjust(three).map((i) => i.unitPrice), [-500]);
  assert.equal(f.adjust(three)[0].noAccompany, true);
  assert.deepEqual(f.patch(three), { noAccompany: true, subsidyCategory: "houmon", subsidyQty: { bt: 3, usb: 0 } });
  assert.deepEqual(f.adjust([{ sku: "cir415a-01", qty: 2 }]), []);                       // 端数の出ない台数は金額調整なし（印は付く）
  assert.equal(f.patch([{ sku: "cir415a-01", qty: 2 }]).noAccompany, true);
  // 出荷の修正（案件からの印が無い）でも、もとの出荷の区分を渡せば引き継ぐ（2026-12-27）
  assert.deepEqual(mk(null).patch(three, "houmon"), { noAccompany: true, subsidyCategory: "houmon", subsidyQty: { bt: 3, usb: 0 } });
  assert.deepEqual(f.patch([{ sku: "cir415a-01", qty: 5 }]).subsidyQty, { bt: 3, usb: 0 }); // 上限超えは補助対象外
  // 印が無い（ふつうの案件）・伴走支援費を手で入れた場合は何もしない
  const none = mk(null);
  assert.deepEqual(none.adjust(three), []); assert.deepEqual(none.patch(three), {});
  const withFee = mk({ plan: "houmon" }, true);
  assert.deepEqual(withFee.adjust(three), []); assert.deepEqual(withFee.patch(three), {});
});
const SA = await import(adminUrl("subsidy-amounts.js"));
t("領収証・助成金申請の手順の振り分け: 伴走支援費なしの金額調整は A に入れる（A＝43,000・B＝0）。ありは今までと同じ（B にマイナス）", () => {
  const ship = { shipType: "direct", items: [{ sku: "cir415a-01", name: "CIR415A", qty: 3, unitPrice: 14500 }, { sku: "discount", name: "金額調整", qty: 1, unitPrice: -500, nonStock: true, noAccompany: true }] };
  const rows = SA.receiptRowsFromShipment(ship);
  assert.deepEqual(rows.map((r) => r.kind), ["A", "A"]);
  const g = SA.guideAmountsFromShipment(ship);
  assert.equal(g.aIncl, 43000); assert.equal(g.bIncl, 0); assert.equal(g.units, 3);
  const tot = SA.usageTotalsOf(rows, true);
  assert.equal(tot.A, 43000); assert.equal(tot.B, 0);
  const sa = SA.shipmentSubsidyAmounts(ship, null, { bt: 3, usb: 0, from: "t" });
  assert.equal(sa.split, "none"); assert.equal(sa.aSubsidy, 43000);
  const normal = { shipType: "direct", items: [{ sku: "cir415a-01", qty: 3, unitPrice: 14500 }, { sku: "support-fee", qty: 1, unitPrice: 50000, nonStock: true }, { sku: "discount", name: "金額調整", qty: 1, unitPrice: -29500, nonStock: true }] };
  const gn = SA.guideAmountsFromShipment(normal);
  assert.equal(gn.aIncl, 43500); assert.equal(gn.bIncl, 20500);
  assert.deepEqual(SA.receiptRowsFromShipment(normal).map((r) => r.kind), ["A", "B", "B"]);
});
console.log(`OK: test-no-accompany ${n}件`);
