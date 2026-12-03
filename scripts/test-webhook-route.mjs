// Chat の投稿先の解決（functions/webhook-route.js）と、各通知がどの投稿先を使うかのテスト。node scripts/test-webhook-route.mjs
// 2026-11-22 受付通知（reception）・今日の対応（daily）を追加。Firestore・Secret には触れない。
// 2026-11-30 受注後の業務通知（order）・見出しの統一・案件ごとのスレッド・自分で担当にしたときは送らない を追加。
import assert from "node:assert/strict";
import fs from "node:fs";
import { createRequire } from "node:module";
const require = createRequire(import.meta.url);
const W = require("../functions/webhook-route.js");
const idx = fs.readFileSync(new URL("../functions/index.js", import.meta.url), "utf8");
const settingsJs = fs.readFileSync(new URL("../admin/js/settings.js", import.meta.url), "utf8");
const seed = fs.readFileSync(new URL("../functions/practice-seed.js", import.meta.url), "utf8");

let n = 0;
const t = (name, fn) => { try { fn(); n++; } catch (e) { console.error(`NG: ${name}`); throw e; } };
const R = W.resolveWebhook;
const TM = "https://chat.googleapis.com/v1/spaces/TM/messages?x";
const RC = "https://chat.googleapis.com/v1/spaces/RC/messages?x";
const DY = "https://chat.googleapis.com/v1/spaces/DY/messages?x";
const SEC = "https://chat.googleapis.com/v1/spaces/SECRET/messages?x";
const OD = "https://chat.googleapis.com/v1/spaces/OD/messages?key=k&token=t";

t("従来の kind は挙動を変えない", () => {
  assert.equal(R("crm", { chatWebhookUrl: TM }, SEC), TM);
  assert.equal(R("crm", {}, SEC), SEC);
  assert.equal(R("crm", { chatWebhookEnabled: false, chatWebhookUrl: TM }, SEC), "");
  assert.equal(R("pm", {}, SEC), "");
  assert.equal(R("pm", { chatWebhookUrl: TM }, SEC), "");             // pm は crm に回さない（従来どおり）
  assert.equal(R("shipping", { shippingChatWebhookUrl: TM }, ""), TM);
  assert.equal(R("accounting", { accountingChatWebhookEnabled: false, accountingChatWebhookUrl: TM }, ""), "");
  assert.equal(R("unknown", { chatWebhookUrl: TM }, SEC), "");
  assert.equal(R("crm", null, SEC), SEC);
});

t("受付通知: 設定があればそこへ", () => {
  assert.equal(R("reception", { receptionChatWebhookUrl: RC, chatWebhookUrl: TM }, SEC), RC);
  assert.equal(R("reception", { receptionChatWebhookUrl: `  ${RC}  `, chatWebhookUrl: TM }, SEC), RC);
});
t("受付通知: 空欄なら CRM通知の投稿先、それも空なら Secret（通知を止めない）", () => {
  assert.equal(R("reception", { chatWebhookUrl: TM }, SEC), TM);
  assert.equal(R("reception", { receptionChatWebhookUrl: "  ", chatWebhookUrl: TM }, SEC), TM);
  assert.equal(R("reception", {}, SEC), SEC);
});
t("受付通知: 停止なら投稿しない（CRM通知にも回さない）", () => {
  assert.equal(R("reception", { receptionChatWebhookEnabled: false, receptionChatWebhookUrl: RC, chatWebhookUrl: TM }, SEC), "");
  assert.equal(R("reception", { receptionChatWebhookEnabled: false, chatWebhookUrl: TM }, SEC), "");
});
t("受付通知: 空欄で CRM通知が停止なら投稿しない", () => {
  assert.equal(R("reception", { chatWebhookEnabled: false, chatWebhookUrl: TM }, SEC), "");
});
t("今日の対応: 受付通知と同じ規則", () => {
  assert.equal(R("daily", { dailyChatWebhookUrl: DY, receptionChatWebhookUrl: RC, chatWebhookUrl: TM }, SEC), DY);
  assert.equal(R("daily", { receptionChatWebhookUrl: RC, chatWebhookUrl: TM }, SEC), TM); // 受付通知には回さない
  assert.equal(R("daily", {}, SEC), SEC);
  assert.equal(R("daily", { dailyChatWebhookEnabled: false, chatWebhookUrl: TM }, SEC), "");
});
t("受注後の業務通知: 設定があればそこへ", () => {
  assert.equal(R("order", { orderChatWebhookUrl: OD, receptionChatWebhookUrl: RC, chatWebhookUrl: TM }, SEC), OD);
  assert.equal(R("order", { orderChatWebhookUrl: ` ${OD} `, orderChatWebhookEnabled: true, receptionChatWebhookUrl: RC }, SEC), OD);
});
t("受注後の業務通知: 空欄なら受付通知へ（さらに空なら CRM通知 → Secret）", () => {
  assert.equal(R("order", { receptionChatWebhookUrl: RC, chatWebhookUrl: TM }, SEC), RC);
  assert.equal(R("order", { orderChatWebhookUrl: "  ", receptionChatWebhookUrl: RC }, SEC), RC);
  assert.equal(R("order", { chatWebhookUrl: TM }, SEC), TM);
  assert.equal(R("order", {}, SEC), SEC);
});
t("受注後の業務通知: 停止でも受付通知へ回す（取りこぼさない）", () => {
  assert.equal(R("order", { orderChatWebhookEnabled: false, orderChatWebhookUrl: OD, receptionChatWebhookUrl: RC }, SEC), RC);
  assert.equal(R("order", { orderChatWebhookEnabled: false, chatWebhookUrl: TM }, SEC), TM);
  assert.ok(W.FALLBACK_WHEN_DISABLED.includes("order"));
  assert.ok(!W.FALLBACK_WHEN_DISABLED.includes("reception") && !W.FALLBACK_WHEN_DISABLED.includes("daily"));
});
t("受注後の業務通知: 受付通知も停止なら投稿しない", () => {
  assert.equal(R("order", { orderChatWebhookEnabled: false, receptionChatWebhookEnabled: false, receptionChatWebhookUrl: RC, chatWebhookUrl: TM }, SEC), "");
  assert.equal(R("order", { receptionChatWebhookEnabled: false, chatWebhookUrl: TM }, SEC), "");
});

