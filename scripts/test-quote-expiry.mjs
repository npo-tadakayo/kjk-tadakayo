// 期限切れの見積もりを事業所へ送らない（2026-12-17）のテスト。node scripts/test-quote-expiry.mjs
//   ・admin/js/quote-expiry.js … 期限切れの判定（status は見ない・validUntil の形いろいろ・今からの相対）と、サーバーが断る文
//   ・admin/js/quote-expired-modal.js … 直し方の窓の HTML（見出し・手順・ボタン・まとめの事業所の一覧）
//   ・admin/js/quote-group-send-model.js … まとめて送るとき、期限切れが1つでもあれば計画の expired に入る
//   ・結線（見積もりカード・見積書の画面・合計見積書・練習の代役・Functions）
// Firestore には触れない。functions 側のコピー（.mjs）が正本と同じ答えを出すことも確かめる。日付は今からの相対で作る（固定の日付は使わない）。
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import * as E from "../admin/js/quote-expiry.js";
import * as EF from "../functions/quote-expiry.mjs";
import * as MD from "../admin/js/quote-expired-modal.js";
import * as M from "../admin/js/quote-group-send-model.js";

const rd = (p) => readFileSync(new URL(`../${p}`, import.meta.url), "utf8");
let n = 0;
const t = (name, fn) => { try { fn(); n++; } catch (e) { console.error(`NG: ${name}`); throw e; } };
const DAY = 86400000;
const NOW = Date.now();

t("isQuoteExpired: issued で validUntil が今以前なら期限切れ（ちょうども切れ）。status は見ない前提で issued のみ", () => {
  assert.equal(E.isQuoteExpired({ status: "issued", validUntil: NOW - 1 }, NOW), true);
  assert.equal(E.isQuoteExpired({ status: "issued", validUntil: NOW }, NOW), true, "ちょうどは切れ");
  assert.equal(E.isQuoteExpired({ status: "issued", validUntil: NOW + 1 }, NOW), false);
  assert.equal(E.isQuoteExpired({ status: "issued", validUntil: NOW - 45 * DAY }), true, "nowMs 省略は今");
  assert.equal(E.isQuoteExpired({ status: "issued", validUntil: NOW + 30 * DAY }), false);
});

t("isQuoteExpired: validUntil の形（Timestamp・Date・ミリ秒・{seconds}・{_seconds}）を同じに読む", () => {
  const past = NOW - 3 * DAY;
  for (const v of [past, new Date(past), { toMillis: () => past }, { toDate: () => new Date(past) }, { seconds: Math.floor(past / 1000) }, { _seconds: Math.floor(past / 1000) }]) {
    assert.equal(E.isQuoteExpired({ status: "issued", validUntil: v }, NOW), true);
  }
  const fut = NOW + 3 * DAY;
  for (const v of [fut, new Date(fut), { toMillis: () => fut }, { seconds: Math.floor(fut / 1000) }]) {
    assert.equal(E.isQuoteExpired({ status: "issued", validUntil: v }, NOW), false);
  }
});

t("isQuoteExpired: 申し込み済み・旧版・期限が読めない・見積もりなしは期限切れに数えない", () => {
  assert.equal(E.isQuoteExpired({ status: "accepted", validUntil: NOW - DAY }, NOW), false, "承諾済みは対象外");
  assert.equal(E.isQuoteExpired({ status: "superseded", validUntil: NOW - DAY }, NOW), false);
  assert.equal(E.isQuoteExpired({ status: "issued" }, NOW), false, "validUntil が無ければ期限なし扱い");
  assert.equal(E.isQuoteExpired({ status: "issued", validUntil: "xx" }, NOW), false);
  assert.equal(E.isQuoteExpired(null, NOW), false);
  assert.equal(E.isQuoteExpired(undefined), false);
});

