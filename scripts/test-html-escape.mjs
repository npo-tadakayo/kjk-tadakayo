// HTML の文字の置き換え（エスケープ）の正本 admin/js/html-escape.js のテスト — 2026-12-13 CRM改良 2-7（ズレ一覧 M7）
//
// 次田さんの決定（12/13）
//   1. 画面の JS のエスケープは admin/js/html-escape.js の esc 1つにする。& < > " ' の5文字を置き換え、
//      空にするのは null と undefined だけ（0 は「0」・false は「false」）
//   2. 公開の承諾書ページ js/order-consent-page.js（import できない普通のスクリプト）は自前の関数を残し、中身を同じ5文字にそろえる
// 実行: node scripts/test-html-escape.mjs
import fs from "node:fs";
import path from "node:path";
import vm from "node:vm";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const src = (p) => fs.readFileSync(path.join(ROOT, p), "utf8");
let pass = 0, fail = 0;
const eq = (got, want, name) => {
  const ok = JSON.stringify(got) === JSON.stringify(want);
  if (ok) pass++; else { fail++; console.log(`✗ ${name}\n   got : ${JSON.stringify(got)}\n   want: ${JSON.stringify(want)}`); }
};
const ok = (c, name) => eq(!!c, true, name);

let H = null;
try { H = await import(path.join(ROOT, "admin/js/html-escape.js")); } catch (e) { H = null; }
ok(H && typeof H.esc === "function", "admin/js/html-escape.js が esc を公開している");

const CASES = [
  [`<a href="x" title='y'>A&B</a>`, "&lt;a href=&quot;x&quot; title=&#39;y&#39;&gt;A&amp;B&lt;/a&gt;", "5文字を置き換える"],
  ["&amp;", "&amp;amp;", "すでに置き換えた文字ももう一度置き換える（二重にしない工夫はしない）"],
  [null, "", "null は空"],
  [undefined, "", "undefined は空"],
  [0, "0", "0 は「0」"],
  [false, "false", "false は「false」"],
  [12345, "12345", "数字はそのまま"],
  ["介護情報基盤", "介護情報基盤", "日本語はそのまま"],
];
if (H) for (const [v, want, name] of CASES) eq(H.esc(v), want, `esc: ${name}`);

// 公開の承諾書ページの自前の関数も同じ答え（普通のスクリプトなので vm で関数だけ取り出す）
{
  const page = src("js/order-consent-page.js");
  const m = page.match(/function esc\(t\) \{[\s\S]*?\n  \}/);
  ok(m, "公開の承諾書ページに自前の esc がある");
  if (m) {
    const ctx = {};
    vm.runInNewContext(`${m[0]}; this.esc = esc;`, ctx);
    for (const [v, want, name] of CASES) eq(ctx.esc(v), want, `公開ページの esc: ${name}`);
  }
}

// 画面の JS（admin/js）に自前のエスケープ関数の定義が無い（正本の html-escape.js を除く）
const walk = (d) => fs.readdirSync(path.join(ROOT, d), { withFileTypes: true })
  .flatMap((e) => e.isDirectory() ? walk(path.join(d, e.name)) : (/\.m?js$/.test(e.name) ? [path.join(d, e.name)] : []));
const DEF = /\bfunction\s+(esc|escHtml|escapeHtml|escAttr)\b|\b(const|let|var)\s+(esc|escHtml|escapeHtml|escAttr)\s*=/;
const defs = walk("admin/js").filter((f) => !f.endsWith("html-escape.js"))
  .flatMap((f) => src(f).split("\n").map((l, i) => [f, i + 1, l]).filter(([, , l]) => DEF.test(l) && !l.trim().startsWith("//")))
  .map(([f, n]) => `${f}:${n}`);
eq(defs, [], "admin/js に自前のエスケープ関数の定義が無い");
// 名前の違う関数・その場の置き換えも無い（中身で探す・2-7 レビュー低1・低2）
const inline = walk("admin/js").filter((f) => !f.endsWith("html-escape.js"))
  .flatMap((f) => src(f).split("\n").map((l, i) => [f, i + 1, l])
    .filter(([, , l]) => !l.trim().startsWith("//") && /\.replace\(\/&\/g,\s*["']&amp;["']\)|\.replace\(\/<\/g,\s*["']&lt;["']\)|\/\[&<>"']*\]\/g/.test(l)))
  .map(([f, n]) => `${f}:${n}`);
eq(inline, [], "admin/js に & や < の自前の置き換えが無い");

// 呼ぶ側が渡さないときも、発送の段の目印はエスケープする（以前の既定は何も置き換えなかった）
{
  const cs = src("admin/js/case-ship-step.js");
  ok(/const escFn = opts\.esc \|\| esc;/.test(cs), "case-ship-step.js の既定は正本の esc");
}

console.log(`HTML の文字の置き換え: ${pass} 件合格 / ${fail} 件不合格`);
process.exit(fail ? 1 : 0);
