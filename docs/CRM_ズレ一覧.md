# CRM ズレ一覧（第0段）— 2026-12-11

> 計画：[CRM改良_やり直さない進め方_計画_20261211.md](CRM改良_やり直さない進め方_計画_20261211.md)
> 決め事：[CRM_決め事台帳.md](CRM_決め事台帳.md)
> 基準：最新 main（`010ef6d`・#128 まで）のコードで1件ずつ照合した結果。行番号は 010ef6d のもの。
## この一覧の読み方

- **判定**：**残**＝まだ残っている／**変**＝一部だけ直っている／**不明**＝機械で確定できなかった／**新**＝今回の照合で新しく見つかった／**直した（2-1a など）**＝第2段のその PR で直した／**見張る（2-1b など）**＝止めはせず、サーバーが見張って知らせる形にした（決定19）
- **ID の頭文字**：P＝人の選び方・育成とロール／S＝並び順・検索／M＝お金と、同じ処理が何か所にもあるもの／R＝権限／W＝画面の言葉・状態／N＝新しく見つかったもの／T＝安全網（テスト）
- **直す段**：「第1段」＝テストを足して見張る段。「2-1」〜「2-7」＝第2段（決まりを1か所にまとめる）のPRの番号で、中身は一番下の 2章。「第3段」＝画面の改良
- **決め事**：[CRM_決め事台帳.md](CRM_決め事台帳.md) にある決め事のうち、その指摘に関係するもの

> 注意（12/12 追記）: 照合のあと PR #129（`89b78cb`）が main に入り、`admin/js/supply.js` の686行目より後ろの行番号が1〜33行ずれた。第2段の各PRは、着手のときに grep で場所を出し直す（計画書 5章の1）。

## 0. まとめ

- 11/18 版で見つけた48件（P・S・M・R・W・T）を、最新の main で照合した結果：**残 38件・変 7件・不明 3件・直っている 0件**
- 新しく見つかったもの：**5件**（N1・N3・N4・N6・N7。N6 は 11/4 の約束で未着手だったもの、N7 は 12/12 に別セッションの作業で判明）
- テスト：`bash scripts/test-all.sh --no-emu` は **69本すべて通る**（エミュレータが要る17本は未実行）。つまり、今あるテストはこのズレを1件も捕まえていない

## 1. 一覧

### 人の選び方・育成とロール
| ID | 内容 | 判定 | 場所（最新） | 決め事 | 直す段 |
|---|---|---|---|---|---|
| P1 | 案件詳細の担当営業の候補をロールで絞らない（練習生・倉庫・閲覧専用も出る） | 直した（2-4a・people-pick.js の ASSIGNEE・見張り assignee-role-filter） | admin/js/case-detail.js:251（renderAssigneeSelect）／admin/js/people-pick.js | 練習生に担当を付けない | 2-4 |
| P2 | 実施者・トレーナーの候補もロール不問 | 直した（2-4a・実施者は練習生をトレーニングのときだけ〔決定32〕・トレーナーは名簿の人だけ・見張り people-pick-single） | admin/js/support-performance.js:75-90 / support-checklist.js:670（fillPerfOptions）／admin/js/people-pick.js | 同上 | 2-4 |
| P3 | バッジ付与の対象がロール不問 | 直した（2-4b・有効な練習生だけ〔決定31〕。候補は people-pick.js の BADGE、保存の前は buildGrant が止める・見張り badge-target-trainee） | admin/js/badges.js（render）／admin/js/support-evaluation.js（buildGrant） | 育成の対象は練習生 | 2-4 |
| P4 | バッジを付与してもロールが変わらない | 直した（2-4b・本番の supportBadges の作成をサーバーが見張り、練習生をスタッフに変える〔決定30〕。どのバッジで変わったかを users の roleChangedByBadge に残す・見張り badge-role-watch） | functions/badge-role-watch.js／functions/index.js（onSupportBadgeCreated） | 12/11決定4：付与と同時にスタッフへ | 2-4 |
| P5 | 新規ユーザーのロールの既定値がスタッフ | 直した（2-4b・新しい人は練習生、いまの人はいまのロール〔roleForForm〕・見張り new-user-trainee） | admin/js/users.js（roleForForm）／admin/users.html | 新規は練習生 | 2-4 |
| P6 | ユーザー管理にバッジ・学習の列がない／バッジ画面にロール列がない | 直した（2-4b・ユーザー管理に「独り立ち」の列、バッジ台帳に「ロール」の列。学習の進み具合は育成コースの画面の表で見る） | admin/js/users.js（badgeCell）／admin/js/badges.js（roleCell） | — | 2-4 |
| P7 | 人を選ぶプルダウンが画面ごとに4通り | 直した（2-4a・担当営業・実施者・トレーナー・持ち出す人・担当トレーナーの並びを people-pick.js の「自分→名前順」に。担当の絞り込み〔assignee-filter.js〕は案件から作る別物で、自分を専用の行に出したうえで名前順のまま） | case-detail.js:251 / supply.js:1098 / learning.js:559 / support-checklist.js:670 → people-pick.js（assignee-filter.js:41 は範囲外） | 人は「自分→名前順」 | 2-4 |
| P8 | assignee-filter.js のコメントが実際の権限と違う | 直した（2-1a） | admin/js/assignee-filter.js:5 | — | 2-1（N1と一緒に） |

