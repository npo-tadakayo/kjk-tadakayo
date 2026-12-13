// admin/js/doc-people.js — 書類に出す人名・連絡先は設定（appConfig/settings）から読む（2026-12-13 CRM改良 2-6c・ズレ一覧 M8）。
// 次田さんの決定（12/13）: 人名は設定画面から変えられるようにし、コードに書かない。設定が空なら、空のまま書類を作らずに止める
//   （2-3 の決定29「設定を読めないときに黙って既定値で動かない」と同じ考え）。
// 純粋関数（Firebase に触れない）。テストは scripts/test-doc-people.mjs。
import { SETTINGS_FAILED } from "./settings-load.js";

/** 設定の欄の名前（止めるときの知らせに出す。設定画面のラベルと同じ言葉） */
export const DOC_PEOPLE_LABELS = {
  poIssuerRep: "発注書の代表者（理事長等）",
  poOrderers: "発注者",
  quoteDefaultStaff: "見積書の担当（担当営業が決まっていないとき）",
  partnerContactName: "認定パートナー向け資料の担当",
  partnerContactEmail: "認定パートナー向け資料のメール",
};

const str = (v) => String(v ?? "").trim();

/** 発注者の一覧（設定の poOrderers。無ければ古い1人の値 poOrdererName。どちらも無ければ空） */
export function poOrdererList(st) {
  st = st || {};
  const list = Array.isArray(st.poOrderers) ? st.poOrderers.map(str).filter(Boolean) : [];
  if (list.length) return list;
  return str(st.poOrdererName) ? [str(st.poOrdererName)] : [];
}

/** 氏名から姓（空白の前）。空白が無ければ氏名のまま */
function surnameOf(name) {
  const s = str(name);
  return s ? s.split(/[\s　]+/)[0] : "";
}

/**
 * 発注書の人名。o は発注（o.ordererName＝注文ごとに選んだ発注者）、st は設定。
 * → { issuerRep, ordererName, sealName, missing: [空の欄の名前] }
 */
export function poPeople(o, st) {
  st = st || {};
  const issuerRep = str(st.poIssuerRep);
  const ordererName = str(o && o.ordererName) || poOrdererList(st)[0] || "";
  const sealName = surnameOf(ordererName) || str(st.poSealText);
  const missing = [];
  if (!issuerRep) missing.push(DOC_PEOPLE_LABELS.poIssuerRep);
  if (!ordererName) missing.push(DOC_PEOPLE_LABELS.poOrderers);
  return { issuerRep, ordererName, sealName, missing };
}

/** 見積書の発行元の担当＝案件の担当営業。未割当なら設定の既定の担当 → { name, missing } */
export function quoteIssuerStaff(kase, st) {
  const assigned = str(kase && kase.assignedUserName);
  if (assigned) return { name: assigned, missing: [] };
  const def = str(st && st.quoteDefaultStaff);
  return def ? { name: def, missing: [] } : { name: "", missing: [DOC_PEOPLE_LABELS.quoteDefaultStaff] };
}

/** 認定パートナー向け資料（募集のご案内）の連絡先 → { name, email, phone, missing }（電話は任意） */
export function partnerContact(st) {
  st = st || {};
  const name = str(st.partnerContactName), email = str(st.partnerContactEmail), phone = str(st.partnerContactPhone);
  const missing = [];
  if (!name) missing.push(DOC_PEOPLE_LABELS.partnerContactName);
  if (!email) missing.push(DOC_PEOPLE_LABELS.partnerContactEmail);
  return { name, email, phone, missing };
}

/** 止めたときの知らせ（alert 用）。what は作れなかった書類（例「発注書」） */
export function missingPeopleMessage(missing, what) {
  return `${what}を作れません。設定画面の「${missing.join("」「")}」が空です。\n管理者が設定で入れてから、もう一度開いてください。`;
}

/** 止めたときの知らせ（書類の代わりに画面に出す。書類の本体を作らないので PDF にして送れない）。
 *  missing・what は DOC_PEOPLE_LABELS とコードの決まった言葉だけ（入力された値は入らない）なので、エスケープしない */
export function missingPeopleHtml(missing, what) {
  return `<div class="doc-missing" role="alert" style="margin:24px;padding:16px 18px;border:1px solid #f5c2c0;border-radius:8px;background:#fdecea;color:#8a1c1c;font-size:14px;line-height:1.7">`
    + `<strong>${what}を作れません。</strong><br>設定画面の「${missing.join("」「")}」が空です。管理者が設定で入れてから、もう一度開いてください。</div>`;
}

// 見積書の発行元の担当が決まらないとき（担当営業が未割当で、設定の既定の担当も空・設定を読めない）の知らせ。見積書の本体は作らない
export function quoteStaffBlockedHtml(missing, settingsError) {
  if (settingsError) return `<div class="doc-missing" role="alert" style="margin:24px;padding:16px 18px;border:1px solid #f5c2c0;border-radius:8px;background:#fdecea;color:#8a1c1c;font-size:14px;line-height:1.7"><strong>見積書を作れません。</strong><br>${SETTINGS_FAILED}担当営業が決まっていない案件は、見積書の担当を設定から読むためです。画面を読み込み直してください。</div>`;
  return missingPeopleHtml(missing, "見積書");
}
