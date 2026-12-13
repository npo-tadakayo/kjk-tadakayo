// 見積書メールのリンクから、承諾書に同意して発注する（2026-12-04）のテスト。node scripts/test-quote-order-link.mjs
//   ①アドレス: functions/quote-order-link.js の作り方・読み方と、公開ページ（js/order-consent-page.js）の読み方が同じ
//   ②判定: checkQuoteOrderLink（スイッチ・申込済み・古い版・期限切れ・案件なし・まとめ）＝ acceptQuote の承諾書の道と同じ規則
//   ③メール文: スイッチがオフ（アドレスなし）は今までの文面と一字一句同じ。オンはアドレス・有効期限・紙の承諾書の案内
//   ④公開ページの文: リンクから開いたときの断りの文は事業所向け（職員向けの言い回し・新しい連絡先を書かない）
//   ⑥解析: 鍵（#order= と旧形式 ?order=）を Clarity・GA4 より前に取り出してアドレスから消す
//   ⑤結線: 見積書のメールを送る全部の場所でアドレスを判定して渡す・getQuoteForOrder の本人確認とスイッチ・mitsumori.html の入口
// 依存なし（Firestore は使わない。エミュレータでの通しは scripts/test-quote-order-link-emu.mjs）。
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { readFileSync } from "node:fs";
import vm from "node:vm";
import { fileURLToPath } from "node:url";

const require = createRequire(import.meta.url);
const root = fileURLToPath(new URL("..", import.meta.url));
const read = (p) => readFileSync(root + p, "utf8");
const L = require("../functions/quote-order-link.js");
require("../js/order-consent-page.js");
const P = globalThis.OrderConsentPage;

let n = 0;
const t = (name, fn) => { try { fn(); n++; } catch (e) { console.error(`NG ${name}`); throw e; } };
const TOK = "0123456789abcdef0123456789abcdef", TOK2 = "fedcba9876543210fedcba9876543210";

// ===== ① アドレス =====
t("アドレス: 1件・まとめの形（/mitsumori.html#order=ID.鍵[-ID.鍵]）＝鍵はフラグメント（サーバー・リファラーに出ない）", () => {
  assert.equal(L.quoteOrderLinkUrl("https://kjk.tadakayo.jp/", [{ quoteId: "AbC123", quoteToken: TOK }]),
    `https://kjk.tadakayo.jp/mitsumori.html#order=AbC123.${TOK}`);
  assert.equal(L.quoteOrderLinkUrl(L.LP_BASE_URL, [{ quoteId: "q1", quoteToken: TOK }, { quoteId: "q2", quoteToken: TOK2 }]),
    `https://kjk.tadakayo.jp/mitsumori.html#order=q1.${TOK}-q2.${TOK2}`);
  assert.equal(L.LP_BASE_URL, "https://kjk.tadakayo.jp");
});
t("アドレス: 形が違う・空・重複・多すぎは作らない（\"\"）", () => {
  const bad = [[], null, [{ quoteId: "q1", quoteToken: "tok-q1" }], [{ quoteId: "q-1", quoteToken: TOK }], [{ quoteId: "q1", quoteToken: TOK.toUpperCase() }],
    [{ quoteId: "q1", quoteToken: TOK }, { quoteId: "q1", quoteToken: TOK2 }], [{ quoteId: "", quoteToken: TOK }],
    Array.from({ length: 21 }, (_, i) => ({ quoteId: "q" + i, quoteToken: TOK }))];
  for (const b of bad) assert.equal(L.quoteOrderLinkUrl(L.LP_BASE_URL, b), "", JSON.stringify(b));
  assert.equal(L.quoteOrderParam(Array.from({ length: 20 }, (_, i) => ({ quoteId: "q" + i, quoteToken: TOK }))).split("-").length, 20);
});
t("アドレス: サーバーの読み方とページの読み方が同じ（往復・不正な形）", () => {
  const ok = [[{ quoteId: "AbC123", quoteToken: TOK }], [{ quoteId: "q1", quoteToken: TOK }, { quoteId: "q2", quoteToken: TOK2 }]];
  for (const pairs of ok) {
    const url = L.quoteOrderLinkUrl(L.LP_BASE_URL, pairs);
    const raw = url.split("#order=")[1];
    assert.deepEqual(P.parseOrderParam(raw), pairs);
    assert.deepEqual(L.parseQuoteOrderParam(raw), pairs);
    assert.deepEqual(P.parseOrderParam(encodeURIComponent(raw)), pairs, "符号化されていても読める");
  }
  const bad = ["", null, undefined, "q1", `q1.${TOK}-q1.${TOK2}`, `q1.${TOK}-`, `q_1.${TOK}`, `q1.${TOK}x`,
    `q1.${TOK.slice(1)}`, encodeURIComponent("<script>"), "%E0%A4%A", "t=" + TOK,
    Array.from({ length: 21 }, (_, i) => `q${i}.${TOK}`).join("-")];
  for (const v of bad) {
    assert.equal(P.parseOrderParam(v), null, String(v));
    if (typeof v === "string") { let d = null; try { d = decodeURIComponent(v); } catch { d = "\u0000"; } assert.equal(L.parseQuoteOrderParam(d), null, v); }
  }
  assert.equal(P.MAX_LINK_QUOTES, L.MAX_LINK_QUOTES);
});
t("アドレス: 既存のパラメータ（?t= 継続・?intent=order）と名前が重ならない", () => {
  const h = read("mitsumori.html");
  assert.match(h, /get\('t'\)/); assert.match(h, /get\('intent'\) === 'order'/);
  assert.ok(!/get\('order'\)/.test(h), "order= は先頭の取り出しの script と parseOrderParam だけが読む");
});