### 並び順・検索
| ID | 内容 | 判定 | 場所（最新） | 決め事 | 直す段 |
|---|---|---|---|---|---|
| S1 | 都道府県を `localeCompare("ja")` で並べる（沖縄・京都・青森…の順） | 直した（2-5a・sort-rules.js の sortPrefsNorth） | admin/js/cases.js:241,247 / schedule-core.js:221 | 都道府県は北から | 2-5 |
| S2 | 認定事業者のプルダウンを並べ替えていない | 直した（2-5a・supply.js の partnerOptionsHtml＝sortByName） | admin/js/supply.js:525,2039,3471 | 名前順 | 2-5 |
| S3 | 発注者の既定値が設定の先頭（空なら次田さん固定） | 直した（2-5a・sort-rules.js の defaultOrderer。一覧にいなければ先頭・決定 12/13） | admin/js/supply.js:82-86,536 | 既定はログインした人 | 2-5 |
| S4 | 市町村は都道府県を選ぶまで地域内の全市町村が混ざる | 直した（2-5a・sortCitiesByPref＝都道府県の北から順・県の中は名前順。表示は市町村名のまま・決定 12/13） | admin/js/cases.js:244-249 | — | 2-5 |
| S5 | 検索が大文字小文字しか吸収しない | 直した（2-5b・search-rules.js の matchesSearch。案件一覧・カンバン・事業所〔一覧と統合先の検索〕） | cases.js:193-197 / kanban.js:106-112 / offices.js:136,150 | 全角半角・かなカナ・複数語を吸収 | 2-5 |
| S6 | 案件の検索で事業所番号・電話・案件番号を探せない | 直した（2-5b・caseSearchFields。市町村も・カンバンは事業所を読むようにした） | admin/js/cases.js:193-197 | — | 2-5 |
| S7 | 選択肢の多いプルダウンに検索がない | 直した（2-5b・select-filter.js。10件以上で絞り込みの入力欄が出る。担当・市町村・認定パートナーの7か所） | （検索できる選択欄は0件） | — | 2-5 |

