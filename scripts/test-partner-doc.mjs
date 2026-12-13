// 認定パートナー向け「募集のご案内」（admin/js/partner-doc.js の briefingHTML）のテスト。node scripts/test-partner-doc.mjs
// 2026-12-12 CRM改良 2-2e（ズレ一覧 N10／計画書の決定28）。Firestore・エミュレータには触れない。
//
// 確かめること:
//   1. 卸価格は料金・送料設定（appConfig.settings.partnerPricing）から表にする。「パススルー」と書かない（N10）
//   2. 助成金の上限・伴走支援費・区分名は料金の正本 estimate-pricing.js から読む
//   3. 粗利の表は、見積もりと同じ computeAmounts（上限ぴったり）の売上（税別）から、
//      その件の台数で注文したときの卸価格を引いて出す。12/12 の本番の設定では、今までの資料と同じ数字になる
//   4. 卸価格が読めないときは、間違った数字の資料を作らない（画面は作るのを止めて知らせる）
//   5. 説明資料の部分（briefingHTML）に料金の数字を直書きしない
import assert from "node:assert/strict";
import fs from "node:fs";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const ROOT = new URL("../", import.meta.url);
const read = (p) => fs.readFileSync(new URL(p, ROOT), "utf8");
const EP = require("../functions/estimate-pricing.js");
let D = null;
try { D = await import("../admin/js/partner-doc.js"); } catch (e) { D = null; }
const { yen } = await import("../admin/js/money-format.js");

const results = [];
const t = async (name, fn) => {
  try { await fn(); results.push({ name, ok: true }); }
  catch (e) { results.push({ name, ok: false, msg: String(e.message || e).split("\n")[0].slice(0, 220) }); }
};
const need = (...names) => {
  assert.ok(D, "admin/js/partner-doc.js が読み込めない");
  for (const n of names) assert.equal(typeof D[n], "function", `${n} が公開されていない`);
};

// 本番の料金・送料設定（2026-12-04 更新・12/12 に読んだ値。税別・[1台, 2〜10台, 11〜30台, 31台〜]）
const PROD = {
  partnerPricing: {
    "cir415a-01": [8000, 8000, 8000, 8000],
    "cir315a-02": [4000, 4000, 3510, 3460],
    "cir315a-04": [4000, 4000, 3670, 3610],
  },
};
const P = { company: "テスト法人" };
const clone = (o) => JSON.parse(JSON.stringify(o));
// 正本を変えた写し（関数はそのまま・PLANS と ACCOMPANY_FEE だけ差し替え）
const epWith = ({ plans, fees, bt, usb }) => ({
  ...EP,
  PLANS: plans || EP.PLANS,
  ACCOMPANY_FEE: fees || EP.ACCOMPANY_FEE,
  BT_PRICE: bt || EP.BT_PRICE,
  USB_PRICE: usb || EP.USB_PRICE,
  computeAmounts: (k, b, u) => {
    // 差し替えた表で上限ぴったりにする（正本の computeAmounts と同じ式）
    const pl = (plans || EP.PLANS)[k], f = fees || EP.ACCOMPANY_FEE;
    const n = b + u, dev = (bt || EP.BT_PRICE) * b + (usb || EP.USB_PRICE) * u, acc = n > 0 ? (f[n] || f[pl.maxQty] || 0) : 0;
    const sub = dev + acc, disc = Math.max(0, sub - pl.limit);
    return { subsidyPartTotal: sub - disc };
  },
});
// 品番ごとの台数で段を決めた、1件の粗利の範囲（テスト側で独立に計算。段は supply-pricing.js の partnerTierIndex と同じ境目）
const tierOf = (q) => (q >= 31 ? 3 : q >= 11 ? 2 : q >= 2 ? 1 : 0);
const { exclOfIncl } = await import("../admin/js/money-rules.js");
function expectRange(ep, pp, key) {
  const max = ep.PLANS[key].maxQty, gp = [];
  for (let b = 0; b <= max; b++) for (let u = 0; b + u <= max; u++) {
    if (!(b + u)) continue;
    const sales = exclOfIncl(ep.computeAmounts(key, b, u, 0, 0).subsidyPartTotal);
    gp.push(sales - b * pp["cir415a-01"][tierOf(b)] - u * pp["cir315a-02"][tierOf(u)]);
  }
  return [Math.min(...gp), Math.max(...gp)];
}