t("validUntilYmd・expiredSendMessage: JST の YYYY-MM-DD・サーバーが断る文", () => {
  // JST 2026-01-01 00:30 ＝ UTC 2025-12-31 15:30。JST の日付で出す
  assert.equal(E.validUntilYmd({ validUntil: Date.UTC(2025, 11, 31, 15, 30) }), "2026-01-01");
  assert.equal(E.validUntilYmd({ validUntil: Date.UTC(2026, 0, 1, 14, 59) }), "2026-01-01");
  assert.equal(E.validUntilYmd({ validUntil: Date.UTC(2026, 0, 1, 15, 0) }), "2026-01-02");
  assert.equal(E.validUntilYmd({}), "");
  const q = { status: "issued", validUntil: NOW - 40 * DAY };
  const ymd = E.validUntilYmd(q);
  assert.match(ymd, /^\d{4}-\d{2}-\d{2}$/);
  assert.equal(E.expiredSendMessage(q), `この見積もりは有効期限（${ymd}）を過ぎているため送れません。「内容を変更する」で新しい版を作ってからお送りください`);
  assert.equal(E.EXPIRED_LINE, "有効期限を過ぎています");
  assert.equal(E.EXPIRED_REVISE_REASON, "有効期限切れのため改版（内容の変更なし）");
});

t("functions 側のコピー（.mjs）は正本と同じ（バイト一致・同じ答え）", () => {
  assert.equal(rd("admin/js/quote-expiry.js"), rd("functions/quote-expiry.mjs"));
  const q = { status: "issued", validUntil: { toMillis: () => NOW - DAY } };
  assert.equal(EF.isQuoteExpired(q, NOW), E.isQuoteExpired(q, NOW));
  assert.equal(EF.expiredSendMessage(q), E.expiredSendMessage(q));
  assert.match(rd("scripts/check-shared-sync.sh"), /quote-expiry\.js functions\/quote-expiry\.mjs/);
});

t("窓（1件）: 見出し・本文・3手順・ボタン（内容を変更する／閉じる）", () => {
  const html = MD.expiredModalHtml({ ymd: "2026-10-31" });
  assert.match(html, /この見積もりは有効期限（2026-10-31）を過ぎているため、送れません/);
  assert.ok(html.includes("有効期限を過ぎた見積書をお送りすると、承諾書をいただいても受注確定にできません。次の手順で新しい版を作って、お送りください。"));
  assert.equal((html.match(/<li>/g) || []).length, 3);
  assert.ok(html.includes("「内容を変更する」を押す"));
  assert.ok(html.includes("台数・金額は変えずに、理由（例: 有効期限切れのため改版）を書いて保存する"));
  assert.ok(html.includes("新しい版（有効期限は今日から30日）が事業所へ届きます。承諾し直していただいてください"));
  assert.match(html, /id="qxRevise">内容を変更する<\/button>/);
  assert.match(html, /id="qxClose">閉じる<\/button>/);
  assert.match(html, /role="dialog"/);
});

t("窓（見積書の画面）: 「案件の見積もりを開く」はリンク（改版の窓を自動で開くクエリ）・エスケープする", () => {
  const html = MD.expiredModalHtml({ ymd: "2026-10-31", reviseLabel: "案件の見積もりを開く", reviseHref: "/case-detail.html?id=c1&reviseQuote=q1" });
  assert.match(html, /<a class="qsc-btn primary" id="qxRevise" href="\/case-detail\.html\?id=c1&amp;reviseQuote=q1"[^>]*>案件の見積もりを開く<\/a>/);
  assert.equal(MD.expiredModalHtml({ ymd: "<b>" }).includes("<b>"), false);
});

t("窓（まとめて）: 期限切れの事業所の一覧（案件へのリンク付き）と直し方", () => {
  const html = MD.groupExpiredModalHtml({ offices: [
    { name: "事業所A", ymd: "2026-10-31", href: "/case-detail.html?id=c1&reviseQuote=q1" },
    { name: "事業所<B>", ymd: "2026-11-02", href: "" },
  ] });
  assert.match(html, /有効期限を過ぎた事業所が2件あるため、まとめては送れません/);
  assert.match(html, /<a href="\/case-detail\.html\?id=c1&amp;reviseQuote=q1"[^>]*>事業所A<\/a>（有効期限 2026-10-31）/);
  assert.ok(html.includes("事業所&lt;B&gt;（有効期限 2026-11-02）"));
  assert.ok(html.includes("期限切れの事業所それぞれの案件で「内容を変更する」から新しい版を作り（台数・金額は変えずに理由を書いて保存）、そのあと、この画面からまとめて送り直してください。"));
  assert.ok(html.includes("「変更後の内容を事業所へメールで知らせる」のチェックを外すと、事業所へは1通ずつ届かず、ここからまとめて送れます"));
  assert.equal((html.match(/<li>/g) || []).length, 2);
});