### お金・同じ処理の重複
| ID | 内容 | 判定 | 場所（最新） | 決め事 | 直す段 |
|---|---|---|---|---|---|
| M1 | 税抜の計算が四捨五入と切り捨てで混在 | 直した（2-2a） | 正本 admin/js/money-rules.js（taxOfIncl・exclOfIncl・taxOfExcl・inclOfExcl。消費税は切り捨て）。invoice-doc.js・po-doc.js・ship-fee-rules.js・subsidy-amounts.js・simulator.js・supply.js を置き換え。送料欄の自動入力は 600→546・820→746（以前 545・745）。**戻せない金額**（10%を足してちょうど実費になる整数の税抜が無い料金。料金表ではゆうパック 1,770・2,210・2,980・3,860円、レターパック9通 5,400円・20通 12,000円）は請求が1円多い（決定20）。見張り: test-money-rules.mjs・guard-ledger tax-calc-single | 12/11決定2：消費税を切り捨て／12/12決定20 | 2-2 |
| N4 | invoice-doc.js の中でも、送料の税込化は四捨五入・消費税は切り捨て | 直した（2-2a） | admin/js/invoice-doc.js の invoiceTotals（事業所向けの送料の税込化を money-rules.js の inclOfExcl に）。本番に事業所向けで送料のある出荷は0件（12/12 読み取り）＝発行済みの請求書は変わらない | 12/12決定21：送料の税込化も切り捨て | 2-2 |
| N6 | 受注を確定したあとに事業所の住所を直しても、出荷データ（住所のコピー）に反映されない（11/4 に OP で改修を約束） | 直した（2-2d） | 事業所の編集（functions/index.js の updateOffice → syncOfficeShipments・練習モードの代役 practice-stubs.js）が、まだ出していない出荷の届け先の写しも直す。判定は admin/js/office-merge.js の shipmentSyncPlan（functions/office-merge.mjs は写し）: 事業所名・法人名・郵便番号・住所・電話のうち、出荷の値が直す前の事業所の値と同じ項目だけ。下書きは書き換えて対応記録、依頼済みと請求書・領収証を送った下書きは書かずに対応記録と保存後の画面で知らせる（「送付先・数量を直す」で直す）。発送済み以降・申し込みで別の届け先を入れた出荷は触らない（郵便番号と住所は1組）。統合では直さない。本番に出した時点では既存の出荷は変えない（12/12 の読み取りで、事業所を直したあとも直す前の住所のままの依頼済みが2件：SH-2026-0452・SH-2026-0134 → 次田さんに確認を依頼） | 約束した改修（#13）・決定26・27 | 2-2 |
| N7 | 出荷を「発送済」で登録すると在庫が必ず引かれる。別の経路で既に出た分（補填の出荷と重なる等）を後から登録すると、現物とずれる。今は登録のあと在庫調整で戻している（12/12 別セッションの作業で判明） | 新 | admin/js/supply.js（取り込み「すでに発送済として登録」） | 要判断（在庫を引かない登録を許すか） | 2-2 |
| M2 | 発注書が消費税を自前で計算 | 直した（2-2a） | admin/js/po-doc.js（money-rules.js の taxOfExcl。答えは以前の floor(小計×0.1) と同じ） | 計算は1か所 | 2-2 |
| M3 | 売上シミュレーターに料金の直書き | 直した（2-2c） | 計算は admin/js/simulator-model.js（純粋関数）。定価・助成金の上限・最大台数は estimate-pricing.js（画面は window.EstimatePricing）、1件の売上は見積もりと同じ computeAmounts（今の料金表では前の式「上限−機器代」と同じ答え）。仕入値は商品マスタの卸値の「31台〜」の段（BT cir415a-01・USB は Type-A cir315a-02。発注と同じ unitPriceFor）を毎回読み、保存しない（前に保存した costBT・costUSB は保存のときに消す）。組み合わせの並びは保存済みの件数のキーのため変えない。会員報酬・寄付は正本が無い前提の数字で入力のまま | 料金は正本1か所（P #24・#25） | 2-2 |
| M4 | 料金表が3ファイルにコピー（同期チェックはあるが手で動かす） | 変 | js/・admin/js/・functions/ の estimate-pricing.js | 同上 | 第1段（N3） |
| N3 | `check-pricing-sync.sh` が `test-all.sh` から呼ばれていない | 新 | scripts/test-all.sh | — | 第1段 |
| M5 | 円の表示関数が約35個（負数・0 の出し方が違う） | 直した（2-2b） | 正本 admin/js/money-format.js（yen・yenOrUnconfirmed・yenOrDash。Functions は写しの functions/money-format.js〔CommonJS・同じ答えをテストで確かめる〕）。自前の定義32＋名前の違う整形6・その場で「¥」を付けていた34行を置き換え。マイナスは −¥1,000（決定22）、空と0円は今の見え方（決定23）、小数は円単位に四捨五入・¥NaN は出さない。見張り: test-money-format.mjs・guard-ledger yen-single。公開ページは N9 | 12/12決定22・23 | 2-2 |
| M6 | 設定が読めないと黙って既定値・0円になる | 直した（2-3・12/12・決定29）: 読み込みを `admin/js/settings-load.js` の `readSettings` に1つにし、「読めなかった」と「まだ保存されていない」を分けた。読めなかったら 出荷・請求は帯を出して出荷・発注を作る・直す操作とメール4つを止める／料金・送料設定は保存できない／請求書・領収証・返金・発注書・宛名は出さない。見張り `settings-load-single` | letterpack-print.js / partner-admin.js / pricing.js / supply.js / supply-print.js | — | 2-3 |
| M7 | HTMLの文字の置き換えが約45個、`"` `>` を変換しないもの・既定で置き換えないものがある | 直した（2-7・正本 admin/js/html-escape.js の esc 1つに。& < > " ' の5文字・null と undefined だけ空〔0 は「0」〕。画面の JS 46個を import に置き換え。公開の承諾書ページは import できないので同じ中身の写し〔既知の穴1件・test-html-escape.mjs が同じ答えか確かめる〕） | invoice-doc.js:5 / partner-doc.js:5 / po-doc.js:11 / supply-print.js:43 / assignee-filter.js:52 / case-ship-step.js:23 | — | 2-7 |
| M8 | 電話番号・担当者名の直書き（正本なし） | 直した（2-6c・人名: 発注書の代表者・発注者・印／見積書の担当〔担当営業が未割当のとき〕／認定パートナー向け説明資料の連絡先を設定へ〔admin/js/doc-people.js〕。設定が空なら書類を作らずに知らせる。公開の見積もりページは担当の行をやめ「TEL: 050-8894-9502（介護情報基盤伴走支援サポートデスク）」。設計書の旧番号を直した。電話は対外の決まりで1つの番号なので、直書き約20か所は残す） | （約10か所の見込み・件数未確定）。文書では docs/CRM_DESIGN.md:1004 に旧番号（11/16 に使わなくなった番号）が残る | 対外の電話は 050-8894-9502 | 2-6 |
| M9 | ステータス名が4か所に複製・直書き | 直した（2-6a・report.js は constants.js から import、案件詳細の選択肢は fillStatusOptions が作る。Functions の写しは test-notify-text.mjs が一致を確かめる） | constants.js:8 / report.js:17 / functions/notify-text.mjs:14 / case-detail.html:85-105 | 正本は constants.js | 2-6 |
| M10 | ロール判定の直書き・ALLOWED_ROLES の二重定義 | 直した（2-1d） | 正本 admin/js/role-rules.js（ROLE・hasRole・isAdmin・canEdit・canUseWarehouse・roleAllows）。role.js・mode.js・warehouse.js・warehouse-print.js・analytics・kanban・case-detail・supply・learning・trainer-course・trainer-badges・users・練習モードの代役2つを置き換え。**残り10件**：人を選ぶ候補の絞り込み7件（badges.js:86・learning-core.js:454・learning.js:565・supply.js:1078・support-checklist.js:788・trainer-rules.js:272,437）は 2-4 で直す。sidebar.js:79,83,89 の3件は module でない古い形式で import できない（メニューの出し分けだけ）。見張り：guard-ledger の role-literal-count（上限10）・scripts/test-role-rules.mjs | — | 2-1d（残りは 2-4） |
| M11 | 日付の整形がばらばら（タイムゾーン指定なしが多い） | 直した（2-6a・日付と時刻の整形19か所に timeZone: "Asia/Tokyo"。79か所の多くは数値の桁区切りで対象外。Functions は0件。残り: getFullYear・getDate で組み立てる5か所〔constants.js deadlineLabel・case-detail-util.js calcExpectedDeposit・case-detail.js・dashboard.js・supply-rules.js〕は端末の時計のまま＝第3段の候補） | admin/js（toLocale系 79か所） | 時刻はJST | 2-6 |
| M12 | 認定事業者向けの書類が旧名称「伴走支援費」 | 直した（2-6a・協定書の第6条と説明資料の粗利の説明。結び直しはしない） | admin/js/partner-doc.js:52,111 | 12/11決定6：新しい呼び名へ | 2-6 |

