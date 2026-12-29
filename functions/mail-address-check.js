// 公開フォームから届いたメールアドレスを、受け付ける前に確かめる（2026-12-29）。
//   1. 全角・似た記号を直す（email-guard.js）  2. 形の誤りを断る  3. メールを受け取れないドメインを DNS で見つけて断る
// DNS で分かるのは「@」の後ろの誤りだけ。DNS が応えない・時間切れのときは unknown として通す（受付を止めない）。
const { Resolver } = require("node:dns").promises;
const { domainToUnicode } = require("node:url");
const Guard = require("./email-guard");

const TIMEOUT_MS = 2500;
const NEGATIVE = new Set(["ENOTFOUND", "ENODATA", "NXDOMAIN"]);
const codeOf = (e) => (e && e.code) || String((e && e.message) || e);

function within(p, ms) {
  let t;
  const limit = new Promise((_, rej) => { t = setTimeout(() => rej(Object.assign(new Error("timeout"), { code: "ETIMEOUT" })), ms); });
  return Promise.race([p, limit]).finally(() => clearTimeout(t));
}

/** @returns {Promise<"ok"|"no_mail"|"unknown">} */
async function domainStatus(domain, { dns, timeoutMs = TIMEOUT_MS } = {}) {
  // エミュレータのテストは外へ出さない（example.test などが断られないように）
  if (!dns && process.env.FIRESTORE_EMULATOR_HOST) return "unknown";
  const r = dns || new Resolver({ timeout: timeoutMs, tries: 1 });
  try {
    const mx = await within(r.resolveMx(domain), timeoutMs);
    if (mx.length === 1 && (mx[0].exchange === "" || mx[0].exchange === ".")) return "no_mail"; // 「メールを受けない」という宣言（RFC 7505）
    if (mx.length) return "ok";
  } catch (e) {
    const c = codeOf(e);
    if (c === "ENOTFOUND" || c === "NXDOMAIN") return "no_mail";
    if (!NEGATIVE.has(c)) return "unknown";
  }
  // MX が無くても、A / AAAA があれば届く（RFC 5321 §5.1）
  const rs = await Promise.allSettled([within(r.resolve4(domain), timeoutMs), within(r.resolve6(domain), timeoutMs)]);
  if (rs.some((x) => x.status === "fulfilled" && x.value.length)) return "ok";
  return rs.every((x) => x.status === "fulfilled" || NEGATIVE.has(codeOf(x.reason))) ? "no_mail" : "unknown";
}

/** 古い画面の type="email" が xn--… に変えた似た記号を、元に戻して直す（info@exam−ple.jp → info@exam-ple.jp） */
function cleanSubmitted(raw) {
  const v = Guard.clean(raw), at = v.lastIndexOf("@");
  if (at < 0 || !/xn--/i.test(v.slice(at))) return v;
  const uni = domainToUnicode(v.slice(at + 1));
  return uni && uni.search(Guard.HYPHEN_LIKE) >= 0 ? v.slice(0, at + 1) + Guard.clean(uni) : v;
}

/**
 * 空欄は呼び出し側に任せて通す（これまでと同じ）。
 * @returns {Promise<{ok:true,email:string}|{ok:false,email:string,message:string}>}
 */
async function checkSubmittedEmail(raw, opts) {
  const email = cleanSubmitted(raw);
  if (!email) return { ok: true, email };
  const bad = Guard.error(email);
  if (bad) return { ok: false, email, message: bad };
  const st = await domainStatus(email.slice(email.lastIndexOf("@") + 1).toLowerCase(), opts);
  if (st !== "no_mail") return { ok: true, email };
  const s = Guard.suggestion(email);
  return { ok: false, email, message: `ご入力のメールアドレス（${email}）には、メールをお届けできないようです。「@」の後ろに間違いがないかご確認ください。${s ? `もしかして：${s}` : ""}` };
}

module.exports = { checkSubmittedEmail, domainStatus, cleanSubmitted };