t("まとめて送る計画: 期限切れが1つでもあれば plan.expired に入る（今からの相対）・無ければ空", () => {
  const office = (i, until, status = "issued") => ({ caseId: `c${i}`, officeName: `事業所${i}`, groupIndex: i, contactEmail: `o${i}@example.test`,
    quote: { id: `q${i}`, status, estNo: `EST-${i}`, version: 1, validUntil: { toMillis: () => until }, amounts: { totalIncl: 1000 } } });
  const plan = M.buildSendPlan([office(0, NOW + 20 * DAY), office(1, NOW - 40 * DAY), office(2, NOW + 5 * DAY)]);
  assert.deepEqual(plan.expired.map((e) => e.office.caseId), ["c1"]);
  assert.match(plan.expired[0].ymd, /^\d{4}-\d{2}-\d{2}$/);
  assert.equal(M.buildSendPlan([office(0, NOW + DAY), office(1, NOW + 2 * DAY)]).expired.length, 0);
  assert.equal(M.buildSendPlan([office(0, NOW - DAY, "accepted")]).expired.length, 0, "申し込み済みは数えない");
});

t("結線: 見積もりカード（送付・再送・承諾書を印刷の横の1行と窓・取り直しと受注確定は止めない）", () => {
  const qa = rd("admin/js/quote-admin.js");
  assert.match(qa, /import \{ isQuoteExpired, validUntilYmd, EXPIRED_LINE, EXPIRED_REVISE_REASON \} from "\.\/quote-expiry\.js"/);
  assert.match(qa, /import \{ openExpiredModal, openGroupExpiredModal \} from "\.\/quote-expired-modal\.js"/);
  assert.match(qa, /<\/button>\$\{expiredLineHtml\(q\)\}`;\n\}\n\n\/\/ スイッチ/, "resendBtn のボタンの横に1行");
  assert.doesNotMatch(qa, /承諾書を印刷\n    <\/button>\$\{expiredLineHtml/, "承諾書を印刷の横は既存の expiredNote に任せる（同じ文を2回出さない）");
  assert.match(qa, /showExpiredModal\(q, "print"\)/, "印刷から開いた窓は印刷向けの文");
  assert.match(qa, /const expiredOthers = list\.slice\(1\)\.filter\(\(x\) => isQuoteExpired\(x\)\);\n      if \(expiredOthers\.length\) \{\n        w\.close\(\);\n        openGroupExpiredModal\(\{\n          mode: "print"/, "まとめの他の事業所が期限切れなら印刷せずまとめ用の窓");
  assert.match(qa, /history\.replaceState/, "reviseQuote を使ったら URL から消す");
  assert.match(qa, /if \(isQuoteExpired\(q\)\) \{ showExpiredModal\(q\); return; \}[^\n]*\n  const kase = ctx\.getCase \? ctx\.getCase\(\) : \{\};\n  const summary = confirmSummary/, "confirmResend は確認を出さず窓");
  assert.match(qa, /if \(!reconsent && isQuoteExpired\(q\)\) \{ showExpiredModal\(q, "print"\); return; \}[^\n]*\n  const w = window\.open/, "印刷しない・取り直し(reconsent)は対象外");
  assert.match(qa, /openRevise\(q\._id, \{ reason: EXPIRED_REVISE_REASON \}\)/);
  assert.match(qa, /value="\$\{esc\(opts\.reason \|\| ""\)\}"/, "理由の欄の初期値");
  assert.match(qa, /get\("reviseQuote"\)/, "見積書の画面から来たとき改版の窓を自動で開く");
  // 受注確定の道は今のまま（expiredNote の文もそのまま）
  assert.ok(qa.includes("承諾書を受け取った日が有効期限内のときだけ確定できます"));
  assert.ok(qa.includes("申込を受けた日（受付日）が有効期限内のときだけ確定できます"));
  assert.ok(!/data-paper-accept-id[^\n]*isQuoteExpired/.test(qa));
  // 判定を1か所に（見積もりカードの送付・印刷は quote-expiry.js を通る）
  assert.match(qa, /function expiredLineHtml\(q\) \{\n  return isQuoteExpired\(q\)/);
});

t("結線: 見積書の画面（送付は窓・保存のみは今までどおり・サーバーが expired を返したら理由）", () => {
  const qp = rd("admin/quote-print.html");
  assert.match(qp, /from "\/js\/quote-expiry\.js"/);
  const fn = qp.slice(qp.indexOf("function confirmThenSend()"));
  assert.ok(fn.indexOf("isSuperseded()") < fn.indexOf("isQuoteExpired(data.quote)") && fn.indexOf("isQuoteExpired(data.quote)") < fn.indexOf("data.quote.mailedAt) { saveOrSend"), "古い版→期限切れ→送付済みの順で、確認より前に止める");
  assert.match(qp, /reviseHref: cid \? `\/case-detail\.html\?id=\$\{encodeURIComponent\(cid\)\}&reviseQuote=/);
  assert.match(qp, /addEventListener\("click", \(\) => saveOrSend\(false\)\)/, "保存のみは今のまま");
  assert.match(qp, /d\.status === "expired"/);
  assert.match(qp, /note\.id = "expiredLine"/);
});

