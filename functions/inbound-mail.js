// 受け取ったメールの取り込み（2026-11-30・ブランチ feat/inbound-mail）。判定だけを持つ純粋関数（Gmail・Firestore には触れない）。
// テスト: node scripts/test-inbound-mail.mjs
//
// 仕様の正本: 06_介護情報基盤事業/経理月次レポート_試作_202610/context/ai/CRM改修の予定_20261130.md の 3.A・3.5
//   ・送ったメールには X-Tadakayo-Ref: ml_<mailLog の ID> を付ける（送信記録 mailLog と突き合わせるため）
//   ・mailer-daemon / postmaster の不達通知 → 送信記録と突き合わせて「届いていない」印
//   ・案件の連絡先（同じアドレス、または同じドメイン。フリーメールは除く）からのメール → 案件の活動 email_in（件名と冒頭 200 字まで）
//   ・見送り・辞退などの語 → 案件に replyFlag: 'decline'
//
// 個人情報: 取り込むのは件名と本文の冒頭の要旨（引用部分を除いて 200 字まで）だけ。全文・添付は保存しない。

const REF_HEADER = "X-Tadakayo-Ref";
const REF_PREFIX = "ml_";
const SUMMARY_MAX = 200;

/** 送信記録の ID → ヘッダーの値 */
function refHeaderValue(mailLogId) {
  const id = String(mailLogId || "").replace(/[^A-Za-z0-9_-]/g, "");
  return id ? `${REF_PREFIX}${id}` : "";
}
/** 本文・ヘッダーの文字列から X-Tadakayo-Ref の値（mailLog の ID）を探す。無ければ "" */
function findRef(text) {
  const m = String(text || "").match(/X-Tadakayo-Ref:\s*ml_([A-Za-z0-9_-]{6,})/i);
  return m ? m[1] : "";
}

/** 送信記録に残す参照（案件・見積・承諾書）を配列にそろえる */
function normalizeRef(ref) {
  const r = ref || {};
  const arr = (one, many) => [...new Set([...(Array.isArray(many) ? many : []), one].filter((v) => typeof v === "string" && v))];
  return {
    caseIds: arr(r.caseId, r.caseIds),
    quoteIds: arr(r.quoteId, r.quoteIds),
    consentIds: arr(r.consentId, r.consentIds),
    kind: typeof r.kind === "string" ? r.kind.slice(0, 40) : "",
  };
}

// ===== アドレス =====
/** "名前 <a@b.jp>" や "a@b.jp" からアドレスだけを小文字で取り出す */
function addrOf(s) {
  const t = String(s || "").normalize("NFKC");
  const m = t.match(/<([^<>\s]+@[^<>\s]+)>/) || t.match(/([^\s<>"',;:]+@[^\s<>"',;:]+\.[^\s<>"',;:]+)/);
  return m ? m[1].trim().toLowerCase().replace(/\.$/, "") : "";
}
function domainOf(addr) {
  const a = addrOf(addr);
  const i = a.lastIndexOf("@");
  return i > 0 ? a.slice(i + 1) : "";
}
// フリーメール・携帯のドメイン（同じドメインで案件を探さない＝別の事業所を拾わないため）
const FREEMAIL_DOMAINS = [
  "gmail.com", "googlemail.com", "yahoo.co.jp", "ymail.ne.jp", "yahoo.com", "outlook.com", "outlook.jp", "hotmail.com", "hotmail.co.jp",
  "live.jp", "live.com", "msn.com", "icloud.com", "me.com", "mac.com", "aol.com", "nifty.com", "biglobe.ne.jp", "so-net.ne.jp",
  "ocn.ne.jp", "excite.co.jp", "infoseek.jp", "goo.jp", "mail.goo.ne.jp", "docomo.ne.jp", "ezweb.ne.jp", "au.com", "softbank.ne.jp",
  "i.softbank.jp", "ymobile.ne.jp", "rakuten.jp", "proton.me", "protonmail.com", "zoho.com",
];
// プロバイダの共用ドメイン（ユーザー名の後ろが共用）の接尾辞。例: xxx.ocn.ne.jp は事業所固有ではない
const SHARED_SUFFIXES = [".ocn.ne.jp", ".plala.or.jp", ".odn.ne.jp", ".dion.ne.jp", ".eonet.ne.jp", ".enjoy.ne.jp", ".bbiq.jp", ".ne.jp"];
function isFreemailDomain(d) {
  const x = String(d || "").toLowerCase();
  if (!x) return true;
  if (FREEMAIL_DOMAINS.includes(x)) return true;
  if (FREEMAIL_DOMAINS.some((d) => x.endsWith(`.${d}`))) return true; // mbr.nifty.com など、共用ドメインのサブドメイン
  return SHARED_SUFFIXES.some((s) => x.endsWith(s));
}
const OWN_DOMAIN = "tadakayo.jp";
const isOwnAddress = (a) => domainOf(a) === OWN_DOMAIN || domainOf(a).endsWith(`.${OWN_DOMAIN}`);

