// admin/js/search-rules.js — 検索の決まり（純粋関数・2026-12-13 CRM改良 2-5b）
//
// 決め事台帳 D-SORT-03（ズレ一覧 S5〜S7）の正本。画面で文字を打って探すときはここを通す。
//   ・全角と半角・ひらがなとカタカナ・大文字と小文字・スペース・ハイフン（長音やダッシュも）の違いを吸収する
//   ・スペースで区切った複数の言葉は「全部を含む」で絞る。1つの言葉は1つの項目の中で探す（項目をまたがない）
//   ・漢字の読みは持っていないので、漢字の名前をひらがなで探しても当たらない
//   ・選択肢が10件以上の選択欄には、打って絞れる入力欄を付ける（select-filter.js・今のプルダウンはそのまま）
// テスト: scripts/test-search-rules.mjs
// ハイフン・ダッシュ類は消す。長音「ー」は数字に挟まれたとき（電話の 0965ー12 など）だけ消す
// （「ビー」と「ビ」を同じにしない・2-5b レビュー低）
const DASHES = /[-−‐‑‒–—―－]/g;
const LONG_BETWEEN_DIGITS = /(\d)[ーｰ](?=\d)/g;

/** 照らし合わせるための形。NFKC → ひらがなをカタカナに → 小文字 → スペースとハイフンを除く */
export function normalizeSearch(s) {
  return String(s ?? "").normalize("NFKC")
    .replace(/[ぁ-ゖ]/g, (ch) => String.fromCharCode(ch.charCodeAt(0) + 0x60))
    .toLowerCase()
    .replace(/\s+/g, "")
    .replace(DASHES, "")
    .replace(LONG_BETWEEN_DIGITS, "$1");
}

/** 検索の言葉を、スペース（全角も）で区切って照らし合わせる形にする */
export function searchTerms(q) {
  return String(q ?? "").normalize("NFKC").split(/\s+/).map(normalizeSearch).filter(Boolean);
}

/** fields（文字の並び）のどれかに、言葉が1つずつ全部含まれていれば true。空の検索はすべて true */
export function matchesSearch(fields, q) {
  const terms = searchTerms(q);
  if (!terms.length) return true;
  const hay = (fields || []).map(normalizeSearch).filter(Boolean);
  return terms.every((t) => hay.some((h) => h.includes(t)));
}

/**
 * 案件を探す対象の項目（案件一覧・カンバン共通）。
 * 事業所名・法人名・担当者名・サービス種別・案件番号（#577 と 577）・電話・事業所番号・市町村。
 * office は案件の officeId の事業所の文書（無ければ null）
 */
export function caseSearchFields(c, office) {
  const x = c || {}, o = office || {};
  const no = x.caseNumber != null && x.caseNumber !== "" ? String(x.caseNumber) : "";
  return [
    x.officeName, x.corpName, x.contactName, x.serviceType,
    no, no ? `#${no}` : "",
    x.contactPhone, x.phone, o.phone,
    x.officeCode, o.officeCode,
    (x._area && x._area.city) || x.city || o.city,
  ].filter((v) => v != null && v !== "").map(String);
}

/** 絞り込みの入力欄を出すか（選択肢が10件以上） */
export const FILTER_MIN = 10;
export function showFilterFor(count) { return count >= FILTER_MIN; }

/**
 * 選択肢を絞る。値が空のもの（「すべて」など）と "__" で始まる特別な値（「未割当」「住所が未登録」など）と、
 * いま選ばれている値は、言葉に当たらなくても残す。options は {value, text} の並び（並びは変えない）
 */
export function filterOptions(options, q, keepValue) {
  const terms = searchTerms(q);
  if (!terms.length) return (options || []).slice();
  return (options || []).filter((o) => o.value === "" || String(o.value).startsWith("__")
    || (keepValue !== "" && o.value === keepValue)
    || matchesSearch([o.text], q));
}