t("結線: 合計見積書（期限切れがあれば PDF も作らず窓・サーバーは group_expired）", () => {
  const ui = rd("admin/js/quote-group-send-ui.js");
  assert.match(ui, /if \(plan\.expired\.length\) \{\n    openGroupExpiredModal/);
  assert.ok(ui.indexOf("plan.expired.length") < ui.indexOf('setBusy(true, "PDFを作っています")'), "PDF を作る前に止める");
  assert.match(ui, /reviseQuote=/);
  const rules = rd("admin/js/quote-group-send-rules.js");
  assert.match(rules, /group_expired:/);
  assert.match(rules, /code: "group_expired"/);
  const idx = rd("functions/index.js");
  assert.match(idx, /loadQuoteExpiry = \(\) => \(_qex \|\|= import\("\.\/quote-expiry\.mjs"\)\)/);
    assert.match(idx, /status: blockCode, code: blockCode, message: QE\.sendBlockMessage\(q\), pdfUrl: saved\.url, mailed: false/);
});

t("結線: 練習の代役（resendQuoteMail・saveQuotePdf）も本物と同じ判定・同じ振る舞い", () => {
  const ps = rd("admin/js/practice-stubs.js");
  assert.match(ps, /import \{ sendBlockOf, sendBlockMessage \} from "\/js\/quote-expiry\.js"/);
});

t("窓（印刷向け）: 見出しと手順3が印刷向け・送付向けは今のまま", () => {
  const p = MD.expiredModalHtml({ ymd: "2026-10-31", mode: "print" });
  assert.match(p, /この見積もりは有効期限（2026-10-31）を過ぎているため、承諾書を印刷できません/);
  assert.ok(p.includes("新しい版（有効期限は今日から30日）ができます。新しい版の承諾書を印刷して、承諾し直していただいてください"));
  assert.ok(!p.includes("事業所へ届きます"));
  const s = MD.expiredModalHtml({ ymd: "2026-10-31" });
  assert.match(s, /過ぎているため、送れません/);
  assert.ok(s.includes("が事業所へ届きます。承諾し直していただいてください"));
  const g = MD.groupExpiredModalHtml({ mode: "print", offices: [{ name: "A", ymd: "2026-10-31", href: "" }] });
  assert.match(g, /有効期限を過ぎた事業所が1件あるため、まとめの承諾書は印刷できません/);
  assert.ok(g.includes("もう一度「承諾書を印刷」を押してください"));
  assert.match(MD.groupExpiredModalHtml({ offices: [{ name: "A" }] }), /まとめては送れません/);
});

t("窓の二重表示を防ぐ・合計見積書は送る前に読み直す（結線）", () => {
  assert.match(rd("admin/js/quote-expired-modal.js"), /if \(document\.getElementById\("expiredModalHost"\)\) return \{ close\(\) \{\} \}/);
  const ui = rd("admin/js/quote-group-send-ui.js");
  assert.match(ui, /await loadQuoteGroupData\(ctx\.db, ctx\.groupId\)/);
  assert.ok(ui.indexOf("loadQuoteGroupData(ctx.db") < ui.indexOf("plan.expired.length"), "判定の前に読み直す");
  assert.match(rd("admin/quote-group-print.html"), /onRefresh: \(fresh\) => \{ data = fresh; host\.innerHTML = renderQuoteGroupDocHtml\(fresh\)/);
});

t("古い版: sendBlockOf は superseded を先に見る（古い版で期限切れでも superseded）・文・窓・結線", () => {
  const past = NOW - 40 * DAY;
  assert.equal(E.sendBlockOf({ status: "superseded", validUntil: NOW + 10 * DAY }, NOW), "superseded");
  assert.equal(E.sendBlockOf({ status: "superseded", validUntil: past }, NOW), "superseded", "古い版で期限切れなら新しい版があります");
  assert.equal(E.sendBlockOf({ status: "issued", validUntil: past }, NOW), "expired");
  assert.equal(E.sendBlockOf({ status: "issued", validUntil: NOW + DAY }, NOW), "");
  assert.equal(E.sendBlockOf({ status: "accepted", validUntil: past }, NOW), "");
  assert.equal(E.sendBlockOf(null, NOW), "");
  assert.equal(E.sendBlockMessage({ status: "superseded" }, NOW), "新しい版があります。新しい版をお送りください（この見積もりは古い版です）");
  assert.equal(E.sendBlockMessage({ status: "issued", validUntil: past }, NOW), E.expiredSendMessage({ status: "issued", validUntil: past }));
  assert.equal(E.sendBlockMessage({ status: "issued" }, NOW), "");
  assert.equal(E.SUPERSEDED_LINE, "新しい版があります");
  assert.equal(EF.sendBlockOf({ status: "superseded" }, NOW), "superseded");
  assert.equal(rd("admin/js/quote-expiry.js"), rd("functions/quote-expiry.mjs"));
  const h = MD.supersededModalHtml({ openHref: "/case-detail.html?id=c1" });
  assert.ok(h.includes("新しい版があります。新しい版をお送りください（この見積もりは古い版です）"));
  assert.match(h, /href="\/case-detail\.html\?id=c1"[^>]*>案件の見積もりを開く<\/a>/);
  assert.ok(!MD.supersededModalHtml().includes("qxRevise"));
  // 結線: 見積もりカード（古い版の行には送付の導線なし）・見積書の画面・サーバー・練習
  const qa = rd("admin/js/quote-admin.js");
  assert.match(qa, /function resendBtn\(q, isLatest = true\) \{\n  if \(!isLatest \|\| q\.status === "superseded"\) return "";/);
  assert.match(qa, /\$\{resendBtn\(q, isLatest\)\}/);
  assert.match(qa, /\$\{quoteDocBtn\(q\)\}\n        \$\{pdfCell\(q\)\}/, "見積書を開く・PDFを開くは今までどおり");
  assert.match(qa, /function consentBtns\(q, isLatest\) \{\n  if \(!isLatest\) return "";/, "承諾書を印刷は最新版だけ");
  const qp = rd("admin/quote-print.html");
  assert.ok(qp.indexOf("if (isSuperseded()) {") > qp.indexOf("function confirmThenSend()"));
  assert.match(qp, /\(Number\(d\.data\(\)\.version\) \|\| 0\) > v/);
  assert.match(qp, /openSupersededModal\(\{ openHref/);
  assert.match(qp, /supersededLine/);
  assert.match(qp, /addEventListener\("click", \(\) => saveOrSend\(false\)\)/);
  const idx = rd("functions/index.js");
  assert.match(idx, /const blockMsg = QE\.sendBlockMessage\(q\);\n    if \(blockMsg\) throw new HttpsError\("failed-precondition", blockMsg\)/);
  assert.match(idx, /const blockCode = QE\.sendBlockOf\(q\);/);
  const ps = rd("admin/js/practice-stubs.js");
  assert.match(ps, /if \(sendBlockOf\(q\)\) throw fail\(sendBlockMessage\(q\)\)/);
  assert.match(ps, /status: sendBlockOf\(q\), code: sendBlockOf\(q\)/);
  // まとめて送付は最新版だけが members（旧版は not_member で断る）
  assert.match(rd("admin/js/quote-group-send-rules.js"), /if \(!o\) return ng\("not_member"\); \/\/ 別のまとめ・旧版/);
});

console.log(`合計: ${n}/${n} 合格`);
