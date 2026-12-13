// 団体の代表電話番号（サポートデスク）の正本（2026-12-13 CRM改良 第3段 3-2・決定）
//
// 見積書・振込の案内・助成金申請の手順・宛名ラベルなど、admin の書類のコードは、電話番号をここから読む。
// 番号を変えるときは、ここを直し、下の「写し」も同じ番号に直す（scripts/guard-ledger.mjs の org-phone-single-source が、
// 写しの番号がここと同じか・ここ以外に番号を直書きしていないかを見張る）。
//
// 写しを持つファイル（import できないので、同じ番号を書いてある）:
//   - admin/js/warehouse-rules.js と functions/warehouse-rules.mjs … 画面と Functions でバイト単位で同じ中身を共有する
//     import なしの部品（scripts/check-shared-sync.sh）。node のテストと Functions も読むので、import を足さない
//   - admin/manual.html … 文章だけの静的な HTML
//   - mitsumori.html・js/order-consent-page.js … ログイン無しの公開ページで、admin の部品を読み込めない
//
// 意図して対象にしないもの:
//   - 承諾書の文面（admin/js/consent-document.js・functions/consent-document.js）… 文面は凍結（決定 D-ORDER-02）。
//     1文字でも変えたら版を上げる決まりなので、番号もそのまま
//   - 設定の partnerContactPhone（admin/settings.html・doc-people.js）… 認定パートナー向け資料に出す担当者別の連絡先で、別のもの
export const ORG_PHONE = "050-8894-9502";
