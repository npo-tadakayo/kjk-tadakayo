// functions/quote-order-link.js — 見積書メールのリンクから、承諾書に同意して発注できるようにする（2026-12-04）。純粋関数・CommonJS。
//
// 背景: スイッチ appConfig/settings.orderByConsent（承諾書のサイン＝発注）がオンでも、スタッフが CRM で作った見積もり
//   （staffCreateQuote・reviseQuote・setQuoteDiscount）をメールで送ると、事業所はオンラインで承諾する方法が無かった
//   （見積もりページ mitsumori.html の同意の道は、そのページで見積もりを作った人にしか開かない）。
// 仕組み: 見積もりの ID と accessToken（webhookMitsumori・staffCreateQuote・reviseQuote が作る 128bit の鍵）を入れたアドレス
//   https://kjk.tadakayo.jp/mitsumori.html#order=<見積もりID>.<鍵>[-<見積もりID>.<鍵>…]
//   を見積書メールに載せる。鍵があれば発注できるので、クエリ（?）ではなくフラグメント（#）に置く: サーバーのログ・Referer に乗らず、
//   ページは head の先頭の script で、アクセス解析のタグより前に値を取り出してアドレスから消す（2026-12-04 独立レビュー 高）。ページはこのアドレスで開くと、入力欄を出さずに、サーバー（getQuoteForOrder）が返した見積もりの内容と
//   承諾書の条文（functions/consent-document.js の正本）だけを出し、既存の acceptQuote（承諾書の道）へ送る。新しい同意の仕組みは作らない。
// 同意を受けてよいかは、acceptQuote の承諾書の道と同じ判定（accept-rules.js の checkOrderConsent・method "web_order"）を使う。
//   ここで「受けられる」と言っても、本当に受注確定にするかは acceptQuote のトランザクションの中でもう一度確かめる。
// テスト: node scripts/test-quote-order-link.mjs（判定・アドレス・メール文）／エミュレータ scripts/test-quote-order-link-emu.mjs
"use strict";

const { checkOrderConsent } = require("./accept-rules");

/** 見積もりページのあるサイト（LP）。メールに載せるアドレスの頭 */
const LP_BASE_URL = "https://kjk.tadakayo.jp";
/** 1つのアドレスに入れられる見積もりの数（acceptQuote の MAX_ACCEPT_QUOTES と同じ） */
const MAX_LINK_QUOTES = 20;
const QUOTE_ID_RE = /^[A-Za-z0-9]{1,40}$/;   // Firestore の自動ID（20文字）
const TOKEN_RE = /^[0-9a-f]{32}$/;           // newToken()（16バイトの16進）

/**
 * アドレスの order= の値（"<ID>.<鍵>-<ID>.<鍵>"）。形が正しくない・空・多すぎ・重複なら ""。
 * @param {{quoteId:string, quoteToken:string}[]} pairs
 */
function quoteOrderParam(pairs) {
  const list = Array.isArray(pairs) ? pairs : [];
  if (!list.length || list.length > MAX_LINK_QUOTES) return "";
  const seen = new Set();
  const parts = [];
  for (const p of list) {
    const id = String((p && p.quoteId) || ""), tok = String((p && p.quoteToken) || "");
    if (!QUOTE_ID_RE.test(id) || !TOKEN_RE.test(tok) || seen.has(id)) return "";
    seen.add(id);
    parts.push(`${id}.${tok}`);
  }
  return parts.join("-");
}

/**
 * order= の値を読む（js/order-consent-page.js の parseOrderParam と同じ規則。テストで照合）。読めなければ null。
 * @returns {{quoteId:string, quoteToken:string}[]|null}
 */
function parseQuoteOrderParam(s) {
  const v = String(s == null ? "" : s).trim();
  if (!v || v.length > 2000) return null;
  const parts = v.split("-");
  if (parts.length > MAX_LINK_QUOTES) return null;
  const out = [], seen = new Set();
  for (const part of parts) {
    const m = /^([A-Za-z0-9]{1,40})\.([0-9a-f]{32})$/.exec(part);
    if (!m || seen.has(m[1])) return null;
    seen.add(m[1]);
    out.push({ quoteId: m[1], quoteToken: m[2] });
  }
  return out;
}

/** メールに載せるアドレス。作れなければ ""（そのときメールは今の文面のまま） */
function quoteOrderLinkUrl(base, pairs) {
  const param = quoteOrderParam(pairs);
  if (!param) return "";
  return `${String(base || "").replace(/\/+$/, "")}/mitsumori.html#order=${param}`;
}