await t("partner-doc.js が briefingPricing・briefingHTML を公開している", () => need("briefingPricing", "briefingHTML"));

await t("本番の設定では読めた扱い（ok）で、卸価格の表は設定の値そのまま", () => {
  need("briefingPricing");
  const r = D.briefingPricing(EP, PROD);
  assert.equal(r.ok, true, JSON.stringify(r.missing));
  assert.deepEqual(r.missing, []);
  assert.deepEqual(r.wholesale.map((w) => w.sku), ["cir415a-01", "cir315a-02", "cir315a-04"]);
  for (const w of r.wholesale) assert.deepEqual(w.prices, PROD.partnerPricing[w.sku], w.sku);
  assert.equal(r.tiers.length, 4);
});

await t("区分・上限・最大台数・伴走支援費は料金の正本から（並びは 訪問・通所 → 居住・入所 → その他）", () => {
  need("briefingPricing");
  const r = D.briefingPricing(EP, PROD);
  assert.deepEqual(r.plans.map((p) => p.key), ["houmon", "kyojyu", "other"]);
  for (const p of r.plans) {
    assert.equal(p.label, EP.PLANS[p.key].label);
    assert.equal(p.limit, EP.PLANS[p.key].limit);
    assert.equal(p.maxQty, EP.PLANS[p.key].maxQty);
  }
  assert.deepEqual(r.fees, Object.keys(EP.ACCOMPANY_FEE).map(Number).sort((a, b) => a - b).map((n) => [n, EP.ACCOMPANY_FEE[n]]));
});

await t("粗利は 12/12 に計算し直した値（上限ぴったりの売上〔税別〕− その件の台数で注文した卸価格）", () => {
  need("briefingPricing");
  const r = D.briefingPricing(EP, PROD);
  const by = Object.fromEntries(r.profit.map((x) => [x.key, [x.min, x.max]]));
  assert.deepEqual(by, { houmon: [34182, 54182], kyojyu: [34000, 46000], other: [30182, 34182] });
});

await t("粗利の表の文字は、今までの資料と同じ（約 ¥34,000〜¥54,000 など・千円未満は切り捨て）", () => {
  need("briefingHTML");
  const h = D.briefingHTML(P, PROD, EP);
  for (const s of ["約 ¥34,000〜¥54,000", "約 ¥34,000〜¥46,000", "約 ¥30,000〜¥34,000"]) assert.ok(h.includes(s), s);
});

await t("「パススルー」と仕入値（約¥3,490・約¥7,520）を書かない（N10）", () => {
  need("briefingHTML");
  const h = D.briefingHTML(P, PROD, EP);
  assert.ok(!/パススルー/.test(h), "パススルー が残っている");
  assert.ok(!/7,520|3,490/.test(h), "AB Circle の仕入値が残っている");
  assert.ok(!/パススルー/.test(read("admin/js/partner-doc.js")), "partner-doc.js に パススルー が残っている");
});

await t("卸価格の表に、設定の12の値と4つの段が出る", () => {
  need("briefingHTML");
  const h = D.briefingHTML(P, PROD, EP);
  for (const [sku, arr] of Object.entries(PROD.partnerPricing)) for (const v of arr) assert.ok(h.includes(`<td>${yen(v)}</td>`), `${sku} ${v}`);
  for (const s of ["1台", "2〜10台", "11〜30台", "31台〜"]) assert.ok(h.includes(`<th>${s}</th>`), s);
});

await t("助成金の上限の表と伴走支援費は正本の値（区分名も正本のまま）", () => {
  need("briefingHTML");
  const h = D.briefingHTML(P, PROD, EP);
  for (const k of ["houmon", "kyojyu", "other"]) {
    assert.ok(h.includes(EP.PLANS[k].label), EP.PLANS[k].label);
    assert.ok(h.includes(`<td>${yen(EP.PLANS[k].limit)}</td><td>${EP.PLANS[k].maxQty}台</td>`), k);
  }
  for (const [n, f] of Object.entries(EP.ACCOMPANY_FEE)) assert.ok(h.includes(`${n}台${yen(f)}`), `伴走支援費 ${n}台`);
});

