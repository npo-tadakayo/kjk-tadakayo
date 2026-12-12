// 設定（appConfig/settings）の読み込み（2026-12-12 CRM改良 2-3・ズレ一覧 M6・計画書の決定29）。
// 「読めなかった」（通信・権限などのエラー）と「まだ保存されていない」（文書や項目が無い）を分ける。
//   ・文書が無い → data は {}・error は ""。項目ごとの既定値で動く
//     （本番の設定に letterpackFee・yupackTable は保存されたことがなく、送料は既定値で計算している。練習DBに設定が無いこともある）
//   ・読めなかった → data は {}・error に理由。呼ぶ側は、お金や書類を設定から決める操作を止めて知らせる
//     （黙って既定値で動くと、直送の単価が AB Circle の仕入値になる・振込先の無い請求書が出る・既定値で料金を上書きする）
// Firebase に触れない（読む関数を受け取る）。テストは scripts/test-settings-load.mjs。

/** read: 文書を返す関数（例 () => getDoc(doc(db, "appConfig", "settings"))）→ { data, error } */
export async function readSettings(read) {
  try {
    const ss = await read();
    const data = ss && typeof ss.exists === "function" && ss.exists() ? (ss.data() || {}) : {};
    return { data, error: "" };
  } catch (e) {
    return { data: {}, error: settingsErrorText(e) };
  }
}

/** エラーの理由の文字（Firestore の code → message → 不明なエラー） */
export function settingsErrorText(e) {
  const t = e && (e.code || e.message);
  return t ? String(t) : "不明なエラー";
}

export const SETTINGS_FAILED = "設定（料金・送料・振込先など）を読み込めませんでした。";

/** 操作を止めたときの知らせ（alert・画面の文）。what は止めた操作（例「出荷の作成」） */
export function settingsBlockMessage(what, error) {
  return `${SETTINGS_FAILED}\n間違った金額や宛名にならないよう、${what}を止めています。\n画面を読み込み直してから、もう一度してください。（${error || "不明なエラー"}）`;
}

/** 出荷・請求の画面の上に出す帯の文 */
export function settingsBannerText(error) {
  return `${SETTINGS_FAILED}出荷・発注を作る・直す操作と、請求済にする操作・メール・書類の作成を止めています。一覧は見られます（経理への報告・発送の段の表示は既定の設定で出ています）。画面を読み込み直してください。（${error || "不明なエラー"}）`;
}
