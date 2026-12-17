// 合計見積書の画面から「まとめて事業所へ送付」するときの判定（2026-12-13 画面の改良 第4弾 U9c）
//
// 純粋関数だけ（画面とサーバーで同じ判定を使う）。正本はこのファイル。functions/quote-group-send-rules.mjs はバイト単位で同じコピー
// （functions は CommonJS で ESM を require できないため。scripts/check-shared-sync.sh が一致を見張る）。
//
// 送るもの: 法人の窓口へ1通。各事業所の最新の見積書PDF（1通10事業所まで）＋合計見積書PDF。
//   11事業所以上は、事業所を分けて2通以上にする（合計見積書PDFはどの通にも付ける。件名の終わりに（1/2）（2/2））。
// 宛先は、まとめに入っている事業所の連絡先のメールから選ぶ（既定は groupIndex が先頭の事業所）。
//
// 入力の「事業所の材料」:
//   { caseId, officeName, groupIndex, contactEmail（案件のいまのメール）, quote: { id, status, mailedAt, contactEmail } }

export const MAX_OFFICES_PER_MAIL = 10; // 1通に付ける事業所の見積書PDFの上限

const MAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

// 画面・サーバーに出す理由（短い日本語）
export const REASONS = {
  no_quotes: "送る見積書がありません",
  too_many: `1通に付けられる事業所は${MAX_OFFICES_PER_MAIL}までです`,
  duplicate: "同じ見積書が2回入っています",
  not_member: "このまとめの事業所の最新の見積書ではありません。画面を開き直してください",
  not_issued: "発行中の見積書ではありません（申し込み済みなど）。画面を開き直してください",
  expired: "有効期限が切れています",
  group_expired: "有効期限を過ぎた事業所があるため、まとめては送れません。その事業所の案件で「内容を変更する」から新しい版を作ってから、送り直してください",
  bad_recipient: "宛先は、まとめの事業所の連絡先のメールから選んでください",
  no_recipient: "宛先にできる連絡先のメールがありません。案件詳細の『連絡先を直す』で入れてください",
};
export const SKIP_REASONS = {
  accepted: "申し込み済みのため送りません",
  expired: "期限切れのため送りません",
  not_issued: "発行中ではないため送りません",
};

/** 事業所を1通あたり max 以下に分ける。できるだけ同じ数にそろえる（11 → 6＋5。10＋1にはしない）。空なら [] */
export function splitParts(items, max = MAX_OFFICES_PER_MAIL) {
  const list = Array.isArray(items) ? items.filter((x) => x !== undefined) : [];
  if (!list.length) return [];
  const m = Math.max(1, Math.floor(Number(max)) || MAX_OFFICES_PER_MAIL);
  const parts = Math.ceil(list.length / m);
  const base = Math.floor(list.length / parts);
  const extra = list.length % parts; // 先頭の extra 通は1事業所多い
  const out = [];
  let i = 0;
  for (let p = 0; p < parts; p++) {
    const n = base + (p < extra ? 1 : 0);
    out.push(list.slice(i, i + n));
    i += n;
  }
  return out;
}

/** 件名の終わりの「（1/2）」。1通だけなら "" */
export function partMark(part, parts) {
  return Number(parts) > 1 ? `（${Number(part)}/${Number(parts)}）` : "";
}

/**
 * この通が再送か。**この通に入れる見積書がすべて送付済み（mailedAt あり）のときだけ**【再送】にする。
 * 1つでもまだ送っていないものが入っていれば、事業所にとっては初めて届く内容なので【再送】にしない。
 * @param {{mailedAt?:any}[]} quotes
 */
export function isResendMail(quotes) {
  const list = Array.isArray(quotes) ? quotes.filter(Boolean) : [];
  return list.length > 0 && list.every((q) => !!q.mailedAt);
}

/**
 * 送る件名。公開の見積もりページのまとめ送付（functions/index.js sendQuotePdf）と同じ文面に、
 * 再送なら頭に【再送】、分けて送るなら終わりに（1/2）を付ける（どちらも無いときは今の件名と一字一句同じ）。
 */
export function groupMailSubject({ count, part = 1, parts = 1, resend = false } = {}) {
  return `${resend ? "【再送】" : ""}【NPO法人タダカヨ】お見積書（${count}事業所分）をお送りします${partMark(part, parts)}`;
}