// ===== 不達通知 =====
/** 不達通知か（差出人が mailer-daemon / postmaster、または件名が不達の定型） */
// 件名だけでは決めない（事業所の返事の件名に「送信できませんでした」が入ることがある）。差出人が mailer-daemon 等でなければ、
// 添付の元メール（message/rfc822・text/rfc822-headers）か DSN（multipart/report）があるときだけ不達とみなす（hasReport）
function isBounce({ from, subject, hasReport = false } = {}) {
  const f = String(from || "").toLowerCase();
  if (/mailer-daemon|postmaster|mail delivery (sub)?system/.test(f)) return true;
  if (!hasReport) return false;
  const s = String(subject || "");
  return /Delivery Status Notification \(Failure\)|Undeliverable|Undelivered Mail Returned to Sender|Mail delivery failed|Returned mail|配信不能|配送不能|送信できませんでした|メールを配信できませんでした/i.test(s);
}

/**
 * 不達通知の本文（＋添付の元メールのヘッダー）から、送信記録の ID・届かなかった宛先・理由を取り出す。
 * @param {{text:string, headers?:object}} m  text は本文と、入れ子の元メールのヘッダーをつないだもの
 */
function parseBounce({ text, headers } = {}) {
  const t = String(text || "");
  const h = headers || {};
  const ref = findRef(t) || findRef(Object.entries(h).map(([k, v]) => `${k}: ${v}`).join("\n"));
  const rcpts = new Set();
  const failedHdr = h["x-failed-recipients"] || h["X-Failed-Recipients"];
  if (failedHdr) String(failedHdr).split(/[,\s]+/).map(addrOf).filter(Boolean).forEach((a) => rcpts.add(a));
  for (const m of t.matchAll(/(?:Final|Original)-Recipient:\s*rfc822;\s*([^\s]+)/gi)) { const a = addrOf(m[1]); if (a) rcpts.add(a); }
  // Gmail: 「xxx@yyy にメッセージを配信できませんでした」「Your message wasn't delivered to xxx@yyy because」
  for (const m of t.matchAll(/(?:delivered to|配信できませんでした|宛先|Address not found|アドレスが見つかりません)[^@\n]{0,40}?([A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,})/gi)) {
    const a = addrOf(m[1]); if (a && !isOwnAddress(a)) rcpts.add(a);
  }
  // 日本語の Gmail: 「xxx@yyy にメールを配信できませんでした」（アドレスが先）
  for (const m of t.matchAll(/([A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,})\s*(?:に|へ)(?:メールを|メッセージを)?(?:配信|送信|配送)(?:でき|され)/g)) {
    const a = addrOf(m[1]); if (a && !isOwnAddress(a)) rcpts.add(a);
  }
  // それでも無ければ、添付の元メールのヘッダーの To:
  if (!rcpts.size) {
    for (const m of t.matchAll(/^To:\s*(.+)$/gim)) String(m[1]).split(",").map(addrOf).filter((a) => a && !isOwnAddress(a)).forEach((a) => rcpts.add(a));
  }
  // 理由: Diagnostic-Code → Status → 本文の定型文 の順
  let reason = "";
  const diag = t.match(/Diagnostic-Code:\s*[^;\n]*;\s*([^\n]+(?:\n[ \t]+[^\n]+)*)/i);
  if (diag) reason = diag[1];
  else {
    const g = t.match(/(The (?:email account|domain|recipient)[^\n]{0,200}|Address not found[^\n]{0,200}|アドレスが見つからない[^\n]{0,200}|見つかりませんでした[^\n]{0,200}|mailbox (?:is )?full[^\n]{0,200}|User unknown[^\n]{0,200}|Host or domain name not found[^\n]{0,200})/i);
    if (g) reason = g[1];
  }
  reason = reason.replace(/\s+/g, " ").trim().slice(0, 200);
  return { ref, recipients: [...rcpts].filter((a) => !isOwnAddress(a)), reason };
}