// ===== 見出し・送り先の表 =====
t("見出し: 【…】で始まり、絵文字を含まない", () => {
  const want = { lpNew: "【新規】", lpNewOrder: "【新規・ご発注】", lpAppend: "【追記】", assign: "【担当】", order: "【受注】",
    consentSigned: "【署名】", orderConfirmed: "【受注確定】", ship: "【出荷】", visit: "【訪問】", deposit: "【入金】" };
  for (const [k, v] of Object.entries(want)) assert.equal(W.NOTIFY_HEADS[k], v, k);
  for (const v of Object.values(W.NOTIFY_HEADS)) {
    assert.match(v, /^【[^】]+】$/);
    assert.ok(!/\p{Extended_Pictographic}/u.test(v), v);
  }
});
t("送り先: 受注前は受付通知・受注後は業務通知・入金は PM", () => {
  for (const k of ["lpNew", "lpNewOrder", "lpAppend", "assign"]) assert.equal(W.NOTIFY_ROUTE[k], "reception", k);
  for (const k of ["order", "consentSigned", "orderConfirmed"]) assert.equal(W.NOTIFY_ROUTE[k], "order", k);
  assert.equal(W.NOTIFY_ROUTE.deposit, "pm");
});
t("LP問い合わせの見出し: ご希望が申込なら【新規・ご発注】、相談・見積は【新規】", () => {
  assert.equal(W.NOTIFY_HEADS[W.lpNewHeadKey("order")], "【新規・ご発注】");
  assert.equal(W.NOTIFY_HEADS[W.lpNewHeadKey("consult")], "【新規】");
  assert.equal(W.NOTIFY_HEADS[W.lpNewHeadKey("quote")], "【新規】");
  assert.equal(W.NOTIFY_HEADS[W.lpNewHeadKey(undefined)], "【新規】");
});

