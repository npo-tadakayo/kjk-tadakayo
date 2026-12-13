// admin/js/jst-date.js — 日付の組み立ての正本（日本時間 JST 固定）。純粋関数だけ（import なし・DOM なし・Firestore なし）。
// 2026-12-13 CRM改良 第3段 3-3（次田さん決定）。ズレID: T3-3
//
// なぜ: getFullYear / getMonth / getDate / getHours を使った日付の組み立ては「端末の時計の地域」で答えが変わる。
//   日本以外の設定の端末や、JST の 0:00〜9:00 のとき、入金予定日・期限が1日ずれることがある。
//   日本は夏時間が無いので、UTC に +9 時間（固定）して getUTC* で読めば、どの端末でも同じ答えになる。
//
// 入力（input）は次のどれでもよい: Date／ミリ秒の数値／ISO 文字列／"YYYY-MM-DD"（日付そのものとして読む）／
//   Firestore Timestamp（toDate・toMillis・seconds）／{_ts: ISO 文字列}（REST の形）。読めなければ null（文字列を返す関数は ""）。
//
// 日付の組み立ては、画面のコード（admin/js・js）ではここを通す。scripts/guard-ledger.mjs の jst-date-single-source が見張る。
// 端末の時計のゲッターを使ってよい例外（見張り jst-date-single-source の許可リスト）:
//   ・admin/js/zip-store.js … ZIP の DOS 日時は仕様上「ローカル時刻」で書く決まり（JST に直すと仕様と合わない）
// 写し:
//   ・mitsumori.html … ログイン不要の公開ページで admin の部品を import できない。同じ式（+9時間して getUTC*）の写しを中に持つ。式を変えるときは両方を直す
// 自前の JST ヘルパを持っていてよい import なしのファイル（端末の時計のゲッターは使っていない）:
//   ・admin/js/first-contact.js … functions/first-contact.mjs とバイト単位で同じ（check-shared-sync.sh）。import を足せない
//   ・admin/js/order-consent-rules.js … Functions の accept-rules.js の写し。import なしを保つ（scripts/test-own-reader.mjs が単独で読み込む）
//   ・functions/ … サーバー側は別に JST の部品を持つ（このモジュールの対象外）

const JST_MS = 9 * 3600e3;
const YMD = /^(\d{4})-(\d{2})-(\d{2})$/;
const pad2 = (n) => String(n).padStart(2, "0");

/** いろいろな形の日時 → ミリ秒。読めなければ null（"" や null や undefined も null。数の 0 は 1970-01-01 0:00 UTC として読む） */
export function jstToMs(input) {
  if (input == null || input === "") return null;
  let ms;
  if (typeof input === "number") ms = input;
  else if (input instanceof Date) ms = input.getTime();
  else if (typeof input === "string") ms = Date.parse(input.trim());
  else if (typeof input === "object") {
    if (typeof input.toMillis === "function") ms = input.toMillis();
    else if (typeof input.toDate === "function") ms = input.toDate().getTime();
    else if (typeof input.seconds === "number") ms = input.seconds * 1000;
    else if (typeof input._ts === "string") ms = Date.parse(input._ts);
    else return null;
  } else return null;
  return Number.isFinite(ms) ? ms : null;
}

/** JST の年月日・時分秒・曜日（0=日）。月は 1〜12。読めなければ null。"YYYY-MM-DD" の文字列は日付そのもの（時刻は 0:00） */
export function jstParts(input) {
  if (typeof input === "string") {
    const m = YMD.exec(input.trim());
    if (m) {
      const y = Number(m[1]), mo = Number(m[2]), d = Number(m[3]);
      return { y, m: mo, d, hh: 0, mm: 0, ss: 0, dow: new Date(Date.UTC(y, mo - 1, d)).getUTCDay() };
    }
  }
  const ms = jstToMs(input);
  if (ms == null) return null;
  const t = new Date(ms + JST_MS);
  return {
    y: t.getUTCFullYear(), m: t.getUTCMonth() + 1, d: t.getUTCDate(),
    hh: t.getUTCHours(), mm: t.getUTCMinutes(), ss: t.getUTCSeconds(), dow: t.getUTCDay(),
  };
}

/** JST の日付 "YYYY-MM-DD"（sep で区切りを変えられる。"" なら YYYYMMDD）。読めなければ "" */
export function jstYmd(input, sep = "-") {
  const p = jstParts(input);
  return p ? `${p.y}${sep}${pad2(p.m)}${sep}${pad2(p.d)}` : "";
}

/** JST の和文の日付「2026年12月1日」。読めなければ "" */
export function jstJaDate(input) {
  const p = jstParts(input);
  return p ? `${p.y}年${p.m}月${p.d}日` : "";
}

/** JST の年月 "YYYY-MM"。読めなければ "" */
export function jstMonthKey(input) {
  const p = jstParts(input);
  return p ? `${p.y}-${pad2(p.m)}` : "";
}

/** JST の "YYYY-MM-DD HH:MM"。読めなければ "" */
export function jstDateTimeStr(input) {
  const p = jstParts(input);
  return p ? `${p.y}-${pad2(p.m)}-${pad2(p.d)} ${pad2(p.hh)}:${pad2(p.mm)}` : "";
}

/** "YYYY-MM-DD" として正しい日付か（2026-02-30 のような存在しない日は不可） */
export function isValidJstYmd(v) {
  const m = YMD.exec(String(v || ""));
  if (!m) return false;
  return new Date(Date.UTC(+m[1], +m[2] - 1, +m[3])).toISOString().slice(0, 10) === v;
}

/** "YYYY-MM-DD"（JST の日付）の 0:00 JST のミリ秒。正しくない日付は null */
export function jstMidnightMs(ymd) {
  if (!isValidJstYmd(ymd)) return null;
  const m = YMD.exec(ymd);
  return Date.UTC(+m[1], +m[2] - 1, +m[3]) - JST_MS;
}

/** 年・月（1〜12）から n か月後の { y, m } を返す。月またぎ・年またぎは繰り上げる（n は負でもよい） */
export function shiftMonth(y, m, n) {
  const t = y * 12 + (m - 1) + n;
  return { y: Math.floor(t / 12), m: (((t % 12) + 12) % 12) + 1 };
}

/**
 * 日付（JST）の「n か月後の月末」の "YYYY-MM-DD"。年・月から作る（日は使わない）。
 *   例: monthEndYmd(2026, 11, 2) → "2027-01-31"（11月の翌々月末）／ monthEndYmd(2027, 12, 2) → "2028-02-29"
 */
export function monthEndYmd(y, m, n) {
  const t = shiftMonth(y, m, n);
  const d = new Date(Date.UTC(t.y, t.m, 0)).getUTCDate(); // 翌月の 0 日 = その月の末日
  return `${t.y}-${pad2(t.m)}-${pad2(d)}`;
}

/** input（JST の日付）の n か月後の月末の 0:00 JST の Date。読めなければ null（振込予定日＝申請月の翌々月末は n=2） */
export function jstMonthEnd(input, n) {
  const p = jstParts(input);
  if (!p) return null;
  return new Date(jstMidnightMs(monthEndYmd(p.y, p.m, n)));
}

/**
 * input（JST の日付）の n か月後の同じ日の 0:00 JST の Date。月末は JS の setMonth と同じく繰り上がる（1/31 の1か月後 → 3/3 など）。
 * 見積書の有効期限（発行日の1か月後）で使う。読めなければ null
 */
export function jstAddMonths(input, n) {
  const p = jstParts(input);
  if (!p) return null;
  return new Date(Date.UTC(p.y, p.m - 1 + n, p.d) - JST_MS);
}
