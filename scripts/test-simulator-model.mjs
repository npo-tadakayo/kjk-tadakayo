// 売上シミュレーターの計算 admin/js/simulator-model.js のテスト。node scripts/test-simulator-model.mjs
// 2026-12-12 CRM改良 2-2c（ズレ一覧 M3／計画書の決定24・25）。Firestore・エミュレータには触れない。
//
// 確かめること:
//   1. 定価・助成金の上限・最大台数は、料金の正本 estimate-pricing.js から読む（シミュレーターに直書きしない）
//   2. 1件の売上は、見積もりと同じ computeAmounts で出す（今の料金表では、前の式「上限 − 機器代」と同じ答え）
//   3. 組み合わせは「1台〜最大台数」の全部がそろい、並び順は保存済みの件数のキー（区分_並び順）のまま
//   4. 仕入値は商品マスタ（products）の卸値の「31台〜」の段（決定25）。USB は Type-A
//   5. 仕入値は保存しない・保存値から読まない（決定24。いつも商品マスタから）
import assert from "node:assert/strict";
import fs from "node:fs";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const ROOT = new URL("../", import.meta.url);
const read = (p) => fs.readFileSync(new URL(p, ROOT), "utf8");
const EP = require("../functions/estimate-pricing.js");
let M = null;
try { M = await import("../admin/js/simulator-model.js"); } catch (e) { M = null; }
const { yen } = await import("../admin/js/money-format.js");
const { exclOfIncl } = await import("../admin/js/money-rules.js");
const { unitPriceFor } = await import("../admin/js/supply-pricing.js");

const results = [];
const t = async (name, fn) => {
  try { await fn(); results.push({ name, ok: true }); }
  catch (e) { results.push({ name, ok: false, msg: String(e.message || e).split("\n")[0].slice(0, 220) }); }
};
const need = () => assert.ok(M, "admin/js/simulator-model.js が読み込めない（まだ無い）");

// 保存済みの件数のキーは「区分_並び順」。並びを変えると本番に保存した件数が別の組み合わせに付く（2026-06-06 保存分）
const SAVED_ORDER = {
  houmon: [[0, 1], [1, 0], [0, 2], [1, 1], [0, 3], [2, 0], [1, 2], [2, 1], [3, 0]],
  kyojyu: [[0, 1], [1, 0], [0, 2], [1, 1], [2, 0]],
  other: [[0, 1], [1, 0]],
};
// 料金の数字（定価・上限・仕入の段）。シミュレーターのコードと画面に出てこないこと
// USB の 11〜30台（3,000円）は寄付の 3,000円 と区別できないので入れない（シミュレーターは 31台〜 の段を使う。決定25）
const PRICE_LITERAL = /(?<![\d,.])(14,?500|6,?500|64,?000|55,?000|42,?000|7,?650|7,?520|7,?050|3,?580|3,?490|2,?950)(?![\d])/g;

await t("simulator-model.js が読み込める", () => need());

await t("区分は 訪問・通所 → 居住・入所 → その他 の順で、上限と最大台数は料金の正本から", () => {
  need();
  const g = M.buildGroups(EP);
  assert.deepEqual(g.map((x) => x.key), ["houmon", "kyojyu", "other"]);
  for (const x of g) {
    const p = EP.PLANS[x.key];
    assert.equal(x.cap, p.limit, `${x.key} の上限`);
    assert.equal(x.maxQty, p.maxQty, `${x.key} の最大台数`);
    assert.ok(x.label.includes(p.label), `${x.key} のラベルに区分名が無い: ${x.label}`);
    assert.ok(x.label.includes(yen(p.limit)), `${x.key} のラベルに上限額が無い: ${x.label}`);
    assert.ok(x.label.includes(`最大${p.maxQty}台`), `${x.key} のラベルに最大台数が無い: ${x.label}`);
  }
});

