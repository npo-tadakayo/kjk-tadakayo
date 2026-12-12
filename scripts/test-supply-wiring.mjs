// 供給管理の画面の判定（admin/js/supply-rules.js）と、部品（ship-dup.js・bank-match.js）とのつなぎのテスト。
// node scripts/test-supply-wiring.mjs
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { findDuplicateDrafts, stockAdvice } from "../admin/js/ship-dup.js";
import { decodeBankFile, parseCsv, mapRows, hashRows, buildCandidates, autoSelect } from "../admin/js/bank-match.js";
import {
  dupView, filterDupOnly, othersToCancel, stockAdviceShown, guessMapping, toMapRowsMapping,
  initialSelection, groupByShipment, bankPaymentOf, bankTxnDocOf, remainOf, applyBankPayments,
  payConfirmText, aliasLearnings, invoicePatchOf, paymentRemovalOf,
  dueDateOf, invoiceDueOf, askInvoicedAfterMail, mailedInvoiceDatesOf, accountingReportDestOf,
  printInvoiceShipOf, invoiceIssueDefaultOf, markInvoicedPlanOf, NOT_SHIPPED_MSG, shipDestLabelOf,
  ACCOUNTING_MONTHLY_NOTE, accountingReportLineOf, showAccountingReportButton,
} from "../admin/js/supply-rules.js";
import { fillInvoiceReportText, billToForReportOf, paymentDueText } from "../admin/js/invoice-doc.js";

let n = 0;
const t = async (name, fn) => {
  try { await fn(); n++; } catch (e) { console.error(`NG ${name}`); throw e; }
};
const fixture = (f) => readFileSync(fileURLToPath(new URL(`./fixtures/${f}`, import.meta.url)));

// ===== 下書きの重複 =====
const S = (id, caseId, status, soNumber, o = {}) => ({ _id: id, caseId, status, soNumber, ...o });
const ships = [
  S("a1", "C1", "draft", "SH-2026-0256"), S("a2", "C1", "draft", "SH-2026-0255"), S("a3", "C1", "requested", "SH-2026-0257"),
  S("b1", "C2", "draft", "SH-2026-0300"), S("b2", "C2", "shipped", "SH-2026-0301"),
  S("x1", "C9", "draft", "SH-2026-0900"),
];

await t("重複の行の印・件数・残す候補", () => {
  const v = dupView(findDuplicateDrafts(ships, { C1: "a3", C2: "b1" }));
  assert.equal(v.count, 3);
  assert.deepEqual([...v.ids].sort(), ["a1", "a2", "a3"]);
  assert.equal(v.byShip.get("a1").keepId, "a3");
  assert.equal(v.byShip.get("a1").group.length, 3);
  assert.equal(v.byShip.has("b1"), false); // 発送済とは重複にしない
  // 案件が別の出荷を指していれば残す候補は無し（人が選ぶ）
  assert.equal(dupView(findDuplicateDrafts(ships, { C1: "zz" })).byShip.get("a1").keepId, null);
  // Map でも渡せる
  assert.equal(dupView(findDuplicateDrafts(ships, new Map([["C1", "a2"]]))).byShip.get("a3").keepId, "a2");
  assert.equal(dupView([]).count, 0);
});

await t("重複だけに絞る（押していなければそのまま）", () => {
  const v = dupView(findDuplicateDrafts(ships, {}));
  assert.equal(filterDupOnly(ships, v, false), ships);
  assert.deepEqual(filterDupOnly(ships, v, true).map((s) => s._id), ["a1", "a2", "a3"]);
});

await t("こちらを残す → ほかの下書き・依頼済を出荷番号の順に1件ずつ", () => {
  const v = dupView(findDuplicateDrafts(ships, { C1: "a3" }));
  assert.deepEqual(othersToCancel(v, "a3").map((s) => s._id), ["a2", "a1"]); // 0255, 0256
  assert.deepEqual(othersToCancel(v, "a2").map((s) => s._id), ["a1", "a3"]);
  assert.deepEqual(othersToCancel(v, "nope"), []);
});

await t("在庫の目安は下書き・依頼済の自社在庫の出荷だけ", () => {
  assert.equal(stockAdviceShown({ status: "draft" }), true);
  assert.equal(stockAdviceShown({ status: "requested", fulfillment: "warehouse" }), true);
  assert.equal(stockAdviceShown({ status: "draft", fulfillment: "direct" }), false); // 直送
  assert.equal(stockAdviceShown({ status: "shipped" }), false);
  assert.equal(stockAdviceShown({}), false); // 状態なし＝発送済扱い
  const products = [{ id: "bt", name: "BT", stockByLocation: { L1: 3, L2: 0 } }];
  const locations = [{ _id: "L1", name: "滋賀" }, { _id: "L2", name: "東京" }];
  assert.equal(stockAdvice([{ sku: "bt", qty: 2 }], products, locations).text, "在庫: 滋賀 3/2台 ✓・東京 0/2台");
});

// ===== 列の割り当て =====
await t("見出しから列を推し量る（UTF-8 の見本・入金と出金が別の列）", () => {
  const { text, encoding } = decodeBankFile(fixture("bank-sample-utf8.csv"));
  assert.equal(encoding, "utf-8");
  const rows = parseCsv(text).filter((r) => r.some((c) => String(c || "").trim() !== ""));
  const g = guessMapping(rows);
  assert.deepEqual(g, { skip: 1, mode: "split", date: 0, payer: 1, deposit: 3, withdrawal: 2, balance: 4 });
  const m = toMapRowsMapping({ ...g, amount: "" });
  assert.ok(m.mapping);
  const r = mapRows(rows, m.mapping);
  assert.equal(r.rows.length, 4);           // 入金4行
  assert.equal(r.skipped.length, 1);        // 出金1行
  assert.equal(r.skipped[0].reason, "出金");
  assert.equal(r.rows[0].amount, 22000);
  assert.equal(r.rows[0].balance, 1022000);
  assert.equal(r.rows[2].code, "0013");     // 名義の先頭の振込人コード
  assert.equal(r.rows[0].code, "0012");     // 「振込 0012…」は先頭の「振込」を読み飛ばして拾う（2026-10-21）
});

