// お金（消費税・税抜・税込）の計算の正本 admin/js/money-rules.js のテスト。node scripts/test-money-rules.mjs
// 2026-12-12 CRM改良 2-2a（ズレ一覧 M1・N4・M2／計画書の決定2・18・20・21）。Firestore・エミュレータには触れない。
//
// 確かめること:
//   1. 消費税は切り捨て（税込から: floor(税込×10/110)／税抜から: floor(税抜×10/100)）
//   2. 税込→税抜→税込 は、戻れる金額なら必ず元に戻る。戻れないのは「10%を足してちょうどその税込になる整数の税抜」が無い金額だけで、
//      そのときは1円多くなる（決定20。料金表ではゆうパックの 1,770・2,210・2,980・3,860円、レターパックの9通 5,400円・20通 12,000円）
//   3. 送料: 認定パートナー向けのレターパック1通（実費600円）の送料欄は546円、請求は600円（決定18）
//   4. 事業所向けの請求書で、送料（税抜）を税込に直すときも切り捨て側で戻す（決定21・N4）
//   5. 送料のない請求・認定パートナー向けの請求の金額は、まとめる前と1円も変わらない（発行済みの請求書を動かさない）
//   6. 税の計算は money-rules.js の1か所だけ。ほかのファイルで 1.1・10/110・0.1 を掛けたり割ったりしない
import assert from "node:assert/strict";
import fs from "node:fs";

const read = (p) => fs.readFileSync(new URL(`../${p}`, import.meta.url), "utf8");
let M = null;
try { M = await import("../admin/js/money-rules.js"); } catch (e) { M = null; }
const INV = await import("../admin/js/invoice-doc.js");
const SF = await import("../admin/js/ship-fee-rules.js");
const SUB = await import("../admin/js/subsidy-amounts.js");
const SP = await import("../admin/js/supply-pricing.js");

const results = [];
const t = (name, fn) => {
  try { fn(); results.push({ name, ok: true }); }
  catch (e) { results.push({ name, ok: false, msg: String(e.message || e).split("\n")[0].slice(0, 200) }); }
};
const need = () => assert.ok(M, "admin/js/money-rules.js が読み込めない（まだ無い）");

// まとめる前の計算（2026-12-12 の main）。送料のない請求と認定パートナー向けの請求が、まとめた後も同じ答えになることの比べ先
const OLD = {
  officeTotals(goods) { const total = goods; const tax = Math.floor(total * 10 / 110); return { goodsExcl: goods - Math.floor(goods * 10 / 110), tax, sub: total - tax, total }; },
  partnerTotals(goods, ship) { const sub = goods + ship; const tax = Math.floor(sub * 0.1); return { goodsExcl: goods, tax, sub, total: sub + tax }; },
};

// ---------- 1. 部品そのもの ----------
t("money-rules.js がある・import が無い（Node のテストからも画面からも読める）", () => {
  need();
  assert.ok(!/^\s*import\s/m.test(read("admin/js/money-rules.js")), "import がある");
});

t("税込から: 消費税＝floor(税込×10/110)、税抜＝税込−消費税", () => {
  need();
  const cases = [[600, 54, 546], [1100, 100, 1000], [1770, 160, 1610], [820, 74, 746], [10, 0, 10], [1, 0, 1], [0, 0, 0]];
  for (const [incl, tax, excl] of cases) {
    assert.equal(M.taxOfIncl(incl), tax, `taxOfIncl(${incl})`);
    assert.equal(M.exclOfIncl(incl), excl, `exclOfIncl(${incl})`);
  }
  assert.equal(M.exclOfIncl("600"), 546, "文字列の数字も数として扱う");
  for (const bad of [undefined, null, "", "abc", NaN]) assert.equal(M.exclOfIncl(bad), 0, `exclOfIncl(${String(bad)})`);
});

t("税抜から: 消費税＝floor(税抜×10/100)、税込＝税抜＋消費税", () => {
  need();
  const cases = [[546, 54, 600], [1000, 100, 1100], [1610, 161, 1771], [746, 74, 820], [9, 0, 9], [0, 0, 0]];
  for (const [excl, tax, incl] of cases) {
    assert.equal(M.taxOfExcl(excl), tax, `taxOfExcl(${excl})`);
    assert.equal(M.inclOfExcl(excl), incl, `inclOfExcl(${excl})`);
  }
  for (const bad of [undefined, null, "", "abc", NaN]) assert.equal(M.inclOfExcl(bad), 0, `inclOfExcl(${String(bad)})`);
  // まとめる前の floor(x*0.1) と同じ答え（整数の金額）
  for (let v = -5000; v <= 200000; v++) if (M.taxOfExcl(v) !== Math.floor(v * 0.1)) assert.fail(`taxOfExcl(${v}) が floor(x*0.1) と違う`);
});

