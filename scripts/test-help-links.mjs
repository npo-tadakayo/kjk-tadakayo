// 案件詳細の「?」リンクの対応表（admin/js/help-links.js）のテスト。node scripts/test-help-links.mjs
// ・すべての行き先が admin/manual.html に id="s-…" として実在する
// ・区切り（PROGRESS_STEPS）とタブ（case-detail.html の data-tab）のキーをすべて覆っている
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { STEP_HELP, TAB_HELP, stepHelp, tabHelp, helpLinkHtml } from "../admin/js/help-links.js";
import { PROGRESS_STEPS } from "../admin/js/case-progress.js";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const manual = fs.readFileSync(path.join(ROOT, "admin/manual.html"), "utf8");
const detail = fs.readFileSync(path.join(ROOT, "admin/case-detail.html"), "utf8");
const ids = new Set([...manual.matchAll(/\bid="(s-[a-z0-9-]+)"/g)].map((m) => m[1]));

let n = 0;
const t = (name, fn) => { fn(); n++; console.log("ok -", name); };

t("区切りのキーを全部覆っている", () => {
  for (const s of PROGRESS_STEPS) assert.ok(STEP_HELP[s.key], `区切り ${s.key} の行き先が無い`);
  assert.deepEqual(Object.keys(STEP_HELP).sort(), PROGRESS_STEPS.map((s) => s.key).sort(), "表に余計な区切りがある");
});
t("タブのキーを全部覆っている（case-detail.html の data-tab）", () => {
  const tabs = [...detail.matchAll(/<button[^>]*class="tab[^"]*"[^>]*data-tab="([a-z]+)"/g)].map((m) => m[1]);
  assert.ok(tabs.length >= 8, `タブが読めていない: ${tabs}`);
  for (const k of tabs) assert.ok(TAB_HELP[k], `タブ ${k} の行き先が無い`);
  assert.deepEqual(Object.keys(TAB_HELP).sort(), [...tabs].sort(), "表に余計なタブがある");
});
t("行き先の id が manual.html に実在する", () => {
  for (const [k, h] of [...Object.entries(STEP_HELP), ...Object.entries(TAB_HELP)]) {
    assert.match(h.id, /^s-[a-z0-9-]+$/, `${k}: id の形`);
    assert.ok(ids.has(h.id), `${k}: manual.html に id="${h.id}" が無い`);
    assert.ok(h.label && h.label.length > 2, `${k}: 読み上げ名が無い`);
  }
});
t("リンクの HTML（新しいタブ・rel・aria-label・マニュアルの節）", () => {
  const html = helpLinkHtml(stepHelp("quote"));
  assert.match(html, /class="help-q"/);
  assert.match(html, /href="\/manual\.html#s-quote-view"/);
  assert.match(html, /target="_blank" rel="noopener"/);
  assert.match(html, /aria-label="マニュアル: /);
  assert.equal(helpLinkHtml(tabHelp("nope")), "");
});
t("画面側の説明の行（aria-describedby の行き先）が case-detail.html にある", () => {
  for (const f of ["visitDateInput", "visitFormatSelect", "assigneeSelect", "serviceTypeSelect", "referralSelect", "applicationDate", "decisionReceivedAt"]) {
    const m = detail.match(new RegExp(`id="${f}"[^>]*aria-describedby="([A-Za-z]+)"`));
    assert.ok(m, `${f} に aria-describedby が無い`);
    assert.match(detail, new RegExp(`class="field-hint" id="${m[1]}"`), `${f} の説明の行 ${m[1]} が無い`);
  }
});
console.log(`合計 ${n} 件 OK`);