await t("Shift_JIS の見本（和暦の日付）", () => {
  const { text, encoding } = decodeBankFile(fixture("bank-sample-sjis.csv"));
  assert.equal(encoding, "shift_jis");
  const rows = parseCsv(text).filter((r) => r.some((c) => String(c || "").trim() !== ""));
  assert.equal(rows[0][0], "お取引日");
  const g = guessMapping(rows);
  assert.deepEqual(g, { skip: 1, mode: "split", date: 0, payer: 1, deposit: 2, withdrawal: 3, balance: 4 });
  const r = mapRows(rows, toMapRowsMapping(g).mapping);
  assert.equal(r.rows.length, 2);
  assert.equal(r.rows[0].date, "2026-10-07");
  assert.equal(r.rows[0].code, "0012");
  assert.equal(r.rows[0].payerNorm, "0012テストカイゴジギヨウシヨ");
});

await t("見出しが無ければ空の割り当て・1列の形", () => {
  assert.deepEqual(guessMapping([["2026/10/01", "1000", "ﾃｽﾄ"]]), { skip: 0, mode: "split" });
  assert.deepEqual(guessMapping([["日付", "金額", "名義"]]), { skip: 1, mode: "single", date: 0, payer: 2, amount: 1 });
  assert.deepEqual(toMapRowsMapping({ skip: "1", mode: "single", date: "0", amount: "1", payer: "2", balance: "" }).mapping,
    { skip: 1, date: 0, payer: 2, amount: 1 });
  assert.equal(toMapRowsMapping({ mode: "split", date: "", payer: "1", deposit: "2" }).error, "日付の列を選んでください");
  assert.equal(toMapRowsMapping({ mode: "split", date: "0", payer: "", deposit: "2" }).error, "名義の列を選んでください");
  assert.equal(toMapRowsMapping({ mode: "split", date: "0", payer: "1", deposit: "" }).error, "入金の列を選んでください");
  assert.equal(toMapRowsMapping({ mode: "single", date: "0", payer: "1", amount: "" }).error, "入金額の列を選んでください");
});

// ===== 照合 → 選択 → 記録 =====
// 事業所向け（税込）: 11,000×2 = 22,000
const sh = (id, soNumber, o = {}) => ({ _id: id, soNumber, status: "invoiced", shipType: "direct", company: `法人${id}`,
  items: [{ sku: "bt", qty: 2, unitPrice: 11000 }], shippingFee: 0, ...o });
const openShips = [sh("s12", "SH-2026-0012"), sh("s13", "SH-2026-0013", { items: [{ sku: "bt", qty: 3, unitPrice: 10000 }] })];

await t("最初の選択は autoSelect だけ・取込済みは除く", async () => {
  const { text } = decodeBankFile(fixture("bank-sample-sjis.csv"));
  const rows = parseCsv(text).filter((r) => r.some((c) => String(c || "").trim() !== ""));
  const hashed = await hashRows(mapRows(rows, toMapRowsMapping(guessMapping(rows)).mapping).rows);
  const matched = buildCandidates(hashed, openShips);
  const auto = autoSelect(matched);
  assert.deepEqual(auto, [{ rowIndex: 1, shipmentId: "s12" }]);
  const sel = initialSelection(auto, hashed, new Set());
  assert.deepEqual([...sel], [[1, "s12"]]);
  // 二度目の取り込み（bankTxns にある）は選ばない
  assert.equal(initialSelection(auto, hashed, new Set([hashed[0].hash])).size, 0);
});

await t("出荷ごとにまとめる（2回に分けた振込・取込済みは除く）", () => {
  const rows = [
    { index: 3, date: "2026-10-09", amount: 10000, hash: "h3" },
    { index: 1, date: "2026-10-07", amount: 12000, hash: "h1" },
    { index: 2, date: "2026-10-08", amount: 30000, hash: "h2" },
    { index: 4, date: "2026-10-10", amount: 500, hash: "h4" },
  ];
  const sel = new Map([[3, "s12"], [1, "s12"], [2, "s13"], [4, "s13"]]);
  const g = groupByShipment(sel, rows, new Set(["h4"]));
  assert.equal(g.length, 2);
  assert.equal(g[0].shipmentId, "s12");
  assert.deepEqual(g[0].rows.map((r) => r.index), [1, 3]); // 日付順
  assert.equal(g[0].amount, 22000);
  assert.equal(g[1].amount, 30000);                         // 取込済み h4 は足さない
  assert.deepEqual(groupByShipment(new Map([[9, "s12"], [1, ""]]), rows, new Set()), []);
});

await t("入金レコード・bankTxns の形（CSV の他の列は残さない）", () => {
  const row = { index: 1, date: "2026-10-07", amount: 22000, payer: "0012ﾃｽﾄ", payerNorm: "0012テスト", code: "0012", balance: 1088300, hash: "abc" };
  assert.deepEqual(bankPaymentOf(row, { recordedBy: "担当A", recordedAt: "2026-10-21T00:00:00.000Z" }), {
    amount: 22000, date: "2026-10-07", note: "銀行明細取込", recordedBy: "担当A", recordedAt: "2026-10-21T00:00:00.000Z",
    source: "bank_csv", bankTxnId: "abc",
  });
  // 別の振込として記録したとき（取込済みの可能性を人が確かめた）は、書いたIDを入金に残す（取り消しで正しい記録を消すため）
  assert.equal(bankPaymentOf(row, { recordedBy: "担当A", recordedAt: "x" }, "abc-2").bankTxnId, "abc-2");
  assert.deepEqual(bankTxnDocOf(row, sh("s12", "SH-2026-0012"), "担当A"), {
    date: "2026-10-07", amount: 22000, payerNorm: "0012テスト", shipmentId: "s12", soNumber: "SH-2026-0012", confirmedBy: "担当A",
  });
});