### 権限
| ID | 内容 | 判定 | 場所（最新） | 決め事 | 直す段 |
|---|---|---|---|---|---|
| R1 | 案件の完全削除を、ルールはスタッフにも許す | 直した（2-1a） | firestore.rules:293-299 | 12/11決定3：データ側で止める | 2-1（最初） |
| R2 | 承諾書での受注の状態変更を画面だけで止めている | 直した（2-1b） | order-consent.js:49-60 / kanban.js:117-123（2-1b でルール firestore.rules の match /cases/ の create・update に同じ判定。残る限界：スタッフが先に受注日 orderedAt だけを書いてから状態を進めると通る。統合で受注日を引き継ぐ正規の書き込みがあるので止めない。開発者ツールなどで意図して2回書く場合に限る） | 同上 | 2-1b |
| R3 | 標準額より安い出荷金額を画面だけで止めている | 見張る（2-1b） | admin/js/manual-support-fee.js:170-183（2-1b で Functions onShipmentBelowStandard が同じ判定で記録 _belowStandardLog・Chat 通知） | 12/12決定19：画面で止め、サーバーが見張って管理者に知らせる（止めはしない） | 2-1b |
| R4 | 認定事業者・商品の書き込みをルールはスタッフにも許す（画面は管理者だけ） | 直した（2-1a） | firestore.rules:94-103 | 要確認（意図か） | 2-1 |
| R5 | 閲覧専用の人の無効化がボタンだけ（選択欄・ドラッグ・入力欄は動く） | 直した（2-1c） | admin/js/role.js:65-218（applyViewerMode に集約。欄は印 data-viewer-ok の無いものを止める〔文字の欄は readOnly・選択欄等は disabled〕・ボタンは文言＋印 data-viewer-lock・ドラッグは draggable を外し dragstart/drop も止める・画面のコードが戻しても止め直す）。読むための欄の印は cases/kanban/schedule/supply の絞り込みの帯・出荷の発送の段・案件詳細と出荷のタブ・ホームの担当・育成コースの自分の記録・動画のページ。確かめ: scripts/ui/screens.test.mjs（カンバンを追加・閲覧のみの見回り） | — | 2-1c |
| R6 | `active` 項目が無い人は、画面は通るがサーバーは拒否 | 直した（2-1d） | admin/js/role-rules.js の roleInfoOf（active は true のときだけ有効＝rules と同じ）。無効の人には「このアカウントは停止されています」と出す（以前は「ユーザー登録がありません」）。本番の該当は0人（12/12 実測：77人全員に active あり）。確かめ：test-role-rules.mjs・test-rules.mjs（NOACTIVE） | — | 2-1d |
| R7 | バッジ付与が失敗したとき、理由が出ない（ボタンの出し分けは直った） | 直した（2-4b・バッジ台帳と評価シートの両方で grantErrorText が理由を出す〔名簿にいない・通信・そのほかのコード〕） | admin/js/support-evaluation.js（grantErrorText）／badges.js・support-checklist.js | — | 2-4 |
| R8 | 商品は練習生・未登録の人も読める | 直した（2-1a） | firestore.rules:94-96 | 要確認（意図か） | 2-1 |
| R9 | 出荷の通知の関数が共通の権限判定を使わない | 直した（2-1d） | functions/index.js notifyShipment が requireStaff（allow "editor"）を使う。使われなくなった rejectTrainee は外した。拒否の文言だけ変わる（「出荷指示を投稿する権限がありません」→ requireStaff の文言） | — | 2-1d |
| N1 | users の個別ルール（本人と管理者だけ）が、全体のルールで実質無効（職員は全員分を読める） | 直した（2-1a） | firestore.rules:61-62 と 293-296 | 要確認（担当の候補に使うので読ませる意図か） | 2-1 |
| R10 | analytics.js のコメントと実装が違う | 直した（2-1d） | 違っていたのは functions/analytics.js の collectAnalyticsNow のコメント（「登録スタッフのみ」→ 実装は管理者だけ）。admin/js/analytics.js:165 は正しかった。コメントだけの修正 | — | 2-1d |
| N13 | 育成コースの担当トレーナーの候補（`learning.js` の `trainerOptions`）と、サーバーの割り当て（`trainer-rules` の `buildAssign`）は、`isCandidateUser`（active が false でなければ有効）で絞る。人を選ぶ部品（active が true のときだけ有効・サーバーの権限と同じ）とずれる＝active の項目が無い人も候補に出る（本番の該当は0人） | 直した（2-4b・isCandidateUser・staleRosterEntries・buildAssign の「有効」を active が true のときだけに。サーバーの写し functions/trainer-rules.mjs も同じ） | admin/js/trainer-rules.js（isCandidateUser・buildAssign）/ functions/trainer-rules.mjs | 有効は active が true のときだけ（R6） | 2-4b |
| N12 | 協定書（`partner-doc.js` の agreementHTML）は設定を読めなくても作られ、甲（タダカヨ）の所在地が「（甲の所在地）」の仮の文字になる（2-2e より前からの動き） | 残（2-3 のレビューで見つけた・12/12） | admin/js/partner-admin.js / partner-doc.js | — | 未定（次田さんと相談） |
| N11 | カンバン・案件詳細は設定を黙って読み（`kanban.js`・`case-detail.js`）、読めないと `orderByConsent`（承諾書のサイン＝発注）がオフ扱いになる。管理者は受注確定などへ理由の入力なしで進められる（管理者以外はルールの `caseStatusChangeAllowed` で止まる） | 残（2-3 のレビューで見つけた・12/12） | admin/js/kanban.js / case-detail.js | — | 未定（次田さんと相談） |
| N10 | 認定パートナー向けの「募集のご案内」（説明資料 PDF）に「カードリーダー卸価格は AB Circle 仕入と同額（パススルー）：USB 約¥3,490／BT 約¥7,520」とあった。2026-06-13 の決定（卸はパススルーではない＝仕入＋一定の卸益・数量帯別。pricing.js:15）と食い違う | 直した（2-2e） | admin/js/partner-doc.js の briefingHTML が、卸価格を料金・送料設定（appConfig.settings.partnerPricing）から表にし、助成金の上限・伴走支援費は estimate-pricing.js から、粗利は briefingPricing で計算する（直書きなし。12/12 の本番の設定で粗利の数字は前と同じ）。卸価格が読めないと説明資料を作らずに知らせる（partner-admin.js の openDoc）。見張り: scripts/test-partner-doc.mjs・guard-ledger の partner-doc-price-single | 卸はパススルーではない（2026-06-13）・決定28 | 2-2 |
| N9 | 公開ページ（mitsumori.html の3つ・js/order-consent-page.js の1つ）の円の表示が自前。普通のスクリプトで money-format.js を読み込めない。見積もりの価格ロジック estimate-pricing.js（公開ページと同じ中身）も、その場で「¥」を付けている | 新（2-2b で発見） | mitsumori.html:2048・2469・2723／js/order-consent-page.js:42／{functions,js,admin/js}/estimate-pricing.js:145・180・182 | 表示するのは正の金額だけで、見え方は yen と同じ。mitsumori.html の2つは toLocaleString() にロケールを付けていない。公開ページを出す回で、写しを1つにして一致テストで縛る（guard-ledger yen-public・上限4） | 公開ページの回 |
| N8 | ロール未設定の登録者を、画面と Functions はスタッフ扱い（書ける）、firestore.rules は「読めるが書けない」（isEditor が .role を直接読み、項目が無いと評価エラー） | 新（2-1d で発見） | admin/js/role-rules.js・functions/accept-flow.js ／ firestore.rules:41-43・scripts/test-rules.mjs の LEGACY | 本番の該当は0人（12/12 実測）。ユーザー管理はロールを必ず保存するので、今は起きない。直すならルールの isEditor を get('role','') にする（ルールの出し直しが要る） | 未定 |