// ===== ② 判定 =====
const NOW = Date.UTC(2026, 11, 4, 3, 0, 0);
const TS = (ms) => ({ toMillis: () => ms, toDate: () => new Date(ms) });
const q = (id, o = {}) => ({ id, caseId: "c-" + id, estNo: "EST-" + id, version: 1, status: "issued", validUntil: TS(NOW + 86400000), ...o });
const one = (quote, siblings = [quote], kase = { status: 2 }) => ({ quote, siblings, kase });
t("判定: スイッチがオフなら何であっても order_by_consent_off（中身を見ない）", () => {
  for (const s of [false, undefined, "true", 1]) {
    const r = L.checkQuoteOrderLink({ settingsOn: s, entries: [one(q("a"))], nowMs: NOW });
    assert.deepEqual([r.ok, r.code], [false, "order_by_consent_off"]);
  }
});
t("判定: 発行中・最新版・期限内なら ok（1件・スタッフが作った見積もりも同じ）", () => {
  assert.deepEqual(L.checkQuoteOrderLink({ settingsOn: true, entries: [one(q("a", { createdVia: "staff" }))], nowMs: NOW }), { ok: true });
  // 有効期限の当日（時刻の前）は有効
  assert.equal(L.checkQuoteOrderLink({ settingsOn: true, entries: [one(q("a", { validUntil: TS(NOW + 1) }))], nowMs: NOW }).ok, true);
});
t("判定: 断る条件（申込済み・古い版・置き換え済み・期限切れ・案件なし）", () => {
  const cases = [
    [[one(q("a", { status: "accepted" }))], "already_accepted", true],
    [[one(q("a", { status: "superseded" }))], "not_issued", false],
    [[one(q("a"), [q("a"), q("b", { caseId: "c-a", version: 2 })])], "old_version", false],
    [[one(q("a", { validUntil: TS(NOW - 1) }))], "expired", false],
    [[one(q("a"), [q("a")], null)], "case_not_found", false],
  ];
  for (const [entries, code, already] of cases) {
    const r = L.checkQuoteOrderLink({ settingsOn: true, entries, nowMs: NOW });
    assert.equal(r.ok, false, code); assert.equal(r.code, code); assert.equal(!!r.already, already, code);
  }
  // kase を渡さない（メールを送るときの判定）なら案件の有無は見ない
  assert.equal(L.checkQuoteOrderLink({ settingsOn: true, entries: [{ quote: q("a"), siblings: [q("a")] }], nowMs: NOW }).ok, true);
});
t("判定: まとめ見積もり（同じグループなら ok・1件でも申込済み／期限切れ／別グループなら断る。全部申込済みなら already）", () => {
  const g = (id, o = {}) => one(q(id, { groupId: "G1", ...o }));
  assert.equal(L.checkQuoteOrderLink({ settingsOn: true, entries: [g("a"), g("b")], nowMs: NOW }).ok, true);
  const part = L.checkQuoteOrderLink({ settingsOn: true, entries: [g("a"), g("b", { status: "accepted" })], nowMs: NOW });
  assert.deepEqual([part.ok, part.code, !!part.already], [false, "already_accepted", false]);
  const all = L.checkQuoteOrderLink({ settingsOn: true, entries: [g("a", { status: "accepted" }), g("b", { status: "accepted" })], nowMs: NOW });
  assert.deepEqual([all.ok, all.code, all.already], [false, "already_accepted", true]);
  assert.equal(L.checkQuoteOrderLink({ settingsOn: true, entries: [g("a"), g("b", { validUntil: TS(NOW - 1) })], nowMs: NOW }).code, "expired");
  assert.equal(L.checkQuoteOrderLink({ settingsOn: true, entries: [g("a"), one(q("b"))], nowMs: NOW }).code, "group_mismatch");
  assert.equal(L.checkQuoteOrderLink({ settingsOn: true, entries: [one(q("a")), one(q("b"))], nowMs: NOW }).code, "not_group");
});
t("判定: acceptQuote の承諾書の道と同じ規則（accept-rules.js の checkOrderConsent を method web_order で使う）", () => {
  const src = read("functions/quote-order-link.js");
  assert.match(src, /const \{ checkOrderConsent \} = require\("\.\/accept-rules"\);/);
  assert.match(src, /method: "web_order"/);
});

