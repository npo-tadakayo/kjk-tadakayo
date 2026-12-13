// 設定（appConfig/settings）の読み込み（admin/js/settings-load.js）と、それを使う画面のテスト。node scripts/test-settings-load.mjs
// 2026-12-12 CRM改良 2-3（ズレ一覧 M6・W1／計画書の決定29）。Firestore・エミュレータには触れない。
//
// 確かめること:
//   1. 「読めなかった」（エラー）と「まだ保存されていない」（文書が無い）を分ける。文書が無いのは失敗にしない
//   2. お金・書類を設定から決める画面（出荷・請求／印刷／宛名／料金・送料設定／認定パートナー）は、
//      設定を黙って読まない（try{…}catch(_){} で既定値に落とさない）。すべて readSettings を通す
//   3. 出荷・請求の画面は、読めなかったら帯で知らせ、出荷・発注を作る・直す操作とメール・書類の作成を止める（決定29）
//   4. 料金・送料設定は、読めなかったら保存できない（既定値で本番の卸価格を上書きしない）
//   5. 一覧・カンバンは、案件を読み込めなかったら「読み込み中」のまま止まらずに知らせる（W1）
import assert from "node:assert/strict";
import fs from "node:fs";

const ROOT = new URL("../", import.meta.url);
const read = (p) => fs.readFileSync(new URL(p, ROOT), "utf8");
let L = null;
try { L = await import("../admin/js/settings-load.js"); } catch (e) { L = null; }

const results = [];
const t = async (name, fn) => {
  try { await fn(); results.push({ name, ok: true }); }
  catch (e) { results.push({ name, ok: false, msg: String(e.message || e).split("\n")[0].slice(0, 220) }); }
};
const need = (...names) => {
  assert.ok(L, "admin/js/settings-load.js が読み込めない");
  for (const n of names) assert.equal(typeof L[n], "function", `${n} が公開されていない`);
};
const snap = (data) => ({ exists: () => data !== null, data: () => data });
// 関数の本体（名前から次の「\n}」まで）
function bodyOf(src, head) {
  const i = src.indexOf(head);
  assert.ok(i >= 0, `${head} が見つからない`);
  const end = src.indexOf("\n}", i);
  return src.slice(i, end < 0 ? undefined : end);
}
// 設定を黙って読んでいる所（getDoc(…"appConfig","settings"…) を try{}catch(_){} で包む）
const SILENT = /try\s*\{[^{}]*getDoc\(\s*doc\(\s*db\s*,\s*"appConfig"\s*,\s*"settings"\s*\)\s*\)[^{}]*\}\s*catch\s*\(\s*_?\s*\)\s*\{\s*\}/;
const MONEY_SCREENS = ["admin/js/supply.js", "admin/js/supply-print.js", "admin/js/letterpack-print.js", "admin/js/pricing.js", "admin/js/partner-admin.js"];

await t("文書があれば、その中身を返し error は空", async () => {
  need("readSettings");
  const r = await L.readSettings(async () => snap({ letterpackFee: 430, partnerPricing: { a: [1, 2, 3, 4] } }));
  assert.deepEqual(r, { data: { letterpackFee: 430, partnerPricing: { a: [1, 2, 3, 4] } }, error: "" });
});

await t("文書が無い（まだ保存されていない）のは失敗にしない（{}・error は空）", async () => {
  need("readSettings");
  assert.deepEqual(await L.readSettings(async () => snap(null)), { data: {}, error: "" });
  assert.deepEqual(await L.readSettings(async () => snap(undefined)), { data: {}, error: "" }, "data() が undefined");
});