await t("設定の卸価格を変えると、表と粗利が変わる（直書きでない）", () => {
  need("briefingPricing", "briefingHTML");
  const s = clone(PROD); s.partnerPricing["cir415a-01"] = [9000, 9000, 9000, 9000];
  const r = D.briefingPricing(EP, s);
  assert.equal(r.profit.find((x) => x.key === "houmon").min, 34182 - 3000); // BT×3 が 1台 1,000円高い
  const h = D.briefingHTML(P, s, EP);
  assert.ok(h.includes(`<td>${yen(9000)}</td>`));
});

await t("正本の上限・伴走支援費を変えると、表と粗利が変わる（直書きでない）", () => {
  need("briefingPricing", "briefingHTML");
  const plans = clone(EP.PLANS); plans.other.limit = 47300;
  const fees = { ...EP.ACCOMPANY_FEE, 1: 61000 };
  const ep = epWith({ plans, fees });
  const h = D.briefingHTML(P, PROD, ep);
  assert.ok(h.includes(`<td>${yen(47300)}</td>`), "上限");
  assert.ok(h.includes(`1台${yen(61000)}`), "伴走支援費");
  const r = D.briefingPricing(ep, PROD);
  assert.deepEqual([r.profit.find((x) => x.key === "other").min, r.profit.find((x) => x.key === "other").max], [43000 - 8000, 43000 - 4000]);
});

await t("卸価格の段は、出荷の単価と同じく品番ごとの台数で決める（BT×1＋USB×2 なら BT は1台の段・USB は2〜10台の段）", () => {
  need("briefingPricing");
  const s = clone(PROD); s.partnerPricing["cir415a-01"] = [20000, 8000, 8000, 8000];
  const r = D.briefingPricing(EP, s);
  const h = r.profit.find((x) => x.key === "houmon");
  assert.deepEqual([h.min, h.max], expectRange(EP, s.partnerPricing, "houmon"));
  assert.equal(h.min, 30182, "BT×1＋USB×2（BT 20,000＋USB 4,000×2）が最小");
  for (const k of ["kyojyu", "other"]) {
    const x = r.profit.find((y) => y.key === k);
    assert.deepEqual([x.min, x.max], expectRange(EP, s.partnerPricing, k), k);
  }
});

await t("卸価格の値は1円以上の整数だけ読めた扱い（数字の文字は可・true と小数は不可・5つ以上は先頭4つ）", () => {
  need("briefingPricing");
  const a = clone(PROD); a.partnerPricing["cir415a-01"] = ["8000", "8000", "8000", "8000"];
  assert.equal(D.briefingPricing(EP, a).ok, true, "数字の文字");
  const b = clone(PROD); b.partnerPricing["cir415a-01"] = [true, 8000, 8000, 8000];
  assert.equal(D.briefingPricing(EP, b).ok, false, "true");
  const c = clone(PROD); c.partnerPricing["cir415a-01"] = [8000.4, 8000, 8000, 8000];
  assert.equal(D.briefingPricing(EP, c).ok, false, "小数");
  const d = clone(PROD); d.partnerPricing["cir415a-01"] = [8000, 8000, 8000, 8000, 1];
  const r = D.briefingPricing(EP, d);
  assert.equal(r.ok, true); assert.deepEqual(r.wholesale[0].prices, [8000, 8000, 8000, 8000]);
  const e = clone(PROD); e.partnerPricing["cir415a-01"] = ["", 8000, 8000, 8000];
  assert.equal(D.briefingPricing(EP, e).ok, false, "空の文字");
});

await t("卸価格の表は、行ごとに品名と設定の4つの値が対応している", () => {
  need("briefingPricing", "briefingHTML");
  const r = D.briefingPricing(EP, PROD), h = D.briefingHTML(P, PROD, EP);
  const want = { "cir415a-01": /Bluetooth/, "cir315a-02": /Type-A/, "cir315a-04": /Type-C/ };
  for (const w of r.wholesale) {
    assert.match(w.label, want[w.sku], `${w.sku} の品名`);
    assert.ok(h.includes(`<tr><td>${w.label}</td>${PROD.partnerPricing[w.sku].map((v) => `<td>${yen(v)}</td>`).join("")}</tr>`), `${w.sku} の行`);
  }
});

