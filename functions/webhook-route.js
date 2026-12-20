// Google Chat の投稿先の解決（2026-10-19 Webhook設定メニュー／2026-11-22 受付通知・今日の対応を追加／
// 2026-11-30 受注後の業務通知 order・見出しの統一・案件ごとのスレッドを追加）。
// 判定だけを持つ（Firestore・Secret には触れない）。テスト: node scripts/test-webhook-route.mjs
//
// kind:
//   crm        … CRM通知（従来の投稿先＝TM。設定が空なら Secret CHAT_WEBHOOK_URL）
//   reception  … 受付通知＝受注前（LP問い合わせの新規・追記、他の人が担当を割り当てたとき）
//   order      … 受注後の業務通知（ご発注・承諾書の署名・受注確定）。2026-11-30 新設
//   daily      … 今日の対応（毎朝9時の日次フォローアップ）
//   pm / shipping / accounting … 従来どおり
//
// 停止スイッチ（<kind>ChatWebhookEnabled）が false なら '' を返す（未定義は「有効」扱い）。
//   ただし order は「停止」でも受付通知へ回す（新設のスペースを止めても通知を取りこぼさない・2026-11-30 次田さん決定）。
// URL が空のとき: reception・daily は crm の送り先へ、order は reception の送り先（さらに空なら crm）へ回す。
//   crm は Secret の値へ。pm・shipping・accounting は ''（従来どおり）。
const WEBHOOK_FIELDS = {
  crm: { url: "chatWebhookUrl", enabled: "chatWebhookEnabled" },
  reception: { url: "receptionChatWebhookUrl", enabled: "receptionChatWebhookEnabled" },
  order: { url: "orderChatWebhookUrl", enabled: "orderChatWebhookEnabled" },
  daily: { url: "dailyChatWebhookUrl", enabled: "dailyChatWebhookEnabled" },
  pm: { url: "pmChatWebhookUrl", enabled: "pmChatWebhookEnabled" },
  shipping: { url: "shippingChatWebhookUrl", enabled: "shippingChatWebhookEnabled" },
  accounting: { url: "accountingChatWebhookUrl", enabled: "accountingChatWebhookEnabled" },
};
// URL が空のときに回す先
const WEBHOOK_FALLBACK = { reception: "crm", daily: "crm", order: "reception" };
// 停止中でも回す先へ流す kind（止めると取りこぼすもの）
const FALLBACK_WHEN_DISABLED = ["order"];
// Secret CHAT_WEBHOOK_URL を読む kind（自分か回す先が crm のもの）。この kind の通知を出す関数は secrets に CHAT_WEBHOOK_URL が要る
const KINDS_USING_CRM_SECRET = ["crm", "reception", "daily", "order"];

function resolveWebhook(kind, s, secretValue) {
  const f = WEBHOOK_FIELDS[kind];
  if (!f) return "";
  const st = s || {};
  if (st[f.enabled] === false) {
    if (FALLBACK_WHEN_DISABLED.includes(kind) && WEBHOOK_FALLBACK[kind]) return resolveWebhook(WEBHOOK_FALLBACK[kind], st, secretValue);
    return "";
  }
  const url = String(st[f.url] || "").trim();
  if (url) return url;
  if (WEBHOOK_FALLBACK[kind]) return resolveWebhook(WEBHOOK_FALLBACK[kind], st, secretValue);
  return kind === "crm" ? (secretValue || "") : "";
}

// その kind 自身の投稿先（回し先をたどらない）。停止・空欄なら ''。テスト送信で「回し先に届いた」ことを見分けるのに使う（2026-12-03 レビュー指摘1）
function ownWebhook(kind, s) {
  const f = WEBHOOK_FIELDS[kind];
  if (!f) return "";
  const st = s || {};
  if (st[f.enabled] === false) return "";
  return String(st[f.url] || "").trim();
}

