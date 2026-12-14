// 振り分け担当の決まり（2026-12-14 第1段・同日 必須化）。県ごとに「新しい案件の最初の振り分けをする人」を持つ。
// 保存先は appConfig/settings.triageAssignees（{ "東京都": ["メール", …], …, "unknownPref": ["メール", …] }）。
//   ・47県と「県が分からない問い合わせ」（キー "unknownPref"）のすべてに、必ず1人以上入れる。空の行があるときは保存させない（missingTriageKeys）
//   ・隠れた既定の人はいない: その県に人がいればその人たち／県が不明なら "unknownPref" の人たち／どちらも空なら空の配列（だれもいない）
// 画面（設定・ホーム・案件一覧）と Functions（受付通知）が同じ読み方をするため、functions/triage-rules.mjs にバイト単位で同じコピーを置く
// （scripts/check-shared-sync.sh で検査・正本はこちら）。Firebase にも他のファイルにも依存しない。テスト: scripts/test-triage-rules.mjs

/** 「県が分からない問い合わせ」の保存キー（県名と衝突しない） */
// キー名に __x__ の形は使えない（Firestore の予約名で保存が失敗する・2026-12-14 レビュー）
export const TRIAGE_UNKNOWN_KEY = "unknownPref";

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

/** 保存キー: 県名（空なら "unknownPref"＝県が分からない問い合わせ） */
export function triageKeyOf(prefecture) {
  const p = String(prefecture == null ? "" : prefecture).trim();
  return p || TRIAGE_UNKNOWN_KEY;
}

/** その県の振り分け担当（メールの配列）。県が不明なら「県が分からない問い合わせ」の人たち。だれも入っていなければ [] */
export function triageEmailsFor(map, prefecture) {
  if (!map || typeof map !== "object") return [];
  return cleanEmails(map[triageKeyOf(prefecture)]);
}

/** 空の行（人が1人もいない行）の保存キー一覧。47県（prefectures の順）→ 最後に "unknownPref" */
export function missingTriageKeys(map, prefectures) {
  const keys = [...(prefectures || []), TRIAGE_UNKNOWN_KEY];
  return keys.filter((k) => cleanEmails(map && typeof map === "object" ? map[k] : null).length === 0);
}

/** 行の見出し（保存キー → 画面・メッセージ用の名前） */
export function triageKeyLabel(key) {
  return key === TRIAGE_UNKNOWN_KEY ? "県が分からない問い合わせ" : key;
}

/** 空の行だけに emails を入れた新しい下書きを返す（既に人が入っている行は変えない）。map は書き換えない */
export function fillEmptyTriage(map, prefectures, emails) {
  const out = {};
  const src = map && typeof map === "object" ? map : {};
  for (const [k, v] of Object.entries(src)) { const c = cleanEmails(v); if (c.length) out[k] = c; }
  const add = cleanEmails(emails);
  if (!add.length) return out;
  for (const k of missingTriageKeys(out, prefectures)) out[k] = add.slice();
  return out;
}

/** 保存する値を作る（メールを整え、47県＋"unknownPref" の行だけにする）。空の行があるかは missingTriageKeys で先に確かめる */
export function triageMapForSave(draft, prefectures) {
  const out = {};
  for (const k of [...(prefectures || []), TRIAGE_UNKNOWN_KEY]) out[k] = cleanEmails(draft && typeof draft === "object" ? draft[k] : null);
  return out;
}

/** その人が振り分けを受け持つ県の一覧（「県が分からない問い合わせ」は含めない） */
export function prefecturesOfTriager(map, email, prefectures) {
  const me = low(email);
  if (!me) return [];
  return (prefectures || []).filter((p) => triageEmailsFor(map, p).some((e) => low(e) === me));
}

/** その人が「県が分からない問い合わせ」の担当か */
export function triagerCoversUnknown(map, email) {
  const me = low(email);
  return !!me && triageEmailsFor(map, "").some((e) => low(e) === me);
}