// ===== ③ メール文 =====
// 2026-12-04 より前の quoteMailText・sendQuotePdf（まとめ）の文面（テストは git の履歴に頼らず、ここに固定する）
const BEFORE = `この見積もりは仮のものではなく、そのままお申し込みいただけます。\n` +
  `台数や機種（Bluetooth／USB、USBの口の形）は、支援の日程を調整する際に変更できますので、\n` +
  `いまの時点で決めきれなくても大丈夫です。\n\n` +
  `ご不明な点は、このメールへの返信でお知らせください。\n` +
  `導入のご相談や、この内容でのお申し込みをご希望の場合も、ご返信いただければ承ります。\n\n`;
t("メール文: アドレスが無い（スイッチがオフ・同意できない見積もり）は今までと一字一句同じ", () => {
  assert.equal(L.quoteMailOrderGuide({}), BEFORE);
  assert.equal(L.quoteMailOrderGuide({ url: "", until: "2026-12-31", count: 3 }), BEFORE);
  assert.equal(L.quoteMailOrderBlock({ url: "" }), "");
});
t("メール文: アドレスがあるときは、発注の案内・アドレス・有効期限・転送しない・紙の承諾書も可", () => {
  const url = L.quoteOrderLinkUrl(L.LP_BASE_URL, [{ quoteId: "q1", quoteToken: TOK }]);
  const s = L.quoteMailOrderGuide({ url, until: "2026-12-31" });
  assert.ok(s.includes(`\n${url}\n`), "アドレスが1行で入る（メールソフトがリンクにできる）");
  for (const w of ["■ オンラインでのご発注（承諾書への同意）", "承諾書（発注書を兼ねます）", "ご発注（受注確定）", "有効期限（2026-12-31）まで",
    "事業所の外へは転送しないでください", "紙の承諾書でのご発注も承ります", "あらためて承諾書をご確認いただきます"]) assert.ok(s.includes(w), w);
  assert.ok(!s.includes("ご返信いただければ承ります"), "「返信だけで承る」の文は残さない");
  const g = L.quoteMailOrderGuide({ url, until: "2026-12-31", count: 3 });
  assert.ok(g.includes("このお見積もり（3事業所分）の内容"));
  assert.ok(L.quoteMailOrderGuide({ url }).includes("お見積もりの有効期限まで使えます"), "期限が無いときは括弧ごと省く");
  for (const x of [s, g]) {
    assert.ok(!x.includes("特定非営利活動法人"), "法人名の誤記");
    assert.ok(!/\d{2,4}-\d{2,4}-\d{3,4}/.test(x), "電話番号を書かない");
    assert.ok(x.endsWith("\n\n"));
  }
});