/**
 * リンクから開いた見積もりに、いま承諾書への同意（発注）を受けてよいか。
 * @param {object} p
 * @param {boolean} p.settingsOn   appConfig/settings.orderByConsent がオンか（毎回読み直した値）
 * @param {{quote:object, siblings:object[], kase?:object|null}[]} p.entries  見積もり（Firestore のデータ + id）・同じ案件の見積もり・案件
 *   kase を省くと案件の有無は見ない（メールを送るときの判定。案件はそのとき確かにある）
 * @param {number} [p.nowMs]
 * @returns {{ok:true}|{ok:false, code:string, message:string, already?:boolean}}
 *   code: order_by_consent_off（スイッチがオフ）／already_accepted（全部お申し込み済み。already:true）／
 *         case_not_found／checkOrderConsent の code（already_accepted〔一部〕・not_issued・old_version・expired・not_group・group_mismatch・duplicate_*）
 */
function checkQuoteOrderLink({ settingsOn, entries, nowMs } = {}) {
  if (settingsOn !== true) return { ok: false, code: "order_by_consent_off", message: "承諾書で発注する設定が切れています" };
  const list = Array.isArray(entries) ? entries : [];
  if (!list.length) return { ok: false, code: "no_quotes", message: "見積もりがありません" };
  if (list.every((e) => e && e.quote && e.quote.status === "accepted")) {
    return { ok: false, code: "already_accepted", message: "この見積もりはすでにお申し込み済みです", already: true };
  }
  if (list.some((e) => e && Object.prototype.hasOwnProperty.call(e, "kase") && !e.kase)) {
    return { ok: false, code: "case_not_found", message: "案件が見つかりません" };
  }
  // acceptQuote の承諾書の道と同じ判定（署名者名はこの時点では無いので、判定のための仮の名前を渡す。記録には使わない）
  const chk = checkOrderConsent({
    entries: list.map((e) => ({ quote: e.quote, siblings: e.siblings || [] })),
    method: "web_order", signedName: "（リンクの確認）", nowMs: Number.isFinite(nowMs) ? nowMs : Date.now(),
  });
  return chk.ok ? { ok: true } : { ok: false, code: chk.code, message: chk.message };
}

/**
 * 見積書メールに足す「オンラインでのご発注」の段落（末尾に空行を1つ含む）。url が無ければ ""。
 * @param {{url:string, until?:string, count?:number}} p  until は有効期限 "YYYY-MM-DD"（まとめは一番早いもの）。count はまとめの事業所数
 */
function quoteMailOrderBlock({ url, until = "", count = 1 } = {}) {
  if (!url) return "";
  const what = count > 1 ? `このお見積もり（${count}事業所分）` : "このお見積もり";
  return "■ オンラインでのご発注（承諾書への同意）\n"
    + `下のアドレスを開くと、${what}の内容と承諾書（発注書を兼ねます）をご確認いただけます。\n`
    + "お名前を入れて同意いただくと、ご発注（受注確定）となります。\n"
    + `${url}\n`
    + `※このアドレスは、お見積もりの有効期限${until ? `（${until}）` : ""}まで使えます。アドレスを開いた方はどなたでもご発注の手続きができますので、事業所の外へは転送しないでください。\n`
    + "※あとから新しいお見積書をお送りした場合は、新しいメールのアドレスをお使いください（古いお見積もりではご発注いただけません）。\n\n";
}

/**
 * 見積書（PDF添付）メールの「お申し込みの案内〜締め」の部分。url が無ければ今の文面と一字一句同じ。
 * @param {{url?:string, until?:string, count?:number}} p
 */
function quoteMailOrderGuide({ url = "", until = "", count = 1 } = {}) {
  if (!url) {
    return `この見積もりは仮のものではなく、そのままお申し込みいただけます。\n` +
      `台数や機種（Bluetooth／USB、USBの口の形）は、支援の日程を調整する際に変更できますので、\n` +
      `いまの時点で決めきれなくても大丈夫です。\n\n` +
      `ご不明な点は、このメールへの返信でお知らせください。\n` +
      `導入のご相談や、この内容でのお申し込みをご希望の場合も、ご返信いただければ承ります。\n\n`;
  }
  return `この見積もりは仮のものではなく、そのままご発注いただけます。\n\n` +
    quoteMailOrderBlock({ url, until, count }) +
    `紙の承諾書でのご発注も承ります。ご希望の場合は、このメールへの返信でお知らせください。\n` +
    `台数や機種（Bluetooth／USB、USBの口の形）は、ご発注のあとでも、支援の日程を調整する際に変更できます\n` +
    `（変更後のお見積書で、あらためて承諾書をご確認いただきます）。いまの時点で決めきれなくても大丈夫です。\n\n` +
    `ご不明な点や、導入のご相談は、このメールへの返信でお知らせください。\n\n`;
}

module.exports = {
  LP_BASE_URL, MAX_LINK_QUOTES, quoteOrderParam, parseQuoteOrderParam, quoteOrderLinkUrl, checkQuoteOrderLink,
  quoteMailOrderBlock, quoteMailOrderGuide,
};
