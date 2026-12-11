# 調査A：CRM・業務SaaSが「初心者が迷わない」ために持っている仕組み

- 調査日（出典の取得日）：**2026-12-11**（以下の出典はすべてこの日に確認）
- 目的：タダカヨの介護情報基盤 伴走支援CRM（問い合わせ→担当割り当て→事業所情報の確認→見積作成→見積メール送付→訪問日程→承諾・発注→出荷→請求・入金）を、ITに慣れていない介護職出身スタッフ・練習生が迷わず使えるようにするための参考
- 方針：公式ヘルプ・公式ブログ・公式学習サイト（Trailhead / Microsoft Learn 等）を優先。公式で確かめられなかった点は「第三者情報」と明記した。引用は避け、要点を自分の言葉でまとめた。

---

## 1. Salesforce

### 1-1. Path（パス）＋ Guidance for Success（成功へのガイダンス）
- **画面で起きること**：レコード（商談・リードなど）の上部に、段階（ステージ）を矢羽根のように並べたバーが出る。今の段階が強調され、段階をクリックすると、その段階で入れるべき「重要な項目（Key Fields）」と、管理者が書いた「成功へのガイダンス（コツ・社内ルール・注意点）」がバーの下に開く。「段階を完了にする」ボタンで次へ進む。
- 重要項目は段階ごとに少数（第三者情報では最大5つ）に絞る設計。必須項目や入力規則に関わる項目を置くのがよいとされる。
- **Path Celebrations**：指定した段階（例：受注）に到達すると画面に紙吹雪が出る。達成感を出す小技。
- **迷いを減らす点**：「今どこにいるか」「この段階で何を入れるか」「どうやればうまくいくか」が、同じ画面のその場で分かる。マニュアルを別に開かなくてよい。
- 出典：
  - Trailhead「Optimize Sales Processes with Path」 https://trailhead.salesforce.com/content/learn/modules/sales_admin_optimize_salesforce_for_selling/sales_admin_optimize_for_selling_unit_1
  - Salesforce Help「Create paths to guide your users」 https://help.salesforce.com/apex/HTViewHelpDoc?id=path_overview.htm
  - Trailhead「Customize Opportunity Stages」 https://trailhead.salesforce.com/content/learn/projects/customize-a-sales-path-for-your-team/customize-opportunity-stages
  - Salesforce Admins Blog「Introducing Salesforce Celebration」 https://admin.salesforce.com/blog/2019/introducing-salesforcecelebration
  - （第三者）Salesforce Ben「Implement Salesforce Path」 https://www.salesforceben.com/implement-salesforce-path/

### 1-2. Dynamic Forms（動的フォーム）
- **画面で起きること**：入力画面の項目・区画を、条件に応じて出したり隠したりできる。条件はレコードの値（例：段階が「見積」のときだけ見積関連の項目を出す）、使っている人の属性（役割）、端末（スマホのときだけ表示）など。項目単位の条件は入力中にその場で反映、区画単位は保存後に反映。
- **迷いを減らす点**：今関係のない項目を見せない＝画面が短くなり「どこに何を入れるか」で迷わない。役割ごとに見える項目を変えられる。
- 注意：条件を複雑にしすぎると保守が難しく表示も遅くなる（第三者情報）。
- 出典：
  - Salesforce Admins Blog「3 Ways to Drive Productivity with Dynamic Forms」 https://admin.salesforce.com/blog/2023/3-ways-to-drive-productivity-with-dynamic-forms
  - Trailhead「Upgrade to Dynamic Forms」 https://trailhead.salesforce.com/content/learn/projects/quick-start-dynamic-forms/upgrade-to-dynamic-forms
  - Trailhead「Add Visibility Rules for Dynamic Pages」 https://trailhead.salesforce.com/content/learn/modules/lightning_app_builder/add-visibility-rules-for-dynamic-pages-lab

