// 見積もりの「サービス種別 → 助成金の区分（プラン）」の対応表（正本・2026-12-04）。
// 公開ページ（mitsumori.html）と Cloud Functions（webhookMitsumori）の両方から同じ表を使うために1ファイルにしてある。
// ・ブラウザ: <script src="js/service-type-plan.js"> で window.ServiceTypePlan に入る
// ・Functions: require("./service-type-plan") で同じオブジェクトが返る
// ⚠ js/service-type-plan.js は本ファイルのコピー。変えたら scripts/check-pricing-sync.sh で一致を確認する。
//
// 背景（案件 #539・2026-12-04）: 見積もりページで事業所が区分（訪問・通所・短期滞在系／居住・入所系／その他）を
// 自分で選んでいた。短期入所生活介護の事業所が「居住・入所系」を選び、そのまま受注確定になった。
// いまは事業所にサービス種別を選んでもらい、区分はこの表で決める（サーバーも同じ表で決め直す）。
//
// 中身の出どころ: 国保中央会「介護情報基盤の活用のための助成金」交付要綱（介護事業所・令和8年度）の別添
//   （助成対象（区分）ごとのサービスコードと名称。全35種類）。
//   ・介護予防サービスのみを実施している事業所は、介護サービスに読み替えて申請する（別添の注）
//   ・「介護予防・日常生活支援総合事業」は助成対象外（別添の注）＝この表に入れない
//
// caseType は CRM の案件の事業種別（admin/js/service-types.js の SERVICE_TYPES の name）。案件の cases.serviceType に入れる値。
//   CRM の一覧に当てはまるものが無い種別は caseType: null（案件の事業種別は空のまま。見積もりには種別を残す）。
//   区分が CRM の目安（planOfServiceType）と同じであることを scripts/test-service-type-plan.mjs が確かめる。
// group は選択肢の見出し（サービスの形での並べ方）。区分とは関係ない（区分を事業所に選ばせないため、見出しに区分を出さない）。
(function (root, factory) {
  if (typeof module === "object" && module.exports) module.exports = factory();
  else root.ServiceTypePlan = factory();
})(typeof self !== "undefined" ? self : this, function () {
  // 選択肢の見出し（この順で出す）
  const GROUPS = [
    { key: "kyotaku", label: "居宅介護支援・居宅療養管理指導" },
    { key: "houmon", label: "訪問のサービス" },
    { key: "tsusho", label: "通所のサービス（デイサービス・デイケア）" },
    { key: "tanki", label: "短期入所（ショートステイ）" },
    { key: "shoki", label: "小規模多機能・看護小規模多機能" },
    { key: "kyoju", label: "グループホーム・特定施設" },
    { key: "shisetsu", label: "介護保険施設（特養・老健・介護医療院）" },
    { key: "fukushi", label: "福祉用具・住宅改修ほか" },
  ];

  // 交付要綱 別添のサービス（35種類）。code＝サービス種類コード、name＝別添の名称、label＝選択肢に出す名前（通称を添える）
  const SERVICE_TYPE_PLANS = [
    // 訪問・通所・短期滞在系（20）
    { code: "43", name: "居宅介護支援", plan: "houmon", group: "kyotaku", caseType: "居宅介護支援" },
    { code: "31", name: "居宅療養管理指導", plan: "houmon", group: "kyotaku", caseType: "居宅療養管理指導" },
    { code: "11", name: "訪問介護", plan: "houmon", group: "houmon", caseType: "訪問介護" },
    { code: "12", name: "訪問入浴介護", plan: "houmon", group: "houmon", caseType: "訪問入浴介護" },
    { code: "13", name: "訪問看護", plan: "houmon", group: "houmon", caseType: "訪問看護" },
    { code: "14", name: "訪問リハビリテーション", plan: "houmon", group: "houmon", caseType: "訪問リハビリテーション" },
    { code: "71", name: "夜間対応型訪問介護", plan: "houmon", group: "houmon", caseType: "夜間対応型訪問介護" },
    { code: "76", name: "定期巡回・随時対応型訪問介護看護", plan: "houmon", group: "houmon", caseType: "定期巡回・随時対応型訪問介護看護" },
    { code: "15", name: "通所介護", plan: "houmon", group: "tsusho", label: "通所介護（デイサービス）", caseType: "通所介護" },
    { code: "78", name: "地域密着型通所介護", plan: "houmon", group: "tsusho", caseType: "地域密着型通所介護" },
    { code: "72", name: "認知症対応型通所介護", plan: "houmon", group: "tsusho", caseType: "認知症対応型通所介護" },
    { code: "16", name: "通所リハビリテーション", plan: "houmon", group: "tsusho", label: "通所リハビリテーション（デイケア）", caseType: "通所リハビリテーション" },
    { code: "21", name: "短期入所生活介護", plan: "houmon", group: "tanki", caseType: "短期入所生活介護" },
    { code: "22", name: "短期入所療養介護（介護老人保健施設）", plan: "houmon", group: "tanki", caseType: "短期入所療養介護" },
    { code: "23", name: "短期入所療養介護（病院等）", plan: "houmon", group: "tanki", caseType: "短期入所療養介護" },
    { code: "2A", name: "短期入所療養介護（介護医療院）", plan: "houmon", group: "tanki", caseType: "短期入所療養介護" },
    { code: "73", name: "小規模多機能型居宅介護", plan: "houmon", group: "shoki", caseType: "小規模多機能型居宅介護" },
    { code: "68", name: "小規模多機能型居宅介護（短期利用型）", plan: "houmon", group: "shoki", caseType: "小規模多機能型居宅介護" },
    { code: "77", name: "複合型サービス（看護小規模多機能型居宅介護）", plan: "houmon", group: "shoki", caseType: "看護小規模多機能型居宅介護" },
    { code: "79", name: "複合型サービス（看護小規模多機能型居宅介護・短期利用型）", plan: "houmon", group: "shoki", caseType: "看護小規模多機能型居宅介護" },
    // 居住・入所系（11）
    { code: "32", name: "認知症対応型共同生活介護", plan: "kyojyu", group: "kyoju", label: "認知症対応型共同生活介護（グループホーム）", caseType: "認知症対応型共同生活介護" },
    { code: "38", name: "認知症対応型共同生活介護（短期利用型）", plan: "kyojyu", group: "kyoju", label: "認知症対応型共同生活介護（グループホーム・短期利用型）", caseType: "認知症対応型共同生活介護" },
    { code: "33", name: "特定施設入居者生活介護", plan: "kyojyu", group: "kyoju", caseType: "特定施設入居者生活介護" },
    { code: "27", name: "特定施設入居者生活介護（短期利用型）", plan: "kyojyu", group: "kyoju", caseType: "特定施設入居者生活介護" },
    { code: "36", name: "地域密着型特定施設入居者生活介護", plan: "kyojyu", group: "kyoju", caseType: "地域密着型特定施設入居者生活介護" },
    { code: "28", name: "地域密着型特定施設入居者生活介護（短期利用型）", plan: "kyojyu", group: "kyoju", caseType: "地域密着型特定施設入居者生活介護" },
    { code: "51", name: "介護福祉施設サービス", plan: "kyojyu", group: "shisetsu", label: "介護福祉施設サービス（特別養護老人ホーム）", caseType: "介護老人福祉施設" },
    { code: "54", name: "地域密着型介護福祉施設入所者生活介護", plan: "kyojyu", group: "shisetsu", label: "地域密着型介護福祉施設入所者生活介護（地域密着型特養）", caseType: "地域密着型介護老人福祉施設入所者生活介護" },
    { code: "52", name: "介護保健施設サービス", plan: "kyojyu", group: "shisetsu", label: "介護保健施設サービス（介護老人保健施設）", caseType: "介護老人保健施設" },
    { code: "55", name: "介護医療院サービス", plan: "kyojyu", group: "shisetsu", caseType: "介護医療院" },
    { code: "59", name: "特定入所者介護サービス等", plan: "kyojyu", group: "shisetsu", caseType: null },
    // その他（4）
    { code: "17", name: "福祉用具貸与", plan: "other", group: "fukushi", caseType: "福祉用具貸与" },
    { code: "41", name: "特定福祉用具販売", plan: "other", group: "fukushi", caseType: "特定福祉用具販売" },
    { code: "42", name: "住宅改修", plan: "other", group: "fukushi", caseType: "その他" },
    { code: "81", name: "市町村特別給付", plan: "other", group: "fukushi", caseType: "その他" },
  ];

  // 区分の表示名（見積もりの PLANS のラベルより短い・画面の「→」の右に出す）
  const PLAN_SHORT = {
    houmon: "訪問・通所・短期滞在系",
    kyojyu: "居住・入所系",
    other: "その他",
  };

  function labelOf(t) { return (t && (t.label || t.name)) || ""; }

  /** サービス種類コード（"21" など）から表の行。無ければ null */
  function findByCode(code) {
    const c = String(code == null ? "" : code).trim().toUpperCase();
    if (!c) return null;
    return SERVICE_TYPE_PLANS.find((t) => t.code === c) || null;
  }

  /** 名称（別添の名称・選択肢の名前のどちらでも）から表の行。無ければ null */
  function findByName(name) {
    const n = String(name == null ? "" : name).trim();
    if (!n) return null;
    return SERVICE_TYPE_PLANS.find((t) => t.name === n || t.label === n) || null;
  }

  /**
   * 送られてきた種別（コードと名称）を表の行に決める。
   * 戻り値: { given:false }＝種別が送られていない（古い画面）／{ given:true, entry:null }＝表に無い／{ given:true, entry }
   * コードがあればコードを正とする（名称の表記ゆれに左右されない）。コードと名称の両方が来て食い違うときは表に無い扱い。
   */
  function resolveServiceType(code, name) {
    const hasCode = String(code == null ? "" : code).trim() !== "";
    const hasName = String(name == null ? "" : name).trim() !== "";
    if (!hasCode && !hasName) return { given: false, entry: null };
    const byCode = hasCode ? findByCode(code) : null;
    const byName = hasName ? findByName(name) : null;
    if (hasCode && hasName) return { given: true, entry: byCode && byName && byCode === byName ? byCode : null };
    return { given: true, entry: byCode || byName };
  }

  /** 区分のキー（houmon/kyojyu/other）。表に無ければ null */
  function planOfCode(code) {
    const t = findByCode(code);
    return t ? t.plan : null;
  }

  /** 区分ごとの名称の一覧（完全リストの表示に使う） */
  function namesByPlan(planKey) {
    return SERVICE_TYPE_PLANS.filter((t) => t.plan === planKey).map(labelOf);
  }

  return { GROUPS, SERVICE_TYPE_PLANS, PLAN_SHORT, labelOf, findByCode, findByName, resolveServiceType, planOfCode, namesByPlan };
});