// ===== スレッド =====
t("スレッドのキー: case-<caseId>／group-<groupId>／使えない文字は落とす", () => {
  assert.equal(W.caseThreadKey("abc123"), "case-abc123");
  assert.equal(W.caseThreadKey(""), "");
  assert.equal(W.caseThreadKey(null), "");
  assert.equal(W.caseThreadKey("a/b?c&d"), "case-abcd");
  assert.equal(W.groupThreadKey("g1"), "group-g1");
  assert.equal(W.threadKeyFor(["c1"], "g1"), "case-c1");            // 1件なら案件
  assert.equal(W.threadKeyFor(["c1", "c2"], "g1"), "group-g1");     // 複数なら groupId
  assert.equal(W.threadKeyFor(["c1", "c2"], ""), "case-c1");        // groupId が無ければ先頭の案件
  assert.equal(W.threadKeyFor([], ""), "");
});
t("スレッド: URL に messageReplyOption を足し、本文に thread.threadKey（key・token は残す）", () => {
  const rq = W.chatRequest(OD, { text: "x" }, "case-1");
  const u = new URL(rq.url);
  assert.equal(u.searchParams.get("key"), "k");
  assert.equal(u.searchParams.get("token"), "t");
  assert.equal(u.searchParams.get("messageReplyOption"), "REPLY_MESSAGE_FALLBACK_TO_NEW_THREAD");
  assert.deepEqual(rq.body, { text: "x", thread: { threadKey: "case-1" } });
  // 2回付けても1つだけ
  const rq2 = W.chatRequest(rq.url, { text: "y" }, "case-1");
  assert.equal(new URL(rq2.url).searchParams.getAll("messageReplyOption").length, 1);
});
t("スレッド: キーが空なら URL も本文も変えない（従来どおり）", () => {
  const body = { text: "x" };
  const rq = W.chatRequest(OD, body, "");
  assert.equal(rq.url, OD);
  assert.deepEqual(rq.body, { text: "x" });
  assert.ok(rq.body !== body); // 元の本文は書き換えない
  assert.equal(W.chatRequest("not a url", { text: "x" }, "case-1").url, "not a url");
});

t("Secret を読む kind", () => {
  assert.deepEqual([...W.KINDS_USING_CRM_SECRET].sort(), ["crm", "daily", "order", "reception"]);
  for (const k of Object.keys(W.WEBHOOK_FALLBACK)) assert.ok(W.KINDS_USING_CRM_SECRET.includes(k), k);
});