### 1-3. In-App Guidance（アプリ内ガイダンス：プロンプト／ウォークスルー）
- **画面で起きること**：画面の上に吹き出し（プロンプト）を出す。種類は「浮かぶ」「特定のボタンを指す」「横に固定」の3つ。複数の吹き出しをつないだ「ウォークスルー」（最大10ステップ）で、ページをまたいで手順を一つずつ案内できる。誰が見たか・最後まで進んだかの集計も見られる。
- **迷いを減らす点**：新しい機能や手順を「実際の画面の、そのボタンの横」で教える。対象者（役割）を絞って出せる。
- 留意：情報量が多い説明や前提知識の説明には向かない（そこはヘルプ記事に任せる）と公式も説明。
- 出典：
  - Trailhead「Create In-App Prompts」 https://trailhead.salesforce.com/content/learn/modules/user-engagement/create-in-app-prompts
  - Trailhead「Promote Feature Adoption and Discovery」 https://trailhead.salesforce.com/content/learn/modules/user-engagement/promote-feature-adoption-and-discovery

---

## 2. HubSpot

### 2-1. オンボーディング用チェックリスト（Checklists）
- **画面で起きること**：導入・初期設定でやることを、あらかじめ用意されたタスクの一覧として表示。タスクごとに完了チェック、担当者と期日を割り当てられる。完了済みは隠せる。自社用のテンプレートを作って使い回せる。
- **迷いを減らす点**：「次に何をすればいいか」を一覧で示し、終わったものが消えていく。担当と期日が付くので抜けが分かる。
- 出典：HubSpot Knowledge Base「Manage onboarding to-do lists with checklists」 https://knowledge.hubspot.com/help-and-resources/manage-onboarding-to-do-lists-with-checklists

### 2-2. 取引パイプライン（Deal pipeline）と段階ごとの入力項目
- **画面で起きること**：取引を段階ごとの列（カンバン）で並べる。段階に「この段階に入るときに出す項目」を設定でき、「おすすめ」にも「必須」にもできる（必須はProfessional以上）。段階ごとに確度を持たせ、見込み額を自動計算。「受注」「失注」の段階を必ず置く。
- **迷いを減らす点**：カードを次の列に動かした瞬間に、その段階で必要な項目だけが入力画面に出る。入れないと先へ進めない設定もできる。
- 弱点（コミュニティ情報）：最初から後ろの段階で作成すると必須が効かない、段階ごとに必須を個別に積む必要がある等。
- 出典：
  - HubSpot Knowledge Base「Set up and customize pipelines」 https://knowledge.hubspot.com/object-settings/set-up-and-customize-pipelines
  - （コミュニティ）「Mandatory properties on Deal stages get skipped when creating a deal」 https://community.hubspot.com/t5/HubSpot-Ideas/Mandatory-properties-on-Deal-STAGES-get-skipped-when-creating-a/idc-p/578789/highlight/true

### 2-3. レコード画面のサイドバー（左：基本情報／中央：活動／右：関連）とプレビュー
- **画面で起きること**：レコードを開くと、上部に名前などの「ハイライト」、左サイドバーに「このレコードについて（About this）」の主要項目、中央に活動履歴、右に関連する会社・取引などのカード。一覧からはサイドパネルで中身をのぞける（プレビュー）。カードは「特定の値のときだけ出す」条件付き表示ができる（例：顧客になったら顧客情報カードを出す）。
- **迷いを減らす点**：どのレコードも同じ配置なので「どこを見れば何があるか」を覚えやすい。一覧から画面遷移せずに確認できる。
- 出典：
  - HubSpot KB「Understand the default record layout」 https://knowledge.hubspot.com/records/understand-the-default-record-layout
  - HubSpot KB「Customize records」 https://knowledge.hubspot.com/object-settings/customize-records
  - HubSpot KB「Customize record previews」 https://knowledge.hubspot.com/object-settings/customize-record-previews

### 2-4. ナビゲーションの再編（2023〜24年に上部メニュー→左サイドバーへ）
- **画面で起きること**：メニューを画面上部から左の縦並びに移し、業務の分類（CRM／マーケティング／コンテンツ／営業／売上〔見積・請求・支払い〕／サービス／データ管理／自動化／レポート…）でまとめた。よく使う画面は「ブックマーク」に最大10件。上部に全体検索。
- **迷いを減らす点**：「やりたい業務」からメニューを探せる。「見積・請求・支払い」を Revenue（売上）という一つの分類にまとめている点は、タダカヨの「見積→請求・入金」の並べ方の参考になる。
- 反省点（コミュニティ）：サイドバーが既定で畳まれ、マウスを乗せると開く挙動が研修中に邪魔、告知なしの変更でブックマークが崩れた、という不満が出ている→**メニュー変更は告知と移行期間をセットに**。
- 出典：
  - HubSpot KB「A guide to HubSpot's navigation」 https://knowledge.hubspot.com/help-and-resources/a-guide-to-hubspots-navigation
  - HubSpot Product Blog「New HubSpot nav」 https://product.hubspot.com/blog/new-hubspot-nav
  - HubSpot Partner News「In beta: The new HubSpot navigation」 https://hubspot.com/partner-news/new-hubspot-navigation
  - （コミュニティ）「Unexpected left menu navigation redesign without notice」 https://community.hubspot.com/t/unexpected-left-menu-navigation-redesign-without-notice/163651

