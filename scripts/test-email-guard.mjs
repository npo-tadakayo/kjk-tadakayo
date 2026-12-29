// メールアドレスの打ち間違い防止（email-guard.js / mail-address-check.js）。node scripts/test-email-guard.mjs
// 外へは繋がない（DNS は偽物を渡す）
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";
const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const require = createRequire(path.join(REPO, "functions/index.js"));
const rd = (p) => fs.readFileSync(path.join(REPO, p), "utf8");
const G = require("./email-guard.js"), M = require("./mail-address-check.js"), N = require("./normalize.js");
let n = 0;
const eq = (a, b, m) => { assert.deepEqual(a, b, m); n++; };
const ok = (c, m) => { assert.ok(c, m); n++; };

eq(rd("js/email-guard.js"), rd("functions/email-guard.js"), "公開ページの写しが正本と同じ");
eq(rd("admin/js/email-guard.js"), rd("functions/email-guard.js"), "CRM の写しが正本と同じ");

// 直す
for (const h of ["\u2212", "\u2010", "\u2011", "\u2013", "\u2014", "\u2015", "ー", "－", "ｰ", "─", "一"]) {
  eq(G.clean(`info${h}k@exam${h}ple.or.jp`), "info-k@exam-ple.or.jp", `U+${h.charCodeAt(0).toString(16)}`);
  eq(N.normalizeEmail(`info${h}k@example.or.jp`), "info-k@example.or.jp", "保存前の整え方も同じ");
}
eq(G.clean("　ｉｎｆｏ＠ｅｘａｍｐｌｅ。ｊｐ "), "info@example.jp");
eq(G.clean("in fo\u200B@example.jp\n"), "info@example.jp");
eq(G.clean(undefined), "");
eq([G.clean("info@exam\u00ADple.jp"), N.normalizeEmail("info@exam\u00ADple.jp")], ["info@example.jp", "info@example.jp"], "見えないソフトハイフンは消す（- にしない）");
// 正しいものは変えない・止めない
for (const a of ["info@example.jp", "a.b-c_d+e@sub.example.co.jp", "a..b@docomo.ne.jp", "abc.@ezweb.ne.jp", "o'neil@example.com", "Info@Example.JP"]) {
  eq([G.clean(a), G.error(a), G.suggestion(a), N.normalizeEmail(a)], [a, null, null, a], a);
}
// 直せない誤り
for (const [a, re] of [["たろう@example.jp", /使えない文字（「た」）/], ["info@example,jp", /カンマ/], ["info.example.jp", /「@」がありません/], ["a@b@example.jp", /2つ以上/], ["", /入力/], [`${"a".repeat(250)}@example.jp`, /長すぎ/]]) { assert.match(G.error(a), re); n++; }
for (const a of ["@example.jp", "info@", "info@example", "info@example..jp", "info@-a.jp", "info@example.j", "info@example.jp."]) ok(G.error(a), a);
// もしかして
eq(["a@gmial.com", "a@yahoo.co.jo", "a@example.cojp", "a@example.con"].map(G.suggestion), ["a@gmail.com", "a@yahoo.co.jp", "a@example.co.jp", "a@example.com"]);
for (const a of ["a@gmail.com", "a@ymail.com", "a@yahoo.com", "a@outlook.jp", "a@constructor", "a@i.softbank.jp"]) eq(G.suggestion(a), null, a);
ok(G.same("Info\u2212k@example.jp", "info-k@example.jp") && !G.same("a@example.jp", "b@example.jp"));

// ドメインの確かめ
const err = (code) => async () => { throw Object.assign(new Error(code), { code }); };
const dns = (mx, a = err("ENODATA"), aaaa = err("ENODATA")) => ({ resolveMx: mx, resolve4: a, resolve6: aaaa });
const mx1 = async () => [{ exchange: "mx.example.jp", priority: 10 }];
const st = (d, o = {}) => M.domainStatus("example.jp", { dns: d, ...o });
eq(await st(dns(mx1)), "ok");
eq(await st(dns(err("ENOTFOUND"))), "no_mail", "ドメインが無い");
eq(await st(dns(async () => [{ exchange: "", priority: 0 }])), "no_mail", "メールを受けない宣言");
eq(await st(dns(err("ENODATA"), async () => ["192.0.2.1"])), "ok", "MX が無くても A があれば届く");
eq(await st(dns(err("ENODATA"))), "no_mail");
eq(await st(dns(err("ESERVFAIL"))), "unknown", "DNS の障害では止めない");
eq(await st(dns(err("ENODATA"), err("ESERVFAIL"))), "unknown");
eq(await st(dns(() => new Promise(() => {})), { timeoutMs: 30 }), "unknown", "時間切れでは止めない");
// 受け口
eq(await M.checkSubmittedEmail("", { dns: dns(err("ENOTFOUND")) }), { ok: true, email: "" }, "空欄はこれまでどおり通す");
eq(await M.checkSubmittedEmail("info−k@example.jp", { dns: dns(mx1) }), { ok: true, email: "info-k@example.jp" });
eq((await M.checkSubmittedEmail("info@example", { dns: dns(mx1) })).ok, false);
const ng = await M.checkSubmittedEmail("a@gmial.com", { dns: dns(err("ENOTFOUND")) });
ok(!ng.ok && /お届けできない/.test(ng.message) && /もしかして：a@gmail\.com/.test(ng.message));
// 古い画面の type="email"（Chrome）が xn-- に変えた似た記号を戻す。ふつうの日本語ドメインは変えない
eq(M.cleanSubmitted("info@xn--example-qe0d.or.jp"), "info@exam-ple.or.jp");
eq(M.cleanSubmitted("info@xn--wgv71a119e.jp"), "info@xn--wgv71a119e.jp");

// 結線
const fn = rd("functions/index.js");
eq(fn.match(/MailAddressCheck\.checkSubmittedEmail\(body\.email\)/g).length, 2, "問い合わせと見積もりの2つの受け口");
for (const f of ["index.html", "mitsumori.html", "permission.html"]) ok(/js\/email-guard\.js\?v=/.test(rd(f)) && /EmailGuard\.check\(/.test(rd(f)), f);
ok(/data-email-confirm="email"/.test(rd("index.html")) && /data-email-confirm="contactEmail"/.test(rd("mitsumori.html")), "確認用の欄");
for (const f of fs.readdirSync(path.join(REPO, "admin")).filter((x) => x.endsWith(".html"))) {
  if (/type="email"|inputmode="email"/.test(rd("admin/" + f))) ok(/src="\/js\/email-guard\.js"/.test(rd("admin/" + f)), `admin/${f} が部品を読む`);
}
console.log(`OK: test-email-guard（${n} 件）`);
