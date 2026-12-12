// admin/js/sort-rules.js — 並び順の決まり（純粋関数・2026-12-13 CRM改良 2-5a）
//
// 決め事台帳 D-SORT-01・02（ズレ一覧 S1〜S4）の正本。画面で並べ替えるときはここを通す。
//   ・都道府県は北から（JIS順＝area.js の PREFECTURES の順）。知らない名前は末尾
//   ・市町村は、都道府県の北から順に、同じ都道府県の中は名前順（表示は市町村名のまま・決定 12/13）
//   ・認定パートナーなどは名前順。名前の無いものは末尾
//   ・発注者の最初の値は、発注者一覧にいればログインした人・いなければ一覧の先頭（決定 12/13）
// 人を選ぶ候補の並び（自分→名前順）は people-pick.js が正本。
// テスト: scripts/test-sort-rules.mjs
import { PREFECTURES } from "./area.js";

const prefIndex = (p) => { const i = PREFECTURES.indexOf(p); return i < 0 ? PREFECTURES.length : i; };
const byJa = (a, b) => String(a).localeCompare(String(b), "ja");

/** 都道府県の名前を北から並べる（重複と空は除く） */
export function sortPrefsNorth(prefs) {
  return [...new Set((prefs || []).filter(Boolean))]
    .sort((a, b) => prefIndex(a) - prefIndex(b) || byJa(a, b));
}

/**
 * 市町村の名前を、都道府県の北から順・同じ都道府県の中は名前順に並べる（重複と空は除く）。
 * 同じ名前の市町村が複数の都道府県にあるときは、いちばん北の都道府県の位置に1つだけ置く。
 * @param {{prefecture?: string, city?: string}[]} rows
 */
export function sortCitiesByPref(rows) {
  const first = new Map(); // 市町村名 → いちばん北の都道府県の位置
  for (const r of rows || []) {
    const city = r && r.city;
    if (!city) continue;
    const i = prefIndex(r.prefecture || "");
    if (!first.has(city) || i < first.get(city)) first.set(city, i);
  }
  return [...first.keys()].sort((a, b) => first.get(a) - first.get(b) || byJa(a, b));
}

/** 名前順（日本語）。名前の無いものは末尾 */
export function sortByName(list, nameOf) {
  return (list || []).slice().sort((a, b) => {
    const na = String(nameOf(a) || ""), nb = String(nameOf(b) || "");
    if (!na !== !nb) return na ? -1 : 1;
    return byJa(na, nb);
  });
}

// 名前を照らし合わせるための形（全角半角をそろえ、スペースをすべて除く）
const nameKey = (s) => String(s ?? "").normalize("NFKC").replace(/\s+/g, "");

/**
 * 発注者のプルダウンに並べる名前。今の値が一覧に無い（設定から外した人の古い発注など）ときは
 * 末尾に足して、直すときに空にならないようにする（2026-12-13 2-5a レビュー中）。
 */
export function ordererChoices(list, current) {
  const names = (list || []).filter(Boolean);
  return current && !names.includes(current) ? [...names, current] : names;
}

/**
 * 発注者の最初の値。発注者一覧（設定の名前の並び）に、ログインした人の名前（候補を複数渡せる）が
 * あればその一覧の表記で返す。無ければ一覧の先頭。一覧が空なら空文字。
 */
export function defaultOrderer(list, myNames) {
  const names = (list || []).filter(Boolean);
  const mine = (myNames || []).map(nameKey).filter(Boolean);
  const hit = names.find((n) => mine.includes(nameKey(n)));
  return hit || names[0] || "";
}