---

## 3. Pipedrive

### 3-1. パイプライン中心の画面＋「次の予定」を軸にした並べ方（activity-based selling）
- **画面で起きること**：ホームに当たる画面が案件のカンバン（パイプライン）。各案件カードに色付きアイコンが付く：**赤＝予定の期限切れ／黄色＝次の予定が入っていない（警告）／灰色＝先の予定あり**。既定では「急ぐもの」から順に並ぶ。
- 予定（電話・訪問など）を「完了」にすると、**すぐ「次の予定を入れますか」というポップアップ**が出る。完了時に「結果」「メモ」を必須にもできる。
- **迷いを減らす点**：「次に何をするか決まっていない案件」が自動で目立つので、放置が起きにくい。完了→次の予定、が一続きの操作なので「次どうする？」を考え忘れない。
- 出典：
  - Pipedrive KB「Pipeline view: how to prioritize deals」 https://support.pipedrive.com/en/article/how-are-deals-ordered-in-the-pipeline-view
  - Pipedrive KB「How can I disable the follow-up activity pop-up?」 https://support.pipedrive.com/en/article/how-can-i-disable-the-follow-up-activity-pop-up
  - Pipedrive「Activities & Goals」 https://www.pipedrive.com/en/features/activities-goals

### 3-2. Rotting（放置案件の赤表示）
- **画面で起きること**：段階ごとに「◯日動きがなければ腐っている」と日数を決めておくと、超えた案件カードが赤くなる。予定を入れる・メモを足す・メールのやりとり等で元に戻る。
- 注意：先の予定が入っていても、更新がなければ赤くなる（次の予定日は見ない）。
- **迷いを減らす点**：上司が見回らなくても、止まっている案件が画面で分かる。
- 出典：Pipedrive KB「The Rotting feature」 https://support.pipedrive.com/en/article/the-rotting-feature

---

## 4. Zoho CRM：Blueprint（ブループリント）
- **画面で起きること**：業務の流れを「状態（State）」と「移り変わり（Transition）」の図として作る。レコード画面には、**今の状態から進める操作だけがボタンとして出る**（例：「見積を送った」「訪問日が決まった」）。ボタンを押すと、その移り変わりに必要な項目・メモ・添付・チェックリストの入力画面が開き、埋めないと先へ進めない。
  - Before：誰が・どのレコードでこのボタンを押せるか
  - During：押したときに何を入力させるか（必須／任意を項目ごとに選べる。チェックリストも可）
  - After：進んだあとに自動でやること（メール送信・タスク作成・項目更新など）
- **迷いを減らす点**：「次に押せるボタンしか出ない」ので順番を間違えようがない。必要な情報を、必要なタイミングでだけ聞かれる。後続作業は自動化される。
- 出典：
  - Zoho CRM「Blueprint Overview」 https://www.zoho.com/crm/tutorials/blueprint/overview.html
  - Zoho Help「Design Blueprint」 https://help.zoho.com/portal/en/kb/crm/process-management/blueprint/articles/design-a-blueprint
  - Zoho「Blueprint - Order management」（受注管理の例） https://www.zoho.com/crm/tutorials/blueprint/order-management.html
  - Zoho Community「Include optional fields in transitions」 https://help.zoho.com/portal/en/community/topic/effortlessly-advance-through-your-crm-blueprints-by-including-optional-fields-in-transitions

---