const pay = (amount, date = "2026-10-07") => ({ amount, date, note: "銀行明細取込", source: "bank_csv", bankTxnId: "h" });

await t("残額の再計算と状態（savePayments と同じ規則）", () => {
  // ちょうど → 入金済
  let r = applyBankPayments(sh("s12", "SH-2026-0012"), [pay(22000)]);
  assert.equal(r.remainBefore, 22000);
  assert.equal(r.remainAfter, 0);
  assert.equal(r.patch.status, "paid");
  assert.equal(r.patch.paidAt, "2026-10-07");
  assert.equal(r.patch.paymentAmount, 22000);
  assert.equal(r.patch.refundAmount, 0);
  assert.equal(r.patch.payments.length, 1);
  // 一部 → 請求済のまま・paidAt は空
  r = applyBankPayments(sh("s12", "SH-2026-0012"), [pay(10000)]);
  assert.equal(r.patch.status, "invoiced");
  assert.equal(r.patch.paidAt, "");
  assert.equal(r.remainAfter, 12000);
  // 既存の入金・返金・過入金の充当を含めて計算し直す
  const cur = sh("s12", "SH-2026-0012", { payments: [{ amount: 10000, date: "2026-10-01" }], refunds: [{ amount: 1000 }], creditApplied: 2000 });
  assert.equal(remainOf(cur), 22000 - 2000 - 9000);
  r = applyBankPayments(cur, [pay(11000, "2026-10-09")]);
  assert.equal(r.patch.status, "paid");
  assert.equal(r.patch.paymentAmount, 20000);   // 純額
  assert.equal(r.patch.refundAmount, 1000);
  assert.equal(r.patch.payments.length, 2);
  assert.equal(r.patch.paidAt, "2026-10-09");
  // 過入金
  r = applyBankPayments(sh("s12", "SH-2026-0012"), [pay(25000)]);
  assert.equal(r.patch.status, "paid");
  assert.equal(r.overpay, 3000);
  // 旧形式（paymentAmount だけ）は1件の履歴として残す
  r = applyBankPayments(sh("s12", "SH-2026-0012", { paymentAmount: 2000, paidAt: "2026-09-30" }), [pay(20000)]);
  assert.equal(r.patch.payments.length, 2);
  assert.equal(r.patch.payments[0].note, "（旧形式の記録）");
  assert.equal(r.patch.status, "paid");
  // 発送済（未請求）は状態を変えない
  r = applyBankPayments(sh("s12", "SH-2026-0012", { status: "shipped" }), [pay(22000)]);
  assert.equal(r.patch.status, "shipped");
  assert.equal(r.patch.paidAt, "2026-10-07");
  // 入金済・キャンセル済には記録しない
  assert.throws(() => applyBankPayments(sh("s12", "SH-2026-0012", { status: "paid" }), [pay(1)]));
  assert.throws(() => applyBankPayments(sh("s12", "SH-2026-0012", { status: "canceled" }), [pay(1)]));
});

await t("確認の文（過入金は既存の文・一部入金・未請求）", () => {
  const s = sh("s12", "SH-2026-0012");
  assert.equal(payConfirmText(s, 22000), "");
  assert.match(payConfirmText(s, 25000), /残額 ¥22,000 を超える入金です（¥25,000）。\n差額 ¥3,000 は過入金として記録し、同じ請求先の次回の請求から差し引けます。/);
  assert.match(payConfirmText(s, 10000), /残額 ¥22,000 に満たない入金です（¥10,000）。\n残り ¥12,000 は未集金のまま/);
  assert.match(payConfirmText({ ...s, status: "shipped" }, 22000), /まだ請求済にしていない出荷/);
});

await t("名義の学習（正規化名義 → 請求先キー）", () => {
  const m = aliasLearnings([
    { shipment: sh("s12", "SH-2026-0012"), rows: [{ payerNorm: "テストカイゴ" }, { payerNorm: "テストカイゴ" }, { payerNorm: "" }] },
    { shipment: sh("s13", "SH-2026-0013", { company: "法人s12" }), rows: [{ payerNorm: "テストカイゴ" }] },
    { shipment: { shipType: "dropship", partnerEmail: "p@example.com" }, rows: [{ payerNorm: "サンプル" }] },
    { shipment: { shipType: "direct" }, rows: [{ payerNorm: "ナシ" }] }, // 請求先キーが空
  ]);
  assert.deepEqual([...m], [["テストカイゴ", ["法人s12"]], ["サンプル", ["p@example.com"]]]);
  // 学習した名義は次の照合で候補になる
  const c = buildCandidates([{ index: 1, date: "2026-10-21", amount: 1, payer: "ﾃｽﾄｶｲｺﾞ", payerNorm: "テストカイゴ", code: "" }],
    [sh("s12", "SH-2026-0012")], { aliases: Object.fromEntries(m) });
  assert.equal(c[0].candidates[0].aliasMatch, true);
});

