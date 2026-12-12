// 円の表示の正本 admin/js/money-format.js のテスト。node scripts/test-money-format.mjs
// 2026-12-12 CRM改良 2-2b（ズレ一覧 M5／計画書の決定22・23）。Firestore・エミュレータには触れない。
//
// 確かめること:
//   1. 円の表示は「¥1,234,567」。桁区切りは Intl に頼らず付ける（Functions の実行環境でも同じ答えにする）
//   2. マイナスは「−¥1,000」（U+2212 を ¥ の前。決定22）
//   3. 空（未入力・数字でない）は既定で「¥0」。会計は「未確認」、報告書は空も0も「—」（決定23＝今の見え方を残す）
//   4. 小数は円単位に四捨五入する（「¥1,234.5」「¥NaN」は出さない）
//   5. Functions の写し functions/money-format.js（CommonJS）は、画面の正本と同じ答えを返す
//   6. 画面と Functions で共有する pm-discount・manual-support-fee の写し（.mjs）からも読める
//   7. 円の表示関数は money-format.js の外で定義しない（admin/js・functions・admin の HTML）。その場で「¥」を付けて整形もしない
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const ROOT = new URL("../", import.meta.url);
const read = (p) => fs.readFileSync(new URL(p, ROOT), "utf8");
let F = null, FF = null;
try { F = await import("../admin/js/money-format.js"); } catch (e) { F = null; }
try { FF = require("../functions/money-format.js"); } catch (e) { FF = null; }

const results = [];
const t = async (name, fn) => {
  try { await fn(); results.push({ name, ok: true }); }
  catch (e) { results.push({ name, ok: false, msg: String(e.message || e).split("\n")[0].slice(0, 220) }); }
};
const need = () => assert.ok(F, "admin/js/money-format.js が読み込めない（まだ無い）");
const needF = () => assert.ok(FF, "functions/money-format.js が読み込めない（まだ無い）");
const MINUS = "\u2212";

// ---------- 1〜4. 部品そのもの ----------
await t("money-format.js がある・import が無い（Node のテストからも画面からも読める）", () => {
  need();
  assert.ok(!/^\s*import\s/m.test(read("admin/js/money-format.js")), "import がある");
});

await t("基本の形: ¥ と3桁ごとのカンマ", () => {
  need();
  const cases = [[0, "¥0"], [5, "¥5"], [999, "¥999"], [1000, "¥1,000"], [30200, "¥30,200"], [1234567, "¥1,234,567"], [123456789012, "¥123,456,789,012"], ["1200", "¥1,200"]];
  for (const [n, want] of cases) assert.equal(F.yen(n), want, `yen(${JSON.stringify(n)})`);
});

await t("決定22: マイナスは −¥1,000（U+2212 を ¥ の前）", () => {
  need();
  assert.equal(F.yen(-1000), `${MINUS}¥1,000`);
  assert.equal(F.yen(-5), `${MINUS}¥5`);
  assert.equal(F.yen("-1234567"), `${MINUS}¥1,234,567`);
  assert.ok(!F.yen(-1000).includes("-"), "半角のハイフンを使っている");
});

await t("小数は円単位に四捨五入（¥1,234.5 は出さない）・−0 は ¥0", () => {
  need();
  assert.equal(F.yen(1234.5), "¥1,235");
  assert.equal(F.yen(1234.4), "¥1,234");
  assert.equal(F.yen(-0.4), "¥0");
  assert.equal(F.yen(-1000.6), `${MINUS}¥1,001`);
  assert.equal(F.yen(-1234.5), `${MINUS}¥1,235`, ".5 は正負で対称に丸める");
  assert.equal(F.yen(0.5), "¥1");
});

await t("決定23: 空・数字でない値は既定で ¥0（¥NaN は出さない）", () => {
  need();
  for (const n of [null, undefined, "", "abc", NaN, Infinity, -Infinity, {}]) assert.equal(F.yen(n), "¥0", `yen(${String(n)})`);
});