await t("組み合わせは 1台〜最大台数 の全部がちょうどそろう（重複・抜けなし）", () => {
  need();
  for (const x of M.buildGroups(EP)) {
    const max = EP.PLANS[x.key].maxQty;
    const want = new Set();
    for (let b = 0; b <= max; b++) for (let u = 0; u <= max - b; u++) if (b + u >= 1) want.add(`${b},${u}`);
    const got = x.combos.map(([, b, u]) => `${b},${u}`);
    assert.equal(new Set(got).size, got.length, `${x.key} に重複がある`);
    assert.deepEqual(new Set(got), want, `${x.key} の組み合わせが 1〜${max}台 の全部と合わない`);
  }
});

await t("組み合わせの並び順は、保存済みの件数のキーのまま", () => {
  need();
  for (const x of M.buildGroups(EP)) assert.deepEqual(x.combos.map(([, b, u]) => [b, u]), SAVED_ORDER[x.key], `${x.key} の並び`);
});

await t("組み合わせの4つ目は COMBOS の中の元の並び順（保存の件数のキー）", () => {
  need();
  for (const x of M.buildGroups(EP)) x.combos.forEach((c, i) => assert.equal(c[3], i, `${x.key} の ${c[0]}`));
});

await t("最大台数が減っても、残った組み合わせのキー（元の並び順）はずれない", () => {
  need();
  const EP2 = { ...EP, PLANS: { ...EP.PLANS, houmon: { ...EP.PLANS.houmon, maxQty: 2 } } };
  const h = M.buildGroups(EP2).find((g) => g.key === "houmon");
  assert.deepEqual(h.combos.map((c) => [c[0], c[3]]), [["USB×1", 0], ["BT×1", 1], ["USB×2", 2], ["BT×1+USB×1", 3], ["BT×2", 5]]);
});

await t("組み合わせのラベルは台数と合う（BT×2+USB×1 など）", () => {
  need();
  for (const x of M.buildGroups(EP)) for (const [label, b, u] of x.combos) {
    const want = [b ? `BT×${b}` : "", u ? `USB×${u}` : ""].filter(Boolean).join("+");
    assert.equal(label, want);
  }
});

await t("1件の売上は見積もりと同じ computeAmounts（機器代・伴走支援費・合計）", () => {
  need();
  const c = { costBT: 7000, costUSB: 3000, reward: 10000 };
  for (const x of M.buildGroups(EP)) for (const [, b, u] of x.combos) {
    const a = EP.computeAmounts(x.key, b, u, 0, 0);
    const f = M.caseFigures(EP, x.key, b, u, c);
    assert.equal(f.crSales, b * EP.BT_PRICE + u * EP.USB_PRICE, "機器代＝定価×台数");
    assert.equal(f.crSales, a.devSubsidyIncl);
    assert.equal(f.sales, a.subsidyPartTotal, "1件の売上合計＝見積もりの補助対象の合計");
    assert.equal(f.banSales, a.subsidyPartTotal - a.devSubsidyIncl, "伴走支援売上＝合計−機器代");
    assert.equal(f.crCost, b * c.costBT + u * c.costUSB, "仕入＝仕入値×台数");
    assert.equal(f.perBase, exclOfIncl(a.subsidyPartTotal) - f.crCost - c.reward, "寄付抜きの純利益（税別）");
  }
});

await t("今の料金表では、伴走支援売上は前の式（上限 − 機器代）と同じ答え", () => {
  need();
  for (const x of M.buildGroups(EP)) for (const [, b, u] of x.combos) {
    const f = M.caseFigures(EP, x.key, b, u, { costBT: 0, costUSB: 0, reward: 0 });
    const old = EP.PLANS[x.key].limit - (b * EP.BT_PRICE + u * EP.USB_PRICE);
    assert.equal(f.banSales, old, `${x.key} BT${b}・USB${u}`);
    assert.equal(f.sales, EP.PLANS[x.key].limit);
  }
});