## 5. Microsoft Dynamics 365：Business Process Flow（業務プロセスフロー）
- **画面で起きること**：フォームの上部に「ステージバー」。各ステージは複数の「ステップ（＝入力項目）」を持つ。ステージをクリックすると小窓（フライアウト）でそのステージの項目が開き、横に固定もできる。「次のステージ」ボタンで進む。
- ステップを必須にすると、埋めるまで次へ進めない（stage-gating）。Yes/No型の必須は「Yes」でないと進めない。
- 1つの流れで最大5つの表をまたげる（例：商談→見積→受注→請求→商談クローズ）＝**「今どの表を触っているか」を利用者が意識しなくてよい**。
- 役割（セキュリティロール）ごとに違うフローを割り当てられる。
- 公式の説明でも「新人がどの表を使うか考えずに、流れに沿って進めばよいので教育が減る」「新しいスタッフが早く慣れ、ミスを避けられる」と位置づけている。
- 出典：
  - Microsoft Learn「Business process flows overview」（2026-10-29 更新版） https://learn.microsoft.com/en-us/power-automate/business-process-flows-overview
  - Microsoft Learn「Create or customize a business process flow（Dynamics 365 Sales）」 https://learn.microsoft.com/en-us/dynamics365/sales/customize-business-process-flows

---

## 6. kintone：プロセス管理と「作業者」
- **画面で起きること**：レコードに「ステータス（今の状態）」「アクション（進めるボタン）」「作業者（そのステータスで操作する人）」を設定。レコード画面上部に今のステータスとアクションボタンが出る。作業者になった人には通知が届き、ポータルの「未処理」欄に件数が出る。アプリには「（作業者が自分）」という一覧が自動で増え、自分が手を動かすべきレコードだけが並ぶ。
- 作業者はフォームの「ユーザー選択」欄（例：担当者）から取れるので、レコードごとに担当を変えられる。
- **迷いを減らす点**：「自分の番のものだけ」が一覧で出る。ボタンは今のステータスで押せるものだけ。
- 出典：
  - サイボウズ「kintone 便利に使おうガイドブック Vol.07 プロセス管理」（2026年4月版） https://kintone.cybozu.co.jp/material/pdf/kintone_guidebook_vol07.pdf
  - kintone 歩き方「業務を見える化する便利な機能」 https://kintone.cybozu.co.jp/support/arukikata/pages/03-01.html
  - kintone 道しるべ「3-25 プロセスのシンプル化」 https://kintone.cybozu.co.jp/kintone-signpost/pattern/3-25.html

---

## 7. 日本のSaaS（分かりやすさで評価されているもの）

### 7-1. SmartHR
- **入社手続きの「依頼→本人入力→確認」**：ホームの「手続き」ウィジェットから「入社の手続き」を選ぶと、本人に入力を依頼するか、管理者が入力するかを選んで進む。手続きのステータスは「未着手→メンバー対応中→管理者確認中」と移り、修正が必要なときはコメント付きで差し戻せる。従業員側は画面の質問に沿って順に答えて、最後に確認して提出する。
- **専門用語を画面で説明**：紹介記事やレビューでは「専門用語や使い方が画面に表示されるので、知識がなくても使える」「紙より分かりやすい」と評価。
- **設計の考え方**：人事労務の領域では「直感的にすぐ終わる」より、確認ステップや入力チェックを挟んで誤りを防ぐ方を重視している（開発側の記事）。
- **デザインシステム**：SmartHR Design System を公開。プロダクトの文章（ライティング）や「伝わる文章」のガイドを持ち、UXライティング専任チームが画面の文言・ヘルプ・ライティング規約を担当。
- 出典：
  - SmartHRヘルプ「【招待あり】入社手続きの前に、従業員本人に情報を入力してもらう」 https://support.smarthr.jp/ja/help/articles/360026265893/
  - SmartHRヘルプ「従業員情報の入力を従業員に依頼する」 https://support.smarthr.jp/ja/help/articles/360046260874/
  - SmartHRヘルプ「入社手続きの修正依頼が届いたら」 https://support.smarthr.jp/ja/help/articles/360026105074/
  - SmartHR Design System https://smarthr.design/ （「伝わる文章」 https://smarthr.design/basics/text/ ）
  - CodeZine（SmartHR デザイナーの記事） https://codezine.jp/article/detail/13328 ／ https://codezine.jp/article/detail/13865