await t("決定23: 会計は空を「未確認」（0円は ¥0・マイナスは −¥）", () => {
  need();
  assert.equal(F.yenOrUnconfirmed(null), "未確認");
  assert.equal(F.yenOrUnconfirmed(undefined), "未確認");
  assert.equal(F.yenOrUnconfirmed(0), "¥0");
  assert.equal(F.yenOrUnconfirmed(-300), `${MINUS}¥300`);
  assert.equal(F.yenOrUnconfirmed(12000), "¥12,000");
  assert.equal(F.yenOrUnconfirmed(""), "¥0", "以前の会計の画面と同じ（未確認は null・undefined だけ）");
  assert.equal(F.yenOrUnconfirmed("abc"), "¥0");
});

await t("決定23: 報告書は空も0も「—」", () => {
  need();
  for (const n of [null, undefined, "", 0]) assert.equal(F.yenOrDash(n), "—", `yenOrDash(${String(n)})`);
  assert.equal(F.yenOrDash(48000), "¥48,000");
});

await t("関数として渡しても（map の2番目の引数が来ても）壊れない", () => {
  need();
  assert.deepEqual([1000, -2, null].map(F.yen), ["¥1,000", `${MINUS}¥2`, "¥0"]);
  assert.deepEqual([0, null].map(F.yenOrDash), ["—", "—"]);
});

// ---------- 5. Functions の写し ----------
const SAMPLES = (() => {
  const xs = [null, undefined, "", "abc", NaN, Infinity, 0, -0, 0.5, -0.5, 1.5, -1.5, 999, 1000, -1000, "1200", "-77", 123456789012];
  for (let v = -200000; v <= 200000; v += 997) xs.push(v);
  let s = 12345; for (let i = 0; i < 2000; i++) { s = (s * 1103515245 + 12345) % 2147483648; xs.push((s % 20000000) / 100 - 100000); }
  return xs;
})();
await t("Functions の写し functions/money-format.js が画面の正本と同じ答え（3つの関数・約2,400値）", () => {
  need(); needF();
  for (const fn of ["yen", "yenOrUnconfirmed", "yenOrDash"]) {
    assert.equal(typeof FF[fn], "function", `functions 側に ${fn} が無い`);
    for (const x of SAMPLES) assert.equal(FF[fn](x), F[fn](x), `${fn}(${String(x)})`);
  }
});

// ---------- 6. 共有の写し（.mjs）から読める ----------
await t("pm-discount・manual-support-fee の yenText は yen と同じ答え（画面の正本と Functions の写しの両方）", async () => {
  need(); needF();
  for (const p of ["../admin/js/pm-discount.js", "../functions/pm-discount.mjs", "../admin/js/manual-support-fee.js", "../functions/manual-support-fee.mjs"]) {
    const m = await import(p);
    for (const x of [0, 30200, -1000, 1234.5, null]) assert.equal(m.yenText(x), F.yen(x), `${p} yenText(${String(x)})`);
  }
});