await t("仕入値・会員報酬が空や文字でも NaN にならない", () => {
  need();
  const f = M.caseFigures(EP, "houmon", 1, 1, { costBT: "", costUSB: undefined, reward: "abc" });
  assert.equal(f.crCost, 0);
  assert.ok(Number.isFinite(f.perBase));
});

await t("仕入値は商品マスタの卸値の「31台〜」の段（決定25）。USB は Type-A", () => {
  need();
  assert.equal(M.COST_TIER_QTY, 31);
  assert.deepEqual(M.COST_SKU, { bt: "cir415a-01", usb: "cir315a-02" });
  // 本番の商品マスタと同じ形（2026-12-12 読み取り）
  const products = {
    "cir415a-01": { wholesale1: 7650, wholesale2_10: 7520, wholesale11_30: 7050, wholesale31: 7050 },
    "cir315a-02": { wholesale1: 3580, wholesale2_10: 3490, wholesale11_30: 3000, wholesale31: 2950 },
    "cir315a-04": { wholesale1: 3770, wholesale2_10: 3680, wholesale11_30: 3160, wholesale31: 3100 },
  };
  assert.deepEqual(M.costsFromProducts(products), { bt: 7050, usb: 2950 });
  for (const sku of Object.values(M.COST_SKU)) assert.equal(unitPriceFor(products[sku], 31), M.costsFromProducts(products)[sku === M.COST_SKU.bt ? "bt" : "usb"]);
});

await t("31台〜の段が無い商品は、発注と同じ繰り下げ（unitPriceFor）。商品が無い・0円は「読めない」（null）", () => {
  need();
  assert.deepEqual(M.costsFromProducts({ "cir415a-01": { wholesale2_10: 7520, wholesale11_30: 7050 }, "cir315a-02": { wholesale2_10: 3490 } }), { bt: 7050, usb: 3490 });
  assert.deepEqual(M.costsFromProducts({}), { bt: null, usb: null });
  assert.deepEqual(M.costsFromProducts(null), { bt: null, usb: null });
  assert.deepEqual(M.costsFromProducts({ "cir415a-01": { wholesale31: 0 }, "cir315a-02": {} }), { bt: null, usb: null });
});

await t("説明文の金額は料金の正本から（定価・3区分の上限）", () => {
  need();
  const s = M.priceNote(EP);
  for (const v of [EP.BT_PRICE, EP.USB_PRICE, ...Object.values(EP.PLANS).map((p) => p.limit)]) assert.ok(s.includes(yen(v)), `説明文に ${yen(v)} が無い: ${s}`);
  assert.ok(!/÷\s*1\.1/.test(s), "「売上÷1.1」は今の計算（消費税の切り捨て）と違う");
});

await t("シミュレーターのコードと画面に料金の数字を直書きしていない（定価・上限・仕入の段）", () => {
  for (const f of ["admin/js/simulator.js", "admin/js/simulator-model.js", "admin/simulator.html"]) {
    let src = ""; try { src = read(f); } catch { if (f.endsWith("model.js")) continue; throw new Error(`${f} が無い`); }
    const hits = [...src.matchAll(PRICE_LITERAL)].map((m) => `${src.slice(0, m.index).split("\n").length}行 ${m[0]}`);
    assert.deepEqual(hits, [], `${f} に料金の直書き: ${hits.join("・")}`);
  }
});

await t("見張りの正規表現の陽性・陰性の対照", () => {
  for (const s of ["LIST_BT = 14500", "¥14,500", "cap:64000", "value=\"7520\"", "3490", "¥42,000"]) assert.ok(new RegExp(PRICE_LITERAL.source).test(s), `拾うはず: ${s}`);
  for (const s of ["145000", "0.6500", "10000", "5000", "DONATIONS = [3000,4000,5000]", "¥3,000", "id=\"cnt_houmon_3\"", "1,6500"]) assert.ok(!new RegExp(PRICE_LITERAL.source).test(s), `拾わないはず: ${s}`);
});