await t("読めなかったら data は {}・error に理由（code → message → 不明なエラー の順）", async () => {
  need("readSettings");
  const a = await L.readSettings(async () => { const e = new Error("Missing or insufficient permissions."); e.code = "permission-denied"; throw e; });
  assert.deepEqual(a, { data: {}, error: "permission-denied" });
  const b = await L.readSettings(async () => { throw new Error("Failed to get document because the client is offline."); });
  assert.deepEqual(b, { data: {}, error: "Failed to get document because the client is offline." });
  const c = await L.readSettings(async () => { throw null; });
  assert.deepEqual(c, { data: {}, error: "不明なエラー" });
  const d = await L.readSettings(() => { throw new TypeError("x"); });
  assert.equal(d.error, "x", "同期で投げても拾う");
});

await t("止めたときの知らせ: 何を止めたか・読み込み直す・理由が入る", () => {
  need("settingsBlockMessage", "settingsBannerText");
  const m = L.settingsBlockMessage("出荷の作成", "unavailable");
  for (const s of ["設定", "読み込めませんでした", "出荷の作成", "止めています", "読み込み直して", "unavailable"]) assert.ok(m.includes(s), `「${s}」が無い: ${m}`);
  assert.ok(L.settingsBlockMessage("x", "").includes("不明なエラー"));
  const b = L.settingsBannerText("unavailable");
  for (const s of ["読み込めませんでした", "止めています", "一覧は見られます", "読み込み直して", "unavailable"]) assert.ok(b.includes(s), `帯に「${s}」が無い: ${b}`);
});