// ---------- 7. 定義は1か所・その場で ¥ を付けない ----------
const DEF = /\bfunction\s+(yen|fmtYen|yenText|yenH|yenL|jpy)\s*\(|\b(const|let|var)\s+(yen|fmtYen|yenText|yenH|yenL|jpy)\s*=/;
const INLINE = /(["'`]¥["'`]\s*\+)|¥\$\{/; // 「¥${yen(x)}」も ¥ が二重になるので拾う
// 見積もりの価格ロジックは公開ページ（js/estimate-pricing.js・普通のスクリプト）と3つで同じ中身のため、部品を読み込めない（ズレ一覧 N9）。
// 表示するのは正の整数（助成金の上限・報酬の下限・伴走支援費）だけで、見え方は yen と同じ。
const OWN = new Set(["admin/js/money-format.js", "functions/money-format.js", "admin/js/estimate-pricing.js", "functions/estimate-pricing.js"]);
function scanFiles() {
  const out = [];
  for (const d of ["admin/js", "functions"]) for (const f of fs.readdirSync(new URL(`${d}/`, ROOT))) if (/\.(m?js)$/.test(f)) out.push(`${d}/${f}`);
  for (const f of fs.readdirSync(new URL("admin/", ROOT))) if (/\.html$/.test(f)) out.push(`admin/${f}`);
  return out;
}
function scan(re) {
  const hits = [];
  for (const f of scanFiles()) {
    if (OWN.has(f)) continue;
    let inScript = !f.endsWith(".html"); // HTML は <script> の中だけを見る
    read(f).split("\n").forEach((ln, i) => {
      if (f.endsWith(".html")) {
        if (/<script\b(?![^>]*\bsrc=)[^>]*>/i.test(ln)) inScript = true;
        const was = inScript;
        if (/<\/script>/i.test(ln)) inScript = false;
        if (!was) return;
      }
      const tr = ln.trim();
      if (tr.startsWith("//") || tr.startsWith("*")) return;
      const code = ln.replace(/\/\/.*$/, "");
      if (re.test(code)) hits.push(`${f}:${i + 1}`);
    });
  }
  return hits;
}
await t("M5: 円の表示関数を money-format.js の外で定義していない（admin/js・functions・admin の HTML）", () => {
  const hits = scan(DEF);
  assert.deepEqual(hits, [], `自前の定義: ${hits.join("・")}`);
});
await t("M5: その場で「¥」を付けて整形していない（yen を通す）", () => {
  const hits = scan(INLINE);
  assert.deepEqual(hits, [], `その場の整形: ${hits.join("・")}`);
});
await t("見張りの対照: 定義とその場の整形を拾う・拾わない", () => {
  for (const s of ["function yen(n){", "const yen = (n) =>", "const jpy = (n) => 1", "let yenText=", "x = \"¥\" + n", "`¥${fmtNum(n)}`", "`¥${n.toLocaleString()}`", "`¥${yen(n)}`"])
    assert.ok(DEF.test(s) || INLINE.test(s), `拾うはず: ${s}`);
  for (const s of ["import { yen } from \"./money-format.js\";", "`${yen(n)}`", "`(${yenOrDash(x)})`", "const yenTotal = 3", "label: \"金額（¥）\""])
    assert.ok(!DEF.test(s) && !INLINE.test(s), `拾わないはず: ${s}`);
});

// ---------- 読み込み（置き換えた所が money-format を使っている） ----------
const USES = {
  "admin/js/accounting.js": "yenOrUnconfirmed", "admin/js/accounting-pdf.js": "yenOrUnconfirmed", "admin/js/report.js": "yenOrDash",
};
for (const f of ["bank-import", "case-complete-check", "case-detail", "dashboard", "furikomi-guide", "invoice-doc", "order-consent", "order-consent-view",
  "pm-discount", "manual-support-fee", "po-doc", "pricing", "quote-admin", "quote-doc", "quote-group-doc", "record-gaps", "ship-fee-rules",
  "simulator", "subsidy-guide", "supply", "supply-print", "supply-rules"]) USES[`admin/js/${f}.js`] ||= "yen";
await t("円の表示をしていた25ファイルが money-format.js を読み込んでいる（会計は未確認・報告書は—の形）", () => {
  for (const [f, name] of Object.entries(USES)) {
    const src = read(f);
    assert.match(src, new RegExp(`import \\{[^}]*\\b${name}\\b[^}]*\\} from "\\./money-format\\.js"`), `${f} が money-format.js の ${name} を読み込んでいない`);
  }
});
await t("Functions は functions/money-format.js を使う（index.js・below-standard-watch.js）・fmtNum を自前で持たない", () => {
  for (const f of ["functions/index.js", "functions/below-standard-watch.js"]) assert.match(read(f), /require\("\.\/money-format(\.js)?"\)/, `${f} が money-format を読み込んでいない`);
  assert.ok(!/function\s+fmtNum\s*\(/.test(read("functions/index.js")), "index.js に fmtNum が残っている");
});

const ng = results.filter((r) => !r.ok);
for (const r of ng) console.error(`NG: ${r.name} — ${r.msg}`);
if (ng.length) { console.error(`NG test-money-format: ${results.length - ng.length}/${results.length} 合格`); process.exit(1); }
console.log(`OK test-money-format: ${results.length} 件 合計: ${results.length}/${results.length} 合格`);