/**
 * 不達通知を送信記録と突き合わせる。① X-Tadakayo-Ref の ID ② 宛先が同じで、通知より前の最も新しい送信（14日以内）
 * @param {{ref:string, recipients:string[]}} b
 * @param {{id:string, to:string, sentAtMs:number}[]} logs
 * @param {number} bounceAtMs
 * @returns {{log:object|null, by:'ref'|'recipient'|''}}
 */
function matchBounce(b, logs, bounceAtMs = Date.now()) {
  const list = logs || [];
  if (b && b.ref) {
    const hit = list.find((l) => l.id === b.ref);
    if (hit) return { log: hit, by: "ref" };
  }
  const rs = new Set(((b && b.recipients) || []).map(addrOf));
  const window = 14 * 86400e3;
  const cands = list.filter((l) => {
    const tos = String(l.to || "").split(/[,;]/).map(addrOf).filter(Boolean);
    return tos.some((a) => rs.has(a)) && (l.sentAtMs || 0) <= bounceAtMs + 60e3 && bounceAtMs - (l.sentAtMs || 0) <= window;
  }).sort((a, z) => (z.sentAtMs || 0) - (a.sentAtMs || 0));
  return cands.length ? { log: cands[0], by: "recipient" } : { log: null, by: "" };
}

// ===== 事業所からのメール =====
/**
 * 差出人から案件を探す。同じアドレスがあればそれだけ。無ければ同じドメイン（フリーメール・自分のドメインは除く）。
 * アーカイブ済みは除く。同じドメインで MAX_DOMAIN_MATCH 件を超えたら、どれか決められないので返さない（ambiguous）。
 * @returns {{cases:object[], by:'address'|'domain'|'', ambiguous:boolean}}
 */
const MAX_DOMAIN_MATCH = 5;
function matchCasesForSender(from, cases) {
  const a = addrOf(from);
  if (!a || isOwnAddress(a)) return { cases: [], by: "", ambiguous: false };
  const live = (cases || []).filter((c) => c && !c.archived);
  const exact = live.filter((c) => contactAddrs(c).includes(a));
  if (exact.length) return { cases: exact, by: "address", ambiguous: false };
  const d = domainOf(a);
  if (isFreemailDomain(d)) return { cases: [], by: "", ambiguous: false };
  const same = live.filter((c) => contactAddrs(c).some((x) => domainOf(x) === d));
  if (same.length > MAX_DOMAIN_MATCH) return { cases: [], by: "domain", ambiguous: true };
  return { cases: same, by: same.length ? "domain" : "", ambiguous: false };
}
function contactAddrs(c) {
  return [c.contactEmail, c.contactEmail2, c.ccEmail].map(addrOf).filter(Boolean);
}

