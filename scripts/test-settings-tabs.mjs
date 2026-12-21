// 設定画面のタブと保存の帯（2026-12-21）の静的なテスト。ブラウザは使わない。node scripts/test-settings-tabs.mjs
//   ・元の画面にあった欄（id）が、6つのタブのどれか1つにだけ入っている（取りこぼし・二重がない）
//   ・タブの名前と順番・aria の属性・アドレスの印（#tab-…）・古い #triageSection のリンク
//   ・保存ボタン（saveBtn・saveStatus）は画面の下の帯の中にある
//   ・「保存していない変更」の追跡は、振り分けの人を選ぶ欄（.triage-picker）を数えない。ページを離れるときに止める
//   ・保存できない理由があるタブへ切り替えてから知らせる
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const read = (f) => readFileSync(new URL(`../${f}`, import.meta.url), "utf8");
const html = read("admin/settings.html");
const js = read("admin/js/settings.js");
const css = read("admin/css/crm.css");
let n = 0;
const t = (name, fn) => { try { fn(); n++; } catch (e) { console.error(`NG: ${name}\n${e.stack}`); process.exit(1); } };

// タブごとの欄（元の画面の欄を全部。画面の枠の id＝nav・userEmail・logoutBtn・toast・form・loadingEl は含めない）
const PANELS = {
  uketsuke:  ["triageSection", "triageBulk", "triageBulkBtn", "triageList", "referralList", "addReferralBtn", "replyWaitDays", "subsidyDeadline"],
  tsuchi:    ["webhookStatus", "webhookRows", "notifyQuoteChat", "shipFinalConfirm", "gmailSender", "dailyPreviewBtn", "dailyPreviewOut"],
  mitsumori: ["quoteDefaultStaff", "partnerContactName", "partnerContactEmail", "partnerContactPhone", "sendersList", "addSenderBtn"],
  hacchu:    ["poIssuerName", "poIssuerAddr", "poIssuerRep", "poOrderers", "poSealText", "poSealFile", "poSealPreview", "poSealImg", "poSealClear",
              "supplierName", "supplierContact", "supplierEmail", "supplierCc", "supplierPostal", "supplierAddress", "poMailSubject", "poMailBody"],
  seikyu:    ["invoiceIssuerName", "invoiceRegNo", "invoiceIssuerPostal", "invoiceIssuerTel", "invoiceIssuerAddress",
              "billingBankName", "billingBranchName", "billingAccountType", "billingAccountNumber", "billingAccountHolder",
              "accountingEmail", "accountingContactName", "accountingEmailCc", "invoiceMailSubject", "invoiceMailBody"],
  sonota:    ["practiceResetBtn", "practiceResetOut"],
};
const ORDER = ["uketsuke", "tsuchi", "mitsumori", "hacchu", "seikyu", "sonota"];
const LABELS = ["受付・振り分け", "通知（Chat）", "見積・書類", "発注・仕入", "請求・経理", "その他"];

// パネルごとの本文を切り出す（パネルは入れ子にならない）
const panelHtml = {};
{
  const re = /<div class="settings-panel"[^>]*data-tab="([a-z]+)"[^>]*>/g;
  const marks = [...html.matchAll(re)].map((m) => ({ id: m[1], at: m.index, end: m.index + m[0].length }));
  const formEnd = html.indexOf('id="saveBar"');
  marks.forEach((m, i) => { panelHtml[m.id] = html.slice(m.end, i + 1 < marks.length ? marks[i + 1].at : formEnd); });
}
const idsIn = (s) => [...s.matchAll(/\bid="([^"]+)"/g)].map((m) => m[1]);

