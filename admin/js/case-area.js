// admin/js/case-area.js — 案件一覧の住所の絞り込み・「所在地」・事業所番号の決まり（純粋関数・2026-12-22）
//
// ・「住所が未登録」は都道府県の選択肢だけに出す（地域・市町村には出さない）。3つの欄で矛盾する組み合わせを作らせない
// ・住所が未登録＝都道府県が分からないこと。地域は都道府県から決まるので、同時には選べない。市町村も選べない
// テスト: scripts/test-case-area.mjs
import { REGIONS, PREFECTURES } from "./area.js";
import { sortPrefsNorth, sortCitiesByPref } from "./sort-rules.js";

export const AREA_NONE = "__none__"; // 都道府県の「住所が未登録」（空文字だと「すべて」と区別できないため）

/** 案件の住所（c._area）が、選んだ3つの絞り込みに当てはまるか */
export function areaMatch(area, { region = "", pref = "", city = "" } = {}) {
  const a = area || {};
  if (region && a.region !== region) return false;
  if (pref === AREA_NONE) return !a.prefecture;
  if (pref && a.prefecture !== pref) return false;
  return !city || a.city === city;
}

/**
 * 住所の絞り込み3つの選択肢と、直したあとの選んだ値を返す。
 * 上を選ぶと下の選択肢はその範囲に実際に案件がある値だけに減る。
 * @param {object[]} areas 対象の案件の住所（{region,prefecture,city}）
 * @param {{region?:string, pref?:string, city?:string}} selected いま選ばれている値
 * @param {""|"region"|"pref"} changed 利用者が今変えた欄（地域を選んだら、矛盾する「住所が未登録」を外す）
 */
export function areaFilterState(areas, selected = {}, changed = "") {
  const rows = (areas || []).map((a) => a || {});
  // 昔の画面の値（地域・市町村の「住所が未登録」）は「すべて」として扱う
  const clean = (v) => (v && v !== AREA_NONE ? v : "");
  let region = clean(selected.region), pref = selected.pref || "", city = clean(selected.city);
  const hasBlank = rows.some((a) => !a.prefecture);
  if (pref === AREA_NONE && !hasBlank) pref = "";
  if (pref === AREA_NONE && region) {
    if (changed === "region") pref = ""; else region = "";
  }
  // 地域は8地方区分の固定順（案件がある地域だけ）
  const regions = REGIONS.filter((r) => rows.some((a) => a.region === r));
  if (!regions.includes(region)) region = "";
  const inRegion = rows.filter((a) => !region || a.region === region);
  // 都道府県は北から・市町村は都道府県の北から順に名前順（D-SORT-01）
  const prefs = sortPrefsNorth(inRegion.map((a) => a.prefecture));
  if (pref !== AREA_NONE && !prefs.includes(pref)) pref = "";
  const cityDisabled = pref === AREA_NONE;
  const cities = cityDisabled ? [] : sortCitiesByPref(inRegion.filter((a) => !pref || a.prefecture === pref));
  if (!cities.includes(city)) city = "";
  return { regions, prefs, cities, hasBlank, cityDisabled, values: { region, pref, city } };
}

/** 「所在地」の列の文字（例: 福岡県 八女市）。都道府県が分からなければ空（画面では「未登録」） */
export function placeLabel(area) {
  return area?.prefecture ? `${area.prefecture} ${area.city || ""}`.trim() : "";
}

/** 所在地の並び順（昇順）: 都道府県は北から・同じ県は市町村の名前順・未登録は末尾 */
export function comparePlace(a, b) {
  const idx = (x) => { const i = PREFECTURES.indexOf(x?.prefecture || ""); return i < 0 ? PREFECTURES.length : i; };
  return idx(a) - idx(b) || String(a?.city || "").localeCompare(String(b?.city || ""), "ja");
}

/** 事業所番号（事業所の値を優先し、無ければ案件の値。どちらも無ければ空） */
export function officeCodeOf(caseObj, office) {
  return String(office?.officeCode || caseObj?.officeCode || "").trim();
}