await t("出力の金額は、正本と設定の値と、そこから計算した粗利だけ（ありえない値に差し替えて確かめる）", () => {
  need("briefingPricing", "briefingHTML");
  const plans = clone(EP.PLANS); plans.houmon.limit = 91357; plans.kyojyu.limit = 82463; plans.other.limit = 73571;
  const ep = epWith({ plans, fees: { 1: 81111, 2: 72222, 3: 63333 }, bt: 17777, usb: 16666 });
  const s = { partnerPricing: {
    "cir415a-01": [11111, 10101, 9091, 8081], "cir315a-02": [7171, 6161, 5151, 4141], "cir315a-04": [7272, 6262, 5252, 4242] } };
  const r = D.briefingPricing(ep, s), h = D.briefingHTML(P, s, ep);
  const t3 = (x) => Math.trunc(x / 1e3) * 1e3;
  const allowed = new Set([0, ...Object.values(plans).map((p) => p.limit), 81111, 72222, 63333,
    ...Object.values(s.partnerPricing).flat(), ...r.profit.flatMap((x) => [t3(x.min), t3(x.max)])].map((v) => yen(v)));
  const text = h.replace(/<style>[\s\S]*?<\/style>/, "");
  const amounts = text.match(/[−-]?¥[\d,]+/g) || [];
  assert.ok(amounts.length > 20, `金額が少ない: ${amounts.length}`);
  const stray = amounts.filter((a) => !allowed.has(a));
  assert.deepEqual(stray, [], `正本・設定に無い金額: ${stray.join(" ")}`);
  const bare = (text.match(/(?<!¥|[\d,])\d{1,3}(,\d{3})+/g) || []);
  assert.deepEqual(bare, [], `¥ の付かない3桁区切り: ${bare.join(" ")}`);
  assert.ok(!/\d[\d,]*\s*円/.test(text), "「○円」の書き方がある");
  assert.ok(!/[０-９]/.test(text), "全角の数字がある");
});

await t("卸価格が読めないとき（設定なし・品番が欠ける・0円・段が足りない）は ok にしない", () => {
  need("briefingPricing");
  assert.deepEqual(D.briefingPricing(EP, {}).missing, ["cir415a-01", "cir315a-02", "cir315a-04"]);
  assert.equal(D.briefingPricing(EP, {}).missingLabels.length, 3);
  assert.match(D.briefingPricing(EP, {}).missingLabels.join("・"), /Bluetooth.*Type-A.*Type-C/);
  assert.equal(D.briefingPricing(EP, undefined).ok, false);
  const a = clone(PROD); delete a.partnerPricing["cir315a-04"];
  assert.deepEqual(D.briefingPricing(EP, a).missing, ["cir315a-04"]);
  const b = clone(PROD); b.partnerPricing["cir315a-02"] = [4000, 0, 3510, 3460];
  assert.deepEqual(D.briefingPricing(EP, b).missing, ["cir315a-02"]);
  const c = clone(PROD); c.partnerPricing["cir415a-01"] = [8000, 8000, 8000];
  assert.deepEqual(D.briefingPricing(EP, c).missing, ["cir415a-01"]);
  const d = clone(PROD); d.partnerPricing["cir415a-01"] = [8000, "x", 8000, 8000];
  assert.equal(D.briefingPricing(EP, d).ok, false);
  assert.equal(D.briefingPricing(EP, b).profit, null, "読めないときは粗利を出さない");
});

await t("読めないときの資料は、金額の代わりに知らせを出し、落ちない（正本が無いときも）", () => {
  need("briefingHTML");
  const h = D.briefingHTML(P, {}, EP);
  assert.match(h, /料金・送料設定/);
  assert.ok(!/約 ¥/.test(h), "粗利を出している");
  const h2 = D.briefingHTML(P, PROD, undefined);
  assert.match(h2, /estimate-pricing/);
  assert.ok(!/約 ¥/.test(h2));
});