### 画面の言葉・状態
| ID | 内容 | 判定 | 場所（最新） | 決め事 | 直す段 |
|---|---|---|---|---|---|
| W1 | 一覧・カンバンは読み込みに失敗すると「読み込み中」のまま（ホームは直った） | 直した（2-3・12/12）: onSnapshot 4か所にエラー用の引数を付け、案件を読めなければ「案件を読み込めませんでした」と出す（事業所・重複の確定は案内だけ）。見張り `snapshot-error-handler` が緑 | admin/js/cases.js / kanban.js | 初心者が迷わない | 2-3 |
| W2 | マニュアルとメニューの「在庫・発注」が画面のタブ名と違う | 直した（2-6a・画面は変えず、マニュアル2本を「在庫・商品」「発注（→AB Circle）」タブに。メニュー「出荷・請求・入金」から開いても見出しが「在庫・発注」の件は第3段の候補） | MANUAL.md:33 / supply.html:34-35 / sidebar.js:17 | — | 2-6 |
| W3 | 呼び名のゆれ（出荷／発送、見積もり／見積書、伴走支援費／接続サポート等経費 など） | 直した（2-6b・用語集 docs/CRM_用語集.md を作り、「認定事業者」→「認定パートナー」約260か所。出荷／発送・見積もり／見積書は統一せず使い分けを用語集に＝決定8） | case-detail.js:774,2176,2194 ほか | 用語集 | 2-6 |
| W4 | 「担当者」が営業の担当と事業所の窓口の両方の意味 | 直した（2-6b・状態5 を「担当営業決定」に。「担当者」は事業所の窓口の方だけ。前の名前の対応記録は STATUS_LABEL_ALIASES で読む） | （全体は未確認） | 用語集 | 2-6 |
| W5 | ホームの出荷のリンク4つが絞り込みを渡さない（案件のリンクは直った） | 直した（2-6c・5つとも ?todo= を渡し、出荷の画面が件数と同じ ship-flow.js の todoKeyOf で絞る。知らせと「すべて表示」を出す） | admin/js/dashboard.js:93-99 | — | 2-6 |
| W6 | ステータスの選択欄の説明とマニュアルで、確認が出る条件が違う | 直した（2-6a・画面の説明を実際の動きに。マニュアルは元から合っていた） | case-detail.html:82 / MANUAL.md:97 | — | 2-6 |
| W7 | 画面内マニュアルと MANUAL.md の二重管理 | 一部（2-6a・「最終更新」の日付のずれを見張る。1本化は改修のあとに決める） | admin/manual.html / MANUAL.md | — | 2-6 |
| W8 | 段階の数の言い方が5と8 | 残 | constants.js:42-48 / MANUAL.md:124 | 段階バーで決める（案A） | 第3段 |

