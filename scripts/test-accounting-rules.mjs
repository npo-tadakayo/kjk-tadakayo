// 経理への期末報告の集計（admin/js/accounting-rules.js）のテスト。node scripts/test-accounting-rules.mjs
//
// ここで確かめること
//   ① 日付: JST への変換（UTC 14:59 は同じ日・15:00 は翌日）・期首の既定・締め日の検査
//   ② 売上: 請求日 10/31 は入る・11/1 は入らない・キャンセル／下書き／練習データは数えない・直接／直送の分け方・月別
//   ③ 未収金: 一部入金・締め日後の入金は数えない・返金・paidAt だけの旧形式・過入金の充当
//   ④ 未請求出荷: 締め日後に請求済／いまも未請求の分け方・出荷日が締め日後なら出さない
//   ⑤ 在庫: 流れで数える（倉庫に届いた発注 − 倉庫からの出荷 ± 移動）・到着日（記録 11/1・到着 10/30 は入る）・
//      メーカー直送は在庫に入れない（仕入670＝直送290＋倉庫380・出荷176・在庫204）・移動と移動元の無い手動入庫は合計を変えない・
//      二重入庫の警告（取消済みは出さない・数字は変えない）・移動中・未設定・金額
//   ⑥ 未着品: 運送中／未出荷の分け方・届いた発注は（入荷登録前でも）出さない・下書きは出さない
//   ⑦ 仕入: 到着日 → 入荷登録の日 → 発注日の順で日付を決める・品代と送料を分ける
//   ⑧ 買掛金: 記録が無ければ未確認（null）・記録があれば締め日までの支払いを差し引く
//   ⑨ 返金・過入金・CSV（BOM・引用符・ファイル名に締め日）
//   ⑩ 画面の配線（ナビ・管理者だけ・CDN を足していない・supply.js の到着日の修正）
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  ymdJst, addDaysYmd, defaultPeriodStart, periodOf, settlementAt, salesOf, receivablesOf, unbilledOf, inventoryAt, movementYmd,
  inventoryFromMovementsAt, duplicateReceiptsOf, directPoIndexOf, isDirectPO,
  openOrdersOf, purchasesOf, payablesOf, refundsOf, unitCostsOf, buildReport, toCsv, reportCsvFiles, billsPartner, UNSET_LOCATION, IN_TRANSIT_LOCATION,
} from "../admin/js/accounting-rules.js";
import { invoiceTotals } from "../admin/js/invoice-doc.js";
import { accountingPdfHtml, ACCOUNTING_PDF_OPTIONS, PDF_TABLES } from "../admin/js/accounting-pdf.js";
import { zipStore, crc32 } from "../admin/js/zip-store.js";
import { mkdtempSync, writeFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { execFileSync } from "node:child_process";

let n = 0;
const t = (name, fn) => { try { fn(); n++; } catch (e) { console.error(`NG: ${name}`); throw e; } };
const P = { start: "2025-11-01", cutoff: "2026-10-31" };
const ts = (iso) => ({ toDate: () => new Date(iso) }); // Firestore Timestamp のかわり

// 事業所向け（税込の明細）1台 33,000円＋伴走支援費
const ship = (o) => ({ soNumber: "SH-X", status: "invoiced", shipType: "direct", partnerEmail: "", company: "A事業所",
  items: [{ sku: "cir415a-01", qty: 1, unitPrice: 33000 }], shippingFee: 0, shipDate: "2026-10-20", invoicedAt: "2026-10-25", ...o });

t("① JST の日付（UTC 14:59 は同じ日、15:00 は翌日）", () => {
  assert.equal(ymdJst("2026-10-31"), "2026-10-31");
  assert.equal(ymdJst("2026-10-31T14:59:59.000Z"), "2026-10-31");
  assert.equal(ymdJst("2026-10-31T15:00:00.000Z"), "2026-11-01");
  assert.equal(ymdJst(ts("2026-10-31T15:00:00Z")), "2026-11-01");
  assert.equal(ymdJst({ _ts: "2026-10-31T21:39:30.416Z" }), "2026-11-01"); // PO-0051 の入荷記録（11/1 6:39 JST）
  assert.equal(ymdJst({ seconds: Date.parse("2026-10-31T14:00:00Z") / 1000 }), "2026-10-31");
  assert.equal(ymdJst(new Date("2026-10-31T15:30:00Z")), "2026-11-01");
  assert.equal(ymdJst(""), ""); assert.equal(ymdJst(null), ""); assert.equal(ymdJst("10/31"), "");
});
t("① 期首の既定・日付の足し算・期間の検査", () => {
  assert.equal(defaultPeriodStart("2026-10-31"), "2025-11-01");
  assert.equal(defaultPeriodStart("2027-02-28"), "2026-03-01");
  assert.equal(addDaysYmd("2026-10-31", 1), "2026-11-01");
  assert.deepEqual(periodOf("2026-10-31"), { start: "2025-11-01", cutoff: "2026-10-31" });
  assert.deepEqual(periodOf("2026-10-31", "2026-04-01"), { start: "2026-04-01", cutoff: "2026-10-31" });
  assert.throws(() => periodOf("2026/10/31"));
  assert.throws(() => periodOf("2026-10-31", "2026-11-01"));
});

t("② 売上: 締め日 10/31 は入る・11/1 は入らない・期首の前日も入らない", () => {
  const r = salesOf([ship({ soNumber: "a", invoicedAt: "2026-10-31" }), ship({ soNumber: "b", invoicedAt: "2026-11-01" }),
    ship({ soNumber: "c", invoicedAt: "2025-10-31" }), ship({ soNumber: "d", invoicedAt: "2025-11-01", status: "paid" })], P);
  assert.deepEqual(r.rows.map((x) => x.soNumber), ["d", "a"]);
  assert.equal(r.total, 66000);
  assert.equal(r.tax, invoiceTotals(ship({})).tax * 2);
});
t("② 売上: キャンセル・下書き・発送済（未請求）・練習データは数えない", () => {
  const r = salesOf([ship({ status: "canceled" }), ship({ status: "draft" }), ship({ status: "shipped" }), ship({ _practiceBy: "x@tadakayo.jp" }), ship({})], P);
  assert.equal(r.count, 1);
});
t("② 売上: 直接／直送の分け方（invoiceTotals の税基準と同じ）と月別", () => {
  const drop = ship({ soNumber: "p", shipType: "dropship", partnerEmail: "p@x", partnerName: "認定B", invoicedAt: "2026-08-10",
    items: [{ sku: "cir415a-01", qty: 10, unitPrice: 8000 }], shippingFee: 1000 });
  assert.equal(billsPartner(drop), true);
  assert.equal(billsPartner(ship({ shipType: "stock", partnerEmail: "p@x" })), true);
  assert.equal(billsPartner(ship({})), false);
  const r = salesOf([drop, ship({ invoicedAt: "2026-10-01" })], P);
  assert.equal(r.partner.count, 1); assert.equal(r.direct.count, 1);
  assert.equal(r.partner.total, invoiceTotals(drop).total); // 税別 81,000 → 税込 89,100
  assert.equal(r.partner.total, 89100);
  assert.deepEqual(r.byMonth.map((m) => [m.month, m.count]), [["2026-08", 1], ["2026-10", 1]]);
  assert.equal(r.rows[0].billTo, "認定B");
});

t("③ 未収金: 一部入金・締め日後の入金は数えない", () => {
  const s = ship({ payments: [{ amount: 10000, date: "2026-10-31" }, { amount: 23000, date: "2026-11-01" }], status: "paid", paidAt: "2026-11-01" });
  const st = settlementAt(s, "2026-10-31");
  assert.equal(st.paid, 10000); assert.equal(st.balance, 23000);
  const r = receivablesOf([s], P);
  assert.equal(r.count, 1); assert.equal(r.total, 23000);
  assert.equal(r.rows[0].paid, 10000); assert.equal(r.rows[0].paidDate, "2026-11-01");
  // 11/1 の締めなら全額入金で出ない
  assert.equal(receivablesOf([s], { cutoff: "2026-11-01" }).count, 0);
});
t("③ 未収金: 返金（締め日まで）を差し引く・paidAt だけの旧形式は全額入金扱い・充当は請求額から引く", () => {
  const over = ship({ payments: [{ amount: 40000, date: "2026-10-26" }], refunds: [{ amount: 7000, date: "2026-10-30" }], status: "paid" });
  assert.equal(settlementAt(over, "2026-10-31").balance, 0);
  const overLate = ship({ payments: [{ amount: 40000, date: "2026-10-26" }], refunds: [{ amount: 7000, date: "2026-11-02" }], status: "paid" });
  assert.equal(settlementAt(overLate, "2026-10-31").balance, -7000); // 締め日時点では過入金
  const legacy = ship({ status: "paid", paidAt: "2026-10-30" });
  assert.equal(settlementAt(legacy, "2026-10-31").balance, 0);
  assert.equal(settlementAt(legacy, "2026-10-29").balance, 33000);
  const credit = ship({ creditApplied: 3000 });
  assert.equal(settlementAt(credit, "2026-10-31").billable, 30000);
  // 入金の日付が空なら記録した日時（recordedAt）の JST 日付
  const noDate = ship({ payments: [{ amount: 33000, date: "", recordedAt: "2026-10-31T16:00:00Z" }] });
  assert.equal(settlementAt(noDate, "2026-10-31").paid, 0);
  assert.equal(settlementAt(noDate, "2026-11-01").paid, 33000);
});
t("③ 未収金: 請求日が締め日後・キャンセルは出さない", () => {
  assert.equal(receivablesOf([ship({ invoicedAt: "2026-11-01" }), ship({ status: "canceled" })], P).count, 0);
});

t("④ 未請求出荷: 締め日後に請求済／いまも未請求", () => {
  const r = unbilledOf([
    ship({ soNumber: "a", status: "shipped", invoicedAt: "", shipDate: "2026-10-31" }),
    ship({ soNumber: "b", status: "invoiced", invoicedAt: "2026-11-02", shipDate: "2026-10-30" }),
    ship({ soNumber: "c", status: "shipped", invoicedAt: "", shipDate: "2026-11-01" }),   // 出荷が締め日後
    ship({ soNumber: "d", status: "invoiced", invoicedAt: "2026-10-31", shipDate: "2026-10-30" }), // 締め日までに請求
    ship({ soNumber: "e", status: "requested", invoicedAt: "", shipDate: "2026-10-01" }), // まだ発送していない
    ship({ soNumber: "f", status: "canceled", invoicedAt: "", shipDate: "2026-10-01" }),
  ], P);
  assert.deepEqual(r.rows.map((x) => x.soNumber), ["b", "a"]);
  assert.equal(r.later.count, 1); assert.equal(r.still.count, 1);
  assert.equal(r.total, 66000);
});

// 在庫（2026-11-30〜 流れで数える: 倉庫に届いた発注 − 倉庫からの出荷 ± 保管場所の間の移動）
const LOCS = [{ _id: "L1", name: "ロジ", isDefault: true, sort: 0 }, { _id: "L2", name: "沖縄", sort: 1 }, { _id: "L3", name: "宮崎", sort: 2 },
  { _id: "L4", name: "八重瀬", sort: 3 }, { _id: "L5", name: "大阪南", sort: 4 }];
const SKU = "cir415a-01";
const mv = (reason, delta, createdAt, o = {}) => ({ sku: SKU, reason, delta, createdAt: { _ts: createdAt }, locationId: "L1", ...o });
const PO51 = { poNumber: "PO-51", status: "received", orderDate: "2026-10-21", arrivedDate: "2026-10-30", arrivalBasis: "実績", receivedLocationId: "L1",
  items: [{ sku: SKU, qty: 100, unitPrice: 7050 }], shippingFee: 0, receivedAt: { _ts: "2026-10-31T21:39:30Z" } };
const pOrd = (no, qty, arrivedDate, o = {}) => ({ poNumber: no, status: "received", orderDate: "2026-05-01", arrivedDate,
  items: [{ sku: SKU, qty, unitPrice: 7050 }], shippingFee: 0, ...o });
const out = (so, qty, shipDate, o = {}) => ({ soNumber: so, status: "paid", shipType: "direct", shipDate,
  items: [{ sku: SKU, qty, unitPrice: 33000 }, { sku: "support-fee", qty: 1, unitPrice: 0 }, { sku: "discount", qty: 1, unitPrice: 0 }], ...o });
const inv = (data, cutoff = "2026-10-31") => inventoryAt(data, { cutoff, locations: LOCS });
const byLoc = (r) => Object.fromEntries(r.rows.map((x) => [x.location, x.qty]));

t("⑤ 在庫: 入荷の記録が 11/1 でも、到着日 10/30 なら 10/31 の在庫に入る・11/2 着は入らない", () => {
  const r = inv({ purchaseOrders: [PO51], movements: [mv("po_received", 100, "2026-10-31T21:39:30Z", { refNo: "PO-51" })] });
  assert.equal(r.total, 100); assert.deepEqual(byLoc(r), { "ロジ": 100 });
  assert.equal(r.rows[0].unitCost, 7050); assert.equal(r.amount, 705000);
  assert.equal(inv({ purchaseOrders: [{ ...PO51, arrivedDate: "2026-11-02" }] }).total, 0);
  // 到着日が無ければ入荷登録の日（11/1 JST）
  assert.equal(inv({ purchaseOrders: [{ ...PO51, arrivedDate: "" }] }).total, 0);
  assert.equal(inv({ purchaseOrders: [{ ...PO51, arrivedDate: "" }] }, "2026-11-01").total, 100);
  // 下書き・取消・練習の発注は入らない
  assert.equal(inv({ purchaseOrders: [{ ...PO51, status: "draft" }, { ...PO51, status: "canceled" }, { ...PO51, _practiceBy: "x" }] }).total, 0);
});

// 2026-10-31 の在庫照合（実データの形をまねた架空のデータ）: 仕入670＝直送290＋倉庫380、倉庫からの出荷176、在庫204（ロジ138・宮崎48・沖縄18・八重瀬0）
const REAL = {
  purchaseOrders: [
    pOrd("PO-44", 30, "2026-05-26"),                                                   // 保管場所の登録前（届け先なし）→ 既定の保管場所
    pOrd("PO-45", 30, "2026-05-29"),                                                   // 279 へ直送。dropship は無いが、直送の出荷が指している
    pOrd("PO-46", 200, "2026-08-04", { receivedAt: { _ts: "2026-08-05T09:45:20Z" } }),
    pOrd("PO-47", 200, "2026-08-05", { status: "shipped", dropship: true, dropshipPartnerName: "株式会社２７９" }),
    pOrd("PO-48", 60, "2026-08-04", { status: "shipped", dropship: true, dropshipPartnerName: "株式会社プラスエス" }),
    pOrd("PO-49", 50, "2026-08-19", { receivedLocationId: "L2", receivedLocationName: "沖縄" }),
    { ...PO51 },
    pOrd("PO-50", 100, "2026-11-02", { receivedLocationId: "L2" }),                    // 締め日後に着
    pOrd("PO-53", 100, "2026-11-03", { deliverLocationId: "L4" }),
    pOrd("PO-59", 100, "", { status: "draft", deliverLocationId: "L5" }),
  ],
  shipments: [
    out("SH-1", 10, "2026-06-04", { shipType: "stock", fulfillment: "warehouse" }),     // 認定パートナーへ在庫から（出荷に入る）
    out("SH-2", 30, "2026-05-29", { shipType: "dropship", fulfillment: "direct", poNumber: "PO-45" }),
    out("SH-3", 200, "2026-07-30", { shipType: "dropship", fulfillment: "direct", poNumber: "PO-47" }),
    out("SH-4", 60, "2026-07-30", { shipType: "dropship", fulfillment: "direct", poNumber: "PO-48" }),
    out("SH-10", 100, "2026-09-01"),                                                   // 出荷元なし（登録前）→ 既定の保管場所
    out("SH-11", 22, "2026-10-31", { originLocationId: "L1", status: "invoiced" }),
    out("SH-12", 32, "2026-10-15", { originLocationId: "L2", status: "shipped" }),
    out("SH-13", 12, "2026-10-20", { originLocationId: "L3" }),
    out("SH-20", 5, "2026-11-01", { originLocationId: "L1" }),                        // 締め日後
    out("SH-21", 2, "2026-09-02", { status: "requested" }),                            // 依頼済（まだ出ていない）
    out("SH-22", 3, "2026-09-02", { status: "canceled" }),
    out("SH-23", 3, "2026-09-02", { status: "draft" }),
    out("SH-24", 3, "2026-09-02", { _practiceBy: "x" }),
  ],
  movements: [
    mv("manual_in", 30, "2026-06-04T08:13:00Z", { locationId: "" }),                 // PO-44 の分を手で入れた記録（数えない）
    mv("po_received", 200, "2026-08-05T09:45:00Z", { locationId: "", refNo: "PO-46" }),
    mv("manual_adjust", -5, "2026-08-31T07:01:00Z", { locationId: "", refNo: "SH-TEST の取消" }),
    mv("location_assign", 167, "2026-09-12T05:13:00Z"),
    mv("location_assign", 47, "2026-09-12T05:13:00Z", { locationId: "L2" }),
    mv("shipment", -100, "2026-09-01T05:00:00Z", { locationId: "" }),
    mv("transfer_out", -60, "2026-10-07T03:07:00Z", { refNo: "TR-1" }),
    mv("transfer_in", 60, "2026-10-07T03:07:00Z", { refNo: "TR-1", locationId: "L3" }),
    mv("po_received", 100, "2026-10-31T21:39:30Z", { refNo: "PO-51" }),
  ],
};
t("⑤ 在庫（直送）: 10/31 は 仕入670＝直送290＋倉庫380・出荷176・在庫204（ロジ138・宮崎48・沖縄18）", () => {
  const r = inv(REAL);
  assert.deepEqual(r.flow, { purchased: 670, direct: 290, received: 380, shipped: 176, stock: 204 });
  assert.equal(r.total, 204);
  assert.deepEqual(byLoc(r), { "ロジ": 138, "宮崎": 48, "沖縄": 18 });
  assert.deepEqual(r.directRows.map((x) => x.poNumber).sort(), ["PO-45", "PO-47", "PO-48"]);
  const L = Object.fromEntries(r.byLocation.map((x) => [x.location, [x.received, x.moved, x.shipped, x.stock]]));
  assert.deepEqual(L["ロジ"], [330, -60, 132, 138]); assert.deepEqual(L["宮崎"], [0, 60, 12, 48]); assert.deepEqual(L["沖縄"], [50, 0, 32, 18]);
  assert.equal(r.defaultLocation, "ロジ"); assert.equal(r.unset, 0); assert.equal(r.transit, 0);
  // 手動の記録（manual_in 30・manual_adjust −5）は数えず、ignored に並べる
  assert.deepEqual(r.ignored.map((x) => [x.reason, x.delta]), [["manual_in", 30], ["manual_adjust", -5]]);
  // 直送の判定: dropship フラグ／直送の出荷が poNumber で指す（sourcePO＝発注の文書IDでも）
  const idx = directPoIndexOf(REAL.shipments);
  assert.equal(isDirectPO(REAL.purchaseOrders[1], idx), true);
  assert.equal(isDirectPO(REAL.purchaseOrders[1], directPoIndexOf([])), false);
  assert.equal(isDirectPO({ _id: "abc" }, directPoIndexOf([{ fulfillment: "direct", sourcePO: "abc" }])), true);
  assert.equal(isDirectPO({ poNumber: "PO-45" }, directPoIndexOf([{ fulfillment: "direct", poNumber: "PO-45", status: "canceled" }])), false);
  assert.equal(isDirectPO(REAL.purchaseOrders[0], idx), false);
  // 直送は仕入（6）に入る・直送の印
  const rep = buildReport({ ...REAL, locations: LOCS }, { cutoff: "2026-10-31" });
  assert.equal(rep.summary[3].count, 204);
  assert.match(rep.summary[3].note, /倉庫に入った 380台（届いた仕入 670台から直送 290台を除く）− 倉庫からの出荷 176台/);
  assert.deepEqual(rep.purchases.rows.filter((x) => x.dropship).map((x) => x.poNumber).sort(), ["PO-45", "PO-47", "PO-48"]);
  assert.equal(rep.purchases.qty, 670);
  // 11/3 まで進めると PO-50（沖縄100）・PO-53（八重瀬100）が入る
  const r2 = inv(REAL, "2026-11-03");
  assert.deepEqual(byLoc(r2), { "ロジ": 133, "宮崎": 48, "沖縄": 118, "八重瀬": 100 });
  // 参考: 在庫の動きの記録だけで数える旧い数え方は別の数になる（報告には使わない）
  assert.notEqual(inventoryFromMovementsAt(REAL.movements, REAL.purchaseOrders, { cutoff: "2026-10-31", locations: LOCS }).total, 204);
});
t("⑤ 在庫（移動）: 保管場所の間の移動・移動元の無い手動入庫は合計を変えない（大阪南の40台は既定の保管場所から）", () => {
  const base = { purchaseOrders: [pOrd("PO-1", 200, "2026-10-01", { receivedLocationId: "L1" })], shipments: [], movements: [] };
  const before = inv(base, "2026-11-30");
  const withMoves = inv({ ...base, movements: [
    mv("transfer_out", -30, "2026-10-30T05:00:00Z", { refNo: "TR-1" }),                      // ロジ→沖縄（11/2 着）
    mv("transfer_in", 30, "2026-11-02T05:00:00Z", { refNo: "TR-1", locationId: "L2" }),
    mv("manual_in", 40, "2026-11-06T11:58:00Z", { locationId: "L5", locationName: "大阪南" }), // 移動元の記録なし
  ] }, "2026-11-30");
  assert.equal(before.total, 200); assert.equal(withMoves.total, 200);
  assert.deepEqual(byLoc(withMoves), { "ロジ": 130, "沖縄": 30, "大阪南": 40 });
  assert.equal(withMoves.movedIn, 40);
  assert.match(withMoves.ignored[0].treatedAs, /ロジから移したもの/);
  // 途中（10/31）は「移動中」の行。合計は同じ
  const mid = inv({ ...base, movements: [
    mv("transfer_out", -30, "2026-10-30T05:00:00Z", { refNo: "TR-1" }),
    mv("transfer_in", 30, "2026-11-02T05:00:00Z", { refNo: "TR-1", locationId: "L2" })] }, "2026-10-31");
  assert.equal(mid.total, 200); assert.equal(mid.transit, 30);
  assert.deepEqual(byLoc(mid), { "ロジ": 170, [IN_TRANSIT_LOCATION]: 30 });
  // 保管場所別の表の 入庫＋移動−出荷 の合計も、移動で増えない
  const sumLoc = (r) => r.byLocation.reduce((a, x) => a + x.stock, 0);
  assert.equal(sumLoc(withMoves), 200); assert.equal(sumLoc(mid), 200);
  // 既定の保管場所への手動入庫（同じ場所から同じ場所）は何も変えない
  assert.equal(inv({ ...base, movements: [mv("manual_in", 125, "2026-11-09T02:20:00Z")] }, "2026-11-30").total, 200);
});
t("⑤ 在庫（二重入庫）: 同じ発注の入荷と手動入庫が同じ台数で並ぶと警告。取消済み・台数違い・場所違いは出さない。数字は変えない", () => {
  const PO57 = pOrd("PO-2026-0057", 125, "2026-11-16", { receivedLocationId: "L1" });
  const pair = [mv("manual_in", 125, "2026-11-17T00:25:00Z"), mv("po_received", 125, "2026-11-23T23:26:00Z", { refNo: "PO-2026-0057" })];
  const d = duplicateReceiptsOf(pair, { cutoff: "2026-11-30", locations: LOCS });
  assert.deepEqual(d, [{ poNumber: "PO-2026-0057", sku: SKU, qty: 125, location: "ロジ", manualDate: "2026-11-17", receivedDate: "2026-11-24" }]);
  const r = inv({ purchaseOrders: [PO57], movements: pair }, "2026-11-30");
  assert.equal(r.duplicates.length, 1); assert.equal(r.total, 125);  // 在庫の数は発注で数えるので二重にならない
  assert.match(buildReport({ purchaseOrders: [PO57], movements: pair, locations: LOCS }, { cutoff: "2026-11-30" }).summary[3].note, /二重入庫の可能性 1件/);
  // 11/29 に manual_adjust −125（refNo に発注番号）で取り消してある → 出さない
  const fixed = [...pair, mv("manual_adjust", -125, "2026-11-29T14:48:00Z", { refNo: "PO-2026-0057 の二重入庫の取消" })];
  assert.deepEqual(duplicateReceiptsOf(fixed, { cutoff: "2026-11-30", locations: LOCS }), []);
  assert.equal(inv({ purchaseOrders: [PO57], movements: fixed }, "2026-11-30").total, 125);
  // 同じ日に手動出庫 −125 で取り消した（発注番号なし）PO-55 の形 → 出さない
  assert.deepEqual(duplicateReceiptsOf([mv("manual_in", 125, "2026-11-09T02:20:00Z"), mv("po_received", 125, "2026-11-09T02:40:00Z", { refNo: "PO-55" }),
    mv("manual_out", -125, "2026-11-09T02:52:00Z")], { cutoff: "2026-11-30" }), []);
  // ペアより前の手動出庫は取消にならない
  assert.equal(duplicateReceiptsOf([mv("manual_out", -125, "2026-11-01T00:00:00Z"), ...pair], { cutoff: "2026-11-30" }).length, 1);
  // 台数違い・場所違い・日が離れすぎ（14日超）は出さない
  assert.deepEqual(duplicateReceiptsOf([mv("manual_in", 100, "2026-11-17T00:25:00Z"), pair[1]], { cutoff: "2026-11-30" }), []);
  assert.deepEqual(duplicateReceiptsOf([mv("manual_in", 125, "2026-11-17T00:25:00Z", { locationId: "L2" }), pair[1]], { cutoff: "2026-11-30" }), []);
  assert.deepEqual(duplicateReceiptsOf([mv("manual_in", 125, "2026-10-01T00:25:00Z"), pair[1]], { cutoff: "2026-11-30" }), []);
  // 締め日より後のペアは、その締め日の報告には出さない
  assert.equal(inv({ purchaseOrders: [PO57], movements: pair }, "2026-11-20").duplicates.length, 0);
  // 練習データは見ない
  assert.deepEqual(duplicateReceiptsOf(pair.map((m) => ({ ...m, _practiceBy: "x" })), { cutoff: "2026-11-30" }), []);
});
t("⑤ 在庫（独立レビュー）: 同じ発注の荷物を手で入れた・あとで取り消した手動入庫は「移動」にしない", () => {
  // 【中】1 入荷登録前の発注（沖縄・11/2 着）と同じ台数の手動入庫 → 移動扱いにしない（ロジ200・沖縄100）
  const base = [pOrd("PO-1", 200, "2026-10-01", { receivedLocationId: "L1" })];
  const r1 = inv({ purchaseOrders: [...base, pOrd("PO-2", 100, "2026-11-02", { status: "sent", receivedLocationId: "L2" })],
    movements: [mv("manual_in", 100, "2026-11-02T03:00:00Z", { locationId: "L2" })] }, "2026-11-30");
  assert.deepEqual(byLoc(r1), { "ロジ": 200, "沖縄": 100 }); assert.equal(r1.movedIn, 0);
  // 【中】2 入荷の記録が締め日の後（到着日 10/30）でも、締め日前の手動入庫とペアなら移動扱いにしない
  const r2 = inv({ purchaseOrders: [...base, pOrd("PO-3", 100, "2026-10-30", { receivedLocationId: "L2" })],
    movements: [mv("manual_in", 100, "2026-10-30T03:00:00Z", { locationId: "L2" }), mv("po_received", 100, "2026-11-01T03:00:00Z", { locationId: "L2", refNo: "PO-3" })] });
  assert.deepEqual(byLoc(r2), { "ロジ": 200, "沖縄": 100 });
  // 【中】3 大阪南へ手動入庫40 → 同じ日に同じ場所で −40 で取り消した → 何も動かない
  const r3 = inv({ purchaseOrders: base, movements: [mv("manual_in", 40, "2026-11-06T03:00:00Z", { locationId: "L5" }),
    mv("manual_out", -40, "2026-11-06T04:00:00Z", { locationId: "L5" })] }, "2026-11-30");
  assert.deepEqual(byLoc(r3), { "ロジ": 200 }); assert.equal(r3.movedIn, 0);
  // 発注番号を書いた取消は、別の手動入庫の取消には使わない
  const r4 = inv({ purchaseOrders: base, movements: [mv("manual_in", 40, "2026-11-06T03:00:00Z", { locationId: "L5" }),
    mv("manual_adjust", -40, "2026-11-07T04:00:00Z", { locationId: "L5", refNo: "PO-2026-0099 の取消" })] }, "2026-11-30");
  assert.deepEqual(byLoc(r4), { "ロジ": 160, "大阪南": 40 });
  // 再レビュー【軽微】2: 入荷登録まで済んだ発注（po_received あり）のあとの同じ台数の手動入庫は、本当の移動として数える
  const r5 = inv({ purchaseOrders: [...base, pOrd("PO-4", 100, "2026-11-02", { receivedLocationId: "L2" })],
    movements: [mv("po_received", 100, "2026-11-02T03:00:00Z", { locationId: "L2", refNo: "PO-4" }), mv("manual_in", 100, "2026-11-20T03:00:00Z", { locationId: "L2" })] }, "2026-11-30");
  assert.deepEqual(byLoc(r5), { "ロジ": 100, "沖縄": 200 });
  // 再レビュー【軽微】1: 記録の並び順（新しい順）で取消の当たる先が変わらない
  const ms6 = [mv("manual_out", -40, "2026-11-11T03:00:00Z", { locationId: "L5" }), mv("manual_in", 40, "2026-11-10T03:00:00Z", { locationId: "L5" }),
    mv("manual_in", 40, "2026-11-01T03:00:00Z", { locationId: "L5" })];
  assert.equal(byLoc(inv({ purchaseOrders: base, movements: ms6 }, "2026-11-30"))["大阪南"], 40);
  assert.equal(byLoc(inv({ purchaseOrders: base, movements: [...ms6].reverse() }, "2026-11-30"))["大阪南"], 40);
});
t("⑤ 二重入庫（独立レビュー【中】4）: 発注番号を書いた取消は、その発注のペアにしか使わない（横取りしない）", () => {
  const ms = [
    mv("manual_in", 50, "2026-11-01T00:00:00Z"), mv("po_received", 50, "2026-11-02T00:00:00Z", { refNo: "PO-A" }),   // 取消なし
    mv("manual_in", 50, "2026-11-03T00:00:00Z"), mv("po_received", 50, "2026-11-04T00:00:00Z", { refNo: "PO-B" }),
    mv("manual_adjust", -50, "2026-11-05T00:00:00Z", { refNo: "PO-B の二重入庫の取消" }),
  ];
  assert.deepEqual(duplicateReceiptsOf(ms, { cutoff: "2026-11-30" }).map((x) => x.poNumber), ["PO-A"]);
  // 締め日を渡さなければ、いまの記録全体で見る
  assert.deepEqual(duplicateReceiptsOf(ms).map((x) => x.poNumber), ["PO-A"]);
});
t("⑤ 在庫（独立レビュー【軽微】5・7）: 下書きの直送出荷では直送にしない・依頼済のまま出荷日が締め日までの出荷は数えず並べる", () => {
  const p = pOrd("PO-X", 10, "2026-10-01");
  assert.equal(isDirectPO(p, directPoIndexOf([{ fulfillment: "direct", poNumber: "PO-X", status: "draft" }])), false);
  assert.equal(isDirectPO(p, directPoIndexOf([{ fulfillment: "direct", poNumber: "PO-X", status: "shipped" }])), true);
  const r = inv({ purchaseOrders: [{ ...p, receivedLocationId: "L1" }], shipments: [out("SH-R", 2, "2026-09-02", { status: "requested" }), out("SH-R2", 2, "2026-11-02", { status: "requested" })] });
  assert.equal(r.total, 10);
  assert.deepEqual(r.pendingShipments, [{ soNumber: "SH-R", shipDate: "2026-09-02", qty: 2 }]);
});
t("⑤ 在庫: 入荷登録前でも届いた日で数える（未着品には出さない）・出荷日の無い出荷は数えず並べる", () => {
  const p = pOrd("PO-A", 100, "2026-10-30", { status: "sent", receivedLocationId: "L1" });
  const r = inv({ purchaseOrders: [p], shipments: [out("SH-N", 3, "", { originLocationId: "L1" })] });
  assert.equal(r.total, 100);
  assert.deepEqual(r.arrivedUnregistered, [{ poNumber: "PO-A", arrivedDate: "2026-10-30", qty: 100 }]);
  assert.deepEqual(r.undatedShipments, ["SH-N"]);
  assert.equal(openOrdersOf([p], P).count, 0);
  // 出荷日が無くても shippedAt があればその日
  assert.equal(inv({ purchaseOrders: [p], shipments: [out("SH-S", 3, "", { originLocationId: "L1", shippedAt: { _ts: "2026-10-31T14:00:00Z" } })] }).total, 97);
  assert.match(buildReport({ purchaseOrders: [p], locations: LOCS }, { cutoff: "2026-10-31" }).summary[3].note, /入荷登録前だが届いた日で数えた 1件/);
});
t("⑤ 在庫: 仕入単価は締め日までに届いた発注のうち、いちばん新しく届いた発注の単価・単価が無い品目は金額なし", () => {
  const pos = [{ poNumber: "PO-1", status: "received", orderDate: "2026-05-01", receivedAt: ts("2026-05-03T01:00:00Z"), items: [{ sku: "a", qty: 1, unitPrice: 7000 }] },
    { poNumber: "PO-2", status: "received", orderDate: "2026-09-01", arrivedDate: "2026-10-10", items: [{ sku: "a", qty: 1, unitPrice: 7050 }] },
    { poNumber: "PO-5", status: "sent", orderDate: "2026-10-20", arrivedDate: "2026-11-02", items: [{ sku: "a", qty: 1, unitPrice: 8000 }] }, // 締め日後に着
    { poNumber: "PO-6", status: "sent", orderDate: "2026-10-25", items: [{ sku: "a", qty: 1, unitPrice: 8500 }] },                         // まだ届いていない
    { poNumber: "PO-3", status: "sent", orderDate: "2026-11-05", items: [{ sku: "a", qty: 1, unitPrice: 9999 }] },
    { poNumber: "PO-4", status: "draft", orderDate: "2026-10-20", arrivedDate: "2026-10-21", items: [{ sku: "a", qty: 1, unitPrice: 1 }] }];
  assert.deepEqual(unitCostsOf(pos, "2026-10-31"), { a: 7050 });
  assert.deepEqual(unitCostsOf(pos, "2026-09-30"), { a: 7000 });
  const r = inv({ purchaseOrders: [{ poNumber: "PO-Z", status: "received", orderDate: "2026-10-01", arrivedDate: "2026-10-02", items: [{ sku: "zzz", qty: 3, unitPrice: 0 }] }] });
  assert.equal(r.rows[0].amount, null); assert.deepEqual(r.missingCost, ["zzz"]);
  // 保管場所が1つも無い（既定が無い）ときは「保管場所未設定」の行
  const r2 = inventoryAt({ purchaseOrders: [pOrd("PO-1", 5, "2026-10-01")] }, { cutoff: "2026-10-31" });
  assert.deepEqual(byLoc(r2), { [UNSET_LOCATION]: 5 }); assert.equal(r2.unset, 5);
});
t("⑤ 参考の数え方（在庫の動きの記録だけ）: 到着日の補正・割り当て・移動中", () => {
  const m = mv("po_received", 100, "2026-10-31T21:39:30Z", { refNo: "PO-51" });
  assert.equal(movementYmd(m, { "PO-51": PO51 }), "2026-10-30");
  assert.equal(movementYmd(m, {}), "2026-11-01");
  assert.equal(inventoryFromMovementsAt([m], [PO51], { cutoff: "2026-10-31" }).total, 100);
  assert.equal(inventoryFromMovementsAt([m], [PO51], { cutoff: "2026-10-31", arrivalBasis: false }).total, 0);
  const ms = [mv("po_received", 200, "2026-08-05T09:00:00Z", { locationId: "", refNo: "" }), mv("location_assign", 150, "2026-09-12T05:00:00Z"),
    mv("transfer_out", -30, "2026-10-30T05:00:00Z", { refNo: "TR-1" })];
  const r = inventoryFromMovementsAt(ms, [], { cutoff: "2026-10-31", locations: LOCS });
  assert.equal(r.total, 200); assert.equal(r.unset, 50); assert.equal(r.transit, 30);
  assert.equal(inventoryFromMovementsAt([mv("manual_in", 5, "2026-10-01T00:00:00Z", { _practiceBy: "x" })], [], { cutoff: "2026-10-31" }).total, 0);
});

const po = (o) => ({ poNumber: "PO-X", status: "sent", orderDate: "2026-10-26", items: [{ sku: "cir415a-01", qty: 100, unitPrice: 7050 }], shippingFee: 0, ...o });
t("⑥ 未着品: 運送中（先方出荷 ≤ 締め日）と未出荷", () => {
  const r = openOrdersOf([
    po({ poNumber: "PO-50", supplierShipDate: "2026-10-29", arrivedDate: "2026-11-02", arrivalBasis: "実績", status: "received" }),
    po({ poNumber: "PO-54", orderDate: "2026-10-30", supplierShipDate: "2026-11-02", arrivedDate: "2026-11-04", items: [{ sku: "c", qty: 1, unitPrice: 3770 }], shippingFee: 900, dropship: true }),
    po({ poNumber: "PO-51", supplierShipDate: "2026-10-29", arrivedDate: "2026-10-30", status: "received" }), // 締め日までに届いて入荷登録済み
    po({ poNumber: "PO-99", orderDate: "2026-11-01" }),                                          // 締め日後の発注
    po({ poNumber: "PO-D", status: "draft" }),
    po({ poNumber: "PO-R", arrivedDate: "", receivedAt: ts("2026-10-31T10:00:00Z"), status: "received" }), // 到着日なし・入荷登録 10/31
    po({ poNumber: "PO-N", arrivedDate: "", supplierShipDate: "" }),                             // 何も無い＝未出荷
  ], P);
  assert.deepEqual(r.rows.map((x) => [x.poNumber, x.state]),
    [["PO-50", "先方出荷済み・運送中"], ["PO-N", "未出荷"], ["PO-54", "未出荷"]]);
  assert.equal(r.inTransit.count, 1); assert.equal(r.notShipped.count, 2);
  assert.equal(r.rows.find((x) => x.poNumber === "PO-54").amount, 4670);
});
t("⑦ 仕入: 日付は 到着日 → 入荷登録の日 → 発注日・品代と送料を分ける", () => {
  const r = purchasesOf([
    po({ poNumber: "A", arrivedDate: "2026-10-30", shippingFee: 1100 }),
    po({ poNumber: "B", arrivedDate: "", receivedAt: ts("2026-10-31T16:00:00Z") }),  // 入荷登録 11/1 JST → 期外
    po({ poNumber: "C", arrivedDate: "", orderDate: "2026-10-01" }),                  // 発注日で数える
    po({ poNumber: "D", arrivedDate: "2026-11-02" }),
    po({ poNumber: "E", status: "draft", arrivedDate: "2026-10-01" }),
  ], P);
  assert.deepEqual(r.rows.map((x) => [x.poNumber, x.date, x.dateBasis]), [["C", "2026-10-01", "発注日"], ["A", "2026-10-30", "到着日（区分なし）"]]);
  assert.equal(r.goods, 1410000); assert.equal(r.shippingFee, 1100);
});
t("⑧ 買掛金: 支払いの記録が無ければ未確認・あれば締め日までの支払いを差し引く", () => {
  const none = payablesOf([po({ arrivedDate: "2026-10-30" })], P);
  assert.equal(none.recorded, false); assert.equal(none.total, null); assert.equal(none.count, null);
  const some = payablesOf([
    po({ poNumber: "A", arrivedDate: "2026-10-30", supplierPaidDate: "2026-10-31", supplierPaidAmount: 705000 }),
    po({ poNumber: "B", arrivedDate: "2026-10-30", supplierPaidDate: "2026-11-05", supplierPaidAmount: 705000 }),
    po({ poNumber: "C", arrivedDate: "2026-11-02" }),
  ], P);
  assert.equal(some.recorded, true); assert.deepEqual(some.rows.map((x) => x.poNumber), ["B"]); assert.equal(some.total, 705000);
});
t("⑨ 返金・充当・締め日時点の過入金", () => {
  const r = refundsOf([
    ship({ soNumber: "a", status: "paid", payments: [{ amount: 33093, date: "2026-07-31" }], refunds: [{ amount: 93, date: "2026-08-01", method: "振込" }], invoicedAt: "2026-07-30" }),
    ship({ soNumber: "b", creditApplied: 500, creditFrom: [{ soNumber: "SH-1", amount: 500 }] }),
    ship({ soNumber: "c", status: "paid", payments: [{ amount: 34000, date: "2026-10-28" }], refunds: [{ amount: 1000, date: "2026-11-03" }] }),
  ], P);
  assert.deepEqual(r.refunds.map((x) => [x.soNumber, x.amount, x.inPeriod]), [["a", 93, true]]);
  assert.deepEqual(r.credits.map((x) => [x.soNumber, x.amount, x.from]), [["b", 500, "SH-1"]]);
  assert.deepEqual(r.overpaid.map((x) => [x.soNumber, x.amount]), [["c", 1000]]);
});
t("⑨ 充当: 充当元の過入金は、締め日までに他の請求へ回した分（overpayUsed・creditFrom）を除く＝二重に出さない", () => {
  const src = ship({ _id: "S1", soNumber: "SRC", status: "paid", payments: [{ amount: 40000, date: "2026-10-10" }], invoicedAt: "2026-10-05", overpayUsed: 7000 });
  const tgt = ship({ _id: "T1", soNumber: "TGT", invoicedAt: "2026-10-20", creditApplied: 7000,
    creditFrom: [{ shipmentId: "S1", soNumber: "SRC", amount: 7000, date: "2026-10-25" }] });
  const r = refundsOf([src, tgt], P);
  assert.deepEqual(r.overpaid, []);                                   // 7,000 の過入金は充当済み
  assert.deepEqual(r.credits.map((x) => [x.soNumber, x.date, x.amount, x.from]), [["TGT", "2026-10-25", 7000, "SRC"]]);
  assert.equal(receivablesOf([src, tgt], P).total, 26000);            // 充当先は 33,000 − 7,000
  // overpayUsed だけ（creditFrom が見つからない古い記録）も充当済みとして扱う
  assert.deepEqual(refundsOf([src], P).overpaid, []);
  // 充当していなければ過入金として出る
  assert.deepEqual(refundsOf([{ ...src, overpayUsed: 0 }], P).overpaid.map((x) => x.amount), [7000]);
});
t("⑨ 充当: 締め日後の充当は、締め日時点の未収金からも過入金からも引かない", () => {
  const src = ship({ _id: "S1", soNumber: "SRC", status: "paid", payments: [{ amount: 40000, date: "2026-10-10" }], invoicedAt: "2026-10-05", overpayUsed: 7000 });
  const tgt = ship({ _id: "T1", soNumber: "TGT", invoicedAt: "2026-10-20", creditApplied: 7000,
    creditFrom: [{ shipmentId: "S1", soNumber: "SRC", amount: 7000, date: "2026-11-05" }] });
  const rc = receivablesOf([src, tgt], P);
  assert.equal(rc.total, 33000);                                      // 締め日時点ではまだ充当していない
  const r = refundsOf([src, tgt], P);
  assert.deepEqual(r.overpaid.map((x) => [x.soNumber, x.amount]), [["SRC", 7000]]);
  assert.deepEqual(r.credits, []);
  // 11/5 締めなら充当済み
  assert.equal(receivablesOf([src, tgt], { cutoff: "2026-11-05" }).total, 26000);
  assert.deepEqual(refundsOf([src, tgt], { start: "2025-11-06", cutoff: "2026-11-05" }).overpaid, []);
  // date の無い古い充当は充当先の請求日で数える／内訳の無い creditApplied も請求日で数える
  assert.equal(settlementAt({ ...tgt, creditFrom: [{ soNumber: "SRC", amount: 7000 }] }, "2026-10-31").credit, 7000);
  assert.equal(settlementAt({ ...tgt, creditFrom: [] }, "2026-10-19").credit, 0);
});
t("⑨ 日付不明: 日付の無い入金・請求日の無い入金済は、黙って未収金・未請求に出さず注記へ", () => {
  const legacy = ship({ soNumber: "OLD", status: "paid", paymentAmount: 33000, paidAt: "" });
  const noRec = ship({ soNumber: "NOREC", status: "invoiced", payments: [{ amount: 10000 }] });
  const rc = receivablesOf([legacy, noRec, ship({ soNumber: "OK" })], P);
  assert.deepEqual(rc.rows.map((x) => x.soNumber), ["OK"]);
  assert.deepEqual(rc.undated, ["NOREC", "OLD"]);
  const ub = unbilledOf([ship({ soNumber: "PAIDNOINV", status: "paid", invoicedAt: "" }), ship({ soNumber: "SH", status: "shipped", invoicedAt: "" })], P);
  assert.deepEqual(ub.rows.map((x) => x.soNumber), ["SH"]);
  assert.deepEqual(ub.paidNoInvoice, ["PAIDNOINV"]);
  const rep = buildReport({ shipments: [legacy, ship({ soNumber: "PAIDNOINV", status: "paid", invoicedAt: "", paidAt: "2026-10-01" })] }, { cutoff: "2026-10-31" });
  assert.match(rep.summary[1].note, /日付不明で除いた 1件（OLD）/);
  assert.match(rep.summary[2].note, /請求日が空で除いた 1件（PAIDNOINV）/);
});
t("⑥ 未着品: 到着日 ≤ 締め日の発注は入荷登録前でも出さない（在庫に数える）・直送は出荷が指していれば直送の印", () => {
  const r = openOrdersOf([
    po({ poNumber: "PO-A", supplierShipDate: "2026-10-28", arrivedDate: "2026-10-30", status: "sent" }),
    po({ poNumber: "PO-B", supplierShipDate: "2026-10-28", arrivedDate: "2026-10-30", status: "sent", dropship: true }),
    po({ poNumber: "PO-C", supplierShipDate: "2026-10-28", arrivedDate: "2026-10-30", status: "received" }),
    po({ poNumber: "PO-E", supplierShipDate: "2026-10-30", arrivedDate: "2026-11-04", status: "sent" }),
  ], { ...P, shipments: [{ soNumber: "SH-E", fulfillment: "direct", poNumber: "PO-E", status: "shipped" }] });
  assert.deepEqual(r.rows.map((x) => [x.poNumber, x.state, x.dropship]), [["PO-E", "先方出荷済み・運送中", true]]);
  const rep = buildReport({ purchaseOrders: [po({ poNumber: "PO-A", arrivedDate: "2026-10-30", status: "sent" })] }, { cutoff: "2026-10-31" });
  assert.doesNotMatch(rep.summary[4].note, /入荷登録前/);
});
t("⑨ 要約の8番: 件数と金額の対象をそろえる（返金＋充当＋過入金）", () => {
  const rep = buildReport({ shipments: [
    ship({ soNumber: "a", status: "paid", payments: [{ amount: 33093, date: "2026-10-01" }], refunds: [{ amount: 93, date: "2026-10-02" }] }),
    ship({ soNumber: "c", status: "paid", payments: [{ amount: 34000, date: "2026-10-28" }] }),
  ] }, { cutoff: "2026-10-31" });
  assert.equal(rep.summary[7].count, 2); assert.equal(rep.summary[7].amount, 93 + 1000);
});
t("⑨ CSV: BOM・引用符・改行・ファイル名に締め日", () => {
  const csv = toCsv([{ a: 'x,"y"', b: 1 }], [["見出しA", (r) => r.a], ["B", (r) => r.b]]);
  assert.ok(csv.startsWith("﻿見出しA,B\r\n"));
  assert.ok(csv.includes('"x,""y""",1'));
  const rep = buildReport({ shipments: [ship({})], purchaseOrders: [PO51], movements: [], locations: LOCS }, { cutoff: "2026-10-31" });
  const files = reportCsvFiles(rep);
  assert.deepEqual(files.map((f) => f.key), ["sales", "receivables", "unbilled", "inventory", "openOrders", "purchases", "refunds"]);
  for (const f of files) { assert.ok(f.filename.startsWith("経理報告_20261031_")); assert.ok(f.csv.startsWith("﻿")); }
  assert.equal(rep.summary.length, 8);
  assert.equal(rep.summary[6].amount, null); // 買掛金は未確認
});

t("⑪ PDF: すべての表が列幅固定（合計 100%）で A4 縦の本文幅（186mm）に収まる作り", () => {
  for (const [k, cols] of Object.entries(PDF_TABLES)) assert.equal(cols.reduce((a, c) => a + c[1], 0), 100, `${k} の列幅の合計`);
  const rep = buildReport({ shipments: [ship({ company: "とても長い名前".repeat(20) })], purchaseOrders: [PO51], movements: [], locations: LOCS }, { cutoff: "2026-10-31" });
  const html = accountingPdfHtml(rep, "2026-11-24 12:00");
  assert.match(html, /^<div style="box-sizing:border-box;width:186mm;/);
  const tables = html.match(/<table /g).length;
  assert.equal((html.match(/table-layout:fixed/g) || []).length, tables);
  assert.equal((html.match(/<colgroup>/g) || []).length, tables);
  assert.ok(html.includes("1. 売上の明細") && html.includes("うち消費税"));
  const opt = ACCOUNTING_PDF_OPTIONS("2026-10-31");
  assert.deepEqual(opt.jsPDF, { unit: "mm", format: "a4", orientation: "portrait" });
  assert.equal(210 - opt.margin[1] - opt.margin[3] >= 186, true);
  assert.equal(opt.filename, "経理報告_20261031.pdf");
});
t("⑫ CSV一式の ZIP: 7本が日本語のファイル名のまま入り、壊れておらず中身が一致する", () => {
  const rep = buildReport({ shipments: [ship({})], purchaseOrders: [PO51], movements: [], locations: LOCS }, { cutoff: "2026-10-31" });
  const files = reportCsvFiles(rep);
  const zip = zipStore(files.map((f) => ({ name: f.filename, data: f.csv })), new Date(2026, 10, 24, 12, 0, 0));
  assert.equal(crc32(new TextEncoder().encode("123456789")), 0xcbf43926);
  const dir = mkdtempSync(join(tmpdir(), "acct-zip-"));
  try {
    const zp = join(dir, "a.zip");
    writeFileSync(zp, zip);
    const test = execFileSync("unzip", ["-t", zp], { encoding: "utf8" });
    assert.match(test, /No errors detected/);
    // 名前と中身は Python の zipfile で読む（UTF-8 の印〔bit 11〕を見る。Windows のエクスプローラー・Mac の Finder と同じ読み方。
    // macOS 付属の unzip コマンドはこの印を見ないので、日本語名の展開には使わない）
    const py = "import sys,json,zipfile;z=zipfile.ZipFile(sys.argv[1]);assert z.testzip() is None;print(json.dumps({n:z.read(n).decode('utf-8') for n in z.namelist()}))";
    const got = JSON.parse(execFileSync("python3", ["-c", py, zp], { encoding: "utf8" }));
    assert.deepEqual(Object.keys(got), files.map((f) => f.filename));
    for (const f of files) assert.equal(got[f.filename], f.csv);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});
t("⑫ 画面: 「CSVをすべて保存」は ZIP 1本・項目ごとの CSV ボタンは1本ずつ", () => {
  const js = readFileSync(new URL("../admin/js/accounting.js", import.meta.url), "utf8");
  assert.match(js, /zipStore\(files\.map/);
  assert.match(js, /CSV一式\.zip/);
  assert.ok(!/setTimeout\(\(\) => saveFile/.test(js), "連続ダウンロードをしない");
  assert.match(js, /accountingPdfHtml\(rep/);
});

// ⑩ 配線
const read = (p) => readFileSync(new URL(`../${p}`, import.meta.url), "utf8");
t("⑩ ナビに「経理報告」（管理者だけ）・画面は管理者だけ・CDN を新たに足さない", () => {
  const nav = read("admin/js/sidebar.js");
  assert.ok(nav.includes('"/accounting.html"') && nav.includes("経理報告"));
  assert.match(nav, /adminOnly/);
  const html = read("admin/accounting.html");
  const js = read("admin/js/accounting.js");
  assert.match(js, /gateRole\([^)]*adminOnly:\s*true/);
  assert.ok(html.includes("/js/vendor/html2pdf.bundle.min.js"));
  const ext = [...html.matchAll(/<script[^>]+src="(https?:[^"]+)"/g)].map((m) => m[1]);
  assert.deepEqual(ext, []);
  assert.ok(js.includes("/js/accounting-rules.js"));
  assert.ok(!/addDoc|updateDoc|setDoc|deleteDoc|runTransaction|writeBatch/.test(js), "経理報告の画面は読むだけ");
});
t("⑩ supply.js: 到着日の表示・管理者だけの修正（在庫・状態は動かさない）・入荷登録で届いた日を保存", () => {
  const js = read("admin/js/supply.js");
  const html = read("admin/supply.html");
  assert.ok(html.includes('id="receiveArrivedDate"'));
  assert.ok(html.includes('id="arrivalModal"'));
  const recv = js.slice(js.indexOf("async function doReceive"), js.indexOf("// ===== 保管場所間の移動"));
  assert.match(recv, /arrivedDate/); assert.match(recv, /arrivalBasis:\s*"実績"/);
  const save = js.slice(js.indexOf("async function saveArrival"), js.indexOf("// ===== 到着日の修正ここまで"));
  assert.ok(save.length > 0);
  assert.match(save, /arrivalRecordedAt:\s*serverTimestamp\(\)/);
  assert.match(save, /arrivalRecordedBy/);
  assert.ok(!/stockPatch|inventoryMovements|status\s*:/.test(save), "到着日の修正は在庫・状態を動かさない");
  assert.match(save, /isAdminUser/);
  assert.match(save, /arrivalBasis==="実績" && arrivedDate > today\(\)/, "到着日の修正でも未来の日付を「実績」にできない");
});

console.log(`合計: ${n}/${n} 合格（accounting-rules）`);