await t("「お申し込み・お問い合わせ」の担当・連絡先は設定から（2026-12-13 2-6c）・空なら知らせを出す", () => {
  need("briefingHTML");
  const s = { ...PROD, partnerContactName: "山田 太郎", partnerContactEmail: "kjk-staff@tadakayo.jp", partnerContactPhone: "050-8894-9502" };
  const h = D.briefingHTML(P, s, EP);
  assert.match(h, /担当：山田 太郎 ／ kjk-staff@tadakayo\.jp/);
  assert.match(h, /TEL：050-8894-9502/);
  assert.ok(!/yoshinao-tsukuda@/.test(h), "個人のメールを出している");
  const h2 = D.briefingHTML(P, PROD, EP);
  assert.match(h2, /認定パートナー向け資料の担当/);
  assert.ok(!/担当：/.test(h2), "設定が空なのに担当を出している");
  const adm = read("admin/js/partner-admin.js");
  assert.match(adm, /partnerContact\(appSettings\)[\s\S]{0,120}missingPeopleMessage\(ct\.missing, "説明資料"\)/, "画面で作る前に止めていない");
});

await t("説明資料の部分（金額の計算と briefingHTML・コメントを除く）に料金の数字を直書きしていない", () => {
  const src = read("admin/js/partner-doc.js");
  const i = src.indexOf("// ---- 説明資料の金額");
  assert.ok(i > 0 && src.indexOf("export function briefingHTML") > i, "説明資料の金額の印が見つからない");
  const body = src.slice(i).split("\n").filter((l) => !/^\s*\/\//.test(l)).join("\n");
  const hits = body.match(/¥\s*[1-9][\d,]*|(?<![\d#])\d{1,3},\d{3}(?!\d)|(?<![\d#\w])[1-9]\d{3,}(?![\d年])/g) || [];
  assert.deepEqual(hits, [], `直書き: ${hits.join(" ")}`);
});

await t("画面（partner-admin）は、卸価格が読めないと説明資料を作らずに知らせる", () => {
  const src = read("admin/js/partner-admin.js");
  const i = src.indexOf("function openDoc(");
  const body = src.slice(i, src.indexOf("\nfunction ", i + 10));
  assert.match(body, /briefingPricing\(window\.EstimatePricing,\s*appSettings\)/);
  assert.match(body, /\.ok\)/);
  assert.match(body, /alert\(/);
  assert.match(body, /missingLabels/, "欠けた卸価格を品名で知らせていない");
  assert.match(body, /if\(appSettingsError\)/, "設定の読み込み失敗を分けて知らせていない");
  assert.match(src, /appSettingsError = loaded\.error/, "設定の読み込み失敗を覚えていない（2-3 から settings-load.js の readSettings）");
  assert.match(body, /briefingHTML\(p,\s*appSettings,\s*window\.EstimatePricing\)/);
});

await t("画面（partner-admin.html）は料金の正本 estimate-pricing.js を、画面の部品より先に読む", () => {
  const h = read("admin/partner-admin.html");
  const ep = h.indexOf('<script src="/js/estimate-pricing.js"></script>');
  const pa = h.indexOf('src="/js/partner-admin.js"');
  assert.ok(ep > 0, "estimate-pricing.js を読んでいない");
  assert.ok(ep < pa, "partner-admin.js より後に読んでいる");
});

await t("協定書（agreementHTML）は今回変えていない（設定の値の使い方がそのまま）", () => {
  need("agreementHTML");
  const h = D.agreementHTML(P, { poIssuerName: "甲名", poIssuerAddr: "甲住所", poIssuerRep: "代表" });
  assert.ok(h.includes("甲名") && h.includes("甲住所") && h.includes("テスト法人"));
  assert.ok(h.includes("¥3,000〜¥5,000"), "任意寄付の目安");
});

const ng = results.filter((r) => !r.ok);
for (const r of ng) console.error(`NG: ${r.name} — ${r.msg}`);
if (ng.length) { console.error(`NG test-partner-doc: ${results.length - ng.length}/${results.length} 合格`); process.exit(1); }
console.log(`OK test-partner-doc: ${results.length} 件 合計: ${results.length}/${results.length} 合格`);