### 安全網
| ID | 内容 | 判定 | 場所（最新） | 直す段 |
|---|---|---|---|---|
| T1 | 自動のテスト実行（CI）が無い | 残 | `.github` なし | 第1段（12/11決定5） |
| T2 | 画面を操作する自動テストが0本 | 残 | scripts に該当なし | 第1段 |
| T3 | テストは69本すべて通る＝ズレを捕まえていない | 変 | scripts/test-all.sh | 第1段 |

## 2. 第2段のPRの分け方（案）

| PR | 中身 | 含むID | 先に要る決め事 |
|---|---|---|---|
| 2-1 権限 | 削除を管理者だけに（最初）→ 承諾書・標準額割れをサーバー経由に → 閲覧専用の無効化 → 権限判定を role.js に集約 | R1〜R6, R8〜R10, N1, P8, M10 | R4・R8・N1 が意図どおりか |
| 2-2 お金 | 税・円の表示を1つの部品に（切り捨て）。発注書・シミュレーター・募集のご案内を正本から読む。出荷の届け先の写し（N6）。料金の文書（PRICING.md・技術メモ §9） | M1〜M3, M5, N4, N6, N10 | 送料の税込化も切り捨てにするか（N4） |
| 2-3 読み込みの失敗 | 設定の読み込みを1つにし、失敗を画面に出す。一覧・カンバンの失敗表示（**済 12/12**） | M6, W1 | — |
| 2-4 人の選び方と育成 | 2-4a（**済 12/13**）: 人を選ぶ部品を1つに（people-pick.js）。2-4b（**12/13**）: 新規は練習生。バッジ付与でスタッフへ（サーバーが見張る）。付けられる相手は練習生だけ。ユーザー管理にバッジ列 | P1〜P7, R7 | 済（決定30〜32） |
| 2-5 並び順と検索 | 都道府県は北から・人は自分→名前順・既定はログインした人。文字のゆれを吸収する検索の部品 | S1〜S7 | — |
| 2-6 言葉 | 用語集を作り、ステータス名・呼び名・電話番号・マニュアルの画面名を正本から | M8, M9, M11, M12, W2〜W7 | 用語集の中身 |
| 2-7 文字の置き換え | エスケープを1つに | M7 | — |