// ===== ④ 公開ページの文 =====
t("公開ページ: リンクの断りの文は事業所向け・新しい連絡先を書かない", () => {
  const staffy = /いただいてください|受注確定にして|承諾書は1件ずつ|受け取ってください|案件|職員/;
  const codes = ["order_by_consent_off", "not_found", "invalid_quotes", "already_accepted", "old_version", "not_issued", "expired", "consent_version_mismatch", "", "x"];
  const seen = new Set();
  for (const c of codes) {
    const s = P.linkStateText(c);
    assert.ok(s && !staffy.test(s), c + ": " + s);
    assert.ok(!/@/.test(s), c);
    for (const tel of s.match(/\d{2,4}-\d{2,4}-\d{3,4}/g) || []) assert.equal(tel, "050-8894-9502", c + ": 電話はサポートデスクだけ");
    seen.add(s);
  }
  assert.ok(seen.size >= 7, "理由ごとに文が違う");
  assert.ok(P.linkStateText("expired").includes("有効期限"));
  assert.ok(P.linkStateText("old_version").includes("新しい版"));
});
t("公開ページ: リンクから開いた見積もりの「内容を変える場合」は入力欄ではなくメールの返信へ。元の文はそのまま", () => {
  const e = { estNo: "E-1", version: 1, amounts: { totalIncl: 1 }, items: [] };
  const a = P.quotesHtml([e], { fromLink: true }), b = P.quotesHtml([e]);
  assert.ok(a.includes(P.LINK_TEXT.changeNote) && !a.includes("入力欄"));
  assert.ok(b.includes("お見積もりの入力欄で選び直して") && !b.includes(P.LINK_TEXT.changeNote));
  assert.equal(a.replace(P.LINK_TEXT.changeNote, "X"), b.replace(/<div class="oc-note">[^<]*<\/div>$/, '<div class="oc-note">X</div>'));
});