### 7-2. freee（会計・人事労務）
- **ホームの「やること」**：ホーム画面に「やること」欄があり、未処理の明細や必要な作業がタスクとして並ぶ。そこから該当の画面へ直接飛べる。よく使う機能はショートカットとしてホームに置ける。
- **やることリスト（確定申告など）**：個人向けでは「やることリスト」として、1年分の取引登録→申告書作成…と順番に進むステップを示す。〇×で答える「収支ステップ」で、自分に必要な書類・入力項目だけをガイド形式で出す。
- **かんたん入力（簿記を知らなくても入る）**：借方・貸方の仕訳を書かせず、「収入／支出」として「取引」「消込」「口座振替」の3型で入れる。銀行明細の自動取込（自動で経理）やレシート撮影も。
- **人事労務**：利用の流れを「基本設定→毎月の給与計算→年末調整」の3段階に分け、年末調整はステップごとにヘルプ記事・動画を用意。
- **迷いを減らす点**：専門知識（簿記）を前提にしない入力形式。ホームが「次にやること」の入口になっている。
- 出典：
  - freeeヘルプ「法人版freee会計のホーム画面の見方」 https://support.freee.co.jp/hc/ja/articles/900002322383 （本文は取得時403のため検索結果の要約で確認）
  - freeeヘルプ「【やることリスト】基本の取引登録をしましょう」 https://support.freee.co.jp/hc/ja/articles/12933614727193
  - freeeヘルプ「基本の入力タイプは3つ」 https://support.freee.co.jp/hc/ja/articles/12858444751897
  - freeeヘルプ「freee会計で行う確定申告の流れ」 https://support.freee.co.jp/hc/ja/articles/204087130
  - freeeヘルプ「freee人事労務での年末調整の流れ」 https://support.freee.co.jp/hc/ja/articles/360017632611

### 7-3. マネーフォワード クラウド
- **初期設定チュートリアル／ステップ形式のガイド**：給与ではホームに初期設定チュートリアルがあり（全項目ではなく最低限）、会計は導入を4ステップで案内。経費は「事業者設定→経費の設定→組織→ワークフロー→従業員」の順に進むよう誘導。初期設定が終わっていないとホームで確認を促す表示が出る。
- **迷いを減らす点**：最初に「最低限ここまでやれば使える」範囲を絞って案内し、細かい設定は後回しにさせる。
- 出典：
  - クラウド会計 使い方ガイド「導入ガイド」 https://biz.moneyforward.com/support/account/guide/startup/guide01.html
  - クラウド経費 使い方ガイド「ファーストステップガイド」 https://biz.moneyforward.com/support/expense/guide/first-step-guide/fs0.html
  - クラウド給与 使い方ガイド https://biz.moneyforward.com/support/payroll/guide/employee-management/em06.html

### 7-4. Sansan
- **画面で起きること**：名刺をスキャンするだけで人物・会社が登録され、名刺交換・メール・面会などの「接点」が会社ごと・人ごとにたまる。企業詳細画面で自社とのやりとりの量、接点マップで部署・役職ごとの接点の広がり、組織ツリーで「誰が誰と会っているか」が見える。接点のある／なしで企業を絞り込める。
- **迷いを減らす点**：入力の手間を「名刺を撮る」に寄せている（入力させない）。レビューでは「説明書なしでもなんとなく分かる」という声がある一方、デスクトップ画面の分かりにくさやタグ整理の操作性に不満も。
- 出典：
  - Sansan 公式「機能」 https://jp.sansan.com/function/
  - Sansan Innovation Navi「企業DB」 https://sin.sansan.com/function/corporate-database/
  - （第三者レビュー）ITreview「Sansan」 https://www.itreview.jp/products/sansan/reviews

---

## 8. 見積・請求に特化したもの（見積作成画面の流れ）

### 8-1. board
- **流れ**：「案件」を1つ作り、その中で見積書→発注書→納品書→検収書→請求書→領収書…を作っていく（帳票ごとではなく**案件ごと**に束ねる）。画面から書類をメール・郵送で送れる。見積・受注の更新は売上集計に自動反映。電子契約（クラウドサイン等）とも連携。
- **迷いを減らす点**：「この事業所の件の書類はここに全部ある」状態になる。次の書類は前の書類の内容を引き継いで作れる。
- 出典：
  - ITmedia（board の紹介記事） https://www.itmedia.co.jp/news/article/2305/22/1230522112/
  - board 紹介資料（公式PDF） https://cdn.the-board.jp/pdf/board%E7%B4%B9%E4%BB%8B%E8%B3%87%E6%96%99.pdf
  - ITreview「board」 https://www.itreview.jp/products/board/profile