// ---------- 2. 往復 ----------
t("税込→税抜→税込: 戻れる金額は必ず戻り、戻れない金額（整数の税抜が無い）だけ1円多い（1〜200,000円）", () => {
  need();
  const reachable = new Set();
  for (let e = 0; e <= 200000; e++) reachable.add(M.inclOfExcl(e));
  let unreachable = 0;
  for (let v = 1; v <= 200000; v++) {
    const back = M.inclOfExcl(M.exclOfIncl(v));
    if (reachable.has(v)) { if (back !== v) assert.fail(`${v} → ${M.exclOfIncl(v)} → ${back}（戻れる金額なのに戻らない）`); }
    else { unreachable++; if (back !== v + 1) assert.fail(`${v} は戻れない金額だが、戻すと ${back}（1円多い ${v + 1} のはず）`); }
  }
  assert.ok(unreachable > 0 && unreachable < 200000 / 10, `戻れない金額の件数 ${unreachable}`);
});

t("決定18・20: 料金表の全料金は実費に戻る。ゆうパックの4つ（1,770・2,210・2,980・3,860円）とレターパックの9通・20通（5,400・12,000円）だけは1円多い", () => {
  need();
  const vals = [];
  for (let n = 1; n <= 30; n++) vals.push(SP.LETTERPACK_FEE_DEF * n);
  for (const arr of Object.values(SP.YUPACK_ROWS_DEF)) vals.push(...arr);
  const off = [...new Set(vals.filter((v) => M.inclOfExcl(M.exclOfIncl(v)) !== v))].sort((a, b) => a - b);
  assert.deepEqual(off, [1770, 2210, 2980, 3860, 5400, 12000]);
  for (const v of off) assert.equal(M.inclOfExcl(M.exclOfIncl(v)), v + 1, `${v}`);
});

// ---------- 3. 送料（決定18） ----------
t("決定18: 認定パートナー向けのレターパック1通（実費600円）は、送料欄546円・請求600円", () => {
  assert.equal(SF.taxExclOf(600), 546);
  const a = SF.autoShipFee({ office: false, method: "letterpack", packs: 1, letterpackFee: 600 });
  assert.equal(a.fee, 546);
  assert.equal(INV.invoiceTotals({ shipType: "dropship", items: [], shippingFee: a.fee }).total, 600);
  const y = SF.autoShipFee({ office: false, method: "yupack", yupackSize: "60", yupackRegion: "近畿", yupackFee: 820 });
  assert.equal(y.fee, 746);
  assert.equal(INV.invoiceTotals({ partnerEmail: "p@example.com", items: [], shippingFee: y.fee }).total, 820);
});

t("送料欄の自動入力（ship-fee-rules・supply.js）は money-rules.js の exclOfIncl と同じ答え", () => {
  need();
  for (let v = 0; v <= 30000; v += 7) assert.equal(SF.taxExclOf(v), M.exclOfIncl(v), `taxExclOf(${v})`);
});

// ---------- 4. 事業所向けの請求書の送料（決定21・N4） ----------
t("決定21（N4）: 事業所向けの請求書で、送料の税抜546円は税込600円・746円は820円に戻る", () => {
  assert.equal(INV.invoiceTotals({ items: [], shippingFee: 546 }).shipIncl, 600);
  assert.equal(INV.invoiceTotals({ items: [], shippingFee: 746 }).shipIncl, 820);
  const s = { items: [{ unitPrice: 64000, qty: 1 }], shippingFee: 546 };
  assert.equal(INV.invoiceTotals(s).total, 64600);
});

// ---------- 5. 発行済みの請求書は動かない ----------
t("送料のない事業所向けの請求・認定パートナー向けの請求は、まとめる前と同じ金額（無作為の2,000件）", () => {
  let seed = 7; const rnd = (n) => { seed = (seed * 1103515245 + 12345) % 2147483648; return seed % n; };
  for (let k = 0; k < 2000; k++) {
    const items = Array.from({ length: 1 + rnd(4) }, () => ({ unitPrice: rnd(60000) - (rnd(10) === 0 ? 20000 : 0), qty: 1 + rnd(3) }));
    const goods = items.reduce((a, i) => a + i.unitPrice * i.qty, 0);
    const o = INV.invoiceTotals({ items, shippingFee: 0 });
    const oo = OLD.officeTotals(goods);
    assert.deepEqual({ goodsExcl: o.goodsExcl, tax: o.tax, sub: o.sub, total: o.total }, oo, `事業所 ${JSON.stringify(items)}`);
    const ship = rnd(2) ? rnd(4000) : 0;
    const p = INV.invoiceTotals({ shipType: "dropship", items, shippingFee: ship });
    const pp = OLD.partnerTotals(goods, ship);
    assert.deepEqual({ goodsExcl: p.goodsExcl, tax: p.tax, sub: p.sub, total: p.total }, pp, `認定パートナー ${JSON.stringify(items)} 送料${ship}`);
  }
});