// 見送り・辞退などの語（2026-11-30 松崎町 #69 が発端）。「返信不要」「ご対応は不要」など定型の「不要」は数えない
const DECLINE_WORDS = ["見送", "辞退", "キャンセル", "来年度", "次年度", "他社", "自分たちで", "自社で", "不要", "取りやめ", "取り止め", "とりやめ", "見合わせ", "中止", "お断り"];
const NOT_DECLINE = [/(?:ご)?返信(?:は)?不要/g, /返答(?:は)?不要/g, /(?:ご)?連絡(?:は)?不要/g, /(?:ご)?対応(?:は)?不要/g, /不要(?:な|の)?(?:場合|方|際)/g, /キャンセル(?:料|規定|ポリシー)/g];
/** 見送り・辞退の語を含むか。含めば見つけた語の配列（無ければ []） */
function declineWords(text) {
  let t = String(text || "").normalize("NFKC");
  NOT_DECLINE.forEach((re) => { t = t.replace(re, ""); });
  return DECLINE_WORDS.filter((w) => t.includes(w));
}

/** 本文の冒頭の要旨（引用・署名の手前まで・空白をつめて max 字） */
function summarizeBody(text, max = SUMMARY_MAX) {
  const lines = String(text || "").replace(/\r\n?/g, "\n").split("\n");
  const out = [];
  for (const raw of lines) {
    const l = raw.trim();
    if (/^>/.test(l)) continue;
    if (/^(-{2,}\s*Original Message|-----Original|On .+ wrote:|.+年.+月.+日.+(?:書きました|wrote)|差出人[:：]|From:\s|送信者[:：])/i.test(l)) break;
    if (/^--\s*$/.test(l)) break; // 署名の区切り（Google グループのフッターもここから始まる）
    if (/^(このメールは Google グループ|You received this message because you are subscribed to the Google Groups|このグループから退会し|To unsubscribe from this group)/.test(l)) break;
    if (/\d{4}年\d{1,2}月\d{1,2}日.*@.*[:：]$/.test(l) || /^On .+@.+$/.test(l)) break; // Gmail の引用の見出し「2026年11月1日(土) 10:00 名前 <a@b>:」
    if (l) out.push(l);
  }
  const s = out.join(" ").replace(/\s+/g, " ").trim();
  return s.length > max ? `${s.slice(0, max)}…` : s;
}

// ===== Gmail API の message（format=full）を読む =====
const b64url = (s) => Buffer.from(String(s || "").replace(/-/g, "+").replace(/_/g, "/"), "base64").toString("utf8");
function headerMap(hs) {
  const m = {};
  (hs || []).forEach((h) => { if (h && h.name) m[h.name.toLowerCase()] = h.value || ""; });
  return m;
}
/**
 * Gmail の message から { headers, text, nestedHeadersText } を作る。
 * text は text/plain（無ければ text/html の文字だけ）。入れ子の元メール（message/rfc822・text/rfc822-headers）のヘッダーは nestedHeadersText に。
 */
function readGmailMessage(msg) {
  const headers = headerMap(msg && msg.payload && msg.payload.headers);
  const plain = [], html = [], nested = [];
  const walk = (p, depth) => {
    if (!p || depth > 8) return;
    const mt = String(p.mimeType || "").toLowerCase();
    const data = p.body && p.body.data ? b64url(p.body.data) : "";
    if (depth > 0 && p.headers && p.headers.length && /message\/rfc822/.test(mt)) nested.push(p.headers.map((h) => `${h.name}: ${h.value}`).join("\n"));
    if (mt === "text/rfc822-headers" || mt === "message/rfc822") { if (data) nested.push(data); }
    else if (mt === "text/plain" && data) plain.push(data);
    else if (mt === "text/html" && data) html.push(data.replace(/<style[\s\S]*?<\/style>/gi, "").replace(/<br\s*\/?>/gi, "\n").replace(/<\/p>/gi, "\n").replace(/<[^>]+>/g, "").replace(/&nbsp;/g, " ").replace(/&amp;/g, "&").replace(/&lt;/g, "<").replace(/&gt;/g, ">"));
    (p.parts || []).forEach((c) => walk(c, depth + 1));
  };
  walk(msg && msg.payload, 0);
  const hasReport = nested.length > 0 || /multipart\/report/i.test(String((msg && msg.payload && msg.payload.mimeType) || ""));
  return { headers, text: (plain.length ? plain : html).join("\n"), nestedHeadersText: nested.join("\n"), hasReport };
}

