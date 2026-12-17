// 見積もりの有効期限の判定（2026-12-17 期限切れの見積もりを事業所へ送らない）
//
// 背景: 10/31 発行・期限切れの見積もりを 12/14 に「事業所へ再送」し、先方がその見積書に承諾書を返したが、
//   受注確定が期限切れの判定で止まった。期限切れの見積もりが外に出る入口（送付・再送・まとめて送付・承諾書の印刷）を塞ぐ。
//
// 純粋関数だけ（画面とサーバーで同じ判定を使う）。正本はこのファイル。functions/quote-expiry.mjs はバイト単位で同じコピー
// （functions は CommonJS で ESM を require できないため。scripts/check-shared-sync.sh が一致を見張る）。
//
// 期限切れ ＝ status が "issued" で、validUntil が今以前。status は見ない（"expired" に書き換える処理はどこにも無い）。
// 読み方は quote-group-send-rules.js の sendBlockCode / tsMs と同じ。

/** 画面に出す「期限切れ」の1行（ボタンの横） */
export const EXPIRED_LINE = "有効期限を過ぎています";

/** 直しの窓から「内容を変更する」を開くとき、理由の欄に入れる文字。空文字なら入れない（2026-12-17 次田さん決定: 入れる） */
export const EXPIRED_REVISE_REASON = "有効期限切れのため改版（内容の変更なし）";

// 時刻（Timestamp・Date・ミリ秒・{seconds}）をミリ秒に。読めなければ null
export function tsMs(v) {
  if (v == null) return null;
  if (typeof v === "number") return Number.isFinite(v) ? v : null;
  if (v instanceof Date) { const t = v.getTime(); return Number.isFinite(t) ? t : null; }
  if (typeof v.toMillis === "function") { const t = v.toMillis(); return Number.isFinite(t) ? t : null; }
  if (typeof v.toDate === "function") { const t = v.toDate().getTime(); return Number.isFinite(t) ? t : null; }
  const sec = v.seconds != null ? v.seconds : v._seconds;
  return sec != null && Number.isFinite(Number(sec)) ? Number(sec) * 1000 : null;
}

/** 発行中（issued）で、有効期限が nowMs 以前なら true（nowMs 省略は今）。それ以外（申し込み済み・旧版・期限が読めない）は false */
export function isQuoteExpired(quote, nowMs) {
  const q = quote || {};
  if (q.status !== "issued") return false;
  const until = tsMs(q.validUntil);
  const now = Number.isFinite(nowMs) ? nowMs : Date.now();
  return until != null && until <= now;
}

/** 有効期限の日付（JST の YYYY-MM-DD）。読めなければ "" */
export function validUntilYmd(quote) {
  const ms = tsMs(quote && quote.validUntil);
  if (ms == null) return "";
  return new Date(ms + 9 * 3600 * 1000).toISOString().slice(0, 10);
}

/** 古い版（新しい版ができて置き換わった見積もり・status "superseded"）の送付ボタンの横の1行 */
export const SUPERSEDED_LINE = "新しい版があります";
/** 古い版を送ろうとしたときの文（サーバーが断る文・窓の本文） */
export const SUPERSEDED_MESSAGE = "新しい版があります。新しい版をお送りください（この見積もりは古い版です）";

/**
 * 事業所へ送れない見積もりか。送れなければ理由のコード（古い版 "superseded" を先に見る。古い版で期限切れでも "superseded"）。
 * 送れるなら ""。2026-12-17 次田さん決定: 古い版は送らない。
 */
export function sendBlockOf(quote, nowMs) {
  if (quote && quote.status === "superseded") return "superseded";
  if (isQuoteExpired(quote, nowMs)) return "expired";
  return "";
}

/** sendBlockOf の理由に応じた、サーバーが断る文（送れるなら ""） */
export function sendBlockMessage(quote, nowMs) {
  const code = sendBlockOf(quote, nowMs);
  return code === "superseded" ? SUPERSEDED_MESSAGE : code === "expired" ? expiredSendMessage(quote) : "";
}

/** サーバーが断るときの文（HttpsError・画面にそのまま出す） */
export function expiredSendMessage(quote) {
  const ymd = validUntilYmd(quote);
  return `この見積もりは有効期限（${ymd}）を過ぎているため送れません。「内容を変更する」で新しい版を作ってからお送りください`;
}
