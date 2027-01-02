# 科学的介護情報基盤 普及推進支援 — エンジニアノート（LP / CRM）

> プロジェクト: kjk-tadakayo  
> 担当: NPO法人タダカヨ / 次田芳尚  
> 最終更新: 2026-11-19（§C20 データ自動削除、§C18 セキュリティ対応 A2・A3・B1、§C19 見積書メールの1日の送信数の上限 を追加）

---

## Part A — 経営層向け

### §0 コンセプト

2026年4月から開始した「介護情報基盤」のマイナ資格確認対応を支援するランディングページ。
AB Circle製カードリーダーの販売と、補助金申請を含む伴走型サポートパック（¥61,000税別）の獲得をコンバージョンゴールとする。

### §1 背景

- 介護情報基盤：マイナンバーカードで介護保険資格をオンライン確認する仕組み（2026年4月開始）
- 2026年5月7日より介護情報基盤向け助成金の申請受付開始（申請期限：2027年3月12日）
- 助成金の存在・申請方法を知らない介護事業所が多く、タダカヨが伴走支援することで差別化

### §2 効果（期待値）

- 訪問・通所系3台構成：¥61,000（税別）= 税込¥67,100 → 助成金¥64,000 → **自己負担¥3,100**
- 「3,100円で整う、介護情報基盤。」をキャッチコピーとしてコンバージョン率向上を狙う

### §3 ユースケース

```mermaid
flowchart LR
    A[介護事業所] -->|LPを見る| B[kjk.tadakayo.jp]
    B -->|問い合わせ| C[タダカヨ]
    C -->|伴走サポート| D[カードリーダー導入]
    C -->|助成金申請代行| E[助成金受給]
    D --> F[マイナ資格確認 稼働]
```

### §4 マニュアル

→ README.md 参照（作成予定）

---

## Part B — エンジニア向け

### §5 技術スタック

#### LP（ランディングページ）
| 項目 | 内容 |
|---|---|
| フロントエンド | 単一HTML（index.html）/ インラインCSS+JS |
| フォント | Noto Sans JP（自己ホスト・サブセット可変woff2 / `fonts/build-subset.sh`） |
| アイコン | Tabler Icons v3.24.0（自己ホスト・使用アイコンのみサブセット8KB / `fonts/build-tabler-subset.sh` で再生成。アイコン追加時は再実行必須） |
| フォーム送信 | Formspree（xjglevjk） |
| アクセス解析 | Microsoft Clarity (wax7x03bg8) + GA4 (G-V70326L8MW) |
| ホスティング | Firebase Hosting target: `lp`（kjk-tadakayo.web.app） |
| ドメイン | kjk.tadakayo.jp（お名前.com管理） |

#### CRM 管理画面（Phase 1 / 2026-05-27 実装）
| 項目 | 内容 |
|---|---|
| フロントエンド | Vanilla JS (ES Module) + Firebase SDK v10 CDN |
| フォント | Noto Serif JP（見出し）/ Inter・Noto Sans JP（本文） |
| アイコン | Tabler Icons v3.24.0+ (CDN) |
| 認証 | Firebase Auth (Google / @tadakayo.jp ドメイン制限) |
| データベース | Cloud Firestore (asia-northeast1) |
| ストレージ | Cloud Storage (asia-northeast1) |
| バックエンド | Cloud Functions v2 (Node 20 / asia-northeast1) |
| ホスティング | Firebase Hosting target: `admin`（kjk-tadakayo-admin.web.app） |
| セキュリティ | Firestore Rules + Storage Rules (@tadakayo.jp 制限) |

共通
| 項目 | 内容 |
|---|---|
| Firebase プロジェクト | kjk-tadakayo |
| リポジトリ | https://github.com/tsuku-29/kjk-tadakayo |

### §6 アーキテクチャ図

```mermaid
flowchart LR
    User[介護事業所\nブラウザ] -->|HTTPS| LP[kjk.tadakayo.jp]
    LP -->|フォーム送信| Formspree[Formspree API]
    Formspree -->|メール通知| Admin[タダカヨ担当者]
    LP -->|見積もり完了| Fn2[Cloud Functions\nwebhookMitsumori]
    LP -->|問い合わせ| Fn1[Cloud Functions\nwebhookLpInquiry]
    Fn1 --> FS[Cloud Firestore\ncases / offices]
    Fn2 --> FS
    Fn1 -->|Chat通知| GChat[Google Chat\nスペース AAQAkcdopcA]
    Fn2 --> GChat
    Staff[スタッフ\nブラウザ] -->|Google認証| CRM[kjk-tadakayo-admin.web.app]
    CRM -->|リアルタイム購読| FS
    LP -->|計測| Clarity[Clarity / GA4]
```

### §7 ファイル構成

```
tadakiayo-kiban/
├── index.html                # LP本体
├── mitsumori.html            # 見積もりツール
├── firebase.json             # multi-site hosting + functions + rules
├── .firebaserc               # LP(lp) / CRM管理(admin) target設定
├── firestore.rules           # @tadakayo.jp 制限セキュリティルール
├── storage.rules             # @tadakayo.jp 制限ストレージルール
├── deploy.sh                 # デプロイスクリプト（--lp-only オプションあり）
├── admin/                    # CRM管理画面（static）
│   ├── index.html            # ログイン画面
│   ├── cases.html            # 案件一覧
│   ├── case-detail.html      # 案件詳細（タイムライン/書類チェック/申請情報）
│   ├── js/
│   │   ├── firebase-config.js  # Firebase設定（REPLACE_WITH_ACTUAL_* 要差し替え）
│   │   ├── auth.js            # 共通認証ガード（現在はindex.htmlに統合）
│   │   ├── cases.js           # 案件一覧ロジック
│   │   └── case-detail.js     # 案件詳細ロジック
│   └── css/
│       └── crm.css            # CRM専用スタイル（v4デザインシステム準拠）
├── functions/                 # Cloud Functions v2
│   ├── package.json
│   └── index.js               # webhookLpInquiry / webhookMitsumori
├── images/                    # LP用画像
└── ENGINEERING_NOTES.md
```

### §8 LPセクション構成

| セクション | 内容 |
|---|---|
| ヘッダー（固定） | タダカヨロゴ / 無料相談ボタン（#contactへ） |
| 緊急バナー | 助成金申請開始日・期限の強調 |
| ヒーロー | キャッチ「3,100円で整う」/ 計算カード / CTA×2 |
| 問題提起 | 介護情報基盤とは / 未対応リスク |
| 助成金比較 | 介護情報基盤助成金 vs ICT補助金の優位性 |
| 助成金早見表 | 3種別 × 上限額 × 台数 |
| 製品紹介 | CIR415A（Bluetooth）/ CIR315A（USB） |
| おまかせパック | ¥61,000内訳 / 実質負担額 |
| タダカヨの強み | NPO非営利 / 介護DX専門 / 1年伴走 |
| FAQ | 4問 |
| お問い合わせ | Formspreeフォーム（#contact） |
| フッター | タダカヨ情報 |

### §9 助成金ロジック（重要）

**2026-12-12 書き換え（CRM改良 2-2e・計画書の決定8）。** 料金の考え方・料金表・金額の正本の場所は `docs/PRICING.md` にまとめた。要点:

- 介護情報基盤助成金（定額型）の上限に、税込の合計を**ぴったり**収める（上限を超えた分は特別割引）→ 事業所の自己負担は0円
- 合計＝カードリーダーの定価×台数＋伴走支援費（台数別）−特別割引。計算の正本は `functions/estimate-pricing.js` の `computeAmounts`（`js/`・`admin/js/` に写し）
- 認定パートナーへの卸価格は料金・送料設定（`appConfig.settings.partnerPricing`）。AB Circle 仕入と同額（パススルー）ではない（2026-06-13）
- 旧設計（この節にあった「¥61,000（税別）・自己負担 ¥3,100」の LP 時代の案、5/7 のサポート費の案）は `docs/PRICING.md` §4「旧設計（参考）」へ移した

### §10 デプロイ

```bash
# yoshinao-tsukuda@tadakayo.jp アカウントでログイン済みであること
bash deploy.sh
# または
firebase deploy --only hosting --project kjk-tadakayo
```

- 本番URL: https://kjk-tadakayo.web.app
- カスタムドメイン: https://kjk.tadakayo.jp（DNS設定後）

### §11 DNS設定（お名前.com）

| TYPE | ホスト名 | VALUE |
|---|---|---|
| CNAME | `kjk` | `kjk-tadakayo.web.app` |

### §12 プレースホルダー一覧（要差し替え）

| 場所 | プレースホルダー | 取得先 |
|---|---|---|
| フォームaction | `PLACEHOLDER` | https://formspree.io |
| Clarity | `CLARITY_PROJECT_ID` | https://clarity.microsoft.com → wax7x03bg8 |
| GA4 | `G-XXXXXXXXXX` | analytics.google.com → G-0NZY6PM3FG |

---

## Part C — 記録

### §13 現在の状態（2026-06-02 更新）

#### LP / 見積もりツール
- 本番稼働中: https://kjk.tadakayo.jp / https://kjk.tadakayo.jp/mitsumori.html
- 令和8年度申請期間（2026-05-07〜2027-03-12）・USB¥6,500・全35サービス対応済み
- **2026-06-02 本番動作確認 PASS**（Playwrightで観察検証）: 申請期間・メーカー価格（¥17,380/¥7,150）・補助金区分（¥64,000/¥55,000/¥42,000）・見積もり計算5パターン（補助対象は自己負担¥0／補助対象外は自己負担計上）・Clarity/GA4 を確認
- **2026-06-02 補助金完全リストを35コード逐語化**（LP表＋見積もり折りたたみ）: 区分① 18 / 区分② 12 / 区分③ 5。短期入所療養介護の3種別・各「短期利用」バリアントを明示。それ以前は28行の集約表示だった
- **2026-06-02 favicon/apple-touch-icon に `images/tadakayo_logo.png` を設定**（favicon.ico 404 を解消）
- **2026-06-02 見積書の税表記を修正**: 明細テーブル見出しを「単価/金額（税別）」→「（税込）」に修正。定数・計算・備考（行1420「本見積書の金額はすべて消費税10%を含む税込金額で表示」）はすべて税込ベースで、消費税の別途加算は無し。見出しのみラベル誤りだった

#### CRM 管理画面（Phase 1 実装完了・デプロイ待ち）
- **コード実装完了** (コミット `307a01b`, CSSfix `1d4efda`)
- **Firebase Console の設定待ち** → `docs/CRM_SETUP_GUIDE.md` 参照
- デプロイ後 URL: https://kjk-tadakayo-admin.web.app
- `admin/js/firebase-config.js` の `REPLACE_WITH_ACTUAL_*` を Firebase Console で差し替え必須

#### GitHub
- 最新コミット: `2dbe775`（main / push済み 2026-06-02）
- push は fine-grained PAT（`tsuku-29/kjk-tadakayo` 限定・2026-08-06まで）をURL埋め込みで実行（memory `feedback_deploy.md` 参照）

#### 実装済み機能（Phase 1）
- ログイン画面（Google / @tadakayo.jp 制限・`signInWithPopup`）
- 案件一覧（リアルタイム購読・検索・フィルタ・新規登録モーダル・申請期限カウントダウン）
- 案件詳細（対応記録タイムライン / 書類チェック4項目+口座情報 / 申請情報7段階）
- Webhook受信（LP問い合わせ・見積もり作成 → Firestore自動登録・重複検出・Chat通知）
- Firestoreセキュリティルール (@tadakayo.jp 制限)
- Storageセキュリティルール (@tadakayo.jp 制限)

### §14 設計議論

**助成金フレームの選択（2026-05-07）**
ICT導入支援事業（割合型）と介護情報基盤助成金（定額型）を比較した結果、定額型が大幅に有利と判明。

| 比較 | 介護情報基盤 助成金（定額型）| ICT導入支援（割合型3/4） |
|---|---|---|
| 訪問・通所系3台 | **¥64,000（上限まで全額）** | ¥62,700×3/4=¥47,025 |
| 自己負担 | **¥0** | ¥15,675 |

**価格を¥61,000→¥57,000に変更した経緯（2026-05-07）**
当初は税込¥67,100（¥61,000税別）設計だったが、税込¥62,700（¥57,000税別）に変更することで助成金上限¥64,000以内に収まり、全パターン自己負担¥0を実現。サポート費を¥34,000→¥30,000(税別)に調整。

**全6パターン自己負担¥0の根拠（docs/PRICING.md参照・旧設計。2026-12-12 に今の料金へ書き換え、この案は PRICING.md §4.1 へ）**
- 訪問・通所系: BT×3台¥62,700 / USB×3台¥49,500 → 上限¥64,000以内
- 居住・入所系: BT×2台¥53,900 / USB×2台¥45,100 → 上限¥55,000以内
- その他: BT×1台¥40,700 / USB×1台¥36,300 → 上限¥42,000以内

### §15 ADR

- ADR-001: 単一HTMLファイル構成を採用（Next.js等不使用）→ Firebase Hostingへの直デプロイを優先、更新コストを最小化
- ADR-002: 画像は `images/` サブフォルダで管理 → Firebase Hosting で静的ファイルとして配信
- ADR-003: キャラクター画像はPillowで白背景透過処理 → OS間の描画差異をなくし、有色背景でも自然に表示

### §16 変更履歴

| 日付 | 内容 |
|---|---|
| 2027-01-02 | 報酬の支払い済みの記録（`markRewardPaid`・`undoRewardPaid`）。§C31 |
| 2027-01-01 | 報酬の請求の記録とロック（`rewardClaims`・`functions/reward-claim.js`）、月の締めに請求数を固定。§C31 |
| 2026-12-21 | 案件一覧の列の並び（案件番号・事業所名・ステータス・担当営業・振り分け・担当者・…）と「振り分け」列（並べ替え `triagedByName`・CSV）、案件の画面の「振り分けた人」、Callable `setCaseTriage`（`functions/triage-edit.js`）と `cases.triageChanged*`。詳細は §C30 の 12/21 追記 |
| 2026-12-14 | 伴走実績・報酬 第3段・第4段: 画面「伴走実績・報酬」（`admin/rewards.html`）と Callable `getRewardReport`・`closeRewardMonth`・`reopenRewardMonth`、月の締め `rewardClosings`、単価 `appConfig/settings.rewardRates`。詳細は §C30 |
| 2026-12-04 | 見積もりページの区分（プラン）の3択をやめ、サービス種別（交付要綱 別添の35種類）から区分を決める。表は `functions/service-type-plan.js`（写し `js/`）。サーバーも決め直し、`quotes.serviceType/serviceCode`・`cases.serviceType` に残す。§C29 |
| 2026-05-07 | index.html 初版作成・Firebase Hosting デプロイ・GitHub push |
| 2026-05-07 | ENGINEERING_NOTES.md / docs/PRICING.md 作成 |
| 2026-05-07 | サービス名「タダサポ 介護情報基盤版」確定・価格¥57,000(税別)に変更 |
| 2026-05-07 | 製品写真・キャラクター画像追加、全画像白背景透過処理 |
| 2026-05-07 | ヘッダーロゴをタダカヨロゴ画像に差し替え |
| 2026-05-07 | 助成金早見表を3行すべてBT/USB両プラン表示に統一・HANDOFF.md 作成 |
| 2026-05-22 | USB価格¥6,500改定・居宅介護支援を¥64,000区分に修正・全35サービス完全リスト反映 |
| 2026-05-27 | CRM Phase 1 実装完了（admin/ + functions/ + firestore.rules + storage.rules + firebase.json multi-site化）|
| 2026-06-02 | LP本番動作確認PASS／補助金完全リストを35コード逐語化／favicon追加（`deploy.sh --lp-only` 本番デプロイ・コミット `2dbe775` push済）|
| 2026-06-02 | 見積書明細の税表記を「（税別）」→「（税込）」に修正（ラベル誤り・本番デプロイ済）|
| 2026-05-27 | docs/TECHNICAL_SPEC.md・docs/工数試算書.md 新規作成・社内PDF共有 |
| 2026-05-27 | 令和8年度申請期間（2026-05-07〜2027-03-12）に更新 |
| 2026-06-05 | 発注書の実印影対応（設定で印影画像アップロード→黒背景透過→`appConfig/settings.poSealImage`／supply-printが`<img>`描画・`505832a`）|
| 2026-06-05 | GCPセキュリティ改修5件: H-1 Delete Protection／H-5 Vertex AI=asia-northeast1（コード既定値含む`8568249`）／M-4 localhost削除／H-2 PITR(7日)／M-2 CHAT_WEBHOOK_URL Secret Manager化(`2dff953`) |
| 2026-06-05 | 残セキュリティ: M-1(App Check・専用session)／H-3,H-4(Phase4 IAM)／M-5,M-3(Phase5)。付帯: Gemini2.5 retire 2026-10-16→G3移行 |
| 2026-06-05 | 請求書の振込先口座を設定対応（settings.html/js に billing* 5項目／supply-print `renderInvoice` が実値表示・未設定は従来の「別途ご案内」文言）。構文/3ファイル整合チェック済・admin hostingデプロイは承認待ち |
| 2026-06-05 | docs/実機検証チェックリスト.md 作成（@tadakayoログイン前提の全機能通し確認・13セクション） |
| 2026-06-05 | セキュリティ続報: H-4 は全SA（appspot/gmail-sa/compute）で USER_MANAGED 鍵ゼロ＝**実態クリア**と判明（キーレスDWD運用・追加対応不要）。H-3 は6関数が compute SA（roles/editor＋aiplatform.user）共有を確認。docs/SECURITY_REMEDIATION.md（開発チーム向け対応状況レポート）作成 |
| 2026-06-05 | M-5 Cloud Monitoring 完了: メール通知ch＋「Cloud Run(関数)5xxエラー検知」ポリシー作成（policy 17664915398047705537 / channel 17803807182395282661・要メールverify）。指摘10件は実質7件完了、残=M-1/H-3/M-3＋Gemini移行 |
| 2026-06-05 | 発注モーダル(→AB Circle)の送付先に認定事業者セレクト追加（`activePartners`・選択で〒/住所/法人名・事業所名を自動入力・手入力可。supply.html/js `fillOrderShipTo`・`055ae42`） |
| 2026-06-05 | 本書に CRM システムの技術仕様（業務フロー/アーキテクチャ/ER/シーケンスの4図＋コレクション一覧＋認証＋デプロイ）を統合（アプリ内 engineering.html を正本化）／MANUAL.md 新規作成／partner.html モバイル対応／COOP `same-origin-allow-popups` 設定／.gitignore 整理 |
| 2026-06-05 | 本番デプロイ（COOP/partner/docs）実施。COOPが `source:"**/*.html"` では cleanUrls 下でマッチせず無効と判明→`source:"**"` に修正（`ebf3ae1`）。残存 worktree 4つを整理（main 1本に） |
| 2026-06-05 | 発注機能 仮作成→確定→送付（`1739c29`）: 発注を下書き(draft)→編集→確定の3段階化＋希望納期。「確定して送付」で発注書PDF(html2pdf)を添付しABサークルへGmail送信（プレビュー編集可）。設定に仕入先(supplier*)・発注メール定型文(poMail*)追加。商品マスタにJAN・wholesale31投入＋発注単価を数量帯別(unitPriceFor)。functions buildRawMessage を multipart 対応＋`sendSupplierOrder` callable 追加。発注書描画を `admin/js/po-doc.js` に共通化。AB Circle 2026-06-05 回答(memory reference_abcircle)反映 |
| 2026-06-05 | 任意改善＋下調べ: 発注の送料自動化(`fc0c4c1`・地域選択でAB送料表から自動入力)／出荷(直送)を数量帯別単価＋LP headers を cleanUrls対応(`cb6f4b5`・html=no-cache/アセット=immutable両立)／HANDOFF スリム化 745→283行+`HANDOFF_ARCHIVE.md`退避(`18add8b`)／M-1・H-3 下調べ(`98cedca`・H-3対象7関数化・前提API未有効・担当分離手順を SECURITY_REMEDIATION 末尾に) |
| 2026-06-05 | **M-1完了(observe)＋H-3 SA移行**（セッション⑥）: M-1=LP2フォームに App Check(reCAPTCHA Enterprise)組込＋functions で `X-Firebase-AppCheck` を手動検証（観察モード・`APPCHECK_ENFORCE`既定false=弾かない）。本番 kjk.tadakayo.jp で正規トークン発行＋サーバー `verified` 実証（`089aeb6`／観察ログ改善 `ae4af8f`）。H-3=4専用SA（fn-webhook/batch/ai/mail-sa）へ全7関数を最小権限で移行・実行SA切替を確認（`c8b8e9a`）。compute SA の editor は安全網として保持（剥奪は次回・管理画面でAI/メール確認＋1-2日監視後）。詳細は SECURITY_REMEDIATION §1/§2 |
| 2026-06-06 | **M-1 強制化＋H-3 editor剥奪まで完了（GCP指摘10件すべて完了）**: M-1=App Check検証を fail-secure 強制（コード既定 `APPCHECK_ENFORCE !== "false"`）に変更し webhook 2本を本番再デプロイ。トークンなしPOST=**401**／本番ブラウザの正規トークン=**200** を実証（テスト案件削除）。H-3=compute SA から `roles/editor`＋`roles/aiplatform.user` を剥奪し、gen2ビルド用 `roles/cloudbuild.builds.builder` のみに縮小。**editor無しでテストデプロイ成功＝ビルド能力維持を確認**。全7関数は最小権限の専用SAで稼働。付帯 Gemini2.5→3 移行・Node20→22/firebase-functions更新は10月期限の保守として見送り（現行正常動作・要@tadakayo出力検証） |
| 2026-06-06 | **CRM管理画面ブラッシュアップ（推奨パック・commit `d983121`）**: C1=`admin/js/constants.js`新設でステータス/フェーズ/色/流入元/期限の定義を一元化（cases/kanban/dashboard/case-detailの重複排除・SOURCEラベル不統一解消）。A1=案件ステータスを13→5フェーズ表示（①受付受注②準備③伴走支援④申請採択⑤完了フォロー＋失注／数値1-13不変）。カンバン=5フェーズ列＋失注（カードにサブ状態セレクト）、一覧フィルタ・詳細選択=フェーズ別optgroup、ダッシュボード=フェーズ別集計。B1=空状態の区別＋alert()廃止→トースト/インラインエラー。B2=在庫調整prompt()廃止→正式モーダル。hosting:admin プレビュー→本番昇格。残提案: A2/A3画面整理・B3推移グラフ・B4期限設定化・C2ファイル分割・Dモバイル |
| 2026-06-06 | **帳票に角印（会社印）＋担当者印を追加（commit `e8952ef`）**: 「NPO法人タダカヨ」名称の右に角印（タダカヨ2x2・CSS div方式でhtml2canvas互換＝発注書PDFにも描画）を請求書(supply-print)・発注書(po-doc)へ。発注書の発注者の右に担当者の個人印（丸印・`surnameOf`で氏名から姓を自動抽出して生成、`poSealImage`があれば画像優先）。角印78px=既存の担当者印(64px/画像72px)より少し大きめ＝一般的サイズ。`sealKakuHtml`/`surnameOf`をpo-doc.jsにexportし請求書側と共通利用。hosting:admin プレビュー→本番昇格 |
| 2026-06-06 | **角印の役割を整理**（次田さん指示）: アップロード印影画像(`poSealImage`)を「会社角印（タダカヨ）」として請求書・発注書の**名称の右**に表示（未登録なら文字の角印にフォールバック・82px）。発注書の**発注者印は`poSealImage`を使わず常に姓から自動生成の丸印**に変更（会社角印と担当者印を分離）。設定文言も「会社角印の画像／担当者印の文字」に更新。hosting:admin 昇格 |
| 2026-06-06 | **帳票の発注者を複数選択化＋微調整**: ABサークル発注の発注者を設定で複数登録（`poOrderers`・1行1名／旧 `poOrdererName` から移行）→発注モーダルで選択し `purchaseOrders.ordererName` に保存。POの発注者名・担当者印（姓）が選択に追従（`po-doc.js`）。あわせて印鑑の傾き(`transform:rotate`)を全廃し直立に／帳票から「供給管理へ」で元タブ（出荷/発注/受注/パートナー）の一覧へ戻るよう `?tab=` 対応（supply-print.js/supply.js）。いずれも hosting:admin 昇格 |
| 2026-07-28 | **受注のCSV/JSON取込を新設＋送料を税抜に統一＋発注/出荷データを実態へ整備**: ①仕様書『docs/認定事業所向け_発注受注管理仕様書.md』§3にあってCRMに無かった**発注ファイル（CSV/JSON）の取込**を実装。パースと検証は副作用のない `admin/js/partner-order-import.js` に分離（RFC4180相当のCSVパーサ・同一 partner_order_no の複数行を1受注に集約・未知sku/数量0/不正なshipping_type/direct時の住所必須/助成金区分/日付形式を検証）。受注タブに取込モーダル（プレビュー＋二重取込の防止）。取込時に**受注番号 SO-2026-NNNN を採番**（仕様書§4）し一覧に表示。単体テスト26項目＋配布中のテンプレート2ファイルで検証。②**shippingFee を税込→税抜に統一**（発注側の送料欄が元から「税別」だったのに揃えた）。請求書・領収書の `÷1.1` 換算を廃止し、料金表（レターパック・ゆうパックは税込実費）は自動入力時に `taxExcl()` で換算。既存4件は請求額が変わらないことを確認して移行。③発注5件・出荷4件を実態（次田さん確定: 5〜6月 30台+30台 → 279様30台・プラスエス様10台販売／7〜8月 200台在庫+100台279様直送+60台プラスエス様直送）へ整備。卸単価は数量帯別をやめ**8,000円固定**。AB Circleの送料は**1便100台以上が無料**。在庫20台は据え置き（200台は未入荷）。未請求 ¥1,763,779 | (未コミット→本コミット) |
| 2026-07-30 | **入金・未集金・領収書記録＋発注の下書き戻し（セッション⑯）**: ①**入金を部分入金対応に**（`shipments.payments[]` に履歴・`prompt`廃止→モーダル・残額0で `paid`／残ありは `invoiced` のまま・入金の取消で自動巻き戻し・旧 `paymentAmount/paidAt` は `payList()` で1件の履歴として読替）。②**未集金の可視化**（`dueDateOf()`=請求月の翌月末・`overdueDays()`・サマリーに「未集金・残額／うち支払期限超過」・**請求先ごとの未集金表**（残額・対象出荷・最長超過日数、超過が上）・受注タブに「請求・入金」列を追加し `partnerOrderId` 経由で残額表示）。③**領収書の発行記録**（`receipts/{shipmentId}` に番号/発行日/金額/但し書き/明細/用途区分集計をスナップショット・出荷に `receiptIssuedAt` 書き戻し・**再表示時に復元して同内容で再発行**・一覧のボタンに「発行済 MM/DD」）。④**催促メール**（新 callable `sendPartnerMail`＝SA_MAIL/DWDキーレス・`mailLog[]`＋`dunningSentAt/dunningCount` 記録・文面は `DEFAULT_DUNNING_*`／`settings.dunningMailSubject/Body` で上書き）。⑤発注に**「下書きに戻す」**（`sent`→`draft`・`revertedAt/By` 記録・入荷済は対象外）、**直送発注は「入荷登録」を非表示**（在庫の誤加算防止・状態欄に「直送（入荷なし）」）、**送料100台以上無料を自動入力に反映**。⑥データ整備: PO-0046/0047/0048 を下書き→発注日2026-07-30で再送信（3件送信済み・CC控え確認）、PO-0047/0048 に直送フラグ・請求先・出荷下書きIDを紐付け、SH-2026-0003 を100→200台（¥1,600,000）に修正、出荷予定日を2026-07-30に。⑦**Functions デプロイの注意（実測）**: `functions/node_modules` が Google Drive 上にあるため `require('./index.js')` に **12分23秒**（同じコードをローカルにコピーすると 0.1秒）。Firebase CLI の解析タイムアウトは10秒なので Drive 上のままでは構造的にデプロイ不可（`Error: User code failed to load. Cannot determine backend specification. Timeout after 10000`）。**手順**: ①`rsync -a --exclude node_modules functions/ <ローカル>/functions/` ②`.firebaserc` をコピーし `firebase.json` は `{"functions":{"source":"functions"}}` のみ ③`npm ci --omit=dev` ④`npx firebase-tools deploy --only "functions:<名前>" --project kjk-tadakayo --account yoshinao-tsukuda@tadakayo.jp`。**`--account` 必須**（一時ディレクトリには `login:use` の設定が無く、既定の279アカウントで `iam.serviceAccounts.ActAs` 403 になる） | (本セッション) |
| 2026-08-11 | **経理への請求書発行報告を新設**: 出荷を「請求済にする」ときに確認ダイアログを出し、`経理へ報告する`（既定ON・**再発行はOFF**）で経理へ ①Chatスペースへカード投稿 ②経理担当へ請求書PDF添付メール を送る。新 callable `reportInvoiceToAccounting`（`SA_MAIL`／PDFを Storage `invoices/{shipmentId}/` に保存し download token 付きURLをChatカードのボタンに載せる）。**⚠️ Google Chat の Incoming Webhook はファイル添付不可**（`media.upload` はユーザーOAuth認証のみ・SA/Webhook不可＝[公式ドキュメント](https://developers.google.com/workspace/chat/upload-media-attachments)で確認）ため、PDF本体はメール添付・ChatはPDFリンクという構成にした。設定（`accountingChatWebhookUrl` / `accountingEmail` / `accountingContactName` / `accountingEmailCc` / `invoiceMailSubject/Body`）は**すべて設定画面から変更可**でコード変更不要。Chat本文に「〇〇さんにもメールを送信しました」を出す（呼び名は `accountingContactName`）。あわせて請求書描画を `admin/js/invoice-doc.js` に共通化（`supply-print.js` は委譲・印刷とPDFで見た目が一致）。メール／Chatは片方失敗でも他方を続行し `warnings[]` を返す。報告漏れ・失敗は請求済の行の「経理へ報告」ボタンで後追い可（ステータスは変えない）。`storage.rules` に `invoices/**` を追加（クライアント書き込み禁止・読みは@tadakayo.jpのみ） |
| 2026-08-12 | **入金まわりの未決3件を実装（`admin/js/supply.js` / `supply-print.js` / `invoice-doc.js` / `supply.html` / `supply-print.html`）**: ①**グループ会社間の過入金充当** — 充当を `openCreditModal()`＋`doApplyCredit()` の明示選択方式に変更。同一請求先は既定チェック＋FIFO自動配分で従来と同結果、`crossCreditSourcesFor()` が返す別請求先の過入金は「別請求先」バッジ付き・**既定オフ**・選択時は `confirm()` 必須。`creditFrom[]` に `fromBillTo`/`crossBillTo` を追加し請求書の充当行に充当元の請求先名を印字。自動サジェスト（請求済にした直後）は**同一請求先のみ**に限定 ②**返金明細書** `type=refund` を新設（`renderRefundStatement`・番号 RFND・返金全件＋請求/入金/返金/差引後の内訳・領収書ではない旨を明記・`refundStatementIssuedAt` 等で発行記録） ③**領収書の領収金額に実入金を自動反映** — 初期値 `min(netPaid, billableIncl)`、`#rcptGrand`（明細合計）と `#rcptTotal`（領収金額）を分離、一部入金は但し書き「内金として」自動化、充当分・内金分の理由を `#rcptAdjNote` に印字、印紙判定も領収金額基準。**検証**: 抽出した純関数で充当シナリオ24件（同一/別請求先・直送の請求先判定・FIFO順・キャンセル除外・返金後0・実データSH-0001の¥93再現）＝全合格／帳票6ケースをブラウザ描画（全額・一部・過入金・充当あり・返金1件・返金2件）／充当モーダルのDOM挙動（既定チェック・別請求先の既定オフ・残額超過でボタン無効）／`node --check` と全 `getElementById` の id 実在チェック |
| 2026-06-07 | **CRM大規模改修（1日）**: ①出荷を認定事業者卸(`partnerPricing`)接続＋送料自動計算(レターパック/ゆうパック)＋請求書に送料明細計上 ②B3月次推移グラフ・B4申請期限の設定化(`subsidyDeadline`) ③**docpage重大バグ修正**(db未定義で `gateRole` 失敗→マニュアル/エンジニアノートが閲覧不能だったのを解消) ④Dモバイル/WCAG2.1AA底上げ(タップ44px・`:focus-visible`・最小フォント12px・案件行キーボード操作・モーダルEsc/フォーカストラップ・btn-primaryコントラスト#c02828) ⑤C2肥大化ファイル分割(`supply-pricing.js`/`case-detail-util.js`・挙動不変) ⑥**補助金区分訂正**(31居宅療養管理指導・78地域密着型通所介護を令和8年度交付要綱別添 `r8_jyoseikin.pdf` と突合し**訪問・通所系¥64,000・3台**に・LP/見積もり/料金md反映) ⑦**H-3完全クローズ**(App Engine default SAの`editor`・旧compute SA→`kjk-gmail-sa`の`tokenCreator`剥奪)＋users運用フロー文書化(docs/SECURITY_REMEDIATION.md) ⑧**直送発注→出荷下書き自動生成**(発注確定時に`shipments`をdraftで自動作成・`shipType=dropship`・在庫経由なし・2段階)。全て本番反映・GitHub同期・実機/curl検証済み |
| 2026-06-06 | **CRM最終統合＋設定化＋推移グラフ（セッション⑩・`aa12722`/`965a857`）**: #1=出荷dropship単価を商品マスタ仕入パススルー(`unitPriceFor`)から認定事業者卸(`partnerPricing`・数量帯別 `partnerPriceFor`)へ接続（卸価格の二重性を解消・未設定時フォールバック）＋出荷モーダルに配送方法（レターパック`¥600×⌈台数/3⌉`／ゆうパック表・滋賀発）を追加し送料を税抜換算して請求書に10%対象明細で計上＋出荷サマリーも送料込みに統一（supply/supply-print）。B4=申請期限を `settings.subsidyDeadline` で設定可能化し dashboard/cases/kanban のバナーが追従＋`deadlineLabel()` で期限ラベル動的化（`daysUntilDeadline(deadline)` 引数対応）。B3=ダッシュボードに月次新規案件グラフ（receivedAt基準・依存なし）。hosting:admin プレビュー(`supply-b34-0606`)→本番昇格・curl検証で新コード7種配信確認。残ブラッシュアップ（A2/A3ほぼ済・C2分割・Dモバイル）は次セッション |
| 2026-07-02 | **領収書発行を追加＋帳票デザインをタダカヨ赤に統一（`e713f30`）**: 入金済み出荷（`status=paid`）に「領収書」ボタン→ `supply-print.html?type=receipt`。`renderReceipt`（supply-print.js）＝請求書と同じ発行元・登録番号・角印（印影は `settings.poSealImage`、無ければ `admin/images/seal-tadakayo.png` を常時表示＝請求書側も同フォールバックに統一）。明細は編集可能（`wireReceiptEditor`・行追加/削除・画面上のみでFirestoreには保存しない）。各行に助成金用途区分 A=カードリーダー/B=接続サポート等経費/X=対象外(送料等) を持ち、区分別の税抜/消費税/税込小計を自動再計算（申請額突合用）。但し書きはツールバーの入力で編集（印刷非表示 `rcpt-noprint`）。税込5万円以上で収入印紙欄を表示。あわせてデザイン統一＝supply-print/report の旧・緑 `#238e3a`→タダカヨ赤 `#E33535`（白文字ボタンは `#b82626` でWCAG確保）／CSS疑似印の色 `#c0392b`→朱色 `#D3381C`（po-doc.js含む）／Noto Serif/Sans JP webフォント読込追加／未定義だった `.btn-secondary` 定義追加。hosting:admin プレビュー(`receipt-0702`)→本番昇格・curl検証（renderReceipt/ti-receipt-2/E33535/seal png 200） |
| 2026-07-03 | **CRMの赤をブランド指示書の正本値へ統一**: crm.css トークンを `#E03030`→`#E33535`（タダカヨレッド）／primary-dark `#b82626`→`#c02828`（白文字5.9:1）／primary-soft `#fdecec`→`#FFE4EC`（タダカヨピンク・ピンク面のdark文字4.9:1でAA適合）。supply-print/report のボタン・日付色も追従。LPは元々 `#E33535` のため変更不要＝これでLP・CRM・帳票の赤が正本値に一本化。hosting:admin プレビュー(`brand-e33535-0703`)→本番昇格・curl検証（旧色残0） |
| 2026-07-03 | **LPブラッシュアップ（並行セッション・`52b4286`〜`b0d637c`）**: ①「導入の流れ」6ステップ新設（相談→見積→事前確認→設置90〜120分→申請→1年サポート）②FAQ3問追加＋JSON-LD同期（支払い=伴走支援後/前払い選択制・前払いならその場で申請サポート／対応地域／所要時間）③予算上限で受付終了の注意をバナー追記④タダサポ＋説明・認定事業者「順次拡大中」表現修正⑤Tabler IconsをCDN→自己ホストサブセット8KBへ（Pマーク: 外部CDNリクエスト0に）⑥キャラ画像WebP化（493KB→67KB）⑦キャラ画像の縦横比修正＝LP用画像が原本と違う比率だったため `_ブランド素材/多田佳代ちゃん/` 原本から再生成＋`?v=2` キャッシュバスター＋hero画像の `max-width:100%`×shrink-to-fit親の循環による横潰れを `max-width:none` で解消。preview channel→本番昇格・実機検証済み。**残: 実績・お客様の声セクション（パイロット結果待ち）** |
| 2026-09-01〜03 | **CRM 大型改修（セッション㉔）**: 伴走支援承諾書オンライン署名（`consentRequests`・v1.1 条文）／サイドバー折り畳み／案件一覧に地域・都道府県・市町村・担当者（`area.js`）／出荷の修正・削除＋つなぎ方併記（`product-label.js`）／資料の事前送付・承諾書URL送付・請求書/領収書のPDF添付メール（`sendPartnerMail` 添付対応）／伴走支援記録の編集・削除。コミット `5479c52`〜`96734ff` |
| 2026-09-06 | **コードレビュー指摘14件を修正**（`docs/レビュー指摘の修正案_20260903.md`）: 領収書PDFの編集UI写り込み（`printableClone`）／承諾書 displayNo の `caseNumber` 誤り／出荷修正の在庫差分を `runTransaction` 化＋楽観ロック（updatedAt 比較）／ロック時は出荷日も固定／添付ファイル名の無害化（`safeAttachmentName`）と `kind` 検証／rules に `signed.userAgent` 長さ上限／consentRequests に email を保存しない／セッション削除の順序（doc→Storage）・写真外しを URL 基準に／発行ボタン二重押し防止／`col-office` クラス化／pre-guide の日付を JST に／出荷削除の確認順。検証: ハーネス（DOM・実物 html2pdf）＋Firestore エミュレータ（ルール10ケース PASS）＋Codex review＋本番画面からの領収書メール実送信2回。`ecda41c` を hosting/rules/Functions とも本番反映（2026-09-06） |
| 2026-10-15 | **領収証の発行日を入金日にそろえた**（次田さん決定）: これまで書面は「入金日」を「発行日」の名前で出し、記録は発行した日（今日）で、再表示すると日付がずれた。`supply-print.js` に `receiptDateOf(s)`（最後の入金日→`paidAt`→null）を足し、発行の記録（`receipts.issuedAt`／`shipments.receiptIssuedAt`）と未記録時の表示を入金日にそろえた。記録済みはその発行日を維持（再発行で変わらない）。RCPT-2026-0048・0049 の2件はデータを10/14に直した（過去の発行分は触っていない）。あわせて、領収証の「担当」欄は案件の `assignedUserName` から出る（`assignedUserId` だけでは空欄になる）ことが分かった＝担当を設定するときは名前も入れる。コミット `85847c8`・本番反映済み |
| 2026-09-06 | **送付日UTCバグ修正**（`1130b65`）／**問い合わせ・見積もりフォームの住所3カラム化＋郵便番号自動入力（zipcloud）＋重複判定バグ修正**: `offices` に `postalCode`/`prefecture`/`city`/`addressDetail` 追加（`address` 結合文字列は後方互換で維持・`area.js` 対応済みのため旧データ移行不要）。`webhookLpInquiry`/`webhookMitsumori` の重複チェックに事業所名の一致を追加。Codex review 1件（PDF出力パスのバリデーション漏れ）→即修正。lp hosting・Functions 2本を本番反映 |
| 2026-09-06 | **LP 認定事業者 #002 プラスエス／#003 介護ITコンシェルジュ追加・#001 公式ロゴ化**（`c431463`）／**郵便番号欄の注釈と状態表示**（`edb35f9`）。Tabler サブセット再生成（45種）。`partners/hiroyuki-fujita@tadakayo.jp` 登録。lp live version `a566be9594331f12` |
| 2026-09-06 | **統合 Phase 1・2 を本番反映し、計画書 §4.4 の残りを実装**（`fa13e71`）: 案件一覧に `quoteFilter`（`latestQuoteId`／`orderedAt`／`orderedVia==="web"` で判定・`cases.js quoteMatch()`）／`supply.js prefillShipFromCase()` は `shipments where caseId==X && status=="draft"` があれば `openShip(existing)` で開く（Web申込の自動下書きの二重作成防止）／`case-detail.js mergeInto()` の付け替え対象に `quotes`・`shipments` を追加し、`latestQuoteId`/`quoteIssuedAt`/`orderedAt`/`orderedVia` は残る側に無いときだけ引き継ぐ／流入元ラベルを「見積もり作成」に統一（`report.js` の独自 SOURCE_LABELS 含む）。**F5**（`4c4555e`）: `mitsumori.html loadLeadToken()` が郵便番号を入れると `wireZipAutofill` の lookup が走り、引き継いだ `city` を上書きして区が消えていた → `wireZipAutofill` が `{markLookedUp}` を返し、引き継ぎ時にその番号を検索済み扱いにする。**本番で通し確認2回**（#142/#143・EST-2026-0008/0009・SH-2026-0009/0010・すべて削除済み）。admin live `fc76dde1caf7bf4b`→`d4077176be22bc6a`（manual）／lp live `622b6548ce4c8ad2`。研修動画 単元5 v1.2（撮影は html2canvas→Storage `reports/` 経由・`06_介護情報基盤事業/動画_CRM単元5_認定事業者_20260827/改訂メモ_20260906.md`） |
| 2026-09-06 | **動画マニュアル（CRM内再生）**: `admin/videos.html` + `js/videos.js`（一覧・`?v=U5` で選択）／`js/video-player.js`（`mountVideo`・`openVideoModal`・`[data-video]` ボタンの自動結線・スタイル注入）／`js/video-catalog.js`（目録 SSOT: id/no/title/duration/version/file）。動画・字幕は **Storage `training/crm-u{n}.mp4|.vtt`**（storage.rules: `@tadakayo.jp` read のみ・write false）。`getDownloadURL` で取得し `<video crossorigin="anonymous">`＋`<track kind="subtitles">`。**バケットに CORS を設定**（origin: admin.web.app / firebaseapp.com / admin.kjk.tadakayo.jp。字幕トラックと Range 取得に必須）。mp4 は `-movflags +faststart` で moov を先頭へ（元ファイルは末尾だった）。差し替えは `scripts/sync-training-videos.py`（srt→vtt・faststart・upload）。sidebar.js HELP に `/videos.html`。⚠️ **Chrome は非表示タブの動画読み込みを保留する**ため、拡張経由の自動検証では readyState 0 のまま＝配信は curl/fetch の 206 で確かめる。admin live `d7f6acee400ffaa1`（23:00 JST） |

---

# CRM（管理画面）システム — エンジニアノート

> 2026-06-05 統合。LP・見積もりツールからの問い合わせを「案件」として受け、伴走支援・助成金申請・カードリーダーの発注/在庫/出荷/請求までを一元管理する管理画面（CRM）の技術仕様。アプリ内 `admin/engineering.html` と同一内容を SSOT として本書に集約。
| 2026-09-16〜18 | **チラシ再差し替え**（`9fbbf41`・`images/tadakayo_kjk_flyer_20260916.pdf/.jpg`／旧版は `images/_旧版/`。画像・PDF は `cache-control: immutable` なので**同名上書きはしない・版を付けて改名**する）／**出荷一覧の赤ボタン**（`0dfc987`・発送済の行の「次の一手」は請求済にする。請求書メールの送付は `invoiceMailedAt` を書くだけで status は変えない）／**合計お見積もりのご案内**（`0ef70db`・`6f4a79d`・`scripts/quote-cover/`）: CRM の見積書（事業所ごと）の前に付ける A4横8ページの決裁用資料。金額は `functions/estimate-pricing.js` の `computeAmounts` で計算し手計算を持ち込まない。`build.mjs 入力.json 出力.html` → `CHROME_EXE=… python3 topdf.py 出力.html 出力.pdf`。ブランド素材（ロゴ・多田佳代ちゃん・角印）は data URI で埋め込むので HTML 単体で完結する |
| 2026-09-20 | **合計見積書（法人まとめ）**: `admin/quote-group-print.html?group=<quoteGroupId>&case=<caseId>` ＋ `admin/js/quote-group-doc.js`。所属は `cases.quoteGroupId`（正）で決め、各事業所の最新版は `cases.latestQuoteId`（無ければ `quotes.groupId` の superseded 以外の最大 version）。スタッフの改版（`reviseQuote`/`staffCreateQuote`）は `groupId/groupIndex` を持たないため、所属を quotes 側で判定すると改版後に漏れる＝案件側で判定する設計。並び順は同じ案件の Web 作成分から `groupIndex` を引き継ぐ。金額は `quotes.amounts` の合算のみ・見積番号は子の範囲表示・通し番号なし・Storage 保存とメール送付なし（次田さん判断待ち）。入口: 見積もりカード（`quote-admin.js groupDocBtn`）と `quote-print.html` のツールバー。検証: 本番に【削除予定テスト】3事業所（BT3／BT2+追加1／BT2+USB1）を `webhookMitsumori offices[]` で作り、プレビュー `b31ffe66ac9623bf` で合計 ¥197,500→改版後 ¥183,000 を目視・手計算一致、印刷メディアの表示も確認、テストデータは削除済み |
| 2026-10-18 | **伴走支援「実施の記録」（第1段階）**: 当日タブ先頭に実施日・実施者（既定＝担当営業）・区分（単独／トレーニング／見学）・トレーナー（トレーニングは必須）・同行者・メモを追加。保存先 `supportChecklists/{caseId}.performance`（merge）。検証は `admin/js/support-performance.js`（単体テスト `scripts/test-support-performance.mjs`）。ルール変更なし（catch-all の isEditor）。伴走支援者バッジの管理は第2段階 |
| 2026-10-18 | **初期連絡の超過表示**（次田さん決定：初期連絡は申込から3営業日以内・通知は作らず画面のみ）: 案件一覧で「新規受信」(status 1・対象外除く)が申込日(`receivedAt`)の翌営業日=1営業日目として4営業日目以降なら「初期連絡 超過N日」の赤バッジ＋行強調、上部に「初期連絡の超過: N件」と「超過のみ表示」。判定は純粋関数 `admin/js/first-contact.js`（土日＋祝日定数 `JP_HOLIDAYS`＝2026〜2027年・JST判定。**2028年分は未登録＝年内に追記**）、境界テスト `scripts/test-first-contact.mjs`。Firestore 書き込み・rules 変更なし |
| 2026-10-19 | **PM打ち合わせ（10/19）の決定を受けた改修（第1〜3波・ブランチ `crm-kaishu-20261019`）**。①**初期連絡を5営業日に**（`FIRST_CONTACT_LIMIT=5`・休業日に年末年始 12/29〜1/3 を月日ルール `isYearEndHoliday` で追加。テスト更新）②**Webhookの設定メニュー**: 投稿先4種（`chatWebhookUrl`=CRM通知／`pmChatWebhookUrl`=PM（未保存なら画面表示時にCRM通知の値をコピー＝いまのWebhookをPM宛に保持）／`shippingChatWebhookUrl`=出荷指示（初期は空欄）／`accountingChatWebhookUrl`=経理）＋各 `…Enabled`（未定義は有効）。functions は `resolveWebhook(kind, settings, secret)`／`getWebhook(kind)` に一本化（crm だけ Secret `CHAT_WEBHOOK_URL` にフォールバック）。`testChatNotify` は `{kind}` 対応 ③**通知に地域**（`regionFromAddress`: offices は address しか持たないことが多いので住所から都道府県・市区町村を抽出。政令市は区まで・郡部は町村・「大和郡山市」を郡と誤読しない。`formatRegion`→「【大阪府 豊中市】」、取れなければ「（地域不明）」）④**出荷指示**: callable `notifyShipment({shipmentId, resend})`。「発送済」になった3経路（下書き確定・直接作成・認定パートナー注文から出荷）すべてから呼ぶ。宛名・住所・電話・品目・出荷元・レターパック種類・宛名印刷URL・CRMリンクを投稿。`shipNotifiedAt` で二重投稿防止（60秒ロック `shipNotifyLockAt`）。未設定/停止/失敗は投稿せず活動記録と「出荷指示：未投稿」＋再送ボタン ⑤**宛名印刷** `admin/letterpack-print.html`（A4・ライト青/プラス赤の切替・`shipments.letterPackType` に保存・@tadakayo.jp ログイン必須）⑥**追跡番号の写真** Storage `shipments/{id}/tracking/*`（職員のみ・画像20MB未満）、`shipments.trackingPhotos[]`・`trackingNumber` ⑦**請求書の発行日を入力**（請求済にするダイアログ。`invoicedAt` に入力日）⑧**支払期限＝請求書発行日＋14日**（次の発送から: 発送済にした時点で `shipments.dueRule='net14'`。`dueDateOf` は dueDate→net14→従来の翌月末の順。請求書・振込案内は `paymentDueText` で実日付を表示。既存の発送済・請求済は不変）⑨**失注の理由**（`cases.lostReason`＝referred_partner/declined/same_day_cancel/other・`lostReasonNote`。案件詳細・カンバンで必須入力・一覧に表示と絞り込み・CSV）⑩**訪問予定日** `cases.visitDate`（案件詳細で入力・活動記録に残す・一覧の列・カンバン表示）⑪**事業所マスター** `admin/offices.html`（offices＋cases を事業所単位に集約・アーカイブ／失注／完了も含む・officeId なしは事業所名でまとめ「マスター未登録」・読み取り専用）。rules: storage.rules のみ変更。計画書: タダカヨ_project/06_介護情報基盤事業/組織体制_素案_20261018/CRM改修計画_20261019.md |
| 2026-10-20 | **担当の絞り込みと並び替え（ブランチ `crm-assignee-filter`）**。共通部品 `admin/js/assignee-filter.js`（`matchAssignee`／`matchAnyAssignee`／`fillAssigneeSelect`／`bindPrefSelect`／`loadPref`・`savePref`／`toMs`）。担当は `cases.assignedUserId`（＝users のドキュメントID＝メール）で照合し、大文字小文字・前後空白は無視。**職員は users を list できない（ルール）ので、選択肢の名前は読み込んだ案件の assignedUserId/assignedUserName から作る**。選んだ値は localStorage `crm.pref.{画面}.{assignee|sort}`（画面の設定のみ・個人情報なし・使えない環境では覚えないだけ）。①kanban: 担当＋列内の並び（ステータス順／止まっている順／更新・受付の新旧／事業所名）。停滞・未申請の件数は担当に追従、未割当の新規は全体 ②cases: `assigneeFilter` と `sortSelect`（`field:dir`。見出しクリックとも同期、該当なしは「見出しで指定中」）。`?assignee=me` で自分、`?status=`・`?assigned=none` で来たときはその回だけ全員（覚え直さない）③dashboard: 「全員の分／自分の分」。統計・ファネルも追従。status 1 と未割当の行は常に全員分。リンクには `assignee=me|all` を必ず付け、遷移先で覚えている担当より優先（Codex 指摘）。「自分の分」の出荷は案件が届くまで集計中・案件の取得失敗は取得失敗として出す（0件と誤表示しない・Codex 指摘） ④offices: 事業所の案件のどれかの担当で一致（案件なしは未割当）、並び6種 ⑤supply 出荷: `cases` を購読して `caseId→assignedUserId` を引き、表示用に絞った配列で `renderShipments` を呼ぶ（受注タブ用の `shipments` 全件は変えない）。案件なしの出荷は未割当。`?so=` の深いリンクはその回だけ全員。並び6種（登録・出荷日の新旧／支払期限が近い／未集金の多い／請求先名）。テスト `scripts/test-assignee-filter.mjs`。ルール・Functions の変更なし |
| 2026-10-20 | **見積書の宛先の体裁（次田さん確認済み・この見た目を標準にする）**（`25b1b86`・本番反映済み）: 宛先は **1行目＝法人名（`.qdoc-to-corp` 11pt・太さ600）／2行目＝事業所名（`.qdoc-to-name` 15pt・太字・下線）＋「御中」を同じ行に続ける（`.qdoc-to-honorific` 11pt・`white-space:nowrap`）**。法人名と事業所名を1つの見出しにつなげると、幅いっぱいで言葉の途中から折り返していた（実例「社会福祉法人 栄寿の会　介護老人保健施設 栄 / 寿園」・EST-2026-0144）。`word-break:keep-all; overflow-wrap:anywhere`（言葉の途中で切らない・長すぎるときだけ折る）、事業所名の幅は `max-width:105mm`。法人名が無いときは事業所名だけ（従来どおり1行）。**合計見積書（`quote-group-doc.js`）も同じ書式**（法人名＋御中を同じ行・CSS は `QUOTE_DOC_STYLE` を共有）。帳票の宛先を新しく作るときは、この2行の形にそろえる |
| 2026-10-20 | **見積書の発行元の担当**: これまで `quote-doc.js`・`quote-group-doc.js` に「担当: 佐藤拡史」が固定で書かれていた。**案件の担当営業（`cases.assignedUserName`）を出し、未割当なら「次田芳尚」**（`DEFAULT_ISSUER_STAFF`）に変更（次田さん決定）。合計見積書は各事業所の案件のうち最初に見つかった担当営業 |
| 2026-10-20 | **学習用テストモード（ブランチ `crm-test-mode`・設計 `docs/テストモード設計_20261020.md`）**。同じプロジェクトに Firestore の名前付きDB **`practice`**。画面: `fs.js`（`getFirestore` を差し替え＝練習中は practice・新規作成に `_practiceBy`。`_counters`/`appConfig` は付けない）／`mode.js`（モードは localStorage `crm.mode`・別タブの切替で再読込・黄色の帯・サイドバーの「練習モードに入る」・ログアウト時に `_practiceBy==自分` を削除しモードも解除・「あなたの担当」2件）／`fn.js`＋`practice-stubs.js`（練習中は callable 12種を代役に。代役の無い名前は停止。成功時と同じ記録＋`practiceSent` に控え。見積の作成・改版は `estimate-pricing.js` で画面側計算）／`st.js`（練習中は upload 拒否）。ロールは常に本番 users（`role.js` は `getFirestore(db.app)`）。新ロール **trainee**（練習生）＝ `setupModeUi` で練習モード固定。rules: `firestore.rules` の `isRegistered()` に `get('role','') != 'trainee'`／`firestore.practice.rules` 新設（@tadakayo.jp・email_verified なら可・users は不可）／`storage.rules` で練習生は職員向けファイル不可（training/ は可）／`firebase.json` の firestore を2DB配列に。既存の Callable 11個に `rejectTrainee`（練習生は本番の Functions 不可・Codex 指摘。aiAssist は SA が Firestore を読めないので対象外）。署名依頼は練習中 `&p=1`→ consent-sign が練習DBを読む。Functions: `resetPractice`（管理者のみ）・`nightlyPracticeReset`（3:00 JST）＝本番は読むだけ（products・locations・settings の許可リスト項目）、練習DBを全消去→seed（事業所12・案件12・活動24・見積5・出荷4・認定事業者1）。保管場所・商品は人の情報を落として写す（sanitizeLocation・sanitizeProduct）。テスト: test-practice-mode 47・test-practice-seed 368・test-rules 111（エミュレータ・demo-kjk）。**未反映**: DB作成・ルール・Functions・Hosting |
| 2026-10-20 | **firestore.rules の「その他すべて」が個別の制限を素通りさせていた穴を修正（ブランチ `fix-users-rules`）**。ルールは「どれか1つの match が許せば通る」ため、末尾の `match /{document=**}`（書き込み＝isEditor）が users／leadTokens／supportBadges／supportEvaluations にも当たり、**登録スタッフなら誰でも users を書き換えられた（自分を admin にできた）**・leadTokens を書けた・バッジの訂正削除・評価の削除ができた。末尾を `match /{coll}/{document=**}` にし、書き込みからこの4つを除外（`!(coll in [...])`）。読み取りは従来どおり（職員は担当営業の候補で users を読む）。partnerOrders は職員の発注取り込み（supply.js）がここに頼るので対象外にしない。テスト `scripts/test-rules-catchall.mjs`（エミュレータ 26/26。変更前のルールでは穴の9件＋その影響1件が落ちる＝ほかの権限は不変）。テストモード（crm-test-mode）の rules と自動で統合でき、統合後もテストモード側 111/111 |
| 2026-10-21 | **CRM改善（ブランチ `crm-ship-request`・設計 `docs/CRM改善_設計_20261021.md`）**。①**出荷の二段階化**: `status:'requested'` を追加（draft →「出荷を依頼する」→ requested →「発送済にする」→ shipped）。依頼で出荷指示を投稿、在庫は発送済で引く。`stockDeducted(s)` を在庫を戻す・差分を動かす判定の正本に。**既存バグ3件修正**（下書き削除で在庫水増し／下書き数量変更で二重引き落とし／発送済の同時押しで二重引き落とし）。`ship-flow.js` 新設（§C7）②**通知**: `onCaseAssigned`・`onConsentSigned`（Firestore トリガー）・日次まとめを全体＋担当別に書き換え（初期連絡の超過・期限は設定値・archived 除外）・`previewDailyFollowup`。`_notifyLog` で二重防止、`users.chatUserId` でメンション、`functions/notify-text.mjs`・`first-contact.mjs`（同期チェック `check-shared-sync.sh`）③**権限**: `requireStaff` で Callable の認可を共通化、`appConfig` を管理者だけに（`_notifyLog` は Functions のみ）④**受注確定**: `staffAcceptQuote`（`orderedVia:'staff'`・同意は記録しない）・`acceptQuoteTransaction` の共用化（出荷の重複防止・状態は1・2のときだけ3へ）⑤**警告**: 完了(13)の確認（`case-complete-check.js`・`cases.completedAt`）・出荷の重複警告と在庫の目安（`ship-dup.js`）⑥**入金明細の取り込み**（`bank-match.js`・`bank-import.js`・`bankTxns`・`bankConfig`。確定は必ず人）⑦**文書**: 支払期限の記述を請求書と一致（`dueRule:'net14'`／請求済の時点で `dueDate` 保存）、MANUAL・manual.html・video-catalog の更新。テスト一覧は §C10。**本番反映は次田さんの承認後（プレビュー → verify → 昇格。Functions → Hosting の順）** |
| 2026-10-28 | **予定（訪問カレンダー）第1段（ブランチ `feat/visit-calendar`・計画 `docs/訪問カレンダー_計画_20261028.md`）**。新画面 `admin/schedule.html`／`admin/js/schedule.js`（表示専用・既定は今日（JST）の日ビュー・日／週／月・`?view=&date=&assignee=&pref=` を URL に保持・サイドバー「案件」の「予定（訪問カレンダー）」）。純粋な関数は `admin/js/schedule-core.js`（JST の今日・週は日曜始まり・月グリッド・並び＝時刻あり早い順→時刻未定・担当／都道府県の絞り込み・Googleカレンダー URL）。**案件に新フィールド: `visitTimeFrom`／`visitTimeTo`（"HH:MM"・任意）／`visitFormat`（"onsite"|"online"・任意）**を追加（`visitDate` は従来どおり）。案件詳細（`case-detail.html`／`case-detail.js`）に時刻・形式の入力を追加し、変更は活動記録（memo「訪問予定を変更 → 2026/10/28 15:00〜16:00（対面）」＋変更前）に残す。日付を消すと時刻・形式も外す。チェックリスト当日タブ（`support-checklist.js`）は**保存済みが空のときだけ**案件の値を初期表示（保存はしない）。一覧（`cases.js`）・カンバン（`kanban.js`）は時刻があれば「10/28 15:00」、CSV に訪問開始・訪問終了・訪問形式の列。日ビューの準備の状況は `quotes`／`shipments` を `caseId in`（10件ずつ）で読む。Firestore は `/js/fs.js` 経由（練習モード対応）。CSS は `crm.css` 末尾の `.sch-*`。テスト `scripts/test-schedule.mjs`（89項目）。ルール・Functions の変更なし。MANUAL・`manual.html` の「訪問予定日」節を更新 |
| 2026-10-28 | **予定 第2段: ホームに「今日の訪問」カード（ブランチ `feat/today-visits-card`）**。`dashboard.html` の「今日やること」の次に `#visitCard`、`dashboard.js` の `renderVisits`（cases の既存 onSnapshot の結果から作る。追加読み込みは users 1回のみ・読めなければ案件の名前で補う）。ロジックは `schedule-core.js` の `todayVisitsSummary(cases, today, myEmail, userNames, limit=5)`（自分の分→時刻順→時刻未定・失注/対象外を除く・{all,mine,rows,more}）。リンクは `data-viewer-ok`（viewer でも使える）。テスト `scripts/test-schedule.mjs` に追加。ルール・Functions の変更なし |
| 2026-10-28 | **メール・電話の全角を自動で半角に（ブランチ `fix/normalize-contact`）**。事象: 案件 #377 のメールが全角「＠」で手入力登録され、見積書の送付が「宛先メールアドレスが不正です」で失敗。共通の純粋関数 `admin/js/normalize.js`（`normalizeEmail`＝NFKC→空白除去・大文字小文字は不変／`normalizePhone`＝NFKC→長音・ダッシュ類を「-」→空白除去→連続「-」を1つ→前後の「-」を除く。空白以外は消さない）と同じ規則の `functions/normalize.js`（CommonJS）。**保存する直前・送信する直前に通す**: cases.js（新規案件の contactEmail・contactPhone・同時に作る offices.phone。入力欄は blur/change で半角に見せる）／offices.js（事業所編集の phone）／quote-admin.js（見積作成時に案件から写す contactEmail）／supply.js（出荷の shipEmail・shipPhone、認定事業者の prMail）／case-detail.js（mailTo）・consent-admin.js（cmTo）・pre-guide.js（pgTo）・supply-print.js（mailDocTo・mailDocCc）／constants.js の `dupKeys`（重複判定）／functions/index.js（LP問い合わせ・見積ツールの body.email/phone、`findActiveCase` と LP 重複判定の検索キー、見積・受注・再送・スタッフ見積の宛先）。既存データの全角は書き換えない（読むときに半角へ）。テスト `scripts/test-normalize.mjs`（admin 版と functions 版の一致を検査）。ルールの変更なし |
| 2026-10-29 | **助成金申請の手順（`subsidy-guide.js`）から画面のスクショを外した（ブランチ `fix/subsidy-guide-no-screens`・次田さん判断）**。外した図: p14_web_menu／p15_shinsei_kaishi／p16_kihon／p17_cardreader／p18_support／p19_koza／p21_tenpu1／p22_tenpu2／p33_kakunin。残した図（書類の見本）: p09_tsucho／p10_shitei／p12_ryoshusho。入力欄の説明・金額の差し込み（`subsidyGuideData`）は文章のまま残し、画面前提の言い回しを直した。**8ページ→6ページにまとめ直し**（P.4＝申請開始〜金額入力、P.5＝口座・書類の添付・申請、P.6＝申請のあと。ページ参照・もくじ・フロー図を更新。実ブラウザで各ページが A4 に収まることを確認）。`supply-print.html` の同封チェック文言・`supply-print.js` のコメント・MANUAL を更新。画像ファイルは `admin/images/subsidy-guide/` に残す（参照しない）。テスト `scripts/test-subsidy-guide.mjs` |
| 2026-11-12 | **`sendCaseEmail` が送信後の記録の失敗を `{ok:true, sent:true, sentAt, recordError}` で返す（ブランチ `fix/send-mail-record-error`・点検4 の根本対応・§C8 ⑩）**。新しい `functions/case-mail.js`。画面は `sendResultOf` で読み、`recordError` なら再送させず対応記録を画面から足す。`mailedAt`・`preGuideMailedAt` はサーバーの `sentAt`（古い Functions では端末の時刻）。Gmail の 4xx・送る前の失敗は `failed-precondition` |
| 2026-11-10 | **当日の記録を同じ事業所の他の案件にも写す（ブランチ `feat/onsite-copy`・設計書 提案2 案B＝複写方式）**: 当日タブ末尾（`#sc-copy-card`・`support-checklist.js` が `#onsiteChecklist` に追記）。候補＝`cases` を `where("officeId","==",…)` で読み、自分・`archived` を除いて案件番号順（`copyCandidates`）。`officeId` なしは `copyUnavailableReason`＝「事業所が未登録のため写せません」（事業所名の補完は未対応）。写す＝`COPY_SECTIONS=["onsite"]` から `COPY_EXCLUDE_KEYS`（既定 `onsite.visitPlace/visitTimeFrom/visitTimeTo`）と Storage 参照（`{url,path}`・`storagePath`・`gs://`。メモ本文の URL は写す）を除いた部分。写し元の訪問日が空なら写し先の訪問日を残す。写し先は `buildCopiedOnsite`（写す部分＝写し元で置換・除外部分＝写し先を保持）を `onsite` に丸ごと書く（`tx.update`／無ければ `tx.set`）。印: 写し先 `copiedFrom{caseId,caseNumber,copiedAt,copiedAtMs,copiedBy,copiedById,fingerprint,excludeKeys}`（指紋は写した時点の除外キー `excludeKeys` で計算し直す＝除外キーを足しても過去の複写が変更あり扱いにならない）・写し元 `copiedTo.{targetId}{caseNumber,copiedAt,copiedAtMs,copiedBy,copiedById}`。上書き確認 `overwriteCheck`: 変わる入力（`filledLeaves` の差）があり、かつ copiedFrom が別案件／無い／`fingerprint≠copyFingerprint(現在)` のとき件数つき confirm。確認後の変化はトランザクション内で指紋を比べて止める。1写し先＝1トランザクション（写し先 checklist・写し元 copiedTo・写し先 activities・写し先 cases.updatedAt）、写し元 activities は成功分で最後に1行。activities は `type:memo`・`refType:"onsiteCopy"`・`refId`（自分の案件）・`refDate`・写し先は `copyFromCaseId`。`findOnsiteConfirmation` は `"onsite"` のみ＝誤認なし。`activityRefLink` に onsiteCopy（当日タブの写すカードへ）。保存中の自動保存は `startSave` で待ち、失敗していれば写さない。純関数 `admin/js/onsite-copy.js`（`scripts/test-onsite-copy.mjs`）。ルール変更なし（catch-all isEditor） |
| 2026-11-10 | **伴走支援と当日の統合・対応記録の参照（PR #59・設計書 提案1・5）**: 案件詳細のタブから「伴走支援」を外し、sessions の入力・一覧を当日タブ末尾（`#onsiteSessions`）へ。`support-checklist.js` は `#onsiteChecklist` にだけ描く。`activateTab` は `resolveTab`（`sessions`→`onsite`）。訪問日＝`effectiveVisitDate(onsite, case)`（`onsite.visitDate` → `cases.visitDate`）を `sessionDate`（新規欄）と `performance.date` の初期値に（`dateDefault`／`perfDateDefault`: 欄が空、または最後に自動で入れた値 `lastAuto` のままで未保存でないときだけ。保存済みの `performance.date` は不変＝評価ID保護。値を入れるだけでは未保存にしない）。ヘッダーの `saveVisitDate` 後に `refreshVisitDate()`（訪問日欄の表示と初期値を更新）。`activities` に任意の `refType`("session"\|"onsite")・`refId`・`refDate`（onsite のみ）。伴走支援の追加・編集の対応記録に `refType:session`（削除には付けない）。「当日の記録を確定」は画面の訪問日欄の値（`confirmVisitDate`・保存済みと違えば `onsite.visitDate` を保存）で、`getDocs` で読み直して同じ `refDate` の `refType:onsite` があれば書かない（refId は見ない＝統合後も二重にしない）。判定は `admin/js/onsite-record.js`（`scripts/test-onsite-record.mjs`）。ルール変更なし（catch-all isEditor）。許容: 同時押しで2行（低-4）・種別は visit（低-5） |
| 2026-11-10 | **領収証メール送信後に発行記録を確認する**（`admin/js/supply-print.js`・PR #56・`d384169`・本番反映済み）: 送信（`receiptMailedAt`）と発行記録（`receiptIssuedAt`）が別操作で、メール済みなのに画面は「領収証を出す」のままの出荷が出ていた。`setupMailDoc` に `userEmail` を渡し、領収証のメール送信成功後に「発行として記録しますか？」を確認する。OK＝`saveReceiptIssue(d,id,email,{snap,skipContactCheck:true})`（`snap` は **PDF作成の直前に `collectReceiptSnapshot()` で控えた明細**＝送付PDFと記録が一致）／キャンセル＝記録しない／既発行＝聞かずに送付内容へ更新。`saveReceiptIssue` は成功で true を返し、画面内の `d` も更新。練習モードは `fs.js` が練習DBへ向けるため同じ流れ（`practice-stubs.js` の `sendPartnerMail` は元から `receiptMailedAt` を書く）。経緯: 発行記録（7/30 `09da5d1`）は印刷控え・再発行用、メール送信（9/2 `08adc72`）は後付けで、バウンスを理由に分けた記述はない。SH-2026-0050/0063/0073/0117 の4件は11/10に画面から発行を記録（各¥64,000） |
| 2026-11-04 | **倉庫画面に「一覧」タブ（ブランチ `feat/warehouse-ship-sheet`・設計 `docs/倉庫_発送確認と発送管理表_設計_20261104.md` ②案A）**。① shipments に任意項目 `warehouseConfirmedAt`（Timestamp）／`warehouseConfirmedBy`（表示名）／`warehouseNote`（≤500字）を追加（無い古い出荷は未確認・備考なし。確認済みを外すと前2つを delete）。② Callable 2本を追加（`warehouseList` 等と同じ region・`SA_BATCH`・`requireWarehouse` を最初に）: `warehouseConfirm {shipmentId, confirmed:boolean}` ＝ トランザクションで `status==='requested'`・直送でない・`canUseLocation(出荷元)` を確かめてから更新（発送済にした直後と競合したら `warehouseStaleMsg` の failed-precondition で上書きしない）／`warehouseSetNote {shipmentId, note}` ＝ requested・shipped/invoiced/paid で可・空文字で delete・入力検証は純関数 `validateWarehouseNote`（`warehouse-rules.js`・500字）。③ `projectForWarehouse` に `warehouseConfirmed`・`warehouseConfirmedAt`(ISO)・`warehouseConfirmedByName`・`warehouseNote` を**追加のみ**（確認した人のメールは返さない）。`warehouse-rules.js` を直したので `functions/warehouse-rules.mjs` に cp で同期。④ 画面 `admin/warehouse.html`・`admin/js/warehouse.js` に4つ目のタブ「一覧」（既定タブは不変）。行・絞り込み（未確認／未発送／すべて・既定は未確認）・検索（NFKC）・並べ替え（依頼日・台数）・同じ宛先の件数（郵便番号＋住所＋事業所名）・CSV（BOM 付き UTF-8・先頭が `= + - @` のセルに `'`）は純粋関数 `admin/js/warehouse-sheet.js` に切り出し（node で単体テスト）。「発送済み」のチェックは新しい在庫処理を作らず、既存の `warehouseShip`／`warehouseHandover` のモーダルを開く。備考は textarea の change（入力欄を離れたとき）で `warehouseSetNote`。リアルタイムリスナーは作らない（更新ボタン・タブ切替で `warehouseList` を再取得）。⑤ 練習モード: `practice-stubs.js` に `warehouseConfirm`・`warehouseSetNote` の代役、`whWire` が `warehouseConfirmedAt` も変換。⑥ テスト: `test-warehouse-rules.mjs`（新関数・新項目）・`test-warehouse-ui.mjs`（一覧タブの静的検査＋純粋関数）・`test-warehouse-emu.mjs` §11（確認済み・備考・競合・権限）・`test-functions-wiring.mjs`（Callable 7本）。firestore.rules は変更なし（倉庫の人が Firestore を直接書く経路は増やしていない） |
| 2026-11-01 | **宛名ラベルのご依頼主を出荷元の保管場所から（ブランチ `feat/sender-from-location`）**。`locations` に任意項目 `senderName`・`senderPhone`・`senderPostal`・`senderAddress`（postal/address/recipient/phone＝納品先の意味は不変）。`warehouse-rules` に `locationSender(location)`（senderName が空、または使える住所が無ければ null。郵便番号・住所は組で決める＝senderPostal・senderAddress のどちらかがあればその2つ、両方空なら保管場所の postal/address。電話は senderPhone のみ）、`senderForLabel(settings, location)` はそれを最優先（admin/functions は同一コピー）。`letterpack-print.js` は `locations` を読み、出荷元（`originLocationId`・無ければ `defaultLocationIdOf`・直送は対象外）のご依頼主を選択肢の先頭に追加（`labelSendersOf`）。`warehouseList` と練習の代役は選んだ保管場所を渡す。保管場所の編集（`supply.html`/`supply.js`）に欄を追加（名前なしで他だけ入れると保存しない・名前を入れたら住所と電話が必須＝PR #37 レビュー）。appConfig/settings・請求書類は不変。rules 変更なし（locations は catch-all）。テスト: test-warehouse-rules 29・test-warehouse-emu 112 |
| 2026-10-30 | **宛名枠を 145×125mm・お届け先→ご依頼主→品名の順に（ブランチ `feat/letterpack-label-size`）**。ロジ（藤田千晶さん）が郵便局に確認: レターパック宛名面の枠に貼る・機械で読むので並びは To→From→品名。`admin/letterpack-print.html` の `.label` を `width:125mm;height:145mm;overflow:hidden;display:flex;column`（内容が多くても枠は伸びない）。`.to-grid`/`.qtybox`（お届け先の横の台数）を廃止し、品名の欄 `.item`（flex:1）に `.item-qty`（48pt）。出荷番号は品名欄の右下に小さく。梱包の確認（`.pack`）は不変。A4 内の高さ実測 270mm（長い住所・品番2種でも枠内に収まる）。テスト `scripts/test-ship-flow.mjs` を並び順と寸法の検査に更新 |
| 2026-10-30 | **出荷の台数を目立たせる（ブランチ `feat/ship-qty-emphasis`）**。HEHN（#249・SH-2026-0063）で出荷指示「CIR415A × 1台」に対し3台届いた（指示・確認・CRM記録はすべて1台＝梱包段階のずれ）。表示だけの改修でデータ・ルールは不変。①`admin/js/ship-flow.js` に `shipQtySummary(items)`（伴走支援費・金額調整・nonStock・0台を除外し `{lines:[{sku,label,qty}], total, detail}`。label は品名から「介護情報基盤 汎用カードリーダ」を外した短い名前）。**functions/index.js に同じ中身を複製**（CommonJS のため）＝ `// BEGIN shipQtySummary`〜`// END` を `scripts/test-ship-flow.mjs` が文字列で一致確認 ②`shipmentChatMessage`: カード見出し「出荷指示 — カードリーダー N台」・副題に「【合計 N台】」・先頭セクションに赤字の台数、テキスト2行目「🔢 台数: N台（detail）← 箱に入れる前に数えてください」 ③`letterpack-print`: 宛名枠を `.to-grid`（お届け先＋`.qtybox` 46mm）に、切り取り線の下を `.pack`（台数・チェック4つ・確認した人／日付）に置き換え。旧「梱包用のメモ」の表と `itemsMemo` は削除（出荷日・出荷元は `.pack-title` へ）。A4 1枚に収まることを1品番・2品番で確認。**PR #9（倉庫・持ち出し）を取り込むときは `pickupChatMessage` にも同じ台数表示を入れる** |

## §C0 何のシステムか

介護事業所の「介護情報基盤」導入を NPO法人タダカヨが伴走支援する事業の管理システム。LP・見積もりツールからの問い合わせを案件として受け取り、担当・伴走支援・助成金申請・カードリーダーの発注/在庫/出荷までを一元管理する。

## §C1 業務フロー（FLOW）

```mermaid
flowchart TD
  A["介護事業所<br/>(LP・見積もり)"] -->|問い合わせ/成約| B["案件 受付<br/>新規受信"]
  B --> C["担当者決定"]
  B -.->|"見積もり → 承諾書のサイン＝発注<br/>(orderByConsent オン時・§C12)"| O["受注確定<br/>(承諾書の記録と同時)"]
  O -.-> C
  C --> D["伴走支援<br/>(訪問・設定・写真)"]
  D --> E["書類準備・申請ガイド"]
  E --> F["助成金 申請"]
  F --> G["採択・入金"]
  G --> H["アフターフォロー / 完了"]
  B -.失注.-> X["失注"]
  C2["認定事業者"] -->|B2B発注| I["受注"]
  I --> J["出荷を依頼（指示をChatへ）<br/>→ 発送済（在庫を引く）<br/>送付状"]
  classDef care fill:#e8f2ec,stroke:#1F7A4F,color:#2C2416;
  classDef sys fill:#e5edf5,stroke:#3a6e9e,color:#2C2416;
  class A,C2 care; class B,C,D,E,F,G,H,I,J,O sys;
```

## §C2 アーキテクチャ（ARCH）

```mermaid
flowchart LR
  subgraph 公開["公開サイト (Firebase Hosting)"]
    LP["LP / 見積もりツール<br/>kjk.tadakayo.jp"]
  end
  subgraph 管理["管理画面 (Firebase Hosting)"]
    ADM["CRM管理画面<br/>kjk-tadakayo-admin.web.app"]
    PT["認定事業者ポータル<br/>/partner.html"]
  end
  subgraph BE["Cloud Functions (asia-northeast1)"]
    WH["webhook受信"]
    SEND["sendCaseEmail"]
    AI["aiAssist"]
    SCH["dailyFollowup (毎朝9時)"]
    TRG["onCaseAssigned / onConsentSigned<br/>(Firestore トリガー)"]
    SHIPN["notifyShipment (出荷指示)"]
  end
  DB[("Firestore<br/>データ保管")]
  LP -->|問い合わせ/成約| WH --> DB
  ADM <--> DB
  PT <--> DB
  ADM --> AI -->|Vertex AI| GEM["Gemini 2.5"]
  ADM --> SEND -->|DWD キーレス| GM["Gmail送信"]
  WH -->|通知| CHAT["Google Chat"]
  SCH --> DB
  SCH -->|通知| CHAT
  TRG -->|担当決定・署名完了の通知| CHAT
  DB -.変更を検知.-> TRG
  ADM --> SHIPN -->|出荷指示（依頼時）| CHAT
  classDef sys fill:#e5edf5,stroke:#3a6e9e,color:#2C2416;
  classDef db fill:#e0e3e6,stroke:#37474f,color:#2C2416;
  classDef ext fill:#f5e6d8,stroke:#c05a1f,color:#2C2416;
  class LP,ADM,PT,WH,SEND,AI,SCH,TRG,SHIPN sys; class DB db; class GEM,GM,CHAT ext;
```

## §C3 データモデル（ER）

```mermaid
erDiagram
  offices ||--o{ cases : "1事業所に複数案件"
  cases ||--o{ activities : "対応記録"
  cases ||--o{ sessions : "伴走支援"
  cases ||--|| documentChecklists : "書類チェック"
  cases ||--|| subsidyApplications : "申請情報"
  partners ||--o{ partnerOrders : "認定事業者の発注"
  products ||--o{ inventoryMovements : "在庫増減"
  partnerOrders ||--o{ shipments : "受注→出荷(partnerOrderId)"
  shipments ||--|| receipts : "領収書の発行記録"
  cases ||--o{ consentRequests : "伴走支援承諾書の署名依頼／発注の承諾書(kind order・orderConsentToken)"
  quotes }o--o{ consentRequests : "発注の承諾書に焼き込み(quotes[]・quotes.consentToken)"
  consentRequests ||--o{ consentSignedFiles : "署名済みの承諾書のファイル(consentToken・追加だけ・§C28)"
  cases ||--o{ consentSignedFiles : "保存した案件(caseId)"
  cases ||--o{ quotes : "見積もり（版で積む）"
  cases ||--o{ leadTokens : "問い合わせ→見積もり→申込の継続トークン"
  quotes ||--o| shipments : "Web申込で出荷下書きを自動作成(quoteId)"
  locations ||--o{ shipments : "出荷元(originLocationId)"
  shipments ||--o{ bankTxns : "入金明細の取込行(bankTxnId)"
  cases ||--o{ _notifyLog : "通知の二重防止(Functionsのみ)"
  cases {
    int caseNumber
    string officeName
    int status "1-13"
    string source "lp/見積/手動"
    array cardReaders
    int expectedSubsidyAmount
    string inquiryIntent "consult/quote/order"
    string latestQuoteId
    string quoteGroupId "同一法人まとめ見積もり"
    timestamp orderedAt
    string orderedVia "web/staff"
    string assignedUserId "担当営業(メール)"
    string assignedBy "担当を決めた人(メール)"
    timestamp assignedAt "担当を決めた時刻(通知の発火条件)"
    timestamp completedAt "13にした時刻"
    string serviceType "事業種別(正式名・未設定はnull・2026-11-01)"
    map copiedFrom "コピー元{caseId,caseNumber}"
  }
  quotes { string estNo int version string plan array items json amounts string status string createdVia string groupId string pdfPath timestamp validUntil }
  leadTokens { string caseId string email timestamp expiresAt array usedFor }
  locations { string name string prefecture bool active }
  offices { string officeName string corpName string officeCode "事業所番号10桁(2026-11-01)" string postalCode string prefecture string city string addressDetail string address string phone }
  activities { string type string subject timestamp occurredAt string refType string refId string refDate }
  sessions { string sessionDate string summary array photoUrls }
  products { string sku string name int stock int wholesale2_10 }
  purchaseOrders { string poNumber array items int total string status }
  shipments { string soNumber string officeName string status "draft/requested/shipped/invoiced/paid/canceled" string fulfillment "warehouse/direct" array items array payments array refunds string dueDate string dueRule "net14" string receiptNo int creditApplied int overpayUsed array creditFrom string refundStatementNo timestamp requestedAt string requestedBy timestamp shippedAt string trackingNumber bool duplicateWarning timestamp warehouseConfirmedAt string warehouseConfirmedBy string warehouseNote }
  bankTxns { string hash "docId=行のハッシュ" string date int amount string payerNorm string shipmentId timestamp confirmedAt }
  bankConfig { map presets "列の割り当て(docId=presets)" map payerAliases "名義の学習(docId=payerAliases)" }
  _notifyLog { string kind "assign/consent/daily" string status "running/posted/no-webhook/error" timestamp createdAt }
  users { string email string role bool active string chatUserId "Google Chat の数字ID(管理者のみ入力)" }
  partners { string email string partnerName bool active }
  partnerOrders { string partnerEmail array items string status }
  receipts { string receiptNo string issuedAt int amountIncl array items }
```

**入金・未集金・領収書（2026-07-30 追加）**

| 項目 | 仕様 |
|---|---|
| 入金 | `shipments.payments[] = {amount(税込), date, note, recordedBy, recordedAt}` に履歴で積む。**部分入金・分割払い対応**。合計は `paymentAmount` にも同期（旧フィールド互換）。旧形式（`paymentAmount`+`paidAt` の1回きり）は `payList()` が1件の履歴として読み替える |
| ステータス遷移 | 残額>0 → `invoiced` のまま（一部入金）／残額≤0 → `paid` + `paidAt`=最終入金日。入金の取消でも同じ判定で自動的に戻る |
| 支払期限 | `dueDateOf()` = `shipments.dueDate` があれば優先 → `dueRule==='net14'` なら**請求書の発行日＋14日** → 無ければ **請求月（`invoicedAt`、無ければ `shipDate`）の翌月末**。**請求済にした時点で期限を保存し（`dueDate`）、あとから変わらない**。`dueRule:'net14'` は「発送済にする」（`markShipped`／`recordShippedDirect`）で付く（2026-10-20 以降の発送分）。請求書の印字・未集金の表・MANUAL は同じ表現にそろえる（2026-10-21）。`overdueDays()` が超過日数を返す |
| 返金（2026-08-01） | `shipments.refunds[] = {amount, date, method(振込/現金/相殺), note, recordedBy, recordedAt}`。**判定は純入金 `netPaid = 入金合計 − 返金合計`** で行う（`payRemain`・`overpayOf`・チップの「入金済・累計」・受注タブの表示すべて純額）。旧フィールド同期は `paymentAmount`=純額・`refundAmount`=返金合計。過入金の返金で `creditBalanceOf` が0になる（返金分は次回請求へ回らない）。**請求額まで返金すると `paid`→`invoiced` に戻る**（取引取消は出荷削除＝在庫も戻す運用）。入金・返金は履歴を日付順にマージして純入金の推移を表示、どちらも個別に取消可 |
| 入金が複数回 | `payments[]` に追記するだけ（回数の上限なし）。一覧に「入金N回」を表示。二重入金は「満額×2」＝過入金として扱い、①次回請求へ充当 ②返金 のいずれかで解消する |
| 過入金の充当（2026-08-01） | 請求額を超えた入金は返金せず**次回請求へ充当**する。`billableIncl(s) = 税込合計 − creditApplied`（充当後の請求額）／`payRemain = billableIncl − 入金合計`／`overpayOf = 入金合計 − billableIncl`／未充当残高 `creditBalanceOf = overpayOf − overpayUsed`。充当先に `creditApplied`（累計）と `creditFrom[{shipmentId,soNumber,amount,date,appliedBy}]`、充当元に `overpayUsed` を積む。**請求先の同一判定は `billToKey()`**（直送=`partnerEmail`／直接=`company`or`officeName`）、**充当は古い `shipDate` の過入金から FIFO**。充当額は `min(請求先の未充当残高, 残額)` で、引ききれない分は残高として次回に残る。充当で残額0になれば `paid` に遷移。トリガーは①「請求済にする」直後の確認②請求済の行の「過入金を充当」③入金モーダルのボタン。請求書(`renderInvoice`)は税込合計の下に「前回お預かり分の充当 −¥X（充当元SO番号）」＋「今回お支払額」を出し、ヘッダーの大きい金額も充当後の額にする |
| 充当元の明示選択・グループ会社間の充当（2026-08-12） | 充当は `openCreditModal()` → `doApplyCredit()` の2段階になり、**充当元を人が選ぶ**。`creditSourcesFor()`（同一 `billToKey`）は**既定でチェック済み・古い順に残額を埋める金額を自動入力**＝従来と同じ結果になる。新設 `crossCreditSourcesFor()` / `crossCreditBalanceFor()` が**別請求先の未充当過入金**を返し、モーダルに「別請求先」バッジ付きで並ぶが**既定はオフ・金額欄も disabled**。別請求先を含む充当は `confirm()` で必ず明示合意を取る。`creditFrom[]` に `fromBillTo`（充当元の請求先名）と `crossBillTo:true` を追加保存し、請求書は `crossBillTo` があると充当行に「（SO番号／請求先名様 の過入金）」を印字＋見出しを「前回お預かり分の充当」→「お預かり分の充当」に変える。バリデーションは①合計>0 ②合計≤残額 ③各行≤`creditBalanceOf(充当元)`。**「請求済にする」直後の自動サジェストは同一請求先のみ**（`creditBalanceForBillTo>0` が条件・グループ間は自動で提案しない） |
| 未集金の定義 | `status==="invoiced" && 残額>0`（発送済・未請求は「未請求」として別カウント）。請求先ごとに集約して残額・最長超過日数を表示 |
| 領収書の発行記録 | `receipts/{shipmentId}` に `receiptNo`（出荷番号の SH→RCPT 置換・既発行の紙と整合）・`issuedAt`・`amountIncl`・`note`（但し書き）・`items[{usage,name,qty,unitPrice}]`・`usageTotalsIncl{A,B,X}` をスナップショット保存。出荷側に `receiptNo/receiptIssuedAt/receiptIssuedBy/receiptAmountIncl` を書き戻す。**再表示時は保存内容を復元**（同じ領収書を再発行できる・発行日も保存値を使う） |
| 領収金額に実入金を自動反映（2026-08-12） | 領収金額は明細合計の従属値ではなくなった。初期値 = **`min(netPaid, billableIncl)`**（過入金は含めない・一部入金はその額）で、`#rcptAmountInput`（noprint）で上書き可・「実入金に戻す」「明細合計に合わせる」ボタン付き。`#rcptGrand` は**明細合計**、`#rcptTotal` が**領収金額**（旧実装は両方に同じ値を入れていた）。収入印紙欄の5万円判定も領収金額基準。**一部入金なら但し書きの既定を「〜の内金として」に自動変更**。書面には `#rcptAdjNote` を印字し、不足分を「過入金のお預かり分を充当」→残りを「内金（残額¥X）」の順で説明する。帳票側は Firestore を読まずに計算するため `payListOf`/`netPaidOf`/`billableInclOf` を supply-print.js 内に持つ（supply.js とロジック同値・**税込計算 `sub+floor(sub*0.1)` を変えるときは両方直す**）。スナップショットは `amountIncl`=領収金額、`itemsTotalIncl`=明細合計、`netPaid`/`billableIncl`/`isPartial` も保存 |
| 返金明細書（2026-08-12） | 返金の証憑。`/supply-print.html?type=refund&id={shipmentId}` → `renderRefundStatement()`。番号は SH→**RFND** 置換。返金明細（返金日・方法・摘要・金額の全件）＋内訳表（ご請求金額／ご入金額／返金額／差引後のご入金額）。**領収書ではない旨を書面に明記**（当方が支払う側の書面のため印紙は不要）。「発行を記録」で出荷側に `refundStatementNo/refundStatementIssuedAt/refundStatementIssuedBy/refundStatementAmount` を保存（別コレクションは作らない＝返金内容は `refunds[]` が正本）。一覧のボタンは `refundSum(s)>0` のときだけ表示 |
| 催促メール | callable `sendPartnerMail`（`sendSupplierOrder` と同じ SA_MAIL / DWD キーレス / `gmail.send`）。送信成功で `shipments.mailLog[]` に追記、`kind==="dunning"` なら `dunningSentAt`・`dunningCount` も更新。文面の既定は `supply.js` の `DEFAULT_DUNNING_SUBJECT/BODY`、`appConfig/settings.dunningMailSubject/Body` で上書き可 |
| 経理への請求書発行報告（2026-08-11） | 「請求済にする」を押すと**確認ダイアログ**（`invReportModal`）が開き、`経理へ報告する` チェック（**既定ON／既報告済みならOFF／報告先未設定なら不可**）で送信可否を選ぶ。**再発行はチェックを外す**運用。callable `reportInvoiceToAccounting`（`SA_MAIL`）が ①PDFを Storage `invoices/{shipmentId}/{INV番号}.pdf` に保存 ②経理へ**PDF添付メール**（Gmail DWD・`buildRawMessage` の attachments）③経理スペースへ **Chat `cardsV2` 投稿**（PDFリンク＋CRMリンク＋「〇〇さんにもメールを送信しました」）④`shipments` に `accountingReportedAt/By`・`accountingReportCount`・`accountingReportLog[]`・`invoicePdfUrl/invoicePdfPath` を記録。**⚠️ Chat の Incoming Webhook はファイル添付不可**（添付の `media.upload` は**ユーザーOAuth認証のみ**対応でSA・Webhookは不可）→ 添付はメール側、ChatはPDFリンクで代替。PDFリンクは Firebase の **download token 付きURL**（恒久・推測不可・オブジェクトのメタデータ差し替えで失効可）。設定は `appConfig/settings.accountingChatWebhookUrl`（LP通知の `chatWebhookUrl` とは**別スペース**）・`accountingEmail`・`accountingContactName`・`accountingEmailCc`・`invoiceMailSubject/Body`。**メールとChatは片方失敗しても他方は続行**し `warnings[]` で返す（両方失敗のみ例外）。報告漏れ・失敗時は請求済の行の**「経理へ報告」ボタン**で後追い報告できる（ステータスは変えない） |
| 請求書描画の共通化（2026-08-11） | `admin/js/invoice-doc.js`（`po-doc.js` と同じ役割）に `renderInvoiceHtml` / `INVOICE_STYLE` / `invoiceNoOf` / `invoiceTotals` / `billToNameOf` を集約。`supply-print.js` の `renderInvoice` は**これに委譲**、`supply.js` は経理報告のPDF生成に同じ関数を使う（印刷とPDFで見た目がズレない）。**報告する金額は `supply.js` の `billableIncl()` を正とする**（一覧表示とズレないため。`invoiceTotals().payable` と同値） |

| コレクション | 役割 |
|---|---|
| `cases` | 案件（問い合わせ〜完了の中心データ）。2026-11-12〜 承諾書のサイン＝発注: `orderConsentToken`（発注の承諾書 consentRequests のID）・`orderConsentAt`・`orderConsentStale`（受注後に見積もりを直して承諾書の取り直しが要る＝true。取り直すと false）→ §C12 |
| `offices` | 介護事業所マスタ。住所は `prefecture`/`city`/`addressDetail` と、それをつなげた `address`。`officeCode`＝介護保険の事業所番号（10桁・2026-11-01〜 事業所画面の新規登録で入る。それ以前の事業所には無い） |
| `activities` | 対応記録（電話・メール・訪問・メモ・メール送信）。任意の `refType`（"session"＝伴走支援の記録／"onsite"＝当日の確定）・`refId`（sessionId／案件ID）・`refDate`（onsite の訪問日）で元の記録を指す（2026-11-10〜。それ以前の行には無い） |
| `sessions` | 伴走支援セッション（日付・メモ・写真）。新規保存のあと、案件の `status` が `STATUS_ORDER` で受注確定(3)〜8 の手前（3,5,6,7）なら「伴走支援実施済にしますか」と確認し（受注前の 1・2・空は聞かない＝`orderedAt` を付けずに実施済へ進ませない。2026-11-10 次田さん決定）、OK のときだけ `#statusSelect` に change を起こして既存の状態変更を通す（自動では変えない・受注前/失注/対象外/閲覧のみ/編集では聞かない・`admin/js/record-gaps-case.js` の `shouldAskSupportDone`・2026-11-10 点検5） |
| `documentChecklists / subsidyApplications` | 書類チェック・助成金申請情報 |
| `products / inventoryMovements` | 商品マスタ・在庫増減ログ |
| `purchaseOrders / shipments` | 発注（→AB Circle）・出荷（→事業所） |
| `partners / partnerOrders` | 認定事業者の許可リスト・受注 |
| `receipts` | 領収書の発行記録（docId=出荷ID・番号/発行日/金額/明細のスナップショット） |
| `quotes` | 見積もり（2026-09-06〜）。1案件に v1, v2… を積む。`estNo` は案件で引き継ぎ、版だけ上げる。`items[{sku,connector,subsidyQty,extraQty}]` は**品番ベース**、`amounts` は**サーバ計算のみ**（`functions/estimate-pricing.js`＝`js/estimate-pricing.js` と同一内容・`scripts/check-pricing-sync.sh`）。`status`: issued / accepted / superseded。`createdVia`: web（見積もりツール）/ staff（CRM「見積もりを作る」・2026-09-14）。`accessToken` は事業所側の操作（PDF送付・申込）の鍵。`pdfPath/pdfUrl/mailedAt` は PDF 送付済みの印。`groupId/groupIndex/groupSize` は同一法人の複数事業所まとめ見積もり（2026-09-14）。`validUntil`=発行＋30日（期限切れは画面で判定・status は書き換えない） |
| `leadTokens` | 継続トークン（128bit 乱数・30日）。LP問い合わせの応答で発行し `mitsumori.html?t=` で事業所情報を引き継ぐ。`get` のみ公開・`list` はスタッフ・書き込みは Functions のみ |
| `locations` | 保管場所マスタ（2026-09-12）。`products.stockByLocation` と `shipments.originLocationId` が参照 |
| `consentRequests` | 伴走支援承諾書のオンライン署名依頼（v1.1 条文・署名者情報・メールは保存しない）。`mailedAt/mailedTo` は依頼メールを送った印。送信と記録は別に扱い、送信後に記録だけ失敗したら「記録だけやり直す」（メールは再送しない・2026-11-10 点検4）。結線は `admin/js/mail-send-guard.js`、判定は `admin/js/record-gaps-case.js`。送信エラーの code が internal／deadline-exceeded／unavailable／unknown なら「送れたか不明」（次の送信の前に確認）。記録待ちは sessionStorage `kjk.mailRecordPending.{consent\|preGuide}.{caseId}`（宛先・送信日時ISO・承諾書は照合用の印 `reqKey`＝依頼IDの SHA-256 の16進の先頭16文字。依頼IDそのものは入れない。開いたとき未署名の依頼から印を計算して書き込み先を決め、無ければ記録待ちを消す。`crypto.subtle` が無ければ承諾書は sessionStorage に書かない。生の `reqId` 入りの古い形式は読んだ時点で捨てる）。照合は `mail-send-guard.js` の `reconcilePending` に1本化し、モーダルを開いたときと承諾書カードの読み込みの両方で呼ぶ（一致が無ければ記録待ちを消し、カードに1行出す）。「送れたか不明」の印は sessionStorage `kjk.mailUnknown.{kind}.{caseId}`＝"1"（値はこれだけ）。`beforeunload` は送信開始〜記録完了の間。`mailedAt` は送信成功時点の時刻（Date。やり直しでも同じ値）＝`sendCaseEmail` の返事の `sentAt`（サーバー時刻・2026-11-12〜）、無ければ（古い Functions）端末時刻。事前準備のご案内の `cases.preGuideMailedAt/To` も同じ（送付日は同じ時刻の JST 日付）。返事に `recordError` があれば対応記録を画面から足す（記録待ちの `tl`・§C8 ⑩） |
| `consentSignedFiles` | **署名済みの承諾書のファイル（PDF・画像）の記録（2026-12-04・§C28）**。`{consentToken, caseId, path, name, contentType, size, uploadedBy(メール), uploadedByName?, uploadedAt(サーバー時刻)}`。実体は Storage `consents/{consentToken}/signed/{ミリ秒}_{ファイルID}.{拡張子}`。**追加だけ**（rules で update・delete はだれも不可・その他すべての書き込みからも除外）。読むのは登録スタッフ（練習生・倉庫を除く）。URL（download token）は保存しない。`consentRequests` には書かない（だれでも get できるため） |
| `appConfig/settings` | Webhook URL・送信元・振込先・印影などの設定。**2026-10-21〜 読めるのは登録スタッフ・書けるのは管理者だけ**（`match /appConfig/{docId}`）。`settings.js`・`pricing.js`・`simulator.js` はいずれも管理者画面 |
| `bankTxns/{hash}` | 入金明細の取込記録（2026-10-21）。**記録した行だけ**を最小限（日付・金額・正規化名義・出荷）で残し、同じ行の二重取り込みを防ぐ。CSV 全体は保存しない。職員が書く（catch-all のまま） |
| `bankConfig/{presets,payerAliases}` | 銀行CSVの列割り当てプリセットと、名義の学習（2026-10-21）。**appConfig に置かない**（staff が書くため）。職員が書く |
| `_notifyLog/{id}` | 通知の送信記録・二重防止（2026-10-21）。id は `assign_${event.id}`／`consent_${token}`／`daily_YYYY-MM-DD`（JST）。**書くのは Functions（Admin SDK）だけ、読めるのは管理者だけ**。catch-all の読み・書き両方から除外 |
| `users/{email}.chatUserId` | Google Chat のユーザーID（数字5〜30桁）。メンションに使う。管理者が利用者管理で入力（users の書き込みは管理者と本人の onboarding のみ） |
| `_counters` | 案件番号・発注/出荷番号の採番 |

## §C4 シーケンス：問い合わせ → 見積もり → 申し込み（SEQ・2026-09-14 更新）

入口は LP の問い合わせフォームと見積もりツールの2つ。**1事業所＝1案件**を継続トークン（`leadTokens`）とメール＋事業所名の照合で守る。
LP フォームの「ご希望」（まず相談したい／見積書がほしい／正式に申込みたい）で完了画面の導線を変え、`order` は見積もりツールで発行後すぐ申込モーダルを開く。

```mermaid
sequenceDiagram
  participant U as 介護事業所
  participant LP as LP問い合わせフォーム
  participant MT as 見積もりツール(mitsumori.html)
  participant FN as Cloud Functions
  participant DB as Firestore/Storage
  participant CH as Google Chat
  U->>LP: 事業所情報＋ご希望(consult/quote/order)
  LP->>FN: webhookLpInquiry
  FN->>DB: offices/cases(inquiryIntent)/leadTokens
  FN->>CH: 通知（ご希望を明記）
  FN-->>LP: token
  LP-->>U: 完了画面（quote/order は「見積書を作る」を主ボタン・order は &intent=order）
  U->>MT: ?t=token（事業所情報は入力済み）／「同一法人の事業所を追加」
  MT->>FN: webhookMitsumori（1事業所 or offices[]）
  FN->>DB: quotes(v1・estNo採番・groupId)／cases.latestQuoteId
  FN-->>MT: quoteId・quoteToken（複数は quotes[]）
  MT->>FN: sendQuotePdf（html2pdf の base64・複数は pdfs[] を1通に添付）
  FN->>DB: Storage quotes/{caseId}/{estNo}-v{n}.pdf・mailedAt
  U->>MT: この内容で申し込む（お届け先: 各事業所／1か所）
  MT->>FN: acceptQuote（1件 or quotes[]）
  FN->>DB: quotes.accepted／cases.status=3・orderedVia=web／shipments 下書き（事業所ごと）
  FN->>CH: 🛒 お申し込み（1通）
  Note over DB: スタッフは CRM の見積もりカードで版・PDF・変更理由を確認。<br/>電話相談は「見積もりを作る」(staffCreateQuote) で v1 を作り、<br/>見積書は quote-print.html で PDF 化して saveQuotePdf で保存・送付
```

見積もり後の変更は CRM「内容を変更する」（`reviseQuote`）で版を重ね、出荷が下書きのうちは出荷下書きも作り直す。確定後は供給管理の「出荷の修正」（重要な合意事項・2026-09-06）。

## §C5 認証・セキュリティ

- 管理画面: **Googleログイン＋@tadakayo.jp 限定**（Firestoreルールで強制）。組織の Workspace 2段階認証で2要素を担保（M-3）
- 認定事業者ポータル: Googleログイン＋**許可リスト**（partners）。自分の発注のみ閲覧
- メール送信: **ドメイン全体委任（DWD）・キーレス**（鍵を保存せず都度署名）。スコープは `gmail.send` のみ
- AI: **Vertex AI + SA認証**（裸APIキー不使用）
- ログイン: `signInWithPopup`（rule02準拠・redirect不使用）。COOP `same-origin-allow-popups` を admin HTML ヘッダに設定
- 詳細なセキュリティ対応状況・残件計画は `docs/SECURITY_REMEDIATION.md` を参照
- **2026-11-18 の点検（総務省・NCO 依頼への対応）と修正は §C18**（見積書メールの踏み台対策・見積もり画面の XSS・依存部品の更新。App Check の強制は未対応）。**見積書メールの1日の送信数の上限は §C19**

## §C6 デプロイ・運用

| 項目 | 値 |
|---|---|
| Firebaseプロジェクト | `kjk-tadakayo` |
| 公開LP | https://kjk.tadakayo.jp |
| 管理画面 | https://kjk-tadakayo-admin.web.app |
| 認定事業者ポータル | https://kjk-tadakayo-admin.web.app/partner.html |
| リージョン | asia-northeast1（Vertex AI も H-5 で global → asia-northeast1 に変更済） |
| デプロイ | Node20 / `firebase deploy`（rule05: preview channel → 検証 → 本番昇格） |
| Hosting のデプロイ | `node scripts/deploy-hosting.mjs --target admin --channel <名前>` → 検証 → `--live`（REST APIを直接叩く。firebase CLI の認証が279側に入れ替わっても通る）。前後で承認済みドメインの4件を点検し、欠けていれば止める |
| Auth 承認済みドメイン | `node scripts/auth-domains.mjs check` ／ `add <ドメイン> [--yes]` ／ `remove <ドメイン> [--yes]`（これ以外の方法で変えない） |

### Firebase Auth の承認済みドメイン（2026-11-11 追記・事故の再発防止）

> [!WARNING]
> **`authorizedDomains` を `updateMask` で PATCH するときは一覧の丸ごと置き換えになる。必ず GET してから和集合で送る。**
> 2026-11-09 17:13 JST に curl で手書きの配列を PATCH して一覧を空にし、11/9〜11/11 は本番で新しくログインする人全員が `auth/unauthorized-domain` で入れなかった（証拠: Cloud Audit Logs の identitytoolkit `UpdateConfig`）。

- **正常時の4件**（1件でも欠けると、そのアドレスからログインできない）: `kjk-tadakayo.firebaseapp.com`／`kjk-tadakayo.web.app`／`kjk-tadakayo-admin.web.app`／`kjk-tadakayo-admin.firebaseapp.com`
- **変更は `scripts/auth-domains.mjs` だけで行う**。GET → 4件を必ず含む和集合で PATCH → 読み戻して確認。`--yes` が無ければ計画を表示するだけ。`remove` は4件を消せない（別コマンドにしてある）。書く直前に読み直し、計画を立てたあとに一覧が変わっていれば書かずに中止する。足せるのは `kjk-tadakayo*` のアドレス（プレビュー版を含む）・`*.tadakayo.jp`・`localhost` だけ（承認済みドメインはサブドメインにも効くので、`web.app` のような広い名前を入れると他人のサイトまで承認してしまう）
- **デプロイ時の点検**: `deploy-hosting.mjs` は `--channel`／`--live` の前後で4件を点検する。前で欠けていればデプロイせず終了コード1、後で欠けていれば終了コード3。**自動では直さない**（本番の設定変更なので、知らせて人が判断する）
- **プレビュー版でログインする手順**: `deploy-hosting.mjs --channel <名前>` → 終了時に表示される `node scripts/auth-domains.mjs add <アドレス>` を次田さんの指示のうえで `--yes` 付きで実行 → 使い終わったら `remove`
- firebase CLI の `hosting:channel:deploy` はチャンネルのアドレスを自動で足す（足すだけで、一覧が壊れていても直さない）
- テスト: `node scripts/test-auth-domains.mjs`（計算部分のみ・ネットワーク無し）
- **なぜ人の目で見つからないか**: 承認済みドメインはログインする瞬間（`signInWithPopup` が Google の画面を開くとき）にしか確かめられない。ログイン済みの人はトークンの自動更新だけで使い続けられ、そこでは承認済みドメインを見ない。壊れても困るのは新しくログインする人だけ
- **毎朝の自動点検** `dailyAuthDomainCheck`（8:00 JST・`fn-batch-sa`・判定と文面は `functions/auth-domain-watch.js`）: config を読み、4件が欠けていれば Chat（`pmChatWebhookUrl`、空なら CRM の投稿先）に知らせる。正常なら知らせない。読めなかったときも知らせる。書き込みはしない。要権限: `fn-batch-sa` に `roles/firebaseauth.viewer`
- **ログイン失敗の表示** `admin/js/login-errors.js`: Firebase のエラーコードごとに日本語の説明を出す（管理画面は連絡先「管理者（次田）」、認定事業者ポータルは「タダカヨの担当者」）。システム側の問題（`auth/unauthorized-domain` 等）は「あなたの操作の問題ではありません」と伝え、問い合わせ用にコードを添える。英語の生メッセージは出さない

> [!INFO]
> Webhook URL・メール送信元・振込先・印影などは「設定」画面（`appConfig/settings`）から変更でき、コード変更・再デプロイは不要（最大60秒で反映）。

### Cloud Functions のデプロイ（2026-09-01 追記・ハマりどころ）

**`FUNCTIONS_DISCOVERY_TIMEOUT=180` を付けないと必ず失敗する。**

```bash
FUNCTIONS_DISCOVERY_TIMEOUT=180 firebase deploy --only "functions:sendPartnerMail" --project kjk-tadakayo
```

このリポジトリは Google Drive（CloudStorage）上にあり、`functions/node_modules` の読み込みが遅い。
`require("./index.js")` の実測が **58秒**で、firebase CLI の既定タイムアウト10秒を大きく超える。
付けないと `Error: User code failed to load. Cannot determine backend specification. Timeout after 10000.` で落ちる。
これはコードの不具合ではないので、この文言が出たらまずタイムアウトを疑うこと。

なお rule05 のとおり **`--only functions` 単独は禁止**。必ず `functions:関数名` で列挙する。

## §C7 出荷の状態遷移と在庫（2026-10-21・出荷の二段階化 案B）

正本は純粋関数 `admin/js/ship-flow.js`（ESM・firebase 非依存・`scripts/test-ship-flow.mjs`）。画面（supply.js・case-detail.js・dashboard.js）は判定を自前に持たない。Functions は CommonJS で require できないため `NOTIFY_STATUSES` を `functions/index.js` に複製し、**両方に相互参照のコメント**がある（変えるときは両方）。

```mermaid
stateDiagram-v2
  [*] --> draft: Web申込・直送発注・受注から作成
  [*] --> requested: 新規「登録して出荷を依頼する」
  draft --> requested: 出荷を依頼する（出荷指示を Chat 投稿・在庫は動かさない）
  draft --> shipped: すでに発送済（記録のみ・在庫を引く・指示は送らない）
  requested --> shipped: 発送済にする（tx で在庫を引く・不足なら止める・dueRule=net14）
  requested --> draft: 依頼を取り消す（shipNotified* を消す・在庫は動かさない）
  shipped --> invoiced: 請求済にする（発行日・dueDate 保存）
  invoiced --> paid: 入金（残額0）
  paid --> invoiced: 入金の取消
  draft --> canceled
  requested --> canceled: 在庫は戻さない（センターへ連絡）
  shipped --> canceled: 在庫を戻す
  invoiced --> canceled: 在庫を戻す
  canceled --> [*]
  note right of requested
    出荷指示は投稿済み。削除不可
    （取り消してから）
  end note
```

| 遷移 | 在庫 | Chat（出荷指示） | 記録するフィールド |
|---|---|---|---|
| draft →（依頼）→ requested | 動かさない（不足は警告のみ） | **投稿する**（`notifyShipment`） | `requestedBy/ByEmail/At`・`shipDate`＝希望出荷日・出荷元（必須）・`letterPackType` |
| requested →（発送済）→ shipped | **引く**（tx で状態と在庫を再確認・不足なら止める） | 投稿しない | `shippedBy/ByEmail/At`・`confirmedAt`・`shipDate`＝発送日・`trackingNumber`（任意）・`dueRule:'net14'` |
| draft →（記録のみ）→ shipped | 引く | 投稿しない（`shipNotifyStatus:"skipped"`） | 上と同じ |
| requested →（取り消す）→ draft | 動かさない | 投稿しない（**取消の連絡は人**） | `requestRevertedAt/By`。**`shipNotifiedAt/Status/LockAt` を消す**（消さないと再依頼で投稿されない・`notifyShipment` が `shipNotifiedAt` で二重投稿を止めるため） |
| requested → canceled | **戻さない** | なし | 画面が「出荷指示は投稿済み。センターへ取り消しの連絡を」と表示 |
| shipped/invoiced → canceled | 戻す | ― | 従来どおり |

**在庫を引いたかの判定は `stockDeducted(s)`**（状態が shipped/invoiced/paid **かつ** `fulfillment≠direct`）に一本化した。**在庫を戻す（`deleteShipment`・キャンセルの `cancelShipUsesStock`）・数量変更の差分を動かす（`saveShipEdit`・`qtyDelta`）のはこれが真のときだけ**。「発送元の欄」と「自社在庫から発送のバッジ」は `usesWarehouse` のまま（在庫を引くかとは別の問い）。

**直した既存バグ3件（設計 §1・2026-10-21）**: ①下書きを削除すると、引いていない在庫が戻っていた（水増し）②下書きの数量を直すと在庫が動き、確定でもう一度全量を引いていた（二重引き落とし）③「発送済にする」の同時押しで二重に引かれた（`confirmDraftShipment` が tx でなかった。`markShipped` は tx で `requested` を再確認）。**過去の削除で在庫が水増しされていないか**は、`inventoryMovements` の `shipment_canceled` のうち対応する引き落としが無い soNumber を数えれば分かる（調べるだけ・実装後に1回）。

**デプロイ順: Functions（`requested` を許可）→ Hosting。** 逆だと依頼時に `failed-precondition`。見積もりの改版（`reviseQuote`）は `requested` の出荷を止めたまま「依頼を取り消してから」と案内する（出荷指示を投稿済みのため）。

**重複警告・在庫の目安**: `admin/js/ship-dup.js` の `findDuplicateDrafts`（案件ごとに draft/requested が2件以上・残す候補は `cases.shipmentId`）と `stockAdvice(items, products, locations)`。「こちらを残す」は同じ案件のほかの出荷を、既存のキャンセルの画面で理由「重複登録」にして1件ずつキャンセルする（**削除ではない**）。判定は `supply-rules.js`（`stockAdviceShown`）・`screen-rules.js`（`caseDuplicateBanner`・`preShipCountAfterMerge`）。

**記録のずれの点検対応（2026-11-10・設計書 `06_介護情報基盤事業/docs/CRM改善_設計書_20261110.md` §3・ブランチ `fix/record-gaps-billing`）**: 判定は `admin/js/record-gaps.js`（純関数・`scripts/test-record-gaps.mjs`）。functions/・firestore.rules は不変。
- 点検3: 請求書・領収証（supply-print.js）・催促（supply.js `sendDunning`）のメール送信成功後に、画面から `activities` へ1件（`type:"gmail_sent"`・件名「メール送信: …」・本文「宛先: …」＝ sendCaseEmail と同じ書式。`caseId` の無い出荷は書かない）。記録だけ失敗したら `mailRecordFailedText`（「送信済み・記録だけ失敗・もう一度送らない」）を出し、送信失敗の catch に落とさない。記録のあと sendCaseEmail と同じく `cases/{caseId}` の `updatedAt` だけを更新（失敗は無視。規則は catch-all の `isEditor()`）。期限超過の請求済の行は催促ボタンに日付が出るので、催促の行は出さない（`mailSentNotesOf(s,{dunningOnButton})`）。出荷一覧の「…をメール送付済み」「催促メール送信済み」は状態を問わず出す（`mailSentNotesOf`）
- 点検11: 領収証ページの `#rcptSaveInfo` に「領収証 送付済み・記録待ち（日付 に 宛先 へ送付）」（`receiptSaveInfoOf`＝ ship-flow.js `mailedPendingOf` と同じ条件）。一覧・案件詳細は #58 の `mailedPendingNotes` で既に出ていた
- 点検12: 下書き・依頼済・発送済で `payments` があれば出荷一覧の行に「入金済 ¥…（請求前に記録…）」（`prepaidNoteOf`・`netPaidOf`。キャンセル済み・差引0円以下は出さない）。表示だけで入金・消込・状態の処理は不変
- 点検8: 見積もりカード（quote-admin.js）の各版に `noticeMailedAt/To`（ご案内メール）・`mailedAt/To`（見積書PDF）・未送付の `mailError` を表示（`quoteMailNotesOf`）
- 点検10: 案件詳細のステータス変更・カンバンで 3（受注確定）以外 → 3 のとき、`orderedAt` が無ければ `serverTimestamp()` を入れる（`orderedAtFillNeeded`・上書きしない・既存データの一括補正なし）。案件一覧の絞り込み「見積もり発行済（未申込）」（`cases.js:175` の `latestQuoteId && !orderedAt`）から外れる。画面の `orderedAt` の利用はこの絞り込みだけ（月ごとの受注の集計のコードは無い）
- 点検7: 練習の代役（practice-stubs.js）を本番にそろえた: 受注確定の下書きの品名を functions の `PRODUCT_NAMES`/`CONNECTION_LABELS` と同じに／倉庫の発送済・受け渡し済で対応記録を書かない（本物も書かない）／`partnerOrderId` のある出荷を倉庫で発送済にしたら受注も `shipped`（本物の `warehouseComplete` と同じ）
- 点検9（保留）: 出荷をキャンセルしても `partnerOrders.status` が `shipped`／`confirmed` のまま。`shipped` のままだと受注一覧に「出荷へ」が出ず出し直せない。戻し先（`confirmed`／`received`／`canceled`）が状態遷移から一意に決まらないため、次田さんの判断待ち

## §C8 通知・受注確定・認可（Functions・2026-10-21）

| 関数 | 種別 | 役割 | 要点 |
|---|---|---|---|
| `onCaseAssigned` | Firestore トリガー（`onDocumentUpdated cases/{id}`） | 担当決定を本人へ Chat 通知 | 発火は `Flow.shouldNotifyAssign`（担当が変わった・空でない・archived/統合元でない・`assignedAt` が変わった）。二重防止 `_notifyLog/assign_${event.id}`（再配信でも1回）。**cases には書かない**（自分を呼び直すループを作らない）。メンションは `users/{email}.chatUserId`（数字のみ `<users/ID>`、無ければ「名前さん」）。自分で自分を担当にしたときはメンションなし。統合（`mergeInto`）の担当書き換えは `assignedBy` を書かず通知しない |
| `onConsentSigned` | Firestore トリガー（`consentRequests/{token}`） | 承諾書のオンライン署名完了を通知 | `Flow.shouldNotifyConsent`（pending→signed・`method==="web"`・caseId あり。紙の記録＝新規作成は対象外）。案件の活動に記録し、Chat（CRM通知）へ担当を @メンション。**確認者名は載せない**。二重防止 `_notifyLog/consent_${token}` |
| `dailyFollowup` | スケジュール（毎朝9時 JST） | 日次まとめ | 全体1通＋担当ごとに1通（`planDailyPosts`）。期限は `settings.subsidyDeadline`（以前は 2027-03-12 固定）。archived は全項目で除外。二重実行防止 `_notifyLog/daily_YYYY-MM-DD`。投稿の間に1.1秒。途中の例外は下の「レビュー指摘の修正」⑧ |
| `previewDailyFollowup` | Callable（admin） | 日次まとめのプレビュー | 投稿せず `{overall, assignees}` の本文を返す。settings 画面のボタン |
| `staffAcceptQuote` | Callable（editor） | 電話・メール・FAX で受けた申込を受注確定 | `acceptQuoteTransaction` を `actor`（web/staff）で共用。スタッフ経路はトークン確認なし。拒否条件は `accept-rules.js` の `checkStaffAccept`（受理済み・旧版・期限切れ〔**受付日**で比較〕・受付日が未来・申込者名なし・キャンセル以外の出荷あり。**失注/完了は拒否しない**＝下の「レビュー指摘の修正」） |
| `requireStaff(request,{allow})` | 共通認可 | users に登録・active・role を確認 | `Flow.roleAllows`。editor＝reviseQuote・resendQuoteMail・staffCreateQuote・saveQuotePdf・sendCaseEmail・sendSupplierOrder・sendPartnerMail・reportInvoiceToAccounting・aiAssist・staffAcceptQuote、admin＝testChatNotify・collectAnalyticsNow・previewDailyFollowup。`notifyShipment` は既に同等の判定 |

**受注確定の共通処理（Web・スタッフ）**: tx の中で案件の出荷を取得し、**生きている draft/requested があれば新しく作らず使い直す**（`planWebShipment`）。発送済以降だけがあるとき、Web は作成を続けつつ出荷に `duplicateWarning:true`・`duplicateOf`（Chat に注記）、スタッフは拒否。案件の状態は **1・2 のときだけ 3 にする**（5〜12 は据え置き。4・13 は再申込として 3 に戻す＝下の④。以前は無条件で 3 に戻していた）。スタッフ経路の書き込み: `cases.orderedVia:"staff"`・`orderedAt`＝受付日・`orderConfirmedAt/By`、`quotes.acceptedVia:"staff"`・`acceptedChannel`・`acceptedReceivedDate`・`acceptedByStaff`・`agreedName`、**`agreedPolicy:null`（同意を偽装しない）**。~~`createOrUpdateMitsumoriQuote` は accepted の版があるとき `shipmentId` を引き継ぐ~~ → **廃止**（下の③）。

**共有コード**: `functions/first-contact.mjs` は `admin/js/first-contact.js` の**バイト単位で同じコピー**（Functions は CommonJS で ESM の admin 側を require できないため）。`scripts/check-shared-sync.sh`（`cmp`）で一致を検査する（`check-pricing-sync.sh` と同じ方式）。違ったら正本（admin 側）から `cp` する。`functions/notify-text.mjs`（純粋 ESM）は `index.js` から `import()` で遅延ロード。定数（TERMINAL・ENGAGED など）は `admin/js/constants.js` とコピーせず、テストで一致を確かめる。**通知本文に入れてよいのは案件番号・地域・事業所名・状態・日数まで**（利用者の情報・事業所の連絡先・確認者名は入れない）。

**firestore.rules（2026-10-21）**: ①`appConfig` を `allow read: isRegistered()`・`allow write: isAdmin()` に（以前は catch-all の `isEditor()` で staff も書けた）②`_notifyLog` は read=管理者・write=誰も（Functions のみ）③catch-all の除外に `appConfig`・`_notifyLog` を追加し、**`_notifyLog` は catch-all の read からも除外**（個別 match の「管理者だけ」を素通りさせない）④`bankTxns`・`bankConfig` は職員が書くので除外しない。

**デプロイ前の確認（トリガー）**: ①`region` を Firestore DB のロケーションに合わせる（`gcloud firestore databases describe --project kjk-tadakayo` の `locationId`。コードは `asia-northeast1`）②実行 SA（`SA_BATCH`＝fn-batch-sa）に `roles/eventarc.eventReceiver`、初回は Eventarc／Pub/Sub のサービスエージェント権限 ③`requireStaff` を呼ぶ関数の SA に Firestore 読み取り権限（`fn-ai-sa` は `aiplatform.user` のみだったので追加が必要）。**PM の投稿先**（`pmChatWebhookUrl`）は、点検（`dailyAuthDomainCheck`）と見積書メールの送信数上限の警報が使う（空なら CRM 通知）。**2026-11-22 投稿先に `reception`（受付通知・`receptionChatWebhookUrl`）と `daily`（今日の対応・`dailyChatWebhookUrl`）を追加**（判定 `functions/webhook-route.js`。空欄なら crm へ回す・停止なら投稿しない）。受付系の通知（LP問い合わせ・申込・発注・受注確定・担当決定・承諾書署名）は reception、`dailyFollowup` は daily。**2026-11-30 受注後（ご発注・受注確定・承諾書署名）は新設の `order`（受注後の業務通知）へ移した → §C24。**

**レビュー指摘の修正（2026-10-21 夕・Functions 側）**
- ① **Web 申込で既存の出荷を使い直すとき**、新規作成と同じ「申込の項目」を書き直す: 届け先（`company`・`officeName`・`postal`・`address`・`contactName`・`phone`）・`items`・`subsidyCategory`・`subsidyQty`・`preferredDate`・`payMethod`・`orderNote`・`quoteId`・`estNo`・`caseNumber`。組み立ては `Flow.shipmentFieldsFromAccept`（新規作成も同じ関数）。**状態・`soNumber`・出荷元（`shipType`・partner・`shippingMethod` 等）・`shipDate`・`createdAt/By` は書き換えない**（スタッフが進めた段取りを申込で巻き戻さない）。使い直した出荷が requested なら Chat に「センターへ連絡」を注記（従来どおり）。
- ② `reviseQuote` が下書きの出荷を更新するときも `subsidyCategory`・`subsidyQty`（`Flow.subsidyQtyFromItems`）を更新する。
- ③ **新しい版への `shipmentId`/`shipmentNo` の引き継ぎ（`inheritShipmentRef`）を廃止**。申込時に案件の出荷を使い直す（`planWebShipment`）ので不要で、残すと未申込の版で `reviseQuote` したときに申込済みの出荷の下書きが上書きされた。
- ④ **失注(4)・完了(13)の案件への申込は拒否しない**。Web・スタッフとも受け付けて案件を **3 に戻し**、`cases.reopenedFrom`（4/13）・`reopenedAt` を記録、活動の件名に「再申込で再開（失注から／完了から）」（`Flow.reopenLabel`）、Chat に 🔁 の注記。`lostReason`・`completedAt` は消さない（経緯として残す）。`checkStaffAccept` の `case_lost`/`case_done` は削除。5〜12 は従来どおり据え置き。
- ⑤ **スタッフ経路の `orderedAt` は、案件にすでにあれば上書きしない**（Web と同じ・`Flow.staffOrderedAtMs`）。無ければ受付日（JST 0時）。
- ⑥ `staffAcceptQuote` の確認メールの宛先は **案件の `contactEmail` → 見積もりの `contactEmail`** の順（`Flow.acceptMailTo`）。戻り値に必ず `mailed`（真偽）・`mailError`（文字列 or null。送る指定なのに宛先が無いときも理由を入れる）。
- ⑦ グループの事前確認（`checkAcceptGroup`）: 1件だけ（`groupQuoteIds` が空）はグループでなくても通す。`groupQuoteIds` があるのに対象に `groupId` が無ければ「この見積もりはグループ（同じ法人の一括見積もり）ではありません。…1件ずつ受注確定にしてください」で拒否。
- ⑧ **日次まとめの途中の例外**: `_notifyLog/daily_日付` を作ったあとに組み立て・投稿先の取得・記録の更新で例外が出たら、**1件も投稿していなければ記録を削除**（次の再実行で投稿できる）、**1件以上投稿済みなら `status:"partial"`・`error`・`posted` を記録**（消すと二重投稿になる）。判定は `Flow.dailyFailureAction`、例外は `console.error`。
- ⑨ `requireStaff` で `users` の読み取りが失敗したら（実行 SA に Firestore 読み取り権限が無い等）、`HttpsError("internal","権限の確認に失敗しました（サービスアカウントの Firestore 読み取り権限を確認）")` に変換して返す（元の例外は `console.error`）。**デプロイ手順: `fn-ai-sa` に `roles/datastore.viewer` 以上を付与**（`aiAssist` が `requireStaff` を呼ぶため。`index.js` の `SA_AI` の横にコマンドを記載）。
- テスト: `test-functions-wiring.mjs`（15件）・`test-accept-rules.mjs`（9件）に上記の判定と `index.js` の結線（静的検査）を追加。
- ⑩ **`sendCaseEmail` の返事（2026-11-12・点検4 の根本対応）**: 進め方は `functions/case-mail.js` の `runCaseMail({prepare, post, record, touch})`。送る前（設定・トークン・本文の組み立て）の失敗と Gmail の 400・401・403・404・429 → `failed-precondition`（送っていない）。Gmail のほかの 4xx（408・499 など途中の機器）・5xx・`fetch` の例外 → `internal`（送れたか不明）。対応記録・更新日時の書き込みは15秒で打ち切り（`withTimeout`・関数の60秒のタイムアウトに届かせない）。送れたら `sentAt`（サーバー時刻 ISO）を決め、以後は投げない: 応答の JSON が読めなければ `id:""`、対応記録（`activities` の `gmail_sent`）の失敗は `recordError`（短い理由・120字まで）、`cases.updatedAt` の失敗はログだけ。返事は `{ ok:true, sent:true, id, sentAt, recordError? }`。画面は `record-gaps-case.js` の `sendResultOf` で読み（古い `{ok,id}` は「sentAt・recordError なし」）、`recordError` なら `caseMailActivityOf` の形で対応記録を画面から足す（`case-detail.js` の `logCaseMailActivity`・`occurredAt` は `sentAt`）。承諾書・事前案内は `mail-send-guard.js` の記録待ちに `tl` を付けてやり直しで二重に足さない。`tl` のまま承諾書の依頼が署名済み・取り消しになり照合が外れたら、`reconcilePending(…, logActivity)` が消す前に対応記録を足し、足せなければ記録待ちを残す（`tl_kept`・不明の印なし・やり直しは対応記録だけで `mailedAt` は書かない・カードに「記録だけやり直す」）。テスト `test-case-mail.mjs`（偽の送信・Gmail を呼ばない）
- **同じ形（送信後の記録の失敗が送信失敗と同じエラーになる／送信済みなのに mailError を書く）のほかの関数（2026-11-12 時点・今回は直していない）**: `resendQuoteMail`（見積書の再送。送信後の `quotes.mailedAt`・対応記録・`cases` の失敗で `internal`）／`sendSupplierOrder`（発注書。送信後の `purchaseOrders` の更新失敗で `internal`）／`sendPartnerMail`（請求書・領収証・催促。送信後の `shipments` の更新失敗で `internal`＝入金・請求なので触らない）／`saveQuotePdf`（送信後の `quotes` 更新・対応記録の失敗を `mailError` として書く）／`staffAcceptQuote`・`reviseQuote`・`staffCreateQuote`（`mailed=true` のあと対応記録の失敗を同じ catch で拾う。`staffAcceptQuote` は `mailError` を返す）／`sendQuotePdf`（Webhook・同じく `mailError` が立つ）

## §C9 入金明細（銀行CSV）の取り込み（2026-10-21）

- 純粋関数 `admin/js/bank-match.js`: `decodeBankFile`（UTF-8→だめなら Shift_JIS）・`mapRows`（列割り当て・日付4形式・金額の記号除去・出金は捨てる）・`normalizePayer`（NFKC・小書きカナ・空白）・`extractCode`（振込人コード＝出荷番号の末尾4桁）・`rowHash`・`buildCandidates`（コード一致+50・金額一致+40・名義の学習一致+30、理由つき）・`autoSelect`。
- **`autoSelect` は「コードと金額の両方が一致する候補が1件だけで、出荷側も1対1」のときだけ**選択状態にする。それ以外は人が選ぶまで記録しない（**確定は必ず人**）。
- 画面 `admin/js/bank-import.js`＋`supply.html` の `bankModal`: ファイル → 先頭5行で列割り当て（プリセットは `bankConfig/presets`）→ 照合表 → 「選んだ n件を入金として記録」。確定は出荷ごとに tx で残額を計算し直し、`payments[]` に `{amount, date, note:"銀行明細取込", recordedBy, recordedAt, source:"bank_csv", bankTxnId}`、`bankTxns/{hash}` に最小限を残す。**同じ行は二度取り込めない**（既存 hash は「取込済み」）。名義の学習は `bankConfig/payerAliases`。
- 1回の振込で複数の請求を払った場合は v1 では対象外（手で記録）。銀行ごとの CSV 形式は未確定（次田さんから実ファイルを預かるまでは列割り当て画面で対応・設計 §9-12）。

## §C10 テスト一覧（2026-10-21 追加分）

いずれも `node scripts/<ファイル>` で実行（Firebase に接続しない純粋関数のテスト。ルールのみエミュレーター）。

| ファイル | 対象 |
|---|---|
| `test-ship-flow.mjs` | 状態×出荷元の18通り・遷移表・ボタン・`stockDeducted`・`qtyDelta`・再送判定 |
| `test-notify-text.mjs` | 分類の境界・文面（**連絡先や確認者名が含まれないこと**）・`constants.js` との定数一致 |
| `test-accept-rules.mjs` | `checkStaffAccept` の拒否条件（期限は受付日で比較） |
| `test-case-complete-check.mjs` | 完了(13)の警告8種の判定 |
| `test-ship-dup.mjs` | 重複の検出・残す候補・在庫の目安 |
| `test-bank-match.mjs` | 正規化・日付4形式・Shift_JIS・1対1のときだけ自動選択 |
| `test-functions-wiring.mjs` | `accept-flow.js`（認可・受注確定・通知の発火条件・日次の投稿計画）と `index.js` の結線 |
| `test-screen-wiring.mjs` | 画面側の判定（完了の警告・重複の帯・統合の確認・受注確定の入力） |
| `test-supply-wiring.mjs` | 供給管理の画面ルール（重複・在庫の目安・入金取り込み） |
| `test-tooltip.mjs` | ボタンの説明の吹き出し（`admin/js/tooltip.js`・2026-11-12）: 位置の計算・長押しの判定・aria-describedby の付け替え ／ 案件詳細の画面のボタン（HTML と、後から描く JS）に `data-tip` が付いているか・title を使っていないか |
| `test-rules-appconfig.mjs` | **エミュレーター**: staff・viewer は `appConfig` を書けない／admin は書ける／`_notifyLog` は誰も書けない |
| `scripts/check-shared-sync.sh` | `first-contact.js` と `first-contact.mjs` の一致 |
| 既存の回帰 | `test-first-contact.mjs`・`test-assignee-filter.mjs`・`test-rules-catchall.mjs` ほか |

**ハマりポイント（2026-10-21）**
- Firestore ルールは「どれか1つの match が許せば通る」。個別 match で「管理者だけ」と決めても、catch-all が許せば素通りする。**catch-all の除外に入れ忘れない**（read も）。
- 取り消し（requested→draft）で `shipNotified*` を消し忘れると、再依頼で出荷指示が投稿されない。
- Firestore トリガーの `region` が DB のロケーションと違うとデプロイで失敗する。
- 出荷指示の `NOTIFY_STATUSES` を片方だけ変えると、画面は依頼できるのに Function が止める（`failed-precondition`）。
- `functions/first-contact.mjs` を直接直すと次の同期で消える。正本は admin 側。
- 日次まとめの祝日表（`JP_HOLIDAYS`）が 2027 年までしか無い。`holidaysCover` が false のときは更新が要る（未登録の年は祝日が平日扱いになり初期連絡の超過が早く出る）。

## §C11 事業種別（cases.serviceType）と「1事業＝1案件」（2026-11-01・第1弾）

**背景**: 助成金は「事業所番号＋サービス種別（1事業）」ごとに申請する。福祉用具の貸与と販売の両方を行う事業所は2事業分になるが、
1案件に申込み1つしか持てず、2事業目の出荷・請求・入金・領収証が進められなかった（藤田博之さん 10/27）。
**決定（次田さん 11/01）**: 1事業（事業種別）＝1案件。選択肢は介護保険のサービスの種類の正式名。第1弾は CRM の中（スタッフの画面）だけ。
お客様の画面（LP の問い合わせ・mitsumori.html・index.html）は第2弾。

| 項目 | 仕様 |
|---|---|
| 選択肢の正本 | `admin/js/service-types.js`（import なし・純粋関数）。`SERVICE_TYPES[{name, plan}]` の順で画面に出す。Functions で使うときは first-contact と同じく `.mjs` のコピー＋`check-shared-sync.sh`（第1弾では未使用のためコピーなし） |
| `cases.serviceType` | 文字列（正式名）。未設定は `null`／項目なし＝画面は「未設定」。**既存データの一括変換はしない** |
| プランの目安 | 各種別に `plan`（houmon／kyojyu／other＝`estimate-pricing.js` の `PLANS` のキー）。案件詳細に「プランの目安：〇〇」と出すだけで、`subsidyCategory` などを**自動で書き換えない**。根拠は index.html の助成上限額の表と `docs/料金シミュレーション_新案_認定事業所向け.md` の区分①②③（ソースのコメントに記載）。資料に無い **介護予防支援は居宅介護支援に読み替えて houmon（推定）**。**総合事業（訪問型・通所型）は分からないので `plan: null`＝目安を出さない**（レビュー P3）。住宅改修は選択肢に入れていない（要確認） |
| 案件詳細での変更 | `serviceTypeSelect`。保存＋対応記録「事業種別変更 → X／変更前: Y」（担当営業と同じ作法） |
| 表示 | 案件一覧（事業所名の下）・カンバン・事業所画面の案件の並び・重複候補の一覧にバッジ（`.badge-svc`、未設定は `.badge-svc-none`）。案件一覧の CSV は最後の列に「事業種別」 |
| 新規案件 | 案件一覧の「新規案件」で任意に選べる（未設定でも作れる） |
| コピーして別の事業種別で作る | 案件詳細のボタン（閲覧のみ・対象外の案件には出さない）。`case-copy.js` の `buildCopiedCase` が項目を組み立てる。コピー＝officeId・事業所名・法人名・担当者・メール・電話・紹介元・担当営業。**コピーしない**＝見積・出荷・請求・入金・活動・書類・訪問予定・補助区分。`status` は **2 確認中**（1 だと案件一覧の「初期連絡の超過」に数えられるため）。`source: manual`・`copiedFrom{caseId,caseNumber}`。番号は `_counters/cases` を `runTransaction` で払い出し、**新案件と対応記録2件（元:「コピーして #N を作成（事業種別: …）」／新:「#元 からコピー」）を同じトランザクションで書く**。**コピー元が未設定なら、コピー元の事業種別も選ばせ（必須）、同じトランザクションでコピー元に `serviceType` と対応記録「事業種別変更 → X」を書く**（コピー元はトランザクション内で読み直す）。コピー元とコピー先が同じ種別なら止める（レビュー P1） |
| 重複の候補 | 同じ事業所の別事業はメール・電話・事業所名が同じになるため、**`serviceType` が両方入っていて違う組と、コピーでつながった組（どちらかの `copiedFrom.caseId` が相手）は重複にしない**（`isDupExcludedPair`＝`differentServiceTypes`＋`isCopyPair`。`computeDuplicateGroups`＝案件一覧の重複チェック／案件詳細の重複候補）。片方が未設定でコピーの関係もなければ従来どおり候補に出る。`computeDuplicateGroups` は union-find なので、**未設定の第三の案件を介して3件が1グループになることはある**（その第三の案件は本当に重複の可能性があるため。「重複ではない」と確定すれば消える）。案件の統合（`MERGE_FIELDS`）に事業種別を追加＝食い違えば残す方を選ぶ |
| 帳票 | 請求書（`invoice-doc.js` の `renderInvoiceHtml` に `opts.serviceType`）・領収証（`supply-print.js`）に「事業種別: X」。出荷の `caseId` から案件を読む（担当営業と同じ読み込み `caseInfoOf`）。**未設定なら行を出さない**＝従来の見た目。経理報告の請求書PDF（`supply.js` の3か所）も担当営業と同じく案件から `serviceType` を取って渡す＝印刷画面と同じ見た目（レビュー P2）。金額計算（`invoiceTotals` など）は触らない |
| 事業所の新規登録 | 事業所画面の「事業所を登録」と、「…」メニューの「この事業所の情報で新しい事業所を作る」（同じ入力画面。コピーは法人名・郵便番号・住所・電話を引き継ぎ、事業所名を直してもらう・事業所番号は空）。項目は `corpName/officeName/officeCode/postalCode/prefecture/city/addressDetail/phone`＋`address`（3つをつなげる）。`buildNewOffice` で検証（事業所名必須・事業所番号10桁・郵便番号7桁・200字まで）。書き込みは **`admin/js/office-create.js` の addDoc（追加だけ）**。`offices.js` は「既存の事業所の書き換えは Callable だけ」を保つ（`test-office-ui.mjs`）。同じ名前・同じ事業所番号があれば確認を出す（止めない）。閲覧のみには出さない。郵便番号のハイフン類似文字（ー −  ‐ – など）は半角ハイフンにそろえる。事業所の一覧の事業所名の下に「事業所番号」を出し、検索でも引ける |
| ルール | cases／offices は catch-all（`isEditor`）で、項目の列挙による制限が無いので**変更なし** |
| テスト | `node scripts/test-service-types.mjs`（選択肢・目安・コピーの項目・事業所の組み立て・重複の除外・画面の結線の静的検査） |

**既知の制約（第2弾で対応）**
- **事業所番号（`officeCode`）の修正は画面からできない。** 編集は Callable `updateOffice` の `EDITABLE_FIELDS`（Functions 側）を通るため、第1弾では Functions を出さずに済ませる。直すときは事業所の統合（残す側に正しい番号の事業所を選ぶ）か、Firestore で直接直す。
- **`findActiveCase`（Functions）は事業種別を見ない。** コピーで同じ事業所・同じメールの案件が2件になったあと、同じメールの再問い合わせ・見積もりが**新しいコピーの方に付くことがある**。第2弾で LP・見積もりツールから事業種別を受け取って解消する。

本番に出すときに要るもの: **hosting（admin）だけ**。rules・Functions の変更なし。

## §C12 見積もり必須・承諾書のサイン＝発注（2026-11-12・第1段・スイッチはオフ）

設計: `06_介護情報基盤事業/docs/改善1_承諾書で発注_設計書_20261112.md`／決定: `CRM改善2_計画_20261112.md` §2.1（発1〜発6・移行）。
**スイッチ `appConfig/settings.orderByConsent`（真偽・既定オフ）**。オフのあいだは関数・画面とも従来どおり（`scripts/test-order-consent.mjs`・`test-order-consent-emu.mjs` の A で確認）。オンにするのは法人として条文 v1.2・利用規約の追記を決めたあと（発4）。入れた日は `orderByConsentFrom`（"YYYY-MM-DD"）に書く想定（コードは読まない・記録用）。

**第1段の範囲**: サーバーの核（`acceptQuoteTransaction` の分割と `acceptOrderByConsentTransaction`）・紙の道（`staffAcceptQuote`）・`reviseQuote` の取り直しの印・`onConsentSigned` の除外・管理画面・練習モード。**Web の道（`acceptQuote`・公開ページ `mitsumori.html`）は第2段**（§C12.2・`method:"web_order"`・`acceptedVia:"consent_web"`）。

```mermaid
sequenceDiagram
  autonumber
  participant S as スタッフ（見積もりカード）
  participant F as staffAcceptQuote
  participant T as Firestore（1つのトランザクション）
  S->>S: 「承諾書を印刷」（v1.2・見積番号/版/品目/台数/金額。まとめは全事業所を1枚）
  Note over S: 事業所が署名 → FAX・郵送・手渡し・メールで戻る
  S->>F: 「署名済みの承諾書を受け取った」{quoteId, groupQuoteIds, consent:{signedName, receivedDate, receivedVia}}
  F->>F: 設定を読み直す（60秒キャッシュを使わない）。オンなのに consent が無ければ拒否（consent_required）
  F->>T: appConfig/settings（オンか）・各見積もり・案件・出荷・同じ案件の版・_counters/shipments を読む
  T-->>F: checkStaffAccept（各件）＋ checkOrderConsent（発行中・最新版・期限〔受け取った日〕・署名者名・まとめの整合）
  F->>T: 各件: 出荷の下書き・quotes(accepted, acceptedVia consent_paper, consentToken)・cases(3, orderConsentToken/At, orderConsentStale:false)・活動
  F->>T: consentRequests/{128bit} を tx.create（kind order・signed・条文全文・quotes[] の焼き込み）
  Note over T: どれか1つでも失敗 → 何も入らない（承諾書だけ／受注だけ、は起きない）
  F-->>S: {results, consentToken, displayNo} → Chat（署名者名は載せない）・確認メール（任意）
```

| 場所 | 足した項目 |
|---|---|
| `consentRequests/{token}`（kind:"order"） | `kind`・`caseId`（まとめは先頭の案件）・`caseIds[]`・`displayNo`（`CST-{案件番号}`、まとめは `-G{件数}`）・`officeName`・`company`・`contactName`・`status:"signed"`・`document`（v1.2 全文）・`quotes[{quoteId, estNo, version, caseId, caseNumber, officeName, corpName, plan, items[{sku,subsidyQty,extraQty,connector?}], amounts{readers,accompanyFee,discount,totalIncl,grantAmt,selfPay}}]`・`quoteGroupId`・`totalIncl`・`signed{name, signedAt(サーバー時刻), method:"paper_order"|"web_order", receivedDate, receivedVia(post/fax/hand/email/other)}`・`createdAt/Via`・取り直しは `retakeOf`（前のトークン）。**職員のメールアドレス（記録者など）は入れない**（トークンを知れば誰でも読めるため・レビュー 気づき-5）。記録した職員は対応記録の `userName`・`quotes.acceptedByStaff`・`cases.orderConfirmedBy` に残る |
| `quotes/{id}` | `acceptedVia:"consent_paper"`（第2段で `"consent_web"`）・`consentToken`・取り直しで `consentRetakenAt`。紙の道の `acceptedBy`・`acceptedReceivedDate`・`acceptedChannel` は承諾書の署名者名・受け取った日・受け取り方（fax→fax、email→email、ほか→other）から |
| `cases/{id}` | `orderConsentToken`・`orderConsentAt`・`orderConsentStale` |
| `appConfig/settings` | `orderByConsent`・（記録用）`orderByConsentFrom`。**練習DBへ写す許可リストには入れない**（本番のスイッチを練習へ持ち込まない） |

- **署名済みの承諾書の写し（PDF・画像）の保管（2026-12-04）** → §C28（`consentSignedFiles`・Storage `consents/{token}/signed/`）
- **ルールは変えていない**: 発注の承諾書はサーバー（Admin SDK）だけが作る。公開の署名ページは従来どおり `get` で読める（署名後の画面を同じアドレスで開ける）。署名ページで発注の内容（焼き込んだ見積もり）を表示するのは第2段（`admin/js/consent-sign.js`）
- **§7 の変更（2026-11-12 司令塔判断・次田さんへ朝に報告）**: v1.2 だけ、§7 の「書面でご署名いただいた場合、原本は事業所へお渡しし、伴走支援担当者は持ち帰りません。」を「書面でご署名いただいた場合は、署名済みの書面またはその写しを当法人が受け取り、本書の記録として保管します。控えは事業所にて保管してください。」に替えた（紙の発注では署名済みの紙を当法人が受け取るため）。v1.1 は不変
- **条文の正本**: `functions/consent-document.js`（CommonJS。`CONSENT_V1_1`・`CONSENT_V1_1_1`・`CONSENT_V1_2`・`CONSENT_V1_3`・`CONSENT_V1_4`）。画面の写し `admin/js/consent-document.js` は `CONSENT_DOCUMENT`＝v1.3、`CONSENT_ARCHIVE`＝[1.2, 1.1, 1.0]、`SUPPORT_CONSENT_DOCUMENT`＝1.1.1。一字一句の一致は `test-order-consent.mjs`。**伴走支援だけの承諾書（事前確認タブの署名依頼・紙で取得済みを記録）は v1.1 の系統**（2026-12-05 から v1.1.1＝v1.1 の電話だけを 050-8894-9502 に替えた版。v1.1 で発行・署名済みの依頼は v1.1 のまま表示。v1.2 は「本書に表示する見積書」を前提にした文面なので、見積もりの無い承諾書には使わない）
- **v1.3（2026-11-16 次田さん決定）**: v1.2 と同じ文面で、発行者の連絡先の電話だけを `050-1808-2999` → `050-8894-9502`（サポートデスク）に替えた。受付時間（平日10:00〜17:00）の記載は変えていない。v1.2 は凍結庫へ（v1.2 で署名済みの記録は焼き込んだ v1.2 のまま）。改版後に v1.2 を表示したままの見積もりページから同意すると `consent_version_mismatch`（読み込み直し）。以下で「v1.2」と書いた発注の承諾書の仕組みは v1.3 でも同じ
- **v1.4（2026-12-13 次田さん決定・画面の改良 U3）**: v1.3 の前文の最後に「伴走支援に関する条項は、伴走支援を申し込んだ場合にだけ適用します。」を足しただけ（`CONSENT_V1_4 = { ...CONSENT_V1_3, version, preamble }`）。条文1〜7・同意文・発行者は v1.3 と同じ。v1.3 は画面の凍結庫 `CONSENT_ARCHIVE` の先頭へ。公開ページは条文をサーバーから受け取るので JS は変えない（開いたままのページで同意すると `consent_version_mismatch`→「読み込み直して」）
- **判定**: `functions/accept-rules.js` の `checkOrderConsent`・`checkOrderReconsent`・`buildOrderConsentRecord`・`orderConsentStaleAfterRevise`・`orderByConsentOn`・`channelOfReceivedVia`。練習モード用の写し `admin/js/order-consent-rules.js`（本文が同じ・同じ結果になることをテストで確認）
- **`acceptQuoteTransaction` の分割**: 読み取り `acceptTxRead`（読む順は従来と同じ）／書き込み `acceptTxWrite`（`consent` を渡したときだけ承諾書の項目を足す・`setCounter:false` で採番の書き込みを呼び出し側に回す）。1件の申込（Web・スイッチオフのスタッフ）は従来と同じ1件1トランザクション
- **まとめ見積もり（発6）**: スイッチがオンのときは全事業所を1つのトランザクションで受注確定（1件でも通らなければ全部止める。オフのときの「一部だけ確定（partial）」とは違う）。出荷番号は連番でまとめて採り、`_counters/shipments` は最後に1回だけ書く
- **受注後の改版（発3）**: `reviseQuote` は案件に `orderConsentToken` があるとき、承諾書に焼き込んだその案件の見積もりと新しい版の「品目（品番・補助対象・追加）・合計（税込）」を比べ、違えば `orderConsentStale:true`（同じなら false）。出荷は止めない。取り直しは `staffAcceptQuote` に `reconsent:true` と `consent` を渡す（受注済み・最新版・発注の承諾があり `orderConsentStale` が立っている案件だけ。取り直し済みの二度押しは `already_retaken` で止める〔レビュー 低-3〕。新しい承諾書を作り `retakeOf` に前の承諾書。出荷・受注は変えない）
- **`onConsentSigned`**: `kind:"order"` は対象外（`Flow.shouldNotifyConsent`。受注の処理が通知するため）
- **画面**（スイッチがオンのときだけ変わる）: 見積もりカード（`quote-admin.js`）の「承諾書を印刷」「署名済みの承諾書を受け取った（受注確定にする）」（従来の「受注確定にする（電話・メールで申込を受けた）」の代わり）・取り直しの2ボタン・「発注の承諾書」の1行／状態の選択の制限（`order-consent.js` の `statusChangeGuard`・`blockedStatusOptions`。受注前 1・2 → 3〜12 を選べない。失注 4・完了 13 も、`orderConsentToken` も `orderedAt` も無ければ受注前として同じく止める〔レビュー 中-1〕。管理者は理由を書けば可・対応記録に「手動で状態を変更（理由: …）」）／次の一手（`constants.js` の `nextActionFor`）／点検（`record-gaps.js` の `orderConsentNoticeOf`。次の一手の下・見積もりカード・カンバン）／承諾書の欄（`consent-admin.js`。発注の承諾書があればそれを署名済みとして出す）。サーバー側のルールでの手動変更の禁止はあとで（発5）
- **練習モード**: 代役（`practice-stubs.js` の `staffAcceptQuote`・`reviseQuote`）が同じ道を練習DBで通す。スイッチは**練習DBの** `appConfig/settings.orderByConsent`。見積もりカードの「練習で新しい流れを試す」で入れる（`isPracticeRef` で練習DBであることを確かめてから書く）。毎晩の練習DBの初期化で切れた状態に戻る
- 本番に出すときに要るもの: **Functions**（`staffAcceptQuote`・`reviseQuote`・`acceptQuote`〔`acceptQuoteTransaction` を分割したため〕・`onConsentSigned`）と **hosting（admin）**。rules の変更なし。スイッチはオフのまま出す

### §C12.2 第2段: Web の道（2026-11-12・ブランチ `feat/order-by-consent-2`・スイッチはオフのまま）

```mermaid
sequenceDiagram
  autonumber
  participant U as 事業所（mitsumori.html）
  participant W as webhookMitsumori
  participant A as acceptQuote → acceptQuoteByConsent
  participant T as Firestore（1つのトランザクション）
  U->>W: この内容で発注へ進む（見積もりを登録し直す）
  W-->>U: スイッチがオンのときだけ {orderByConsent:true, consentDocument:v1.2 全文, consentEntry（各見積もり・焼き込む形）}
  U->>U: 発注の内容（consentEntry）と承諾書の全文・氏名・同意のチェック
  U->>A: 従来の申込の入力＋consent:{agreed:true, version:"1.2"}
  A->>A: 設定を読み直す（オフなら従来の道）。checkWebOrderConsentInput（同意・版・名前）
  A->>T: acceptOrderByConsentTransaction（actor web・quoteToken で本人確認・同じ案件の版も読む・期限は時刻で比較）
  T-->>A: 承諾書（kind order・signed {name, method:"web_order", signedAt サーバー時刻, userAgent}）＋受注確定（consent_web）
  A-->>U: {status, consentUrl}（二重送信は already・同じ consentUrl）→ 確認メール「ご発注を承りました」＋承諾書のアドレス・Chat
```

- **スイッチの受け渡し**: 公開ページは未ログインで `appConfig` を読めないので、`webhookMitsumori` の応答で渡す（オンのときだけ `orderByConsent`・`consentDocument`・各見積もりの `consentEntry`＝`orderConsentQuoteEntry` の結果。オフのときは応答を1字も変えない）。設定は `readOrderByConsentFresh`（60秒キャッシュを使わない）
- **条文の写しは公開ページに置かない**: 画面はサーバーの正本（`functions/consent-document.js`）を応答からそのまま出す（`js/order-consent-page.js` は表示の部品だけ）。版が違えば `acceptQuote` が `consent_version_mismatch` で拒否（見せた文面と記録する文面が違う事故を防ぐ）
- **`acceptQuote`**: 冒頭の1行 `if (await readOrderByConsentFresh()) { await acceptQuoteByConsent(req, res, body); return; }` だけが従来の道との分かれ目。オンのとき: 1件（quoteId/quoteToken）もまとめ（quotes[]）も承諾書1件・1トランザクション（1件でも通らなければ何も入らない。オフのときの partial は無い）。拒否の応答は `{status:"error", code, message}`（400＝入力・403＝鍵違い・404＝見積もりなし・409＝期限切れ・古い版・申込済みなど）
- **`acceptOrderByConsentTransaction` の Web 対応**: `actor {kind:"web"}`・`items[].quoteToken`・`acceptTxRead(..., withSiblings:true)`（Web でも同じ案件の版を読み、`checkOrderConsent` の old_version を効かせる）。全件がすでに承諾済みなら何も書かずに `already`（`consentToken` は見積もりの値）。`agreedPolicy:true`（v1.2 の同意文が利用規約・プライバシーポリシーへの同意を含むため）
- **承諾書の文書にメールアドレスを入れない**（第1段のレビュー対応と同じ）: Web は `signed {name, method, signedAt, userAgent}` だけ。事業所の担当者のメールアドレスも入れない（`contactName` だけ）
- **確認メール**: `acceptMailText`・`acceptMailTextGroup` に `consentUrl`。あるときだけ件名「ご発注を承りました」・書き出し・承諾書のアドレスの1行・「台数や機種を変える場合は、変更後のお見積書であらためて承諾書」（`Flow.acceptMailWording`）。無ければ main と一字一句同じ（`test-order-consent-web.mjs` が main の関数と比べる）。紙の道（`staffAcceptQuote` の sendMail）も承諾書があれば同じ1行。アドレスは `Flow.orderConsentPageUrl(CRM_BASE_URL, token)`＝`https://kjk-tadakayo-admin.web.app/consent?t=…`
- **承諾書を開くページ**: `consent-sign.js` は `kind:"order"` を `admin/js/order-consent-view.js` で描く（読むだけ・署名のボタンなし・印刷ボタンは addEventListener）。Web は「オンラインで同意・同意した日時（JST）」、紙は「書面でご署名（受け取り方）・受け取った日・記録した日時」、焼き込んだ見積もりの表（スマホは縦並び）。v1.1 の署名ページの道は変えていない
- **練習モード**: 公開ページは本番の Functions にだけつながるので、**Web の道は練習モードでは試せない**。練習の紙の承諾書を `consent?p=1` で開くと新しい表示になる
- テスト: `scripts/test-order-consent-web.mjs`（普通）・`scripts/test-order-consent-web-emu.mjs`（エミュレータ・`test-all.sh` の2段目。`ORDER_EMU_FUNCTIONS_DIR`＋`ORDER_EMU_DUMP` で main の functions と書き込み・応答を突き合わせる）
- **レビュー後の直し（2026-11-12）**: オフの道で `body.consent` があれば 409 `order_by_consent_off`（画面を開いたあとで設定が切れた申込を、承諾書なしの申込にしない。main 時代のページは consent を送らないので動きは変わらない）／公開ページの受付後の表示は応答の `consentUrl` の有無で決める／`applyOrderMode` は処理中のボタンを `ORDER_PENDING` に控え、finally で替える／署名者名は `cleanSignedName`（`[\u0000-\u001f\u007f]` を空白・前後の空白を取る。Web・紙・写し・画面）／オンのとき受注確認のメールを出せない（送信失敗・宛先なし）と `Flow.orderConsentMailProblemText` を CRM の Chat へ（案件番号と見積番号だけ）
- **進み具合の帯の2項目（§C13）を Functions でも書く**: `Flow.statusChangePatch`（`case-progress.js` と同じ）。`createOrUpdateMitsumoriQuote`（`webhookMitsumori`）と `staffCreateQuote` の 1→2、`acceptTxWrite` の →3（Web・紙・承諾書の道の共通の書き込み。`Number(kase.status) !== stPlan.status` のときだけ）。練習の代役 `practice-stubs.js` も同じ
- **スタッフが作った見積もりをメールのリンクから発注（2026-12-04）**: §C26（`getQuoteForOrder`・`mitsumori.html#order=`・見積書メールのアドレス）
- 本番に出すときに要るもの（第2段の分）: **Functions** `acceptQuote`・`webhookMitsumori`・`staffAcceptQuote`・`staffCreateQuote`（2項目のため）／**hosting lp**（`mitsumori.html`・`js/order-consent-page.js`。`js/` は1年キャッシュなので `?v=` を上げて差し替える）／**hosting admin**（`consent.html`・`js/consent-sign.js`・`js/order-consent-view.js`・`js/order-consent.js`・`js/order-consent-rules.js`・`js/practice-stubs.js`・`manual.html`）。rules 不変


## §C13 進み具合の帯（2026-11-12・CRM改善2 計画 §3.5 進1・進2）

- **正本**: `admin/js/case-progress.js`（純粋関数のみ）。テスト `scripts/test-case-progress.mjs`
- **13段階 → 8区切り**: 受付（1・2 で `latestQuoteId` なし）／見積（1・2 で `latestQuoteId` あり）／発注（3。`orderByConsent` オンなら名前が「発注（承諾書）」）／準備（5・6）／出荷（状態の対応なし・下記）／伴走支援（7・8）／申請（9・10・11）／完了（12 いま・13 すべて済）。4 失注は帯を灰色にして「失注」
- **出荷の区切り**: 一覧＝案件の状態だけ（伴走支援待ち 7 以降なら済・それより前はまだ。出荷は読まない）。案件詳細＝購読中の `shipmentsCache` から `shipStageOf`（キャンセル除外。すべて shipped/invoiced/paid → 済／requested あり → 依頼済み／それ以外 → 下書き）。準備（5・6）で依頼済みなら「いま」を出荷にする（受注確定 3 のままなら発注をいまのまま残し、出荷に「依頼済み」と添える）。準備中に発送済みなら出荷だけ済。伴走支援以降で発送済みでなければ出荷を「まだ」＋破線の注意
- **日数（`stageSince`）**: ① `cases.statusChangedAt`（`cases.statusChangedTo` が今の状態と同じときだけ）② 案件詳細のみ: 対応記録の最後の「ステータス変更」（件名の「→」の後ろが今の状態の名前のときだけ）③ 案件詳細のみ: 状態1で「ステータス変更」が1行も無ければ `receivedAt`。それ以外は null（「—」・色なし）。`updatedAt` は使わない。日数は日本時間の暦日の差
- **書く場所（画面だけ）**: `case-detail.js` の `changeStatus`・コピーで作る案件、`kanban.js` の `changeStatus`、`cases.js` の手動作成。`{statusChangedAt: serverTimestamp(), statusChangedTo: 新しい状態}`（`statusChangePatch`）。rules は不変（その他すべての match で editor が書ける）
- **Functions は 2026-11-12 PR #72 で対応**（§C12.2。デプロイ後に有効）。それまでの説明: 状態を変える Functions（`index.js` の見積もり作成 1→2 ×2か所、`acceptQuoteTransaction` の受注 1・2・4・13→3、作成時の 1・2）は `statusChangedAt` を書かない。そのため `statusChangedTo` が食い違い、一覧では「—」になる。直すときは同じ2項目を `caseUpdate` に足すだけ（練習モードの代役 `practice-stubs.js` も同じく）
- **止まり具合**: `appConfig/settings.stageStale = {warnDays, alertDays}`（正の整数・warn < alert。無ければ 14／30）。対象外は状態 10・11・12・4・13。一覧の絞り込み `#staleFilter`（黄色以上／赤）。対象外（アーカイブ）の案件は絞り込みで出さない
- **画面**: 案件詳細 `#caseProgress`（次の一手の上。`renderNextStep` と対応記録の購読で描き直す）。一覧はステータスの欄に点8つ（`aria-hidden`。読み上げは行の `aria-label` に同じ文）。吹き出しは `tooltip.js`（一覧の画面でも読み込む）。CSS は `crm.css` の `.cp-*`（文字のコントラストは 5.3:1 以上、点・枠は 3.3:1 以上を計算で確認）

## §C13 トレーナー認定（条件のチェック・合格・特別裁量・取り消し・トレーナーコース・2026-11-12）

**計画と決定**: `06_介護情報基盤事業/docs/トレーナーコース_計画_20261110.md` §3・§7（ト1〜ト8・次田さん 2026-11-12・蒸し返さない）。
条件は「登壇（または類似）**かつ** 伴走支援10件」＋トレーナーコースの修了。特別裁量は管理者だけ（理由必須）。取り消しは管理者だけ（理由必須・記録は消さない）。今の4名は「制度開始時の認定」。

### データモデル（すべて `appConfig` の下。**firestore.rules は変えていない**）

| 置き場 | 中身 | 読む | 書く |
|---|---|---|---|
| `appConfig/trainerCriteria` | `{ supportCount:10, talkCount:1, combine:"and"\|"or", requireCourse:true, updatedAt, updatedBy, updatedByName }`。**無ければ既定値**（`DEFAULT_CRITERIA`） | 登録スタッフ | Callable `trainerSaveCriteria`（管理者）。※ルール上は管理者も1段目なので直接書けるが、画面は Callable だけを使う |
| `appConfig/supportTrainers` | `{ ids:[メール], updatedAt, updatedBy }`（既存の名簿）。**文書が無い・ids が空のあいだは初期4名を users の氏名で照合**（`trainerIds`・変更なし） | 登録スタッフ | Callable `trainerCertify`・`trainerRevoke`。最初の合格で「初期4名の照合結果＋合格者」の名簿を作る（初期の人を落とさない） |
| `appConfig/trainerProgram/talks/{自動ID}` | 登壇 `{ userId, userName, date:"YYYY-MM-DD", kind:seminar\|municipal\|study\|video\|other, venue(100字), reason(300字・otherは必須), recordedById, recordedByName, recordedAt(ms), voided:false, createdAt }`。取り消しは `{ voided:true, voidedById, voidedByName, voidedAt, voidReason }` を足す | 登録スタッフ | Callable `trainerRecordTalk`（登録＝管理者・トレーナー／取り消し `action:"void"`＝管理者） |
| `appConfig/trainerProgram/certs/{自動ID}` | 合格 `{ type:"certify", kind:"normal"\|"discretion", userId, userName, date, at(ms), byId, byName, supportCount, talkCount, courseDone, meets, criteria, reason, createdAt }`／取り消し `{ type:"revoke", kind:null, userId, userName, date, at, byId, byName, reason, createdAt }`。**追記のみ** | 登録スタッフ | Callable `trainerCertify`・`trainerRevoke` |
| `appConfig/trainerProgram/course/{メール}` | トレーナーコース `{ userId, userName, watchedAt(ms・自己申告), quiz:{ best, attempts, lastScore, lastAt, passedAt }, updatedAt }`。最初に見た時刻・最初に合格した時刻・最高点は減らさない | 登録スタッフ | Callable `trainerCourseSubmit`（本人だけ。採点はサーバー） |

- ルールを変えずに済む理由: `match /appConfig/{docId}` は1段目だけ（読む＝isRegistered／書く＝isAdmin）。2段目より下（`appConfig/trainerProgram/...`）は最後の `match /{coll}/{document=**}` に当たり、読む＝isRegistered、書く＝`coll in [... "appConfig" ...]` で**誰も書けない**。新しいトップレベルのコレクションにすると catch-all で登録スタッフが書けてしまう（権限をサーバーで確かめる意味が無くなる）ので、appConfig の下に置いた。`scripts/test-rules-appconfig.mjs` に確認を足した（練習生・未登録は読めない／管理者でも画面から書けない）
- 練習DB（practice）では `firestore.practice.rules` で職員なら読み書きできる。代役 `admin/js/practice-stubs-trainer.js` が同じ置き場に書く（夜間の初期化で消える）

```mermaid
erDiagram
  users ||--o{ trainerTalks : "登壇（appConfig/trainerProgram/talks）"
  users ||--o{ trainerCerts : "合格・取り消し（certs・追記のみ）"
  users ||--o| trainerCourse : "トレーナーコース（course/{メール}）"
  trainerCerts }o--|| supportTrainers : "合格で ids に入る／取り消しで外れる"
  supportChecklists }o--|| cases : "performance.performerId × 案件のステータス → 件数"
  trainerCriteria ||--o{ trainerCerts : "合格のときの条件を写して残す"
```

### 判定（純粋関数・正本 `admin/js/trainer-rules.js`／コピー `functions/trainer-rules.mjs`）
- 伴走支援の件数 `countSupport`: `supportChecklists/{caseId}.performance.performerId` が本人・`mode` が `solo` か `training`（見学 `observe` は数えない）・`cases.status` が `STATUS_ORDER` で 8（伴走支援実施済）以降（4＝失注は除く）。**同じ `officeId` は1件**（officeId の無い古い案件は案件ごと）。立ち会ったトレーナー（`trainerId`）の件数にはしない
- 判定 `judge`: `combine` が and なら両方、or ならどちらか。`requireCourse` なら加えてコース修了。足りない分を「あと◯件」の文で返す
- 合格 `buildCertify`: 通常＝トレーナーか管理者・条件を満たす人だけ／特別裁量＝管理者だけ・理由必須／**自分は不可**／すでにトレーナー・閲覧のみ・練習生・倉庫・無効は不可。件数はサーバーが本番の記録から数え直す（画面の数字は使わない）
- 取り消し `buildRevoke`: 管理者だけ・理由必須・自分は不可・**最後の1人は不可**（`ids` が空になると `trainerIds` が初期4名の照合に戻ってしまうため）
- 出どころ `certOrigin`: 最後の記録が合格→通常／特別裁量、名簿にいて合格の記録が無い→「制度開始時の認定」、最後が取り消し→取り消し

### Callable（`functions/trainer.js`・index.js は末尾で require と exports だけ）
`trainerSaveCriteria`（admin）／`trainerRecordTalk`（editor＋サーバーで管理者かトレーナー）／`trainerCourseSubmit`（viewer 以上＝練習生・倉庫以外の本人）／`trainerCertify`（editor＋上の判定）／`trainerRevoke`（admin）。
認可は `requireMember`（index.js の `requireStaff` と同じ考え方・`Flow.roleAllows`・練習生は分かる文言で拒否）。合格・取り消しは**トランザクションの中で名簿を読み直して**から記録と名簿を書く。SA は `fn-batch-sa`（datastore.user）。
serverTimestamp は `require("firebase-admin/firestore").FieldValue` から取る（`admin.firestore.FieldValue` は Functions エミュレーターで undefined になった）。

### 画面
- `/badges`（`admin/js/trainer-badges.js`）: 条件（管理者は「条件を変える」）／トレーナー条件の表（メンバー＝有効でロールが管理者・スタッフ・未設定の人）／登壇の記録／トレーナー合格の記録（「制度開始時の認定」の行を含む）。確認は `<dialog>`。名簿は `badges.js` も読み続ける（合格した直後に上の「トレーナー」欄が変わる）
- `/trainer-course`（`admin/js/trainer-course.js`）: 動画は共有ドライブのリンクだけ（`COURSE_FOLDER_URL`）・「見たことを記録する」・確認テスト（`COURSE_QUIZ` 6問・8割。台本 `動画_育成_新人の見守り方_20261025/台本.md` v1.1）・あなたのトレーナー条件。練習生には案内だけ出す。サイドバーの「トレーナーコース」は練習生には出さない
- `/learning` の「受講中の方の進み具合」の節のトレーナーコースのリンクは、共有ドライブ → `/trainer-course` に付け替えた（見守りの案内を分けた）
- 新しいボタンにはすべて `data-tip`（`tooltip.js` を badges・trainer-course で読み込む）

### テスト
- `node scripts/test-trainer-rules.mjs`（件数・判定・登壇・合格・取り消し・名簿・テスト・コピーの一致・結線・画面の静的検査）
- `scripts/test-trainer-emu.mjs`（エミュレーターで Callable を実際に動かす。権限・自分自身・最後の1人以外の全分岐と、書き込み先が appConfig の下だけか）。`test-all.sh` の2段目に追加
- `scripts/test-rules-appconfig.mjs` に appConfig の下の読み書きの確認を追加（ルールは不変）

本番に出すときに要るもの: **Functions 5本**（`trainerSaveCriteria`・`trainerRecordTalk`・`trainerCourseSubmit`・`trainerCertify`・`trainerRevoke`。`--only "functions:trainerSaveCriteria,functions:trainerRecordTalk,functions:trainerCourseSubmit,functions:trainerCertify,functions:trainerRevoke"`）と **hosting（admin）**。rules の変更なし。**Functions を先に出す**（画面だけ先に出すと、ボタンを押したときに関数が無くてエラーになる）。
## §C14 発送の5段（依頼 → 受付 → 確認 → 発送準備 → 発送完了・2026-11-12）

藤田千晶さんの要望「発送の管理を CRM に、Chat は通知だけ」。決定は `06_介護情報基盤事業/docs/CRM改善2_計画_20261112.md` §3.1（送1〜送7）。ブランチ `feat/ship-steps`。

**出荷の `status`（§C7）は変えない。** 5段は `requested` の中の段で、次の項目から**読むときに**決める（移行の書き換えなし）。判定の正本は `admin/js/ship-steps-rules.js`（純粋 ESM）、Functions はバイト単位で同じ `functions/ship-steps-rules.mjs`（`check-shared-sync.sh`）。

```mermaid
stateDiagram-v2
  [*] --> draft
  draft --> accept: 出荷を依頼する（必須項目そろい・notifyShipment が再確認）
  draft --> prepare: 持ち出し・直送を依頼（受付と確認を省く）
  accept --> confirm: 倉庫「発送可」（最終確認を行う設定）
  accept --> prepare: 倉庫「発送可」（最終確認を省く設定 → finalConfirmSkipped）
  accept --> wait: 倉庫「入荷待ち」
  wait --> confirm: 倉庫「発送可」
  wait --> prepare: 倉庫「発送可」（省く設定）
  accept --> ng: 倉庫「発送不可」（warehouseIssue）
  wait --> ng: 倉庫「発送不可」
  ng --> draft: 依頼者「倉庫を選び直して依頼し直す」／依頼を取り消す
  confirm --> prepare: 依頼者「OK」（finalConfirmedAt）
  confirm --> canceled: 依頼者「キャンセル」
  prepare --> done: 倉庫「発送済にする」「受け渡し済にする」（在庫を引く・発送完了の知らせ）
  done --> [*]: 請求済・入金済も done（請求・入金は §C7 のまま）
```

| 段 | 読む条件（`stepOf`） |
|---|---|
| draft | `status` draft |
| accept | `requested`・印 `shipFlow:2` あり・下のどれでもない |
| wait | `acceptStatus:"wait"` |
| ng | `warehouseIssue` あり（既存の「出荷できない」と同じ項目。理由のキーも同じ・言い方だけ直した） |
| confirm | `acceptStatus:"ok"` で `finalConfirmedAt`・`finalConfirmSkipped` が無く、設定 `appConfig/settings.shipFinalConfirm !== false` |
| prepare | 上の残り（`ok` で確認済み・省いた）＋ **持ち出し・直送の requested** ＋ **印の無い既存の依頼済（発送不可の印なし）** |
| done | shipped / invoiced / paid（`status` 無しの古い出荷も） |
| canceled | canceled |

**移行（PR #76 独立レビュー 高1）**: 新しい流れは印 `shipFlow: 2`（`SHIP_FLOW`）のある出荷だけ。印は依頼済にする書き込み（supply.js `requestedStampPatch`。依頼済にする3つの道はすべてここを通る）で付ける。印の無い依頼済は `prepare`（倉庫が今までどおり発送済にできる）、`warehouseIssue` があれば `ng`。「納品希望日が無い＝古い」とは見ない（受注から作った既存の出荷に納品希望日が入っている）。`notifyShipment` の必須項目の確認も印のある依頼だけ。倉庫の画面は段（`step`）の無い W を `prepare` とみなす（画面が先・Functions が古いときの備え）。発送完了の知らせ（`notifyShipDone`）は `shippedAt`（持ち出しは `handedOverAt`）から24時間以内だけ。印のある依頼済で受付後（ok・wait）に「変更する」で台数・送付元・届け先・納品希望日が変わったら `stepResetPatch` も書いて受付に戻す（`stepResetNeeded`）。種別がゆうパックの出荷は宛名にレターパックと出さない（`letterpack-label.js` の `labelTypeOf`）。最終確認は依頼者以外の職員も押せる（記録に残る）。

**新しい項目（shipments）**: `shipFlow`（新しい流れの印・2）／`desiredDeliveryDate`（納品希望日・依頼の必須）／`acceptStatus`・`acceptNote`・`acceptedAt`・`acceptedByEmail`・`acceptedByName`／`finalConfirmedAt`・`finalConfirmedBy`・`finalConfirmedByEmail`／`finalConfirmSkipped`（受付の時点で省いたか。あとで設定を戻しても段が戻らない）／`packType`（plus・light・yupack）／`shipDoneNotifiedAt`（発送完了の知らせは1回）／`requestRejectedAt`・`requestRejectedMissing`（サーバーが依頼を下書きへ戻した記録）。`shipDate` は依頼の間は**出荷予定日**（以前の「希望出荷日」。倉庫が受付の「発送可」で入れられる）。依頼の取り消し・依頼し直しで受付と確認の項目を消す（supply.js `stepResetPatch`）。

**書き込みの経路**（firestore.rules は変えていない）:
- 倉庫の人: すべて Callable。`warehouseAccept`（新・`functions/ship-steps.js`）＝受付。`warehouseShip`・`warehouseHandover` は**発送準備の段だけ**（`canComplete`。受付前・確認待ち・入荷待ち・発送不可は `failed-precondition`）。`warehouseShip` は `packType` を受け、レターパックなら `letterPackType` も同じ値に
- 依頼した人（職員）: 依頼・最終確認・依頼し直しは画面から直接（今までどおり職員は shipments を書ける）。最終確認はトランザクションで段を確かめる
- 発送完了の知らせ: 倉庫の画面は `warehouseShip`/`warehouseHandover` の中で `ShipSteps.notifyShipDone`、供給管理の「発送済にする」はあとで Callable `shipStepDone`（職員だけ）。`shipDoneNotifiedAt` をトランザクションで付けた呼び出しだけが Chat（依頼者へメンション）と対応記録（`activities` に1件）を書く
- 依頼の必須項目のサーバー確認: `notifyShipment` のロックのトランザクションの中。**依頼したばかり（requested・未投稿・再送でない）だけ**確かめ、欠けていれば投稿せず `draft` に戻して `failed-precondition`。再送と投稿済みは確かめない（既存の依頼をそのまま扱える）

**Chat（送6）**: 文面は `shipStepChatText`（request・ok・wait・ng・done）。誰の依頼（職員のメンション）・どこ宛て（`regionOfShipment`＝【都道府県 市区町村】まで）・何台・納品希望日・CRM へのリンクだけ。**事業所の担当者名・電話番号・番地・品目の明細は書かない**。投稿先は今のまま `shipping`。以前の長い文面（`shipmentChatMessage`・`pickupChatMessage`）は外した。

**送料（送4）**: `letterpackCount(qty)=max(1,ceil(qty/6))`。supply.js の3か所（新規の送料の自動計算・持ち出し→発送の戻し・受注から依頼）と料金設定の試算（pricing.js）だけ。**保存済みの `shippingFee` は書き換えない**。請求額の計算（`invoiceTotals`）・入金（`netPaidOf`・`billableIncl`・`payments`）は触っていない。

**画面**: 供給管理の出荷タブに段のチップ（件数・`?step=` で開ける）、確認待ちの行に「OK（発送準備へ）」「変更する」「キャンセルにする」、発送不可の行に「倉庫を選び直して依頼し直す」、完了の段で「請求書を出す」「入金の画面を開く」「領収証を出す」（今ある画面へのリンク・倉庫の人は供給管理を開けない）。倉庫の画面は「出荷の依頼」タブの中に段の切り替え（受付・確認待ち・入荷待ち・発送不可・発送準備）、「完了（30日）」「キャンセル（30日）」タブ、受付のモーダル、種別の選択。どちらも `tooltip.js` を読み、新しいボタンに `data-tip`。`warehouseList` は各 W に `step`・入荷待ちの `stockReady` を足し、`canceled`（直近30日・この場所）と `finalConfirm` を返す。

**テスト**: `scripts/test-ship-steps.mjs`（純粋関数14件＋結線）・`scripts/test-warehouse-emu.mjs` §12（エミュレータ42件: 権限・段の移り変わり・最終確認を省く設定・発送完了の知らせが1回・必須項目のサーバー確認・キャンセルリスト）。既存の節は fixtures を「発送準備」から始めるように直した。

**決めたこと（計画にない細部）**: ①持ち出し・直送は受付と確認を省いて発送準備へ ②発送不可の出荷は発送済にできない（以前の「出荷できない」は発送済にすると消えた）③受付の「発送可」「入荷待ち」で一覧タブの「確認済み」も付ける ④Chat の依頼の知らせに事業所名も書かない（「どこ宛て（市区町村まで）」を字のとおりに）⑤案件詳細（case-detail.js）は触っていない（別のエージェントが作業中。最終確認は供給管理と Chat のリンクから）

## §C15 接続サポート等経費（伴走支援費）の PM 値引き（2026-11-13・ブランチ `feat/pm-discount`）

PM への提案（標準額＝上限−機器代・PM 判断で値引き可）に合わせた CRM の改修。福音会様3件（#473・#88・#474）が発端。**標準額（`computeAmounts`・`estimate-pricing.js` の3か所）は変えない。値引きは別の項目で、あとから引く。** 公開ページ（mitsumori.html・`js/order-consent-page.js`）・発行済みの書類は触っていない。

**判定の正本**: `admin/js/pm-discount.js`（純粋 ESM）。Functions はバイト単位で同じ `functions/pm-discount.mjs`（`check-shared-sync.sh` の節）。`standardFeeOf(items)`（値引き前の B の合計）・`standardFeeOfAmounts(amounts)`（伴走支援費−金額調整）・`validatePmDiscount`（1円以上の整数・値引き後0円以上・理由必須500字以内）・`floorCheck`（`FLOOR`＝¥15,000 を下回れば `belowFloor`）・`pmDiscountRow`・`applyToAmounts`・`buildPmRecord`・`checkPmRows`（値引きの行は1つまで・記録と額が一致・値引き後がマイナスにならない）・`pmActivityText`。行の名前は定数 `PM_DISCOUNT_NAME`「接続サポート等経費（伴走支援費）の値引き」の1か所。

**データ**
| どこ | 何を |
|---|---|
| `quotes.amounts.pmDiscount` | 値引きの額（整数円・税込）。`totalIncl`・`subsidyPartTotal`・`grantAmt` は値引き後。`selfPay` は変わらない（補助対象パートは上限以下のため）。`discount`（自動の金額調整）・`accompanyFee` はそのまま |
| `quotes.pmDiscount` / `shipments.pmDiscount` | 記録 `{amount, reason, standardFee, feeAfter, belowFloor, byEmail, byName, at(serverTimestamp)}`。誰がは認証のメール、いつはサーバーの時刻 |
| `shipments.items` | 値引きの行 `{sku:"discount", pm:true, name:PM_DISCOUNT_NAME, qty:1, unitPrice:-amount, nonStock:true}`。sku は既存の "discount" を使い直す＝B への振り分け（subsidy-amounts.js）・倉庫と在庫と台数から外す（warehouse-rules・ship-steps-rules・ship-flow の shipQtySummary・supply.js stockItems）・請求書・領収証・手順書が無改修で効く。自動の「金額調整」とは `pm:true` で区別 |
| `cases.totalAmount`・`expectedSubsidyAmount`・`selfPay` | 見積もりに入れたときは値引き後（出荷だけに入れたときは案件は変えない） |
| `consentRequests.quotes[].amounts.pmDiscount` | 承諾書に焼き込む（値引きがあるときだけ。無い見積もりの記録の形は今までと同じ）。合計が変わるので `orderConsentStaleAfterRevise` で取り直しの印が立つ（値下げでも立てる） |

**入れる道（管理者だけ・firestore.rules は変えていない）**
- `setQuoteDiscount`（Callable・SA_MAIL・`requireStaff allow:"admin"`）: `{quoteId, amount, reason, remove?, sendMail?}`。reviseQuote と同じ版の扱い（新しい版・前の版は superseded・下書きの出荷を作り直す・承諾書の取り直しの印）。共通部分は `quoteVersionContext`・`writeQuoteVersion`・`mailRevisedQuote`・`quoteAmountsOf` に切り出した（reviseQuote も同じ関数を使う）。値引き前の金額は `computeAmounts` で出し直し、保存値と合わない古い見積もりには入れない（安全側）。出荷が下書きより先なら止めて出荷の値引きへ案内
- `setShipmentDiscount`（Callable・SA_MAIL・admin）: `{shipmentId, amount, reason, remove?}`。トランザクションの中で状態が `invoiced`・`paid`・`canceled` でないこと（supply.js `shipIsLocked` と同じ）と、事業所向け（税込）であることを確かめ、値引きの行を置き換え（1行まで）・記録・活動を書く
- 画面: 見積もりカード（quote-admin.js）の最新の版に「値引きを入れる／直す」（`ctx.isAdmin()`＝case-detail.js の `myRole.role==="admin"`）。出荷の修正モーダル（supply.js・supply.html `#shipPmBox`）に値引きの欄（管理者だけ・請求済の前まで・伴走支援費の行がある事業所向けの出荷）。押すと出荷の画面を閉じる（修正の保存とは別の操作）
- 値引き後が ¥15,000 を下回るときは画面で警告し、「報酬の下限を下回ることを承知で入れる」のチェックまで送れない。サーバーは止めずに `belowFloor:true`、活動の件名に ⚠。標準額を超える値引きはエラー（0円までは可）

**守ること**
- **出荷のモーダルの保存は明細を作り直す**（resolveShipItems）。値引きの行は `pmDiscountItems()` で修正中の出荷の行をそのまま引き継ぎ、保存前に `pmSaveError`（`checkPmRows(items, editingShip.pmDiscount)`）で行と記録が合うか・二重に引いていないか・伴走支援費を外して値引き後がマイナスにならないかを確かめる（新規・修正の両方）
- 台数・区分を変えた改版（reviseQuote）は値引きを引き継がない（標準額が変わるため）。活動に「値引きは外れました」（`pmRemovedByReviseText`）。下書きの出荷の `pmDiscount` も消す
- `shipmentItemsFromQuote`（同期）は `_pmMod`（`loadPm()` で読み込んだもの）で行を作る。申込の道（`acceptQuoteTransaction`・`acceptOrderByConsentTransaction`）はトランザクションの前に `await loadPm()`。読み込まれていないのに値引きのある見積もりが来たら行を黙って落とさずエラー。受注で作る出荷にも見積もりの `pmDiscount` を写す
- 書類: 見積書（quote-doc.js）は明細の「金額調整」の下と合計欄に1行。保存値との照合は `c.totalIncl − pmDiscount === a.totalIncl`（直さないと値引きした見積もりは必ず簡易の形になる）。合計見積書（quote-group-doc.js）は `pmDiscount` も足す。案内メール（quoteMailText・acceptMailText・変更のお知らせ）に「うち値引き −¥X」。請求書 `invoiceTotals` は明細の足し算なので直していない。領収証・手順書は discount 行が B に入るので自動で下がる（テストで確認）
- 任意の金額の伴走支援費（manual-support-fee.js）: 標準額（上限−先方購入費−この出荷の機器代）より下げるのは管理者だけ・メモに理由（`belowStandardCheck`）。前から入っている額のまま保存するときは問わない。**任意の行は画面が Firestore に直接書くので、サーバー側の確かめは無い（限界）**

**独立レビューの直し（2026-11-13・同じブランチの2本目のコミット）**
- 中-1: 見積もりのある下書き・依頼済の出荷（`shipmentPmBlockedByQuote`）は `setShipmentDiscount` で拒否し、見積もりカードの値引きへ案内（`MSG_USE_QUOTE`・画面も同じ文言）。申込（Web・承諾書）で既存の出荷を使い直すとき、出荷にあった値引きの行が見積もりに無ければ外れたことを対応記録に残す（`acceptTxWrite` の `pmNotes`）
- 中-2: `setQuoteDiscount` は見積もり・出荷・案件・承諾書・兄弟の版の読み取りと書き込みを1つの `runTransaction` に（`quoteVersionContext`・`writeQuoteVersion` に `tx` を渡せるようにした。reviseQuote は今までどおり batch）。中で「issued/accepted のまま」「出荷が draft のまま」を確かめ直す。同時に2つ押しても1つだけ通る（エミュレータで確認）
- 中-3: `setShipmentDiscount` は承諾書のある案件で `orderConsentStale:true`（`reviseConsentStale(kase, true)`＝出荷キャンセルの理由はそのまま）をトランザクションの中で立てる
- 低-1: 額は number か数字だけの文字列、理由は文字列だけを受け付ける ／ 低-2: 出荷の修正で標準額が変わったら記録を出し直す（`recalcPmRecord`。マイナスは保存を止める・下限割れは確認）／ 低-3: 記録（`q.pmDiscount`、額が一致するもの）の無い値引きからは行を作らず、対応記録に残す ／ 低-4: 下書きの出荷に前からある値引きを活動の「前の額」に ／ 低-5: 練習モードの reviseQuote も下書きの出荷の値引きを見る

**限界**: ①firestore.rules は変えていないので、編集者がブラウザの開発ツールから出荷の明細に値引きの行や安い任意の行を直接書くことは止められない（画面とサーバーの Callable だけが正しい道）②公開ページ（見積もりページ・承諾書のページ）は値引きの行を出さない（合計は値引き後、「うち伴走支援費」は標準額のまま）③出荷だけに入れた値引きは案件の `totalAmount` に反映しない（承諾書のある案件は取り直しの印は立つ）④練習モードの代役は管理者かどうかを本番の users で確かめる ⑤出荷の修正で標準額が変わったときの記録の出し直しは画面（editor でも書ける）で行う。誰が出し直したかは `recalculatedBy` に残す

**テスト**: `scripts/test-pm-discount.mjs`（16件: 判定・写し・結線）／`test-subsidy-amounts.mjs`（+2: B に入り A＋B が下がる・乱数1,000件で領収証の明細合計＝`invoiceTotals().total`）／`test-functions-wiring.mjs`（新 Callable が allow:"admin"・SA_MAIL・`shipmentItemsFromQuote` が値引きの行を出す）／`test-ship-flow`・`test-warehouse-rules`・`test-ship-steps`（値引きの行が台数・倉庫・在庫に出ない）／`test-order-consent`（焼き込み・取り直しの印）／`test-manual-support-fee`（標準額より下げるのは管理者だけ）

**2026-11-15 の直し（ブランチ `fix/warehouse-consent-discount`）**
- 限界②を解消: 承諾書の表示（`js/order-consent-page.js` の `quotesHtml`）は、焼き込んだ `amounts.pmDiscount` があるときだけ伴走支援費の内訳の下に「接続サポート等経費（伴走支援費）の値引き −¥X」を1行出す（名前は直書き・`PM_DISCOUNT_NAME` とテストで照合）。値引きの無い承諾書の出力は直す前（e669be5）と1文字も同じ（`test-order-consent-web.mjs`）。`mitsumori.html` は読み込みの `?v=20261116` だけ変更。承諾書を開くページ（`order-consent-view.js`）は合計だけで内訳を出さないので変えていない
- 低-A: 出荷の修正で標準額が変わり値引き後が下限を割ったら、承知の確認のあと、出荷の保存と同じトランザクションで案件の対応記録（`type:"memo"`・件名「⚠ 下限を下回りました…」・誰が・標準額・値引き後）を書く（`pmRecalcBelowFloorText`）
- 低-B: `saveShipEdit` のトランザクションで、開いた時点といまの出荷の値引き（記録の額・明細の値引きの行の額）を比べ（`pmChangedSinceOpen`）、違えば「値引きが変わっています。開き直してください」で止める
- 倉庫の発送完了（`warehouseComplete`・練習の `whMarkShipped`）は `orderOnWarehouseDone`（`admin/js/order-ship-rules.js`＝正本、`functions/order-ship-rules.mjs`＝同一コピー）で受注を見る。受付済・受注確定だけ「出荷済」に。キャンセル済みは受注を書き換えず、発送の完了は止めず、出荷に `partnerOrderNote`「受注がキャンセル済みのため受注の状態は変えていません」を残す（Functions はログにも）
- 独立レビューの直し（同じブランチの2本目）: 中-1 出荷一覧の行・受注一覧の行に「⚠ 受注がキャンセル済みのまま発送されました。受注の状態を確認してください」（`canceledOrderShipWarn`。出荷の印は残し、警告は受注が**いま** canceled のときだけ）。請求済にする（受注を読み直す）・請求書の印刷とメール（`confirmInvoiceCanceledOrder`）で確認を1つ ／ 低-4 直す前の承諾書の出力は `scripts/fixtures/order-consent-quotes-before-pm.json` に固定（git の履歴に頼らない）／ 低-5 読み込みの版は `?v=20261115b`

**2026-12-12 標準額より安い任意の伴走支援費の見張り（決定19・ズレ一覧 R3・CRM改良 2-1b）** — 上の「限界」のうち「安い任意の行を直接書く」を、止めずに見張る
- Functions `onShipmentBelowStandard`（`onDocumentWrittenWithAuthContext`・`shipments/{shipId}`・(default) だけ・`fn-batch-sa`）。本体は `functions/below-standard-watch.js`。判定は画面と同じ `belowStandardCheck`（`functions/manual-support-fee.mjs`＝正本 `admin/js/manual-support-fee.js` のバイト単位のコピー・`check-shared-sync.sh`。そのため正本は `support-fee-names.js` を import せず品名を写す）
- 管理者以外（Auth の uid → メール → `users.role`）が任意の行を標準額より安く保存したら、`_belowStandardLog/<出荷ID>_<金額>` を create（いつ・だれ・出荷のID/番号・案件番号・入力額・標準額・先方購入費・カードリーダー代・区分・メモ・通知の結果）し、作れたときだけ PM（空・停止なら CRM 通知）へ Chat。同じ出荷・同じ金額は1回。Functions（service_account）・system・管理者・前から同じ額（unchanged）・標準額以上・区分なしは何もしない。止めない・状態も足さない
- 標準額の材料は出荷の文書から: 区分＝`subsidyCategory`（無ければ案件の `subsidyCategory`＝画面の助成区分の初期値と同じ）・上限と品番＝`estimate-pricing.js`・カードリーダー代＝その行以外の明細（`readerCostOf`）・先方購入費＝行の `priorBuyerReaderCost`。appConfig は使わない
- `_belowStandardLog` は Functions だけが書き、管理者だけが読む（`firestore.rules`）。`_notifyLog` と違い自動削除（`data-purge.js`）の対象にしない（値引きの判断の記録のため）
- テスト: `scripts/test-below-standard-emu.mjs`（エミュレータ・47件）／ルールは `test-rules-catchall.mjs`

**2026-12-12 役割（ロール）の判定を1か所に（CRM改良 2-1d・ズレ一覧 M10・R6・R9・R10）**
- 画面の判定の正本は `admin/js/role-rules.js`（純粋関数・import なし）。`ROLE`（5つのロールの名前）・`roleOf`・`hasRole`（人の種類を見る。有効かは見ない）・`isActiveUser`・`roleAllows(user, allow)`（"viewer"／"editor"／"admin"／"warehouse"）・別名 `isAdmin`・`canEdit`・`canUseWarehouse`・`roleInfoOf`（`getMyRole` が使う）。`role.js` はこれを取り込み、画面向けに同じ名前で出し直す。画面のコードではロールの文字列を直接比べない
- Functions は CommonJS で画面の ESM を読めないため、同じ判定を `functions/accept-flow.js` の `roleAllows` にも持つ（判定が2か所にある。ずれないことはテストで確かめる）。`scripts/test-role-rules.mjs` が、画面とサーバーの `roleAllows`、倉庫の `canUseLocation` のロールの部分が全組み合わせ（ロール12通り×active 6通り×指定6通り）で同じ答えになることを確かめる。ルールとは `test-rules.mjs`（エミュレータ）で代表の組み合わせを見る
- R6: 画面の有効は `active === true` のときだけ（以前は項目が無ければ有効＝ルールと食い違い）。無効の人には「このアカウントは停止されています」を出す。本番の users は77人全員に active がある（12/12 実測）
- R9: `notifyShipment` は独自の判定をやめ `requireStaff(request, { allow: "editor" })`。`rejectTrainee` は使う所が無くなったので外した。R10: `functions/analytics.js` の `collectAnalyticsNow` のコメントを実装（管理者だけ）に合わせた（コードは変えていない）
- `case-detail.js` の「統合」ボタン（`canMerge`）は「管理者かスタッフ」→ `canEdit`（閲覧のみでない人）。本番のロールでは同じ答え（ロールが5つ以外の人だけ、ルールの isEditor に合わせて通るようになる）
- 残り: 人を選ぶ候補の絞り込み7件（`badges.js`・`learning-core.js`・`learning.js`・`supply.js`・`support-checklist.js`・`trainer-rules.js` 2件）は 2-4 で人を選ぶ部品にまとめるときに直す。`sidebar.js` の3件は module でない古い形式で import できない（メニューの出し分けだけ。画面に入れるかは `gateRole`）。どちらも guard-ledger `role-literal-count`（上限10。比較・配列・`.includes` を行で数える）で見張る。ロール未設定の人の扱いが rules だけ違う件は ズレ一覧 N8（本番0人）
- 出すもの: Hosting admin（`js/role-rules.js` 新規＋置き換えた画面）＋ Functions `notifyShipment`（名指し）。rules は変えていない

**2026-12-12 消費税・税抜・税込の計算を1か所に（CRM改良 2-2a・ズレ一覧 M1・N4・M2・計画書の決定2・18・20・21）**
- 正本は `admin/js/money-rules.js`（import なし）。`taxOfIncl`（税込に含まれる消費税＝floor(税込×10/110)）・`exclOfIncl`（税込→税抜）・`taxOfExcl`（税抜にかかる消費税＝floor(税抜×10/100)）・`inclOfExcl`（税抜→税込）・`TAX_PERCENT`。1枚・税率ごとに1回なので、呼ぶ側が小計を渡す
- 置き換えた場所（6ファイル10か所）: `invoice-doc.js` の `invoiceTotals`（4か所）・`po-doc.js`（発注書の消費税・M2）・`ship-fee-rules.js` の `taxExclOf`（中身は `exclOfIncl`。名前は呼び出し側のために残す）・`subsidy-amounts.js` の `taxFnsOf`・`simulator.js`・`supply.js`（自前の `taxExcl` を消して `exclOfIncl`）
- 変わる金額: 送料欄の自動入力（料金表の税込→税抜）が四捨五入→切り捨て（600→546・820→746）。事業所向けの請求書で送料を税込に直すときも切り捨て（決定21・N4）。売上シミュレーターは上限額（64,000・55,000・42,000円）しか渡さず、どれも四捨五入と同じ答えなので変わらない。ほかの請求（送料のない事業所向け・認定パートナー向け）は同じ答え（`test-money-rules.mjs` で無作為の2,000件を以前の式と比べた）
- 戻せない金額（決定20）: 10%を足してちょうど実費になる整数の税抜が無い料金（税込のおよそ11分の1）は、請求が1円多い。料金表ではゆうパックの 1,770・2,210・2,980・3,860円、レターパックの9通 5,400円・20通 12,000円
- 本番（12/12 読み取り・shipments 453件）: 送料ありは認定パートナー向け3件（送料は保存値なので金額は変わらない）・事業所向けは0件 → 発行済みの請求書・領収証は変わらない。以前の四捨五入で保存した送料（545円など）は保存値のまま使う（作り直さない）
- 見張り: `scripts/test-money-rules.mjs`（14件）・guard-ledger `tax-calc-single`（1.1・10/110・0.1 の掛け算・割り算を `money-rules.js` の外で探す）。`tax-roundtrip-postage` は決定20に合わせ、戻せる料金は必ず戻る・戻せない料金は1円多い、を見る（レターパック1〜30通も見る）
- 出すもの: Hosting admin だけ（Functions・rules は変えていない。Functions には税の計算が無い）

**2026-12-12 円の表示を1か所に（CRM改良 2-2b・ズレ一覧 M5・計画書の決定22・23）**
- 正本は `admin/js/money-format.js`（import なし）。`yen`（空・数字でない値は ¥0）・`yenOrUnconfirmed`（会計＝null・undefined は「未確認」。以前の会計の画面と同じ）・`yenOrDash`（報告書＝空も0も「—」）。桁区切りは Intl に頼らず正規表現で付ける（以前の Functions の `fmtNum` と同じ）。マイナスは「−¥1,000」（U+2212・決定22）、小数は円単位に四捨五入（.5 は絶対値で丸める＝正負で対称）
- Functions は CommonJS で ESM を require できないため、写し `functions/money-format.js` を置く（`module.exports = { yen, yenOrUnconfirmed, yenOrDash }`）。同じ答えになることを `scripts/test-money-format.mjs` が約2,400の値で確かめる。**変えるときは両方直す**
- 画面と Functions で共有する `pm-discount.js`・`manual-support-fee.js` は `import { yen } from "./money-format.js"`。画面では ESM の正本、Functions の写し（.mjs）では CommonJS の `functions/money-format.js` を読む（Node が `module.exports` の名前を読み取る）。`yenText` は `export { yen as yenText }` で名前だけ残した
- 置き換えた場所: 管理画面の自前の `yen` 21（会計2つは `yenOrUnconfirmed as yen`・報告書は `yenOrDash as yen`）、名前の違う整形（record-gaps の yenText・order-consent の yenH・pm-discount と manual-support-fee の yenText・練習モードの fmtNum）、その場で「¥」を付けていた行（bank-match・simulator・subsidy-amounts・supply・support-fee-names・practice-stubs）。Functions は index.js の `fmtNum` と関数ごとの `yen` 10個・`¥${fmtNum(…)}` 20か所、below-standard-watch.js の `jpy`（deps から fmtNum を外した）
- 見え方が変わるのは: マイナス（¥-1,000 → −¥1,000）・小数（¥1,234.5 → ¥1,235）・数字でない値（¥NaN → ¥0）だけ。正の整数の金額は1文字も変わらない（承諾書のメールは test-order-consent-web が main と一字一句同じことを確かめる）
- 例外: 見積もりの価格ロジック `estimate-pricing.js`（公開ページと3つで同じ中身）と、公開ページ（mitsumori.html・js/order-consent-page.js）は普通のスクリプトで部品を読み込めず、まだ自前（ズレ一覧 N9・guard-ledger `yen-public` で数える）
- 見張り: `scripts/test-money-format.mjs`（15件）・guard-ledger `yen-single`（`yen`・`yenText`・`yenH`・`jpy` などの定義と、`"¥"+`・`¥${` の整形を money-format.js の外で探す。admin の HTML の `<script>` も見る）
- 出すもの: Hosting admin と Functions（円を文面に出す関数＝見積もり・承諾・改版のメールと Chat、onShipmentBelowStandard など。出すときに関数名を洗い出して名指しで出す）

**2026-12-12 売上シミュレーターを料金の正本と商品マスタから読む（CRM改良 2-2c・ズレ一覧 M3・計画書の決定24・25）**
- 計算は `admin/js/simulator-model.js`（純粋関数・Firebase と画面に触れない）。`simulator.js` は画面と保存だけ。料金の数字はどちらにも書かない
- 定価・助成金の上限・最大台数・区分名は `estimate-pricing.js`（`simulator.html` で simulator.js より前に普通のスクリプトとして読み込み、`window.EstimatePricing`）。1件の売上は見積もりと同じ `computeAmounts(区分, BT, USB, 0, 0)`（機器代＝`devSubsidyIncl`・売上合計＝`subsidyPartTotal`・伴走支援売上＝その差）。今の料金表では前の式（上限−機器代）と全組み合わせで同じ答え
- 仕入値は商品マスタ `products/cir415a-01`（BT）・`products/cir315a-02`（USB Type-A）の卸値を、発注と同じ `unitPriceFor(p, 31)` で「31台〜」の段（無ければ 11〜30台→2〜10台へ繰り下げ）。毎回読み、保存しない。保存のとき `costBT`・`costUSB` は `deleteField()` で消す（2026-06-06 に保存した 7,520・3,490 が残っていた）。読めなければ空欄にして「仕入値を読めませんでした」を出す。商品マスタは練習モード中も本番から読む（`getProdFirestore`・読むだけ。練習DBの products は片付けで消えるため。accounting.js と同じ）
- 組み合わせ（`COMBOS`）の並びは変えない。保存済みの件数 `appConfig/simulator.counts` のキーが「区分_並び順」のため。キーには `COMBOS` の中の元の並び順（`buildGroups` が返す組み合わせの4つ目）を使うので、最大台数が減って途中の組み合わせが外れても後ろのキーはずれない。各区分が「1台〜最大台数」の全部とちょうど合うことはテストで確かめる（最大台数が変わったらテストが赤になる）
- 会員報酬・寄付は正本が無い前提の数字なので入力のまま（保存も今までどおり）
- 見張り: `scripts/test-simulator-model.mjs`（19件）・画面テスト「売上シミュレーター」（管理者。仕入値が商品マスタの値・前の保存値を使わない・保存で消える）・guard-ledger `simulator-price-single`（定価・上限・仕入の段の数字を simulator.js・simulator-model.js・simulator.html で探す）
- 出すもの: Hosting admin だけ（Functions・rules は変えていない。products・appConfig の読み書きは今のルールのまま＝管理者）

**2026-12-12 事業所を直したら、まだ出していない出荷の届け先の写しも直す（CRM改良 2-2d・ズレ一覧 N6・決め事台帳 D-SHIP-10・計画書の決定26・27）**
- 出荷の届け先（`company`・`officeName`・`postal`・`address`・`contactName`・`phone`）は申し込みのときの届け先の写し（`functions/accept-flow.js` の `shipmentFieldsFromAccept`）。事業所の編集（`updateOffice`）は事業所と案件の名前の写しだけを直し、出荷は直していなかった（11/4 に約束した #13）
- 判定は `admin/js/office-merge.js` の `shipmentSyncPlan(before, after, ship)`（純粋関数・`functions/office-merge.mjs` は写し）。事業所の項目 → 出荷の項目は officeName→officeName・corpName→company・postalCode→postal・address→address・phone→phone（`contactName` は事業所に無いので対象外）。直すのは「出荷の値が直す前の事業所の値と同じ（`normName`・数字だけ・住所は `normAddr` にハイフンの仲間 ‐‑‒–—―−ー を「-」にそろえて比べる）」かつ「事業所の値が変わった」項目だけ。**郵便番号と住所は1組**（どちらかに値があって写しでなければ、両方触らない＝ちぐはぐな宛名を作らない）。出荷の空は埋めない・事業所で空にした項目は出荷から消さない・書き方だけの直し（そろえると同じ）は直さない
- 状態ごと: `draft` → 書き換えて対応記録（「出荷 SH-… の届け先を直しました」・`updatedBy` は直した人のメール）。`requested` → 書かずに対応記録（「⚠ 出荷 SH-… の届け先は直す前のままです」）と保存後の画面の alert で知らせる（決定26。倉庫は直す前の出荷指示で準備しているため、「送付先・数量を直す」で直して再送してもらう＝確認済みの解除と再送の確認がそこにある）。`draft` でも請求書・領収証を送った印（`invoiceMailedAt`・`receiptMailedAt`・`receiptIssuedAt`）がある出荷は、書かずに知らせる（`why:"issued"`。請求書は出荷の届け先から描き直すため、送った書類と宛名が食い違わないように）。`shipped` 以降・`canceled`・状態なし（発送済み扱い）は触らない。対応記録の文面は `shipmentSyncActivity`（本物と代役で同じ）
- 探し方（`functions/index.js` の `syncOfficeShipments`・updateOffice から）: 出荷はほとんど `officeId` を持たない（本番の未出荷166件中162件）ので、事業所の案件（`cases.officeId`）から `caseId` で30件ずつ `in` で探し、`officeId` で直接指す出荷も足す。状態はメモリで判定（`in` を2つ重ねない）。出荷ごとにトランザクションで読み直して判定する（読んだあとに依頼済みへ進んだ出荷を下書きとして書き換えない）。事業所を書く前に行うので、途中で落ちても呼び直せば続く。直した下書きは写しでなくなるので二度目は触らない。知らせの対応記録は文書 ID を `shipmentSyncActivityId`（出荷・直す前の事業所の `updatedAt`・変更内容から決める）にして、トランザクションの中で先に読み、あれば書かない（呼び直しでも1件）。呼び直しの戻り値には、前の呼び出しで直した下書きは出ない
- 戻り値に `shipmentsUpdated`・`shipmentsToCheck`（出荷番号）を足した。画面（`offices.js`）はトーストに下書きの出荷の件数、依頼済みがあれば alert で出荷番号と直し方。編集の注意文にも「下書きの出荷の届け先も…一緒に直ります（依頼済みは直しません）」を足した。練習モードは `practice-stubs.js` の `syncOfficeShipmentsPractice` が同じ動き
- 事業所の統合（`mergeOffices`）では出荷の届け先は直さない（範囲外。消える側の出荷は officeId だけ付け替わる）
- 本番に出した時点では、既存の出荷は変えない。12/12 の読み取り（件数だけ）で、事業所を直したあとも直す前の住所のままの依頼済みが2件（SH-2026-0452・SH-2026-0134）。依頼済みなので、この変更が入っていても自動では直らない → 次田さんに確認を依頼
- 見張り: `scripts/test-office-merge.mjs`（shipmentSyncPlan・shipmentSyncActivity）・`test-office-merge-emu.mjs` の節13（21件。請求書を送った下書き・郵便番号と住所の組・ハイフン違い・31件目以降の案件・呼び直しで知らせが二重にならない、を含む。呼び出しを外すと14件中9件が赤）・`test-office-ui.mjs`・`test-functions-wiring.mjs`・guard-ledger `office-ship-sync`
- 出すもの: Functions `updateOffice`（名前で指定）・Hosting admin（office-merge.js・offices.js・practice-stubs.js）。ルールは変えていない（Functions は Admin SDK で書く）


**2026-12-12 料金の文書と「募集のご案内」を今の料金に（CRM改良 2-2e・ズレ一覧 N10・決め事台帳 X-02・Q-03・D-MONEY-13・計画書の決定8・28）**
- 認定パートナー向けの「募集のご案内」PDF（`admin/js/partner-doc.js` の `briefingHTML`・認定事業者の画面の「説明資料」ボタン）の7番に「卸価格は AB Circle 仕入と同額（パススルー）：USB 約¥3,490／BT 約¥7,520」とあった（N10）。6/13 の決定（卸は仕入に上乗せ）と食い違うので消し、料金・送料設定の卸価格の表（品番3つ×段4つ）に置き換えた（決定28）
- 金額は直書きしない: 上限・最大台数・区分名・伴走支援費は料金の正本 `estimate-pricing.js`（画面は `window.EstimatePricing`。`partner-admin.html` で読むようにした）、卸価格は `appConfig.settings.partnerPricing`。粗利は `briefingPricing(EP, settings)`（純粋関数）で計算: `computeAmounts` の `subsidyPartTotal` を税別（`exclOfIncl`）にし、卸価格（USB は Type-A）を引く。段は出荷の単価（`supply.js` の `partnerPriceFor`）と同じく**品番ごとの台数**（`partnerTierIndex(bt)`・`partnerTierIndex(usb)`）。送料は含まない。PDF は千円未満を0に向けて切り捨てて「約 ¥34,000〜¥54,000」
- 12/12 の本番の設定では、粗利の表の数字は前の資料と同じ（houmon 34,182〜54,182・kyojyu 34,000〜46,000・other 30,182〜34,182）。前と変わったのは、区分名が正本の名前（「訪問・通所・短期滞在系（居宅介護支援を含む）」）になったこと・粗利の見出しに「税別」・卸価格の表と計算の説明が増えたこと。協定書（`agreementHTML`）は出力が1文字も変わらないことを確かめた
- 卸価格が1つでも読めない（設定なし・品番が欠ける・0円・小数・true・段が足りない）ときは `briefingPricing` が `ok:false`（`missing` は品番・`missingLabels` は品名）。画面（`partner-admin.js` の `openDoc`）は説明資料を作らずに alert で知らせる。正本が読めないとき・料金・送料設定そのものを読めなかったとき（`appSettingsError`）は、それぞれ別の文で知らせる。`briefingHTML` 自体も、金額の代わりに知らせを出す
- `docs/PRICING.md` を今の料金（金額の正本の場所・料金表・最大台数での請求額・卸価格・粗利）に書き換え、5/7 の設計とこの §9 にあった LP 時代の設計は「旧設計（参考）」の章へ移した（決定8）。数字は 12/12 時点の写しと明記
- 見張り: `scripts/test-partner-doc.mjs`（20件。正本と設定をありえない値に差し替えて、出力の金額がその値と計算した粗利だけであることも確かめる）・`scripts/guard-ledger.mjs` の `partner-doc-price-single`（N10: 「説明資料の金額」の印から最後まで〔コメント行を除く〕に ¥1〜9・3桁区切り・4桁以上の数字〔年は除く〕が無いこと、ファイルに「パススルー」が無いこと）・画面テスト（`scripts/ui/screens.test.mjs` の `runPartnerBrief` 4件: 卸価格が無いと作らずに知らせる・入れると表と粗利が出る）
- 呼び名（「認定事業者」→「認定パートナー」）は PDF では今回は変えない（第2段の言葉の回。12/12 次田さん「認定パートナーに統一」）。新しく足した知らせの文にも旧称は使っていない
- 出すもの: Hosting admin（`partner-doc.js`・`partner-admin.js`・`partner-admin.html`）。Functions・ルールは変えていない

**2026-12-12 設定を読めなかったら黙らない（CRM改良 2-3・ズレ一覧 M6・W1・決め事台帳 D-MONEY-28・D-UX-05・計画書の決定29）**
- 設定（`appConfig/settings`）の読み込みは `admin/js/settings-load.js` の `readSettings(() => getDoc(doc(db,"appConfig","settings")))` に1つ。返り値は `{ data, error }`
  - 文書が無い（まだ保存されていない）→ `data:{}`・`error:""`。項目ごとの既定値で動く（**本番の設定に `letterpackFee`・`yupackTable` は保存されたことがなく、送料はコードの既定値 `supply-pricing.js` で計算している**。料金・送料設定の画面も同じ既定値を出すので表示と計算は合っている）
  - 読めなかった（通信・権限のエラー）→ `data:{}`・`error` に理由（code → message → 「不明なエラー」）
- 読めなかったときの扱い（前は `try{…}catch(_){}` で黙って `{}` にし、直送の単価が `unitPriceFor`＝AB Circle の仕入値に、送料・発注者・経理の報告先が既定値になり、振込先の無い請求書が出た）
  - 出荷・請求（`supply.js`）: 起動時に `settingsError` を持ち、画面の上の帯 `#settingsBanner` に `settingsBannerText` を出す。入口の関数（`openOrder`・`saveOrder`・`sendConfirmedOrder`・`openShip`・`saveShip`・`saveShipEdit`・`requestDraftShipment`・`reselectAndRequest`〔下書きへ戻す前〕・`openShipTypeModal`・`doChangeShipType`・`shipFromOrder`・`prefillShipFromCase`）の頭で `settingsBlocked(何を)` が alert を出して止める。一覧の表示は止めない（経理への報告・発送の段の表示は既定の設定で出る。帯に一言書いてある）
  - メール4つ（`confirmOrder`・`openDunning`・`openInvoiceReport`〔請求済にする・経理への報告〕・`openGuideMail`）: 開くたびに読み直し、読めなければ開かない（`settingsBlockMessage`）。読めたら `settingsRecovered` で `appSettings` を新しくし、帯を消す（自然に直る）
  - 料金・送料設定（`pricing.js`）: 表は既定値のまま見せるが、保存と「確定値をセット」のボタンを押せなくし、`#settingsLoadError` に知らせる（`save` の頭でも止める）。前は読めないまま保存すると既定値で本番の卸価格・送料を上書きした
  - 印刷（`supply-print.js`）: 請求書・領収証・返金明細書・発注書・宛名は、書類の代わりに知らせを出し、印刷ボタンと Ctrl+P を止める（知らせを印刷させない）。宛名の印刷（`letterpack-print.js`）も同じ。認定事業者（`partner-admin.js`）は 2-2e の `appSettingsError` をこの部品で埋める
- 範囲外（今までどおり黙って既定値）: 案件の一覧の紹介元・申請期限の帯、ホームの申請期限の帯、練習モードの代役。**カンバン・案件詳細は設定から `orderByConsent`（承諾書のサイン＝発注）も決めており、読めないとスイッチがオフ扱いになる**（ズレ一覧 N11）。協定書は設定を読めなくても作られ、甲の所在地が仮の文字になる（N12）
- 一覧・カンバン（W1）: `onSnapshot` 4か所にエラー用の引数を付けた。案件を一度も読めていなければ読み込み中の表示を「案件を読み込めませんでした」に差し替え、一覧は描かない（`casesLoadFailed`。絞り込みで「0件」に見せない）。一度読めたあとの失敗は「表示は古いままです」と toast。事業所・重複の確定の失敗は案内（toast）だけ
- 見張り: `scripts/test-settings-load.mjs`（12件）・`scripts/guard-ledger.mjs` の `settings-load-single`（M6）と `snapshot-error-handler`（W1・既知のズレから外した）・画面テスト（`scripts/ui/screens.test.mjs` の `runSettingsFailed` 8件。`settings-load.js` を「いつも読めなかった」を返すものに差し替えて、帯・新規出荷/新規発注の止め・一覧が見えること・料金・送料設定の保存の止め・請求書が出ないことを見る）。一覧・カンバンの失敗表示は画面テストで見ていない（onSnapshot を失敗させる手段が無い）


**2026-12-13 人を選ぶ部品を1つに（CRM改良 2-4a・ズレ一覧 P1・P2・P7・決め事台帳 D-ROLE-03・D-ASSIGN-03・D-SORT-02・計画書の決定32）**
- 人を選ぶプルダウンの決まりは `admin/js/people-pick.js` に1つ（import は `role-rules.js` だけ・node で読める）。`peopleChoices(users, PURPOSE.X, opts)` → `[{ id, name, user, kept? }]`、`peopleOptionsHtml(users, PURPOSE.X, { ...opts, blankLabel })`、並びだけの `sortPeople(list, myId)`
  - `ASSIGNEE`（担当営業）: 有効（`active === true`）なスタッフ・管理者・ロール未設定。練習生・閲覧のみ・倉庫は出さない
  - `PERFORMER`（実施者）: 担当営業と同じ。`opts.mode === "training"` のときだけ練習生も（決定32）
  - `TRAINER`（トレーナー）: `opts.trainerIds`（名簿。`support-evaluation.js` の `trainerIds(users, rosterIds)`）にいて、有効なスタッフ・管理者・ロール未設定
  - `PICKUP`（持ち出す人）: 有効なスタッフ・管理者・倉庫（以前の「項目が無ければ有効」から `active === true` に。サーバーと同じ）
  - 並びは自分（メールの大文字小文字を区別しない）→ 名前順。いま選ばれている人が候補から外れていても消さず、「（無効）」「（練習生）」「（閲覧のみ）」「（倉庫）」「（トレーナー名簿にいない）」を付けて末尾に残す（users にいなければ `fallbackName`＝案件に入っている氏名）
  - `opts.practice`（練習モード）: 練習用の名簿（自分と架空の人・ロールも名簿も無い）なので、ロールとトレーナー名簿では絞らない
- 使う所: 案件詳細の担当営業（`case-detail.js` の `renderAssigneeSelect`）／実施の記録の実施者・トレーナー（`support-checklist.js` の `fillPerfOptions` → `support-performance.js` の `fillPeopleSelect(…, pick)`。区分を変えたら `syncPerfMode` が選んでいる人を保ったまま作り直す。トレーナー名簿が届いたらもう一度作る。`rosterIds` の宣言は実施の記録の上へ移した）／出荷・請求の持ち出す人（`supply.js` の `loadPickupUsers`）／育成コースの担当トレーナーの候補（`learning.js` の `trainerOptions`。絞り込みはサーバーの `buildAssign` と同じ `isCandidateUser` のまま、並びだけ `sortPeople`）
- 保存の前にも確かめる: `buildPerformance` は、実施者が練習生（users のロール）で区分がトレーニング以外ならエラー（練習モードの名簿はロールが無いので止まらない）。人はメールの大文字小文字を区別せずに探す（職員一覧を読めなかったときは確かめられない。データのルールでは止めない）
- 選択欄の作り直し（`fillPeopleSelect`）: 一度作った欄（`data-people-built`）で keepCurrent のときは、わざと空にした選択も保つ（区分を変えたら保存済みの人に戻る、を起こさない）。いまの人が候補にメールの大文字小文字だけ違って入っているときは、その行の値をいまの値にそろえる（2行出さない・値を書き換えない）
- 範囲外で見つけたずれ: 育成コースの担当トレーナーの候補とサーバーの割り当ては `isCandidateUser`（active が false でなければ有効）のまま＝ズレ一覧 N13（2-4b）→ 2-4b で直した
- 範囲外: 担当の絞り込み（`assignee-filter.js`）は案件から作る別物（自分は専用の行・ほかは名前順のまま）。バッジ台帳の付与の相手（P3）・新規ユーザーの既定（P5）・一覧の列（P6）・付与の失敗の理由（R7）・バッジ→スタッフ（決定30）は 2-4b
- 見張り: `scripts/test-people-pick.mjs`（16件）・`scripts/test-save-mode.mjs`（職員にロールと有効を入れた）・`scripts/test-role-rules.mjs`（2-4 に回した行から supply.js を外し、戻っていないことを確かめる）・`scripts/test-supply-wiring.mjs`（持ち出す人は PICKUP）・guard-ledger の `assignee-role-filter`（P1・部品を import して練習生などが出ないことを確かめる形に直し、既知のズレから外した）と `people-pick-single`（P2/P7・新規）・`role-literal-count` の上限 10→9（supply.js の1件を部品へ）・画面テスト（担当営業の候補・実施者の候補が区分で変わる・トレーナーの候補＝初期データに名簿〔管理者・スタッフ・練習生〕を入れて、練習生が出ないこと・練習モードで担当営業とトレーナーの候補の先頭が自分）
- 出すもの: Hosting admin のみ（`people-pick.js` 新規・`case-detail.js`・`support-checklist.js`・`support-performance.js`・`supply.js`・`learning.js`・`manual.html`）。Functions・ルールは変えていない

**2026-12-13 独り立ちバッジとロール（CRM改良 2-4b・ズレ一覧 P3・P4・P5・P6・R7・N13・決め事台帳 D-ROLE-01・02・15・計画書の決定30・31）**
- バッジを付けられる相手は有効な練習生だけ（決定31）。バッジ台帳の候補は `people-pick.js` の `PURPOSE.BADGE`（`opts.excludeIds`＝バッジを持っている人）、保存の前は `support-evaluation.js` の `buildGrant` が止める（相手を大文字小文字を区別せずに探し、`userId` は users の文書ID にそろえる）。`ctx.practice`（練習モードの名簿・ロールなし）のときはロールを見ず、有効かどうかだけ見る。データベースのルールでは相手のロールを確かめない（決定30 のとおりルールはそのまま）
- バッジ → スタッフ（決定30）: `functions/badge-role-watch.js` ＋ `functions/index.js` の `onSupportBadgeCreated`（`onDocumentCreated`・`supportBadges/{badgeId}`・`(default)` だけ・asia-northeast1・`SA_BATCH`）。トランザクションで users を読み直し、`planRoleChange` が「有効な練習生」と言ったときだけ `role: "staff"` と `roleChangedFrom: "trainee"`・`roleChangedAt`・`roleChangedByBadge`（badgeId・認定した人・付与日・根拠）・`updatedAt` を書く。スタッフ・管理者・閲覧のみ・倉庫・停止中・users にいない人は何もしない。何度呼ばれても同じ。users の文書ID は小文字なので、バッジの userId が大文字まじりでも小文字の文書を見る（新しく作らない）。Chat には知らせない。作った人（`grantedById`）がいまのトレーナー名簿（`appConfig/supportTrainers` の ids・大文字小文字を区別しない）にいなければ変えない（名簿の文書が無いときも変えない）。ルールは相手のロールを確かめないので、名簿の人が画面を通さずに作った記録でもロールが上がる経路になる＝ここで一段重ねる。だれのバッジで上がったかは users の `roleChangedByBadge` で監査できる。一時的な失敗は投げ直して再試行（`retry: true`）
- ⚠️ 出す順番: Functions の `onSupportBadgeCreated` を先に出してから Hosting を出す（画面は「自動でスタッフに変わる」と書くので、関数が無いあいだに付けた練習生は変わらない）。12/13 時点で「バッジがあるのに練習生のまま」の人は本番0人（読み取りで確認）。変更より前の分を直す移行は要らない
- 文言は部品に: `confirmGrantText`（付けるときの確認。練習生は「付けたあと自動でスタッフに変わります」、練習モードは「ロールは変わりません」）・`roleAfterGrantText`（付けたあと・練習生のときだけ）・`grantErrorText`（失敗の理由・R7: permission-denied＝名簿にいない／ログイン切れ、unavailable・deadline-exceeded＝通信、そのほかはコードかメッセージ）。バッジ台帳と評価シート（`support-checklist.js`）の両方から使う。以前の「ユーザー管理でロールを『スタッフ』に変えてください」の案内は消した
- ユーザー管理: 新しく作る人の既定は練習生（`roleForForm`。いまの人はいまのロール・未設定はスタッフ）、選択欄の `selected` も練習生（P5）。一覧に「独り立ち」の列（本番の `supportBadges` を読み、付けた人は「済」と付与日・P6）。バッジ台帳に「ロール」の列（いまのロール。停止中は「（停止）」、users にいなければ「（ユーザー管理にいない）」）。ロールの表示名は `role-rules.js` の `ROLE_LABEL`・`roleLabel`
- ユーザー管理の「状態」の欄と編集の初期値も「有効は `active === true` のときだけ」に（以前は項目が無ければ有効と表示。本番で項目の無い人は0人・12/13 読み取り）。育成クイズ T1-05 を「付けると自動でスタッフに変わる。変わらないときは管理者へ」に改めた
- N13: `trainer-rules.js` の `isCandidateUser`・`staleRosterEntries`・`buildAssign` の「有効」を `active === true` のときだけに（サーバーの写し `functions/trainer-rules.mjs` も同じ・`scripts/check-shared-sync.sh`）。育成画面の割り当ての対象は `isAssignableLearnerRole`（ロールの直書きを消した）
- 見張り: `scripts/test-badge-flow.mjs`（13件）・`scripts/test-badge-role-emu.mjs`（エミュレータ・17件・test-all の2段目）・`scripts/test-support-evaluation.mjs`（相手を練習生に）・`scripts/test-role-rules.mjs`（2-4 に回した行は空・`badges.js`・`support-evaluation.js` を書き換えた画面に）・guard の `new-user-trainee`（P5・既知から外した）・`badge-target-trainee`（P3）・`badge-role-watch`（P4）・`role-literal-count` の上限 9→6・画面テスト（バッジ台帳の候補・ロールの列・確認と付けたあとの文言／ユーザー管理の既定と「独り立ち」の列）
- 出すもの: Functions の `onSupportBadgeCreated`（新規・`--only "functions:onSupportBadgeCreated"` で列挙）と、`trainer-rules.mjs` を読む `trainer.js` の Callable 7本（`trainerSaveCriteria`・`trainerRecordTalk`・`trainerCourseSubmit`・`trainerCertify`・`trainerRevoke`・`trainerAssign`・`trainerMyAssignment`）。Hosting admin（`badges.js`・`badges.html`・`users.js`・`users.html`・`support-checklist.js`・`support-evaluation.js`・`people-pick.js`・`role-rules.js`・`trainer-rules.js`・`learning.js`・`manual.html`）。ルールは変えていない

**2026-12-13 並び順の決まり（CRM改良 2-5a・ズレ一覧 S1〜S4・決め事台帳 D-SORT-01・02）**
- 正本: `admin/js/sort-rules.js`（純粋関数）。`sortPrefsNorth`（都道府県は `area.js` の `PREFECTURES` の順＝北から・知らない名前は末尾）／`sortCitiesByPref`（市町村は都道府県の北から順・県の中は名前順・同じ名前は北の県の位置に1つ）／`sortByName`（名前順・名前なしは末尾）／`defaultOrderer`（発注者一覧にログインした人がいればその人・いなければ先頭。名前は NFKC＋空白除去で照合）
- 使う場所: 案件一覧の都道府県・市町村（`cases.js` の `populateAreaFilters`）、予定表の都道府県（`schedule-core.js` の `prefecturesOf`）、出荷の画面の認定パートナーのプルダウン3か所（`supply.js` の `partnerOptionsHtml`）、発注の発注者（`supply.js`・ログインした人の名前は `gateRole` が返す users の `name` と Google の表示名）
- 次田さんの決定（12/13）: 2-5 は並び順（2-5a）と検索（2-5b）に分ける／都道府県を選ぶ前の市町村は県名を添えない／発注者は一覧にいなければ先頭／打って絞れる選択欄は「今のプルダウン＋絞り込みの入力欄」（2-5b）
- テスト: `scripts/test-sort-rules.mjs`（18件）。`test-schedule.mjs` の都道府県の期待値を北からに直した
- 出すもの: Hosting admin だけ（Functions・ルールは変えていない）

**2026-12-13 検索の決まりと打って絞れる選択欄（CRM改良 2-5b・ズレ一覧 S5〜S7・決め事台帳 D-SORT-03）**
- 正本: `admin/js/search-rules.js`（純粋関数）。`normalizeSearch`（NFKC → ひらがなをカタカナに → 小文字 → スペース・ハイフン類を除く。長音「ー」は数字に挟まれたときだけ除く）／`matchesSearch`（スペース区切りの言葉が全部当たれば true・1語は1項目の中で探す）／`caseSearchFields`（事業所名・法人名・担当者名・種別・案件番号〔#付きも〕・電話〔案件と事業所〕・事業所番号〔案件と事業所〕・市町村）／`filterOptions`・`showFilterFor`（10件以上）
- 使う場所: 案件一覧（`cases.js` の `matchFilters`）・カンバン（`kanban.js`。事業所を `onSnapshot` で読むようにした・読めなくても案件は出す・市町村は `areaOf` で住所から推測）・事業所の一覧と統合先の検索（`offices.js`）
- 打って絞れる入力欄: `admin/js/select-filter.js` の `attachSelectFilter`。今のプルダウンの前に入力欄を足し、打つと選択肢を減らす（値が空・"__" で始まる選択肢と選んでいる値は残す・見出し optgroup は残す）。ほかのコードが選択肢を作り直したら覚え直して文字を消す。選択欄が disabled なら入力欄も disabled。付けた場所: 案件一覧の担当・市町村、カンバン・事業所の担当、出荷の認定パートナー3か所（`orderPartnerSelect`・`shipPartner`・`stcPartner`）
- テスト: `scripts/test-search-rules.mjs`（46件）・画面テスト（案件一覧で、ひらがな・全角・案件番号・複数語の検索と、入力欄の部品を実際のブラウザで動かす）
- 出すもの: Hosting admin だけ（Functions・ルールは変えていない。カンバンの offices の読み込みは今のルールで許されている）

**2026-12-13 言葉（その1）: 写しと説明のずれを直す（CRM改良 2-6a・ズレ一覧 M9・M11・M12・W2・W6・W7）**
- 次田さんの決定（12/13・9件とも推奨どおり）: 2-6 は 2-6a（写しと説明）→ 2-6b（呼び名の統一と用語集 `docs/CRM_用語集.md`）→ 2-6c（書類の人名を設定へ・ホームのリンク）の3本。用語集は文書1本を正本にし、画面の言葉の定数ファイルは作らない（使わない言葉は guard-ledger で数える）
- ステータス名（M9）: 正本は `constants.js` の `STATUS_LABELS`・`PHASES`。`report.js` は import する。案件詳細の選択肢は `case-detail.js` の `fillStatusOptions` が読み込みの最初に作る（`case-detail.html` に option を書かない）。Functions の `notify-text.mjs` は import できないので写しのまま（`test-notify-text.mjs` が一致を確かめる）
- 日付（M11）: 画面のコード（admin/js・js）の日付・時刻の `toLocale*String` はすべて `timeZone: "Asia/Tokyo"`。端末の時計の設定がずれていても日本の日付で出る。CSV のファイル名の日付は0埋め（`20261213`）。Functions に日付の整形は無い（数値の桁区切りだけ）
- 協定書（M12）: 第6条と説明資料の粗利の説明を「接続サポート等経費（伴走支援費）」に。書き方の直しで、すでに結んだ協定書は結び直さない（決定4）
- マニュアル（W2・W7）: 出荷の画面のタブは「在庫・商品」「発注（→AB Circle）」。メニューの「在庫・発注」は画面の名前を変えず、マニュアルを実際のタブ名に合わせた（決定5）。MANUAL.md と `admin/manual.html` は別々に手で書いているので、「最終更新:」の先頭の日付が同じことを見張る（1本化は改修のあとのマニュアル・動画の直しのときに決める・決定9）
- ステータス欄の説明（W6）: 失注＝理由を選ぶ／案件完了＝取りこぼしがあれば確認／8より前から8〜12へ進める＝請求書・発送の漏れがあれば確認（isFinishingSupport。はじめてかどうかは見ない）／承諾書の流れがオンなら受注前の案件は手で進められない（管理者は理由を書く）
- 見張り（guard-ledger）: status-options-single・date-jst・partner-doc-fee-name・manual-supply-tabs・status-tip・manual-twin-date を足した。既知の穴から status-labels-single を外した
- 残したもの: getFullYear・getDate で組み立てる日付5か所（端末の時計のまま・第3段の候補）／MANUAL.md の「出荷」タブの正式な名前（「出荷（→認定事業者・事業所）」）は 2-6b でタブ名を認定パートナーに直すときに合わせる
- 出すもの: Hosting admin だけ

**2026-12-13 言葉（その2）: 呼び名の統一と用語集（CRM改良 2-6b・ズレ一覧 W3・W4・決め事台帳 D-ROLE-11・D-NAME-11・X-03）**
- 用語集 `docs/CRM_用語集.md` を作った（正本・決定3）。言葉の値の正本はステータス名＝`constants.js`、伴走支援費の呼び名＝`support-fee-names.js` のまま
- 「認定事業者」→「認定パートナー」（決定7）: 画面（admin の HTML・JS）・公開ページ（index.html ほか）・Functions の Chat とメールの文面・MANUAL.md・画面内マニュアル・テストの期待値。置き換えないもの: 過去の記録（docs・HANDOFF・技術メモの経緯・マニュアルの変更履歴の行と「最終更新:」の行）・承諾書の固定した版・コードの中の名前（`partnerOrders` など）。協定書 第9条は「認定パートナー（旧称：認定事業者）」
- 状態5「担当者決定」→「担当営業決定」（決定6）: `constants.js` と `functions/notify-text.mjs`（写し）。データは番号なので表示だけ。前の名前で残った対応記録（「ステータス変更 → 担当者決定」）は `STATUS_LABEL_ALIASES` で同じ状態として読む（`case-progress.js` の `stageSince`＝進み具合の日数）
- 見張り: partner-name-count（数→0件の判定に）・status5-name・glossary-exists。マニュアルの変更履歴の行と最終更新の行は `isHistoryLine` で数えない
- 画面内マニュアルの FAQ「「認定事業所」「認定事業者」と「認定パートナー」は同じものですか？」は呼び名の移り変わり（9/6・12/13）を書くので、見張りでは数えない（`data-old-names`）
- 残したもの: 解説動画 U5 の中身（ナレーション・字幕）は旧称のまま。題名を「認定パートナー（旧称：認定事業者）とのやりとり」にした。作り直しは改修のあとのマニュアル・動画の直しで
- 出すもの: Hosting admin・Hosting lp（index.html）・Functions（notify-text.mjs と、文面に呼び名がある関数）

**2026-12-13 書類の人名を設定へ（CRM改良 2-6c・決め事台帳 D-ORDER-12）／HTML のエスケープを1つに（CRM改良 2-7・D-UX-10）**
- 書類の人名は `appConfig/settings` から読む（`admin/js/doc-people.js`）: 発注書 `poIssuerRep`・`poOrderers`・`poSealText`／見積書の担当（担当営業が未割当のとき）`quoteDefaultStaff`／説明資料の連絡先 `partnerContactName`・`partnerContactEmail`・`partnerContactPhone`。空なら書類を作らず知らせる。練習DBは `functions/practice.js` が架空の名前を入れる。見張り doc-people-from-settings
- エスケープは `admin/js/html-escape.js` の `esc` 1つ（`& < > " '`・null と undefined だけ空）。公開の承諾書ページ `js/order-consent-page.js` だけ写しを持つ。見張り escape-fn-count
- **本番反映（12/13 11:53〜11:57 JST・2-5a〜2-7 まとめて）**: 設定の4項目 → Functions 7本（状態名を使う `dailyFollowup`・`previewDailyFollowup`・`onCaseAssigned`・`onConsentSigned`／エラー文の `setShipmentDiscount`／練習DBの `resetPractice`・`nightlyPracticeReset`）→ 練習DBの設定6項目 → Hosting admin → Hosting lp。ルールは不変。詳細と戻し先は HANDOFF.md の 12/13 の節
- lp の JS は `Cache-Control: immutable`（1年）なので、中身を変えたら読み込み側の `?v=` を上げる（2-7 で `order-consent-page.js?v=20261213a`・テスト2本が版を確かめる）

## §C16 マニュアルに「よくある質問（伴走支援）」の節（2026-11-15・ブランチ `feat/support-faq`）

- `admin/manual.html` に章 `ch-sfaq`（目次・検索・開閉・印刷は既存の仕組みのまま）。**正本は `02_ケアプー事業/_共通/伴走支援FAQ/` の Markdown**（更新はそこ・CRM は写し）。載せるのは「回答あり／一部回答あり」の14件と「最近の注意」（証明書）だけ。要確認の10件は載せない。個人名・事業所名・地名は一般化。テスト `scripts/test-manual-support-faq.mjs`（6）。ケアプー記録・社内ポータルはリンクだけ（写しを持たない）

## §C17 助成金の内訳B の呼び名「接続サポート等経費（伴走支援費）」（2026-11-15・ブランチ `fix/shienhi-naming`）

**決定（次田さん 11/13・ブランドポリシー）**: 事業所に出る書類・画面・メールでは、助成金の内訳B「接続サポート等経費」を **「接続サポート等経費（伴走支援費）」** と書く（括弧書きで「伴走支援費」を必ず添える）。手順書で申請画面の入力欄を指すときは **「介護情報基盤との接続サポート費用（伴走支援費）」**。理由: 「接続サポート」だけだと業者が全部やるイメージになる／申請画面・領収書の用途は「接続サポート等経費」なので、照らし合わせられるよう残す。**社内の CRM 画面（出荷・見積もりの管理・活動の記録・Chat）はこれまでどおり「伴走支援費」**。

| 区分 | 呼び名 | 正本の定数（`admin/js/support-fee-names.js`） |
|---|---|---|
| 事業所向け（見積書・領収証の用途区分と但し書き・承諾書・見積もりページ・LP） | 接続サポート等経費（伴走支援費） | `SUPPORT_FEE_LABEL` |
| 手順書の申請画面の欄 | 介護情報基盤との接続サポート費用（伴走支援費） | `SUPPORT_FEE_GUIDE_FIELD` |
| 領収証の集計欄・手順書の「領収証のどこか」 | 接続サポート等経費（伴走支援費）の合計（対象B） | `SUPPORT_FEE_TOTAL_LABEL` |
| 出荷の明細の品名（請求書・領収証にそのまま出る） | 接続サポート等経費（伴走支援費・補助対象N台） | `supportFeeItemName(n)` |
| 任意の金額の行の品名の初期値 | 接続サポート等経費（伴走支援費） | `DEFAULT_MANUAL_NAME`＝`SUPPORT_FEE_LABEL` |
| PM 値引きの行 | 接続サポート等経費（伴走支援費）の値引き | `pm-discount.js` の `PM_DISCOUNT_NAME`（11/13 から） |
| 社内 | 伴走支援費 | `SUPPORT_FEE_INTERNAL`（参照用） |

- **写し**（import できない場所）: `functions/support-fee-names.js`（CommonJS。`shipmentItemsFromQuote` が同期で使うため require できる形）・`js/order-consent-page.js` の `SUPPORT_FEE_LABEL`（公開ページは外部を読まない）・`mitsumori.html`／`index.html` の直書き。一致は `scripts/test-support-fee-names.mjs`（29件）が確かめる
- **品名で行を見分けない**: 伴走支援費の行は sku `support-fee`（値引きは `discount`）。B 区分の振り分け（`subsidy-amounts.js` の `B_SKUS`）・在庫の扱い（`nonStock`）・PM 値引き（`pm:true`）は品名に依存しない。**保存済みの出荷の品名（旧「伴走支援費（補助対象N台）」「伴走支援費」）は書き換えず、表示のとき新しい呼び名にそろえる**: `displaySupportFeeName(item)`（正本 `support-fee-names.js`・写し `functions/support-fee-names.js`）を請求書（`invoice-doc.js` の明細）と領収証の初期明細（`subsidy-amounts.js` の `receiptRowsFromShipment`）で使う。対象は sku `support-fee` かつ manual でない行で、品名が `^伴走支援費(（補助対象\d+台）)?$` に当たるときだけ（任意の金額の行・人が直した品名はそのまま）。品名の無い行の既定名は `SUPPORT_FEE_LABEL`。発行を記録した領収証（保存した明細）は保存値のまま。古い出荷の台数の逆引き（`supply.js` の `/補助対象(\d+)台/`）が新しい品名でも効くよう「補助対象N台」を残した
- **表記ゆれの検査**: 事業所向けファイル（`quote-doc.js`・`quote-group-doc.js`・`invoice-doc.js`・`subsidy-guide.js`・`js/order-consent-page.js`・`mitsumori.html`・`index.html`）と `supply-print.js` の領収証の範囲から、コメントを除いて「伴走支援費」単独・「接続サポート費用」単独・「接続サポート等経費」単独（「」で公式の呼び名を引用しているところは除く）・「接続サポート費」を探す（陽性対照つき）
- **折り返し**: 合計欄は見積書（`.qdoc-totals`）330px・見積もりページ（`.est-totals`）を 270px → 330px（`max-width:100%`）にそろえた（ヘッドレス Chrome で実測。270px だと2行）。手順書は描画して各ページの中身の高さ・金額表の行の高さが変更前と同じことを実測。`scripts/quote-cover/build.mjs`（合計見積もりの案内）も検査の対象。帯グラフの中の文字だけは幅が足りないため「伴走支援費」のまま（凡例は統一形・テストの除外は1か所だけで実在を確かめる）。描画の確認: 手順書6ページ・見積書3通りを変更前後で PNG に（`/tmp/shienhi-guide-after/`）、手順書は scrollHeight＝clientHeight・最後の行が下余白の内側、見積書の合計欄は全行1行
- 承諾書の固定値（`scripts/fixtures/order-consent-quotes-before-pm.json`）は直す前のまま残し、テストで「うち伴走支援費」→「うち接続サポート等経費（伴走支援費）」の1か所だけ置き換えて比べる。`js/order-consent-page.js?v=20261115c`
- 出すもの: Functions `acceptQuote`・`staffAcceptQuote`・`reviseQuote`（出荷の下書きの品名）・`resetPractice`・`nightlyPracticeReset`（練習データの品名）＋ Hosting admin・lp。firestore.rules・estimate-pricing.js（3か所）は変えていない

## §C18 セキュリティ点検と修正 A2・A3・B1（2026-11-18・本番反映済み）

**きっかけ**: 2026-11-06 に総務省・内閣官房 国家サイバー統括室（NCO）が出した「個人情報の漏えい等につながる不正アクセスへの対策」の依頼。ケアプー系は先に対応済み。LP と CRM（kjk-tadakayo）にも同じ3本柱で点検をかけた。報告書: `06_介護情報基盤事業/docs/セキュリティ点検_LP_CRM_20261118.md`（重大なし／侵入の跡なし／高3件・中・低あり）。

| 項目 | 直したこと | 場所 |
|---|---|---|
| **A2 踏み台メール** | `webhookMitsumori`→`sendQuotePdf` に渡された添付（base64）を、①先頭が `%PDF-` ②5MB 以下（本番の見積書の最大は約1.16MB）③base64 の文字だけ、で検査してから保存・送信。**送り先は、その見積もりに保存した contactEmail だけ**（リクエストの `to`・`cc` は読まない）。メールの共通部分（From/To/Cc/件名）から改行・制御文字を除く（Cc ヘッダー注入も同時に塞いだ）。添付の種類は `application/pdf` 固定。見積もり作成時に名前・住所などの1行の欄は改行を除き長さに上限（住所200・都道府県10・郵便番号10・名前100 ほか）。 | `functions/quote-mail-guard.js`（新）・`functions/index.js` |
| **A3 XSS** | 見積もり画面の郵便番号・住所・担当者名・電話・メールを `esc()` 経由で表示。`esc()` が `'` も変換。 | `mitsumori.html` |
| **B1 依存部品** | `npm audit fix`（`--force` なし）。緊急2・重要5 → 0・0（中11は firebase-admin 14／functions 7 への版上げが要るため C4 で別に）。 | `functions/package-lock.json` |

- **経緯（宛先の決め方）**: 最初「案件の登録アドレスに固定」にしたが、独立レビューで「継続リンク（`?t=`）で見積もり画面のメール欄を書き換えると、画面に出したアドレスと違う宛先に届く」と分かり、**「見積もりに保存したアドレス」に戻した**（画面の表示と必ず一致）。宛先固定は「リクエストで差し替えられない」ことが目的で、新しい案件を匿名で作れる点は変わらないため、踏み台の根本対策は下の未対応のとおり。
- **画面の変更**: 複数事業所まとめて送る処理で、サーバーが送れなかったとき（`mailed:false`）も「お送りしました」と出ていたのを、`mailed===true` か `status==='already'` のときだけ出し、送れなかったときは既存の失敗の文言を出すようにした（`mitsumori.html`）。
- **テスト**: `scripts/test-quote-mail-guard.mjs`（17）・`scripts/test-quote-mail-emu.mjs`（53・エミュレータ／変更前のコードでは19/44 で落ちる＝穴を検出）。`scripts/test-all.sh` は普通 60・エミュレータ 11 すべて合格。A3 は手元のブラウザで悪意ある値を入れ、実行0回・差し込み要素0個を確認。
- **本番反映**: Functions 44本を列挙して出し（`--only` の列挙・`functions/.env` を作業コピーに置いてから）、Hosting lp は Preview チャンネル `verify-sec-1118` で配信物のハッシュが手元と一致することを確かめてから live へ昇格。本番で `webhookMitsumori`・`sendQuotePdf` が空の入力に 400 を返すことを確認（ログイン不要の入口が壊れていない）。
- **未対応（次の改修）**: ①**送信数の上限と、PDF をサーバーで作る形**（A2 の本命。いまは「中身が PDF なら、どこへでも送れる」点が残る）②**A1: App Check の強制**（本番は `APPCHECK_ENFORCE=false`。6/7 に観察モードへ戻した理由を確認してから）③`?t=` を URL から消す処理（読み込み直しで引き継ぎが切れるおそれ）④長すぎる入力の切り捨てを画面で知らせる（画面の maxlength）⑤B2 確認用 URL の片付け・B3 Storage ルール（職員の登録・停止を見ていない）・B4 データの自動削除（期間は次田さんが決める）・B5 Webhook URL の置き場・C1〜C8。
- **操作性**: 職員・お客様の操作は変わらない。変わる点は3つだけ — ①継続リンクでメール欄を書き換えた場合も、見積書は画面に出したアドレスに届く（変更前と同じ）②複数事業所まとめて送って失敗したとき、「お送りしました」と誤表示せず失敗の文言が出る ③名前・住所などに極端に長い入力（101文字以上など）があると CRM に切れて保存される（画面と PDF には全文）。

## §C19 見積書メールの1日の送信数の上限（2026-11-18・セキュリティ点検 A2 ②・2026-11-19 本番反映済み）

**目的**: 公開の見積もりの入口から、タダカヨの名前で大量にメールを送らせる（踏み台）のを抑える。§C18 で「宛先は見積もりに保存したアドレスだけ・添付は本物の PDF だけ」にしたが、新しい見積もりは匿名で作れるので、回数の上限で残りを塞ぐ。仕様は次田さん承認済み。

| 項目 | 内容 |
|---|---|
| 対象 | 公開の入口 `sendQuotePdf` の見積書メール**だけ**（お客様が見積もり画面で「メールで受け取る」を押したとき）。職員が CRM から送るメール（`resendQuoteMail`・`sendCaseEmail`・請求書・発注・出荷連絡など）、見積書の作成、LP の問い合わせ、承諾書、Chat 通知には**かけない** |
| 上限 | ①**同じ宛先へ1日（JST 0:00〜24:00）30通** ②**公開の入口の全体で1日150通**。定数 `QUOTE_MAIL_DAILY_PER_RECIPIENT`・`QUOTE_MAIL_DAILY_TOTAL`（`functions/quote-mail-ratelimit.js`）。変えるときはここだけ直して `sendQuotePdf` を出し直す |
| 数え方 | **送信の直前に Firestore のトランザクションで予約**（同時のリクエストでもすり抜けない）。送信に失敗したら予約を戻す（失敗は数えない）。まとめて1通で送る経路（`pdfs[]`）は1通。`mail:false`（保存だけ）・2回目（`already`）は数えない。宛先は小文字・前後の空白を除いて数える |
| カウンタ | `_rateLimit/quoteMail_YYYYMMDD`（全体・`count`・`alertedAt`）／`_rateLimit/quoteMail_YYYYMMDD_<宛先の SHA-256 の先頭16文字>`（宛先別）。**アドレスそのものは文書IDにも中身にも入れない**。どちらにも `expiresAt`（その日の終わり＋7日）。**TTL の設定はまだ**（張るなら `_rateLimit` の `expiresAt`） |
| 上限を超えたとき | メールは送らない。**見積書は作る・保存する・画面に出す**（PDF は画面から保存できる）。応答は `status:"ok", mailed:false, mailError:"rate_limited_recipient"｜"rate_limited_total"`（予約そのものが失敗したら `rate_limit_error`＝送らない側に倒す）。見積もりの `mailError` には職員向けの文（「同じ宛先への1日の送信上限（30通）に達したため…」）を残す＝CRM の「記録の抜け」に出る |
| 画面（`mitsumori.html`） | `mailError` が `rate_limited_*` のときだけ「本日はメールでお送りできる件数の上限に達したため、お見積書をメールでお送りできませんでした。お手数ですが、右上の「PDFダウンロード」から保存してください（内容はタダカヨにも届いています）。」。それ以外の失敗は従来の文言のまま |
| 警報 | **全体の上限で最初に止めた1回だけ**（その日1回。予約のトランザクションで `alertedAt` を立てるので並列でも1回）Chat に「⚠️ 見積書メールの1日の上限（150通）に達しました。公開の入口からの送信が異常に多い可能性があります（YYYY-MM-DD）」。宛先・個人情報は入れない。投稿先は設定の **PM**（`pmChatWebhookUrl`）、空・停止なら **CRM 通知**（`chatWebhookUrl`）。`sendQuotePdf` の SA（fn-mail-sa）は Secret `CHAT_WEBHOOK_URL` を読めないので、設定の URL だけを使う。失敗しても本体は止めない。宛先別の上限は警報なし（ログだけ） |
| ログ | 上限で止めたとき `console.warn`（理由・日付・伏せ字の宛先 `a***@d***.jp`） |
| テスト | `scripts/test-quote-mail-ratelimit-emu.mjs`（66・エミュレータ・`test-all.sh` の2段目）。30/31通・別の宛先・全体150・並列（同じ宛先40件→30件／130通済みの日に別々の宛先40件→20件・警報1回）・失敗は数えない・上限でも見積書は保存・警報は1回で宛先なし・警報の失敗で落ちない・まとめは1通・JST の日付で切り替わる（時計は `clock.now` を差し替え）・正規の流れ |

- **firestore.rules（2026-11-19 独立レビューを受けて追加）**: `_rateLimit` は個別の match で「**読めるのは管理者だけ・書けるのは誰もいない**（Functions の Admin SDK だけが書く）」にし、末尾の「その他すべて」の除外リストにも加えた（編集者がカウンタを戻して上限を回避できないように）。テスト `test-rules-catchall.mjs`（58）に5件足した。本番で未ログインの読み・書きがどちらも 403 になることを実測した
- **限界**: ①1つの文書（全体のカウンタ）への同時の書き込みが非常に多いと、Firestore の再試行が尽きて予約が失敗する＝その分は送らない（`rate_limit_error`。お客様には従来の失敗の文言・PDF は保存できる）。エミュレータで並列170件では再試行が尽きた（40件は問題なし）。正規の利用では起きない量 ②IP ごとの上限は無い（宛先と全体だけ）③全体の上限に達すると、その日は正規のお客様にもメールが届かない（画面で PDF は保存できる。職員の再送 `resendQuoteMail` は上限の対象外）
- **デプロイ（2026-11-19 済み）**: `functions:sendQuotePdf`＋`firestore:rules`＋Hosting lp（`mitsumori.html`）。確認用チャンネルで手元・確認用・本番のハッシュ三者一致（`ddd3f2cf…`）を確かめてから本番へ。PR #106
- **未対応（レビューの軽微な指摘・記録のみ）**: ①複数事業所を1枚ずつ送って途中で上限に当たったときの文言が「1通も届いていない」ように読める ②送信の途中で通信が失敗すると、届いたメールを数えないことがある（前からの性質）


## §C20 役目を終えた記録の自動削除（2026-11-19・セキュリティ点検の残件・ブランチ `feat/data-ttl`）

**目的**: 個人情報・連絡先を含みうる「使い終わった記録」を、必要以上に持ち続けない。次田さん承認済み（2026-11-19）。

| 項目 | 内容 |
|---|---|
| 方式 | 毎日 **03:30（JST）** の関数 `purgeExpiredData`（`functions/index.js`）が、`functions/data-purge.js` の条件で消す。**Firestore の TTL（`deleteAt` 項目）は使わない**。理由: ①承諾書は署名した瞬間に「消さない」へ変わる＝署名と削除が行き違うおそれ ②既存データへの項目追加（バックフィル）が要る。条件で消す掃除ならどちらも要らない |
| スイッチ | `appConfig/dataPurge` の `enabled: true` のときだけ消す。**それ以外（文書が無い・false・読めない）は「数えるだけ」で何も消さない**（ログ `purgeExpiredData` に件数）。管理者だけが書ける（appConfig の既存ルール） |
| 消すもの | ①`leadTokens`: 有効期限（`expiresAt`・30日）を過ぎて**7日**たったもの ②`_notifyLog`: 作成（`createdAt`）から**90日** ③`_rateLimit`: `expiresAt`（その日の終わり＋7日）を過ぎたもの ④`consentRequests` のうち**署名のないもの**（`status` が `pending` か `canceled`・`signed` なし・`kind:"order"` でない）で、作成から**180日**（期限の項目が無いので作成日を使う） |
| **消さないもの** | **署名済みの承諾書は何があっても消さない**（`status:"signed"`・`signed` がある・`kind:"order"`・紙で取得した記録・状態が読めないもの）。`cases`・`quotes`・`shipments`・`activities`・`offices` ほか上記以外のコレクションには触らない |
| 動き | 期限の項目の範囲検索（単一項目・複合インデックス不要）を、最後に見たドキュメントを目印にして400件ずつ順に読む。**承諾書は `status` が pending／canceled のものだけを、status ごとの等しい検索で読む**（署名済みは読みもしない＝署名済みが何万件になっても取りこぼさない・費用も増えない）。**承諾書は消す直前に、1件ずつトランザクションで読み直して「署名なし・期限切れ」を確かめてから消す**（検索のあとに利用者が署名しても、署名済みは残る＝独立レビューの重大指摘を受けて 2026-11-19 に対応）。1コレクション最大25ページ（1万件）で止め、続きは翌日。1つのコレクションの失敗はほかを止めない（`error` として返しログに出す）。何度回しても同じ結果（冪等） |
| 権限 | 実行は `fn-batch-sa`（`datastore.user`＝削除できる） |
| テスト | `scripts/test-data-purge-emu.mjs`（39・エミュレータ・`test-all.sh` の2段目）。対象の削除・期限内/猶予中・署名済み6種類（web・紙・order・pending のまま signed 付き・状態なし）が残る・dryRun は消さない・2回目は何もしない・署名済み900件が先頭を占めても署名のない5件に届く・1コレクションの失敗の切り分け・**検索のあとに署名されても残る（読み直しを外すとテストが落ちることを確認済み）**・1日の上限（capped）と翌日の続き・スイッチ（true だけが有効・"true"／1／文書なし／例外は無効） |
| 本番の現状（2026-11-19 の数え） | 消す予定: `leadTokens` 36件（期限＋7日を過ぎたもの）。`_notifyLog`・`_rateLimit`・未署名の承諾書は 0件（まだ新しい）。**消すスイッチはオフのまま** |
| 限界 | 消したデータは戻らない（Firestore のバックアップ設定は別）。`leadTokens` を消すと、期限切れの継続リンクは「見つからない」になる（期限切れと同じ扱い＝新しい見積もりの案内に落ちる）。事業所の統合（`mergeOffice`）とその取り消しは、`leadTokens` が消えていても付け替えの対象が減るだけで続く。ただし、統合・取り消しの最中（読んでから書くまでの間）に掃除が同じトークンを消すと、その実行は途中で失敗する（もう一度実行すれば続きから完了する・データの不整合は残らない）。掃除は 03:30 で、統合・取り消しは職員が日中にやるのでまず起きない。戻す記録が `leadTokens` だけで全部消えている取り消しは、「すべて別の事業所へ動いています」という事実と違う文で断られる（軽微・未対応） |

## §C21 育成コースの担当トレーナー（2026-11-22・ブランチ `feat/learning-trainer-assign`）

**発端**: 蜂須賀さん（PM スペース・11/22）「受講する側は OJT に声がかかると思って待っている／譲り合って担当が未決定になる」→ 次田さん了承。

**置き場**: `appConfig/trainerProgram/assignments/{受講者のメール}`
`{ userId, userName, trainerId, trainerName, assignedAt, assignedById, assignedByName, note, history:[{type, trainerId, trainerName, fromTrainerId, byId, byName, at, note}], updatedAt }`
- **firestore.rules は変えていない**。2段目より下は catch-all で「登録スタッフは読める・誰も書けない」（§C13 の talks・certs・course と同じ）。書き込みは Callable（Admin SDK）だけ
- **learningProgress には混ぜない**: 本人が書ける文書で、rules は本人の書き込みを項目で絞っていない（`guardPatch` は画面側の約束）。担当を本人が書き換えられてしまうため
- 文書は消さない。外すと `trainerId` を空にし、`history` に1件足す（直近20件）

**Callable**（`functions/trainer.js`・判定は `trainer-rules.js` の `buildAssign`・単体テスト `test-trainer-rules.mjs`・エミュレーター `test-trainer-emu.mjs` の「担当トレーナー」節）
| 関数 | 誰が | 何を |
|---|---|---|
| `trainerAssign` action `take` | トレーナー名簿の人 | 自分を担当にする。担当なし、または担当が名簿から外れた・動けない人のときだけ |
| `trainerAssign` action `assign` | 管理者＝誰にでも名簿のトレーナーを／トレーナー＝担当なしなら自分だけ、自分が担当ならほかのトレーナーへ付け替え | 割り当て・付け替え |
| `trainerAssign` action `release` | 管理者か、いまの担当本人 | 外す |
| `trainerMyAssignment` | 本人（**練習生も**） | 自分の担当の名前と日付だけを返す。名簿から外れた担当は null（＝調整中） |

- 担当にできるのは名簿にいて有効なスタッフ・管理者。受講者は有効なスタッフ・練習生・管理者（ロール未設定も）。自分自身の担当にはなれない
- `requireMember` に `allowTrainee` を足した（`trainerMyAssignment` だけが使う。有効な練習生だけ通す）。練習生は rules で appConfig を読めないため、本人の画面は Callable で読む
- Chat の通知は作らない。連絡は次田さんの名前で Claude が DM する運用（一覧の CSV に「担当トレーナー」「担当トレーナーのメール」「担当にした日」を出す）

**画面**（`admin/learning.html`・`admin/js/learning.js`・行と絞り込みは `learning-core.js` の `memberRows`・`MEMBER_FILTERS`・`hasTrainer`）
- 一覧に「担当トレーナー」の列（独り立ちの右）。独り立ち前の人の行に操作: トレーナーは「引き受ける」、管理者は「割り当てる／付け替える（トレーナーを選ぶ）」「外す」、いまの担当トレーナーは「付け替える」「外す」。確認ダイアログあり。最後はサーバーが判定する
- 絞り込み「OJT待ち・担当なし」（OJT待ちのすぐ後）: 育成完了・独り立ちまだ・担当なし（名簿から外れた担当も「なし」と数える）
- 本人の画面: 「次にやること」の下に、OJTに入れる段階で「担当トレーナー：〇〇 さん」／未定なら「担当トレーナーを調整中です。決まったらお知らせします。」。STEP7 の案内文も同じ
- **練習モード**: 一覧も本人の画面も本番の記録を出しているので、`trainerMyAssignment` は練習中も本物を呼ぶ（読むだけ。`settings.js` の `resetPractice` と同じ例外として `test-practice-mode.mjs` に明記）。`trainerAssign` は fn.js 経由で、練習中は代役（`practice-stubs-trainer.js`）が断る。画面も練習中は操作を出さない

**独立レビュー（2026-11-22・別エージェント）**: 高・中なし。低6件のうち5件を直した
- 低1 割り当てに失敗したとき（先にほかの人が引き受けていた等）、その方の割り当てを読み直して行を描き直す
- 低2 操作で行が絞り込みから外れたら、フォーカスを一覧の見出しへ
- 低3 本人の画面で担当を読み終えたとき、STEP7 の中の担当の1文だけを書き換える（段の全体を描き直さない）
- 低4 独り立ち済（supportBadges あり）の人には、サーバーでも新しく付けない（外すことはできる）
- 低6 一覧を出すかどうかの判定を `T.isTrainerId`（大文字小文字を区別しない）にそろえた
- 低5（直していない・運用で）: 割り当ての文書（メモ・履歴）は登録スタッフ全員が読める（talks・course と同じ扱い）。**メモに受講者の個人的な事情を書かない**。画面にはメモの入力欄を出していない（Callable の引数だけ）
- 画面の確認（ローカルのエミュレーター・架空データ）: トレーナーの「引き受ける」→ 担当の名前・付け替える／外す が出て「担当なし」6→5／練習生本人の画面に「担当トレーナー：〇〇 さん」・未定の人は「調整中」／管理者の「割り当てる」「外す」／先にほかの人が引き受けていた場合のエラーと描き直し／スマホ幅で横にはみ出さない。練習モード中は操作を出さず、一覧の上に案内を1行出す

**デプロイ**: Functions `trainerAssign`・`trainerMyAssignment`（名指し）→ Hosting admin（`learning.html`・`js/learning.js`・`js/learning-core.js`・`js/trainer-rules.js`・`js/practice-stubs-trainer.js`）。rules は出さない

## §C22 経理への期末報告（決算の数字・2026-11-24・ブランチ `feat/accounting-report`）

締め日の時点の売上・売掛金・未請求出荷・在庫（棚卸）・未着品・仕入・買掛金・返金を、管理者が1画面で出して経理へ渡す（PDF A4 縦・項目ごとの CSV）。**画面は読むだけ**（書き込みなし。テストで addDoc/updateDoc 等が無いことを確かめる）。

- 画面: `admin/accounting.html` ＋ `admin/js/accounting.js`。ナビ「お金と物品 → 経理報告」（`sidebar.js` の4番目の要素 `"adminOnly"`＝管理者にだけ出す）。ゲートは `gateRole(…, { adminOnly: true })`
- 集計の正本: `admin/js/accounting-rules.js`（純粋 ESM・firebase を import しない）。金額は `invoiceTotals`（invoice-doc.js）、支払期限は `dueDateOf`（supply-rules.js）を通す
- 読む先: 練習モード中でも **本番**（`getProdFirestore`）の shipments・purchaseOrders・inventoryMovements・locations・products。`_practiceBy` 付きの文書は集計でも除く
- PDF は `/js/vendor/html2pdf.bundle.min.js`（自前ホスト・CDN を足していない）。CSV は BOM 付き UTF-8、ファイル名 `経理報告_YYYYMMDD_{項目}.csv`

### 定義（締め日 23:59 JST 時点。日付はすべて JST の YYYY-MM-DD。timestamp は +9 時間）
| # | 項目 | 定義 |
|---|---|---|
| 期間 | 期首 | 既定＝締め日の翌日の1年前（2026-10-31 → 2025-11-01） |
| 1 | 売上 | 状態 invoiced/paid・`invoicedAt` が期首〜締め日。月別・直接（事業所）／直送（認定事業者＝`shipType:'dropship'` か `partnerEmail` あり＝`!priceIsTaxIncluded`）。税込合計・消費税 |
| 2 | 未収金 | `invoicedAt` ≤ 締め日。請求額（税込−`creditApplied`）−（`payments[].date` ≤ 締め日の合計 − `refunds[].date` ≤ 締め日の合計）> 0。payments が無く `paidAt` ≤ 締め日なら全額入金扱い（旧形式 `paymentAmount` は1件の入金）。入金の日付が空なら `recordedAt` の JST 日付 |
| 3 | 未請求出荷 | 状態 shipped/invoiced/paid・`shipDate` ≤ 締め日・`invoicedAt` が空か締め日より後。「締め日後に請求済」と「いまも未請求」に分ける。金額は見込み（invoiceTotals） |
| 4 | 在庫 | **2026-11-30〜 流れで数える**: 保管場所に届いた発注（到着日 ≤ 締め日・入荷登録前でも数える）− 自社の倉庫からの出荷（発送済・請求済・入金済・`shipDate`〔無ければ `shippedAt`〕≤ 締め日・`fulfillment:"direct"` を除く）± 保管場所の間の移動（`transfer_*`。途中の分は「移動中」の行）。届け先・出荷元が空の記録は既定の保管場所（`locations.isDefault`。functions の `originLocationId \|\| locs.defaultId` と同じ）。**メーカー直送の発注**（`dropship:true`、または直送の出荷〔`fulfillment:"direct"`〕が `poNumber`／`sourcePO` で指す発注＝PO-2026-0045 のように印の無い古い直送）は仕入に入れ、同時に出荷（売上原価）として数え、在庫には入れない。手動の入出庫・調整・`location_assign`・出荷／入荷の記録は数に使わない（発注・出荷の側で数えるので二重になる）。ただし既定でない保管場所への `manual_in` は「既定の保管場所から移した」として数える（合計は変わらない）。金額＝台数×仕入単価（締め日までに届いた発注のうち最新の `unitPrice`） |
| 5 | 未着品 | 発注（下書き・キャンセル以外）で `orderDate` ≤ 締め日、到着日（`arrivedDate`→無ければ `receivedAt` の JST 日付）が空か締め日より後（届いた発注は入荷登録前でも在庫に数えるので出さない・2026-11-30〜）。`supplierShipDate` ≤ 締め日＝「先方出荷済み・運送中」、それ以外＝「未出荷」。直送の発注も含む |
| 6 | 仕入 | 仕入の日（到着日 → 入荷登録の日 → 発注日）が期首〜締め日。品代（Σ unitPrice×qty）と送料 `shippingFee` を別列（どちらも税別） |
| 7 | 買掛金 | 発注に `supplierPaidDate`・`supplierPaidAmount` が1件も無いあいだは「支払いの記録は未登録」で件数・金額とも null（未確認）。記録が入れば、仕入の日 ≤ 締め日の（品代＋送料）−締め日までの支払い |
| 8 | 返金・過入金 | `refunds[].date` ≤ 締め日、`creditApplied`（請求日 ≤ 締め日）、締め日時点で残高がマイナスの出荷（過入金） |

### 発注の「実際の到着日」（供給管理の発注一覧）
- 一覧のステータス欄に「先方出荷 … ／到着 …（実績/推定/配達中）／運送会社 追跡 …」（推定・配達中は橙）
- 管理者だけ「到着日を修正」: `arrivedDate`・`arrivalBasis`・`supplierShipDate`・`arrivalCarrier`・`arrivalTracking`・`arrivedTo` と `arrivalRecordedAt`(serverTimestamp)・`arrivalRecordedBy` だけを書く。**在庫・status は動かさない**。配達中なら到着日は空、実績/推定なら到着日必須、先方出荷日 ≤ 到着日
- 「入荷登録」（doReceive）の小窓に「実際に届いた日」（既定は記録済みの到着日→無ければ今日。未来日は不可）。保存時 `arrivedDate`・`arrivalBasis:'実績'`・`arrivalRecordedAt/By`
- 閲覧のみ（viewer）で止めるボタンに `arrival-order` を追加（supply-rules.js の VIEWER_LOCK_SELECTOR）
- **Firestore ルールは変えていない**: purchaseOrders は従来どおり登録スタッフ（viewer 以外）が書ける。到着日の修正を管理者だけに絞るのは画面側。サーバー側でも絞るなら案: catch-all の前に `match /purchaseOrders/{id}` を置き、`affectedKeys().hasAny(['arrivedDate','arrivalBasis',…])` の更新は `isAdmin()`、ただし入荷登録（status を received にする更新）は登録スタッフにも許す

### テスト・答え合わせ
- `scripts/test-accounting-rules.mjs`（21件・test-all.sh に自動で入る）: JST 変換の境界（UTC 14:59/15:00）・10/31 と 11/1・一部入金・締め日後の入金・返金・旧形式・充当・到着日での在庫（記録 11/1・到着 10/30 は入る）・割り当て・移動中・未着品の区分・仕入の日付・買掛金の未確認・CSV・画面の配線
- `scripts/accounting-snapshot.mjs`: 本番を読むだけ（`scripts/lib/firestore-rest-readonly.mjs`＝GET の一覧だけ）で同じ rules を流す。`zsh -ic 'gcp run tadakayo node scripts/accounting-snapshot.mjs [--cutoff …] [--json] [--csv dir]'`
- 2026-11-24 の答え合わせ（締め日 2026-10-31）: 売上 45件 5,104,779円（消費税 464,063円・8月4件／9月8件／10月33件）・未収金 15件 929,000円・未請求 22件 1,378,500円（後で請求済 16件／いまも未請求 6件）は手計算と一致。**在庫は 175台**（記録日だけなら 75台＋PO-2026-0051 の 100台を到着日 10/30 で）。手計算の 289台は `location_assign`（2026-09-12・計 214台）を入庫として足していたため。保管場所未設定は −2台（記録のずれ）。参考: 動きの記録の合計と products.stock の合計は今日時点で 5台ずれる（2026-08-31 の manual_adjust −5 など）。PO-2026-0049（50台・沖縄・8/19 着）には po_received の記録が無く、9/12 の割り当て 47台がその代わりになっている可能性がある（要確認）

### 独立レビューを受けた直し（2026-11-24）
- **【重大】過入金の充当**: 充当先から引く額は `creditFrom[].date` ≤ 締め日の分だけ（date が無い古い記録は充当先の請求日、内訳の無い `creditApplied` の残りも請求日で数える＝`creditAppliedAt`）。充当元の「締め日時点の過入金」＝max(0, −残高 − 締め日までに他の請求へ回した額)。回した額は全出荷の `creditFrom` を充当元（`shipmentId`・`soNumber`）ごとに date ≤ 締め日で合計し（`creditIndexOf`）、`overpayUsed` のうち `creditFrom` で見つからない分も充当済みとして引く（`overpayUsedAt`）。8番の「充当」の行は `creditFrom` の1件ずつ、充当した日で出す
- **【中】届いたが入荷登録前**: 保管場所へ納品する発注（直送でない）で、到着日 ≤ 締め日なのに status が received でないものは、在庫の記録が無いので未着品の表に「届いたが入荷登録前」として別に出し、要約にも件数を出す。到着日の修正でも未来の日付を「実績」にできない（入荷登録と同じ）
- **【中】日付不明**: 日付（date も recordedAt も）の無い入金がある出荷（旧形式 paymentAmount で paidAt 空を含む・入金済なのに入金の記録も paidAt も無いもの）は未収金に入れず、要約と2番の注記に件数と出荷番号を出す。入金済なのに `invoicedAt` が空の出荷は未請求に入れず、要約と3番の注記に出す
- 要約の8番の金額＝返金＋充当＋締め日時点の過入金（件数と対象をそろえた）
- 仕入単価＝締め日までに**届いた**発注（到着日か入荷登録の日 ≤ 締め日）のうち、いちばん新しく届いた発注の単価
- 1番の注記: 請求したあとにキャンセルした出荷は、過去の月の売上からも消える
- 本番の点検（締め日に関係なく）: overpayUsed>0・充当先・日付の無い入金・invoicedAt が空の入金済はいずれも 0件（`accounting-snapshot.mjs` の [点検]）。2026-10-31 締めの数字は直す前と同じ

### 在庫照合を受けた直し（2026-11-30）
2026-11-29〜30 の在庫照合（`06_介護情報基盤事業/経理月次レポート_試作_202610/build_inventory_flow.py`・`build_inventory_ledger.py`）で、在庫の動きの記録（inventoryMovements）を積み上げる数え方では実棚と合わないと分かったので、4番を「流れ」で数えるように変えた（`inventoryAt({ purchaseOrders, shipments, movements }, opts)`）。旧い数え方は `inventoryFromMovementsAt` として残し、答え合わせの参考（`accounting-snapshot.mjs` の「参考」）にだけ使う。
- **メーカー直送**（279・プラスエス向け）: 倉庫の在庫に入れない。仕入（6番）には入れ、同時に出荷として数える。判定は `isDirectPO`（`dropship:true` か、直送の出荷が `poNumber`／`sourcePO` で指す）。直送の出荷（`fulfillment:"direct"`）は倉庫からの出荷に数えない
- **二重入庫の検知**（`duplicateReceiptsOf`・**表示だけで数字は変えない**）: 同じ品目・保管場所・台数の `po_received`（refNo＝発注番号）と `manual_in` が14日以内に並ぶもの。あとで −同じ台数の `manual_out`／`manual_adjust`（同じ品目と保管場所・ペアの早いほうより後。refNo／note に発注番号があるものを優先、無ければ遅いほうから14日以内）があれば取消済みとして出さない。実例 PO-2026-0057（11/17 手動入庫125・11/24 入荷125 → 11/29 manual_adjust −125 で取消済み）と PO-2026-0055（11/9 手動入庫125・入荷125 → 同日 manual_out −125）はどちらも出ない
- **保管場所間の移動**: `transfer_*` は合計を変えない。大阪南の40台（11/6 `manual_in` だけ・滋賀から引いた記録なし）のように、既定でない保管場所への手動入庫は既定の保管場所から移したものとして数える（画面に「移動元の記録が無い手動入庫」として出す）
- 画面の4番に「在庫の流れ」（届いた仕入・うち直送・倉庫に入った分・倉庫からの出荷・在庫）と保管場所別（入庫・移動・出荷・在庫）の表、警告（二重入庫・入荷登録前・依頼済のまま・出荷日なし・移動元なし・数えなかった手動の記録の件数）。PDF は注記に同じ内容
- **答え合わせ（本番・読み取りのみ・締め日 2026-10-31）**: 届いた仕入 670台＝直送 290台（PO-0045 30・0047 200・0048 60）＋倉庫 380台、倉庫からの出荷 176台、**在庫 204台（ロジスティックセンター 138・宮崎 48・沖縄 18・八重瀬 0）＝実棚と一致**。在庫の動きの記録だけで数えると 175台（参考）。二重入庫の可能性 0件（いまの記録全体でも、取消済みを除いて 0件）
- **独立レビュー（2026-11-30）を受けた直し**: 既定でない保管場所への手動入庫を「移動」にしないもの＝同じ品目・保管場所・台数の入荷の記録（締め日で切らない全件）か倉庫へ届く発注の到着が14日以内にあるもの・あとで同じ場所で −同じ台数を手で引いたもの（【中】1〜3）。二重入庫の取消は、発注番号を書いた取消を先にその発注のペアへ割り当て、番号の無い取消だけを予備に使う（別の発注の取消を横取りしない・【中】4）。下書きの直送出荷では直送にしない。依頼済のまま出荷日が締め日までの出荷は数えず、警告に並べる（10/31 締めで SH-2026-0039 の2台）。PDF の注記にも同じ警告を出す。再レビューの軽微2件: 記録は古い順に見る（取消の当たる先が並び順で変わらない）・発注の到着との照合は入荷の記録が無い発注に限る。**方針**: 手動入庫の取消は日付を問わない（締め日より後に取り消した誤入力も、締め日時点で無かったものとして扱う）
- 今日（2026-11-30）まで進めると流れの在庫は 405台、products.stock は 401台（差はロジスティックセンターの 4台。9/12 の割り当てのずれなど・未調査）
- テスト: `scripts/test-accounting-rules.mjs` 34件（在庫の流れ・直送・移動・二重入庫・独立レビューの指摘を追加）

### preview の実機確認を受けた直し（2026-11-24）
- **PDF の明細表が右端で切れた**（売上の明細の「税込」の途中から右が出ない）→ PDF の中身を `admin/js/accounting-pdf.js`（純粋 ESM）に分け、本文の幅を 186mm に固定、表はすべて `table-layout:fixed`＋`<colgroup>` の列幅（%・合計 100 をテストで確認）、文字 8.5px、長い名前は `overflow-wrap:anywhere; word-break:break-all` で折り返し、金額の列は折り返さない幅を確保。手元の実ブラウザ（playwright・架空データ・80字の長い請求先）で、全9表の scrollWidth ≤ 本文幅・はみ出したセル 0、出来上がった PDF（4ページ）を画像にして全列が収まっていることを目で確認
- **「CSVをすべて保存」で1本目しか落ちない**（ブラウザが連続ダウンロードを止める）→ 7本を1つの ZIP（`経理報告_YYYYMMDD_CSV一式.zip`）にまとめて1回で保存する。ZIP は `admin/js/zip-store.js`（無圧縮・CRC32・ファイル名は UTF-8 の印 bit 11。外部ライブラリなし）。項目ごとの CSV ボタンは今までどおり1本ずつ。Python の zipfile と macOS の Finder（ditto）で日本語名のまま開けることを確認（macOS 付属の `unzip` コマンドは UTF-8 の印を見ないので名前が化ける＝テストでは使わない）

## §C23 カードリーダーは事業所が自分で購入（0台・伴走支援費だけを請求）の見積もり（2026-11-28・ブランチ `feat/quote-zero-readers`）

**なぜ**: 事業所が自分でカードリーダーを買った案件（実例: 株式会社ナガヨシ・その他＝上限42,000・購入 11,800）で、見積もりに「0台」を入れられず止まっていた。出荷の側には2026-11-09 から「伴走支援費を任意の金額で入れる行」と「物の出荷なし（noGoods）は発送済で登録」があるので、**見積もり → 受注確定 → 請求** をそこへつないだ。

**料金（正本 `functions/estimate-pricing.js`＝`js/`・`admin/js/` の写し・`check-pricing-sync.sh`）**
- `computeOwnReaderAmounts(plan, own)`: 伴走支援費＝上限−購入額（0未満にしない）・機器0・金額調整0・合計＝助成金充当＝伴走支援費・自己負担0。`ownReaderIncl` を返す
- `calcFromInput(plan, d)`: 画面の入力を確かめて計算（`ownReader:true` のときは台数がすべて0・購入額は1円以上の整数・伴走支援費が1円以上。そうでなければ今までの台数の検査）。`staffCreateQuote`・`reviseQuote`・練習の代役が通す
- `quoteAmounts(calc)`: `quotes.amounts` の形。**購入額のある見積もりだけ `amounts.ownReaderIncl` を持つ**（1台以上の見積もりの形は今までと同じ）。これが「事業所が購入した見積もり」の唯一の印（`quotes.items` は空配列）
- `calcOfSavedQuote(q)`: 保存済みの見積もりの値引き前の金額（`setQuoteDiscount`）。購入額があれば上限−購入額

**見積もり → 出荷**（`functions/index.js`）
- `shipmentItemsFromQuote`: `amounts.ownReaderIncl>0` なら、伴走支援費を**任意の金額の行の形**（`manual:true`・`priorBuyerReaderCost`＝購入額・名前「接続サポート等経費（伴走支援費）」・`ownReader:true`＝見積もりから作った印）で1行。供給管理の「送付先・数量を直す」で開いても、上限（区分の上限−購入額）の検査と入力欄の復元がそのまま効く（`manual-support-fee.js`）
- `acceptTxWrite`: 明細が在庫を使わない行だけ（`isNoGoodsItems`）なら、出荷は**下書きにせず、その場で `status:"shipped"`・`noGoods:true`**（`supply.js` の手で作る noGoods と同じ形: 送料0・`shippingMethod:"none"`・出荷元なし・`shipNotifyStatus:"skipped"`・`dueRule:"net14"`・`shippedAt/By`）。在庫は動かさない・出荷指示は投稿しない。使い直す出荷が依頼済のときは拒否（出荷指示を投稿済みのため）
- 戻り値・対応記録・Chat・確認メール: `noGoods` を返し「物の出荷なし・次は請求書」と書く。メールは「カードリーダーの発送と」を出さず、購入済みの1行を足す（`ownReaderLine`。`test-order-consent-web` が区間を切り出して動かすので、呼び名は直書き・`test-own-reader` が正本と照合）
- `warehouseList`: `noGoods` の出荷はどの倉庫の一覧にも出さない（以前は出荷元が空だと既定の倉庫の「発送済」に出ていた）
- 承諾書に焼き込む見積もり（`orderConsentQuoteEntry`・写し `order-consent-rules.js`）に `ownReaderIncl` を足す（あるときだけ）

**請求書と出荷の関係（設計）**: 請求書はいまも**出荷（shipments）1件＝請求書1枚**のまま。0台は「物の出荷なし」の出荷を**請求の入れ物**として作り、最初から発送済（表示は「出荷なし」＝`ship-flow.js` の `shipStatusLabelOf`）にする。そのため「請求済にする」（`markInvoicedPlanOf` の `requireShipped`）・未請求の数え方・毎朝の「伴走支援が終わったのに請求書を出していない」はそのまま効く（請求がまだなのは本当なので、警告として正しい）。出荷の5段・倉庫・在庫・出荷指示には乗らない。新しい状態・遷移は作っていない
- 受注後に見積もりを直すのは、出荷が発送済のため `reviseQuote`・`setQuoteDiscount` では止まる（今までどおり「出荷の修正」・出荷の「値引きを入れる」）
- 受注後（出荷が下書き）に 1台 → 0台 へ改版したときは、`writeQuoteVersion` が作り直した明細が在庫を使わない行だけなら、受注確定と同じ `noGoodsShipPatch`（出荷なしの発送済）を当てる（下書きのまま残すと「すでに発送済（記録のみ）」で倉庫の一覧に出るため・独立レビュー中1）

**独立レビュー（2026-11-28）で直したこと**: 中1 上の改版の出荷なし化／中2 請求書の購入済みの注記は、見積もり由来の行（`ownReader:true`）かつカードリーダーの行が無い出荷だけ（手で入れた任意の行には出さない＝今までと同じ）／中3 台数は1つずつ0か確かめる（1 と −1 を通さない）・サーバーは0台のとき品目を空に固定／軽微: 事業所が開く承諾書のページ（`order-consent-view.js`）を0台に対応・回帰の比べ先を固定の出力 `scripts/fixtures/own-reader-regression.json`（236c356 の帳票の部品で作成）に・Web 申込の Chat の手配の行（`acceptChatSupplyLine`）は全部出荷なしなら出さない・MANUAL に受注後の値引きと 1台→0台 の手順。中4（一般スタッフが購入額で伴走支援費を下限 15,000 円未満にできる）は次田さんの決定（2026-11-28・推奨どおり）で下に実装

**中4: 下限を下回る0台の見積もりは管理者だけ・購入額の根拠（2026-11-28）**
- 判定は料金の正本 `estimate-pricing.js` の `checkOwnReaderPolicy({calc, isAdmin, basis})`（`OWN_READER_FLOOR`＝15,000＝`pm-discount.js` の FLOOR と同じ値・テストで一致を確認）。0台で伴走支援費 < 15,000 なら、管理者以外は `permission-denied`、管理者でも根拠が空なら `invalid-argument`。15,000 ちょうどは下回らない
- `staffCreateQuote`・`reviseQuote` が `requireStaff` の戻り値の `user.role === "admin"` で判定。練習の代役は `practiceAdmin()` で同じ判定
- 根拠 `ownReaderBasis`（改行は空白・前後の空白を除く・200字まで）は、0台のときだけ見積もり（`quotes.ownReaderBasis`）と案件（`cases.ownReaderBasis`。0台でなくなった版では消す）に保存し、対応記録に1行（下限を下回るときは ⚠ も）。値引きの新しい版にも引き継ぐ。出荷の任意の行は `manualMemo`「購入額の根拠: …」
- 画面: 見積もりカードの0台の欄に「購入額の根拠」。購入額から伴走支援費が下限を下回ると注意を出し、根拠を「必須」に変え、スタッフは送る前に止める（最終判断はサーバー）。見積もりの一覧に根拠を表示

**画面**: 見積もりカード（`quote-admin.js`）の「見積もりを作る」「内容を変更する」にチェックと金額の欄（金額は画面で計算しない）。一覧の品目の欄は「カードリーダーは事業所さまで購入済み（¥…）・伴走支援費のみ」。受注確定の結果に「出荷なし・請求済にするから請求書」。見積書（`quote-doc.js`）は伴走支援費の1行＋購入済みの注記・カードリーダーの行なし。請求書（`invoice-doc.js`）は**見積もり由来の行（`ownReader:true`・購入額あり）で、カードリーダーの行が無い出荷だけ注記**（手で入れた任意の行には出さない）。承諾書の印刷（`order-consent.js`）も同じ言い方。注記の文言は `support-fee-names.js` の `ownReaderNoteText`
- 練習の代役（`practice-stubs.js`）も同じ計算・同じ出荷の扱い

**テスト**: `scripts/test-own-reader.mjs`（料金・1台以上の回帰〔全区分・全台数〕・見積書／請求書／承諾書の印刷とページの HTML が 1台以上・手入れの任意の行は固定の出力と一字一句同じ・0台の明細・確認メール・画面の判定）／`scripts/test-own-reader-emu.mjs`（作成・検査・受注確定→出荷なし→請求済・倉庫の一覧・値引き・1台⇄0台の改版・1台以上の回帰。`test-all.sh` の2段目）

**本番で見つかった直し（2026-11-30・マージ前）**
- **0台の見積書が「明細がありません」になり、伴走支援費の行が出なかった**（実例 EST-2026-0452・案件 #662）。0台の明細（`ownReaderQuoteRows`）が料金の正本 `window.EstimatePricing`（`computeOwnReaderAmounts`）に頼っていて、それが無い・古い（管理画面の反映 11/29 12:30 JST の直前に開いていたページなど）と null を返し、簡易の形（items が空）に落ちていた。→ 0台は**保存値（`amounts.accompanyFee`・`ownReaderIncl`・`pmDiscount`）だけで**明細の行を出す。正本は「助成金の上限 ¥X から差し引いた額」の一文の確かめにだけ使う（上限が分かり、伴走支援費＋購入額＝上限 のときだけ出す）。簡易の形の空表示の colspan を 4 に直した
- **承諾書の印刷で署名の枠が割れた**（同じ EST-2026-0452。「役職」の行だけ3ページ目に残った）→ `buildOrderConsentPrintHtml` の `.sign` に `break-inside: avoid`、「確認・承諾」の見出し・同意文・規約の行・署名の枠を `.sign-block`（`break-inside: avoid`・見出しは `break-after: avoid`）で包んだ。functions 側に同じ印刷 HTML は無い
- 請求書（0台は出荷の明細に伴走支援費の行がある＝正本に頼らない・INV-2026-0358 で確認済み）、承諾書の印刷・承諾書のページ（`ownReaderIncl` で「伴走支援費のみ」を出す）は、0台でも空にならないことをテストで確認
- まとめ見積書（`quote-group-doc.js`）: 0台の事業所の台数の欄に「購入済み・伴走支援費のみ」の注記、備考に1行（0台が無いまとめは今までと同じ出力）
- テスト: `scripts/test-own-reader.mjs` 28件（正本なし・古い正本・実例の保存値・上限の一文を出さない場合・まとめ見積書・署名の枠の CSS を追加）。回帰の fixture は承諾書の印刷に同じ置き換えだけを当てた。請求書の回帰は支払期限が実行日で変わっていたので、出荷に `invoicedAt: "2026-11-28"` を入れて固定した

**デプロイ順**: Functions（`staffCreateQuote`・`reviseQuote`・`setQuoteDiscount`・`staffAcceptQuote`・`acceptQuote`・`warehouseList`）→ Hosting admin（画面が新しい引数 `ownReader` を送るため。逆だと古い Functions が0台を「1台以上にしてください」で拒否するだけで、壊れはしない）→ Hosting 公開サイト（`js/estimate-pricing.js` は関数を足しただけ・見え方は変わらない）

## §C24 Chat 通知を受注前・受注後で分ける／見出しの統一／案件ごとのスレッド／経理の表示（2026-11-30・ブランチ `feat/notify-split`）

**発端**: 「TM_介護情報基盤_受付通知」に 11/22〜30 の9日で172件（担当決定74件〔うち72件が「ご自身で設定」〕・承諾書のオンライン署名34・新規LP問い合わせ33〔絵文字が 🛒/📥/📝 とご希望で変わる〕・ご発注21・受注確定5・銀行CSV取込完了4）。LP からの申込は「新規LP問い合わせ」と「ご発注」が同じ案件で数分おきに2通。2026-11-30 次田さん決定: **境目は「受注確定」**。

**送り先**（判定 `functions/webhook-route.js`・テスト `scripts/test-webhook-route.mjs`）

| 通知 | 出している関数 | 見出し | 送り先（kind） |
|---|---|---|---|
| LP問い合わせ（新規の案件） | `webhookLpInquiry` | 【新規】（ご希望が申込なら【新規・ご発注】）。ご希望は本文に | reception |
| LP問い合わせ（既存の案件に追記） | `webhookLpInquiry` | 【追記】 | reception |
| 見積もり作成（設定 `notifyQuoteChat` のとき。オフでも**新しい案件ができたときは送る**・2026-12-20） | `webhookMitsumori` | 【見積】 | reception |
| 担当が決まった（**他の人が割り当てたときだけ**） | `onCaseAssigned` | 【担当】 | reception |
| ご発注（承諾書への同意）・受注確認メールが出せなかった知らせ | `acceptQuote` → `acceptQuoteByConsent` | 【受注】 | **order** |
| お申し込み（スイッチ orderByConsent がオフの道） | `acceptQuote` | 【受注】 | **order** |
| 署名済みの承諾書の受け取り→受注確定／電話・メール等の受注確定 | `staffAcceptQuote`（見出しは `accept-flow.js` の `orderConsentChatHead`・`staffAcceptChatHead`） | 【受注確定】 | **order** |
| 伴走支援の承諾書にオンラインで署名 | `onConsentSigned` | 【署名】 | **order** |
| 出荷指示・倉庫の受付・発送完了・出荷できない | `notifyShipment`・`ship-steps.js`・`warehouseReject` | 変えていない | shipping（OP_出荷依頼・従来どおり） |
| 毎朝のまとめ | `dailyFollowup` | 変えていない | daily |
| 点検・送信数の上限の警報 | `dailyAuthDomainCheck`・送信数の警報 | 変えていない | pm（空なら crm） |
| 銀行CSV取込完了 | **CRM のコードには無い**（入金のスプレッドシートの Apps Script と見ている） | — | 未対応（CRM 外） |

- **新設 `order`**（`orderChatWebhookUrl`・`orderChatWebhookEnabled`・設定画面の行「受注後の業務通知（TM_介護情報基盤_業務通知）」・テスト送信あり）。**空欄でも停止でも受付通知へ回す**（`FALLBACK_WHEN_DISABLED`。取りこぼさない）。受付通知も届かない設定なら投稿しない。`KINDS_USING_CRM_SECRET` に order を足した（回し先の先が crm になりうるため。使う関数は既に `secrets: [CHAT_WEBHOOK_URL]` を宣言済み）
- **自分で自分を担当にしたときは送らない**: `notify-text.mjs` の `isSelfAssign(assignee, assignedBy)`（メールを大文字小文字・前後の空白を無視して比べる）。設定した人が分からない（`assignedBy` が無い）ときは送る。送らなかったら `_notifyLog/assign_<eventId>.status = "self"`
- **見出し**: 本文の1行目は `NOTIFY_HEADS` の【…】で始める。絵文字は付けない（ご希望ごとの `INQUIRY_INTENT_EMOJI`・受付方法ごとの `CHANNEL_EMOJI` は削除）。【出荷】【訪問】【入金】は表に持つが、今回つないだ通知は無い（出荷は shipping のまま・訪問の Chat 通知は CRM に無い・入金の通知は CRM 外）
- **LP で相談と同時に申込が来た場合**: 受付通知には【新規・ご発注】の1通、業務通知に【受注】の1通。業務通知が未設定のあいだは受付通知に2通目が出るが、**同じ案件のスレッドへの返信**になる

**スレッド**: `chatRequest(url, body, threadKey)` が URL に `messageReplyOption=REPLY_MESSAGE_FALLBACK_TO_NEW_THREAD` を足し（key・token は残す）、本文に `thread: { threadKey }` を入れる。キーは `case-<caseId>`（使えない文字は落とす）、複数事業所のまとめは `group-<groupId>`（`threadKeyFor`）。キーはスペースごとに別物なので、受付通知と業務通知では別スレッド。`notifyChat`・`postChatCard`・`postChatText` に `{ threadKey }` を足した（省略時は今までと同じ URL・本文）。shipping・daily・pm・accounting はスレッドにしていない

**経理の表示**（`admin/js/supply-rules.js`）: 請求書ごとの経理への報告は 2026-11-26 に停止（`accountingEmail` 空・`accountingChatWebhookEnabled=false`）。報告先が無い（`accountingReportDestOf(st).ready === false`）ときは
- 出荷の一覧: 「経理へ未報告」を出さない（`accountingReportLineOf`）・「経理へ報告する」ボタンを出さない（`showAccountingReportButton`）。「経理へ報告済み MM-DD」は残す。一覧は `appSettings`（画面を開いたときに読んだ設定）で判定
- 「請求済にする」の確認画面: 「報告先が未設定です…」→ `ACCOUNTING_MONTHLY_NOTE`「経理へは月次の一覧で報告します（請求書ごとの報告はしません）」（灰色）。チェックボックスは隠す
- 印刷画面（`supply-print.js`）の請求済にした後の alert も同じ文言
- 練習の代役 `reportInvoiceToAccounting` も、練習DBの設定に報告先が無ければ同じ文言で断る（練習DBには報告先を写さないので、画面にはボタン自体が出ない）

**テスト**: `test-webhook-route.mjs`（order の回し先・停止でも回す・見出しの表・スレッドのキーと URL・各関数の結線・自分担当の判定が投稿より前・設定画面の行）・`test-notify-text.mjs`（`isSelfAssign`・見出し）・`test-functions-wiring.mjs`（受注確定の見出し）・`test-supply-wiring.mjs`（経理の表示の分岐と、3画面が同じ判定を使うこと）・エミュレータ `test-order-consent-emu.mjs`・`test-order-consent-web-emu.mjs`（見出し・`thread.threadKey`・URL の `messageReplyOption`）

**本番反映の前に要ること**: ①Chat に新スペース「TM_介護情報基盤_業務通知」を作り、Webhook を設定画面の「受注後の業務通知」に登録（入れるまでは今までどおり受付通知に流れる＝入れる前にデプロイしても通知は止まらない）②プレビューで設定画面の7行・出荷の画面の経理の表示を確認。Functions は `webhookLpInquiry`・`webhookMitsumori`・`acceptQuote`・`staffAcceptQuote`・`onCaseAssigned`・`onConsentSigned`・`testChatNotify` を名指しで（`notifyChat`/`postChatCard` を共有する他の関数は threadKey を渡さないので挙動は変わらないが、同じ index.js なので一緒に出してよい）

## §C25 スタッフの伺える地域（都道府県の複数選択）（2026-12-03・ブランチ `feat/staff-service-areas`）

**決定（次田さん 2026-12-03）**: スタッフ本人が育成コースの画面で「伺える地域」を選ぶ。都道府県の複数選択（市町村・住所は持たない）。Google フォームは使わない。

- **データ**: `users/{email}.serviceAreas`（都道府県名の配列・PREFECTURES の順＝北海道→沖縄県）・`serviceAreasUpdatedAt`（サーバー時刻）。**フィールドが無い＝「未入力」、空の配列 `[]` ＝「伺える地域なし」として保存済み**（未入力とは分ける。本人のカードが0件保存のあとも「まだ選ばれていません」と出続けないため）
- **判定・表示**: `admin/js/service-areas.js`（都道府県名は `area.js` の `PREFECTURES`、地方は `REGIONS`＝8地方区分。`normalizeAreas`・`areasText`・`matchesAreaFilter`・`areaCheckboxesHtml`・`areasPatch` ほか）。テスト `scripts/test-service-areas.mjs`
- **本人の画面**（`learning.html`・`learning.js` の `renderAreaCard`・`saveMyAreas`）: 育成のステップより上に「伺える地域」のカード。地方ごとの fieldset のチェックボックス（地方ごとに「すべて」ボタン）・保存ボタン・保存済みの表示（県名と保存日時）。未入力なら注意色の枠（`.sa-card.is-missing`）と「まだ選ばれていません」。入力済みならチェックボックスは「変える」で開く。練習生を含む全ロール・練習モード中でも本番DB（`prod`）に `setDoc(..., { merge: true })`。保存ボタンは `data-viewer-ok`（閲覧のみの人も自分の地域は保存できる。ルールが許しているため）
- **一覧**（トレーナー・管理者）: 名前の右に「伺える地域」の列（県名を「・」でつないで折り返す・未入力は「未入力」）。セレクト `memberAreaFilter`（すべて／未入力の人／47都道府県）で絞り込み、ボタンの絞り込みと併用（ボタンの件数も都道府県で絞った後の数）。CSV に「伺える地域」の列（ロールの右・`learning-core.js` の `MEMBER_CSV_COLUMNS`）。都道府県で絞っているときは CSV のファイル名に県名を足す。行の値は `memberRows` の `row.serviceAreas`
- **管理者**（`users.html`・`users.js`）: 一覧に「伺える地域」の列。編集モーダルで地方ごとのチェックボックスを出し、**変えたときだけ** `serviceAreas`・`serviceAreasUpdatedAt` を書く（未入力の人を、何も選ばずに保存して「伺える地域なし」にしないため。管理者が未入力の人を「なし」にする操作は無い）
- **ルール**（`firestore.rules` の `match /users/{email}`）: 既存の onboarding の道とは**別の OR**で、本人（`emailIsTadakayo()`・本人のメール）が `affectedKeys().hasOnly(["serviceAreas","serviceAreasUpdatedAt"])`・`serviceAreas is list`・`size() <= 47`・`hasOnly([47都道府県名])`・`serviceAreasUpdatedAt == request.time` のときだけ書ける。管理者は今までどおり `isAdmin()`。エミュレータ `scripts/test-rules.mjs` に15件（本人OK・0件OK・47件OK・他人NG・role/address 同時NG・知らない県名NG・48件NG・配列でないNG・時刻NG・@tadakayo.jp 以外NG・管理者OK・onboarding の道は従来どおり）
- **本番反映**: Hosting（admin）と Firestore ルールだけ。Functions の変更なし

## §C26 見積書メールのリンクから承諾書に同意して発注（2026-12-04・ブランチ `feat/quote-mail-online-consent`）

**発端**: 本番は 2026-11-12 からスイッチ `appConfig/settings.orderByConsent = true`。見積もりページで事業所が自分で作った見積もりは、そのページで承諾書に同意して発注できるが、**スタッフが CRM で作った見積もり**（`staffCreateQuote`・`reviseQuote`・`setQuoteDiscount`）をメールで送ると（`quoteMailText`＝PDF添付＋「ご返信いただければ承ります」）、事業所はオンラインで承諾できなかった（「メールに見積書が添付されているだけで承諾する方法が見つからない」）。

**方針**: 新しい同意の仕組みは作らない。見積もりの `accessToken`（128bit・すでに全部の見積もりにある）で本人確認し、表示は §C12.2 の部品（`js/order-consent-page.js` の `quotesHtml`・`documentHtml`、条文は `functions/consent-document.js` の正本）、発注は既存の `acceptQuote`（承諾書の道 `acceptQuoteByConsent`）へ送る。

```mermaid
sequenceDiagram
  autonumber
  participant S as スタッフ（CRM）
  participant F as Functions（メール）
  participant U as 事業所（mitsumori.html#order=…）
  participant G as getQuoteForOrder
  participant A as acceptQuote → acceptQuoteByConsent
  S->>F: 見積書を送る（saveQuotePdf・resendQuoteMail）／作る・変更する（staffCreateQuote・reviseQuote・setQuoteDiscount の sendMail）
  F->>F: quoteOrderLinkForMail（スイッチを読み直す・発行中・最新版・期限内・まとめは同じグループ）
  F-->>U: メール（同意できるときだけ「■ オンラインでのご発注」＋アドレス。だめなら今までの文面と一字一句同じ）
  U->>G: {quotes:[{quoteId, quoteToken}]}（App Check）
  G-->>U: ok {consentDocument, entries} ／ already {consentUrl} ／ ng {code} ／ 404（無い・鍵違いは区別しない）
  U->>A: 従来の申込の入力＋consent:{agreed:true, version}（入力欄の見積もりは作り直さない）
  A-->>U: {status, consentUrl, mailed}（受注確定・承諾書の記録・「ご発注を承りました」・Chat は §C12.2 と同じ）
```

- **アドレスの形**: `https://kjk.tadakayo.jp/mitsumori.html#order=<見積もりID>.<鍵>[-<見積もりID>.<鍵>…]`（ID は英数字、鍵は16進32文字。`.` でつなぎ `-` で区切る・最大20件・重複不可）。作るのは `functions/quote-order-link.js` の `quoteOrderLinkUrl`、読むのはサーバー `parseQuoteOrderParam` とページ `OrderConsentPage.parseOrderParam`（同じ規則・テストで照合）。既存の `?t=`（LP の継続）・`?intent=order` と名前が重ならない
- **同意を受けてよいか**: `OrderLink.checkQuoteOrderLink`（純粋関数）＝スイッチがオン・全部申込済みなら `already`・案件がある・あとは `checkOrderConsent({method:"web_order"})` そのもの（not_issued・old_version・expired・already_accepted〔一部〕・not_group・group_mismatch・duplicate_*）。**本当に受注確定にするかは今までどおり `acceptQuote` のトランザクションの中で確かめる**（リンクの判定は表示の可否だけ）
- **`getQuoteForOrder`**（新規・`onRequest`・`SA_WEBHOOK`・`appCheckGate`・書き込みなし）: 形が違えば 400。**スイッチがオフなら見積もりを読む前に `{status:"ng", code:"order_by_consent_off"}`**（中身も条文も返さない）。見つからない・鍵違いは同じ 404。ok のときは `orderConsentQuoteEntry`＋`validUntil`（鍵・連絡先は返さない）。ng のときは見積番号・版・事業所名だけ
- **メール**: `quoteMailText(q, { resend, orderUrl })`。締めの段落は `OrderLink.quoteMailOrderGuide`（アドレスが無ければ今までの文面と一字一句同じ）。呼び出し3か所（`sendQuotePdf` の1件・`resendQuoteMail`・`saveQuotePdf`）と `sendQuotePdf` のまとめ（全事業所で1つのアドレス・「このお見積もり（N事業所分）」）、`staffCreateQuote` の案内メール・`mailRevisedQuote`（`reviseQuote`・`setQuoteDiscount`。受注後の改版は accepted のままなので載らない）は `OrderLink.quoteMailOrderBlock` を足す。アドレスの判定 `quoteOrderLinkForMail` は失敗しても例外にしない（メールは今の文面で送る）
- **`acceptTxRead` の断りに理由のコード**: Web の道の `not_issued`・`expired` に `details.code` を付けた（文言・HTTP の状態は同じ。従来の道の応答は details を使わないので変わらない）。承諾書の道の応答の `code` がこれまでの `failed-precondition` から理由のコードになり、見積もりページ（`errorText`）とリンクの画面（`linkStateText`）が事業所向けの文を出せる
- **鍵を外へ出さない（2026-12-04 レビュー指摘で `?order=` から変更）**: 鍵はフラグメント `#order=` に入れる（サーバーのログ・リファラーに出ない）。さらに `mitsumori.html` の `<head>` の先頭（Clarity・GA4 のタグより前）のインラインの script が、`#order=`（と旧形式の `?order=`）の値を `window.__KJK_ORDER_PARAM` と `sessionStorage`（キー `kjkOrderLink`）に移し、`history.replaceState` でアドレスから消す（ほかのパラメータ `?t=` などは残す）。解析のタグが読むのは消したあとのアドレス。`sessionStorage` の値は読み込み直し（navigation type が `reload`）のときだけ使い、普通に開いたときは消す。CSP（firebase.json）の script-src は `'unsafe-inline'` を許しているのでそのまま動く。テストは `scripts/test-quote-order-link.mjs` ⑥（タグの順番・vm で動かして消えることを確かめる）
- **ページ（`mitsumori.html`）**: `window.__KJK_ORDER_PARAM` があれば `startLinkOrder()`（`OrderConsentPage.parseOrderParam` で読む）。`body.link-order-mode` で入力欄・プレビュー・ヘッダーのボタンを隠し、`#linkOrder` に見積もりの内容と「承諾書を確認して発注へ進む」。モーダルは既存の `#orderModal`（承諾書の形）を使い、`submitOrder` の先頭で `submitLinkOrder` に分ける（`notifyWebhook` は呼ばない＝見積もりを作り直さない）。まとめはお届け先「各事業所の住所へ／1か所へまとめる」。完了の表示は `doneHtml`（宛先は「ご登録のメールアドレス」と書く。アドレスを応答で返さないため）。`js/order-consent-page.js` は `?v=20261204a` に上げた（`parseOrderParam`・`LINK_TEXT`・`linkStateText`・`quotesHtml(entries, {fromLink})`）
- **まとめ見積もり**: スタッフが作る見積もりは1件ずつ（`writeQuoteVersion` は `groupId` を引き継がない）。まとめのアドレスは見積もりページから届くまとめのメール（`sendQuotePdf` の `pdfs[]`）だけ。まとめの1件を CRM から再送すると、その事業所だけのアドレス（1件の発注・承諾書1件）になる
- **練習モード**: 公開ページは本番の Functions にだけつながるので、§C12.2 と同じく練習モードでは試せない
- テスト: `scripts/test-quote-order-link.mjs`（普通・18件。アドレスの往復と照合・判定・メール文〔オフは一字一句同じ〕・断りの文・結線）／`scripts/test-quote-order-link-emu.mjs`（エミュレータ firestore,storage・40件。オフ・再送メール→開く→発注→already・改版で古いアドレスを断る・期限切れ・まとめ1通→1回で発注・スイッチを切ったあと。`test-all.sh` の2段目）
- 本番に出すときに要るもの: **Functions** `getQuoteForOrder`（新規）・`acceptQuote`・`sendQuotePdf`・`resendQuoteMail`・`saveQuotePdf`・`staffCreateQuote`・`reviseQuote`・`setQuoteDiscount`（`--only "functions:…"` で列挙）／**hosting lp**（`mitsumori.html`・`js/order-consent-page.js`）／**hosting admin**（`manual.html` の説明だけ）。rules は不変。**Functions を先に出す**（ページが先だと `getQuoteForOrder` が無く、リンクの画面が「読み込めませんでした」になる。メールは Functions を出すまでアドレスを載せないので、順序を守れば事業所に壊れたアドレスは届かない）

## §C27 新規の受付通知に、伺える地域のスタッフを @メンション（2026-12-04・ブランチ `feat/area-mention`）

- 次田さん決定（12/04）: §C25 の `users.serviceAreas` を使い、LP からの**新しい案件**の受付通知（【新規】【新規・ご発注】）の末尾に1行足す。
  `📍 伺える方（大阪府）: 山田さん 佐藤さん ほか3名`
- 対象: その県を選んでいて、有効（`active === true`）でロールが admin／staff／未設定の人。練習生・閲覧のみ・倉庫・無効は外す（`roleAllows(user,"editor")` と同じ考え方）。Chat ID（`chatUserId`）が無い人は「名前さん」
- 並びはメール順・最大10人、超えた分は「ほか◯名」。該当者がいなければ行ごと出さない（今までどおりの投稿）
- 読み方: `users` を `serviceAreas array-contains <県>` で引く（単一項目なので複合インデックス不要）。読めなかったら空文字で、通知そのものは送る
- 対象外（変えていない）: 既存案件への追記【追記】・見積もり作成の通知（既定オフ）・担当決定【担当】・受注後の通知（業務通知）・今日の対応
- コード: `functions/notify-text.mjs` の `canTakeArea`・`areaNameLine`／`functions/index.js` の `intakeLinesFor`。テスト `scripts/test-notify-text.mjs`
- **2026-12-23 変更**: 📍 の行はメンションをやめ、名前だけ（「名前さん」）にした。担当が決まっている案件には 📍 を出さない（出し分けは「受付通知の「人」の行」の段落）

## §C28 署名済みの承諾書のファイル（PDF・画像）を CRM に保管（2026-12-04・ブランチ `feat/consent-signed-pdf`）

- 発端: 承諾書 v1.2 §7「署名済みの書面またはその写しを当法人が受け取り、本書の記録として保管（当法人が管理する記録システム）」。紙・スキャンで受け取った承諾書の写しを置く場所が CRM に無かった
- **置き場所**: Storage `consents/{承諾書のトークン}/signed/{ミリ秒}_{ファイルID}.{拡張子}`（ファイルID＝Firestore の自動ID）。記録は Firestore `consentSignedFiles/{ファイルID}`
- **`consentRequests` に追記しない理由**: `consentRequests` は `allow get: if true`（トークンを知っていればだれでも読める＝お客様に渡すアドレスで読める）。職員のメール・ファイル名をそこに書くとお客様側から見える。また編集者は `consentRequests` を自由に update できるので「追加だけ」をルールで保証できない。→ 職員だけが読める別のコレクションにし、ルールで追加だけにした（Cloud Functions は使わない＝ルールだけで条件を全部書けるため。サーバーの経路を増やさない）
- **storage.rules**（`match /consents/{token}/signed/{fileName}`）
  - read（get・list）: `isRegisteredStaff()`＝@tadakayo.jp・users に登録・`active == true`・role が trainee／warehouse でない（Firestore の `isRegistered()` と同じ。独立レビュー 中-1 で `isStaff()` から絞った＝未登録・無効の @tadakayo.jp は読めない）
  - create: 担当・管理者（上に加えて role が viewer でない。role が無い登録者も不可＝Firestore の `isEditor()` と同じ）／`resource == null`（**Storage ではファイルの上書きも create として届くため、`allow update: if false` だけでは止まらない**。エミュレータで確認）／token `[A-Za-z0-9_-]{16,128}`／ファイル名 `[0-9]{10,16}_[A-Za-z0-9]{10,40}[.][a-z0-9]{1,5}`／`application/pdf` か `image/*`（`image/svg*` は大文字小文字を問わず除く＝`lower()`）／10MB 未満／**先に作った記録 `consentSignedFiles/{fileName.split('[_.]')[1]}` があり、記録の `path` がこの場所・`consentToken` がこの token・`uploadedBy` が本人・`contentType` と `size` が届いたファイルと同じ**（独立レビュー 中-2）
  - 承諾書が発注の承諾書（`kind == 'order'`）であることは Firestore の記録の作成ルールで確かめる。記録は直す・消すができないので、Storage は記録との一致を見れば足りる（Storage から Firestore を読むのを users と記録の2文書に抑えるため、consentRequests は Storage では読まない）
  - update（メタデータの書き換え）・delete: false
- **firestore.rules**（`match /consentSignedFiles/{fileId}`・その他すべての書き込みの除外一覧にも追加）
  - read: `isRegistered()`
  - create: `isEditor()`／項目は決まったものだけ／`cases/{caseId}.orderConsentToken == consentToken`／`consentRequests/{consentToken}.kind == 'order'`／`path` が `consents/{consentToken}/signed/{数字}_{fileId}.{拡張子}`／contentType（SVG は `lower()` で判定）・size（10MB 未満・0より大）は Storage と同じ／`uploadedBy == request.auth.token.email`／`uploadedAt == request.time`
  - update・delete: false（管理者も。誤って置いたものは Firebase コンソール〔Admin 権限〕で扱う）
- **画面**: `admin/js/quote-admin.js`
  - 「署名済みの承諾書を受け取った（受注確定にする）」「取り直した承諾書を受け取った」のダイアログに添付欄（任意・複数）。確定の前に形を確かめ（`validateSignedFiles`）、`staffAcceptQuote` の返事の `consentToken` に保存。保存に失敗しても受注確定・承諾書の記録は戻さない（結果の画面に「もう一度追加してください」）
  - 見積もりカードの「発注の承諾書」の下に「署名済みの承諾書のファイル」: 一覧（ファイル名・追加した人・日時・種類・大きさ）／開く／「ファイルを追加」（閲覧のみの人には出さない＝`ctx.canEdit`）
  - 一覧は `caseId == この案件` と `consentToken == この案件の承諾書` の2つを読んで合わせる（取り直し前の承諾書のファイル・まとめ見積もりで他の案件から置いたファイルも出る。単一項目の等号なので複合インデックス不要）。各記録の `getMetadata` が `storage/object-not-found` なら「ファイルが保存されていません（もう一度追加してください）」と出し、開こうとしても同じ文を出す
- **保存の手順**（`admin/js/consent-signed-files.js`・1ファイルずつ）: ①`consentSignedFiles/{ファイルID}` に記録を作る（失敗したら、同じIDの自分の記録がもうあれば成功扱い。`permission-denied` はやり直さない。それ以外は1回だけやり直す）→ ②Storage に置く → ③置けた直後に `activities`（type memo）に「承諾書の署名済みファイルを保存（ファイル名）」を1件（途中で画面を閉じても、置けた分は残る）。②で失敗すると記録だけが残る＝**隠れた孤立ファイルより、一覧に見える欠落を選んだ**（独立レビュー 中-2）。Storage は `st.js` 経由（練習モードでは保存しない）
- **開くとき**: `getBlob` で読み、決まった種類（PDF・JPEG・PNG・WebP・GIF）だけ新しいタブで表示、それ以外（HEIC など）は保存。Blob の種類は `safeBlobType` で決め直す（中身を実行させない）。`getBlob` が失敗したらエラーを出すだけ（`getDownloadURL` での代わりの開き方はしない・独立レビュー 低-1）
- **download token について（正確に）**: 画面は `getDownloadURL` を使わず、URL をどこ（Firestore・Chat・メール）にも保存しない。ただし、Web SDK でアップロードした時点で Storage 側のメタデータに download token が付く場合があり、それを止めることはこの改修ではしていない（token を知る経路は、Storage のメタデータを読める Admin 権限だけ）
- **CORS**: `getBlob` はバケットの CORS が要る。本番バケットは GET/HEAD・origin `kjk-tadakayo-admin.web.app`／`.firebaseapp.com`／`admin.kjk.tadakayo.jp` を許可済み（12/04 確認）。**プレビューチャネルの origin は入っていないので、プレビューでは「開く」が失敗しうる**（保存はできる）
- 判定・文面: `admin/js/consent-signed-files-rules.js`（純粋関数）
- 練習モード: 保存しない（Storage は本番のバケットだけ）。一覧は練習DBの `consentSignedFiles`（空）
- 個人情報: 利用者の欄は作らない。ファイル名は事業所の承諾書の名前を想定（マニュアルで「利用者さんのお名前を入れない」と案内）
- 対象外: 案件の「完全削除」は `consentSignedFiles`・Storage のファイルを消さない（承諾書の記録と同じく残す。消すのは Admin 権限で）。`purgeExpiredData` も触らない
- テスト: `scripts/test-consent-signed-files.mjs`（普通・23件）／`scripts/test-rules.mjs` の「署名済みの承諾書のファイル」（エミュレータ・89件: Firestore の追加・直す・消す・読む・一覧・kind、Storage の記録との一致・置く・上書き・メタデータ・消す・読む・一覧・種類〔大文字の SVG〕・10MB）
- 本番に出すときに要るもの: **storage rules**・**firestore rules**（`scripts/deploy-rules.mjs`）→ **hosting admin**（`admin/js/quote-admin.js`・`admin/js/case-detail.js`・`admin/js/consent-signed-files.js`・`admin/js/consent-signed-files-rules.js`）。Functions は変えていない
- 出したあとの確認: ①本番の管理画面で「開く」が通るか（CORS）②担当のアカウントで PDF を1件置いて開く ③閲覧のみのアカウントで「ファイルを追加」が出ないこと


## §C29 見積もりページのサービス種別 → 助成金の区分（2026-12-04・ブランチ `feat/mitsumori-service-type-plan`）

**発端**: 案件 #539（短期入所生活介護）。見積もりページで事業所が区分の3択（ラジオ `plan${s}`＝houmon/kyojyu/other）から「居住・入所系」を選び、承諾書に同意して受注確定になった（正しくは houmon）。「訪問・通所・短期滞在系」の説明に短期入所が無く、短期入所は折りたたみの完全リスト（直書き）にしか出ていなかった。

**方針**: 区分を事業所に選ばせない。サービス種別（交付要綱 別添の35種類）を選ばせ、区分は表で決める。サーバーも同じ表で決め直す。

| 部品 | 中身 |
|---|---|
| `functions/service-type-plan.js`（**正本**・UMD）／`js/service-type-plan.js`（バイト単位の写し・`scripts/check-pricing-sync.sh` と `scripts/test-service-type-plan.mjs` で照合） | `SERVICE_TYPE_PLANS`＝`{code, name, plan, group, label?, caseType}`×35。`resolveServiceType(code, name)`（コード優先・両方来て食い違えば表に無い扱い）・`findByCode`・`namesByPlan`・`PLAN_SHORT`・`GROUPS`（選択肢の見出し＝サービスの形。区分は出さない） |
| `admin/js/service-types.js`（CRM の事業種別・ESM・**変えていない**） | `caseType` は ここの `name`。`planOfServiceType(caseType) === plan` をテストで全件確かめる＝二つの表が食い違わない。CRM の事業種別（区分が分かるもの）は、介護予防支援（読み替え）と「その他」以外すべて見積もりの選択肢から選べることもテスト |
| `mitsumori.html` | 事業所ごとに `<select id="serviceType${s}">`（optgroup 8・35件・値はコード）→ `#svcResult${s}`「種別 → 区分（助成金の上限・最大台数）」。区分は `service.plan`（未選択の間は計算用に仮で houmon・ロックのまま）。送信に `serviceCode`・`serviceType`（別添の名称）。完全リストは `renderServiceFullList()` が表から描く。見積書の備考・申込の確認・法人合計にも種別 |
| `fonts/build-subset.sh` | `js/service-type-plan.js`・`js/order-consent-page.js` の文字も拾う（JS で描く文言。承諾書の「汎・刻・署」が欠けていた）。サブセットを作り直した。woff2 は1年キャッシュ（immutable）なので、6つの HTML の `@font-face` を `NotoSansJP-subset.woff2?v=20261204` にした（作り直したら上げる） |

**サーバーの決め直し（`validateMitsumoriOfficeInput`）**

1. `serviceCode`／`serviceType` のどちらかが来たら → 表で決める。表に無い・コードと名称の食い違いは **400「サービス種別が、助成金の対象サービスの一覧にありません」**（まとめは1件でもあれば全体を書き込み前に 400）。
2. 台数は4つとも 0 以上の整数（空は 0・数字の文字列は可）。補助対象の合計は決めた区分の `maxQty` まで、追加（自己負担）はそれぞれ 0〜10 台。外れたら書き込む前に 400（マイナスで上限の確認をすり抜けさせない）。種別なしの古い道でも同じ確認をする。
3. 画面の `subsidyCategory` と違えば **サーバーの判定が正**（`planCorrected`→対応記録に「画面の指定（…）ではなく、サービス種別から決めた区分で作りました」）。
4. **種別が来ない（古い画面のキャッシュ）**: 閉じる日の前日までは従来どおり `subsidyCategory` で受ける。`quotes.serviceType/serviceCode = null`、対応記録に「サービス種別: なし（種別の欄が無い古い画面から…）」、Chat の本文に「⚠ サービス種別なし（古い画面）」。
   **閉じる日**: 既定 `MITSUMORI_LEGACY_CLOSE_DATE = "2026-12-21"`（JST・その日を含めて以降は 400「サービス種別の指定がありません…開き直してから」）。`appConfig/settings.mitsumoriLegacyCloseDate`（"YYYY-MM-DD"）があればそちらが優先（延ばす・早める。空・不正な形は既定に戻る。閉じたくなければ "2099-12-31"）。設定は webhookMitsumori が毎回読み直す（承諾書のスイッチと同じ読み取りで1回）。まとめ見積もりは1件でも種別なしなら全体を 400。

**保存**: `quotes.serviceType`（別添の名称）・`quotes.serviceCode`。`cases.serviceType` は `caseType`（新規の案件は作成時、既存は空のときだけ埋める。違う値が入っていれば書き換えず対応記録に ⚠）。`caseType: null` は 59（特定入所者介護サービス等）だけ。42 住宅改修・81 市町村特別給付は「その他」。

**案件の決め方の変更**: `findActiveCase(email, officeName, caseType)`（中身は `findActiveCaseDetail`）— caseType を渡すと、事業種別が入っていて違う案件を候補から外す（1事業1案件。同じ事業所名で別サービスの見積もりが、別の事業種別の案件の版を上書きしない）。外した案件のうち同じ事業所（名前・メール）のもの（sibling）があれば、新しい案件の事業所の記録（offices）はその officeId を使い回し（統合の読み替えあり・無くなっていれば新しく作る）、対応記録に「同じ事業所の案件 #N（事業種別 …）とは別の事業種別のため、新しい案件に分けました（事業所の記録は共通）」。まとめ見積もりで同じ事業所名を種別違いで送ったときも同じ。継続リンク（leadToken）の案件の事業種別が入っていて見積もりの種別と違うときは、リンクを使わずに上の探し方に任せる（対応記録に一言）。LP 問い合わせ（`webhookLpInquiry`）は caseType を渡さない＝従来どおり。二重送信の抑止（`sameConfig`）は種別コードも比べる。
申請の数え方（要綱 第4条・別表）: 申請は介護事業所番号ごとに1回。複数のサービスを行う事業所は、区分ごとの助成限度額の合計まで。CRM の「1事業1案件」はこの限度額を事業種別ごとに数えるための持ち方。

**スタッフの見積もり**: `quote-admin.js` の「見積もりを作る」は `createPlanDefault(cases.serviceType)`（CRM の `planOfServiceType`）でプランの既定値を選ぶ。未設定・総合事業は houmon＋赤字の注意。「その他」は other を選んだうえで赤字の注意（区分を確かめる）。select は手で変えられる。サーバー（`staffCreateQuote`・`reviseQuote`）は変えていない（スタッフの選択を正とする）。

**テスト**: `scripts/test-service-type-plan.mjs`（要綱の別添との一致・写しの一致・CRM 表との一致・画面とサーバーの結線）・`scripts/test-service-type-plan-emu.mjs`（#539 の再現で houmon に決め直す・表に無い/食い違い/上限超えは 400 で何も書かない・古い画面・まとめ・既存案件の事業種別を埋める・59）。

**出すとき**: Functions（`webhookMitsumori` だけ）を先に → hosting lp（`mitsumori.html`・`js/service-type-plan.js?v=20261204a`・`fonts/NotoSansJP-subset.woff2`）→ hosting admin（`quote-admin.js`）。Functions を先に出せば、旧画面（種別なし）も新画面も受けられる。

**運用**: 本番反映が 12/7 より遅れたら、`appConfig/settings.mitsumoriLegacyCloseDate` を「反映日＋2週間」に入れる（既定 2026-12-21 のままだと古い画面の猶予が短くなる）。

## §C30 振り分け担当と受付通知の2行・振り分け待ち（2026-12-14・第1段・ブランチ `triage-1`）

> **12/14 追記（必須化・ブランチ `triage-required`）**: 下の「空の県は既定の人（次田さん）」は**廃止**。`triageAssignees` に `"unknownPref"`（県が分からない問い合わせ）を足した48行を必ず埋める。読み方は「その県の人 → 県が不明なら `unknownPref` → どちらも空なら `[]`」（`triageEmailsFor`）。保存時は `missingTriageKeys` が空の行を返し、1行でもあれば設定画面は保存全体を止める。`fillEmptyTriage`＝「全部の県に同じ人を入れる」（空の行だけ埋める）。受付通知は担当が空のとき `🧭 振り分け担当（◯◯県／県が不明）: 未設定`（メンションなし・`triageUnsetLine`）。振り分け待ちの範囲は「管理者は全部／担当の人は受け持つ県（`unknownPref` の担当は県不明分も）」。`isTriageDefault`・`TRIAGE_DEFAULT_*` は削除。

**目的**: 新しい問い合わせの最初の担当（振り分け）を県ごとの担当に任せ、受付の通知に名前を出し、担当がまだいない案件を「振り分け待ち」として見える化する。設計は `side-session-notes/…/設計_第1段_振り分け担当と受付通知_20261214.md`（決定1〜4）。さかのぼり（決定4）はこの段に含めない（本番に出したあとで別に行う）。

**データモデル**
- `appConfig/settings.triageAssignees` = `{ "東京都": ["mail@…", …], … }`。**空の県は作らない**: 値が無い県・空の県・県が不明の案件は既定の人（`yoshinao-tsukuda@tadakayo.jp`）として読む（`admin/js/triage-rules.js`＝`functions/triage-rules.mjs`）。保存時は47県すべてに1人以上を入れて書く（`triageMapForSave`）。管理者だけが書ける（`appConfig` の既存ルール）
- `cases.triagedBy`（メール）・`triagedByName`（users の表示名）・`triagedAt`（= assignedAt）。**一度入ったら上書きしない**。クライアントは作成・更新とも書けない（`firestore.rules` の `caseTriageUntouched`／`caseTriageUntouchedOnCreate`。管理者も不可・直す画面は第3段で Callable にする）

**振り分けた人の記録（Functions `onCaseAssigned`）**: 条件は `accept-flow.js` の `shouldRecordTriage`（担当が空→人・triagedBy がまだ無い・assignedBy がある・assignedAt が変わった・対象外／統合元でない）。「自分で自分」の通知取りやめ（isSelfAssign）の**前**に `recordTriagedBy` が書く（トランザクションで最新の案件を読み直して「まだ空」を確かめる）。統合（mergeInto）は assignedBy が無いので書かれない。この書き込みで再発火しても、担当が変わっていないので `shouldNotifyAssign` が false＝ループしない。

**受付通知の「人」の行**（2026-12-23 変更）（`notify-text.mjs` の `intakeAssignLines`・`groupIntakeLines`。`index.js` の `intakeLinesFor`）: 【新規】【新規・ご発注】【追記】【見積】【受注】の5種類。順は人の行（👤 か 📍）→ 🧭。担当あり（`assignedUserId`）: `👤 担当: @本人`（Chat ID が無ければ「名前さん」）＋ `🧭 振り分け: ◯◯さん`（名前だけ。`triagedByName`／`triagedBy` が無い案件は出さない）。📍 は出さず、users の地域検索もしない。担当なし: `📍 伺える方（◯◯県）: 山田さん …`（名前だけでメンションしない。県が分かり該当者がいるときだけ）＋ `🧭 振り分け担当（◯◯県）: @…`／その県が空なら `unknownPref` の人へ `🧭 振り分け担当（◯◯県・未設定のため代わり）: @…`（12/23）／それも空なら `未設定`／県が不明なら `🧭 振り分け担当（県が不明）: …`（📍 は出さない）。県は 渡された県 → 事業所の prefecture → 事業所の住所からの推定。まとめ見積もり・まとめ受注は案件ごとに行を作り、全部同じなら1組・違えば「案件 #番号」の見出しで分ける。【見積】の ON/OFF（`notifyQuoteChat`）は変えていない。

**画面**: 設定「振り分け担当（都道府県ごと）」（`admin/js/triage-ui.js`・管理者だけの画面）／ホーム「振り分け待ち」（0件は出さない・`admin/js/triage-wait.js`・範囲は受け持つ県／管理者と既定の人は全部）／案件一覧の絞り込み「振り分け待ち」と `?triage=wait`。

**テスト**: `scripts/test-triage-rules.mjs`（読み方・待ちの判定・2行の文言・記録の条件・結線）／`scripts/test-triage-emu.mjs`（onCaseAssigned と LP の【新規】【追記】の実際の投稿文）／`scripts/test-rules.mjs`（triagedBy をクライアントが書けない）／`scripts/ui/screens.test.mjs`（設定・ホーム・案件一覧）。

**出し直す Functions**: `onCaseAssigned`・`webhookLpInquiry`・`webhookMitsumori`・`acceptQuote`（承諾書の同意の道 `acceptQuoteByConsent` も同じ関数の中）。スタッフが電話などで受注確定する `staffAcceptQuote` の通知は今回は変えていない。`notify-text.mjs`・`triage-rules.mjs`・`accept-flow.js` を読む関数は全部再デプロイが要る。firestore.rules も出す。

**12/21 追記: 振り分けた人の表示と変更（ブランチ `triage-edit`・提案「担当の並びと振り分けの表示・変更・締め後のロック」決定1〜4）**
- **一覧**（`admin/cases.html`・`cases.js`）: 列は 案件番号・事業所名・ステータス・担当営業・振り分け・担当者・地域・都道府県・市町村・流入元・紹介元・訪問予定日・受信日・最終更新。「振り分け」は名前だけ（`assignee-label.js` の `triagedLabel`＝users の名前 → 写し `triagedByName` → 無ければ「—」）。並べ替えキー `triagedByName`。CSV は「担当営業」の右に「振り分け」。一覧では変えない（決定2）
- **案件の画面**（`case-detail.html` の `#triageRow`・`case-detail.js` の `renderTriageRow`／`saveTriage`）: 担当営業の下に名前と振り分けた日（JST `YYYY/MM/DD`）。変えられる人（`admin/js/triage-edit.js` の `canChangeTriage`＝管理者か、案件の県〔`areaOf`・事業所→住所〕の `triageEmailsFor` に自分がいる人）だけ `assignee-picker` のボタン（`noUnassigned:true`＝「未割当」の行なし・候補は `PURPOSE.ASSIGNEE`）。練習モードは名前だけ（代役 `setCaseTriage` は止めるだけ）
- **Callable `setCaseTriage({ caseId, userId, reason?, confirmClosed? })`**（`functions/triage-edit.js`・index.js 末尾で require）: requireStaff（editor）→ 新しい人は有効なスタッフ・管理者（ロール未設定可）でいまの人と違うこと → 管理者でなければ `triageEmailsFor(settings.triageAssignees, 県)` に自分が入っていること（県は受付通知と同じ `prefectureOfOffice`）→ 完了月（`completionOf`・`supportChecklists/{id}.performance` と `shipments where caseId==id`）の `rewardClosings/{月}` が `status:"closed"` なら: 非管理者は `failed-precondition`、管理者は `confirmClosed` が無ければ `failed-precondition`＋details `{locked:true, month}`、理由が空なら `invalid-argument`。書き込みはトランザクション（読んだ triagedBy が変わっていたら `aborted`）で `triagedBy`・`triagedByName`・`triageChangedAt`・`triageChangedBy`・`triageChangedByName`・`updatedAt` と activities（memo「振り分け変更 → 名前」本文「変更前: …」＋締め済みなら月と理由）。**`triagedAt` は最初に振り分けた時刻のまま**。`assignedUserId`・`assignedAt` は触らないので `onCaseAssigned` の通知・記録は動かない（`shouldNotifyAssign` が false）。上の「一度入ったら上書きしない」は onCaseAssigned の話で、人が変えるのはこの Callable だけ（ルールは今までどおりクライアントに書かせない）
- **締めた月**: 締めた数字は動かさず、次の月の `getRewardReport` に「締め後の差分」（前の人の振り分け 取り消し／新しい人 追加）が自動で出る（reward.js の変更なし）。警告の単価は `ratesFrom(settings).triage`
- **テスト**: `scripts/test-triage-edit-emu.mjs`（38件・権限・県・選べない人・締め後・差分・onCaseAssigned）／`scripts/test-triage-edit.mjs`（画面の決まり）／`test-assignee-label.mjs`・`test-assignee-picker.mjs` に追加
- **出す順番**: Functions `setCaseTriage` → Hosting（索引・ルールの変更なし）

## §C31 伴走実績・報酬（画面・月の締め・2026-12-14・第3段・第4段・ブランチ `reward-2`）

**何か**: 伴走支援の記録（`supportChecklists/{caseId}.performance`）と請求書（`shipments`）がそろった案件を月ごとに数え、報酬を出す。数え方は第2段の純粋関数 `admin/js/reward-core.js`（コピー `functions/reward-core.mjs`・`check-shared-sync.sh` が一致を見張る）。画面とサーバーは同じ関数を使う。

**データモデル**

| 場所 | 中身 | 読める人 / 書ける人 |
|---|---|---|
| `appConfig/settings.rewardRates` | `{ performer, trainee, triage }`（正の整数。無い・不正なら既定 15000・5000・1000） | 読む＝登録職員 / 書く＝管理者だけ（既存の appConfig のルールのまま） |
| `rewardClosings/{YYYY-MM}` | `{ month, status:"closed", report:{ people, ojt, totals, rates }, carried:[{ kind:"added"か"removed", fromMonth, caseId, caseNumber, officeName, userId, userName, role, amount, month, invoiceNo }], closedAt, closedBy, closedByName }`。`people[].lines[]` が人×役の行（案件ID・番号・事業所・サービス種別・請求書番号・金額）。**`carried`＝締めた時点で画面に出ていた「締め済みの前の月たちの差分」（元の月 `fromMonth`）。締めた月の支払い＝ `report` ＋ `carried`**（`movedTo` は保存しない） | **クライアントからは読み書きとも不可**（管理者も。`firestore.rules` の個別 match＋「その他すべて」から除外）。Functions だけ |
| `rewardClosings/{YYYY-MM}/history/{auto}` | 締めを外した記録 `{ reopenedAt, reopenedBy, reopenedByName, reason, previous:{ closedAt, closedBy, closedByName, report } }` | 同上。締めを外すと親の文書は消え、履歴だけが残る（締め直すときは新しい文書） |

**Callable**（`functions/reward.js`・index.js は末尾で require と exports だけ・region asia-northeast1・fn-batch-sa）

| 名前 | 権限 | 動き |
|---|---|---|
| `getRewardReport({ month })` | 登録済みで有効（練習生・倉庫は requireStaff が拒否） | 管理者は全員分、ほかは `viewerId`＝自分のメールで自分の分だけ（人・OJT・あと一歩・差分とも、サーバーで絞ってから返す）。締めた月は締めた数字（スタッフにも自分の行だけに絞る）。M より前の締め済みのすべての月の「まだ払っていない差分」を `diffs:[{ month(元の月), lines[] }]` で付ける（M が締め済みなら保存した `carried` をそのまま返す）。単価 `rates` は管理者にだけ返す。非管理者には締めた管理者のメールを返さない（`closedBy` は空・名前と日時だけ）。非管理者が締め済みの月を見るときは読み込みを省く（`almostSkipped:true`・あと一歩は空） |
| `closeRewardMonth({ month })` | 管理者 | 全員分を `rewardClosings/{月}` に `create`（すでにあれば `already-exists`＝二重に締めない・同時に押しても1つだけ）。**月が終わってから（JST で翌月1日以降）だけ**＝当月・未来の月は拒否。そのとき画面に出ていた差分を `carried` として一緒に固定 |
| `reopenRewardMonth({ month, reason })` | 管理者 | 理由が必須（500字まで）。トランザクションで履歴を足して親を消す |

**読む量の絞り方**: 対象月 M について、`supportChecklists` は `performance.date <= "M-31"`、`shipments` は `invoicedAt <= "M-31"`（読む項目は `select` で絞る＝記録は `performance` だけ・出荷は `caseId`・`status`・`invoicedAt`・`soNumber`。1回の呼び出しで読み込みは1回で、前の月たちの数え直しも同じ結果から作る）（日付の文字列の範囲検索・**索引の追加は要らない**）。案件は、その2つに出てくる案件だけを `getAll`（必要な項目だけ）。月 M の数字は記録・請求書の日付が M の末日以前のものだけで決まるので、結果は変わらない。OJT の累積と「あと一歩」は**その月の終わりの時点**の値になる。

**締め後の差分（台帳・2026-12-14 M1）**: 締め済みの月 X の「まだ払っていない差分」＝ いまの数え方での X の行（X を締めたときの単価で数える）と、**X で払った行**との違い。X で払った行＝ X のスナップショットの行 ＋ X より後に締めた月の `carried` のうち `fromMonth = X` の行（追加は足し・取り消しは引く）。キーは 案件・人・役・金額。`getRewardReport(M)` は M より前の締め済みのすべての月についてこれを出す（月ごとにまとめ、元の月を明記）。M を締めるとき、その一覧を `carried` に固定する＝次の月には同じ行が出ない（二重に払わない）／締め後に取り消した行は「取り消し」、取り消した行が再び現れれば「追加」になる。取り消しの行には、いまの完了月が元の月と違えば `movedTo`（取り消し→再発行で月が移ったとき・二重に払わない目印・M2）。X の画面の数字は変えない。CSV には差分の行も入る（役の列＝「差分（◯月分）」＋役・取り消しは金額マイナス）。

**画面**: `admin/rewards.html`・`admin/js/rewards.js`（部品は `admin/js/reward-view.js`）。メニュー「調べる」。練習モードでは `practice-stubs.js` の代役が練習DBの記録から数える（月は締めない・単価は変えられない）。単価の保存は画面から `appConfig/settings` へ merge（管理者のルール）。

**テスト**: `scripts/test-reward-core.mjs`（数え方・第2段）／`scripts/test-reward-screen.mjs`（画面の部品・サーバーの純粋関数・配線・ルールの文面）／`scripts/test-reward-emu.mjs`（Callable を Firestore エミュレータで: 管理者は全員分・スタッフは自分だけ・締め・二重に締めない・締めたあとの変更と差分・締めを外す履歴・単価）／`scripts/test-rules-catchall.mjs`（rewardClosings を読み書きできない・単価は管理者だけ）／`scripts/ui/screens.test.mjs`（管理者・スタッフ・閲覧のみ・練習モードの画面）。

**出す順番**: Functions（`getRewardReport`・`closeRewardMonth`・`reopenRewardMonth` を `--only` で列挙）→ `firestore.rules` → Hosting（画面）。

**請求の記録（2027-01-01・ブランチ `feat/reward-claims`）**: 担当者が法人に請求した（業務報告シートに入れた）かどうかを、案件×人×枠で持つ。枠 `slot` は `support`（実施者・トレーナー・練習生）と `triage`（振り分け）。
- `rewardClaims/{案件ID}__{メール}__{slot}` ＝ `{ caseId, caseNumber, officeName, serviceType, userId, userName, slot, roles, amount, doneMonth, month(請求した月), source, claimedAt, claimedBy, claimedByName }`。取り消しは `rewardClaimHistory/{auto}` に元の記録と理由を残して消す。どちらもクライアントからは読み書き不可
- Callable（`functions/reward-claim.js`）: `getRewardClaims`（管理者は全員分・ほかは自分だけ）／`markRewardClaimed({ items, month })`（自分の分だけ・管理者は全員分・閲覧のみ不可・金額はサーバーで計算・100件まで・1件でも請求できないものがあれば全部やめる）／`cancelRewardClaim({ claimId, reason })`（管理者だけ）
- **支払い済み（2027-01-02・ブランチ `feat/reward-paid`）**: 請求の記録に `paidDate`（YYYY-MM-DD）・`paidAt`・`paidBy`・`paidByName` を足す。Callable `markRewardPaid({ month, paidDate, claimIds, total })`・`undoRewardPaid({ month, claimIds, total, reason })`（どちらも管理者だけ）。対象は画面に出ていた請求の記録の ID（件数と金額だけの照合だと、同じ額の別の件に入れ替わったときに気づけない）。1件でも無い・状態が違う・金額が違えば `aborted` で1件も書かない。締めた月にも付けられる。取り消しは `rewardClaimHistory` に `kind: "paid-undo"` で残す。支払い済みの請求は `cancelRewardClaim` できない。ルールの変更なし。出す順番: Functions 4本（`getRewardClaims`・`cancelRewardClaim`・新しい2つ）→ Hosting
- 締めた月には足せない・取り消せない。`closeRewardMonth` は同じトランザクションで、その月の請求の件数・金額・人ごとを `rewardClosings/{月}.claims` に固定する
- 状態の判定は `reward-core.js` の `buildClaimRows`（画面の部品は `reward-claims-view.js`）。過去の請求は `scripts/import-reward-claims.mjs`（既定は書かない・`--apply` で取り込み）
- 出す順番: Functions 5本（上の3つ＋`closeRewardMonth`・`reopenRewardMonth`）→ `firestore.rules` → Hosting → 過去分の取り込み
- テスト: `scripts/test-reward-claim.mjs`・`scripts/test-reward-claim-emu.mjs`・`test-rules-catchall.mjs`

**未対応・申し送り**: 「あと一歩」の請求書だけの案件は、この機能の前の案件も含めて出る（件数が多いと先頭100件だけ表示）。12/1 からのさかのぼりは第1段の本番のあとで一覧を見せてから。
