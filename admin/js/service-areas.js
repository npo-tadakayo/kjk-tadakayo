// admin/js/service-areas.js — スタッフの「伺える地域」（2026-12-03 次田さん決定）
//
// 何を持つか
//   users/{email}.serviceAreas          都道府県名の配列（並びは PREFECTURES の順＝北海道→沖縄県）。市町村・住所は持たない
//   users/{email}.serviceAreasUpdatedAt サーバー時刻（本人が保存した時刻。ルールで request.time と一致を求める）
//   ・serviceAreas が無い（配列でない）＝「未入力」。空の配列 [] ＝「伺える地域なし」として保存済み（未入力とは分ける）
//
// 誰が書くか
//   ・本人: 育成コースの画面（learning.html）の「伺える地域」カード。firestore.rules の users に本人用の道がある
//     （serviceAreas と serviceAreasUpdatedAt だけ・47都道府県名だけ・47件まで）
//   ・管理者: スタッフ管理（users.html）で代わりに編集
//   ・練習モード中でも本番DB（getProdFirestore）に書く（ロールと同じく本番の users が正）
//
// 都道府県名の一覧は area.js の PREFECTURES、地方の名前は area.js の REGIONS（8地方区分）を使う。
// 判定・表示文字列はここに集め、scripts/test-service-areas.mjs で確かめる。
import { PREFECTURES, REGIONS } from "./area.js";

export { PREFECTURES };

// 地方ごとの都道府県の数（PREFECTURES の並びのまま区切る）。北海道1・東北6・関東7・中部9・近畿7・中国5・四国4・九州・沖縄8
const REGION_SIZES = [1, 6, 7, 9, 7, 5, 4, 8];

/** 地方ごとのまとまり [{ region, prefs: [都道府県名…] }]（チェックボックスの並び） */
export const AREA_GROUPS = (() => {
  const out = [];
  let i = 0;
  REGIONS.forEach((region, k) => { out.push({ region, prefs: PREFECTURES.slice(i, i + REGION_SIZES[k]) }); i += REGION_SIZES[k]; });
  return out;
})();

const ORDER = new Map(PREFECTURES.map((p, i) => [p, i]));

/** 都道府県名か */
export const isPrefecture = (s) => ORDER.has(s);

/** 知らない名前・重複を捨て、PREFECTURES の順に並べる（保存する値はかならずこれを通す） */
export function normalizeAreas(list) {
  if (!Array.isArray(list)) return [];
  return [...new Set(list.filter((x) => typeof x === "string" && ORDER.has(x)))].sort((a, b) => ORDER.get(a) - ORDER.get(b));
}

/** ルールと同じ条件か（配列・47件まで・すべて都道府県名） */
export function isValidAreas(list) {
  return Array.isArray(list) && list.length <= PREFECTURES.length && list.every((x) => ORDER.has(x));
}

/** 入力済みか（serviceAreas が配列なら、空でも入力済み＝「伺える地域なし」） */
export const hasEnteredAreas = (areas) => Array.isArray(areas);

export const AREAS_NONE_TEXT = "未入力";
export const AREAS_EMPTY_TEXT = "伺える地域なし";

/** 表示文字列。未入力＝「未入力」／空＝「伺える地域なし」／ほかは県名を「・」でつなぐ（詰めない） */
export function areasText(areas) {
  if (!hasEnteredAreas(areas)) return AREAS_NONE_TEXT;
  const list = normalizeAreas(areas);
  return list.length ? list.join("・") : AREAS_EMPTY_TEXT;
}

// 絞り込みのセレクトの値。"" ＝すべて／"__none__" ＝未入力の人／ほかは都道府県名
export const AREA_FILTER_ALL = "";
export const AREA_FILTER_NONE = "__none__";

/** 絞り込みに当てはまるか（areas はその人の serviceAreas） */
export function matchesAreaFilter(areas, key) {
  if (!key) return true;
  if (key === AREA_FILTER_NONE) return !hasEnteredAreas(areas);
  return hasEnteredAreas(areas) && areas.includes(key);
}

/** 絞り込みのセレクトの選択肢 [{ value, label }]（すべて → 未入力 → 北海道〜沖縄県） */
export function areaFilterOptions() {
  return [
    { value: AREA_FILTER_ALL, label: "伺える地域：すべて" },
    { value: AREA_FILTER_NONE, label: "伺える地域：未入力の人" },
    ...PREFECTURES.map((p) => ({ value: p, label: p })),
  ];
}

/** 地方ごとに何県選んでいるか（例: 「関東 3／7」の表示用） */
export function countByRegion(areas) {
  const set = new Set(normalizeAreas(areas));
  return AREA_GROUPS.map((g) => ({ region: g.region, selected: g.prefs.filter((p) => set.has(p)).length, total: g.prefs.length }));
}

function esc(s) { return String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c])); }

/**
 * 地方ごとにまとめたチェックボックスの HTML。cls はチェックボックスに付けるクラス（読み取りに使う）。
 * 地方ごとに「この地方をすべて選ぶ／外す」のボタン（data-area-region）も付ける。
 */
export function areaCheckboxesHtml(selected, { cls = "sa-pref", idPrefix = "sa" } = {}) {
  const set = new Set(normalizeAreas(selected));
  return AREA_GROUPS.map((g, gi) => `<fieldset class="sa-group">
    <legend>${esc(g.region)}<button type="button" class="sa-all" data-area-region="${gi}" data-area-cls="${esc(cls)}" aria-label="${esc(g.region)}をすべて選ぶ／外す">すべて</button></legend>
    <div class="sa-prefs">${g.prefs.map((p, pi) => {
      const id = `${idPrefix}-${gi}-${pi}`;
      return `<label class="sa-pref-label" for="${id}"><input type="checkbox" id="${id}" class="${esc(cls)}" value="${esc(p)}" data-area-group="${gi}" ${set.has(p) ? "checked" : ""}>${esc(p)}</label>`;
    }).join("")}</div>
  </fieldset>`).join("");
}

/** 画面のチェックボックスから選んだ都道府県を読む（PREFECTURES の順） */
export function readCheckedAreas(root, cls = "sa-pref") {
  return normalizeAreas([...root.querySelectorAll(`input.${cls}:checked`)].map((c) => c.value));
}

/** 「すべて」ボタン: その地方が全部選ばれていれば外す、そうでなければ全部選ぶ */
export function toggleRegion(root, btn) {
  const gi = btn.dataset.areaRegion, cls = btn.dataset.areaCls || "sa-pref";
  const boxes = [...root.querySelectorAll(`input.${cls}[data-area-group="${gi}"]`)];
  const all = boxes.length && boxes.every((b) => b.checked);
  boxes.forEach((b) => { b.checked = !all; });
}

/** 保存する値（本人・管理者で共通）。serverTimestamp は呼び出し側から渡す（node のテストで Firestore を読まないため） */
export function areasPatch(list, serverTimestamp) {
  return { serviceAreas: normalizeAreas(list), serviceAreasUpdatedAt: serverTimestamp() };
}