await t("お金・書類の画面は、設定を黙って読まない（try{…}catch(_){} で既定値に落とさない）", () => {
  for (const f of MONEY_SCREENS) {
    const src = read(f);
    assert.ok(!SILENT.test(src), `${f} に黙って読む所が残っている`);
    const n = (src.match(/"appConfig"\s*,\s*"settings"/g) || []).length;
    const m = (src.match(/readSettings\(/g) || []).length;
    const writes = (src.match(/setDoc\(\s*doc\(\s*db\s*,\s*"appConfig"\s*,\s*"settings"/g) || []).length;
    assert.equal(n - writes, m, `${f}: 設定を読む所 ${n - writes} か所・readSettings ${m} か所`);
    assert.match(src, /import\s*\{[^}]*readSettings[^}]*\}\s*from\s*"(?:\.|\/js)\/settings-load\.js"/, `${f} が settings-load.js を読み込んでいない`);
  }
});

await t("出荷・請求: 読めなかったら帯を出し、操作の入口で止める（決定29）", () => {
  const src = read("admin/js/supply.js");
  assert.match(src, /let settingsError\s*=\s*""/, "settingsError が無い");
  assert.match(src, /function settingsBlocked\(/, "settingsBlocked が無い");
  assert.match(src, /settingsBannerText\(settingsError\)/, "帯を出していない");
  const html = read("admin/supply.html");
  assert.match(html, /id="settingsBanner"/, "supply.html に帯の場所が無い");
  for (const fn of ["function openOrder(", "async function saveOrder(", "async function sendConfirmedOrder(", "function openShip(",
    "async function saveShip(", "async function saveShipEdit(", "async function requestDraftShipment(", "function openShipTypeModal(",
    "async function doChangeShipType(", "async function shipFromOrder(", "async function reselectAndRequest(", "async function prefillShipFromCase("]) {
    const b = bodyOf(src, fn);
    assert.match(b.slice(0, 400), /if\s*\(\s*settingsBlocked\(/, `${fn} の頭で止めていない`);
  }
});

await t("出荷・請求のメール4つ（発注確認・督促・請求書の報告・案内）は、開くたびに読み直し、読めなければ開かない", () => {
  const src = read("admin/js/supply.js");
  for (const fn of ["async function confirmOrder(", "async function openDunning(", "async function openInvoiceReport(", "async function openGuideMail("]) {
    const b = bodyOf(src, fn);
    assert.match(b, /readSettings\(/, `${fn} が readSettings で読んでいない`);
    assert.match(b, /if\s*\(\s*\w+\.error\s*\)\s*\{\s*alert\(\s*settingsBlockMessage\([^)]*\)\s*\)\s*;\s*return\s*;?\s*\}/, `${fn} が読めないときに止めていない`);
    assert.match(b, /settingsRecovered\(\s*\w+\.data\s*\)/, `${fn} が読めたときに帯を消していない`);
  }
});

await t("印刷（請求書・領収証・返金・発注書・宛名）と宛名の印刷は、読めなければ書類を出さない", () => {
  const p = read("admin/js/supply-print.js");
  const n = (p.match(/readSettings\(/g) || []).length;
  assert.equal(n, 2, `supply-print.js の readSettings が ${n} か所`);
  assert.equal((p.match(/settingsBlockMessage\(/g) || []).length, 2, "supply-print.js が読めないときの知らせを2か所で出していない");
  const l = read("admin/js/letterpack-print.js");
  assert.match(l, /if\s*\(\s*\w+\.error\s*\)\s*\{[^}]*settingsBlockMessage\(/, "letterpack-print.js が読めないときに止めていない");
});

await t("料金・送料設定: 読めなかったら保存できない（既定値で本番の卸価格を上書きしない）", () => {
  const src = read("admin/js/pricing.js");
  assert.match(src, /let settingsError\s*=\s*""/);
  const save = bodyOf(src, "async function save(");
  assert.match(save.slice(0, 300), /if\s*\(\s*settingsError\s*\)/, "save の頭で止めていない");
  assert.match(src, /\$\("saveBtn"\)\.disabled\s*=\s*true/, "保存ボタンを押せないようにしていない");
  assert.match(src, /\$\("setStdBtn"\)\.disabled\s*=\s*true/, "確定値をセットのボタンを押せないようにしていない");
});

await t("一覧・カンバン: onSnapshot にエラー用の引数があり、案件を読めなければ知らせる（W1）", () => {
  for (const f of ["admin/js/cases.js", "admin/js/kanban.js"]) {
    const src = read(f);
    // onSnapshot の数と、エラー用の引数 (e) => showLoadFailed( の数が同じ（関数の定義は数えない）
    const calls = src.split("onSnapshot(").length - 1;
    const handlers = (src.match(/\},\s*\(e\)\s*=>\s*showLoadFailed\(/g) || []).length;
    assert.ok(calls > 0 && handlers === calls, `${f}: onSnapshot ${calls} か所・エラー用の引数 ${handlers} か所`);
    assert.match(src, /casesLoadedOnce\s*=\s*true;\s*casesLoadFailed\s*=\s*false;/, `${f}: 読めたときの印が無い`);
    assert.match(src, /案件を読み込めませんでした/, `${f} に知らせの文が無い`);
  }
});

await t("一覧: 案件を一度も読めていないときは、絞り込み・並べ替えで「0件」に見せない（W1・レビュー中2）", () => {
  const b = bodyOf(read("admin/js/cases.js"), "function renderCases(");
  assert.match(b.slice(0, 200), /if\s*\(\s*casesLoadFailed\s*\)\s*return/, "renderCases の頭で止めていない");
});

await t("印刷: 設定を読めず書類を出していないときは、印刷させない（ボタン・Ctrl+P）", () => {
  const src = read("admin/js/supply-print.js");
  const f = bodyOf(src, "function showSettingsFailed(");
  assert.match(f, /settingsFailed\s*=\s*true/); assert.match(f, /printBtn[\s\S]*disabled\s*=\s*true/);
  const i = src.indexOf("const startPrint=()=>{");
  assert.ok(i > 0); assert.match(src.slice(i, i + 120), /if\s*\(\s*settingsFailed\s*\)\s*return/, "startPrint の頭で止めていない");
});

const ng = results.filter((r) => !r.ok);
for (const r of ng) console.error(`NG: ${r.name} — ${r.msg}`);
if (ng.length) { console.error(`NG test-settings-load: ${results.length - ng.length}/${results.length} 合格`); process.exit(1); }
console.log(`OK test-settings-load: ${results.length} 件 合計: ${results.length}/${results.length} 合格`);