// ===== 結線: どの通知がどの投稿先か（振り分け表 2026-11-22）=====
// 関数ごとに、その定義の範囲（次の exports. まで）にある getWebhook の kind を数える
function exportBody(name) {
  const i = idx.indexOf(`exports.${name} =`);
  assert.ok(i >= 0, `${name} が無い`);
  const j = idx.indexOf("\nexports.", i + 10);
  return idx.slice(i, j < 0 ? undefined : j);
}
function fnBody(name) {
  const i = idx.indexOf(`async function ${name}(`);
  assert.ok(i >= 0, `${name} が無い`);
  const j = idx.indexOf("\nexports.", i);
  const k = idx.indexOf("\nasync function ", i + 10);
  return idx.slice(i, Math.min(...[j, k].filter((x) => x > 0)));
}
const kinds = (src) => [...src.matchAll(/getWebhook\("([a-z]+)"\)/g)].map((m) => m[1]);
const ROUTES = {
  webhookLpInquiry: ["reception", "reception"],        // 【追記】既存の案件に追記・【新規】新規LP問い合わせ
  webhookMitsumori: ["reception", "reception"],        // 【見積】見積もり作成（設定 notifyQuoteChat のときだけ）
  acceptQuote: ["order", "order"],                     // 【受注】お申し込み（複数・1件）→ 受注後の業務通知
  staffAcceptQuote: ["order"],                         // 【受注確定】→ 受注後の業務通知
  dailyFollowup: ["daily"],                            // 日次フォローアップ
  onCaseAssigned: ["reception"],                       // 【担当】（自分で担当にしたときは送らない）
  onConsentSigned: ["order"],                          // 【署名】→ 受注後の業務通知
  dailyAuthDomainCheck: ["pm", "crm"],                 // 点検の警報は従来どおり
};
for (const [name, want] of Object.entries(ROUTES)) {
  t(`結線: ${name} → ${want.join(",")}`, () => assert.deepEqual(kinds(exportBody(name)), want));
}
t("結線: ご発注（承諾書への同意）→ order", () => assert.deepEqual(kinds(fnBody("acceptQuoteByConsent")), ["order"]));
t("結線: 受付通知・業務通知の投稿は、どれも案件のスレッドのキーを渡している", () => {
  for (const name of ["webhookLpInquiry", "webhookMitsumori", "acceptQuote", "staffAcceptQuote", "onCaseAssigned", "onConsentSigned"]) {
    const b = exportBody(name);
    // 送信数の上限の警報（PM・案件に関係しない）は数えない
    const calls = (b.match(/await (notifyChat|postChatText)\((?!url, QuoteRateLimit)/g) || []).length;
    const keys = (b.match(/threadKey: (caseThreadKey|threadKeyFor)\(/g) || []).length;
    assert.ok(calls > 0 && keys >= calls, `${name}: 投稿 ${calls}・スレッドのキー ${keys}`);
  }
  assert.ok(/orderThread = \{ threadKey: threadKeyFor\(/.test(fnBody("acceptQuoteByConsent")));
  assert.equal((fnBody("acceptQuoteByConsent").match(/, orderThread\)|orderThread\n/g) || []).length, 3);
});
t("結線: 担当の通知は、自分で自分を担当にしたとき投稿の前に止める", () => {
  const b = exportBody("onCaseAssigned");
  const i = b.indexOf("nt.isSelfAssign(assignee, by)"), j = b.indexOf("postChatText(");
  assert.ok(i > 0 && j > i, "isSelfAssign の判定が投稿より前に無い");
  assert.ok(/isSelfAssign\(assignee, by\)\) \{ await logRef\.update\(\{ status: "self" \}\); return; \}/.test(b));
});
t("結線: 通知の本文の1行目は見出しで始まる（絵文字の見出しが残っていない）", () => {
  for (const name of ["webhookLpInquiry", "webhookMitsumori", "acceptQuote", "staffAcceptQuote"]) {
    const b = exportBody(name);
    assert.ok(!/notifyChat\(\s*chatWebhook,\s*`(🎉|🛒|📝|📥)/.test(b), name);
  }
  assert.ok(!/INQUIRY_INTENT_EMOJI\[/.test(idx), "ご希望ごとの絵文字が残っている");
  assert.ok(/NOTIFY_HEADS\[lpNewHeadKey\(intent\)\]}LP問い合わせ/.test(idx));
  assert.ok(/NOTIFY_HEADS\.lpAppend}LP問い合わせ（既存の案件/.test(idx));
});
t("結線: 送信の部品はスレッドの URL・本文を chatRequest で作る", () => {
  assert.ok(/async function notifyChat\(webhookUrl, message, \{ threadKey = "" \} = \{\}\)/.test(idx));
  assert.ok(/async function postChatCard\(webhookUrl, message, \{ threadKey = "" \} = \{\}\)/.test(idx));
  assert.equal((idx.match(/const rq = chatRequest\(webhookUrl, /g) || []).length, 2);
});
t("結線: CRM の自動通知で crm を直接使うのは点検の警報だけ", () => {
  assert.equal(kinds(idx).filter((k) => k === "crm").length, 1);
});
t("結線: reception・daily・order を使う関数は Secret CHAT_WEBHOOK_URL を宣言している", () => {
  for (const name of [...Object.keys(ROUTES), "testChatNotify"]) {
    const b = exportBody(name);
    const head = b.slice(0, b.indexOf("async"));
    assert.ok(/secrets:\s*\[[^\]]*CHAT_WEBHOOK_URL/.test(head), name);
  }
  // acceptQuoteByConsent は acceptQuote から呼ばれる
  assert.ok(exportBody("acceptQuote").includes("acceptQuoteByConsent("));
});
t("結線: Secret を読む kind を使う export はすべて Secret を宣言している（ROUTES に無い関数も）", () => {
  // getWebhook("crm"|"reception"|"daily") を含む補助関数（トップレベルの async function）→ それを呼ぶ export へ辿る
  const re = new RegExp(`getWebhook\\("(${W.KINDS_USING_CRM_SECRET.join("|")})"\\)`);
  const helpers = [...idx.matchAll(/\nasync function (\w+)\(/g)].map((m) => m[1]).filter((h) => re.test(fnBody(h)));
  // トップレベルの宣言（exports. / function / async function / const / let / class）の境目で区切る
  // （export の後ろに置かれた補助関数の本文を、その export のものと数えない）
  const chunks = idx.split(/\n(?=(?:exports\.|async function |function |const |let |class ))/).filter((c) => c.startsWith("exports."));
  let checked = 0;
  for (const c of chunks) {
    const name = /^exports\.(\w+)/.exec(c)[1];
    const uses = re.test(c) || helpers.some((h) => new RegExp(`\\b${h}\\(`).test(c));
    if (!uses) continue;
    const head = c.slice(0, c.indexOf("async"));
    assert.ok(/secrets:\s*\[[^\]]*CHAT_WEBHOOK_URL/.test(head), `${name} に secrets: [CHAT_WEBHOOK_URL] が無い`);
    checked++;
  }
  assert.ok(checked >= Object.keys(ROUTES).length, `検査した関数が少ない（${checked}）`);
});
t("テスト送信: 受付通知・今日の対応・受注後の業務通知を選べる（設定の kind と一致）", () => {
  const m = /const WEBHOOK_KIND_LABELS = \{([^}]*)\}/.exec(idx);
  assert.ok(m && /reception:/.test(m[1]) && /daily:/.test(m[1]) && /order:/.test(m[1]));
  for (const k of Object.keys(W.WEBHOOK_FIELDS)) assert.ok(new RegExp(`\\b${k}:`).test(m[1]), k);
});

// ===== 設定画面・練習用データ =====
t("設定画面: 受注後の業務通知の行（スペース名・停止でも受付通知へ回す）", () => {
  assert.ok(/kind:"order"[^}]*TM_介護情報基盤_業務通知[^}]*fallback:"reception"[^}]*fallbackWhenOff:true/.test(settingsJs));
  for (const k of W.FALLBACK_WHEN_DISABLED) assert.ok(new RegExp(`kind:"${k}"[^}]*fallbackWhenOff:true`).test(settingsJs), k);
  assert.equal((settingsJs.match(/fallbackWhenOff:true/g) || []).length, W.FALLBACK_WHEN_DISABLED.length);
  assert.equal((settingsJs.match(/\{ kind:"/g) || []).length, Object.keys(W.WEBHOOK_FIELDS).length);
});
t("設定画面: 7行（kind と項目名が functions と一致）", () => {
  for (const [kind, f] of Object.entries(W.WEBHOOK_FIELDS)) {
    const re = new RegExp(`kind:"${kind}"[^}]*url:"${f.url}"[^}]*en:"${f.enabled}"`);
    assert.ok(re.test(settingsJs), kind);
  }
  for (const [kind, to] of Object.entries(W.WEBHOOK_FALLBACK)) {
    assert.ok(new RegExp(`kind:"${kind}"[^}]*fallback:"${to}"`).test(settingsJs), `fallback ${kind}`);
  }
});
t("練習用データ: 新しい投稿先は写さない項目に入っている", () => {
  for (const k of ["receptionChatWebhookUrl", "receptionChatWebhookEnabled", "dailyChatWebhookUrl", "dailyChatWebhookEnabled", "orderChatWebhookUrl", "orderChatWebhookEnabled"]) {
    assert.ok(seed.includes(`"${k}"`), k);
  }
  const P = require("../functions/practice-seed.js");
  if (typeof P.extractPracticeSettings === "function") {
    const out = P.extractPracticeSettings({ receptionChatWebhookUrl: RC, dailyChatWebhookUrl: DY, orderChatWebhookUrl: OD });
    assert.equal(out.orderChatWebhookUrl, undefined);
    assert.equal(out.receptionChatWebhookUrl, undefined);
    assert.equal(out.dailyChatWebhookUrl, undefined);
  }
});

t("ownWebhook: 回し先をたどらない（テスト送信の見分け・2026-12-03）", () => {
  assert.equal(W.ownWebhook("order", { orderChatWebhookUrl: OD }), OD);
  assert.equal(W.ownWebhook("order", { orderChatWebhookUrl: OD, orderChatWebhookEnabled: false }), "");
  assert.equal(W.ownWebhook("order", { receptionChatWebhookUrl: RC }), "");
  assert.equal(W.resolveWebhook("order", { receptionChatWebhookUrl: RC, orderChatWebhookEnabled: false }, ""), RC);
  assert.equal(W.ownWebhook("nope", {}), "");
});
t("testChatNotify: 回し先に届いたら routed を返し本文に書く", () => {
  const body = idx.slice(idx.indexOf("exports.testChatNotify"), idx.indexOf("exports.testChatNotify") + 1500);
  assert.ok(/ownWebhook\(kind/.test(body)); assert.ok(/return \{ ok: true, routed \}/.test(body));
  assert.ok(/r\?\.data\?\.routed/.test(settingsJs));
});
t("設定画面: CRM通知が空欄で停止なら「停止」（予備の投稿先とは出さない）", () => {
  assert.ok(/h\.kind==="crm"\) return on \? \{ t:"未設定（予備の投稿先を使います）"[^}]*\} : \{ t:"停止"[^}]*stop:true \}/.test(settingsJs));
});
t("受注の確認メールが出せなかった知らせは【受注・要対応】", () => {
  assert.equal(W.NOTIFY_HEADS.orderAlert, "【受注・要対応】");
  assert.ok(idx.includes("NOTIFY_HEADS.orderAlert}${Flow.orderConsentMailProblemText("));
  assert.ok(!idx.includes("NOTIFY_HEADS.order}${Flow.orderConsentMailProblemText("));
});

console.log(`test-webhook-route: ${n} 件 OK`);