/** 自動応答（不在通知など）か。返事として取り込まない（Auto-Submitted・X-Autoreply・Precedence・件名の定型） */
function isAutoReply(headers, subject) {
  const h = headers || {};
  const as = String(h["auto-submitted"] || "").toLowerCase().trim();
  if (as && as !== "no") return true;
  if (h["x-autoreply"] || h["x-autorespond"] || h["x-auto-response-suppress"]) return true;
  if (/^(auto_reply|bulk|junk|list)$/i.test(String(h.precedence || "").trim())) return true;
  return /^(自動応答|自動返信|不在|Out of Office|Automatic reply|Auto[- ]?Reply)/i.test(String(subject || "").trim());
}

// ===== Google グループ経由のメール（2026-11-30 追加） =====
// kjk@tadakayo.jp は Google グループ「タダカヨ介護情報基盤支援」（受信箱を持たない）。kjk-staff@ をメンバーにすると、
// グループ宛ての返事が kjk-staff@ の受信箱に配られる。そのとき:
//   ・List-Id ヘッダーが付く（例 <kjk.tadakayo.jp>）
//   ・差出人のドメインが DMARC で厳しいと、From が「'山田' via タダカヨ介護情報基盤支援 <kjk@tadakayo.jp>」に書き換わり、
//     本来の差出人は X-Original-Sender・Reply-To に入る
// この場合も「事業所からの返事」として、本来の差出人で案件を探す。
/** グループ経由のメールか（List-Id、または X-Original-Sender がある） */
function isGroupDelivery(headers) {
  const h = headers || {};
  return !!(h["list-id"] || h["x-original-sender"] || h["mailing-list"]);
}
/**
 * 本来の差出人。グループで From が書き換わっていれば X-Original-Sender → Reply-To の順で取る（自分たちのアドレスは使わない）。
 * @returns {{from:string, viaGroup:boolean}}  from は "名前 <addr>" のままでもよい（addrOf で取り出す）
 */
function originalSender(headers) {
  const h = headers || {};
  const from = h.from || "";
  const viaGroup = isGroupDelivery(h);
  if (!viaGroup) return { from, viaGroup };
  const cands = [h["x-original-sender"], h["x-original-from"], isOwnAddress(from) ? h["reply-to"] : "", from];
  for (const c of cands) {
    const a = addrOf(c);
    if (a && !isOwnAddress(a)) return { from: c, viaGroup };
  }
  return { from, viaGroup };
}

/**
 * 1通のメールの取り込み方を決める（書き込みはしない）。
 * @returns {{kind:'own'|'bounce'|'reply'|'unmatched', ...}}
 */
function planInbound({ msg, cases, logs, mailbox }) {
  const { headers, text, nestedHeadersText, hasReport } = readGmailMessage(msg);
  const rawFrom = headers.from || "";
  const { from, viaGroup } = originalSender(headers); // グループ経由なら本来の差出人（2026-11-30）
  const subject = String(headers.subject || "").replace(/\s+/g, " ").trim().slice(0, 200);
  const at = Number(msg && msg.internalDate) || Date.now();
  const dedupeKey = String(headers["message-id"] || "").replace(/[<>\s]/g, "").slice(0, 300) || `${mailbox || ""}:${msg && msg.id}`;
  if (isBounce({ from: rawFrom, subject, hasReport })) {
    const b = parseBounce({ text: `${text}\n${nestedHeadersText}`, headers });
    const { log, by } = matchBounce(b, logs, at);
    return { kind: "bounce", at, subject, dedupeKey, bounce: b, log, by };
  }
  if (isOwnAddress(from)) return { kind: "own", at, subject, dedupeKey, viaGroup };
  if (isAutoReply(headers, subject)) return { kind: "auto", at, subject, dedupeKey };
  const mc = matchCasesForSender(from, cases);
  if (!mc.cases.length) return { kind: "unmatched", at, subject, dedupeKey, ambiguous: mc.ambiguous, fromDomain: domainOf(from) };
  // 同じドメインで2件以上に当たったときは、どの事業所か決めない（別の事業所に記録・見送りの印を付けないため）。PM に確かめてもらう
  if (mc.by === "domain" && mc.cases.length > 1) {
    return { kind: "ambiguous", at, subject, dedupeKey, from: addrOf(from), cases: mc.cases, by: mc.by,
      summary: summarizeBody(text), declineWords: declineWords(`${subject}\n${summarizeBody(text)}`) };
  }
  const summary = summarizeBody(text);
  const words = declineWords(`${subject}\n${summary}`);
  return { kind: "reply", at, subject, dedupeKey, from: addrOf(from), cases: mc.cases, by: mc.by, summary, declineWords: words, viaGroup };
}