// ===== 通知の種類ごとの見出しと送り先（2026-11-30 次田さん決定・境目は「受注確定」）=====
// 本文の1行目は必ずこの見出しで始める（絵文字は付けない＝種類が見出しだけで分かるように）。
const NOTIFY_HEADS = {
  lpNew: "【新規】",            // LP問い合わせ（新規の案件）
  lpNewOrder: "【新規・ご発注】", // LP問い合わせで、ご希望が「正式に申込みたい」
  lpAppend: "【追記】",          // 既存の案件への問い合わせ
  quote: "【見積】",             // 見積もり作成（設定 notifyQuoteChat が true のとき。オフでも新しい案件ができたときは送る・2026-12-20）
  assign: "【担当】",            // 他の人が担当を割り当てたとき（自分で自分を担当にしたときは送らない）
  order: "【受注】",             // ご発注（承諾書への同意）・お申し込み（見積もりページ）
  orderAlert: "【受注・要対応】", // 受注の確認メールが出せなかったなど、受注のあとに人の対応が要る知らせ（2026-12-03 レビュー指摘3）
  consentSigned: "【署名】",     // 伴走支援の承諾書にオンラインで署名
  orderConfirmed: "【受注確定】", // 署名済みの承諾書を受け取り受注確定／電話・メール等のお申し込みを受注確定
  ship: "【出荷】",
  visit: "【訪問】",
  deposit: "【入金】",
};
const NOTIFY_ROUTE = {
  lpNew: "reception", lpNewOrder: "reception", lpAppend: "reception", quote: "reception", assign: "reception",
  order: "order", consentSigned: "order", orderConfirmed: "order",
  deposit: "pm",
};
/** LP問い合わせ（新規）の見出しの種類。ご希望が申込（order）なら【新規・ご発注】 */
function lpNewHeadKey(intent) {
  return intent === "order" ? "lpNewOrder" : "lpNew";
}

// ===== 案件ごとのスレッド（2026-11-30）=====
// Chat の Webhook は、本文の thread.threadKey と URL の messageReplyOption=REPLY_MESSAGE_FALLBACK_TO_NEW_THREAD で
// 「同じキーのスレッドがあれば返信、無ければ新しいスレッド」になる。キーはスペースごとに別物（同じキーでも別スペースは別スレッド）。
const THREAD_REPLY_OPTION = "REPLY_MESSAGE_FALLBACK_TO_NEW_THREAD";
function safeKeyPart(v) {
  return String(v == null ? "" : v).trim().replace(/[^A-Za-z0-9_-]/g, "").slice(0, 200);
}
/** 案件のスレッドのキー「case-<caseId>」。caseId が無ければ ''（スレッドにしない） */
function caseThreadKey(caseId) {
  const k = safeKeyPart(caseId);
  return k ? `case-${k}` : "";
}
/** 複数事業所のまとめ（同じ groupId）のスレッドのキー「group-<groupId>」。無ければ '' */
function groupThreadKey(groupId) {
  const k = safeKeyPart(groupId);
  return k ? `group-${k}` : "";
}
/** 1件なら案件のスレッド、複数なら groupId のスレッド（無ければ先頭の案件） */
function threadKeyFor(caseIds, groupId) {
  const ids = (caseIds || []).filter(Boolean);
  if (ids.length > 1) return groupThreadKey(groupId) || caseThreadKey(ids[0]);
  return caseThreadKey(ids[0]);
}
/**
 * Webhook へ送る URL と本文を作る。threadKey が空なら今までどおり（URL も本文も変えない）。
 * URL の既存のクエリ（key・token）は残し、messageReplyOption を足す（既にあれば置き換える）。
 */
function chatRequest(webhookUrl, body, threadKey) {
  const b = { ...(body || {}) };
  if (!threadKey) return { url: webhookUrl, body: b };
  let url = webhookUrl;
  try {
    const u = new URL(webhookUrl);
    u.searchParams.set("messageReplyOption", THREAD_REPLY_OPTION);
    url = u.toString();
  } catch (_) {
    return { url: webhookUrl, body: b }; // URL として読めないものは触らない
  }
  b.thread = { threadKey };
  return { url, body: b };
}

module.exports = {
  WEBHOOK_FIELDS, WEBHOOK_FALLBACK, FALLBACK_WHEN_DISABLED, KINDS_USING_CRM_SECRET, resolveWebhook, ownWebhook,
  NOTIFY_HEADS, NOTIFY_ROUTE, lpNewHeadKey,
  THREAD_REPLY_OPTION, caseThreadKey, groupThreadKey, threadKeyFor, chatRequest,
};
