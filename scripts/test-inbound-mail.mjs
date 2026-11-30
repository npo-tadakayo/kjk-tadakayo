// 受け取ったメールの取り込みの判定（functions/inbound-mail.js）のテスト。node scripts/test-inbound-mail.mjs
// Gmail・Firestore には繋がない。メールは送らない。データは架空。
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { readFileSync } from "node:fs";
const require = createRequire(import.meta.url);
const M = require("../functions/inbound-mail.js");
const indexSrc = readFileSync(new URL("../functions/index.js", import.meta.url), "utf8");

let n = 0;
const t = (name, fn) => { try { fn(); n++; } catch (e) { console.error(`NG: ${name}`); throw e; } };
const b64 = (s) => Buffer.from(s, "utf8").toString("base64").replace(/\+/g, "-").replace(/\//g, "_");
const msg = ({ id = "g1", from, subject, text = "", html, messageId = `<${id}@mail.example>`, at = Date.parse("2026-11-30T01:00:00Z"), parts, headers = [] }) => ({
  id, internalDate: String(at),
  payload: {
    mimeType: parts ? "multipart/mixed" : (html ? "text/html" : "text/plain"),
    headers: [{ name: "From", value: from }, { name: "Subject", value: subject }, { name: "Message-ID", value: messageId }, ...headers],
    body: parts ? {} : { data: b64(html || text) },
    parts,
  },
});

// ---- 参照ヘッダー ----
t("参照ヘッダーの値と読み取り", () => {
  assert.equal(M.refHeaderValue("AbC123xyz"), "ml_AbC123xyz");
  assert.equal(M.refHeaderValue("a\r\nBcc: x"), "ml_aBccx"); // 改行・記号は落とす（ヘッダーを足させない）
  assert.equal(M.findRef("...\nX-Tadakayo-Ref: ml_AbC123xyz\n..."), "AbC123xyz");
  assert.equal(M.findRef("x-tadakayo-ref:ml_ZZZZZZ"), "ZZZZZZ");
  assert.equal(M.findRef("なし"), "");
});
t("参照のそろえ方", () => {
  assert.deepEqual(M.normalizeRef({ caseId: "c1", quoteIds: ["q1", "q1", ""], consentId: "t1", kind: "accept" }),
    { caseIds: ["c1"], quoteIds: ["q1"], consentIds: ["t1"], kind: "accept" });
  assert.deepEqual(M.normalizeRef(undefined), { caseIds: [], quoteIds: [], consentIds: [], kind: "" });
});
t("index.js: 送信のたびに mailLog とヘッダーを付ける・v2 の定期関数", () => {
  assert.ok(/async function sendGmail\(\{[^}]*ref \}\)/.test(indexSrc));
  assert.ok(indexSrc.includes("extraHeaders: [[InboundMail.REF_HEADER, InboundMail.refHeaderValue(logRef.id)]]"));
  assert.ok(/exports\.pollInboundMail = onSchedule\(\s*\{ schedule: "every 15 minutes"/.test(indexSrc));
  assert.ok(indexSrc.includes('GMAIL_READONLY_SCOPE = "https://www.googleapis.com/auth/gmail.readonly"'));
  assert.ok(!/functions\/v1|require\("firebase-functions"\)\./.test(indexSrc.slice(indexSrc.indexOf("受け取ったメールの取り込み（2026-11-30・ブランチ")))); // v1 を使っていない
});

// ---- アドレス ----
t("アドレスとドメイン", () => {
  assert.equal(M.addrOf("山田 <Yamada@Example.CO.JP>"), "yamada@example.co.jp");
  assert.equal(M.addrOf("ｙａｍａｄａ＠ｅｘａｍｐｌｅ．ｊｐ"), "yamada@example.jp");
  assert.equal(M.domainOf("a@b.example.jp"), "b.example.jp");
  assert.equal(M.isFreemailDomain("gmail.com"), true);
  assert.equal(M.isFreemailDomain("abc.ocn.ne.jp"), true);
  assert.equal(M.isFreemailDomain("kaigo-sakura.or.jp"), false);
  assert.equal(M.isFreemailDomain("mbr.nifty.com"), true); // 共用ドメインのサブドメイン
  assert.equal(M.isOwnAddress("kjk-staff@tadakayo.jp"), true);
});

// ---- 不達通知 ----
const gmailBounce = `** アドレスが見つかりません **

taro@kaigo-sakura.or.jp にメールを配信できませんでした。アドレスが見つからなかったか、メールを受信できないアドレスです。

The response was:
550 5.1.1 The email account that you tried to reach does not exist.
`;
const nested = "From: kjk-staff@tadakayo.jp\nTo: taro@kaigo-sakura.or.jp\nSubject: x\nX-Tadakayo-Ref: ml_LOG123abc\n";
t("不達通知かどうか", () => {
  assert.equal(M.isBounce({ from: "Mail Delivery Subsystem <mailer-daemon@googlemail.com>", subject: "Delivery Status Notification (Failure)" }), true);
  assert.equal(M.isBounce({ from: "postmaster@example.jp", subject: "x" }), true);
  assert.equal(M.isBounce({ from: "a@example.jp", subject: "Undeliverable: お見積書", hasReport: true }), true);
  assert.equal(M.isBounce({ from: "a@example.jp", subject: "Re: 送信できませんでした" }), false); // 件名だけでは不達にしない（事業所の返事）
  assert.equal(M.isBounce({ from: "a@example.jp", subject: "お見積書ありがとうございます" }), false);
});
t("不達通知の読み取り（Gmail の通知・入れ子のヘッダーに参照あり）", () => {
  const b = M.parseBounce({ text: `${gmailBounce}\n${nested}` });
  assert.equal(b.ref, "LOG123abc");
  assert.deepEqual(b.recipients, ["taro@kaigo-sakura.or.jp"]);
  assert.match(b.reason, /does not exist/);
});
t("不達通知の読み取り（DSN 形式・X-Failed-Recipients）", () => {
  const b = M.parseBounce({ text: "Final-Recipient: rfc822; hanako@example.jp\nAction: failed\nStatus: 5.2.2\nDiagnostic-Code: smtp; 552 5.2.2 Mailbox full\n", headers: { "x-failed-recipients": "hanako@example.jp" } });
  assert.deepEqual(b.recipients, ["hanako@example.jp"]);
  assert.equal(b.reason, "552 5.2.2 Mailbox full");
  assert.equal(b.ref, "");
});
t("送信記録との突き合わせ（参照 → 宛先と時刻）", () => {
  const at = Date.parse("2026-11-30T01:00:00Z");
  const logs = [
    { id: "LOG123abc", to: "other@example.jp", sentAtMs: at - 1000 },
    { id: "old", to: "taro@kaigo-sakura.or.jp", sentAtMs: at - 20 * 86400e3 },
    { id: "new", to: "taro@kaigo-sakura.or.jp", sentAtMs: at - 3600e3 },
    { id: "later", to: "taro@kaigo-sakura.or.jp", sentAtMs: at + 3600e3 },
  ];
  assert.equal(M.matchBounce({ ref: "LOG123abc", recipients: [] }, logs, at).by, "ref");
  const r = M.matchBounce({ ref: "nothing", recipients: ["taro@kaigo-sakura.or.jp"] }, logs, at);
  assert.equal(r.log.id, "new"); assert.equal(r.by, "recipient"); // 14日より前・通知より後の送信は選ばない
  assert.equal(M.matchBounce({ ref: "", recipients: ["none@x.jp"] }, logs, at).log, null);
});

// ---- 事業所からのメール ----
const cases = [
  { _id: "c1", caseNumber: 69, officeName: "さくら", contactEmail: "taro@kaigo-sakura.or.jp" },
  { _id: "c2", caseNumber: 70, officeName: "さくら2", contactEmail: "hanako@kaigo-sakura.or.jp" },
  { _id: "c3", caseNumber: 71, officeName: "ひまわり", contactEmail: "himawari@gmail.com" },
  { _id: "c4", caseNumber: 72, officeName: "まとめた", contactEmail: "taro@kaigo-sakura.or.jp", archived: true },
];
t("差出人から案件を探す", () => {
  const a = M.matchCasesForSender("Taro <TARO@kaigo-sakura.or.jp>", cases);
  assert.deepEqual(a.cases.map((c) => c._id), ["c1"]); assert.equal(a.by, "address"); // 同じアドレスがあればそれだけ・アーカイブは除く
  const d = M.matchCasesForSender("jimu@kaigo-sakura.or.jp", cases);
  assert.deepEqual(d.cases.map((c) => c._id).sort(), ["c1", "c2"]); assert.equal(d.by, "domain");
  assert.equal(M.matchCasesForSender("other@gmail.com", cases).cases.length, 0); // フリーメールは同じドメインで探さない
  assert.deepEqual(M.matchCasesForSender("himawari@gmail.com", cases).cases.map((c) => c._id), ["c3"]); // 同じアドレスならフリーメールでも
  assert.equal(M.matchCasesForSender("kjk-staff@tadakayo.jp", cases).cases.length, 0);
  const many = Array.from({ length: 6 }, (_, i) => ({ _id: `m${i}`, contactEmail: `u${i}@big.example.jp` }));
  const amb = M.matchCasesForSender("x@big.example.jp", many);
  assert.equal(amb.cases.length, 0); assert.equal(amb.ambiguous, true);
});
t("見送り・辞退の語", () => {
  assert.deepEqual(M.declineWords("今年度は見送りとさせていただきます"), ["見送"]);
  assert.deepEqual(M.declineWords("来年度に改めて検討します"), ["来年度"]);
  assert.deepEqual(M.declineWords("自分たちで設定できましたので不要です"), ["自分たちで", "不要"]);
  assert.deepEqual(M.declineWords("ご返信は不要です。資料ありがとうございました"), []); // 定型の「返信不要」は数えない
  assert.deepEqual(M.declineWords("キャンセル規定を教えてください"), []);
  assert.deepEqual(M.declineWords("訪問日は12/3でお願いします"), []);
});
t("本文の要旨（引用・署名の手前・200字）", () => {
  const s = M.summarizeBody("お世話になります。\n今年度は見送ります。\n\n--\n山田\n> 引用\n");
  assert.equal(s, "お世話になります。 今年度は見送ります。");
  assert.equal(M.summarizeBody("本文\n2026年11月1日(土) 10:00 タダカヨ <kjk-staff@tadakayo.jp>:\n> 前のメール"), "本文");
  assert.equal(M.summarizeBody("あ".repeat(300)).length, 201);
});

// ---- 1通の取り込み方 ----
t("返事（見送りの語あり）", () => {
  const p = M.planInbound({ msg: msg({ from: "Taro <taro@kaigo-sakura.or.jp>", subject: "Re: お見積書", text: "今年度は見送りとさせていただきます。\n> 以前のメール" }), cases, logs: [], mailbox: "kjk-staff@tadakayo.jp" });
  assert.equal(p.kind, "reply");
  assert.deepEqual(p.cases.map((c) => c._id), ["c1"]);
  assert.deepEqual(p.declineWords, ["見送"]);
  assert.equal(p.summary, "今年度は見送りとさせていただきます。");
  assert.equal(p.dedupeKey, "g1@mail.example");
});
t("同じドメインで2件以上なら、どの案件か決めない（別の事業所に記録しない）", () => {
  const p = M.planInbound({ msg: msg({ from: "jimu@kaigo-sakura.or.jp", subject: "Re", text: "見送ります" }), cases, logs: [] });
  assert.equal(p.kind, "ambiguous"); assert.equal(p.cases.length, 2); assert.deepEqual(p.declineWords, ["見送"]);
  const one = M.planInbound({ msg: msg({ from: "jimu@solo.example.jp", subject: "Re", text: "はい" }), cases: [{ _id: "s1", contactEmail: "a@solo.example.jp" }] });
  assert.equal(one.kind, "reply"); assert.equal(one.by, "domain"); // 1件だけなら記録する
  assert.match(M.inboundChatText({ kind: "ambiguous", to: "jimu@x.jp", subject: "Re" }), /どの案件か決められません/);
});
t("自動応答は返事として取り込まない", () => {
  const h = (name, value) => [{ name, value }];
  assert.equal(M.planInbound({ msg: msg({ from: "taro@kaigo-sakura.or.jp", subject: "Re: お見積書", text: "不在です。中止", headers: h("Auto-Submitted", "auto-replied") }), cases }).kind, "auto");
  assert.equal(M.planInbound({ msg: msg({ from: "taro@kaigo-sakura.or.jp", subject: "自動応答: お見積書", text: "不在" }), cases }).kind, "auto");
  assert.equal(M.planInbound({ msg: msg({ from: "taro@kaigo-sakura.or.jp", subject: "x", headers: h("Auto-Submitted", "no") }), cases }).kind, "reply");
});
t("Google グループ kjk@ 経由のメール（From が書き換わる場合・そのままの場合）", () => {
  const h = (arr) => arr.map(([name, value]) => ({ name, value }));
  const rewritten = msg({ from: "'Taro' via タダカヨ介護情報基盤支援 <kjk@tadakayo.jp>", subject: "Re: お見積書", text: "今年度は見送ります。\n\n-- \nこのメールは Google グループのグループ「タダカヨ介護情報基盤支援」の登録者に送られています。",
    headers: h([["List-Id", "<kjk.tadakayo.jp>"], ["X-Original-Sender", "taro@kaigo-sakura.or.jp"], ["Reply-To", "Taro <taro@kaigo-sakura.or.jp>"], ["To", "kjk@tadakayo.jp"]]) });
  const p = M.planInbound({ msg: rewritten, cases, logs: [] });
  assert.equal(p.kind, "reply"); assert.equal(p.from, "taro@kaigo-sakura.or.jp"); assert.equal(p.viaGroup, true);
  assert.deepEqual(p.cases.map((c) => c._id), ["c1"]); assert.equal(p.summary, "今年度は見送ります。");
  // X-Original-Sender が無く Reply-To だけでも
  const replyTo = msg({ from: "'Taro' via タダカヨ介護情報基盤支援 <kjk@tadakayo.jp>", subject: "Re", text: "はい", headers: h([["List-Id", "<kjk.tadakayo.jp>"], ["Reply-To", "taro@kaigo-sakura.or.jp"]]) });
  assert.equal(M.planInbound({ msg: replyTo, cases }).from, "taro@kaigo-sakura.or.jp");
  // From が書き換わらない（差出人そのまま・List-Id だけ付く）
  const plain = msg({ from: "Taro <taro@kaigo-sakura.or.jp>", subject: "Re", text: "はい", headers: h([["List-Id", "<kjk.tadakayo.jp>"]]) });
  const q = M.planInbound({ msg: plain, cases }); assert.equal(q.kind, "reply"); assert.equal(q.viaGroup, true);
  // 職員がグループ宛てに送ったもの（本来の差出人が自分たち）は取り込まない
  const staff = msg({ from: "'職員' via タダカヨ介護情報基盤支援 <kjk@tadakayo.jp>", subject: "x", headers: h([["List-Id", "<kjk.tadakayo.jp>"], ["X-Original-Sender", "hachisuka@tadakayo.jp"]]) });
  assert.equal(M.planInbound({ msg: staff, cases }).kind, "own");
  // グループでないのに From が自分たち（kjk-staff@ が送ったものの控えなど）は今までどおり own
  assert.equal(M.originalSender({ from: "kjk-staff@tadakayo.jp", "reply-to": "x@y.jp" }).from, "kjk-staff@tadakayo.jp");
  assert.equal(M.isGroupDelivery({ "list-id": "<kjk.tadakayo.jp>" }), true);
});
t("HTML だけのメールも読める", () => {
  const p = M.planInbound({ msg: msg({ from: "taro@kaigo-sakura.or.jp", subject: "日程", html: "<p>12/3 でお願いします</p><br>山田" }), cases, logs: [] });
  assert.equal(p.kind, "reply"); assert.match(p.summary, /12\/3 でお願いします/); assert.deepEqual(p.declineWords, []);
});
t("不達通知（入れ子の元メールのヘッダーから参照）", () => {
  const m = msg({ from: "Mail Delivery Subsystem <mailer-daemon@googlemail.com>", subject: "Delivery Status Notification (Failure)",
    parts: [
      { mimeType: "text/plain", body: { data: b64(gmailBounce) } },
      { mimeType: "message/rfc822", headers: [{ name: "X-Tadakayo-Ref", value: "ml_LOG123abc" }, { name: "To", value: "taro@kaigo-sakura.or.jp" }], body: {}, parts: [{ mimeType: "text/plain", body: { data: b64("元の本文") } }] },
    ] });
  const p = M.planInbound({ msg: m, cases, logs: [{ id: "LOG123abc", to: "taro@kaigo-sakura.or.jp", sentAtMs: 0 }] });
  assert.equal(p.kind, "bounce"); assert.equal(p.log.id, "LOG123abc"); assert.equal(p.by, "ref");
});
t("自分たちのメール・知らない差出人", () => {
  assert.equal(M.planInbound({ msg: msg({ from: "kjk-staff@tadakayo.jp", subject: "x" }), cases }).kind, "own");
  const u = M.planInbound({ msg: msg({ from: "sales@unknown.example.jp", subject: "広告" }), cases });
  assert.equal(u.kind, "unmatched");
});
t("Message-ID が無ければ受信箱と Gmail の ID で重複を見分ける", () => {
  const m = msg({ id: "g9", from: "x@unknown.example.jp", subject: "x", messageId: "" });
  assert.equal(M.planInbound({ msg: m, cases, mailbox: "kjk@tadakayo.jp" }).dedupeKey, "kjk@tadakayo.jp:g9");
});
t("Chat の文", () => {
  const b = M.inboundChatText({ kind: "bounce", mention: "<users/123456>", caseNumber: 69, officeName: "さくら", caseId: "c1", to: "t@x.jp", reason: "550", mailbox: "kjk-staff@tadakayo.jp", baseUrl: "https://crm" });
  assert.match(b, /^📭 メールが届いていません/); assert.match(b, /<users\/123456> 案件 #69 さくら/); assert.match(b, /case-detail\.html\?id=c1/);
  const r = M.inboundChatText({ kind: "reply", caseNumber: 69, words: ["見送"], subject: "Re" });
  assert.match(r, /見送り・辞退の語あり/); assert.match(r, /PM の方（担当が決まっていません）/);
  const a = M.bounceActivityText({ to: "t@x.jp", reason: "550", subject: "お見積書" });
  assert.equal(a.subject, "メールが届いていません（t@x.jp）");
});

// ---- sendCaseEmail の送信記録（case-mail.js の log）----
const { runCaseMail } = require("../functions/case-mail.js");
const okRes = { ok: true, status: 200, json: async () => ({ id: "gm1" }), text: async () => "" };
{
  const seen = [];
  const out = await runCaseMail({ prepare: async () => ({ p: 1 }), post: async () => okRes, log: async (o) => seen.push(o), logError: () => {} });
  t("送れたら送信記録を書く（Gmail の ID と準備の値を渡す）", () => { assert.equal(seen.length, 1); assert.equal(seen[0].id, "gm1"); assert.deepEqual(seen[0].prepared, { p: 1 }); assert.equal(out.ok, true); });
  const out2 = await runCaseMail({ prepare: async () => ({}), post: async () => okRes, log: async () => { throw new Error("書けない"); }, logError: () => {} });
  t("送信記録に失敗しても送信は成功のまま・recordError にしない", () => { assert.equal(out2.ok, true); assert.equal(out2.recordError, undefined); });
  let logged = 0;
  await runCaseMail({ prepare: async () => ({}), post: async () => ({ ok: false, status: 400, text: async () => "" }), log: async () => { logged++; }, logError: () => {} }).catch(() => {});
  t("送れなかったときは送信記録を書かない", () => assert.equal(logged, 0));
}

console.log(`OK test-inbound-mail: 合計: ${n}/${n} 合格`);
