// 振り分け担当の決まり（2026-12-14 第1段）。県ごとに「新しい案件の最初の振り分けをする人」を持つ。
// 保存先は appConfig/settings.triageAssignees（{ "東京都": ["メール", …], … }）。
//   ・空の県は作らない: 値が無い県・空にした県は次田さん（TRIAGE_DEFAULT_EMAIL）として扱う（読むときも同じ）
//   ・県が分からない案件も次田さん
// 画面（設定・ホーム・案件一覧）と Functions（受付通知）が同じ読み方をするため、functions/triage-rules.mjs にバイト単位で同じコピーを置く
// （scripts/check-shared-sync.sh で検査・正本はこちら）。Firebase にも他のファイルにも依存しない。テスト: scripts/test-triage-rules.mjs

export const TRIAGE_DEFAULT_EMAIL = "yoshinao-tsukuda@tadakayo.jp";

const low = (s) => String(s == null ? "" : s).trim().toLowerCase();

/** メールの並びを、空・重複（大文字小文字の違いも）を除いて整える */
export function cleanEmails(list) {
  const seen = new Set(), out = [];
  for (const v of Array.isArray(list) ? list : []) {
    const e = String(v == null ? "" : v).trim();
    if (!e || seen.has(low(e))) continue;
    seen.add(low(e));
    out.push(e);
  }
  return out;
}

/** その県の振り分け担当（メールの配列）。未設定・空・県が不明のときは次田さん1人 */
export function triageEmailsFor(map, prefecture) {
  const p = String(prefecture == null ? "" : prefecture).trim();
  const list = p && map && typeof map === "object" ? cleanEmails(map[p]) : [];
  return list.length ? list : [TRIAGE_DEFAULT_EMAIL];
}

/** 設定の値 → 全県ぶんの { 県: [メール…] }（空の県は次田さんで埋める）。prefectures は area.js の PREFECTURES */
export function fullTriageMap(map, prefectures) {
  const out = {};
  for (const p of prefectures || []) out[p] = triageEmailsFor(map, p);
  return out;
}

/** 保存する値を作る。空の県は次田さんを入れる（空の県は保存させない） */
export function triageMapForSave(draft, prefectures) {
  return fullTriageMap(draft, prefectures);
}

/** その人が振り分けを受け持つ県の一覧（未設定の県は次田さんの受け持ち） */
export function prefecturesOfTriager(map, email, prefectures) {
  const me = low(email);
  if (!me) return [];
  return (prefectures || []).filter((p) => triageEmailsFor(map, p).some((e) => low(e) === me));
}

/** 次田さん（既定の振り分け担当）か */
export function isTriageDefault(email) {
  return low(email) === low(TRIAGE_DEFAULT_EMAIL);
}