// ===== 請求済にする・入金の取消（2026-10-21 レビュー指摘）=====
await t("請求前に全額入金した出荷は、請求済にしたとき入金済になる", () => {
  // 発送済のまま入金明細で全額記録 → 請求済にする（t.mjs の再現と同じ流れ）
  const s = sh("s12", "SH-2026-0012", { status: "shipped" });
  const after = { ...s, ...applyBankPayments(s, [pay(22000, "2026-10-07")]).patch };
  assert.equal(after.status, "shipped");
  const r = invoicePatchOf(after, { invoicedAt: "2026-10-21", dueDate: "2026-11-04", today: "2026-10-21" });
  assert.equal(r.paid, true);
  assert.deepEqual(r.patch, { status: "paid", invoicedAt: "2026-10-21", dueDate: "2026-11-04", paidAt: "2026-10-07" });
  assert.equal(remainOf({ ...after, ...r.patch }), 0);
  // 過入金でも入金済
  assert.equal(invoicePatchOf({ ...s, payments: [pay(30000)] }, { invoicedAt: "2026-10-21", today: "2026-10-21" }).patch.status, "paid");
  // 一部入金 → 今どおり請求済（paidAt は触らない）・dueDate が空なら書かない
  const p = invoicePatchOf({ ...s, payments: [pay(10000)] }, { invoicedAt: "2026-10-21", dueDate: "", today: "2026-10-21" });
  assert.equal(p.paid, false);
  assert.equal(p.remain, 12000);
  assert.deepEqual(p.patch, { status: "invoiced", invoicedAt: "2026-10-21" });
  // 入金なし → 請求済
  assert.equal(invoicePatchOf(s, { invoicedAt: "2026-10-21", today: "2026-10-21" }).patch.status, "invoiced");
  // 返金を差し引く（入金 22,000・返金 2,000 → 残 2,000 で請求済）
  assert.equal(invoicePatchOf({ ...s, payments: [pay(22000)], refunds: [{ amount: 2000 }] },
    { invoicedAt: "2026-10-21", today: "2026-10-21" }).patch.status, "invoiced");
  // 過入金の充当で残額 0 → 入金済。入金の日付が無ければ today
  const c = invoicePatchOf({ ...s, creditApplied: 22000 }, { invoicedAt: "2026-10-21", today: "2026-10-21" });
  assert.equal(c.patch.status, "paid");
  assert.equal(c.patch.paidAt, "2026-10-21");
  assert.equal(invoicePatchOf({ ...s, payments: [{ amount: 22000, date: "" }] }, { invoicedAt: "2026-10-21", today: "2026-10-22" }).patch.paidAt, "2026-10-22");
  // 旧形式（paymentAmount だけ）も読む
  assert.equal(invoicePatchOf({ ...s, paymentAmount: 22000, paidAt: "2026-10-01" }, { invoicedAt: "2026-10-21", today: "2026-10-21" }).patch.paidAt, "2026-10-01");
});

await t("入金明細から記録した入金を取り消すと bankTxns も消す対象になる", () => {
  const bank = { amount: 22000, date: "2026-10-07", note: "銀行明細取込", source: "bank_csv", bankTxnId: "hash-a", recordedAt: "x1" };
  const hand = { amount: 5000, date: "2026-10-08", note: "", recordedAt: "x2" };
  const s = sh("s12", "SH-2026-0012", { status: "paid", payments: [bank, hand], paidAt: "2026-10-08" });
  const r = paymentRemovalOf(s, { ...bank }, "2026-10-21");
  assert.equal(r.bankTxnId, "hash-a");
  assert.deepEqual(r.patch.payments, [hand]);
  assert.equal(r.patch.status, "invoiced");
  assert.equal(r.patch.paidAt, "");
  assert.equal(r.patch.paymentAmount, 5000);
  // 手入力の入金は bankTxns を触らない。残りで全額なら入金済のまま
  const r2 = paymentRemovalOf(s, { ...hand }, "2026-10-21");
  assert.equal(r2.bankTxnId, null);
  assert.equal(r2.patch.status, "paid");
  assert.equal(r2.patch.paidAt, "2026-10-07");
  // 発送済（未請求）の出荷は状態を変えない
  assert.equal(paymentRemovalOf({ ...s, status: "shipped" }, bank, "2026-10-21").patch.status, "shipped");
  // 最新の記録に無ければ止める（ほかの人が先に取り消した）
  assert.throws(() => paymentRemovalOf({ ...s, payments: [hand] }, bank, "2026-10-21"), /見つかりません/);
  // 旧形式の1件も取り消せる
  const old = { ...sh("s9", "SH-2026-0009"), paymentAmount: 22000, paidAt: "2026-09-01" };
  const r3 = paymentRemovalOf(old, { amount: 22000, date: "2026-09-01", note: "（旧形式の記録）" }, "2026-10-21");
  assert.deepEqual(r3.patch.payments, []);
  assert.equal(r3.patch.status, "invoiced");
});