// ===== ⑤ 結線 =====
const ix = read("functions/index.js");
const cut = (head, end) => { const i = ix.indexOf(head); assert.ok(i >= 0, head); const j = end ? ix.indexOf(end, i) : ix.indexOf("\nexports.", i + 10); return ix.slice(i, j < 0 ? undefined : j); };
t("結線: 見積書（PDF添付）のメールを作る全部の場所で、発注のアドレスを判定して渡す", () => {
  const calls = (ix.match(/= quoteMailText\(q[^\n]*/g) || []);
  assert.equal(calls.length, 2, calls.join(" / ")); // sendQuotePdf（1件）・quoteMailPlan（職員の再送 resendQuoteMail と初回 saveQuotePdf の共通・2026-12-13 U8）
  for (const c of calls) assert.match(c, /orderUrl: \(await quoteOrderLinkForMail\(\[q\]\)\)\.url \}\);$/, c);
  assert.equal((ix.match(/quoteMailText\(/g) || []).length, 3, "定義1つ＋呼び出し2つ（ほかに呼ぶ場所が増えたらここで気づく）");
  assert.equal((ix.match(/await quoteMailPlan\(q, /g) || []).length, 2, "職員の再送と初回の送付は、どちらも quoteMailPlan を通る（画面の確認 dryRun と同じ文面）");
  const grp = cut("exports.sendQuotePdf", "// ===== 申し込みを受ける");
  assert.match(grp, /const link = await quoteOrderLinkForMail\(saves\.map\(\(\{ q \}\) => q\)\);/);
  // まとめメールの本文は quoteGroupMailText に切り出した（公開の入口と職員の「まとめて事業所へ送付」U9c で同じ文面）。公開の入口は追加の指定なしで呼ぶ
  assert.match(grp, /quoteGroupMailText\(saves\.map\(\(\{ q \}\) => q\), \{ orderUrl: link\.url, until: link\.until \}\)/);
  assert.match(cut("async function quoteGroupMailText("), /OrderLink\.quoteMailOrderGuide\(\{ url: orderUrl, until, count: all\.length \}\)/);
  assert.ok(!grp.includes("ご返信いただければ承ります"), "まとめの文面は共通の部品から作る（写しを残さない）");
  assert.match(cut("function quoteMailText("), /OrderLink\.quoteMailOrderGuide\(\{ url: orderUrl, until \}\)/);
});
t("結線: スタッフが作った見積もりの案内メール・変更のお知らせにも、同意できるときだけアドレス", () => {
  const sc = cut("exports.staffCreateQuote = onCall(");
  assert.match(sc, /const link = await quoteOrderLinkForMailById\(quoteRef\.id\);/);
  const mr = cut("async function mailRevisedQuote(", "// ===== 伴走支援費の PM 値引き");
  assert.match(mr, /const link = await quoteOrderLinkForMailById\(quoteId\);/);
  assert.match(mr, /\(link\.url \? `\$\{OrderLink\.quoteMailOrderBlock/);
  assert.equal((ix.match(/mailRevisedQuote\(\{ base, quoteId: quoteRef\.id,/g) || []).length, 2, "reviseQuote・setQuoteDiscount の両方");
});
t("結線: メールのアドレスの判定はスイッチを毎回読み直し、acceptQuote と同じ判定・失敗しても例外にしない", () => {
  const f = cut("async function quoteOrderLinkForMail(", "async function quoteOrderLinkForMailById(");
  assert.match(f, /if \(!\(await readOrderByConsentFresh\(\)\)\) return \{ url: "", until: "" \};/);
  assert.match(f, /OrderLink\.checkQuoteOrderLink\(\{ settingsOn: true, entries, nowMs: Date\.now\(\) \}\)/);
  assert.match(f, /quoteToken: q\.accessToken/);
  assert.match(f, /catch \(e\) \{/);
});
t("結線: getQuoteForOrder（本人確認は accessToken・スイッチがオフなら中身を返さない・書き込みなし・App Check）", () => {
  const g = cut("exports.getQuoteForOrder = onRequest(");
  assert.match(g, /serviceAccount: SA_WEBHOOK/);
  assert.match(g, /if \(await appCheckGate\(req, res, "getQuoteForOrder"\)\) return;/);
  assert.match(g, /if \(!q \|\| !q\.accessToken \|\| q\.accessToken !== String\(it\.quoteToken\)\) \{\n\s+res\.status\(404\)/);
  const off = g.indexOf('code: "order_by_consent_off"'), firstRead = g.indexOf('db.collection("quotes")');
  assert.ok(off > 0 && off < firstRead, "スイッチを見てから見積もりを読む");
  assert.ok(!/\.(set|update|add|create|delete)\(/.test(g.replace(/res\.status\(\d+\)/g, "")), "書き込みをしない");
  assert.match(g, /consentDocument: ORDER_CONSENT_DOCUMENT/);
  assert.ok(!/accessToken[^!=]*[,}]\s*$/m.test(g.slice(g.indexOf("const shown"))), "鍵を応答に入れない");
  assert.ok(!/contactEmail|contactName/.test(g), "連絡先を応答に入れない");
});
t("結線: mitsumori.html（#order= のときだけリンクの画面・発注は acceptQuote の承諾書の道・同意の印を送る）", () => {
  const h = read("mitsumori.html");
  assert.match(h, /if \(window\.__KJK_ORDER_PARAM != null\) startLinkOrder\(\);/);
  assert.match(h, /OrderConsentPage\.parseOrderParam\(window\.__KJK_ORDER_PARAM\)/);
  assert.match(h, /if \(linkOrder\) \{ await submitLinkOrder\(\); return; \}/);
  const s = h.slice(h.indexOf("async function submitLinkOrder("), h.indexOf("/* ──────── 見積書の発行"));
  assert.match(s, /body\.consent = OrderConsentPage\.consentPayload\(orderConsent\.document\);/);
  assert.match(s, /fetch\(ACCEPT_QUOTE_URL,/);
  assert.match(s, /OrderConsentPage\.safeConsentUrl\(data\.consentUrl\)/);
  assert.ok(!/notifyWebhook|webhookMitsumori|WEBHOOK_URL/.test(h.slice(h.indexOf("async function startLinkOrder("), h.indexOf("/* ──────── 見積書の発行"))),
    "リンクの画面からは見積もりを作り直さない");
  assert.match(h, /const GET_QUOTE_FOR_ORDER_URL = 'https:\/\/asia-northeast1-kjk-tadakayo\.cloudfunctions\.net\/getQuoteForOrder';/);
  assert.match(h, /body\.link-order-mode \.app-body, body\.link-order-mode \.app-header-actions \{ display: none !important; \}/);
  assert.match(h, /<section class="link-order" id="linkOrder" hidden/);
});

// ===== ⑥ 鍵をアクセス解析に渡さない（2026-12-04 レビュー指摘） =====
const headScript = (() => {
  const h = read("mitsumori.html");
  const i = h.indexOf("kjkOrderLink");
  const a = h.lastIndexOf("<script>", i), b = h.indexOf("</script>", i);
  return { h, a, code: h.slice(a + "<script>".length, b) };
})();
t("解析: 鍵の取り出しの script は Clarity・GA4 より前（<head> の先頭）", () => {
  const { h, a } = headScript;
  const clarity = h.indexOf("<!-- Microsoft Clarity -->"), ga = h.indexOf("googletagmanager.com/gtag");
  assert.ok(a > 0 && clarity > a && ga > a, "取り出し → Clarity → GA4 の順");
  assert.equal(h.indexOf("<script"), a, "ページで最初の script");
  assert.ok(a < h.indexOf("</head>"));
  const fj = JSON.parse(read("firebase.json"));
  const csps = JSON.stringify(fj).match(/script-src [^;]*/g) || [];
  assert.ok(csps.length > 0 && csps.every((c) => c.includes("'unsafe-inline'")), "CSP（firebase.json）がインラインの script を許す");
});
function runHead({ pathname = "/mitsumori.html", search = "", hash = "", navType = "navigate", stored = null } = {}) {
  const calls = [], store = new Map(stored == null ? [] : [["kjkOrderLink", stored]]);
  const ctx = {
    location: { pathname, search, hash },
    history: { replaceState: (_s, _t, url) => calls.push(url) },
    sessionStorage: { getItem: (k) => store.has(k) ? store.get(k) : null, setItem: (k, v) => store.set(k, String(v)), removeItem: (k) => store.delete(k) },
    performance: { getEntriesByType: () => [{ type: navType }] },
  };
  ctx.window = ctx;
  vm.runInNewContext(headScript.code, ctx);
  return { param: ctx.__KJK_ORDER_PARAM, calls, store };
}
t("解析: #order= の値を取り出し、アドレスからフラグメントごと消す", () => {
  const v = `q1.${TOK}-q2.${TOK2}`;
  const r = runHead({ hash: "#order=" + v });
  assert.equal(r.param, v);
  assert.deepEqual(r.calls, ["/mitsumori.html"]);
  assert.equal(r.store.get("kjkOrderLink"), v);
});
t("解析: 旧形式 ?order= も消す・ほかのパラメータ（?t= など）は残す", () => {
  const v = `q1.${TOK}`;
  const cases = [["?order=" + v, "/mitsumori.html"], ["?t=1&order=" + v, "/mitsumori.html?t=1"], ["?order=" + v + "&t=1", "/mitsumori.html?t=1"],
    ["?a=1&order=" + v + "&b=2", "/mitsumori.html?a=1&b=2"]];
  for (const [search, want] of cases) {
    const r = runHead({ search });
    assert.equal(r.param, v, search);
    assert.deepEqual(r.calls, [want], search);
    assert.ok(!/order=|#/.test(r.calls[0]), search);
  }
  const both = runHead({ search: "?t=1", hash: "#order=" + v });
  assert.equal(both.param, v); assert.deepEqual(both.calls, ["/mitsumori.html?t=1"]);
});
t("解析: order が無いときはアドレスを触らない・読み込み直しのときだけ保存した値を使う", () => {
  const none = runHead({ search: "?t=abc" });
  assert.equal(none.param, undefined); assert.deepEqual(none.calls, []);
  const v = `q1.${TOK}`;
  const reload = runHead({ navType: "reload", stored: v });
  assert.equal(reload.param, v); assert.equal(reload.store.get("kjkOrderLink"), v, "続けて読み込み直しても使える");
  const fresh = runHead({ navType: "navigate", stored: v });
  assert.equal(fresh.param, undefined, "普通に開き直したら使わない"); assert.equal(fresh.store.has("kjkOrderLink"), false, "そして消す");
});

console.log(`OK test-quote-order-link: ${n} 件合格`);