### 8-2. Misoca（弥生）
- **流れ**：見積書作成画面で「品名・数量・単価・税区分」を入れると、合計と消費税は自動計算。作った見積書の詳細画面の「その他」から「同じ内容で請求書をつくる」「納品書をつくる」を選ぶと、中身を引き継いだ書類ができ、確認して保存。
- **迷いを減らす点**：入力は最小限、計算は機械、次の書類は「ボタン1つで変換」。
- 出典：
  - Misoca サポート「見積書を作成する」 https://support.yayoi-kk.co.jp/subcontents.html?page_id=22176
  - Misoca サポート「見積書から請求書を作成する」 https://support.yayoi-kk.co.jp/subcontents.html?page_id=22173
  - Misoca サポート「見積書から納品書を作成する」 https://support.yayoi-kk.co.jp/subcontents.html?page_id=22172

### 8-3. freee請求書
- **流れ**：見積書・納品書・請求書をそれぞれ作れるほか、一覧で見積書を選んで「納品書／請求書に変換」。変換後に編集画面が開くので直して保存。送付は書類の画面から「送付→メール送付」でメールのテンプレートを選び、確認画面を経て送る。同じ取引先に前に送ったことがあれば送信者名が自動で入る。共有リンク・PDF・郵送代行も可。
- **迷いを減らす点**：送る前に必ず確認画面を挟む。メール文面はテンプレートから選ぶ。前回の内容を覚えていて自動で入れる。
- 出典：
  - freeeヘルプ（見積書・納品書・請求書の作成と変換） https://support.freee.co.jp/hc/ja/articles/12513731930649
  - freeeヘルプ「作成した請求書類を送付・ダウンロードする」 https://support.freee.co.jp/hc/ja/articles/12514023733657

---

## 9. 横断して見えた「迷わせない」仕組みの型

| 型 | 代表例 | 要点 |
|---|---|---|
| A. 段階バー（今どこ・次は何） | Salesforce Path／Dynamics BPF | 画面上部に段階を並べ、今の段階を強調 |
| B. 段階ごとの必須入力（関所） | Zoho Blueprint／Dynamics stage-gating／HubSpot 段階プロパティ | 次へ進む瞬間に、その段階で必要な項目だけを聞く。埋めないと進めない |
| C. 次に押せるボタンだけ出す | Zoho Blueprint／kintone アクション | 順番の間違いが物理的に起きない |
| D. その場の解説 | Salesforce Guidance for Success／In-App Guidance／SmartHR の画面内説明 | マニュアルを開かず、その画面のその項目の横で説明 |
| E. 自分のやること一覧 | kintone「作業者が自分」・未処理／freee「やること」／HubSpot チェックリスト | ログインしたら最初に「自分の番のもの」が並ぶ |
| F. 止まっている案件の警告 | Pipedrive 黄色アイコン（次の予定なし）・Rotting（赤） | 放置・抜けを画面が教える |
| G. 完了→次の予定を促す | Pipedrive フォローアップ・ポップアップ | 一つ終えると次の一手を必ず決めさせる |
| H. 関係ない項目は隠す | Salesforce Dynamic Forms／HubSpot 条件付きカード | 画面を短くし、迷う余地を減らす |
| I. 書類を案件に束ね、前の書類から変換 | board／Misoca／freee請求書 | 見積→発注→請求を「変換」ボタンで。再入力させない |
| J. 業務の分類でメニュー | HubSpot 左ナビ（Revenue＝見積・請求・支払い） | 機能名ではなく「やりたい業務」で探せる |
| K. 専門知識を前提にしない入力 | freee（借方貸方を書かせない）／Sansan（名刺を撮るだけ） | 用語を知らなくても入れられる形に置き換える |
| L. 送る前の確認画面 | freee請求書 メール送付／SmartHR 最終確認 | 取り返しのつかない操作の前に一呼吸 |

---

## 10. タダカヨのCRMに取り入れるべき仕組みトップ5（効果の大きい順）