// 時刻（Timestamp・Date・ミリ秒・{seconds}）をミリ秒に。読めなければ null（quote-group-join-rules.js の tsMs と同じ読み方）
function tsMs(v) {
  if (v == null) return null;
  if (typeof v === "number") return Number.isFinite(v) ? v : null;
  if (v instanceof Date) { const t = v.getTime(); return Number.isFinite(t) ? t : null; }
  if (typeof v.toMillis === "function") { const t = v.toMillis(); return Number.isFinite(t) ? t : null; }
  if (typeof v.toDate === "function") { const t = v.toDate().getTime(); return Number.isFinite(t) ? t : null; }
  const sec = v.seconds != null ? v.seconds : v._seconds;
  return sec != null ? Number(sec) * 1000 : null;
}

/**
 * 送れる状態の見積書か（発行中で、有効期限内のものだけ。申し込み済み・期限切れ・旧版は送らない）。送れなければ理由のコード。
 * 期限切れは status を見ない（どこも status を "expired" に書き換えないため）。validUntil が nowMs 以前なら期限切れ。
 */
export function sendBlockCode(quote, nowMs) {
  const q = quote || {};
  if (q.status === "issued") {
    const until = tsMs(q.validUntil);
    const now = Number.isFinite(nowMs) ? nowMs : Date.now();
    return until != null && until <= now ? "expired" : "";
  }
  if (q.status === "accepted") return "accepted";
  if (q.status === "expired") return "expired";
  return "not_issued";
}

/**
 * まとめの中の、有効期限が切れている事業所（発行中で validUntil が今以前の最新の見積もりを持つ事業所）。groupIndex の順。
 * 1事業所でもあれば、まとめ全体を送らない（2026-12-17。以前は期限切れの事業所だけ外して残りを送っていた）。
 * @returns {{office:object, ymd:string}[]} ymd は有効期限の日付（JST の YYYY-MM-DD）
 */
export function expiredOffices(offices, nowMs) {
  const gi = (o) => (o.groupIndex == null || !Number.isFinite(Number(o.groupIndex)) ? 9999 : Number(o.groupIndex));
  return (Array.isArray(offices) ? offices : []).filter((o) => o && o.quote && sendBlockCode(o.quote, nowMs) === "expired" && o.quote.status === "issued")
    .sort((a, b) => gi(a) - gi(b))
    .map((o) => ({ office: o, ymd: new Date(tsMs(o.quote.validUntil) + 9 * 3600 * 1000).toISOString().slice(0, 10) }));
}

/**
 * 事業所を「送る」と「送らない（理由つき）」に分ける。送る事業所は groupIndex の順（無ければ最後）。
 * @param {object[]} offices 事業所の材料（quote を持たないものは送らない側）
 * @param {number} [nowMs] 期限の判定に使う現在時刻（省略は今）
 * @returns {{ send: object[], skipped: {office:object, code:string, reason:string}[] }}
 */
export function splitSendable(offices, nowMs) {
  const send = [], skipped = [];
  const list = (Array.isArray(offices) ? offices : []).filter(Boolean);
  for (const o of list) {
    if (!o.quote) { skipped.push({ office: o, code: "not_issued", reason: SKIP_REASONS.not_issued }); continue; }
    const code = sendBlockCode(o.quote, nowMs);
    if (code) skipped.push({ office: o, code, reason: SKIP_REASONS[code] });
    else send.push(o);
  }
  const gi = (o) => (o.groupIndex == null || !Number.isFinite(Number(o.groupIndex)) ? 9999 : Number(o.groupIndex));
  send.sort((a, b) => gi(a) - gi(b));
  return { send, skipped };
}

/**
 * 宛先の候補。まとめの事業所の連絡先のメール（案件のいまのメール → 無ければ見積もりのメール）を、
 * 同じアドレス（大文字小文字は区別しない）ごとに1つにまとめ、groupIndex の順に並べる。形が正しくないものは出さない。
 * 既定（isDefault）は先頭の事業所（groupIndex が最小）のアドレス。
 * @param {object[]} offices 事業所の材料
 * @param {(s:string)=>string} [norm] メールの整え方（画面・サーバーとも normalizeEmail を渡す）
 * @returns {{email:string, officeNames:string[], isDefault:boolean}[]}
 */