/** 案件の活動「メールが届いていません」の本文 */
function bounceActivityText({ to, reason, subject }) {
  return {
    subject: `メールが届いていません（${to || "宛先不明"}）`,
    body: `宛先: ${to || "（通知から読み取れませんでした）"}\n理由: ${reason || "（通知から読み取れませんでした）"}${subject ? `\n届かなかったメール: ${subject}` : ""}\n※ 不達通知（mailer-daemon）から自動で取り込み`,
  };
}

/** Chat「今日の対応」への知らせの文（担当にメンション・担当がいなければ PM 宛） */
function inboundChatText({ kind, mention, caseNumber, officeName, caseId, to, reason, subject, summary, words, mailbox, baseUrl }) {
  if (kind === "ambiguous") {
    const ls = ["📩 事業所から返事（どの案件か決められません・PM の方で確かめてください）", `差出人: ${to || ""}`];
    if (subject) ls.push(`件名: ${subject}`);
    if (summary) ls.push(`要旨: ${String(summary).slice(0, 120)}`);
    if (words && words.length) ls.push(`見つけた語: ${words.join("・")}`);
    if (officeName) ls.push(`同じドメインの案件: ${officeName}`);
    ls.push("→ どの案件の返事かを確かめ、その案件に対応記録を残してください（自動では記録していません）");
    if (mailbox) ls.push(`（${mailbox} の受信箱から自動で取り込み）`);
    return ls.join("\n");
  }
  const head = kind === "bounce" ? "📭 メールが届いていません" : (words && words.length ? "📩 事業所から返事（見送り・辞退の語あり）" : "📩 事業所から返事が届きました");
  const who = mention || "PM の方（担当が決まっていません）";
  const lines = [`${head}`, `${who} 案件 #${caseNumber || "?"} ${officeName || ""}`.trim()];
  if (kind === "bounce") {
    lines.push(`宛先: ${to || "（不明）"}`, `理由: ${reason || "（通知から読み取れませんでした）"}`);
    if (subject) lines.push(`届かなかったメール: ${subject}`);
    lines.push("→ 宛先を確かめて、正しいアドレスで送り直すか、電話で連絡してください");
  } else {
    if (subject) lines.push(`件名: ${subject}`);
    if (summary) lines.push(`要旨: ${String(summary).slice(0, 120)}`);
    if (words && words.length) lines.push(`見つけた語: ${words.join("・")} → 内容を確かめて、CRM の状態を直してください（見送りなら失注）`);
    else lines.push("→ 内容を確かめて、CRM の状態・対応記録を進めてください");
  }
  if (mailbox) lines.push(`（${mailbox} の受信箱から自動で取り込み）`);
  if (caseId && baseUrl) lines.push(`👉 ${baseUrl}/case-detail.html?id=${encodeURIComponent(String(caseId))}`);
  return lines.join("\n");
}

module.exports = {
  inboundChatText,
  REF_HEADER, REF_PREFIX, SUMMARY_MAX, MAX_DOMAIN_MATCH, DECLINE_WORDS, FREEMAIL_DOMAINS,
  refHeaderValue, findRef, normalizeRef, addrOf, domainOf, isFreemailDomain, isOwnAddress,
  isBounce, isAutoReply, isGroupDelivery, originalSender, parseBounce, matchBounce, matchCasesForSender, declineWords, summarizeBody,
  readGmailMessage, planInbound, bounceActivityText,
};
