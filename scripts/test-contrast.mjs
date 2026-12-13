// 文字色のコントラスト比（WCAG AA 4.5:1）の回帰テスト。依存なし。
// crm.css の :root から色を読み、主な「文字 × 背景」の組み合わせを計算で確かめる。
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const css = readFileSync(join(root, "admin/css/crm.css"), "utf8");
const rootBlock = css.match(/:root\s*\{([\s\S]*?)\}/)[1];
const v = {};
for (const m of rootBlock.matchAll(/--([\w-]+):\s*(#[0-9a-fA-F]{6})/g)) v[m[1]] = m[2];

const lum = (h) => {
  const c = [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16) / 255)
    .map((x) => (x <= 0.03928 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4));
  return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
};
const ratio = (a, b) => { const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p); return (x + 0.05) / (y + 0.05); };

const WHITE = "#FFFFFF", BLUE_SOFT = "#eaf3ff", YEL_SOFT = "#fff7e0";
const cases = [
  ["リンク文字(primary-dark) on 白", v["color-primary-dark"], WHITE],
  ["リンク文字 on 背景 bg", v["color-primary-dark"], v["color-bg"]],
  ["リンク文字 on primary-soft", v["color-primary-dark"], v["color-primary-soft"]],
  ["リンク文字 on warning-soft", v["color-primary-dark"], v["color-warning-soft"]],
  ["リンク文字 on 薄青", v["color-primary-dark"], BLUE_SOFT],
  ["リンク文字 on 薄黄", v["color-primary-dark"], YEL_SOFT],
  ["白 on primary-dark（ボタン・チップ・番号）", WHITE, v["color-primary-dark"]],
  ["警告の文字色 on warning-soft", v["color-warning-text"], v["color-warning-soft"]],
  ["警告の文字色 on 白", v["color-warning-text"], WHITE],
  ["本文 ink on 白", v["color-ink"], WHITE],
  ["補助文字 ink-muted on 白", v["color-ink-muted"], WHITE],
  ["補助文字 ink-muted on bg", v["color-ink-muted"], v["color-bg"]],
];
let bad = 0;
for (const [name, fg, bg] of cases) {
  if (!fg || !bg) { console.log(`NG  ${name}: 色が読めない`); bad++; continue; }
  const r = ratio(fg, bg);
  const ok = r >= 4.5;
  if (!ok) bad++;
  console.log(`${ok ? "ok" : "NG"}  ${name}: ${r.toFixed(2)}`);
}
// 文字に使ってはいけない組み合わせ（ブランド赤そのものは 4.5 に届かない）が、リンクに戻っていないか
if (/^a\s*\{[^}]*color:\s*var\(--color-primary\)\s*[;}]/m.test(css)) { console.log("NG  a の文字色が --color-primary に戻っている"); bad++; }
for (const sel of [".btn-primary", ".chip.new"]) {
  const mm = [...css.matchAll(new RegExp(sel.replace(/\./g, "\\.") + "\\s*\\{[^}]*\\}", "g"))];
  if (mm.some((m) => /background:\s*var\(--color-primary\)\s*;[^}]*color:\s*#fff/.test(m[0]))) { console.log(`NG  ${sel} が白文字 on primary`); bad++; }
}
console.log(bad ? `不合格 ${bad}件` : "合格");
process.exit(bad ? 1 : 0);