t("タブは6つ・順番と名前が決めどおり", () => {
  const btns = [...html.matchAll(/<button[^>]*role="tab"[^>]*data-tab="([a-z]+)"[^>]*>[\s\S]*?<span class="tab-label">([^<]+)<\/span>/g)];
  assert.deepEqual(btns.map((m) => m[1]), ORDER);
  assert.deepEqual(btns.map((m) => m[2]), LABELS);
  assert.deepEqual(Object.keys(panelHtml), ORDER);
});
t("元の画面の欄が、ちょうど1つのタブに入っている（取りこぼし・二重なし）", () => {
  const all = Object.values(PANELS).flat();
  assert.equal(new Set(all).size, all.length, "テストの表で二重");
  for (const [tab, ids] of Object.entries(PANELS)) {
    for (const id of ids) {
      assert.ok(panelHtml[tab].includes(`id="${id}"`), `${id} が ${tab} にない`);
      for (const other of ORDER.filter((x) => x !== tab)) assert.ok(!panelHtml[other].includes(`id="${id}"`), `${id} が ${other} にもある`);
    }
  }
  // 画面にある欄（id）が、表にないものを増やしていない（欄を足したら表も直す）
  const inPanels = ORDER.flatMap((k) => idsIn(panelHtml[k]));
  const known = new Set(all);
  const extra = inPanels.filter((id) => !known.has(id));
  assert.deepEqual(extra, [], `表にない欄: ${extra.join(",")}`);
  // 欄（input/select/textarea）はどれも、いずれかのパネルの中にある
  const fields = [...html.matchAll(/<(?:input|select|textarea)\b[^>]*\bid="([^"]+)"/g)].map((m) => m[1]);
  for (const f of fields) assert.ok(inPanels.includes(f), `${f} がパネルの外`);
});
t("見出しの置き場: 振り分け担当は最初のタブの先頭・Chat の通知ほかは通知のタブ", () => {
  assert.ok(panelHtml.uketsuke.indexOf('id="triageSection"') < panelHtml.uketsuke.indexOf('id="referralList"'));
  assert.ok(panelHtml.uketsuke.indexOf('id="triageSection"') < panelHtml.uketsuke.indexOf('id="replyWaitDays"'));
  assert.ok(panelHtml.uketsuke.indexOf('id="triageSection"') < panelHtml.uketsuke.indexOf('id="subsidyDeadline"'));
  assert.match(panelHtml.tsuchi, /Google Chat の投稿先/); assert.match(panelHtml.tsuchi, /毎朝の日次まとめ/);
  assert.match(panelHtml.mitsumori, /書類に出す担当・連絡先/); assert.match(panelHtml.mitsumori, /差出人リスト/);
  assert.match(panelHtml.hacchu, /発注書（AB Circle向け）/); assert.match(panelHtml.hacchu, /仕入先/); assert.match(panelHtml.hacchu, /発注メールの定型文/);
  assert.match(panelHtml.seikyu, /適格請求書/); assert.match(panelHtml.seikyu, /請求書の振込先口座/); assert.match(panelHtml.seikyu, /経理への請求書発行報告/);
  assert.match(panelHtml.sonota, /練習モード/);
});
t("aria: tablist・tab・tabpanel・aria-selected・aria-controls・矢印キー", () => {
  assert.match(html, /role="tablist"/);
  for (const k of ORDER) {
    assert.match(html, new RegExp(`id="tabbtn-${k}"[^>]*aria-selected="${k === "uketsuke" ? "true" : "false"}"[^>]*aria-controls="tabpanel-${k}"`));
    assert.match(html, new RegExp(`role="tabpanel" id="tabpanel-${k}"[^>]*aria-labelledby="tabbtn-${k}"`));
  }
  assert.match(js, /ArrowRight/); assert.match(js, /ArrowLeft/); assert.match(js, /"Home"/); assert.match(js, /"End"/);
  assert.match(css, /\.settings-tabs \.tab \{[^}]*min-height: 44px/);
  assert.match(css, /\.settings-tabs \{[^}]*overflow-x: auto/); // 狭い画面では横にスクロール
});
t("アドレスの印: #tab-◯◯ で開く・タブを切り替えると replaceState で書き換える・古い #triageSection も開く", () => {
  for (const k of ORDER) assert.ok(js.includes(`id:"${k}"`), k);
  assert.match(js, /h\.startsWith\("tab-"\)/);
  assert.match(js, /history\.replaceState\(null, "", "#tab-" \+ id\)/);
  assert.match(js, /h === "triageSection"\) return "uketsuke"/);
  assert.match(js, /hashchange/);
});
t("保存ボタンと状態の文言は、画面の下の帯の中にある", () => {
  const bar = html.slice(html.indexOf('id="saveBar"'));
  const barEnd = bar.indexOf("</main>");
  const inBar = bar.slice(0, barEnd);
  assert.match(inBar, /id="saveBtn"/); assert.match(inBar, /id="saveStatus"/);
  assert.equal((html.match(/id="saveBtn"/g) || []).length, 1);
  assert.equal((html.match(/id="saveStatus"/g) || []).length, 1);
  for (const k of ORDER) assert.ok(!panelHtml[k].includes('id="saveBtn"'), `パネル ${k} に保存ボタン`);
  assert.match(css, /\.settings-savebar \{[^}]*position: sticky;[^}]*bottom: 0/);
});
t("変更の追跡: 入力・選択を拾う・人を選ぶ欄（.triage-picker）は数えない・決める系の操作だけ振り分けのタブを印にする", () => {
  assert.match(js, /closest\("\.triage-picker"\)\) return; markDirty\(e\.target\)/);
  assert.match(js, /form\.addEventListener\("input", onEdit\)/); assert.match(js, /form\.addEventListener\("change", onEdit\)/);
  // 「決める」「空いている行に入れる」
  assert.match(js, /renderTriage\(\);\n\s*markDirty\("uketsuke"\);\n\s*toast\(`\$\{triageKeyLabel\(pref\)\}の振り分け担当を変えました。画面の下の「保存」で確定します`\)/);
  assert.match(js, /markDirty\("uketsuke"\);\n\s*toast\(`空いている \$\{before\} 行に入れました。画面の下の「保存」で確定します`\)/);
  // 行の追加・削除・並べ替え・印影
  assert.match(js, /#addSenderBtn,\.s-del,#addReferralBtn,\.r-up,\.r-down,#poSealClear/);
  assert.match(js, /markDirty\("hacchu"\); toast\("印影を読み込みました/);
});
t("印・帯の文言・ページを離れるときの確認", () => {
  assert.match(js, /保存していない変更があります（\$\{names\}）/);
  assert.match(js, /classList\.add\("is-dirty"\)/);
  assert.match(js, /addEventListener\("beforeunload"[\s\S]{0,120}dirtyTabs\.size/);
  assert.match(html, /class="tab-dirty"/);
});
t("保存: 成功で印を消し「保存しました（反映まで最大60秒）」・できない理由は該当のタブへ切り替えてから出す", () => {
  assert.match(js, /clearDirty\(\);\n\s*st\.style\.color="var\(--color-success\)"; st\.textContent="保存しました（反映まで最大60秒）"/);
  assert.match(js, /function failSave\(tab, msg, focusEl\)\{\n\s*const st = \$\("saveStatus"\);\n\s*showTab\(tab\);/);
  assert.match(js, /failSave\("uketsuke", rErr,/); assert.match(js, /failSave\("tsuchi", wErr,/);
  assert.match(js, /failSave\("mitsumori", "説明資料のメールの形が正しくありません"/);
  assert.match(js, /failSave\("uketsuke", rwd\.message, \$\("replyWaitDays"\)\)/);
  assert.match(js, /failSave\("uketsuke", m, \$\("triageSection"\)\)/);
});
t("保存の中身は変えていない（1回の setDoc・merge）", () => {
  assert.equal((js.match(/setDoc\(doc\(db,"appConfig","settings"\)/g) || []).length, 1);
  assert.match(js, /\},\{merge:true\}\);\n\s*renderReferrals\(referralSources\)/);
});
console.log(`合計: ${n}/${n} 合格`);