export function recipientCandidates(offices, norm = (s) => String(s == null ? "" : s).trim()) {
  const gi = (o) => (o.groupIndex == null || !Number.isFinite(Number(o.groupIndex)) ? 9999 : Number(o.groupIndex));
  const list = (Array.isArray(offices) ? offices : []).filter(Boolean).map((o, i) => ({ o, i })).sort((a, b) => gi(a.o) - gi(b.o) || a.i - b.i);
  const byKey = new Map();
  const out = [];
  for (const { o } of list) {
    const email = norm(o.contactEmail || (o.quote && o.quote.contactEmail) || "");
    if (!email || !MAIL_RE.test(email)) continue;
    const key = email.toLowerCase();
    let c = byKey.get(key);
    if (!c) { c = { email, officeNames: [], isDefault: false }; byKey.set(key, c); out.push(c); }
    if (o.officeName && !c.officeNames.includes(o.officeName)) c.officeNames.push(o.officeName);
  }
  if (out.length) out[0].isDefault = true;
  return out;
}

/** 宛先の候補に、選んだアドレスがあるか（大文字小文字は区別しない）。あればその候補のアドレスを返す */
export function matchRecipient(offices, to, norm = (s) => String(s == null ? "" : s).trim()) {
  const want = norm(to).toLowerCase();
  if (!want) return "";
  // サーバーの確認は、案件のいまのメールと、見積もりに残るメールの両方を候補にする（画面の候補はその一部）
  for (const o of (Array.isArray(offices) ? offices : []).filter(Boolean)) {
    for (const raw of [o.contactEmail, o.quote && o.quote.contactEmail]) {
      const e = norm(raw || "");
      if (e && MAIL_RE.test(e) && e.toLowerCase() === want) return e;
    }
  }
  return "";
}

/**
 * サーバーで、送る依頼を確かめる（画面の判定は信用しない）。
 * @param {object} p
 * @param {object[]} p.members   いまのまとめの事業所の材料（quote はその案件の最新の見積もり）
 * @param {string[]} p.quoteIds  この通に付ける見積もりのID
 * @param {string} p.to          選んだ宛先
 * @param {(s:string)=>string} [p.norm]
 * @param {number} [p.nowMs]  期限の判定に使う現在時刻（省略は今）
 * @returns {{ok:true, to:string, offices:object[]} | {ok:false, code:string, reason:string}}
 */
export function checkSendRequest({ members, quoteIds, to, norm, nowMs } = {}) {
  const ng = (code) => ({ ok: false, code, reason: REASONS[code] });
  const ids = Array.isArray(quoteIds) ? quoteIds.map((x) => String(x == null ? "" : x)) : [];
  if (!ids.length || ids.some((x) => !x)) return ng("no_quotes");
  if (ids.length > MAX_OFFICES_PER_MAIL) return ng("too_many");
  if (new Set(ids).size !== ids.length) return ng("duplicate");
  const ms = (Array.isArray(members) ? members : []).filter(Boolean);
  // 1事業所でも期限切れがあれば、渡された見積書に入っていなくても、まとめ全体を断る（2026-12-17）
  const exp = expiredOffices(ms, nowMs);
  if (exp.length) {
    return { ok: false, code: "group_expired", reason: `${REASONS.group_expired}（${exp.map((e) => `${e.office.officeName || "事業所名未登録"}・有効期限 ${e.ymd}`).join("、")}）`,
      expired: exp.map((e) => ({ caseId: e.office.caseId, officeName: e.office.officeName || "", ymd: e.ymd })) };
  }
  const offices = [];
  for (const id of ids) {
    const o = ms.find((m) => m.quote && String(m.quote.id) === id);
    if (!o) return ng("not_member"); // 別のまとめ・旧版・まとめから外れた事業所
    const block = sendBlockCode(o.quote, nowMs);
    if (block === "expired") return ng("expired");
    if (block) return ng("not_issued");
    offices.push(o);
  }
  const matched = matchRecipient(ms, to, norm);
  if (!matched) return ng("bad_recipient");
  return { ok: true, to: matched, offices };
}