await t("supply.js のつなぎ（請求済にする・入金の取消）", () => {
  const src = readFileSync(fileURLToPath(new URL("../admin/js/supply.js", import.meta.url)), "utf8");
  assert.match(src, /import \{[^}]*paymentRemovalOf[^}]*\} from "\/js\/supply-rules\.js"/);
  // 請求済にするは tx で最新を読んで invoicePatchOf の結果を書く（status:"invoiced" の決め打ちが残っていない）。
  // 2026-11-10 から書き込みは invoice-mark.js の markInvoiced（印刷画面のメール送付後と共通）
  assert.match(src, /import \{ markInvoiced \} from "\/js\/invoice-mark\.js"/);
  assert.match(src, /markInvoiced\(db, s\._id, \{ invoicedAt, dueDate, today: today\(\), requireShipped: true \}\)/);
  const mark = readFileSync(fileURLToPath(new URL("../admin/js/invoice-mark.js", import.meta.url)), "utf8");
  assert.match(mark, /markInvoicedPlanOf\(latest, \{ invoicedAt, dueDate, today, requireShipped \}\)/);
  assert.match(mark, /runTransaction\(db/);
  assert.doesNotMatch(src, /updateDoc\(doc\(db,"shipments",s\._id\),\{ status:"invoiced", invoicedAt/);
  // 入金の取消は同じ tx で bankTxns を消す
  const del = src.slice(src.indexOf("async function deletePayment"), src.indexOf("// ===== 過入金を次回の請求に充当する"));
  assert.match(del, /runTransaction\(db/);
  assert.match(del, /paymentRemovalOf\(/);
  assert.match(del, /if\(bankTxnId\) tx\.delete\(doc\(db,"bankTxns",bankTxnId\)\)/);
});

await t("取込済みの可能性: 自動では選ばないが、人が選べば記録の対象になる（Codex 指摘3の結線）", async () => {
  const src = readFileSync(new URL("../admin/js/bank-import.js", import.meta.url), "utf8");
  assert.match(src, /initialSelection\(autoSelect\(matched\), hashed, imported\)/);       // 自動選択からは除く
  assert.match(src, /groupByShipment\(selection, hashed, recordedNow\)/);                  // 人が選んだものは対象
  assert.match(src, /別の振込として記録しますか？/);
  assert.match(src, /bankTxnIdCandidates\(r\.hash\)/);
  assert.match(src, /bankPaymentOf\(r, \{ recordedBy: by, recordedAt \}, txnIds\[i\]\)/);
  assert.match(src, /tx\.set\(doc\(db, "bankTxns", txnIds\[i\]\)/);
  assert.ok(!/取込済み \$\{imported\.size\}/.test(src));
});

await t("閲覧のみ: 供給管理の操作ボタンをクラスで止める（E2E で発見）", async () => {
  const { VIEWER_LOCK_SELECTOR } = await import("../admin/js/supply-rules.js");
  const src = readFileSync(new URL("../admin/js/supply.js", import.meta.url), "utf8");
  // supply.js の行ボタン（class="btn … xxx" data-id）で、見るだけのもの以外はすべて止める対象に入っている
  const READ_ONLY = new Set(["mark-paid", "keep-dup-x"]);
  const classes = new Set([...src.matchAll(/class="btn btn-[a-z]+ ([a-z-]+)" data-(?:id|idx|sku)/g)].map((m) => m[1]));
  const missing = [...classes].filter((c) => !READ_ONLY.has(c) && !VIEWER_LOCK_SELECTOR.includes(`button.${c}`));
  assert.deepEqual(missing, [], `止める対象に無い操作ボタン: ${missing.join(",")}`);
  for (const c of ["request-ship", "mark-shipped", "cancel-ship", "keep-dup", "revert-draft"]) assert.ok(VIEWER_LOCK_SELECTOR.includes(`button.${c}`));
  assert.ok(VIEWER_LOCK_SELECTOR.includes("#newShipBtn"));
  assert.ok(!VIEWER_LOCK_SELECTOR.includes("mark-paid"));
  assert.match(src, /if\(viewerMode\) lockViewerButtons\(\);/);
});

// ===== 2026-10-24 送付方法「持ち出し」（倉庫メニュー §9.2・§9.3）の結線 =====
await t("持ち出し: 依頼・受け渡し・差し戻し表示が supply.js / supply.html につながっている", () => {
  const js = readFileSync(fileURLToPath(new URL("../admin/js/supply.js", import.meta.url)), "utf8");
  const html = readFileSync(fileURLToPath(new URL("../admin/supply.html", import.meta.url)), "utf8");
  // 依頼で保存する項目
  assert.match(js, /deliveryMode:"pickup", pickupByEmail:ans\.pickupByEmail, pickupByName:ans\.pickupByName, pickupDate:ans\.shipDate, \.\.\.noPostage \}/);
  // 依頼し直すときは前回の送付方法と持ち出す人から始める（2026-11-01 レビュー指摘）
  assert.match(js, /initialMode: isPickup\(s\) \? "pickup" : "ship", initialPickupBy: s\.pickupByEmail/);
  assert.match(js, /modeSel\.value = canPick && initialMode==="pickup" \? "pickup" : "ship";/);
  assert.match(js, /deliveryMode:"ship", \.\.\.letterPackPatch/);
  // 受け渡しは発送済と同じトランザクション（shipWithStock）で、受け渡しの記録を書き warehouseIssue を消す
  assert.match(js, /handedOverAt: serverTimestamp\(\), handedOverByEmail/);
  assert.match(js, /handedOverByName/);
  assert.match(js, /warehouseIssue: deleteField\(\), \/\/ 倉庫からの差し戻しは/);
  assert.match(js, /pickup \? "recordHandover"/);
  // 依頼の取り消しでも warehouseIssue を消す（持ち出しの項目は残す）
  const rev = js.slice(js.indexOf("async function revertToDraft"), js.indexOf("// ===== 出荷の送料"));
  assert.match(rev, /warehouseIssue: deleteField\(\)/);
  assert.ok(!/pickupBy/.test(rev));
  // 一覧の行
  assert.match(js, /倉庫から：\$\{esc\(ISSUE_REASONS\[wi\.reason\]/);
  assert.match(js, /持ち出し<\/span>/);
  assert.match(js, /shipStatusLabelOf\(s\)/);
  assert.match(js, /recordShippedLabel\(s\)/);
  assert.match(js, /markShippedLabel\(s\)/);
  // 確認ダイアログ
  for(const id of ["shipDoneMode", "shipDonePickupBy", "shipDoneLpWrap"]) assert.ok(html.includes(`id="${id}"`), id);
  assert.match(js, /持ち出す人を選んでください/);
  // 倉庫・スタッフ・管理者の有効な人だけを持ち出す人の候補にする
  // 持ち出す人の候補（有効なスタッフ・管理者・倉庫の人・自分→名前順）は人を選ぶ部品 people-pick.js の PICKUP（2026-12-13 2-4a）
  assert.match(js, /peopleChoices\(.*PURPOSE\.PICKUP/);
});

await t("倉庫ロール: role.js のゲート・サイドバー・練習モード・ユーザー管理", () => {
  const rd = (f) => readFileSync(fileURLToPath(new URL(`../admin/${f}`, import.meta.url)), "utf8");
  const role = rd("js/role.js"), side = rd("js/sidebar.js"), mode = rd("js/mode.js"), users = rd("js/users.js"), uh = rd("users.html");
  assert.match(role, /hasRole\(r, ROLE\.WAREHOUSE\)/); // 2026-12-12 2-1d: 判定の正本は role-rules.js
  assert.match(role, /location\.replace\("\/warehouse"\)/);
  // 倉庫のゲートは adminOnly の判定より前（倉庫の人が管理者専用画面で「権限なし」を見ないように）
  assert.ok(role.indexOf("hasRole(r, ROLE.WAREHOUSE)") > 0 && role.indexOf("hasRole(r, ROLE.WAREHOUSE)") < role.indexOf("opts.adminOnly && !isAdmin(r)"));
  assert.match(mode, /!isTrainee && !isWarehouse/);
  assert.match(side, /WAREHOUSE_GROUPS/);
  assert.match(side, /\["\/warehouse\.html", "ti-package", "倉庫"\]/);
  assert.match(uh, /<option value="warehouse">倉庫（warehouse）<\/option>/);
  assert.match(uh, /id="uLocations"/);
  assert.match(users, /locationIds/);
  assert.match(users, /collection\(db,"locations"\)/);
  assert.match(uh, /<option value="viewer">/);
  assert.match(uh, /<option value="trainee"( selected)?>/);
});


// ===== 2026-11-10 請求書をメールで送ったあとの「請求済にする」 =====
await t("請求書メール送付後に聞く条件（発送済だけ・下書き/依頼済/請求済以降は聞かない）", () => {
  assert.equal(askInvoicedAfterMail({ status: "shipped" }), true);
  assert.equal(askInvoicedAfterMail({}), true); // 状態なし＝古い発送済
  for (const st of ["draft", "requested", "invoiced", "paid", "canceled"]) assert.equal(askInvoicedAfterMail({ status: st }), false, st);
  assert.equal(askInvoicedAfterMail(null), false);
});

await t("メール送付後に保存する発行日・支払期限＝送ったPDFに印字したもの", () => {
  // net14: 画面を開いた日＋14日（invoice-doc.js の paymentDueText と同じ日付）
  const a = { status: "shipped", dueRule: "net14", shipDate: "2026-11-01" };
  const da = mailedInvoiceDatesOf(a, "2026-11-10");
  assert.deepEqual(da, { invoicedAt: "2026-11-10", dueDate: "2026-11-24" });
  assert.match(paymentDueText({ ...a, invoicedAt: da.invoicedAt }), /^2026年11月24日/);
  // 従来の出荷: 発行月の翌月末（請求書の文言「請求書発行月の翌月末」と同じ規則）
  assert.deepEqual(mailedInvoiceDatesOf({ status: "shipped", shipDate: "2026-10-30" }, "2026-11-10"),
    { invoicedAt: "2026-11-10", dueDate: "2026-12-31" });
  // 出荷に invoicedAt が残っていれば、印刷画面はその日を発行日として印字するので同じ日を使う
  assert.equal(mailedInvoiceDatesOf({ status: "shipped", invoicedAt: "2026-11-05", dueRule: "net14" }, "2026-11-10").invoicedAt, "2026-11-05");
  // 支払期限が確定済みなら最優先（dueDateOf の①）
  assert.equal(mailedInvoiceDatesOf({ status: "shipped", dueDate: "2026-12-15", dueRule: "net14" }, "2026-11-10").dueDate, "2026-12-15");
  assert.equal(invoiceDueOf({ dueRule: "net14" }, "2026-11-10"), dueDateOf({ dueRule: "net14", status: "invoiced", invoicedAt: "2026-11-10" }));
});

await t("メール送付後の請求済＝出荷の画面と同じ規則（invoicePatchOf に送ったPDFの日付を渡す）", () => {
  const s = { status: "shipped", items: [{ sku: "R", qty: 1, unitPrice: 10000 }], payments: [] };
  const d = mailedInvoiceDatesOf(s, "2026-11-10");
  const r = invoicePatchOf(s, { ...d, today: "2026-11-10" });
  assert.equal(r.patch.status, "invoiced");
  assert.equal(r.patch.invoicedAt, "2026-11-10");
});

await t("経理報告の送り先・文面（出荷の画面と印刷画面で共通）", () => {
  assert.equal(accountingReportDestOf({}).ready, false);
  assert.equal(accountingReportDestOf({ accountingEmail: " a@x.jp " }).acctEmail, "a@x.jp");
  assert.equal(accountingReportDestOf({ accountingChatWebhookUrl: "https://h", accountingChatWebhookEnabled: false }).ready, false);
  assert.equal(accountingReportDestOf({ accountingChatWebhookUrl: "https://h" }).ready, true);
  const txt = fillInvoiceReportText("{{経理担当}}/{{請求書番号}}/{{請求先}}/{{支払期限}}/{{出荷番号}}",
    { invNo: "INV-1", billTo: "A社", due: "", soNumber: "SH-1" });
  assert.equal(txt, "経理ご担当/INV-1/A社/（未設定）/SH-1");
  assert.equal(billToForReportOf({ shipType: "dropship", partnerEmail: "p@x" }), "p@x");
  assert.equal(billToForReportOf({ company: "C", officeName: "O" }), "C");
});

await t("印刷画面のつなぎ（請求書のメール送付成功の後に確認→markInvoiced→経理報告）", () => {
  const src = readFileSync(fileURLToPath(new URL("../admin/js/supply-print.js", import.meta.url)), "utf8");
  const sup = readFileSync(fileURLToPath(new URL("../admin/js/supply.js", import.meta.url)), "utf8");
  assert.match(src, /import \{ markInvoiced \} from "\/js\/invoice-mark\.js"/);
  // 送るPDFを作る時点で発行日・支払期限を控える
  assert.match(src, /const invoiceDates = kind === "invoice" \? mailedInvoiceDatesOf\(d, openedYmd\) : null;/);
  // 確認は送信成功（sendPartnerMailFn）の後・発送済のときだけ
  const send = src.indexOf("await sendPartnerMailFn(");
  const ask = src.indexOf('if(kind === "invoice" && invoiceDates && askInvoicedAfterMail(d))');
  assert.ok(send > 0 && ask > send);
  const fn = src.slice(src.indexOf("async function afterInvoiceMailed"), src.indexOf("onAuthStateChanged(auth"));
  assert.match(fn, /confirm\("請求書を送りました。請求済として記録しますか？/);
  // キャンセルなら何もしない（confirm の直後に return）
  assert.match(fn, /if\(!confirm\("請求書を送りました。[^"]*"\)\) return;/);
  // 出荷の画面と同じ書き込み。最新が発送済でなければ書かない
  assert.match(fn, /markInvoiced\(db, id, \{ invoicedAt: dates\.invoicedAt, dueDate: dates\.dueDate, today: todayJst\(\), requireShipped: true \}\)/);
  // 経理報告は出荷の画面と同じ関数・同じ文面・送ったPDF
  assert.match(fn, /reportInvoiceFn\(\{/);
  assert.match(fn, /fillInvoiceReportText\(st\.invoiceMailSubject \|\| DEFAULT_INVOICE_MAIL_SUBJECT, vars\)/);
  assert.match(fn, /accountingReportDestOf\(st\)/);
  assert.match(sup, /fillInvoiceReportText\(t, \{/);
  assert.match(sup, /accountingReportDestOf\(st\)/);
  assert.match(src, /httpsCallable\(functions, "reportInvoiceToAccounting"\)/);
  // 出荷の画面から dueDateOf の複製が消えている（正本は supply-rules.js）
  assert.doesNotMatch(sup, /function dueDateOf\(/);
});

await t("一覧の「送付済み・記録待ち」の結線", () => {
  const sup = readFileSync(fileURLToPath(new URL("../admin/js/supply.js", import.meta.url)), "utf8");
  assert.match(sup, /mailedPendingNotes\(s\)\.map\(/);
});


// ===== 2026-11-10 PR #58 独立レビューの指摘（1〜4）=====
await t("指摘1: 出荷の画面の発行日の既定＝請求書の送付日（まだ請求済でない出荷）", () => {
  assert.equal(invoiceIssueDefaultOf({ status: "shipped", invoiceMailedAt: "2026-11-03" }, "2026-11-10"), "2026-11-03");
  assert.equal(invoiceIssueDefaultOf({ status: "requested", invoiceMailedAt: "2026-11-03" }, "2026-11-10"), "2026-11-03");
  assert.equal(invoiceIssueDefaultOf({ status: "shipped" }, "2026-11-10"), "2026-11-10");          // 送っていない
  assert.equal(invoiceIssueDefaultOf({ status: "invoiced", invoiceMailedAt: "2026-11-03" }, "2026-11-10"), "2026-11-10");
  assert.equal(invoiceIssueDefaultOf({ status: "shipped", invoiceMailedAt: "不正" }, "2026-11-10"), "2026-11-10");
  // 送付日を発行日にすると、保存する支払期限も送ったPDF（送付日に開いた印刷画面）と一致する
  const s = { status: "shipped", dueRule: "net14", invoiceMailedAt: "2026-11-03" };
  assert.equal(invoiceDueOf(s, invoiceIssueDefaultOf(s, "2026-11-10")), mailedInvoiceDatesOf(s, "2026-11-03").dueDate);
  const sup = readFileSync(fileURLToPath(new URL("../admin/js/supply.js", import.meta.url)), "utf8");
  assert.match(sup, /dateIn\.value = invoiceIssueDefaultOf\(s, today\(\)\);/);
});

await t("指摘2: 記録の直前に発送済でなければ書かない（requireShipped の分岐を実行）", () => {
  const base = { items: [{ sku: "R", qty: 1, unitPrice: 10000 }], payments: [] };
  const o = { invoicedAt: "2026-11-10", dueDate: "2026-11-24", today: "2026-11-10" };
  assert.equal(markInvoicedPlanOf({ ...base, status: "shipped" }, { ...o, requireShipped: true }).patch.status, "invoiced");
  for (const st of ["invoiced", "paid", "draft", "requested", "canceled"]) {
    assert.throws(() => markInvoicedPlanOf({ ...base, status: st }, { ...o, requireShipped: true }), { message: NOT_SHIPPED_MSG }, st);
  }
  // requireShipped なし（後方互換）は止めない
  assert.equal(markInvoicedPlanOf({ ...base, status: "invoiced" }, o).patch.status, "invoiced");
  const sup = readFileSync(fileURLToPath(new URL("../admin/js/supply.js", import.meta.url)), "utf8");
  assert.match(sup, /if\(\(e && e\.message\)===NOT_SHIPPED_MSG\)\{/);
});

await t("指摘4: 印字する支払期限（net14）の起点＝保存と同じ openedYmd（実行時刻に依らない）", () => {
  const s = { status: "shipped", dueRule: "net14" };
  const ps = printInvoiceShipOf(s, "2026-11-10");
  assert.equal(ps.invoicedAt, "2026-11-10");
  assert.equal(s.invoicedAt, undefined); // 元の出荷は書き換えない
  assert.match(paymentDueText(ps), /^2026年11月24日/);
  assert.equal(mailedInvoiceDatesOf(s, "2026-11-10").dueDate, "2026-11-24");
  // 請求済の出荷は保存済みの請求日のまま
  assert.equal(printInvoiceShipOf({ status: "invoiced", invoicedAt: "2026-10-01" }, "2026-11-10").invoicedAt, "2026-10-01");
  const src = readFileSync(fileURLToPath(new URL("../admin/js/supply-print.js", import.meta.url)), "utf8");
  assert.match(src, /const ps = printInvoiceShipOf\(s, openedYmd\);/);
  // 指摘5: 完了メッセージに過入金の充当の案内
  assert.match(src, /過入金がある場合の充当は、出荷の画面で行ってください/);
});

await t("出荷の一覧: 案件の事業所名とお届け先が違うときだけ、案件の事業所名を主にしてお届け先を添える（オプス3件・2026-11-19）", () => {
  // 法人まとめ申込で「1か所にまとめてお届け」: 3件とも届け先は最初の事業所の名前
  const ship = { officeName: "居宅介護支援事業所オプス" };
  assert.deepEqual(shipDestLabelOf(ship, "居宅介護支援事業所オプス"), { main: "居宅介護支援事業所オプス", dest: "" }, "同じなら今までどおり");
  assert.deepEqual(shipDestLabelOf(ship, "訪問看護ステーションオプス"), { main: "訪問看護ステーションオプス", dest: "居宅介護支援事業所オプス" });
  assert.deepEqual(shipDestLabelOf(ship, "訪問介護ボヌール"), { main: "訪問介護ボヌール", dest: "居宅介護支援事業所オプス" });
  // 空白・全角空白だけの違いは同じ名前として扱う（桂久会の「湖水荘」のような表記の揺れ）
  assert.deepEqual(shipDestLabelOf({ officeName: "介護老人保健施設湖水荘" }, "介護老人保健施設\u3000湖水荘"), { main: "介護老人保健施設湖水荘", dest: "" });
  // 案件が引けない・案件の事業所名が空・出荷の届け先が空 → 今までどおり（出荷の値）
  assert.deepEqual(shipDestLabelOf(ship, undefined), { main: "居宅介護支援事業所オプス", dest: "" });
  assert.deepEqual(shipDestLabelOf(ship, ""), { main: "居宅介護支援事業所オプス", dest: "" });
  assert.deepEqual(shipDestLabelOf({ officeName: "" }, "訪問介護ボヌール"), { main: "", dest: "" });
  assert.deepEqual(shipDestLabelOf({}, "訪問介護ボヌール"), { main: "", dest: "" });
  assert.deepEqual(shipDestLabelOf(null, "x"), { main: "", dest: "" });
  // 出荷のデータは書き換えない
  assert.deepEqual(ship, { officeName: "居宅介護支援事業所オプス" });
  // 画面のつなぎ: 一覧の行は shipOfficeCellHtml（案件の事業所名の表を使う）で事業所名を出す・案件の購読で表を作る
  const sup = readFileSync(fileURLToPath(new URL("../admin/js/supply.js", import.meta.url)), "utf8");
  assert.match(sup, /shipDestLabelOf \} from "\/js\/supply-rules\.js"/);
  assert.match(sup, /caseOfficeNames=Object\.fromEntries\(snap\.docs\.map\(d=>\[d\.id,d\.data\(\)\.officeName\|\|""\]\)\)/);
  assert.match(sup, /<td>\$\{shipOfficeCellHtml\(s\)\}\$\{s\.company\?/);
  assert.match(sup, /お届け先: \$\{esc\(l\.dest\)\}/);
});

// ===== 経理への報告先が無いとき（請求書ごとの報告は 2026-11-26 に停止・2026-11-30 次田さん決定）=====
// 本番の設定の形（accountingEmail 空・accountingChatWebhookEnabled=false・URL は残っている）
const STOPPED = { accountingEmail: "", accountingChatWebhookEnabled: false, accountingChatWebhookUrl: "https://chat.googleapis.com/v1/spaces/X/messages?k",
  accountingReportStoppedNote: "2026-11-26 次田さんの指示で停止" };
await t("経理の表示: 報告先が無ければ「経理へ未報告」もボタンも出さない・報告済みの表示は残す", () => {
  const stopped = accountingReportDestOf(STOPPED), on = accountingReportDestOf({ accountingEmail: "a@x.jp" });
  assert.equal(stopped.ready, false);
  assert.equal(accountingReportLineOf({ status: "invoiced" }, stopped), null);
  assert.deepEqual(accountingReportLineOf({ accountingReportedAt: "2026-11-20" }, stopped), { kind: "done", text: "経理へ報告済み 11-20" });
  assert.deepEqual(accountingReportLineOf({ status: "invoiced" }, on), { kind: "pending", text: "経理へ未報告" });
  assert.deepEqual(accountingReportLineOf({ accountingReportedAt: "2026-11-20" }, on), { kind: "done", text: "経理へ報告済み 11-20" });
  assert.equal(accountingReportLineOf({}, null), null);
  assert.equal(showAccountingReportButton({ status: "invoiced" }, stopped), false);
  assert.equal(showAccountingReportButton({ status: "invoiced" }, on), true);
  assert.equal(showAccountingReportButton({ accountingReportedAt: "2026-11-20" }, on), false);
  assert.equal(ACCOUNTING_MONTHLY_NOTE, "経理へは月次の一覧で報告します（請求書ごとの報告はしません）");
});
await t("経理の表示: 出荷の画面・印刷画面・練習モードが同じ判定と文言を使う（「設定してください」を言わない）", () => {
  const rd = (f) => readFileSync(fileURLToPath(new URL(`../admin/js/${f}`, import.meta.url)), "utf8");
  const sup = rd("supply.js"), prt = rd("supply-print.js"), ps = rd("practice-stubs.js");
  assert.ok(sup.includes("accountingReportLineOf(s, accountingReportDestOf(appSettings))"));
  assert.ok(sup.includes("!showAccountingReportButton(s, accountingReportDestOf(appSettings))"));
  assert.ok(!/: `<div style="font-size:12px;color:var\(--color-warn,#c87a1f\)">経理へ未報告<\/div>`/.test(sup), "未報告を無条件に出す行が残っている");
  assert.ok(!sup.includes("報告先が未設定です"), "出荷の画面に「報告先が未設定です」が残っている");
  assert.ok(/cb\.closest\("label"\)\.style\.display = \(invReportOnly \|\| !ready\) \? "none" : "flex";/.test(sup));
  assert.ok(sup.includes("${esc(ACCOUNTING_MONTHLY_NOTE)}"));
  assert.ok(/if\(!dest\.ready\)\{\s*alert\(`\$\{doneMsg\}\\n\\n\$\{ACCOUNTING_MONTHLY_NOTE\}`\);\s*return;/.test(prt), "印刷画面の alert");
  assert.ok(!prt.includes("経理への報告先が未設定のため"));
  assert.ok(/if \(!accountingReportDestOf\(st\)\.ready\) throw fail\(ACCOUNTING_MONTHLY_NOTE\);/.test(ps), "練習モードの代役も報告先が無ければ断る");
});

console.log(`OK test-supply-wiring: ${n} 件合格`);