t("補助金の領収証の税の直し方（taxFnsOf）は money-rules.js と同じ答え", () => {
  need();
  const inc = SUB.taxFnsOf(true), exc = SUB.taxFnsOf(false);
  for (let v = 0; v <= 70000; v += 3) {
    assert.equal(inc.incl(v), v); assert.equal(inc.taxOf(v), M.taxOfIncl(v)); assert.equal(inc.exclOf(v), M.exclOfIncl(v));
    assert.equal(exc.incl(v), M.inclOfExcl(v)); assert.equal(exc.taxOf(v), M.taxOfExcl(v)); assert.equal(exc.exclOf(v), v);
  }
});

// ---------- 6. 計算は1か所だけ ----------
const TAX_CALC = /10\s*\/\s*110(?![\d])|100\s*\/\s*110(?![\d])|110\s*\/\s*100(?![\d])|\*\s*11\s*\/\s*10(?![\d])|\/\s*1\.10?(?![\d])|\*\s*1\.10?(?![\d])|\*\s*0?\.10?(?![\d])/;
const codeFiles = () => {
  const out = [];
  for (const dir of ["admin/js", "js", "functions"]) {
    const abs = new URL(`../${dir}/`, import.meta.url);
    if (!fs.existsSync(abs)) continue;
    for (const f of fs.readdirSync(abs)) if (/\.(m?js)$/.test(f)) out.push(`${dir}/${f}`);
  }
  // 画面の HTML に直接書いたスクリプトも見る（レビュー指摘・2026-12-12）
  for (const f of fs.readdirSync(new URL("../admin/", import.meta.url))) if (/\.html$/.test(f)) out.push(`admin/${f}`);
  return out;
};
const stripComment = (ln) => ln.replace(/\/\/.*$/, "");

t("税の計算（1.1・10/110・0.1・11/10 などの掛け算・割り算）は money-rules.js の外に無い（admin/js・js・functions・admin の HTML）", () => {
  const hits = [];
  for (const f of codeFiles()) {
    if (f === "admin/js/money-rules.js") continue;
    let inScript = !f.endsWith(".html"); // HTML は <script> の中だけを見る（説明文の中の式は拾わない）
    read(f).split("\n").forEach((ln, i) => {
      if (f.endsWith(".html")) {
        if (/<script\b(?![^>]*\bsrc=)[^>]*>/i.test(ln)) inScript = true;
        const was = inScript;
        if (/<\/script>/i.test(ln)) inScript = false;
        if (!was) return;
      }
      if (ln.trim().startsWith("//") || ln.trim().startsWith("*")) return;
      if (TAX_CALC.test(stripComment(ln))) hits.push(`${f}:${i + 1}`);
    });
  }
  assert.deepEqual(hits, [], `money-rules.js の外の税の計算: ${hits.join("・")}`);
});

t("見張りの正規表現の陽性・陰性の対照", () => {
  for (const s of ["x * 1.1", "Math.round(v/1.1)", "v * 10 / 110", "sub*0.1", "a / 1.1)", "x * 1.10", "v / 1.10", "e * 11 / 10", "x * 110 / 100", "v * 100 / 110", "s * .1", "s*0.10"])
    assert.ok(TAX_CALC.test(s), `拾うはず: ${s}`);
  for (const s of ["x * 1.15", "opacity: 0.12", "scale(1.1)", "x * 10 / 1100", "y * 0.15", "売上÷1.1", "x * 1.01", "v * 110", "n / 10"])
    assert.ok(!TAX_CALC.test(s), `拾わないはず: ${s}`);
});

const USES = {
  "admin/js/invoice-doc.js": /from "\.\/money-rules\.js"/,
  "admin/js/po-doc.js": /from "\.\/money-rules\.js"/,
  "admin/js/ship-fee-rules.js": /from "\.\/money-rules\.js"/,
  "admin/js/subsidy-amounts.js": /from "\.\/money-rules\.js"/,
  "admin/js/simulator-model.js": /from "\.\/money-rules\.js"/, // 2-2c で simulator.js から移した
  "admin/js/supply.js": /from "\/js\/money-rules\.js"/,
};
t("M1・M2: 税の計算をしていた6ファイルが money-rules.js を読み込んで使っている", () => {
  for (const [f, re] of Object.entries(USES)) {
    const src = read(f);
    assert.match(src, re, `${f} が money-rules.js を読み込んでいない`);
    const body = src.split("\n").filter((ln) => !/^\s*import\s/.test(ln)).join("\n"); // import の行のほかで使っているか
    assert.match(body, /\b(taxOfIncl|exclOfIncl|taxOfExcl|inclOfExcl)\b/, `${f} が money-rules.js の関数を使っていない`);
  }
});

t("supply.js は自前の taxExcl を持たない（送料の税抜は money-rules.js）", () => {
  assert.ok(!/function\s+taxExcl\s*\(/.test(read("admin/js/supply.js")));
});

const ng = results.filter((r) => !r.ok);
for (const r of ng) console.error(`NG: ${r.name} — ${r.msg}`);
if (ng.length) { console.error(`NG test-money-rules: ${results.length - ng.length}/${results.length} 合格`); process.exit(1); }
console.log(`OK test-money-rules: ${results.length} 件 合計: ${results.length}/${results.length} 合格`);