### 第1位：案件画面の上部に「段階バー」＋段階ごとの「次にやること・解説」（Salesforce Path＋Guidance for Success／Dynamics BPF の型）
- 例：`問い合わせ → 担当決定 → 事業所情報の確認 → 見積作成 → 見積送付 → 訪問日程 → 承諾・発注 → 出荷 → 請求・入金` を案件画面の一番上に並べ、今の段階を色で示す。段階をクリックすると、その段階で入れる項目（3〜5個）と「この段階のコツ・注意（例：見積送付前に事業所名の表記を確認）」が開く。
- **なぜ効くか**：練習生が一番迷うのは「今どこまで進んでいて、次に何をすればいいか」。これを全案件で同じ場所・同じ形で見せるだけで、口頭で聞く回数が大きく減る。解説が画面の中にあるので、マニュアルを探しに行かなくてよい。Microsoft 自身が「新人が流れに沿って進めばよく、教育が減る」と位置づけている型で、タダカヨの業務がもともと一本道の流れ（9段階）なので相性が非常によい。

### 第2位：次の段階へ進む「ボタン」と、その瞬間だけ聞く必須項目（Zoho Blueprint／Dynamics の stage-gating）
- 例：「見積を送付した」ボタンを押すと、送付日・送付先メールだけを聞く小窓が出て、埋めないと進めない。押せるボタンは今の段階から進めるものだけ。
- **なぜ効くか**：自由に項目を編集できる画面は、初心者にとって「何を・どの順で」の判断が多すぎる。進めるボタンを1つに絞り、必要な情報をそのときに聞くと、順番の間違い・入れ忘れが仕組みで防げる。後工程（請求・出荷）で「あの情報がない」という手戻りも減る。

### 第3位：ログイン直後の「自分のやること」一覧（kintone「作業者が自分」・未処理／freee「やること」）
- 例：ホームに「あなたの番の案件（N件）」を段階別に並べ、各行に「次にやること：見積を作る」と書き、押すとその作業画面へ直接飛ぶ。
- **なぜ効くか**：初心者はメニューから探すことで迷う。ホームで「自分が今日手を動かすもの」だけを示し、そこから作業画面へ1クリックで入れれば、メニュー構成を覚えなくても仕事が回る。担当の割り当て（作業者）とセットにすると、誰の番か曖昧な案件もなくなる。

### 第4位：止まっている案件・次の予定がない案件の自動警告（Pipedrive の黄色アイコン／Rotting／フォローアップ・ポップアップ）
- 例：見積送付後◯日たって訪問日程が入っていない案件を黄色、◯日動きがない案件を赤で表示。訪問や電話を「完了」にしたら「次の予定を入れますか？」を出す。
- **なぜ効くか**：介護事業所は返事が遅れがちで、案件が静かに止まる。練習生は「待つべきか、連絡すべきか」を判断しにくい。画面が「この案件は次の一手が決まっていません」と教えれば、上司が全件を見回らなくても放置が防げ、フォロー漏れによる失注が減る。

### 第5位：見積→承諾・発注→請求を「前の書類から変換」し、送る前に確認画面（board／Misoca／freee請求書）
- 例：事業所情報から見積を作ると宛名・品目が自動で入り、金額は自動計算。承諾後は「この見積から発注・請求をつくる」ボタンで中身を引き継ぐ。メール送付はテンプレートを選び、宛先・宛名・金額を一画面で確認してから送る。書類はすべて案件の中に束ねる。
- **なぜ効くか**：金額・宛名の打ち直しはミスの温床で、対外的な誤送付は信用に直結する。再入力をなくし、送信前の確認を必ず挟めば、初心者でも安心して送れる。「この事業所の書類は案件を開けば全部ある」状態は、引き継ぎや問い合わせ対応でも迷わない。

### 補足（トップ5の次点）
- **メニューを業務の分類で並べる**（HubSpot の左ナビ）：「受付」「見積・契約」「出荷」「請求・入金」のように分ける。ただし HubSpot では告知なしの変更・畳まれるサイドバーに不満が出たので、変更時は告知と移行期間、サイドバーは常時表示が無難。
- **関係ない項目を隠す**（Dynamic Forms）：段階バー・役割（練習生／スタッフ）に応じて表示項目を減らす。
- **画面の上で手順を案内するウォークスルー**（In-App Guidance）：練習生の初回だけ「見積の作り方」を吹き出しで案内。ただし長い説明はヘルプへ。
- **用語を画面で説明する文章ルール**（SmartHR の「伝わる文章」・UXライティング）：「承諾書」「伴走支援費」などの用語に、画面上で一言の説明を付ける。
