// 画面の JS（admin/js・js）の構文チェック — 2026-12-13 CRM改良 2-7
//
// なぜ: 経理への期末報告の画面（admin/js/accounting.js）は、同じ所で const F を2回宣言していて、
//   11/30 に作ってから構文エラーでモジュール全体が読み込めなかった。テストはファイルを文字列として読むだけだったので気づけなかった。
// やること: 1ファイルずつ node --check にかける。import / export のあるものは ES モジュール（.mjs）、
//   無いもの（sidebar.js・公開の承諾書ページなど普通のスクリプト）はスクリプト（.cjs）として確かめる。
//   import 先は読み込まない（構文だけを見る）ので、Firebase や /js/... の場所が無くても動く。
// 実行: node scripts/test-js-syntax.mjs
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const walk = (d) => fs.readdirSync(path.join(ROOT, d), { withFileTypes: true })
  .flatMap((e) => e.isDirectory() ? walk(path.join(d, e.name)) : (/\.m?js$/.test(e.name) ? [path.join(d, e.name)] : []));
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "kjk-js-syntax-"));
process.on("exit", () => { try { fs.rmSync(tmp, { recursive: true, force: true }); } catch { /* 片付けの失敗は無視 */ } });

const files = [...walk("admin/js"), ...walk("js")];
const bad = [];
files.forEach((f, i) => {
  const src = fs.readFileSync(path.join(ROOT, f), "utf8");
  const isModule = /^\s*(import|export)\b/m.test(src) || f.endsWith(".mjs");
  const p = path.join(tmp, `${i}${isModule ? ".mjs" : ".cjs"}`);
  fs.writeFileSync(p, src);
  const r = spawnSync(process.execPath, ["--check", p], { encoding: "utf8" });
  if (r.status !== 0) {
    const msg = (r.stderr || "").split("\n").filter((l) => /Error/.test(l))[0] || "構文エラー";
    const line = ((r.stderr || "").match(/\.c?m?js:(\d+)/) || [])[1];
    bad.push(`${f}${line ? ":" + line : ""} ${msg.trim()}`);
  }
});
if (bad.length) console.log(bad.map((b) => `✗ ${b}`).join("\n"));
console.log(`画面の JS の構文: ${files.length - bad.length}/${files.length} 件合格`);
process.exit(bad.length ? 1 : 0);
