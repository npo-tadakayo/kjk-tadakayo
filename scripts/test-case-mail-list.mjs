// 案件詳細の「送ったメール／受け取ったメール」（admin/js/case-mail-list.js）のテスト。node scripts/test-case-mail-list.mjs
import assert from "node:assert/strict";
import { mailListRows, mailListHtml } from "../admin/js/case-mail-list.js";
let n = 0; const ok = (fn) => { fn(); n++; };
const T = (iso) => ({ toMillis: () => Date.parse(iso) });
const logs = [
  { to: "a@x.jp", subject: "お見積書", sentAtMs: Date.parse("2026-11-01T00:00:00Z"), status: "sent" },
  { to: "b@x.jp", subject: "受注確定", sentAtMs: Date.parse("2026-11-10T00:00:00Z"), status: "bounced", bounce: { reason: "550 User unknown" } },
  { to: "a@x.jp", subject: "変更後", sentAtMs: Date.parse("2026-11-20T00:00:00Z"), status: "sent" },
];
const acts = [
  { type: "email_in", source: "inbound_mail", occurredAt: T("2026-11-05T00:00:00Z"), subject: "メール受信: Re: お見積書", body: "差出人: a@x.jp\n要旨: 見送ります" },
  { type: "email_in", occurredAt: T("2026-11-06T00:00:00Z"), subject: "手で書いた受信" }, // 手で足した記録は出さない
  { type: "gmail_sent", occurredAt: T("2026-11-01T00:00:00Z"), subject: "x" },
];
const rows = mailListRows(logs, acts);
ok(() => assert.equal(rows.length, 4));
ok(() => assert.deepEqual(rows.map((r) => r.state), ["送信済", "届いていない", "受信", "返事あり"])); // 新しい順
ok(() => assert.equal(rows[2].who, "a@x.jp"));
ok(() => assert.equal(rows[2].subject, "Re: お見積書"));
ok(() => assert.equal(rows[1].note, "550 User unknown"));
ok(() => assert.match(mailListHtml(rows), /届いていない/));
ok(() => assert.match(mailListHtml([]), /まだありません/));
ok(() => assert.ok(!mailListHtml([{ at: 1, dir: "in", state: "受信", who: "<b>", subject: "<script>" }]).includes("<script>"))); // 文字はエスケープ
console.log(`OK test-case-mail-list: 合計: ${n}/${n} 合格`);