await t("画面は料金の正本（estimate-pricing.js）を simulator.js より前に読み込み、仕入の入力に初期値を持たない", () => {
  const h = read("admin/simulator.html");
  const ep = h.indexOf('<script src="/js/estimate-pricing.js"></script>');
  const sim = h.indexOf('<script src="/js/simulator.js" type="module"></script>');
  assert.ok(ep >= 0, "estimate-pricing.js を読み込んでいない");
  assert.ok(sim > ep, "estimate-pricing.js が simulator.js より後");
  for (const id of ["costBT", "costUSB"]) {
    const m = new RegExp(`<input[^>]*id="${id}"[^>]*>`).exec(h);
    assert.ok(m, `${id} の入力欄が無い`);
    assert.ok(!/\bvalue="[^"]+"/.test(m[0]), `${id} に初期値が書いてある: ${m[0]}`);
  }
  assert.match(h, /id="priceNote"/, "説明文（priceNote）の置き場が無い");
});

await t("simulator.js は計算を simulator-model.js に任せ、自前の定価・区分の表・税の計算を持たない", () => {
  const s = read("admin/js/simulator.js");
  assert.match(s, /from "\/js\/simulator-model\.js"/, "simulator-model.js を読み込んでいない");
  for (const fn of ["buildGroups", "caseFigures", "costsFromProducts", "priceNote"]) assert.match(s, new RegExp(`\\b${fn}\\(`), `${fn} を使っていない`);
  assert.ok(!/\bLIST_(BT|USB)\b/.test(s), "自前の定価（LIST_BT・LIST_USB）が残っている");
  assert.ok(!/\bconst\s+GROUPS\s*=/.test(s), "自前の区分の表（GROUPS）が残っている");
  assert.ok(!/\bexclOfIncl\b/.test(s), "税の計算は simulator-model.js で行う");
  assert.match(s, /window\.EstimatePricing/, "料金の正本（window.EstimatePricing）を使っていない");
});

await t("仕入値は保存しない・保存値から読まない（決定24）。商品マスタから読む", () => {
  const s = read("admin/js/simulator.js");
  const save = /setDoc\(doc\(db,\s*"appConfig",\s*"simulator"\)[\s\S]*?\}\s*,\s*\{\s*merge:\s*true\s*\}\)/.exec(s);
  assert.ok(save, "保存の setDoc が見つからない");
  for (const k of ["costBT", "costUSB"]) {
    const w = new RegExp(`\\b${k}\\s*:\\s*([^,}]+)`).exec(save[0]);
    assert.ok(w && /deleteField\(\)/.test(w[1]), `保存で ${k} を書いている（消すなら deleteField()）: ${w ? w[0] : "なし"}`);
    assert.ok(!new RegExp(`\\bs\\.${k}\\b`).test(s), `保存値の ${k} を読んでいる`);
  }
  assert.match(s, /\bCOST_SKU\b/, "商品マスタの品番（COST_SKU）を使っていない");
  assert.match(s, /"products"/, "products を読んでいない");
  assert.match(s, /getDoc\(doc\(prodDb,\s*"products"/, "商品マスタは本番から読む（練習モード中も。getProdFirestore）");
  assert.match(s, /rowId\(g\.key,\s*c\[3\]\)/, "保存の件数のキーに元の並び順（c[3]）を使っていない");
});

await t("税の計算のテスト（test-money-rules）の見張り先が simulator-model.js に移っている", () => {
  assert.match(read("scripts/test-money-rules.mjs"), /"admin\/js\/simulator-model\.js":\s*\/from "\\\.\\\/money-rules\\\.js"\//);
});

const ng = results.filter((r) => !r.ok);
for (const r of ng) console.error(`NG: ${r.name} — ${r.msg}`);
if (ng.length) { console.error(`NG test-simulator-model: ${results.length - ng.length}/${results.length} 合格`); process.exit(1); }
console.log(`OK test-simulator-model: ${results.length} 件 合計: ${results.length}/${results.length} 合格`);
