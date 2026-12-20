# タダカヨの介護情報基盤伴走支援 LP / CRM 申し送り — 2026-09-18（Issue #5 の3機能・マニュアル改訂・動画8本・チラシ差し替え・伴走支援費付き出荷 まで本番反映済み。09-16 チラシ再差し替え／09-18 合計見積もりの案内資料）

> 📁 **2026-09-13 に、9/11 までの完了済みの作業記録を `HANDOFF_ARCHIVE.md` へ移した**（承諾書・㉔セッション・メール送信元・Formspree・見積もり改修の一次/二次・申込モーダルの不具合）。
> 経緯を追うときはそちらを見る。

## 📝 2026-12-20 対外サイト（kjk.tadakayo.jp）の点検と、年明けの作業

- 点検の結果（12/18）: 助成金の申請期間（2026/5/7〜2027/3/12）・法人名・電話は正しい。外部リンクは tadakayo.jp の3件だけこのMacからつながらない（次田さんがスマホで確かめる）
- 今回直す分（PR・プレビュー → 次田さんの OK で本番）: 「hand in hand」→「あいの手」／フッター「2026年7月時点」→「2026年12月時点」／PHP の安全のお知らせ（お知らせ欄の短い掲示とフッター）を消す
- ケアプーの地域別サイトへのリンク: フッターに小さな文字で「まとめの入口」1つ（次田さん決定）。**公開用の URL が届くまで足さない**
- ⏰ **年明け（1月上旬）にまとめて直す**（次田さん決定）:
  1. 介護WEBサービスの呼び名を1つにそろえる（「介護保険資格確認等WEBサービス（介護WEBサービス）」と「介護情報WEBサービス」が混在。厚労省の資料で確かめてから）
  2. フッターの © 2026 → 2027
  3. ケアプーのお引っ越しの節（「引っ越し準備期間 2026年7月〜12月」「2027年1月に統合（予定）」）を、統合後の言い方に直す

## 📝 2026-12-17 期限切れの見積もりと古い版を事業所へ送れなくした（本番反映）
- **きっかけ**: 老健サンヒルきよたけ（#378・#387・#388・担当 水野さん）。10/31 発行の EST-2026-0222〜0224（有効期限 11/30）を 12/14 に【再送】→ 先方が期限切れの見積書に承諾書を返し、受注確定が期限切れの判定で止まった。次田さん「期限切れのものを再送できないようにしたい。その際に、ちゃんとアラートと対処方法を示しておきたい。」
- **手順書と決定**: 共有メモ `手順書_期限切れ見積もりの再送止め_20261217.md`（判断1〜5。どれも次田さんが各セッションの管理で推奨どおりを選択）
- **中身**: #197。期限切れ＝status issued かつ validUntil が今以前（判定は `admin/js/quote-expiry.js`・`functions/quote-expiry.mjs` はコピーで check-shared-sync が見張る）
  - 事業所へ送付／再送・PDFを保存して事業所へ送付: ボタンは残し横に「有効期限を過ぎています」、押すと送らずに直し方の窓。「内容を変更する」で改版の窓を、理由「有効期限切れのため改版（内容の変更なし）」・メールで知らせる オンで開く（見積書の画面からは `case-detail?id=…&reviseQuote=…` で開く）
  - まとめて事業所へ送付: 1事業所でも期限切れなら全体を送らない（期限切れの事業所名と案件へのリンク）。送る前にまとめを読み直す。申し込み済みを外す動きは従来どおり
  - 承諾書を印刷: 自分または同じまとめの事業所が期限切れなら印刷しない。「署名済みの承諾書を受け取った」「受注確定にする」は止めない（受け取った日が期限内なら確定できる決まりは同じ）
  - 古い版（superseded）: 送付ボタンを出さず、見積書の画面でも「新しい版があります。新しい版をお送りください」で止める
  - サーバー（resendQuoteMail は dryRun も・saveQuotePdf は PDF を保存してメールだけ送らず status expired／superseded・staffSendQuoteGroupMail）と練習モードも同じ判定。PDF の保存だけは今までどおり
- **独立レビューで直したもの**: まとめの承諾書の印刷に他の事業所の期限切れが混ざる／合計見積書の画面が古いデータのまま判定し続ける／同じ文が2回並ぶ・印刷向けの窓の文・?reviseQuote= を URL から消す・窓の二重オープン
- **本番**: 12/17 15:01 JST Functions resendQuoteMail-00016-med・saveQuotePdf-00016-fip・staffSendQuoteGroupMail-00003-lev → 管理画面 `f80045bb2f1b3208`
- **確かめたこと**: CI（test・emulator・ui）合格でマージ（エミュレータの test-quote-order-link-emu の古い前提「期限切れにもアドレスなしのメール」を直した）／普通 98/98・エミュレータ preview 44/44・group-send 44/44／プレビューで #378 の本物の見積もりを使い、再送・承諾書の印刷・見積書の画面の送付が窓になること、改版の窓が理由入りで開くことを確認（保存・送信はしていない）／本番で #378 に1行表示・resendQuoteMail の dryRun が failed-precondition で断る／配信物ハッシュ一致・verify-release FAIL 0／プレビューのドメインを外した
- **未確認**: 本番で改版して新しい版を送る操作（本番データとメールが動くため押していない）
- **範囲外のまま**: お客様向けの公開の見積もりページの送付（sendQuotePdf・宛先は見積もりのメールに固定）／期限の当日の境目（作った時刻ちょうどから期限切れ扱い・従来どおり）
- **戻し先**: 管理画面 `4edffdfc9cf0f287`／Functions resendquotemail-00015-jad・savequotepdf-00015-roz・staffsendquotegroupmail-00002-cos
- **このあと**: #378・#387・#388 は水野さんが「内容を変更する」で新しい版を作り、承諾し直していただく（データの書き換えは不要。各セッションの管理が水野さんに伝える）

## 📝 2026-12-15〜16 単元7 v1.5 の差し替えと #344 BT 追加（途中）
- **単元7 v1.5**（次田さん「差し替えて」）: 口座の欄の場面を消し、s07 に「口座の情報は、タダカヨでは預かりません。事業所が申請のときに、ポータルへ自分で入力します。」、s04 の画面を新しい項目名「電子証明書（取得済 / 要取得）」で撮り直し、s11 から口座情報を消した。8分24秒。共有ドライブに置き v1.4 は `_旧版_20261215/`・索引を更新／#196（video-catalog.js・sync-training-videos.py）／Storage に送った／管理画面 `4edffdfc9cf0f287`。本番で v1.5・504秒の再生を確認
- **#344 ケアプラン ウィル BT 追加**（各セッションの管理から・次田さん「推奨でOK」）: ① BT（CIR415A）1台だけの出荷 SH-2026-0544 を作って依頼（OP に出荷指示・送付先 板垣 亜紀子 様・宛先メールは空）／④ SH-2026-0140 の領収証 RCPT-2026-0140 を USB 6,500／BT 14,500／伴走支援費（補助対象2台）55,000／金額調整 −12,000（合計 64,000・発行日 2026-12-01 のまま）に出し直した（payments は触っていない・メールは送っていない）
- **残り（倉庫の発送待ち・12/17 時点で SH-2026-0544 は依頼済みのまま）**: ② 発送済になったら SH-2026-0544 の明細に「金額調整 −14,500」を直接書いて0円に（画面で開いて保存しない）→ ③ 請求済（メールなし・0円なので自動で入金済）→ #344 に経緯の活動と「申請手順の資料の A/B の分け方が出せなくなる」メモ／成田様に領収証を送るかは各セッションの管理で次田さんに確認

## 📝 2026-12-15 動画の差し替え・振り分け担当の必須化・口座を預からない形（承諾書 v1.5）を本番反映
- **中身**: #189 動画の一覧を新しい版に（単元1・2 v1.5／5・7 v1.4）・「画面が新しくなりました」のお知らせを消す・確認テスト STEP4 に段階バーの1問／#190 単元11 v2.0「12月の改修のまとめ」→ #191 v2.1（7分22秒・YouTube 限定公開 mPfqbWdpBjg）／#192 電子証明書の「1か月」をなくす（6か所）・案件詳細の「振込口座情報（事業所側）」の欄をなくす（請求の振込先の設定はそのまま）／#193 振り分け担当は47県＋「県が分からない問い合わせ」の48行が全部埋まらないと保存できない（空の行は赤・「全部の県に同じ人を入れる」）。隠れた次田さんの既定をなくし、通知は「未設定」と出す／#194 承諾書 §6 から口座の1文を消す（発注 v1.4→v1.5・v1.4 は凍結庫へ／伴走支援だけ v1.1.1→v1.1.2）
- **決定**: 共有メモ `調査_CRM確認事項4件_20261214.md`（決定1・1補・2・3・4）。次田さん「当方は、口座情報は収集しない」「承諾書を変更して」（12/15）。まとめ見積もりの承諾書は全事業所で1件（`functions/index.js` acceptOrderByConsentTransaction）
- **独立レビューで直したもの**: 「県が分からない問い合わせ」のキー `__unknown__` は Firestore の予約名で保存が毎回失敗する → `unknownPref` に変えた
- **本番**: 管理画面 12/14 08:37 `979fc719aedbf04a`（#189）→ 20:28 `c19bcd457a82f274`（#190）→ 12/15 08:36 `c72f6b008a1ddef9`（#191〜#193）→ 10:58 `eee4e98bd5f57775`（#194）／Storage `training/crm-u11.mp4` = v2.1（14,806,597 bytes）／Functions（#193）onCaseAssigned-00009・webhookLpInquiry-00030・webhookMitsumori-00035・acceptQuote-00031 →（#194）webhookMitsumori-00036・staffAcceptQuote-00018・acceptQuote-00032・getQuoteForOrder-00005
- **本番のデータ**: 設定の振り分け担当を本番の画面で48行すべて次田さんにして保存（読み戻し 48行・ほかの設定も残っている）／documentChecklists の `bankAccountInfo` を24件から削除（値あり12件＋空の欄だけ12件・控えは残さない・読み戻し 0件。通帳の写しの印 bankbookReady は残る）
- **確かめたこと**: CI（test・emulator・ui）すべて合格でマージ／main で普通 97/97／本番の配信物ハッシュ一致・verify-release FAIL 0／本番の画面で単元11 が 442秒で再生・お知らせが消えている・案件詳細に口座の欄が無い／本番の `js/consent-document.js` を読み込んで 発注 1.5・伴走支援だけ 1.1.2・「口座」0件
- **未確認**: 本番の見積もりページの申込の画面で承諾書が v1.5 と出ること（見積もりのトークンが要るため開いていない）
- **お知らせ**: PM に承諾書の改定を投稿（spaces/AAQAkcdopcA/messages/Ncb4r4MWS6s・12/15 次田さん「この文面で投稿」）
- **戻し先**: 管理画面 `c72f6b008a1ddef9`（#194 の前）／`c19bcd457a82f274`（#191〜#193 の前）／Functions webhookmitsumori-00035・staffacceptquote-00017・acceptquote-00031・getquotefororder-00004（#194 の前）、oncaseassigned-00008・webhooklpinquiry-00029・webhookmitsumori-00034・acceptquote-00030（#193 の前）
- **このあと**: ①単元7 v1.5（`動画_CRM単元7_伴走支援の記録_20260827/_確認待ち_20261214_v15/`・8分43秒）は場面s04 の画面 `素材/shots/pre_pre8.png` を本番の新しい項目名で撮り直してから仕上げ → 共有ドライブ・目録・Storage を差し替え ②12/1 以降の「振り分けた人」のさかのぼり77件は次田さんの OK 待ち（振り分け担当の台帳を確かめてから）③豊泉家 上町台の運営法人は蜂須賀さんの1月の訪問で確認

## 📝 2026-12-15 伴走実績・報酬 第1〜4段と住所の読み取りの直しを本番反映（次田さん「第１〜4まで一気に進めて本番まで出してください」）
- **設計と決定**: 共有メモ `設計_第1段_振り分け担当と受付通知_20261214.md`（決定1〜4）・`設計_第2〜4段_伴走実績と報酬_20261214.md`（R1 見学は実施者だけ／R2 同じ人の複数の役は足す／R3 OJT は記録の月・3回超で印／R4 締めを外せるのは管理者・履歴を残す）
- **中身**: #181 住所の読み取り（町名に「市」が入る郡部の町・名前に「市」が入る郡）／#184 第1段 振り分け担当（appConfig/settings.triageAssignees）・振り分けた人の記録（cases.triagedBy/triagedByName/triagedAt・onCaseAssigned が最初の担当で1回だけ書く・クライアントは書けない）・受付通知5種の2行・ホーム「振り分け待ち」と案件一覧 ?triage=wait・県の判定を画面と通知でそろえた（admin/js/area.js＝functions/area.mjs）／#185 第2〜4段 数え方（reward-core）・画面「伴走実績・報酬」・Callable getRewardReport・closeRewardMonth・reopenRewardMonth・rewardClosings（carried で締め後の差分を持ち越し）／#182・#183 偶発で落ちる画面テスト2件
- **独立レビューで直したもの**: 第1段＝ルールのテスト不足・通知の文面のテスト不足・再発火のテストが弱い・県の判定のずれ／第2〜4段＝締め後の差分が直前の1か月しか出ず払い漏れになる（carried の台帳に）・取り消し→再発行で月が移ったときの印（movedTo）・読む量（select・1回）・当月は締められない・非管理者に締めた人のメールを返さない
- **本番**: 12/15 02:55 Functions updateOffice・mergeOffices（#181）／03:24 Functions onCaseAssigned・webhookLpInquiry・webhookMitsumori・acceptQuote（更新）・getRewardReport・closeRewardMonth・reopenRewardMonth（新規・allUsers 確認）／firestore.rules／03:33 管理画面（version `35e1b728b9e3e7fe`）
- **確かめたこと**: CI（test・emulator・ui）すべて合格で #181・#184・#185 をマージ／main で普通 96/96・写しの一致 14/14・見張り 赤0／プレビュー（`reward-1215`）と本番で 報酬の画面・設定の振り分け担当・ホームの振り分け待ち（16件）を表示／本番の配信物 rewards・settings・dashboard・cases が機械検査 PASS・JS 4本がハッシュ一致／出したあとの ERROR ログ 0件／本番データの日付の形（請求書の発行日 233件・記録の日付 99件）がすべて YYYY-MM-DD
- **未確認**: 手元の画面テストとエミュレータの通し（ポート 8080 を残ったエミュレータがふさいでいて回せず。CI では合格）／本番で月を締める操作（本番データが変わるため押していない）
- **判断待ち（次田さん）**: 12/1 以降の「振り分けた人」のさかのぼり — 一覧 `一覧_振り分けた人のさかのぼり_20261215.md`（書く77件・書かない13件）。OK のあとで1回だけ書く
- **戻し先**: 管理画面 `aa9ebfca5aee8d9e`／Functions updateoffice-00005-pur・mergeoffices-00003-soz・oncaseassigned-00007-ruq・webhooklpinquiry-00028-moz・webhookmitsumori-00033-lux・acceptquote-00029-koh（新規3本は戻すなら削除）／rules `c165c807-2cd5-43d3-a8a3-8e3e1b545ac0`
- **このあと**: #186 文字の色の濃さ（20画面を実測して直した）／動画（U1・U2 v1.5・U5 v1.4・単元11「12月の改修」）とマニュアルを確認用に作る → 次田さんの確認後に差し替え・SCREEN_CHANGE_NOTICE を消す・確認テストに1問／LP の x-robots-tag は設計どおり（直さない）

## 📝 2026-12-14 画面の改良 U11（事業所の都道府県が未入力）を本番反映
- **手順書と決定**: 共有メモ `手順書_事業所の都道府県が未入力_20261214.md`（決定0 順番／1 未入力＝データの prefecture が空・推定は「（推定）」／2 編集の窓に都道府県・市区町村／3 住所に県が無ければ「県＋住所」にそろえ、違う県は止める）
- **中身**: #179。一覧に「県が未入力」の印と「都道府県が未入力 N件」・絞り込み。編集の窓に都道府県（47）と市区町村（推定の県を先に選び、保存される県と住所を窓に出す）。`updateOffice` が prefecture・city を受け取る（`composeOfficeAddress`）。住所だけ直すと県が空で上書きされる不具合を修正。`EDITABLE_FIELDS`（統合・出荷同期）は変えていない
- **独立レビューで直したもの**: 県が決まらないとき市区町村を消していた／住所の途中に県名があると県が二重／郡部で町村名が二重／推定の県で電話だけ直しても県と住所が変わる（保存前に窓へ表示）
- **本番**: 12/14 02:03 JST。Functions `updateOffice` → 管理画面（version `aa9ebfca5aee8d9e`）
- **確かめたこと**: 普通 93/93・エミュレータ 25/25・画面 289/289（CI の ui は partner タブの偶発失敗1回→回し直して合格）／本番の配信物6ファイル PASS／本番の事業所画面で「都道府県が未入力 46件」・絞り込みで46件・編集の窓に県と市区町村の欄・コンソールのエラー0／updateOffice の ERROR ログ0／プレビューのドメインを外した
- **未確認**: 本番で県を選んで保存する操作（本番データが変わるため Claude は押していない。練習モードで試せる）
- **戻し先**: 管理画面 `077f2cf9049785ed`／Functions updateoffice-00004-hix
- **このあと**: 伴走実績・OJT・振り分け・報酬の月次集計（第1段の設計を先に見せる）→ 色の濃さ3か所 → LP の x-robots-tag → 偶発で落ちるテスト → 動画・マニュアル・お知らせ

## 📝 2026-12-14 画面の改良 第4弾b（U10 やりとりの一覧と返事待ち）を本番反映
- **手順書と決定**: 共有メモ `手順書_画面の改良_第4弾_20261213.md`（決定4・5・6・8・9）
- **中身**: #177。見積を事業所に送った Gmail 送信の対応記録に「返事待ち」の印（awaitReply・replyState・caseStatusAtMark・quoteGroupId）。スタッフが送った見積だけ（公開の見積もりページから自動で届くメールには付けない・決定8）。手入力のメール送信・電話発信に「返事を待つ」（既定オフ）。新しく付けると同じ案件の古い返事待ちを閉じる（superseded）。「返事があった」（受信の記録を作る）・「対応不要にする」。案件の状態が進んだら読むときに外れる。まとめは法人1件として数え、1回でまとめ全体を外す（決定9）。新しい画面「やりとり（返事待ち）」（メニュー「調べる」）・ホームの「返事待ち（3日以上）」・設定 replyWaitDays（1〜30）。既存のデータは触らない（印は本番に出したあとに送った見積から）
- **本番**: 12/14 00:37〜00:44 JST。Functions sendQuotePdf・reviseQuote・setQuoteDiscount・resendQuoteMail・staffCreateQuote・staffSendQuoteGroupMail・saveQuotePdf → Firestore 索引 activities(type, occurredAt desc)・(awaitReply, replyState, occurredAt desc) を (default) と practice の両方に gcloud で作成（firebase deploy は本番にだけある索引の削除を聞くため使わない）・4つとも READY を待って → 管理画面（version `077f2cf9049785ed`）。main `374193a`
- **確かめたこと**: main で普通 93/93・エミュレータ 25/25（1回目は 24/25 で、回し直して合格。どのテストか記録できていない）・画面 284/284・見張り 赤0・写しの一致 11/11／本番の配信物13ファイル PASS／出したあとの ERROR ログ 0件／Chrome で見るだけ: メニューに「やりとり（返事待ち）」・やりとりの画面が読める（直近30日 79行）・返事待ちだけでも索引のエラーなし（0件）・ホームに「返事待ち（3日以上）なし」・コンソールのエラー0
- **戻し先**: 管理画面 `879cbf9e9c13f9b9`／Functions sendquotepdf-00016-dig・revisequote-00019-qug・setquotediscount-00007-yij・resendquotemail-00014-per・staffcreatequote-00016-cup・staffsendquotegroupmail-00001-lom・savequotepdf-00014-dop（索引は残してよい）
- **このあと（親セッションから・次田さん決定）**: ①重複している事業所の統合（同名40組89件・mergeOffices でまとめて・一覧を見せて OK をもらってから）②事業所の画面に「都道府県が未入力」の絞り込みと印（88件）③伴走実績・OJT・振り分け・報酬の月次集計（計画書 06_介護情報基盤事業/context/ai/20261213_計画_伴走実績とOJTと報酬の月次集計.md。第1段の設計を先に見せる）
- **全部の改修のあと**: 動画の撮り直し（U1・U2・U8・U9・U10）と U5 の旧称、共有ドライブのマニュアル、SCREEN_CHANGE_NOTICE を消す、確認テストに1問

## 📝 2026-12-13 画面の改良 第4弾a（U9 まとめ見積もりを管理画面から）を本番反映
- **手順書と決定**: 共有メモ `手順書_画面の改良_第4弾_20261213.md`（決定1〜6・本番データの調べ: 管理画面からのまとめは0・1件ずつ作った同じ法人の見積もり41法人160案件）
- **中身**: #173 U9a 1件ずつ作った見積もりを「まとめに入れる・外す」（`staffJoinQuoteGroup`・`staffLeaveQuoteGroup`。版・金額・メールは変えない）／#174 U9b 同じ法人の事業所をまとめて見積もる（ステップ形式・`staffCreateQuoteGroup`・1件でも作れなければ何も書かない・見積番号は同じトランザクションで進める）＋版を上げたときのまとめの印の引き継ぎ（直前の版が同じまとめのときだけ）／#175 U9c 合計見積書の画面から法人の窓口へまとめて送付（`staffSendQuoteGroupMail`・dryRun・1通10事業所まで・期限切れは送らない）＋独立レビューの直し（申し込み済みのいるまとめは外せない ほか）
- **本番**: 12/13 23:09〜23:11 JST。Functions 新規 staffJoinQuoteGroup（-00001-vol）・staffLeaveQuoteGroup（-00001-dow）・staffCreateQuoteGroup（-00001-key）・staffSendQuoteGroupMail（-00001-lom）、変更 staffCreateQuote（-00016-cup）・reviseQuote（-00019-qug）・setQuoteDiscount（-00007-yij）・sendQuotePdf（-00016-dig）→ 管理画面（version `879cbf9e9c13f9b9`）。main `82718dd`
- **確かめたこと**: main で普通 92/92・エミュレータ 24/24・画面 250/250・見張り 赤0・写しの一致 10/10／本番の配信物13ファイル PASS／出したあとの ERROR ログ 0件／新しい4本は allUsers で呼べる（onCall）／Chrome で見るだけ: まとめに入っている案件で「同じ法人の事業所をまとめて見積もる」「まとめから外す」「合計見積書」が出る・新しい JS 5本 200・コンソールのエラー0
- **未確認**: 本番で実際にまとめに入れる・作る・送る操作（本番データが変わるため Claude は押していない。練習モードなら最後まで試せる）
- **判断待ち**: 本番で案件側にだけまとめの印があり、最新の見積もりに印がない 131件（発行中104・申込済27）。以前の改版の抜けが原因。今回は触っていない。一覧を見せてから扱いを決める
- **戻し先**: 管理画面 `fe7f834940dee524`／Functions staffcreatequote-00015-pol・revisequote-00018-sap・setquotediscount-00006-vom・sendquotepdf-00015-xuk（新規4本は戻すなら削除）
- **このあと**: TM・PM へのお知らせ／第4弾b U10（やりとりの一覧・返事待ち）／131件の扱い

## 📝 2026-12-13 画面の改良 第3弾（U6・U8）と P1（都道府県・事業種別の必須化）を本番反映
- **手順書と決定**: 共有メモ `手順書_画面の改良_第3弾_20261213.md`（決定1 U6 の止め方／2改 確認画面は4項目＋「詳細を見る」でサーバーの下見／3 U8 の範囲／P1-2〜P1-5）
- **中身**: #169 U6 見積の作成画面で事業種別が空なら作成を止め、画面内で選ぶ（保存は案件詳細の saveServiceType）／#170 U8 「事業所へ送付／再送」と「PDFを保存して事業所へ送付」の前に確認画面、「詳細を見る」は `resendQuoteMail` の `dryRun`（送らない・書かない・本物と同じ `quoteMailPlan`）／#171 P1 CRM の新規案件登録で都道府県・事業種別を必須、事業所の新規登録で都道府県を必須、LP の事業種別を見積もりフォームと同じ表に・必須・サーバーでも都道府県の空と一覧外を断り serviceType を保存（`functions/lp-inquiry-rules.js`）。LP の再問い合わせは事業種別ごとに案件を分ける。連絡先を直したら未送付の見積もりの空の宛先も埋める
- **本番**: 12/13 20:37〜20:39 JST。Functions `resendQuoteMail`（-00014-per）・`saveQuotePdf`（-00014-dop）・`webhookLpInquiry`（-00028-moz）→ 管理画面（version `fe7f834940dee524`）→ LP（version `de10918e9fa2a0bd`）。main `04ef1a7`
- **確かめたこと**: main で普通 89/89・エミュレータ 21/21・画面 231/231・見張り 赤0・写しの一致 8/8／本番の配信物 管理画面12ファイル PASS・LP index.html は x-robots-tag の1項目だけ FAIL（LP は検索に載せる前提でもともと付けていない・firebase.json は #98 から変わっていない）／出したあとの ERROR ログ 0件／Chrome で見るだけ: 新規案件登録に都道府県*（48＝選んでください＋47）・市区町村・事業種別*、#825 の案件詳細と見積の欄はコンソールのエラー0・quote-send-confirm.js 200、LP の事業種別は必須・36（選んでください＋35）・説明あり
- **未確認**: 本番で送付ボタン → 確認画面 → 「詳細を見る」（本番の送付ボタンを押す操作になるため Claude は押していない。次田さんが押してもメールは送られない（「この内容で送る」を押さない限り））
- **LP の古いページの猶予**: 事業種別なしは `LP_LEGACY_CLOSE_DATE` 2026-12-21 まで受け付け（変えるときは appConfig/settings.lpLegacyCloseDate）
- **戻し先**: 管理画面 `c9745471e9d5e942`・LP `5db851cc924d2882`・Functions resendquotemail-00013-vel／savequotepdf-00013-paw／webhooklpinquiry-00027-kin
- **このあと**: TM・PM へのお知らせ／都道府県が空の既存事業所（住所から県が読める30件）を埋めるかの判断（一覧を見せてから書く）／第4弾（U9・U10）は使われ方を見てから／動画・共有ドライブのマニュアルは全部の改修のあと

## 📝 2026-12-13 画面の改良 第2弾（U4 段階バーと次にやること・U5 その場の解説）を本番反映
- **手順書と決定**: 共有メモ `手順書_画面の改良_第2弾_20261213.md`（決定1 確かめることの表／2 状態は自動で進めない／3 確認テストは段階バーの使い方を1問だけ・動画の撮り直しと同じ時期／4 U5 は案件詳細だけ）
- **中身**: #165 U4a `admin/js/case-stage.js`（`stageChecks`・`nextStepOf`・`phaseHeadings`・純粋関数）／#166 U4b 案件詳細の帯の上に5つの大きな段階の見出し・下に「確かめること」・「次の一手」→「次にやること」を実データで決める（材料が届く前は従来の `nextActionFor`）。案件詳細に quotes と supportChecklists の購読を追加（読むだけ）／#167 U5 `admin/js/help-links.js`（8区切り・8タブ → manual.html の節）・入力欄7つの説明・空の画面・エラー文の2文化＋独立レビューの直し（受付から受注確定を勧めない・申請は状態ごとの出口・不採択/deposited/出荷0件・承諾書の取り直し・保存後の描き直し）
- **本番**: 12/13 19:14 JST、管理画面だけ（version `c9745471e9d5e942`・main `2453771`）。Functions・ルール・公開ページは変えていない
- **確かめたこと**: main で普通 87/87・エミュレータ 19/19・画面 221/221・見張り 赤0／プレビューと本番で配信物10ファイルとも verify-release PASS／出したあとの ERROR ログ 0件／次田さんの Chrome で #825 を見るだけ確認（見出し・確かめること ✓✓□・次にやること「お返事（発注）を待ち…」・「?」2つ・コンソールのエラー0・外部通信は許可済みのみ）
- **既知**: 案件詳細の文字の色で 4.5 未満が2か所（住所の行 4.35・選んだタブ 4.16）。どちらも今回の変更前からある CSS（任意で直す）。受注確定の結果ダイアログを開いている間は案件の表示が古い（閉じると読み直す）
- **戻し先**: 管理画面 `a9e17bc888eef4f1`（第1弾の版）
- **このあと**: TM・PM へのお知らせ／動画 U1・U2 の撮り直しと共有ドライブのマニュアル（そのとき `SCREEN_CHANGE_NOTICE` を消し、確認テストに1問足す・U5 動画の旧称も直す）／第3弾（U6 見積の前に金額が変わる項目だけ止める・U8 送る前の確認画面）

## 📝 2026-12-13 画面の改良 第1弾（U1 メニュー・U2 ホーム・U3 承諾書 v1.4）を本番反映
- **計画**: 画面の改良 U1〜U10（提案書 `docs/CRM改良_迷わない画面_提案_20261211.md` の案A〜L のうち残り）。決定は共有メモ `計画_CRM改良_画面の改良_20261213.md` §6・§7（決定1〜11）、手順書 `手順書_画面の改良_第1弾_20261213.md`。本番は弾ごと（第1弾→第2弾→第3弾→第4弾は使われ方を見て）
- **中身**: #160 U1 メニューを業務の順の8見出しに（案件を絞る入口は `/cases.html?work=intake|quote|visit|apply`・判定は `admin/js/work-filters.js`）／#161 U2a ホームの担当は最初「自分の分」・「止まっている案件」の行（一覧と同じ `caseStaleLevel`）・担当の名前は `admin/js/assignee-label.js` で users から（選択欄も）・CSV は画面と同じ範囲と並び／#163 U2b 練習生のホームに育成コースの進み具合（`homeCardInfo`）・育成 STEP4 と動画 U1・U2 に「画面が新しくなりました」（`video-catalog.js` の `SCREEN_CHANGE_NOTICE`）／#162 U3 承諾書 v1.4（v1.3 の前文に「伴走支援に関する条項は、伴走支援を申し込んだ場合にだけ適用します。」）
- **本番反映（12/13 17:4x〜17:49 JST・次田さん「本番に出して」）**: ①Functions 4本 `webhookMitsumori,staffAcceptQuote,acceptQuote,getQuoteForOrder`（承諾書 v1.4）②管理画面 version `a9e17bc888eef4f1`。ルール・公開ページは変更なし。main `63b2dc3`
- **確かめたこと**: 出す前 普通 85/85・エミュレータ 19/19・画面 206/206・見張り 赤0／本番の配信物8ファイルが正本とハッシュ一致・Functions 4本 ACTIVE・出したあとの ERROR ログ 0件／次田さんの Chrome（見るだけ）でホーム: メニュー8見出し・担当「自分の分」・止まっている案件の行・文字の色 AA 未達 0件（141要素）・外部通信は許可済みのみ、案件一覧 `?work=intake`: 帯とメニューの強調・コンソールのエラー 0件
- **戻し先**: 管理画面 version `8a9204c8230e2d73`／Functions のリビジョン webhookmitsumori-00032-zes・staffacceptquote-00016-sun・acceptquote-00028-bat・getquotefororder-00003-juh（`gcloud run services update-traffic --to-revisions=…=100`）
- **既知**: `@tadakayo.jp` 以外のアドレスの練習生は `learningProgress` を読めない（ルール）ので、ホームのカードは常に「これから STEP1」
- **次**: 第2弾（U4 段階バー＝5つの大きな段階の見出しの下に8区切り・次にやること／U5 その場の解説）。動画 U1・U2 と共有ドライブのマニュアルは第2弾のあとに撮り直し（そのとき `SCREEN_CHANGE_NOTICE` を消す）。職員への連絡（TM・PM）は文面を見せてから

## 📝 2026-12-13 CRM改良 第3段 3-1〜3-3 を本番反映（PR #156〜#158・main `f3f555e`）

- **決定（12/13 次田さん）**: 3-1 承諾書の理事長名は条文に直書きのまま・交代時は版を上げる（台帳 K-10。署名時に条文の全文が `consentRequests.document` に写し取られるので過去の文面は変わらない）／3-2 代表電話番号は `admin/js/org-contact.js` の `ORG_PHONE` 1つ＋写しを見張る（設定画面にしない＝公開ページが設定を読めないため）／3-3 日付は JST 固定の `admin/js/jst-date.js` 1つ
- **中身**: 3-2 見積書・まとめ見積書・振込の案内・補助金の手引き・宛名ラベル・見積の表紙（scripts/quote-cover）を ORG_PHONE に。写し（warehouse-rules 2つ・manual.html・mitsumori.html・order-consent-page.js）は見張り `org-phone-single-source`（T3-2）。3-3 期限の表示・入金予定日（翌々月末）・案件詳細・ダッシュボードの月・出荷の支払期限（翌月末）と重複の JST 関数5つを寄せた。mitsumori.html は写し。見張り `jst-date-single-source`（T3-3・ゲッター／セッター／`new Date(年, 月, …)`）・テスト `scripts/test-jst-date.mjs`（TZ=UTC・LA・東京）
- **本番反映（12/13 16:03 JST・次田さんの指示「最後までやります」・メンテナンスモードは作らずアナウンスのみ）**: Hosting admin version `8a9204c8230e2d73`・lp version `5db851cc924d2882`。Functions・ルールの変更なし
- **出す前**: プレビュー `crm3-1213c`（admin `ee899331535165c1`・lp `5e645988c876e6a8`）。機械検査6ファイル全 PASS・テスト 普通83/83・エミュレータ19/19・画面189/189・見張り赤0（PASS 33）。独立レビュー（Claude 別エージェント）: 直すべき不具合なし。JST 端末で旧式と2019〜2030年を約37分刻みで突き合わせ差0件。低の指摘のうち見張りの穴・表紙の直書き・説明文を直した
- **確かめたこと（本番）**: 変えたファイルのハッシュ一致（jst-date・org-contact・case-detail-util・dashboard・quote-doc・supply・mitsumori）／見積もりページ（kjk.tadakayo.jp）の発行日・有効期限・電話の表示とコンソールのエラー0件／ログインしてホームの月（7〜12月）・助成金の期限の表示・コンソールのエラー0件
- **既知**: web.app のアドレスで見積もりページを開くと AppCheck の reCAPTCHA エラーが出る（登録ドメインが kjk.tadakayo.jp のため。今回の改修と無関係・以前から）。公開ページの x-robots-tag なしは設計どおり
- **戻し先**: 管理画面 version `fa9adacd21a3602f`／公開ページ version `e147e370bf72d875`
- **残したもの**: 存在しない日付（2026-02-30 等）を渡したときの翌々月末が旧と違う（入力欄が type=date なので来ない）
- **次にやること**: 12/14（月）朝の見守り（エラーログ・最初のバッジ付与で練習生→スタッフ）／マニュアル・動画の洗い出し → TM 投稿／（任意）設定画面の説明文のコントラスト 4.41

## 📝 2026-12-13 CRM改良 第2段 2-5a〜2-7 を本番反映（PR #147〜#152・#154・main `8215818`）

- **本番反映（12/13 11:53〜11:57 JST・次田さんの指示「本番に出して」）**: ①本番 `appConfig/settings` に4項目（`quoteDefaultStaff`「次田芳尚」・`partnerContactName`「次田 芳尚」・`partnerContactEmail`「kjk-staff@tadakayo.jp」・`partnerContactPhone`「050-8894-9502」・updateMask で4項目だけ）→ ②Functions 7本を名指し（`dailyFollowup`・`previewDailyFollowup`・`onCaseAssigned`・`onConsentSigned`・`setShipmentDiscount`・`resetPractice`・`nightlyPracticeReset`）→ ③練習DB `practice` の `appConfig/settings` に架空の人名6項目（`functions/practice.js` と同じ値。次田さん「翌朝まで待たずに進めたい」→ 初期化ボタンは押さず直接書いた）→ ④管理画面 live version `fa9adacd21a3602f` → ⑤公開ページ live version `e147e370bf72d875`。ルールは変更なし
- **出す前**: プレビュー `crm2-1213b`（admin `8cbc9702c3332a0a`・lp `e860614dea8cecdd`）。機械検査7ファイル全 PASS・テスト 普通82/82・エミュレータ19/19・画面189/189・見張り赤0・公開の見積もりページのコントラスト AA 未達0。プレビューのドメインを承認済みドメインに一時的に足し（次田さんの決定）、本番のあとに外した
- **確かめたこと**: 設定・練習DBとも読み直して一致／Functions 7本 ACTIVE／管理画面は変えた84ファイル・公開ページ3ファイルのハッシュが本番と一致・セキュリティヘッダー PASS／11:50 以降の ERROR ログ0件
- **未検証**: ログイン後の画面（経理への期末報告の画面が開くか・担当営業なしの見積書の担当・文字の色と外部通信の走査）。12/14（月）の朝に前回分とあわせて見る
- **戻し先**: 管理画面 version `16a114974f8cf20d`／公開ページ version `04fcd839853652d4`／Functions の直前リビジョン `dailyfollowup-00013-zif`・`previewdailyfollowup-00006-kec`・`oncaseassigned-00006-cef`・`onconsentsigned-00007-xal`・`setshipmentdiscount-00003-bot`・`resetpractice-00007-fah`・`nightlypracticereset-00007-xaw`（`gcloud run services update-traffic <小文字の関数名> --to-revisions=<旧>=100 --region asia-northeast1`）。設定の4項目は古い画面・関数が読まないので戻さない
- **独立レビュー（別エージェント）で直した計画**: Functions に `onCaseAssigned` が抜けていた（`officeLine` が状態名を使う）／公開ページの JS は1年キャッシュ（immutable）なので `order-consent-page.js` の `?v=` を上げる PR #154 を足した
- **ハマり**: ①cleanUrls のため `verify-release.sh` には拡張子なしの URL を渡す（`.html` は 301 で打ち切り）②公開ページ（lp）は x-robots-tag を付けない設定（検索に載せる）なので、その FAIL は想定どおり ③zsh の `set -- $x` は分割しないので、ループは `bash -c` で回す
- **次にやること**: 12/14 朝の見守り／マニュアル・教育動画・解説動画（U5 は旧称のまま）の洗い出し → TM へ投稿（次田さんの指示で最後）／第3段の候補（getFullYear の日付5か所・電話の直書き約20か所・承諾書の「理事長 佐藤 拡史」直書き）

## 📝 2026-12-13 CRM改良 第2段 2-1a〜2-4b を本番反映（PR #134〜#145・main `d098e73`）

- **本番反映（12/13 8:33〜8:35 JST・次田さんの指示）**: ①Functions 20本を名指し（新規 `onShipmentBelowStandard`・`onSupportBadgeCreated`／更新 `webhookMitsumori`・`sendQuotePdf`・`resendQuoteMail`・`saveQuotePdf`・`staffCreateQuote`・`acceptQuote`・`staffAcceptQuote`・`reviseQuote`・`setQuoteDiscount`・`setShipmentDiscount`・`notifyShipment`・`updateOffice`・`trainerRecordTalk`・`trainerCourseSubmit`・`trainerCertify`・`trainerRevoke`・`trainerAssign`・`trainerMyAssignment`）→ ②`firestore.rules`（ruleset `c165c807-2cd5-43d3-a8a3-8e3e1b545ac0`）→ ③管理画面（プレビュー `crm2-1213` で照合 → live version `16a114974f8cf20d`）。lp・practice・storage のルールは変更なしで出していない
- **確かめたこと**: 20本 ACTIVE・新規2本のトリガー先と実行SA（fn-batch-sa・バッジは retry 付き）・ログインなしの onCall は 403・出したあとのエラーログ0件／ルールは本番を読み直して手元と一致／管理画面は変えた75ファイルのハッシュが本番と一致・セキュリティヘッダー全 PASS
- **未検証**: ログイン後の画面での文字の色の全走査と外部通信（次田さんの判断で省略）。月曜（12/14）の朝にエラーが出ていないかを見る。最初のバッジ付与で練習生がスタッフに変わるか（users の `roleChangedByBadge`）
- **戻し先**: ルール `node scripts/deploy-rules.mjs --target firestore --rollback b16e2cca-aa80-4348-bc63-0fd2a309f9a7`／管理画面 version `2e960ff9ed03c53a`（`firebase hosting:rollback`）／新規2本は `firebase functions:delete onShipmentBelowStandard onSupportBadgeCreated --region asia-northeast1`／更新18本の直前リビジョン: `webhookmitsumori-00031-paq`・`sendquotepdf-00014-vug`・`resendquotemail-00012-wug`・`savequotepdf-00012-yov`・`staffcreatequote-00014-xab`・`acceptquote-00027-feg`・`staffacceptquote-00015-nik`・`revisequote-00017-qeq`・`setquotediscount-00005-heb`・`setshipmentdiscount-00002-wip`・`notifyshipment-00009-wer`・`updateoffice-00003-jec`・`trainerrecordtalk-00002-yip`・`trainercoursesubmit-00002-zur`・`trainercertify-00002-qem`・`trainerrevoke-00003-gij`・`trainerassign-00001-lif`・`trainermyassignment-00001-kit`（`gcloud run services update-traffic <関数名小文字> --to-revisions=<旧>=100 --region asia-northeast1`）
- **ハマり**: ①firebase CLI に `--account yoshinao-tsukuda@tadakayo.jp` を付けないと 279 アカウントで `iam.serviceAccounts.ActAs` 403 ②`retry: true` の関数を初めて出すときは `--force` が要る（`Pass the --force option to deploy functions with a failure policy`）③curl で `.html` を照合するときは cleanUrls の転送があるので拡張子なし＋`-L` で取る
- **スタッフへの影響**: 案件の完全削除・商品マスタの追加/削除/項目変更・認定パートナーの追加/削除/変更は管理者だけになった（在庫の数と案内送付の記録は今までどおり）。TM でお知らせする
- **次にやること**: マニュアル・教育動画・解説動画・共有ドライブのマニュアルの直し（洗い出しから）／第2段の残り 2-5 並び順と検索・2-6 言葉・2-7 エスケープ

## 📝 2026-12-12 雪の華の請求書を正しい金額で送付・手動出荷の穴を修正（PR #129・本番反映済み）

- **結果**: #789 デイサービス＝ SH-2026-0475・**43,000円**（見積 EST-2026-0573 v2・伴走支援費なし）／#748 ケアプランセンター＝ SH-2026-0460・**64,000円**。どちらも請求済（期日 12/26）で、小林様へ請求書メールを送付済み（12/12 00:07・00:14 JST。CRM の活動 ID は `outbox/送信台帳.csv` に記録）。旧 v1（64,000円）は置き換え済み。
- **直した穴（PR #129・本番）**: 案件から手で作る出荷は、助成区分があると伴走支援費を自動でオンにしていた。見積が `noAccompany` のときはオンにせず、保存時に金額調整・`noAccompany`・区分・補助対象台数を付ける（`prefillNoAcc`・`noAccShipPatch`）。
- **在庫の扱い（雪の華の2件）**: 3台×2は279が臨時に貸した分で、タダカヨの在庫は出ていない（センターへの6台は SH-2026-0459＝**279への補填**・入荷待ち・藤田さん対応）。CRM は発送済にすると在庫を引くため、**登録後に在庫調整（入庫・手動調整）で各3台戻した**（センター8台・全体299台＝出荷前と同じ）。経緯は #789 の活動に記録。
- **既存の入口**: 下書きの出荷には「すでに発送済（記録のみ）」ボタン（`record-shipped`）がある（在庫を引く・出荷指示は出さない）。新しい改修は不要だった。
- **気をつけること**: 活動・Chat の時刻は UTC 表示がある（12/11 15:07Z＝12/12 00:07 JST）。請求書の送付は「まとめて送る」前提だったのに #789 だけ先に送った（#748 は直後に送付）。**複数の請求書は1通にまとめるか、先に確認する**。
- **残り**: 承諾書の条文「伴走支援を受けることに承諾します」・支払い選択肢名「伴走支援の後にお支払い」は未変更（別セッションが `consent-document.js` を変更中）。#789 の旧 v1 の発注リンクは、版が古い見積を弾く作りだが実リンクでは未確認。Preview `noacc-1211`・`noacc-ship-1211` は7日で失効（承認済みドメインに残る）。

## 📝 2026-12-11 CRM改良の第0段（PR #130・文書だけ・コード変更なし）
- 何度も改修してズレが出ているため、**「決め事台帳 → 自動の見張り（CI・テスト） → 決まりを1か所に集める → 画面の改良」の順で進める**と決めた。計画は `docs/CRM改良_やり直さない進め方_計画_20261211.md`（7章に12/11の決定13件以上）
- 決め事の正本: `docs/CRM_決め事台帳.md`（CRMの動きに関わる決め事だけ）。コードとのズレ: `docs/CRM_ズレ一覧.md`（最新 main で48件照合・直っていたもの0件）。画面の改良案: `docs/CRM改良_迷わない画面_提案_20261211.md`（案A〜L）
- 次にやること: **第1段**（テストを GitHub Actions で自動実行・決め事を確かめるテストを先に書く・画面を操作するテスト3画面）
- 要対応（案件）: **#577 八代草（熊本県八代市・11/21 LP 相談）**が練習生の担当のまま「受付」で止まっている（11/22 以降更新なし）。ロールの調整は 2-4 の改修のあとにまとめて行うと決めたので、連絡だけ先に誰かに頼む
- 未決事項（CRMの外・決め事台帳には載せない）:
  - 利用規約への機器販売の追記と専門家の確認／伴走支援FAQを誰に出すか（スタッフだけか事業所にも）／認定パートナーの領収証の注意書き
  - 「Windows 11のみ」の表記の残り（解説動画PART0の台本・字幕、導入ステップ比較・全体像HTML、共有ドライブの「介護WEBサービス操作マニュアル（統合版）」が初版のまま）
  - 介護情報基盤スライド v0.1 の穴埋め（日付・会場・登壇者・開始日・QR）
  - サトウ株式会社（沖縄15事業所）: 11/4 時点で金城様の返事待ち・書類の提出期限の回答を保留（その後の状況は未確認）

## 📝 2026-12-11 見積もりに「伴走支援費なし（カードリーダーのみ）」を追加（PR #128・**本番反映済み**）

- **本番反映（12/11・JST）**: ①Functions 7本を名指しで更新（`staffCreateQuote`・`reviseQuote`・`staffAcceptQuote`・`acceptQuote`・`setQuoteDiscount`・`getQuoteForOrder`・`webhookMitsumori`）→ ②Preview `noacc-1211`（admin・lp）で配信物が手元と一致を確認 → ③admin（version `59c1ed3db8cf2554`）・lp を live へ。承認済みドメインは正常時の4件そろい。
- **戻し先**: Functions は直前リビジョンへトラフィックを戻す（`gcloud run services update-traffic <関数名小文字> --to-revisions=<旧>=100`）。admin・lp は `firebase hosting:rollback`。
- **未確認**: ログイン後の画面で「伴走支援費なし」を選んだ実見積の作成（雪の華 #789 の作り直しで初めて通る）。作り直し後に金額（合計43,000・助成43,000・自己負担0）・見積書・承諾書・出荷明細を目で確認すること。
- lp のデプロイ直後の事後点検が一度 `fetch failed` で落ちたが、配信物の一致と承認済みドメインは再確認済み。

- 発端: 雪の華（株式会社ライズリング・江別市）の通所 #789 は、カードリーダー3台のみで訪問支援なし（伴走支援は同法人の居宅 #748 に12/7実施済み）。CRM の見積は伴走支援費50,000円が必ず付き（64,000円）、実態と合わなかった。**#789 の既存見積 EST-2026-0573（64,000円・発行済み・メール送信済み）の取り消しと小林様への連絡は、本番反映のあとに元のセッション（06_介護情報基盤事業）が行う**
- 次田さん決定（12/10）: 端数（リーダー3台 43,500円 → 交付額は要綱第4条の1,000円未満切り捨てで43,000円）は**特別割引（金額調整）−500円で落とし、合計43,000・助成金43,000・自己負担0**
- 中身: `quotes.amounts.noAccompany: true` の印。正本 `functions/estimate-pricing.js` に `computeReaderOnlyAmounts`、`calcFromInput` の `noAccompany`（追加台数は付けられない・事業所購入との同時指定は拒否）。`quoteAmounts`・`calcOfSavedQuote` が印を通す。`staffCreateQuote`・`reviseQuote` が受け取る。出荷の明細は伴走支援費の行なし＋金額調整（`noAccompany:true` の印つき）。供給管理の出荷の修正は `noAccompanyAdjustItems` で金額調整を台数に合わせて出し直す（無いと修正の保存で消える）。見積書・まとめ見積書・承諾書（焼き込み・印刷・署名済みページ）・オンライン発注ページ・確認メールは伴走支援費の行・文言を出さない。画面は見積もり作成／変更のモーダルに排他のチェックボックス
- **承諾書の条文（`consent-document.js`）は変えていない**（別セッションの未コミット変更があるため）。条文は「伴走支援および機器購入の発注」の一般文のまま。表（品目・金額）で「カードリーダーのみ」と分かる。条文の改訂が要るかは次田さんの判断待ち
- 変えていない: 伴走支援費ありの見積もり・0台（事業所が購入）の金額と形（456通りの全組み合わせを `scripts/fixtures/pricing-regression.json`＝0172ac9 の出力と照合）。値引き（PM）は伴走支援費が無いので入れられない。Web 見積もりページ（mitsumori.html の計算）は触っていない（スタッフが作る見積もりだけの機能）
- 独立レビュー（Claude の別エージェント・同日）の高・中を同じ変更で直した: 領収証・助成金申請の手順の A/B（`admin/js/subsidy-amounts.js`。金額調整を B に入れると B がマイナスになる→伴走支援費なしは A）／出荷そのものに `noAccompany` の印（端数なしの台数から3台に直しても金額調整が付く・補助対象の上限台数を超えた分は対象外）
- 既知の別件: `scripts/test-quote-order-link-emu.mjs` は承諾書 v1.2 を固定で期待しており、main の v1.3（#125）で落ちる（この変更と無関係）
- テスト: `scripts/test-no-accompany.mjs`（21件）・`scripts/test-no-accompany-emu.mjs`（28件・demo-no-accompany-test）。`test-support-fee-names`・`test-pm-discount`・`test-manual-support-fee` の期待を新しい形に更新
- 出すとき: Functions（`staffCreateQuote`・`reviseQuote`・`acceptQuote`系の確認メール・`staffAcceptQuote`・`setQuoteDiscount` ほか index.js を使う関数）→ hosting admin → hosting lp（`js/order-consent-page.js`・`mitsumori.html`・`js/estimate-pricing.js`）。承諾書の記録の形が増えるので、**Functions を先に**

## 🚀 2026-12-04 の本番反映（PR #121・#124・#122）— 戻し先の記録

| PR | 反映（JST） | 出したもの | 戻し先 |
|---|---|---|---|
| #121 見積書メールのリンクから承諾書に同意して発注 | 12/04 18:31〜18:35 | Functions 8つ（`getQuoteForOrder` 新規・`acceptQuote`・`sendQuotePdf`・`resendQuoteMail`・`saveQuotePdf`・`staffCreateQuote`・`reviseQuote`・`setQuoteDiscount`）→ lp 版 `6b57c21c2419f8da` → admin 版 `c6e00f7dd6610a39` | 関数は各1つ前のリビジョン／lp `6596e543d3071319`／admin `542ac4a94b598702` |
| #124 署名済みの承諾書のファイルを CRM に保管 | 12/04 20:33 頃 | storage rules `b383e736-ce80-4d73-88f2-2459914a173c` → firestore rules `b16e2cca-aa80-4348-bc63-0fd2a309f9a7` → admin 版 `c71e2187b5103fa5` | storage `f0307516-9780-41ef-84f0-c7677483a9cc`／firestore `104222bd-2fc9-46d8-8d3a-3e44cd3388ef`／admin `c6e00f7dd6610a39` |
| #122 見積もりページはサービス種別から区分を自動 | 12/04 夜（#124 の後） | `webhookMitsumori` リビジョン `00029-quj`（100%）→ lp 版 `60fe91cc8387c967` → admin 版 `6788c9875631e2d9` | `webhookmitsumori-00028-ges`／lp `6b57c21c2419f8da`／admin `c71e2187b5103fa5` |

- 戻すときは**新しい順**（#122 → #124 → #121）。admin と lp は版を積み重ねているので、古い PR だけを戻すと後の PR も一緒に消える
- firestore rules の反映（#124）で、未反映だった #120（伺える地域を本人が編集）・#106（`_rateLimit`）の rules も一緒に本番に入った
- 確認: 3件とも本番の配信ファイルが main とハッシュ一致・承認済みドメイン4件そろい。#122 は本番の見積もりページで種別35件・特養→居住・入所系（¥55,000・2台）・短期入所生活介護→訪問・通所・短期滞在系（¥64,000）・コンソールのエラー0（申し込みの送信はしていない）。#124 は本番での試しのアップロードをしていない（置いたファイルは消せないため）。#121 の試しの案件 #741 は次田さんの承認を得て削除済み
- #122 の古い画面（サービス種別なし）からの申し込みは **12/20 まで受け付け**（Chat に「⚠ サービス種別なし（古い画面）」）、12/21 から 400。反映が 12/7 より前なので閉じる日の変更は不要
- 残り: 誤って置いた承諾書ファイルの取り消し（管理者だけ）・発注後の修正の取り直しリンクは未着手（必要なら別PR）。プレビューのチャネルは 3 日で自動失効

## 📝 2026-12-04 見積もりページは「サービス種別」を選ばせ、助成金の区分は自動（PR #122・**12/04 マージ 0ce8349・本番反映済み**）

- 発端: 案件 #539（短期入所生活介護）で、事業所が見積もりページの区分で「居住・入所系」を選んで受注確定 → 区分を直して承諾書の取り直し
- 中身: 区分の3択をやめ、交付要綱の別添の35種類から「サービスの種類」を選ぶ → 「種別 → 区分（上限・最大台数）」を表示。表の正本は `functions/service-type-plan.js`（写し `js/`）。サーバー（`webhookMitsumori`）も種別から区分を決め直す（表に無い・上限超えは 400、古い画面＝種別なしは従来どおり受けて対応記録に「種別なし」）。`quotes.serviceType/serviceCode`・`cases.serviceType` に残す。同じ事業所名でも別の種別は別の案件。スタッフの「見積もりを作る」は案件の事業種別からプランを自動で選ぶ。詳細 ENGINEERING_NOTES §C29・MANUAL「見積もりページでは「サービス種別」を選ぶ」
- テスト: `scripts/test-service-type-plan.mjs`・`scripts/test-service-type-plan-emu.mjs`（数はPR本文）
- 出すとき: Functions `webhookMitsumori` を先に → hosting lp（`mitsumori.html`・`js/service-type-plan.js`・フォントのサブセット）→ hosting admin（`quote-admin.js`）。PR #121（見積書メールのリンクから発注・別の作業で本番反映中）と同じ `mitsumori.html` を触るので、#121 の本番反映が終わってから出す
- 独立レビューの指摘（中3・低4）を同じPRで直した: 別サービスでも事業所の記録を使い回す・台数は0以上の整数・古い道も最大台数を確かめる・種別なしは **2026-12-21（JST）から 400**（`appConfig/settings.mitsumoriLegacyCloseDate` で変更可）・Chat に「⚠ サービス種別なし」・継続リンクの事業種別違い・「その他」の注意・フォントの欠け（汎・刻・署）と `?v=`
- 未決: ①本番反映が 12/7 より遅れたら、閉じる日を「反映日＋2週間」に設定で直す ②59 特定入所者介護サービス等は CRM の事業種別に無い（案件の事業種別は空のまま）③#539 の承諾書の取り直しは別途（このPRでは直さない）

## 📝 2026-12-04 署名済みの承諾書のファイル（PDF・画像）を CRM に保管（PR #124・**12/04 マージ 652d11b・本番反映済み**）

- 発端: 承諾書 v1.2 §7「署名済みの書面またはその写しを…記録として保管（当法人が管理する記録システム）」なのに、CRM に置き場所が無かった
- 中身: 「署名済みの承諾書を受け取った」「取り直した承諾書を受け取った」のダイアログに添付欄（任意・PDF か画像・10MB未満・複数）。見積もりカードの「発注の承諾書」の下に一覧（ファイル名・追加した人・日時）と「ファイルを追加」。保存すると対応記録に1件
- 置き場所: Storage `consents/{token}/signed/{ミリ秒}_{ファイルID}.{拡張子}`・Firestore `consentSignedFiles/{ファイルID}`（**追加だけ**。上書き・削除はだれもできない）。`consentRequests` には書かない（だれでも get できるため）。詳細 ENGINEERING_NOTES §C28
- 独立レビュー対応（同日）: 読めるのは登録あり・active の職員だけ（中-1）／**記録を先に作ってから Storage に置く**・Storage のルールが記録との一致を見る（中-2。失敗すると一覧に「ファイルが保存されていません」と出る）／getDownloadURL の代わりの開き方を削除（低-1）／大文字の SVG も拒否（低-2）／記録のやり直しの条件（低-3）／対応記録はファイルごと（低-6）
- 出すとき: storage rules・firestore rules → hosting admin（Functions は変えていない）
- **プレビューでは「開く」が失敗しうる**: 本番バケットの CORS は admin の3つの origin（`kjk-tadakayo-admin.web.app`・`.firebaseapp.com`・`admin.kjk.tadakayo.jp`）だけ。プレビューチャネルの origin は入っていない（保存はできる）。確認は本番の管理画面で
- 未決: 誤って置いたファイルを外す手段は画面に無い（管理者が Firebase コンソールで消す）。必要なら「管理者だけ取り消し（記録は残す）」を別に作る

## 📝 2026-12-04 新規の受付通知に、伺える地域のスタッフを @メンション（ブランチ `feat/area-mention`）

- 次田さん決定（12/04）: LP からの新しい案件の受付通知（【新規】【新規・ご発注】）に、その県を「伺える地域」に選んだスタッフへのメンションを1行足す（練習生・閲覧のみ・倉庫・無効は外す・最大10人・該当者なしなら行を出さない）。詳細 ENGINEERING_NOTES §C27
- 12/04 時点で地域を入力した人は0人（TM でお願い済み）。入力が増えるまではメンションは付かない

## 📝 2026-12-04 スタッフが作った見積もりも、メールのリンクから承諾書に同意して発注（PR #121・**12/04 マージ 5f9398a・本番反映済み**）

- 発端: 事業所から「メールに見積書が添付されているだけで、オンラインで承諾する方法が無い」。スイッチ `orderByConsent` はオンだが、CRM で作った見積もりのメール（PDF添付＋「ご返信いただければ承ります」）には同意の道が無かった
- 中身: 見積書メールに、同意できるときだけ「■ オンラインでのご発注（承諾書への同意）」とアドレス `https://kjk.tadakayo.jp/mitsumori.html#order=<ID>.<鍵>`（鍵は解析のタグより前に取り出してアドレスから消す） を足す（紙の承諾書も可と併記）。開くと入力欄の無い画面に見積もりの内容 → 既存の承諾書のモーダル → 既存の `acceptQuote`（承諾書の道）。新しい読み取り専用の関数 `getQuoteForOrder`。古い版・期限切れ・申込済み・スイッチがオフ・鍵違いは発注できない。まとめは見積もりページから届くまとめのメールだけ1つのアドレス。詳細 ENGINEERING_NOTES §C27・MANUAL「承諾書のサイン＝発注」
- テスト: `scripts/test-quote-order-link.mjs`（18件）・`scripts/test-quote-order-link-emu.mjs`（40件）。`bash scripts/test-all.sh` 全部合格（数はPR本文）
- 出すとき: **Functions を先に**（`getQuoteForOrder` 新規・`acceptQuote`・`sendQuotePdf`・`resendQuoteMail`・`saveQuotePdf`・`staffCreateQuote`・`reviseQuote`・`setQuoteDiscount` を列挙）→ hosting lp（`mitsumori.html`・`js/order-consent-page.js?v=20261204a`）→ hosting admin（`manual.html` の説明）。本番で一度、自分宛ての案件で「再送 → アドレスを開く → 発注」を通してから案内する
- 未決: 承諾書の道で `acceptTxRead` の断りの code が `failed-precondition` → `not_issued`／`expired` になり、見積もりページの断りの文が事業所向けの文に替わる（意図した変更。文言を確認する）

## 📝 2026-12-03 スタッフの「伺える地域」（PR #120・**12/03 本番反映済み**・12/04 TM で入力をお願い済み）

- 次田さん決定（12/03）: スタッフ本人が育成コースの画面で、伺える都道府県を複数選ぶ（`users.serviceAreas`・`serviceAreasUpdatedAt`）。「伺える地域なし」も選べる。管理者はスタッフ管理で見る・直す。育成コースの一覧に列・都道府県の絞り込み・CSV の列
- ルール: 本人は自分の users 文書の `serviceAreas`／`serviceAreasUpdatedAt` だけ書ける（47都道府県名のみ・重複なし・47件以下・時刻はサーバー時刻）。詳細 ENGINEERING_NOTES §C25
- 残した小さな点（独立レビュー Low）: 倉庫担当は育成コースに入れない／無効化した人も自分の地域は書ける／未入力の人を管理者が「なし」にできない／同時保存は後勝ち
- 出したら TM で入力のお願いを流す（文面は次田さんの OK 後）

## 📝 2026-11-30 Chat 通知を受注前・受注後で分ける＋経理の表示（PR #117・**12/03 マージ 22b441d・本番反映済み**。業務通知の Webhook 登録は次田さん待ち＝未登録の間は受付通知へ届く）

- 次田さん決定（11/30）: 境目は「受注確定」。受注前（【新規】【新規・ご発注】【追記】【担当】）は受付通知、受注後（【受注】【署名】【受注確定】）は新設の「受注後の業務通知」（`orderChatWebhookUrl`）。**新設が未設定・停止なら受付通知へ回す**。自分で自分を担当にしたときは送らない。同じ案件の続報はスレッド（`case-<caseId>`）にまとめる。詳細 ENGINEERING_NOTES §C24
- 経理の表示: 報告先が無い（11/26 停止）ときは「経理へ未報告」とボタンを出さない・請求済にしたときは「経理へは月次の一覧で報告します（請求書ごとの報告はしません）」
- 変えていない: 出荷（shipping＝OP_出荷依頼）・今日の対応・PM の警報。銀行CSV取込完了は CRM 外（未対応）
- **本番反映の前に**: ①Chat に新スペース「TM_介護情報基盤_業務通知」を作り Webhook を設定画面に登録 ②プレビューで設定画面・出荷の画面を確認

## 📝 2026-11-22 育成コースの担当トレーナー（PR #110・本番反映済み・ブランチ `feat/learning-trainer-assign`）

- 発端: 蜂須賀さん（PM・11/22）「OJT に声がかかると思って待っている／譲り合って担当が未決定になる」→ 次田さん了承
- `/learning` の一覧に「担当トレーナー」の列・操作（トレーナー＝引き受ける／管理者＝割り当てる・付け替える・外す／いまの担当＝付け替える・外す）・絞り込み「OJT待ち・担当なし」・CSV の列（担当トレーナー・メール・担当にした日）。本人の画面に「担当トレーナー：〇〇 さん」（未定なら調整中）
- 置き場 `appConfig/trainerProgram/assignments/{メール}`・Callable `trainerAssign`・`trainerMyAssignment`（rules 変更なし）。詳細と独立レビューの対応は ENGINEERING_NOTES §C21
- Chat の通知は作っていない。決まった担当を受講者に知らせるのは、CSV を元に次田さんの名前で DM する運用
- **本番反映（11/22 20:34 JST）**: Functions `trainerAssign`・`trainerMyAssignment` を名指しで新規作成（既存の関数は不変・ログインなしは 403）→ プレビュー `assign-1122` から admin へ昇格（版 `ca29ffb232e47e85`）。本番の5ファイル（learning.html・learning.js・learning-core.js・trainer-rules.js・practice-stubs-trainer.js）が手元とハッシュ一致・ヘッダー全項目合格・承認済みドメインの4件そろい。戻すなら `firebase hosting:rollback` と関数2本の削除
- **未確認**: 本番データでのログイン後の画面（次田さんの判断でプレビューの確認は省略して昇格）。画面の動きは手元のエミュレーター（架空データ）で確認済み。OJT待ち6人が「OJT待ち・担当なし」に並ぶか、名簿8人が選択肢に出るかは、次に本番を開いたときに見る
- プレビューのドメインは承認済みドメインに残っている（11/29 に失効。必要なら `scripts/auth-domains.mjs remove`）
- **PM に報告済み**（11/22 20:46・蜂須賀さんにメンション・送信台帳に記録）。岡田さん・永井さんは蜂須賀さんが「引き受ける」で担当にする想定。OJT待ち6人は全員まだ「担当なし」
- 次にやること: ①本番でログイン後の画面を確認（OJT待ち・担当なし に6人・選択肢に名簿8人）②担当が決まったら CSV を元に受講者へ DM（次田さん名義）

## 📝 2026-11-22 Chat 通知を「受付通知」「今日の対応」のスペースへ振り分けた（PR #111・本番反映済み）

- 発端: CRM の通知が全部 TM（AAQAsxvbafY）に流れ、直近14日 886件中 545件が機械の投稿で人の相談が埋もれていた
- 振り分け（判定 `functions/webhook-route.js`・テスト `scripts/test-webhook-route.mjs`）
  - **受付通知**（`reception`・TM介護情報基盤_受付通知 AAQA9gpoW78）: LP問い合わせ（新規・追記）・見積作成（設定時のみ）・お申し込み・ご発注・受注確定・担当決定・承諾書の署名
  - **今日の対応**（`daily`・TM介護情報基盤_今日の対応 AAQAGKG_gmg）: 毎朝9時の dailyFollowup
  - 変えていない: 点検・送信数上限の警報（PM→空なら CRM）、出荷指示、経理
  - 空欄なら CRM通知の投稿先（TM）へ回す。停止スイッチ false なら投稿しない
- 本番: Functions 8個（webhookLpInquiry, webhookMitsumori, acceptQuote, staffAcceptQuote, dailyFollowup, onCaseAssigned, onConsentSigned, testChatNotify）→ admin 版 `4d036c982a0b6568` → `appConfig/settings` に Secret `CHAT_WEBHOOK_URL_RECEPTION`・`CHAT_WEBHOOK_URL_TODAY`（kjk-tadakayo）の値を入れて読み戻しで一致
- 11/22 20:39 に2つのスペースへ試験投稿（Webhook へ直接）→ 読み取りで到着を確認。**関数経由のテスト送信と、設定画面のコントラスト走査は未確認**（ブラウザ画面でログインしていなかった）
- admin は #110（育成コースの担当トレーナー）を合わせた版から出した（当時 #110 は未マージで本番に出ていた。11/22 夜に #110→#111 の順で main に入った）
- 🏦 銀行CSV取込完了（送り主「お知らせ」）は CRM の Functions ではない（入金のスプレッドシートの Apps Script と見ている・未確認）。移すならそのスクリプトの Webhook を受付通知のものに差し替える
- TM への周知を 11/22 夜に次田さんの名前で投稿済み（`chat_write.py`・message `XMmNy8CX3nw`）
- 次: 11/23 9時の日次フォローアップが今日の対応に出るか確認

## 📝 2026-11-22 育成コースの一覧を広げた（PR #109・本番反映済み・読むだけ）

- `/learning` の下（トレーナー・管理者だけ）の一覧に、育成（STEP1〜5）→ 独り立ち → トレーナー → トレーナーコース・伴走支援の実施記録（単独・見守り付き・見学）・担当の案件（伴走支援実施済以降）・次にやること を並べた。絞り込み7つ・絞り込み中の人だけの CSV（列名固定・メールと次にやることを含む＝Claude が読んで DM の宛先と文面を作る）
- 判定は `learning-core.js` の `memberRows`・`MEMBER_FILTERS`・`memberCsv`（テスト `test-learning-core.mjs` 35件）。rules・Functions は変更なし。アプリから Chat は送らない
- 本番の件数（11/22 夕方）: 育成完了14（安藤・辻が当日 STEP5 済）・OJT待ち6・独り立ち23・トレーナー8・トレーナー候補6・伴走支援しているのに育成が未完了10
- プレビュー `members-1122` から admin へ昇格・本番3ファイルが手元と一致・ヘッダー合格・ログイン用の4ドメインそろっている
- 同日: 倉庫・閲覧のみの人を対象から外した（育成の記録・名簿があれば残す。`MEMBER_EXCLUDED_ROLES`・プレビュー `members-1122b` から昇格）。全員66（阿佐野・小谷が外れた）。藤田千晶はロールがスタッフのため「未開始」に残る
- 2026-11-22 次田さんがログインして本番の画面を確認済み。プレビューのドメインは認可ドメインに残っている（11/29 に失効・必要なら `scripts/auth-domains.mjs remove`）

## 📝 2026-11-19 出荷の一覧: 案件の事業所名とお届け先を両方見せる（`fix/ship-dest-display`・本番反映済み・表示のみ）

- 発端: 藤田さんの質問（オプス3件 #476〜#478／SH-2026-0265〜0267 が、出荷画面で同じ「居宅介護支援事業所オプス」に見える）。**データは正しかった**: 3件は1回の法人まとめ申込（同じ groupId・作成時刻も同じ）で、お客様が「1か所にまとめてお届け」を選んだため、1つの届け先が全件に入った（`functions/index.js` のまとめ申込・deliveryMode=single）。出荷の `officeName` は「お届け先の名前」で、案件の事業所名ではない
- 直し: 出荷の一覧（`admin/js/supply.js` の `shipOfficeCellHtml`・判定は `supply-rules.js` の `shipDestLabelOf`）。案件の事業所名とお届け先が違うときだけ、案件の事業所名を主にして「お届け先: ○○」を小さく添える。同じ（空白・全角空白の違いを除く）なら今までどおり。**出荷のデータは変えていない**。他の表（認定事業者の受注）は別のデータなので触っていない
- テスト: `test-supply-wiring.mjs`（30）・`test-all.sh` 普通60・エミュレータ13 すべて合格。確認用チャンネルで手元・確認用・本番のハッシュ三者一致（supply.js `cf596816…`・supply-rules.js `6b8e6ee2…`）。本番の配信ファイルの関数をオプス3件の実データで実行して期待どおり（SH-0266 → 主「訪問看護ステーションオプス」・届け先「居宅介護支援事業所オプス」）
- **未確認**: 実際の画面を目で見る確認（Chrome の拡張が夜間に接続できなかった）。次に画面を開いたとき `supply?so=SH-2026-0266` で確認する
- 藤田さんへは PM スペースに説明を送信済み（修正後の連絡はまだ）

## 📝 2026-11-19 データ自動削除（`feat/data-ttl`・本番反映済み「数えるだけ」・消すスイッチはオフ）／送信数の上限は本番反映済み

- **送信数の上限（§C19）は 2026-11-19 に本番反映済み**（PR #106・`sendQuotePdf`＋rules＋lp。同じ宛先30通/全体150通。`_rateLimit` は管理者だけ読め誰も書けない）。レビューの軽微な指摘2件は §C19 に「未対応」として記録
- **データ自動削除（§C20）**: `functions/data-purge.js`＋`purgeExpiredData`（毎日 03:30）。`appConfig/dataPurge.enabled` が true のときだけ消す（既定は数えるだけ）。署名済みの承諾書は何があっても消さない。テスト `test-data-purge-emu.mjs`（39）。独立レビューの重大1（署名との行き違い）は、消す直前に1件ずつ読み直す方式で対応済み。本番の消す予定は `leadTokens` 36件だけ
- **デプロイ済み**: `functions:purgeExpiredData`（2026-11-19・手動実行で `mode:count-only`・leadTokens 37件が対象・ほかは 0件・何も消していない）
- **次にやること**: 件数を次田さんに見せて `enabled:true` にする（消すのは次田さんの了承のあと）
- 承諾書 v1.3（`feat/consent-v1-3`・push 済み・テスト全件合格）は夜間か朝一番に本番反映（`acceptQuote`・`staffAcceptQuote` ほか＋admin hosting）

## 📝 2026-11-18 セキュリティ点検の修正 A2・A3・B1 を本番反映（`fix/security-a2-a3-b1`・PR 未作成→この変更とあわせてマージ）

- 総務省・NCO の不正アクセス対策の依頼（11/6）に合わせ、LP と CRM を点検。**重大なし・侵入の跡なし**。高3件のうち A2（見積書メールの踏み台）・A3（見積もり画面の XSS）と、B1（依存部品の緊急2・重要5）を修正して本番に反映済み。詳細は ENGINEERING_NOTES §C18、報告書は `06_介護情報基盤事業/docs/セキュリティ点検_LP_CRM_20261118.md`。
- 独立レビューで「宛先を案件のアドレスに固定」が継続リンクの経路を変えると分かり、「見積もりに保存したアドレス」に戻した。
- **次にやること**: ①A1（App Check の強制・6/7 に観察モードへ戻した理由の確認）②送信数の上限＋PDF のサーバー生成 ③B2〜B5 ④承諾書 v1.3 の本番反映（別ブランチ `feature/consent-phone-support-desk`・次田さんの指示待ち）。

## 📝 2026-11-15 呼び名の統一「接続サポート等経費（伴走支援費）」（ブランチ `fix/shienhi-naming`・未push・未デプロイ・画面と PDF は未目視）

- 事業所に出るもの（見積書・法人まとめの見積書・領収証の用途区分／但し書き／集計欄・助成金の申請手順書・承諾書・見積もりページ・LP・出荷の明細の品名）を「接続サポート等経費（伴走支援費）」に統一。手順書の入力欄は「介護情報基盤との接続サポート費用（伴走支援費）」。**社内の管理画面は「伴走支援費」のまま**。正本は `admin/js/support-fee-names.js`（詳細 ENGINEERING_NOTES.md §C17）
- 新しく作る出荷の品名は「接続サポート等経費（伴走支援費・補助対象N台）」。**保存済みの出荷の旧い品名（「伴走支援費（補助対象N台）」「伴走支援費」）は、請求書・領収証に出すとき新しい呼び名にそろえる（保存値は変えない）**。任意の金額の行（manual）・人が直した品名は触らない。判定は sku（品名では判定しない）
- テスト `scripts/test-support-fee-names.mjs`（29）。出すもの: Functions `acceptQuote`・`staffAcceptQuote`・`reviseQuote`・`resetPractice`・`nightlyPracticeReset` ＋ Hosting admin・lp（`order-consent-page.js?v=20261115c`）。rules 変更なし
- 描画の確認（ヘッドレス Chrome・変更前 origin/main と変更後）: 手順書6ページ・見積書（明細／簡易／値引きあり）を PNG に出し `/tmp/shienhi-guide-after/`（18枚）。手順書は全ページはみ出しなし・中身の高さは前後で同じ、見積書の合計欄は全行1行。**人の目視（実際の PDF・見積もりページ・請求書・領収証の画面）はまだ**。`scripts/quote-cover/build.mjs` の帯グラフの中だけ「伴走支援費」のまま

## 📝 2026-11-15 伴走支援FAQ を CRM マニュアルに載せた（ブランチ `feat/support-faq`・未push・未デプロイ・画面は未目視）

- `admin/manual.html` に章「よくある質問（伴走支援）」`ch-sfaq` を追加（「最近の注意」＋カテゴリ5つ＝証明書／ログイン／取り込み／申込／支援の進め方・計14件・各項目は開閉）。既存の目次・検索・印刷の仕組みに乗せただけ。末尾に正本の場所と更新日 2026-11-15
- **正本は Markdown 1本（`02_ケアプー事業/_共通/伴走支援FAQ/`）。CRM は写し。ケアプー記録と社内ポータルは写しを持たず、リンクだけにする**
- 載せなかった10件は回答が未確定（正本の「要確認」）。確定したら正本に足してから写す。個人名・事業所名・地名は一般化
- テスト `scripts/test-manual-support-faq.mjs`（6）。次田さんの判断待ち: 読者をスタッフ以外（事業所・CRM アカウントのないケアプー事業スタッフ）にも広げるか

## 🚀 2026-11-15 夜 追加反映（PR #101・#102・main `1596ec7`）— FAQ 章・呼び名の統一

- **PR #101（本番済み）**: CRM のマニュアル `admin/manual.html` に章「よくある質問（伴走支援）」（FAQ14件＋最近の注意＝証明書エラー）。正本は `02_ケアプー事業/_共通/伴走支援FAQ/`（ここは写し）。回答が未確定の10件は載せていない。読者はスタッフ（ログイン必須）。事業所にも広げるかは次田さんの決定待ち
- **PR #102（本番済み）**: 事業所向けの呼び名を「接続サポート等経費（伴走支援費）」に統一（請求書・領収証・見積書・申請手順書・承諾書・事業所向けメール・見積もりページ・LP。社内の管理画面は「伴走支援費」のまま）。正本 `admin/js/support-fee-names.js`（写し `functions/support-fee-names.js`）。旧い品名の出荷は**表示のときだけ**新しい呼び名にそろえる（保存値は変えない）。Functions `acceptQuote`・`staffAcceptQuote`・`reviseQuote`・`resetPractice`・`nightlyPracticeReset`＋Hosting admin・lp。本番照合: admin 174 ファイル・LP の `index.html`・`mitsumori.html`・`js/order-consent-page.js` 一致。独立レビューで高なし（中2・低2を修正）。手順書・見積書は描画画像で確認（`/tmp/shienhi-guide-after/` ※再起動で消える）。**請求書・領収証・見積もりページの実機の目視はまだ**
- 次田さんの決定待ち（変わらず）: 根本さんへの返信（Gmail に下書き作成済み・未送信）／未着手5件の担当（案は `06_介護情報基盤事業/docs/`）／利用規約の改定案（検討中）／PM の決定（11/19 の週）後の CRM 改修（標準額の自動計算・領収証と申請額の見直し・各パターンの考え方の文書）と福音会様3件

## 🚀 2026-11-15 の本番反映（PR #98・#99・main `8184502`）— CSP 強制・倉庫の発送完了・承諾書の値引き行

- **CSP を強制に切り替え済み（PR #98・11/15）**: `firebase.json`（admin）のヘッダー名を `Content-Security-Policy-Report-Only` → `Content-Security-Policy` にしただけ（許可先は不変）。根拠: ログイン後の主要25画面の**読み込み通信を全部取り出して許可先と照合**＋案件詳細8タブ・動画再生・マーメイド図で違反0件。強制後も実機で 案件一覧392件・PDF作成（html2pdf をメモリ上で作成）・動画再生・マーメイド4図が違反0件。⚠ **コンソールの `[Report Only]` 目視は検知できない**（わざと起こした違反が出なかった）。検知は「読み込みの `performance.getEntriesByType('resource')` を CSP と照合」または「`securitypolicyviolation` を**ページの読み込み前に**仕込む」で行う（陽性対照を必ず置く）。戻すときは Hosting のロールバック
- **PR #99（本番済み）**: ①倉庫の発送完了（`warehouseComplete`）が受注の状態を見る（受付済・受注確定のときだけ出荷済。キャンセル済みなら受注は変えず出荷に `partnerOrderNote`＋画面に⚠＋請求済にする／請求書の印刷・メールで確認ダイアログ）②公開ページの承諾書に PM 値引きの行（値引きがあるときだけ・無い承諾書は1文字も変わらない＝固定値の照合）③値引きの低指摘（下限割れの対応記録／修正中に値引きが変わったら保存を止める）。Functions `warehouseShip`・`warehouseHandover`＋Hosting admin・lp。`?v=20261115b`。画面は未目視
- **新メンバー受け入れスキル `tadakayo-welcome`（11/14）**: 「ウェルカムメッセージ」で ①CRM に練習生（trainee）を新規登録 ②TM（`AAQAsxvbafY`）にウェルカム投稿（次田さんの OK のあと）。個人の事情を足さないプレーン文面。神毛 なおみ（なっこ）さん（naomi-koge@）を 11/14 に登録・投稿済み（TM に入っているかは未確認）
- **未着手5件の担当割り振り案**: `06_介護情報基盤事業/docs/A未着手5件_担当割り振り案_20261115.md`（**案・未決定**。次田さんの決定待ち）
- **残り（次田さんの判断・作業待ち）**: 根本さん（けあプランみちひらき）への返信案の確認と送信（`06_介護情報基盤事業/outbox/`）／伴走支援FAQの正本の置き場（推奨: Markdown 1本＋CRM マニュアルに節）／利用規約の改定案（検討中）／値引きの画面と承諾書の値引き行・出荷の⚠の目視／**PM の決定（11/19 の週）後に CRM 改修**（標準額の自動計算・呼び名の統一・領収証と申請額の見直し・各パターンの考え方の文書）／福音会様3件の ¥20,500 は PM 決定まで保留
- **まだ残る小さな限界（低）**: `reviseQuote` と `setQuoteDiscount` が同時に走ると生きている版が2つになりうる（前からの作り）／一部の出荷は発送済まで値引きを入れられない（まれ）／ルールを変えていないので編集者が開発ツールから値引き行を直接書ける

## 🚀 2026-11-13 夜〜11/14 の本番反映（PR #94・#95・main `101c2a3`）と次にやること

- **#94（小さな残り）本番済み**: 受注一覧でキャンセル済み・出荷済みに「出荷へ」を出さない（入口でも止める）／「発送済にする」は受付済・受注確定のときだけ／案件詳細の「次にやること」を発送の段に合わせる／`.modal-btn` 44px（admin に対象なし・見積もりページは 11/13 に直し済み）
- **#95（伴走支援費の PM 値引き）本番済み**: Functions 8本を名指しで反映（`setQuoteDiscount`・`setShipmentDiscount` 新規／`reviseQuote`・`staffAcceptQuote`・`acceptQuote`・`sendQuotePdf`・`resendQuoteMail`・`saveQuotePdf` 更新）＋ Hosting admin・lp。rules は変更なし。統合後の main で全体テスト 普通 57・エミュレータ 10 合格。本番照合: admin 173 ファイル・`mitsumori.html` 一致
- ⚠️ **値引きの画面は誰も目視していない**。管理者ログインで見積もりカードの「値引きを入れる」（理由必須・¥15,000 を下回ると承知チェック・見積書PDFの値引き行）を確認すること。実際に値引きを使うのは PM の決定（11/19 の週）のあとでよい。次田さんの判断（11/13）: 8件の設計判断は推奨どおり（PM＝管理者／任意の金額行を標準額より下げるのも管理者のみ・理由必須／台数・区分を変えたら値引きは外れる／値下げでも承諾書の取り直し／請求済の前まで／下限は見積もり・出荷ごと／行の名前は「接続サポート等経費（伴走支援費）の値引き」／0円まで可）
- **値引きの残る限界（低・次の改修）**: 出荷の編集で標準額が変わり下限を割ったとき対応記録に残らない／出荷の修正を開いている間に管理者が値引きを変えると記録が食い違い出荷が直せなくなることがある／`reviseQuote` と同時に押すと生きている版が2つになりうる（前からの作り）／一部の出荷（見積もり付きで案件が指していない下書き・料金改定前の見積もり）は発送済まで値引きを入れられない／ルールを変えていないので編集者が開発ツールから値引き行を直接書ける／**公開ページの承諾書に値引きの行が出ない**（合計は値引き後・「うち伴走支援費」が標準額のまま。直すなら lp の出し直し＝次田さんの指示待ち）
- **倉庫の発送完了（`warehouseComplete`）が受注の状態を見ない**（キャンセル済み受注が「出荷済」に戻る）。直すには Functions・練習の代役・`test-record-gaps` の3か所を一緒に。次の改修で
- **タダカヨ統括からの受け取り（11/13）への対応状況**: 意向確認の返信（A 21事業所）を CRM と突き合わせ → **未着手5件**（ゴールデンゲート #186 沖縄県読谷村／ピー・オー・エル #183 栃木県佐野市／いきいきケアサポート #5／ケアプランニングはうすか #54／コレカラ #84。後ろの3件は住所未登録＝市外局番からの推測のみ。担当は未割り振り＝**蜂須賀さん・藤田さんの対応エリアを次田さんに聞いてから案を作る**）。ほか確認が要るもの: 支援センターケイ（11/9 実施の記録なし）・アークメディカル（#65・#400・#401 日程記録なし）・清珠会（#255・#407）・北海道友愛福祉会（16事業所の案件化）・重複案件（日々爽快 #4・ネイバーズかわさき #52・伏見 #10）。表の全文は scratchpad の `A21_突き合わせ.md`（セッション固有なので必要なら作り直す）
- **根本さん（けあプランみちひらき）への返信案**を `06_介護情報基盤事業/outbox/20261113_根本様_けあプランみちひらき_返信案.md` に作成（**未送信**。次田さんの確認待ち。要確認: 導入後のつまずき相談をどこまで無償で受けるか）
- **伴走支援FAQの正本の置き場**（ケアプー事業 10/31 の依頼）: 推奨＝Markdown 1本を正本（`02_ケアプー事業/_共通/伴走支援FAQ/`）・最初の置き場は CRM マニュアル（`admin/manual.html`）に FAQ 節・ケアプー記録と社内ポータルはリンクのみ。**次田さんの決定待ち**: 読者はスタッフのみか事業所にも出すか／CRM アカウントのないケアプー事業スタッフにも見せるか
- **別セッションで進行中**: 沖縄市資料の19日向けブラッシュアップ＋「マイナンバーカードログインの利用者と4情報で確認する場合、4情報は毎回登録が要るか」の確認
- **利用規約の改定案は次田さんが検討中**（11/13 次田さん）。こちらからは進めない
- **次の作業**: ①（済 11/15）CSP を強制に ②A 未着手5件の担当割り振り（案は docs/ にあり・決定待ち） ③PM の決定後に CRM 改修（標準額の自動計算・呼び名の統一・領収証と申請額の見直し・各パターンの考え方の文書）④福音会様3件（#473・#88・#474）の ¥20,500 は PM 決定まで保留

## 2026-11-13 伴走支援費の PM 値引き（PR #95・本番反映済み。以下は実装時の記録）

- **何か**: 接続サポート等経費（伴走支援費）に、管理者の判断で値引きを入れられるようにした。標準額（`computeAmounts`）は変えず、値引きは別の行（sku "discount"・`pm:true`）であとから引く。理由必須・誰がいつを記録・値引き後が ¥15,000 を下回るときは画面で承知のチェック（サーバーは止めず `belowFloor`）。詳細は ENGINEERING_NOTES.md §C15
- **入れる場所**: 案件詳細の見積もりカード「値引きを入れる」（新しい版を作る・下書きの出荷も作り直す）／供給管理の出荷の修正モーダルの値引きの欄（請求済の前まで）。どちらも管理者だけ
- **出すもの（PM の決定後）**: Functions `setQuoteDiscount`・`setShipmentDiscount`（新規）＋動きが変わる `reviseQuote`・`staffAcceptQuote`・`acceptQuote`・`sendQuotePdf`・`resendQuoteMail`・`saveQuotePdf`（`--only "functions:a,functions:b,…"` で名指し）→ hosting **admin のみ**。firestore.rules・公開ページ（lp）・estimate-pricing.js は変えていない
- **限界**: ルールは変えていないので、ブラウザの開発ツールから出荷の明細を直接書くことは止められない／公開ページ（見積もりページ・承諾書のページ）は値引きの行を出さない（合計は値引き後）／出荷だけに入れた値引きは案件の合計に反映しない
- テスト: `test-pm-discount.mjs`（16）・`test-pm-discount-emu.mjs`（エミュレータ）ほか既存7本に追記。`bash scripts/test-all.sh` で確認。**画面は未目視**
- 福音会様3件（#473・#88・#474）は PM の決定（11/19 の週）までそのまま保留

## 2026-11-13 夕方のまとめ（PR #88〜#92 本番反映済み・main `8a763f5`）

| PR | 中身 | 本番に出したもの |
|---|---|---|
| #88 | 旧電話番号 → 050-8894-9502（サポートデスク）への差し替え | 管理画面・公開ページ＋関数 `warehouseList` |
| #89 | 小さな指摘9件（見積もりページの折り返し・ボタン44px・送料0円の確認・受注確認の古さの判定・`orderedVia` など） | 管理画面・公開ページ＋関数 `acceptQuote`・`staffAcceptQuote`・`reviseQuote` |
| #90 | **点検9**: 出荷キャンセルのとき、受注の戻し先を「その都度、人が選ぶ」（初期値なし・必須。受注に `lastShipCancel`・`shipCancelLog`） | 管理画面 |
| #91 | 案件詳細の出荷タブに発送の段（受付・入荷待ち・発送不可・確認待ち・発送準備）を表示（表示だけ） | 管理画面 |
| #92 | トレーナー名簿の取り消し（D）＋バッジ・評価の保存をルールでも名簿で確かめる（E） | 関数 `trainerRevoke`＋`firestore.rules`（ruleset `104222bd`・戻すなら直前の `70ff2f91`）＋管理画面 |

- ⚠️ **`firestore.rules` の反映は `--only firestore:rules` では入らない**（2DB構成。`Deploy complete` と出ても何も反映されない）。一時フォルダに `firestore.rules` と `{"firestore":{"rules":"firestore.rules"}}` だけの `firebase.json` を置いて出す。出したあと本番のルールを API で読み直して手元と照合すること（11/13 に踏んだ）
- 本番の名簿 `appConfig/supportTrainers` は **8人**（蜂須賀・藤田博之・次田・石田祐樹・島田・島袋・齋藤・前田）。全員有効・管理者かスタッフ＝ルールの条件を満たす
- **11番（領収証と請求書の1〜2円のずれ）は直さない**で確定（次田さん 11/13）。本番の領収証52件は事業所向けで差0件。認定事業者向けの領収証が出るようになったら注意表示を検討
- **接続サポート等経費（伴走支援費）の決め方**は PM に提案済み（11/19 の週に決定）。標準額＝上限−機器代・PM 判断で値引き可・CRM 改修が必要。資料は Google ドキュメント `1HV1y0oX5juy3kb5Ntb742ZyiBy9GpeO4bP6k9Rx2ouI`。**事業所向け文書の呼び名は「接続サポート等経費（伴走支援費）」**（ブランドポリシー）。福音会様3件（#473・#88・#474）は PM の決定まで ¥20,500 の承認・請求書発行を保留
- **助成金のルール（次田さん確認）**: 接続サポートのみの申請も可／上限はサービス種類ごと／領収書は事業所本人のものでないと使えない。国保中央会への問い合わせはしない
- **残り（次）**: CSP を強制に（11/26 ごろ・記録を見てから）／点検9の別問題2件（受注一覧でキャンセル済みの受注にも「出荷へ」が出る・「発送済にする」が受注の状態を見ない。認定事業者の受注が本番0件のため実害なし）／見積もりページ以外の `.modal-btn` が41px／印刷画面の他の帳票はブラウザメニュー印刷だと確認を通らない／案件詳細の「次にやること」の文言が「倉庫の発送待ち」のまま／CRM 改修（接続サポート費用の標準額・PM 値引き・呼び名の統一）は PM の決定後に設計書から

## 2026-11-13 トレーナー名簿の取り消し（#74 L9）とバッジ・評価のサーバー側の確認（PR #92・本番反映済み）

- **D（名簿から取り消せない）**: `/badges` のトレーナー条件の表の下に「名簿に残っている、トレーナーとして動けない人」（利用者一覧にいない＝削除／無効／ロールが閲覧のみ・練習生・倉庫）を出し、管理者に「名簿から取り消す」（理由必須）を出す。`trainerRevoke` は利用者一覧にいない人も名簿にいれば取り消せる（名前は合格の記録から）。**自動では外さない**。合格・評価・バッジの記録は消さず「取り消し」を足す。最後の1人の判定は「名簿にいて利用者一覧で有効に動ける人」で数える（レビュー中1。動けない人は、名簿が空にならなければ取り消せる＝空にすると初期4名の照合に戻るため）
- **E（サーバーで名簿を見ていない）**: `firestore.rules` の `supportBadges` の追加と `supportEvaluations` の作成・上書きを `isSupportTrainer()` に（名簿の文書があればそのメール、無い／空なら初期4名を氏名で照合＝画面と同じ。氏名から消す空白は JS の `\s`＋全角空白と同じ集合を書き並べた＝レビュー低1）。バッジの `grantedById` は自分のメールだけ。既存の記録・読み取り・管理者の訂正削除は変えない
- **デプロイが要るもの**: Functions `trainerRevoke` のみ（名指し）→ `firestore.rules`（(default) だけ。practice は変えていない）→ hosting admin（`badges.html`・`js/trainer-badges.js`・`js/trainer-rules.js`・`js/practice-stubs-trainer.js`）
- ⚠️ ルールを出したあとは、名簿にいない管理者は評価の保存・バッジの付与ができない（画面も前からそう）。本番の名簿の文書がまだ無ければ初期4名の氏名で照合する
- テスト: `test-trainer-rules.mjs`（+5）・`test-trainer-emu.mjs`（+16）・`test-rules-catchall.mjs`（バッジ・評価の節を差し替え +21）。`bash scripts/test-all.sh` 普通 55/55・エミュレータ 9/9 合格

## 🚀 2026-11-12 午前〜午後の本番反映の記録（PR #84〜#86・main 2bcfa23）

| PR | 中身 | 本番に出したもの |
|---|---|---|
| #84 | 見積もりページ: まとめ発注の完了表示に事業所名、一部だけ申し込み済みのときの案内、言い回しを事業所向けに | 公開ページ（`order-consent-page.js?v=20261115`） |
| #85 | **事業所向けの出荷は送料を請求しない**（次田さん 11/12「タダカヨからの発送は送料取らない」）。配送方法を選んでも0円・名目「…（送料は当法人負担）」／手で入れたら保存前に確認／事業所向け→認定事業者向けの種別変更で案内／「請求済にする」・請求書の印刷・メール送付で確認。判定は `admin/js/ship-fee-rules.js`、テスト `scripts/test-ship-fee.mjs`（11件）。認定事業者向けは今までどおり | 管理画面 |

- 10:12 実測: 管理画面 138 ファイルが main と一致／公開ページ一致／普通のテスト 52/52
- **済（11/12 午後）**: ①長福会様の出荷6件（SH-2026-0247〜0252）の送料 ¥745（税抜）を0円に直した（次田さん「０円にして良い」）。請求額は見積もりどおり ¥64,000×4・¥55,000×2＝合計 ¥366,000。出荷の記録に `feeFixedAt`・`feeFixedNote`（直す前の値）を残した。TM_介護情報基盤普及推進室で担当の村松さんに連絡済み ②SH-2026-0001 の過入金 ¥93 は、PayPay銀行の明細（共有ドライブ「介護情報基盤 入金消込台帳」の CSV原本）で **2026-08-01 に返金済み**と確認。CRM の返金の欄に記録した（次田さん「してください」）。入金の純額 ¥88,919＝請求額・残額0
- **次田さんご自身の作業（急ぎではない）**: PM への改定案の提出（下の行）／見積もりページを本物のスマホで見る／研修動画の「バッジ」が「バッチ」に聞こえないか（進め方 2:10〜2:15・見守り方 1:20〜1:31）
- **次のセッションでやること**: 下の「残っている小さな指摘」と、朝の節の「残っている小さな指摘」①〜⑧をまとめて1本の PR に／確認用の版（Preview チャンネル）の片付け
- **CSP**: 管理画面はいま「報告のみ」。11/26 ごろに記録を見て強制に切り替える予定（次田さんに伝達済み）
- **利用規約と承諾書の改定案**は PM 提出用にまとめ済み（`06_介護情報基盤事業/docs/PM提出_利用規約と承諾書の改定案_20261112.md`。提出は次田さん）
- 残っている小さな指摘（後日）: 390 幅で長い半角英数字が完了表示の枠からはみ出す／印刷の確認は Ctrl+P では出ない／既存の送料あり出荷で台数を変えると確認なしで0円になる

## 🚀 2026-11-12 朝の本番反映の記録（PR #79〜#82・main 8528dca）— **承諾書で発注のスイッチはオン**

次田さんの朝の決定（①スイッチを入れる ②出荷キャンセル後は見積もりの送付と確認に戻す ③領収証を正しく ④試験の案件はクリーンに）を受けて実施。どれも 実装 → 独立レビュー（Claude の別エージェント）→ 実測 → 本番 の順。

| PR | 中身 | 本番に出したもの |
|---|---|---|
| #79 | 事業所向け領収証の送料を税込に直す（請求書と同じ丸め）。発行済み49件は送料0円のみ＝影響なし | 管理画面（08:33） |
| #80 | スイッチ前の修正（紙で受けて確認メールを送らないとき Chat に「手で受注確認の連絡を」ほか） | 関数 staffAcceptQuote・acceptQuote（08:35）／管理画面・公開ページ（08:37） |
| #81 | 出荷を全部キャンセルしたら、案件を 2（確認中）・見積もりを発行中に戻す（発送・請求・入金の記録が無く、案件が 3・5・6 のときだけ。ほかは注意を出すだけ） | 管理画面（08:46）。関数・ルールの変更なし |
| #82 | 見積もりページ: エラーの文がボタンの帯に隠れる件ほか4点 | 公開ページ（08:56） |

- **スイッチ**: `appConfig/settings.orderByConsent = true`・`orderByConsentFrom = "2026-11-12"`（08:56）。切るときは同じ項目を false に（管理画面の見積もりの設定からも切り替えられる）
- **試験の案件 #462**（未明の事故で入ったもの）は関連8件ごと削除済み。番号（#462・EST-2026-0281・SH-2026-0257）は欠番
- **残っている小さな指摘（後日）**: ①`orderConsentStaleReason` が消えず、あとで文言が誤ることがある ②戻した案件に `orderedVia` が残り「Web申込済」の絞り込みにも出る ③まとめ見積もりで1事業所だけ戻したあと、Web からまとめて送り直すと全体が拒否される（未確認）④`test-ship-cancel-emu` は Admin SDK で書くためルールを通っていない ⑤紙の道でメールアドレスが無いとき Chat の理由の文がずれる ⑥認定事業者向けの領収証は請求書と最大1円ずれる（前から）⑦スイッチがオフのときの申込ボタンの高さ 41px ⑧`mitsumori.html` 887行目の「左のフォームに」
- **未決（次田さん）**: 利用規約への機器販売の追記と専門家の確認（**11/13 改定案の PDF を作成**: `06_介護情報基盤事業/docs/PM提出_利用規約_改定案_変更点つき_20261113.pdf`・清書も同じ場所。PM 提出は次田さん）／SH-2026-0001 の送料の税／CSP を強制にする時期
  - **11/13 決着（蒸し返さない）**: ①送料を助成の対象外とする根拠 → **不要**（事業所への最初の発送は送料0円。送料を請求したのは認定事業者向けなどの3件だけ〔SH-2026-0001・0002・0004〕。発送後キャンセルの返送料は事業所が配送業者に直接払う）②SH-2026-0123 → 二重登録のキャンセル。RCPT-2026-0123 は 11/12 に欠番の印済み（正は SH-2026-0121／RCPT-2026-0121・#198 デイフィット ラクティ足利）③**点検9（認定事業者の受注を出荷にしたあと、その出荷をキャンセルしたときの受注の戻し先）→「その都度、人が選ぶ」**（キャンセルの画面で選ばせる）。本番にこの形の受注はまだ0件。**実装済み（PR #90・11/13 本番）**
  - **11/13 決定**: 対外的に出す電話番号は **050-8894-9502**。名前を書くときは「**NPO法人タダカヨ 介護情報基盤伴走支援サポートデスク**」（ケアプーの名前は出さない）。旧番号 050-6872-9884 は不通（11/12 トラスト様からの連絡で判明）。コード・設定の差し替えはブランチ `fix/support-desk-tel`
- **エミュレータのポート**: 既定の 8080 が他の処理で埋まっていることがある。別ポートの設定を作って `--config` で渡す

## 🚀 2026-11-12 未明の本番反映の記録（PR #65〜#77・main 6668301）— **下の各節の「未マージ」「未デプロイ」はこの記録が正**

次田さんの指示（11/12「最後まで目視チェックも含めて実施」「残っている改善も全て」）で、司令塔のセッションが実装（別エージェント）→ 独立レビュー（Claude の別エージェント）→ 実測 → 本番 → 練習モードでの目視、の順に反映した。

| PR | 中身 | 本番に出したもの |
|---|---|---|
| #66 | 申請タブ「申請で入れる値」 | 管理画面 |
| #67 | 研修動画の入口を共有ドライブへ | 管理画面 |
| #68 | ボタンの説明の吹き出し（案件詳細） | 管理画面 |
| #70 | 管理画面のセキュリティヘッダー（CSP は Report-Only） | 管理画面（firebase.json） |
| #65 | ログイン失敗の日本語案内・毎朝8時の承認済みドメイン点検 | 管理画面＋関数 `dailyAuthDomainCheck`（新規）＋ fn-batch-sa に roles/firebaseauth.viewer |
| #71 | 助成金申請の手順の文字拡大（1ページ目は「もくじ」の箱を外し、金額の表だけ元の大きさ） | 管理画面 |
| #69・#72 | 承諾書のサイン＝発注（第1段＝紙の道と管理画面／第2段＝Web の見積もりページ）。**スイッチ `appConfig/settings.orderByConsent` は未設定（オフ）＝今までどおりの動き** | 管理画面・公開ページ（lp）＋関数 `acceptQuote`・`webhookMitsumori`・`staffAcceptQuote`・`staffCreateQuote`・`reviseQuote`・`onConsentSigned` |
| #73 | メールは送れたのに記録だけ失敗したときの扱い（`recordError`・`sentAt`） | 管理画面 → 関数 `sendCaseEmail` の順 |
| #75 | 進み具合の帯（案件一覧・案件詳細）。関数側の `statusChangedAt` は #72 に同梱 | 管理画面 |
| #74 | トレーナー認定（条件・登壇・合格・特別裁量・取り消し・トレーナーコース）。ルール変更なし | 関数 `trainerSaveCriteria`・`trainerRecordTalk`・`trainerCourseSubmit`・`trainerCertify`・`trainerRevoke` → 管理画面 |
| #77 | 育成の動画3本を新しい版に（Storage `training/`。旧版は `training/_backup_20261112/`） | Storage＋管理画面 |
| #76 | 発送の5段（依頼→受付→確認→発送準備→完了）。**新しい流れは `shipFlow: 2` の付いた出荷（本番に出したあとに依頼したもの）だけ。既存の依頼済は「発送準備」に入り、今までどおり発送済にできる** | 関数 `warehouseAccept`・`shipStepDone`（新規）・`notifyShipment`・`warehouseList`・`warehouseShip`・`warehouseHandover` → 管理画面 |

- **最終の実測（04:15）**: 管理画面 136 ファイル・公開ページ 9 ファイルが main と一致。関数 42 本すべて ACTIVE。承認済みドメインは正常時の4件だけ。Firestore のルール・入金消込のロジックは変えていない
- **管理画面の版**: `c6705140a6def46c`（戻すときは Hosting のリリース履歴から。関数は `git checkout <前の main>` して名指しで出し直す）
- **スイッチを入れる前にやること**（次田さんの判断）: 利用規約に機器の販売を足す／紙で受けたときの受注確認の連絡の運用／本番でオンにした画面の確認
- **事故（03:19）**: 第2段の画面の自動試験が、通信の差し替えの指定ミスで本番の `webhookMitsumori`・`acceptQuote` に届き、試験の申込が1件入った（案件 #462・EST-2026-0281・SH-2026-0257）。案件は対象外（テスト送信）、出荷の下書きは取り消し済み。**再発防止: ブラウザの試験は最初に全通信を止め、許可した先だけ通す。本番の関数・Firestore へは試験から出さない**
- **残っていること**: CSP を強制に切り替える（手順は下の #70 の節）。（名簿の取り消し・バッジの保存・発送の段・点検9は 11/13 に完了＝上の夕方のまとめ）
- 詳しい経過と目視確認の記録: `06_介護情報基盤事業/docs/夜間作業_進行表_20261112.md`

## 2026-11-12 育成の動画3本を新しい版に差し替える準備（ブランチ `chore/learn-videos-1112`・未マージ・**Storage 未アップロード**・本番未反映）

- 相談先の文言（「まず担当のトレーナー、つながらなければ TM_介護情報基盤普及推進室」）を直した版: 約束 v1.2（4分11秒）／進め方 v1.1（2分31秒）／見守り方 v1.1（1分59秒）。
- `scripts/sync-training-videos.py`: `learn-pledge` を v1.2 の mp4・srt に。`learn-course`・`learn-trainer` は `out.mp4` をやめ、版の付いた完成品（`伴走支援_育成コースの進め方_新人向け_v1.1.mp4`・`伴走支援_新人の見守り方_トレーナー向け_v1.1.mp4`）を指す（out.mp4 は作り直しで中身が変わるため。11/12 時点で shasum は一致）。2本は字幕が焼き込み（フレームで確認）なので vtt は None のまま。
- ⚠ 約束フォルダの `out.mp4` は v1.2 と中身が違う（平均音量 -21.9dB。v1.2 は -19.7dB に調整済みの完成品）。約束は今まで通り版付きファイルを使う。
- `admin/js/video-catalog.js`: L-B・L-0・L-T の version・duration・updated（2026-11-12）。説明文に相談先の言い方は無いので触っていない。
- 検品: 3本とも 1920x1080・h264・aac 48kHz 2ch。音量は旧版と同じ（約束 -19.7dB／進め方・見守り方 -21.5dB）。約束のシーン06・進め方の最後・見守り方のシーン10 の静止画で文字切れなし・相談先の文言どおり。
- dry-run（`--only pledge course trainer --dry-run`）で3本とも正本を読めることを確認。`bash scripts/test-all.sh --no-emu` 47/47 合格。
- 残り（司令塔）: 今の Storage の3本を `training/_backup_20261112/` へ退避 → `sync-training-videos.py --only pledge course trainer` → admin の Hosting に video-catalog.js を出す。

## 2026-11-12 承諾書のサイン＝発注 第2段・Web の道（ブランチ `feat/order-by-consent-2`・PR #72・向き先は main・未マージ・本番未反映・**スイッチはオフ**。第1段 #69 は main に入り本番反映済み）

- 仕様の正本は `ENGINEERING_NOTES.md` §C12.2。スイッチ `appConfig/settings.orderByConsent` がオンのときだけ変わる（オフのときは Functions の書き込み・応答と画面が今と同じ。エミュレータで main の functions と突き合わせ済み）
- やったこと: 見積もりページの申込の画面に、発注の内容（サーバーが焼き込む形）と承諾書 v1.2 の全文・氏名・同意を組み込み（`mitsumori.html`・`js/order-consent-page.js`）／`webhookMitsumori` の応答でスイッチと条文を渡す／`acceptQuote` → `acceptQuoteByConsent`（同意と版の確認・承諾書と受注確定を1つのトランザクション・まとめも1件）／確認メールに承諾書のアドレス（紙の道も）／承諾書を開くページで `kind:"order"` を読むだけで表示（焼き込んだ見積もりの表・Web と紙の署名の情報）
- **第1段と第2段がそろうまで本番のスイッチは入れない**（第1段の注意のまま）。入れる前に hosting lp（`mitsumori.html`・`js/order-consent-page.js`）と admin（`consent.html` ほか）、Functions（`acceptQuote`・`webhookMitsumori`・`staffAcceptQuote` ＋第1段の分）を出しておく
- **Web の道は練習モードでは試せない**（公開ページは本番の Functions にだけつながる）。確認は確認用の版（下）で画面を見るところまで。送信は本番に入るので、スイッチがオフの本番では従来の申込になる
- 判断したこと: ①確認メールはスイッチがオンで承諾書があるとき件名を「ご発注を承りました」にした（v1.2 §6「受注確認のご連絡で契約成立」に合わせた）。紙の道で確認メールを送らないと、§6 の「受注確認のご連絡」が出ないことになる点は運用で要確認 ②「台数や機種は日程調整のときに変えられます」はオンのとき「変える場合は変更後の見積書であらためて承諾書」に替えた ③条文の写しは公開ページに置かず、サーバーの正本を応答で渡した（一致テストの代わりに、写しが無いこと・全文が出ることをテスト）④同意の印 `consent:{agreed, version}` の版がサーバーの版と違えば拒否
- ⚠️ 2026-11-12 03:19 JST、画面確認の試験の通信の差し替えが当たらず、**本番に試験の申込が1件入った**（案件 #462・EST-2026-0281・出荷 SH-2026-0257）。司令塔が #462 を対象外・出荷の下書きを取り消し済み。Chat への連絡は次田さんが判断。再発防止: ブラウザの試験は最初に全通信を受けて手元以外を止める
- 確認用の版（公開ページ lp）: `https://kjk-tadakayo--order2-1112-qq0e6f1c.web.app/mitsumori`（11/19 03:25 JST まで）。⚠️ この版も**本番の Functions につながる**ので、送信すると本番の見積もり・申込になる。本番のスイッチはオフなので、見た目は今と同じ（承諾書の画面は出ない）。承諾書の画面は手元で通信を差し替えた試験（スマホ幅）で確認した
- **独立レビュー後の直し（2026-11-12・同じ枝）**: ①中-1 受け付けたあとの「承諾書への同意」の文言は、サーバーが返した承諾書のアドレスの有無で決める。オフの道で `consent` が付いた申込（ページを開いたあとで設定が切れた）は 409「設定が変わりました。ページを読み込み直して」②低-1 処理中のボタンも、処理が終わったら文言を切り替える ③低-2 署名者名の制御文字・改行を空白に（Web・紙・練習の代役・画面）④気づき-1 オンのとき受注確認のメールを出せなかったら（送信失敗・宛先なし）Chat に「案件 #…（見積番号）」だけで知らせる ⑤進み具合の帯の2項目（`statusChangedAt`・`statusChangedTo`）を Functions でも書く（見積もり作成の 1→2〔`webhookMitsumori`・`staffCreateQuote`〕、受注の →3〔Web・紙・承諾書の道の共通の書き込み〕。状態が変わるときだけ。練習の代役も）
- main との突き合わせ（スイッチがオフ・エミュレータ）: 差は進み具合の2項目だけ（ほかの書き込み・応答は一致）
- 未了: 確認用の版での次田さんの画面確認・マージ・本番反映（Functions `acceptQuote`・`webhookMitsumori`・`staffAcceptQuote`・`staffCreateQuote`、hosting lp・admin）

## 2026-11-12 トレーナー認定（条件のチェック・合格・特別裁量・取り消し・トレーナーコース）（ブランチ `feat/trainer-certification`・未マージ・本番未反映）

- 計画と決定: `06_介護情報基盤事業/docs/トレーナーコース_計画_20261110.md` §7（ト1〜ト8・蒸し返さない）。仕様の正本は ENGINEERING_NOTES §C12
- 作ったもの: `/badges` に「トレーナー条件とトレーナー合格」（条件・メンバーごとの 伴走支援 n/10・登壇 n回・コース・判定／登壇の記録／合格・特別裁量・取り消し／合格の記録）、新しい画面 `/trainer-course`（動画の視聴の記録・確認テスト6問・自分の条件）、サイドバーに「トレーナーコース」（練習生には出さない）
- **ルールは変えていない**。置き場は `appConfig/trainerCriteria` と `appConfig/trainerProgram/{talks|certs|course}`（2段目より下は catch-all で「登録スタッフは読める・誰も書けない」）。書き込みはすべて Callable（`functions/trainer.js`）
- **デプロイが要る関数（5本）**: `trainerSaveCriteria`・`trainerRecordTalk`・`trainerCourseSubmit`・`trainerCertify`・`trainerRevoke`。Functions を先に、そのあと hosting（admin）
- 本番の名簿（`appConfig/supportTrainers`）はまだ作られていない（初期4名を氏名で照合のまま）。最初の合格のときに「初期4名＋合格者」で作られる。条件の文書も無い＝既定値（10件・1回・かつ・コース必須）で動く
- 練習モード: 代役 `admin/js/practice-stubs-trainer.js`（練習DBの同じ置き場に書く。本番の名簿は変わらない）
- テスト: `test-trainer-rules.mjs`・`test-trainer-emu.mjs`（test-all の2段目に追加）・`test-rules-appconfig.mjs` に確認を追加
- 気づいたこと: Google ドライブ上の `functions/node_modules` をエミュレーターのテストで使うと、ファイルの読み込みが ETIMEDOUT で落ちる／止まることがある（Drive の遅延読み込み）。scratchpad で `npm ci` したものを `FUNCTIONS_NODE_MODULES` に渡すと安定する
- 未了: 次田さんの画面確認 → マージ → Functions 5本のデプロイ → hosting。確認用の版の承認済みドメインは使い終わったら外す

## 2026-11-12 メール送信後の記録の失敗をサーバーから知らせる（点検4 の根本対応・ブランチ `fix/send-mail-record-error`・未マージ・本番未反映）

- **`sendCaseEmail`**（要デプロイ）: 送信の進め方を `functions/case-mail.js`（`runCaseMail`・firebase に依存しない）に出した。**Gmail で送れたあとの失敗は投げず** `{ ok:true, sent:true, id, sentAt, recordError }` を返す（`recordError`＝対応記録 `activities` の `gmail_sent` が書けなかった短い理由。`cases.updatedAt` だけの失敗は recordError にしない）。返事には毎回 `sentAt`（送信成功時点のサーバー時刻 ISO）を足した。送る前の失敗（設定・トークン）と Gmail の 4xx は `failed-precondition`（はっきりした失敗＝画面は「送信に失敗しました」）、Gmail の 5xx・通信の失敗は従来どおり `internal`（「送れたか不明」）。送信前の検証・文面・宛先・送信元・対応記録の書式は変えていない
- **画面**: 返事は `record-gaps-case.js` の `sendResultOf` で読む。`mail-send-guard.js`（承諾書・事前案内）は、`recordError` があれば記録待ちに `tl`（対応記録もまだ）を付け、記録の段で対応記録を画面から1件足してから（`caseMailActivityOf`・`case-detail.js` の `logCaseMailActivity`）、`mailedAt`／`preGuideMailedAt` を書く。どちらかが失敗したら「メールは送信済みです。記録だけ失敗しました（再送しないでください）…『記録だけやり直す』」。対応記録を足せたら `tl` を外して保存し直すので、やり直しで二重に足さない。sessionStorage に入るのは `tl` の印だけ（件名・本文は同じページのモジュール変数だけ。再読み込みのあとは「メール送信: 承諾書の署名依頼メール」などの名前と注記で記録）。**`sentAt` があれば `mailedAt`・`preGuideMailedAt` にサーバーの時刻を使う**。案件詳細の自由文面のメールも、`recordError` なら対応記録を画面から足し、失敗したら確認のうえ記録だけやり直す（メールは送らない）
- **新旧どちらの順で出しても動く**: 古い Functions の返事（`{ok,id}`）は `sendResultOf` が「sentAt・recordError なし」と読み、今までどおり端末の時刻・サーバーが対応記録を書いた前提。古い画面に新しい Functions の返事が来ても、余分な項目は読まれず送信成功として扱われる（`recordError` のときだけ対応記録が欠けたままになる＝今までは「送れたか不明」と出ていた場面）。新しい画面に古い Functions の `internal` が来れば、今までどおり「送れたか不明」
- **PR #73 独立レビューの指摘（中1・低2）を同じ枝で修正**: ①中: 記録待ちが「対応記録もまだ（`tl`）」のまま承諾書の依頼が署名済み・取り消しになって照合が外れると、`tl` ごと消えて「対応記録に出ていれば送信済み」と案内していた（行が無い＝送っていないと読まれる）→ `reconcilePending` に `logActivity` を渡し、消す前に対応記録を1件足す。足せなければ記録待ちを残し（`tl_kept`）、「メールは送信済みです。対応記録にはまだ残っていません（『記録だけやり直す』を押してください）」と出す（不明の印は付けない）。モーダルのやり直しでは対応記録だけを保存し `mailedAt` は書かない。承諾書カードにも「記録だけやり直す」ボタン（読み込み直して足し直す）②低1: 対応記録・更新日時の書き込みを15秒で打ち切り（`withTimeout`）、`recordError` にする（止まり続けると関数の60秒のタイムアウトで deadline-exceeded＝送れたか不明になっていた）③低2: `failed-precondition` にする Gmail の返事を 400・401・403・404・429 に限定。ほかの 4xx（408・499 など途中の機器）は `internal`
- テスト: `scripts/test-case-mail.mjs`（11件・偽の送信で Gmail は呼ばない）・`scripts/test-record-gaps-case.mjs`（53件に増）
- 未検証: Functions エミュレータ・本番での実際の送信（メールを送らない方針のため）。画面の実機確認

## 2026-11-12 進み具合の帯（案件一覧・案件詳細／ブランチ `feat/case-progress`・未マージ・本番未反映）

- 決定: `06_介護情報基盤事業/docs/CRM改善2_計画_20261112.md` §3.5（進1 一覧と詳細の両方・カンバンは今のまま／進2 14日で黄・30日で赤・設定で変更・待ちが長い段階は対象外）。仕様の正本は `ENGINEERING_NOTES.md` §C13
- やったこと: `admin/js/case-progress.js`（13段階→8区切り・日数・止まり具合・HTML）／案件詳細の上に大きな帯（次の一手の上）／案件一覧のステータスの下に点8つと日数・絞り込み「止まり具合」／状態を画面から変えたとき `statusChangedAt`・`statusChangedTo` を書く（案件詳細・カンバン・手動作成・コピー）／マニュアル（MANUAL.md・admin/manual.html `#s-progress`）
- ✅ 2026-11-12 PR #72 で Functions も2項目を書くようにした（デプロイ後に有効）。それまでは: ⚠️ **Functions が状態を変えたとき（見積もり作成 1→2・受注 →3）は `statusChangedAt` が付かない**ので、一覧の日数は「—」（色なし）。案件詳細は対応記録から数えられるときだけ出る。直すなら Functions の `caseUpdate` に同じ2項目を足す（別 PR・本番の Functions のデプロイが要る）
- 既存の案件は、次に画面から状態を変えるまで一覧では「—」。案件詳細は対応記録の最後の「ステータス変更」の行が今の状態と同じなら、その日から数える
- 設定の画面に `stageStale` の入力欄は作っていない（変えるときは管理者が `appConfig/settings.stageStale = {warnDays, alertDays}` を書く）
- テスト: `scripts/test-case-progress.mjs`（`test-all.sh --no-emu` で全部合格）。独立レビュー（Claude・別エージェント）の高1件（一覧の `statusChangePatch` の取り込み漏れ＝手動の新規案件が作れない）・中1件（受注確定のまま出荷を依頼すると準備に「済」）・低3件を直した。取り込み漏れはテストで検出するようにした
- 本番に出すときに要るもの: hosting（admin）だけ。rules・Functions は不変
- 確認用の版（管理画面のみ）: `https://kjk-tadakayo-admin--progress-1112-2omm1str.web.app`（11/19 03:30 JST まで）。サイドバー「練習モードに入る」で練習DBに切り替えてから、案件一覧（`/cases.html`）と案件詳細を見る。承認済みドメインに `auth-domains.mjs add --yes` で追加済み（読み戻しで正常時の4件そろい）。使い終わったら `node scripts/auth-domains.mjs remove kjk-tadakayo-admin--progress-1112-2omm1str.web.app --yes`
- ⚠️ 練習DBの初期データ（`functions/practice-seed.js`）は `statusChangedAt` を持たないので、練習モードでも最初は日数が「—」。状態を変えると0日から数える（黄・赤は日数が経たないと出ない。見た目は `scripts/test-case-progress.mjs` の HTML の確認と、手元の描画で確かめた）
## 2026-11-12 発送の5段（依頼 → 受付 → 確認 → 発送準備 → 完了）（ブランチ `feat/ship-steps`・未マージ・本番未反映）

- 藤田千晶さんの要望「発送の管理を CRM に、Chat は通知だけ」。決定は `06_介護情報基盤事業/docs/CRM改善2_計画_20261112.md` §3.1（送1〜送7）。仕様の正本は `ENGINEERING_NOTES.md` §C14（状態の図あり）
- 出荷の `status` は変えず、`requested` の中の段として読む（移行の書き換えなし）。**新しい流れは、本番に出したあとに依頼した出荷（印 `shipFlow: 2`）だけ**。印は依頼済にする書き込み（`requestedStampPatch`＝下書きから依頼・新規登録して依頼・受注から依頼）で付ける。**印の無い既存の依頼済は「発送準備」に入り、今までどおり倉庫が「発送済にする」で発送できる**（既存の「出荷できない」は「発送不可」のまま＝依頼者が直して依頼し直す）。発送済以降は「完了」（PR #76 独立レビュー 高1 で直した）
- 依頼: 納品希望日（`desiredDeliveryDate`）必須・必須項目が欠けたら依頼できない（画面と `notifyShipment` の両方）／受付: 倉庫の画面の「受付する」（`warehouseAccept`・新）／確認: 依頼した人が供給管理で OK・変更・キャンセル（設定 `appConfig/settings.shipFinalConfirm`・既定＝行う・設定画面にスイッチ）／発送準備: 納品希望日の早い順・1〜6台レターパックプラス・7台以上ゆうパック／完了: 依頼した人へ Chat＋対応記録（`shipStepDone`・新）
- Chat の文面を短く（誰の依頼・市区町村まで・何台・納品希望日・リンク）。投稿先は今のまま
- レターパックの送料は6台で1通（新しく作る・依頼する出荷の初期値だけ。保存済みの送料・請求・入金の計算は不変）
- **本番に出すときに要るもの**: Functions を名指しで `--only "functions:warehouseAccept,functions:shipStepDone,functions:notifyShipment,functions:warehouseList,functions:warehouseShip,functions:warehouseHandover"` → hosting（admin）。rules は不変。**順番は Functions が先**（画面が先だと倉庫の画面の受付・発送完了の知らせが無い関数を呼ぶ）
- 本番に出した直後: 既存の依頼済は倉庫の画面「出荷の依頼」→「発送準備」に並び、カードの「発送済にする」（持ち出しは「受け渡し済にする」）でそのまま発送済にできる。新しく依頼した出荷から受付 → 最終確認 → 発送準備 を通る
- 万一、画面だけ先に出て Functions が古いまま（段の情報が返らない）でも、倉庫の画面は全件を「発送準備」として扱う（今までどおり発送できる）
- **最終確認は依頼者以外の職員も押せる（今の作りのまま・2026-11-12 司令塔判断）**。依頼者が休みのときに止まらないため。誰が押したかは `finalConfirmedBy`・`finalConfirmedByEmail` に残る
- 独立レビュー（PR #76）の直し: 高1 印の無い既存の依頼済は発送準備／中1 印のある依頼済で受付が済んだあと「変更する」で台数・送付元・届け先・納品希望日を直したら受付に戻す（`stepResetNeeded`）／中2 段の無い返事は発送準備／低1 発送完了の知らせは発送済にしてから24時間以内だけ／低6 種別がゆうパックの出荷は宛名にレターパックと出さない（`labelTypeOf`・供給管理の「宛名」もレターパックの宛名を出さない）
- 未了: 練習モードでの画面確認（藤田さん・次田さん）・独立レビュー・マージ・本番反映。案件詳細の出荷タブへの段の表示は入れていない（case-detail.js は別の作業中）

## 2026-11-12 見積もり必須・承諾書のサイン＝発注 第1段（ブランチ `feat/order-by-consent-1`・未マージ・本番未反映・**スイッチはオフ**）

- 設計: `06_介護情報基盤事業/docs/改善1_承諾書で発注_設計書_20261112.md`（決定は `CRM改善2_計画_20261112.md` §2.1 発1〜発6）。仕様の正本は `ENGINEERING_NOTES.md` §C12
- **スイッチ `appConfig/settings.orderByConsent`（既定オフ）**。オフのあいだは関数・画面とも従来どおり。**本番でオンにするのは、法人として承諾書 v1.2・利用規約の物品販売の追記を決めたあと**（発4）。オンにする操作は管理者が `appConfig/settings` に `orderByConsent: true`・`orderByConsentFrom: "YYYY-MM-DD"` を書く（設定画面にスイッチは作っていない）
- 第1段でやったこと: 条文の正本 `functions/consent-document.js`（v1.1・v1.2）と画面の写し（v1.2 を現行・v1.1 を凍結庫・伴走支援だけの承諾書は v1.1 のまま）／判定の純粋関数（`accept-rules.js`・写し `admin/js/order-consent-rules.js`）／`acceptQuoteTransaction` を読み取り・書き込みに分割し、`acceptOrderByConsentTransaction`（承諾書の記録と受注確定を1つのトランザクション・まとめ見積もりは全件まとめて）／`staffAcceptQuote` の紙の道（スイッチがオンなら `consent:{signedName, receivedDate, receivedVia}` 必須・`reconsent:true` で取り直し）／`reviseQuote` の取り直しの印 `cases.orderConsentStale`／`onConsentSigned` は kind order を除外／管理画面（承諾書を印刷・署名済みの承諾書を受け取った・状態の選択の制限・次の一手・取り直しのお知らせ・発注の承諾書の1行）／練習モード（練習DBの設定で新しい流れを試せる）
- **Web の道（`acceptQuote`・`mitsumori.html`）は第2段**。第1段では、スイッチがオンでも Web の申込は今のまま通り、**承諾書の記録は作らない**（第2段で `web_order` として作る）。⚠️ だから**第2段を出すまで本番のスイッチは入れない**こと（入れると、紙は承諾書必須・Web は承諾書なし、という食い違いになる）
- テスト: `scripts/test-order-consent.mjs`（普通）・`scripts/test-order-consent-emu.mjs`（エミュレータ。`test-all.sh` の2段目に追加）
- 本番に出すときに要るもの: Functions を名指しで `--only "functions:staffAcceptQuote,functions:reviseQuote,functions:acceptQuote,functions:onConsentSigned"`（`acceptQuote` は `acceptQuoteTransaction` の分割で中身が変わったため）＋ hosting（admin）。rules は不変。スイッチはオフのまま
- 確認用の版（管理画面のみ・Functions は本番の古いまま＝**練習モードで確かめる**）: `https://kjk-tadakayo-admin--order1-1112-apmimte9.web.app`（11/19 02:51 JST まで）。承認済みドメインに `auth-domains.mjs add --yes` で追加済み（読み戻しで正常時の4件そろい）。使い終わったら `node scripts/auth-domains.mjs remove kjk-tadakayo-admin--order1-1112-apmimte9.web.app --yes`
- 独立レビュー（結論: スイッチがオフのまま本番に出してよい・高なし）の指摘3件を直した: 中-1 失注・完了をはさんで承諾書なしで受注確定へ進めた → 承諾書も受注日も無い案件は 4・13 からも止める／気づき-5 承諾書の文書に職員のメールアドレスを入れない（記録者は対応記録・見積もり・案件の側）／低-3 取り直しの二度押しで承諾書が2件 → `already_retaken` で止める。中-2（署名ページの kind order の表示）は第2段
- 判断したこと（設計書にない細かい点）: ①伴走支援だけの承諾書は v1.1 のまま（v1.2 は見積書を前提にした文面のため）②まとめ見積もりはスイッチがオンなら全件まとめて1トランザクション（1件でも通らなければ全部止める）③取り直しは `staffAcceptQuote` の `reconsent` で受ける（関数を増やさない）④改版で内容（品目・台数・合計）が同じなら印を立てない
- **§7 は v1.2 で変更**（紙の発注では署名済みの紙を当法人が受け取るため・2026-11-12 司令塔判断。次田さんへ朝に報告）: 「書面でご署名いただいた場合、原本は事業所へお渡しし、伴走支援担当者は持ち帰りません。」→「書面でご署名いただいた場合は、署名済みの書面またはその写しを当法人が受け取り、本書の記録として保管します。控えは事業所にて保管してください。」。v1.1 は一字も変えていない
- 未了: 練習モードでの次田さんの画面確認・マージ・本番反映（Functions のデプロイ）・第2段（Web の道・署名ページで焼き込んだ見積もりの表示・確認メールに承諾書のアドレス）

## 2026-11-12 助成金申請の手順の文字拡大（ブランチ `feat/subsidy-guide-larger-font-pr`・PR #71・未マージ）

- **何を**: 次田さん「もう少し大きな文字に」（11/10）で、`admin/js/subsidy-guide.js` の文字を全体に約15%大きくし、行間を 1.6→1.7 にした（6ページのまま）
- **もくじの箱を外した理由**: 文字を大きくしたら**1ページ目（表紙）があふれた**。ページは 296mm 固定・`overflow:hidden` なので、あふれた分は黙って切れる。品名が2種類のとき、もくじがフッターに重なって下が切れた。頁番号は「申請の流れ」の図と「そろえる書類」の一覧に載っているので、内容は減らない
- それでも品名が2種類のときは余白が 15px しかなかった。そこで、**1ページ目の金額の表だけ文字の大きさを拡大前の値に戻した**（表 9pt・金額 10pt・品名の欄 8.4pt）
  - 品名を1行に収める案は採らなかった。2種類の品名は欄の幅の約2倍あり、文字を半分にしないと入らないため
- 2〜6ページ目は拡大したまま変えていない
- 1ページ目の余白（フッターまで・px）は次の表のとおり。測り方は playwright で描いて、中身の下端と `.sg-pfoot` の上端を比べた。基準は 24px 以上

| 差し込む値 | 拡大前 | 拡大しただけ | 直した後 |
|---|---|---|---|
| 普通 | 238 | 41 | 134 |
| 請求書から・品名は既定 | 256 | 17 | 130 |
| 金額7桁・12台 | 256 | −3 | 130 |
| 品名2種類 | 221 | −49（切れ） | 93 |
| 品名2種類＋金額7桁＋長い事業所名 | 202 | −27（切れ） | 93 |

- ⚠️ **1ページ目に何か足すときは、品名2種類＋金額7桁＋長い事業所名で余白を測り直す**（いまの余裕は約 93px）
- 未検証: html2pdf で作った PDF そのものの見た目（描画は画面と同じ CSS だが、PDF にした結果は目視していない）

## 2026-11-12 管理画面のセキュリティヘッダー（ブランチ `feat/admin-security-headers`・未マージ・本番未反映）

- **何を**: `firebase.json` の hosting target `admin`（`**`）に、リリース前チェックが「付いていない」と出していた6つを足した。既存の `Cache-Control`・`Cross-Origin-Opener-Policy: same-origin-allow-popups` は変えていない。公開ページ（lp）も変えていない
  - `X-Content-Type-Options: nosniff`／`Referrer-Policy: strict-origin-when-cross-origin`／`X-Robots-Tag: noindex, nofollow`
  - `X-Frame-Options: SAMEORIGIN`（DENY にしない理由: `supply-print.js` の `buildReportPdf` が `report.html` を画面外の iframe で開いて PDF にしている）。CSP の `frame-ancestors 'self'` も同じ理由
  - `Permissions-Policy: camera=(self), microphone=(), geolocation=(), payment=(), usb=()`（lp は `camera=()`。管理画面は `supply.html` の写真の欄が `<input type=file capture="environment">` なので、実機のスマホで確かめるまではカメラを止めない）
  - **CSP は `Content-Security-Policy-Report-Only`**（違反しても止めず、コンソールに出すだけ）。許可している先: スクリプト＝`www.gstatic.com`（firebasejs）・`apis.google.com`（ログインのポップアップ）・`cdn.jsdelivr.net`（mermaid）・`cdnjs.cloudflare.com`（html2pdf）／スタイル＝`fonts.googleapis.com`・`cdn.jsdelivr.net`（tabler-icons）／フォント＝`fonts.gstatic.com`・`cdn.jsdelivr.net`／通信＝`identitytoolkit`・`securetoken`・`www.googleapis.com`・`firestore`・`firebasestorage`・`asia-northeast1-kjk-tadakayo.cloudfunctions.net`／画像・動画＝`firebasestorage.googleapis.com`・`data:`・`blob:`／iframe＝自分・`kjk-tadakayo.firebaseapp.com`（authDomain）・`apis.google.com`・`accounts.google.com`。インラインの `<script>` と `onclick` があるので `script-src 'unsafe-inline'` を残している（`unsafe-eval` は入れていない）
- テスト `scripts/test-admin-security-headers.mjs`: 必須ヘッダーの有無・値と、**管理画面の HTML/JS/CSS が読み込む外部の先がすべて CSP に入っていること**を照合する（新しい CDN を足して CSP を直し忘れると落ちる）
- 確認用の版 `https://kjk-tadakayo-admin--sec-headers-1112-9avjkls6.web.app`（11/19 02:58 JST まで・承認済みドメイン追加済み）。curl で全ヘッダーを確認。ログイン画面・認定事業者ポータル・ログインのポップアップを開くところまで（資格情報は入れていない）で CSP の違反は0件。⚠️ プレビューの版は Firebase が `x-robots-tag: noindex` に差し替える（本番では `noindex, nofollow` のはず＝本番反映後に curl で確かめる）。使い終わったら `node scripts/auth-domains.mjs remove kjk-tadakayo-admin--sec-headers-1112-9avjkls6.web.app --yes`
- 🔜 **強制に切り替える手順（本番で1〜2週間ようすを見てから）**: ① ログイン後の各画面（案件詳細の写真・研修動画・支援報告書のPDF・マニュアルの図・出荷の写真）でコンソールに `[Report Only]` が出ないかを見る → ② 出たら許可先を足し、テストにも足す → ③ `firebase.json` のキーを `Content-Security-Policy-Report-Only` → `Content-Security-Policy` に変える（テストはどちらのキーでも通る）→ ④ 確認用の版で同じ画面を見てから `--live`。あわせて `camera=(self)` を `camera=()` にできるか、スマホの写真の欄で確かめる
- 未検証: ログイン後の画面（Firestore・Storage・Functions の通信、mermaid、html2pdf、研修動画）での CSP の違反の有無。ローカルのエミュレーター（`?emu=1`）では `localhost:8080` 等への通信が Report-Only の違反として出る（止まらない）

## 2026-11-12 ボタンの説明の吹き出し（案件詳細の画面・ブランチ `feat/button-tooltips`・未マージ・本番未反映）

- 次田さん決定（2026-11-12）: 各ボタンにマウスを乗せると機能の説明を吹き出しで出す。**まず案件詳細の画面から**。評判を見て他の画面へ広げる
- 部品: `admin/js/tooltip.js`（依存なし）＋ `admin/css/crm.css` の `.kjk-tip`。ボタンに `data-tip="説明文"` を付けるだけで出る。いまは `admin/case-detail.html` だけが読み込む
  - マウス: 0.4秒待って出す・離すと消える（吹き出しの上に移っても消えない）／キーボード: Tab で出る・Esc で消える（出ているときの Esc は吹き出しだけ消す）／指: 長押し0.5秒で出し、そのあとのクリックは止める（普通のタップはそのまま押せる）・ほかを触ると消える
  - 読み上げ: 説明文は隠れた要素（`#kjk-tip-descs`）に置いて `aria-describedby` でつなぐ。`title` は使わない。すでに title がある要素（閲覧のみで無効化されたボタン・評価の保存）は、出している間だけ title を外して2行目に出す
  - 後から描くボタン（見積もり・承諾書・当日タブなど）にも効くよう document でイベントを拾い、MutationObserver で説明をつなぐ
- 説明を付けたボタン: 案件詳細の画面の全ボタン（`<button>`・`a.btn`）と、ステータス・担当営業の選択（計100種）。一覧は `docs/ボタンの説明_一覧_案件詳細_20261112.md`（言い回しを直すときはここで探して、右の列のファイルの同じ文を直す）
- ボタンの動き（押したときの処理）は変えていない。変えたのは data-tip を足したことと、`quote-admin.js` の「合計見積書（法人まとめ）」の `title` を `data-tip` にしたことだけ。Functions・ルールは不変。`subsidy-guide.js` は触っていない
- テスト `scripts/test-tooltip.mjs`（30件）。`test-onsite-record.mjs` のタブの検査を、data-tip があっても通るように1か所ゆるめた
- 確認用の版: `https://kjk-tadakayo-admin--tooltips-1112-8pub5nb1.web.app`（11/19 01:47 JST まで。承認済みドメインに `auth-domains.mjs add --yes` で追加済み・4件そろいを読み戻しで確認）。使い終わったら `node scripts/auth-domains.mjs remove kjk-tadakayo-admin--tooltips-1112-8pub5nb1.web.app --yes`
- 未検証: ログインした案件詳細の画面での実機確認（練習モードで `/case-detail?id=practice-case-05`・`practice-case-07` を見てほしい）。実機のスマホでの長押し（試験は合成のタッチ操作で確認）。無効（disabled）のボタンは、ブラウザによってはマウスを乗せても出ない
- 未了: マージ・本番反映（次田さんの確認後）

## 2026-11-12 研修動画の入口を YouTube から共有ドライブへ（ブランチ `feat/videos-to-drive`・未マージ）

- 次田さん決定（2026-11-12）: 研修動画は YouTube ではなく**共有ドライブ「TM_介護情報基盤を広め隊」/02_マニュアル・ガイドブック/研修動画** で見せる。YouTube は今回いっさい操作していない（限定公開の動画はそのまま）
- `admin/learning.html`・`admin/videos.html` の全編カードのリンクを YouTube（`youtu.be/_octyd-yW-0`）→ `研修動画` フォルダ（ID `1a8QlntizRTejXWGICtnVzgmLBwZN-Rbd`）に。アイコンを `ti-brand-google-drive` に
- 育成コース（`1Z8qlXObkGdJKDm2KaFowzWF6ALLJKd-N`・01なるまで v1.1／02約束 v1.2／03進め方 v1.1）と トレーナーコース（`1epP9qHdEY2uXhmz3p3QtiP60EkaEy02Q`・01新人の見守り方 v1.1）のフォルダへのリンクを追加。learning.html ではトレーナーコースのリンクを「受講中の方の進み具合（トレーナー・管理者）」の節（トレーナー・管理者にだけ出る）に置いた
- 動画3本は相談の順番（まず担当のトレーナー → つながらなければ TM_介護情報基盤普及推進室）を確認テスト `learning-quiz.js:19` にそろえて作り直し済み。CRM 内で再生する動画（`learning-catalog.js` の再生元）は**未差し替え**。差し替えるなら別作業
- 未了: マージ・デプロイ（次田さんの確認後）

## 2026-11-12 申請タブ「申請で入れる値」（ブランチ `feat/subsidy-amounts`・未マージ・本番未反映）

- **何を**: 案件詳細の申請情報タブの上に、助成金の申請画面に入れる値（A＝カードリーダー購入費用〔補助対象分〕・台数と機種・B・A＋B・交付見込み・対象外の分・どの値を使ったか）を読み取り専用で出す。出荷が複数なら合計＋出荷ごとの内訳。手入力の欄（A・B・交付額）が違うと黄色で知らせる（書き込まない）
- **決定（次田さん 11/12・蒸し返さない）**: 申1 正本＝領収証を発行済みなら `receipts/{出荷ID}` の保存値、未発行なら出荷の明細（見積もりの金額は使わない）／申2 A と台数は補助対象分だけ・対象外は別行／申3 複数出荷は合計＋内訳／申4 手入力の欄は残し、違うときに黄色
- **振り分けの正本**: `admin/js/subsidy-amounts.js`（純粋関数）。`supply-print.js` の領収証の初期明細・区分ごとの丸め・請求書から送る手順PDFの A・B もここを通すようにした。共通化前の計算を `scripts/test-subsidy-amounts.mjs` に写し、決まった例＋乱数の出荷 2,000 件で**1円も変わらない**ことを照合している
- **対象外の台数の区別**: 出荷のカードリーダーの行は補助対象＋対象外を足した1行で、行だけでは区別できない。①出荷の `subsidyQty {bt,usb}`（自動の伴走支援費のときだけ保存）→ ②出荷の `quoteId` の見積もり `items[].subsidyQty`（台数だけ使う）の順で区別し、どちらも無い（任意の伴走支援費・古い出荷・練習データの多く）ときは「区別できません」と出して A は対象外込みの額、A＋B と交付見込みは出さない
- 気づいたこと（直していない）: 事業所向け（税込）の領収証で、送料の X 行は税抜の保存値をそのまま「税込」として出している（請求書の `invoiceTotals` は ×1.1）。申請額（A・B）には影響しないが、領収証の明細合計と請求額がずれる原因になりうる
- 確認用の版: `https://kjk-tadakayo-admin--subsidy-amounts-1112-cecf6xp0.web.app`（11/18 まで。承認済みドメインに `auth-domains.mjs add --yes` で追加済み・4件の残りを読み戻しで確認）。使い終わったら `node scripts/auth-domains.mjs remove kjk-tadakayo-admin--subsidy-amounts-1112-cecf6xp0.web.app --yes`

## 2026-11-11 承認済みドメインの事故（11/9〜11/11 ログイン不可）の再発防止（PR #64・main にマージ済み `be57301`）

- **前からログインしていた人（次田さん含む）は入れて、新しく入る人だけ入れなかった理由**: 承認済みドメインは**ログインする瞬間（Google のログイン画面を開くとき）にしか確かめられない**。ログイン済みの人は保存されたログイン状態のまま鍵（トークン）を自動更新するだけで、その更新では承認済みドメインを見ない。だから使い慣れた人ほど気づかず、困るのは初めての人・別のPC・ログアウトした人・シークレットウィンドウの人だけだった＝**人の目では見つからない壊れ方**
- **追加の改善（ブランチ `feat/login-error-and-domain-watch`・未マージ・本番未反映）**:
  - ① ログイン失敗の表示を日本語に（`admin/js/login-errors.js`・管理画面 `index.html` と認定事業者ポータル `partner.js`）。今回の `auth/unauthorized-domain` は「システム側の設定に問題があり…あなたの操作の問題ではありません…管理者（次田）にご連絡ください（エラーコード）」。テスト `scripts/test-login-errors.mjs`
  - ② 毎朝 8:00 JST の自動点検 `dailyAuthDomainCheck`（`functions/auth-domain-watch.js`）。4件が欠けていれば Chat（PMスペース・空なら CRM）に知らせる。正常なら知らせない。読めなかったときも知らせる。テスト `scripts/test-auth-domain-watch.mjs`
  - **本番反映の手順（次田さんの指示のあと）**: ⓐ `fn-batch-sa` に `roles/firebaseauth.viewer` を付与（中身は `firebaseauth.configs.get` 等の読み取りのみ）→ ⓑ Functions は `--only "functions:dailyAuthDomainCheck"` で名指し（Drive 上からは不可。ハマりポイントの rsync 手順）→ ⓒ 管理画面は `deploy-hosting.mjs --target admin --channel` で確認 → `--live`

- **起きたこと**: 2026-11-09 17:13 JST、別の Claude セッションが curl で Identity Toolkit の config を `updateMask=authorizedDomains` で PATCH し、承認済みドメインの一覧を**空にした**（PATCH は追記でなく丸ごと置き換え）。その後プレビュー版を出すたびに Firebase CLI がその版のアドレスだけを足したため、本番 `kjk-tadakayo-admin.web.app` が抜けたままになり、**11/9〜11/11 は新しくログインする人全員が `auth/unauthorized-domain` で入れなかった**。11/11 宮地さんの報告で発覚し、正常時の4件を足し戻した。証拠は Cloud Audit Logs（identitytoolkit `UpdateConfig`）
- **正常時の4件**: `kjk-tadakayo.firebaseapp.com`／`kjk-tadakayo.web.app`／`kjk-tadakayo-admin.web.app`／`kjk-tadakayo-admin.firebaseapp.com`
- **やったこと**:
  - `scripts/auth-domains.mjs`（`check`／`add <ドメイン> [--yes]`／`remove <ドメイン> [--yes]`）。GET → 4件を必ず含む和集合で PATCH → 読み戻して確認。`--yes` が無ければ計画を見せるだけ。`remove` は4件を消せない。計算は `scripts/lib/auth-domains-core.mjs`、テストは `scripts/test-auth-domains.mjs`（ネットワーク無し）
  - `scripts/deploy-hosting.mjs` の `--channel`／`--live` の前後で4件を点検。前で欠けていれば**デプロイせず**終了コード1、後で欠けていれば終了コード3で知らせる。**自動では直さない**
- **合意事項（蒸し返さない）**: 承認済みドメインの変更は `auth-domains.mjs` だけで行う。curl で手書きの配列を PATCH しない。`--yes` 付きの実行は本番の設定変更なので次田さんの指示のあとに行う

## 2026-11-10 当日の記録を同じ事業所の他の案件にも写す（ブランチ `feat/onsite-copy`・設計書 提案2 案B・未マージ）

- **画面**: 当日タブの「当日の記録を確定」の下に「同じ事業所の他の案件にも写す」。`officeId` が同じ他の案件（自分・`archived` を除く）を案件番号・事業種別・状態つきで候補に出し、チェックで選ぶ。`officeId` なしは理由「事業所が未登録のため写せません」を出してボタンを出さない（**事業所名での補完は未対応**）。閲覧のみの人には出さない
- **写すもの**: `supportChecklists/{id}.onsite` の写す部分（`steps.<key>.done/memo`・`notes`・`visitDate`）。写し先の onsite の写す部分は丸ごと置き換え（写し元に無い工程は消える）
- **写さないもの**: `onsite` 以外の節（`cp` 全部＝`installStatus` 連動の導入作業・証憑写真を含む／`pre`／`after`／`performance`）、Storage の参照を含む値、`COPY_EXCLUDE_KEYS`（既定は `onsite.visitPlace`・`visitTimeFrom`・`visitTimeTo`）。sessions・activities・評価は別コレクションなので触らない
- **⚠ 現場に確認中**: 事業種別ごとに中身が違う当日工程があるか。あれば `admin/js/onsite-copy.js` の `COPY_EXCLUDE_KEYS` に `"onsite.steps.<key>"` を足すだけ
- **印**: 写し先に `copiedFrom`（写し元の案件ID・番号・`copiedAtMs`・写した人・写した内容の指紋 `fingerprint`）、写し元に `copiedTo.{先ID}`。当日タブの上に「#◯◯ から写した記録（日時・人）」「#◯◯・#△△ へ写した」
- **上書きの確認**: 写し先に「書くと変わる入力」があり、かつ（写し元由来でない／前回の複写後に写し先で変更＝指紋が違う）ときだけ、件数つきで確認。確認のあとに写し先が変わっていたら、その案件は写さない（トランザクション内で指紋を比べる）
- **対応記録**: 写し元・写し先それぞれに1行（`type:memo`・`refType:"onsiteCopy"`）。`findOnsiteConfirmation` は `refType:"onsite"` だけを見るので確定済みと誤認しない
- **書き込み**: 写し先1件ごとに1トランザクション（写し先の onsite・写し元の copiedTo・写し先の対応記録・写し先 cases.updatedAt）。途中で失敗しても残りは続け、「写しました／写せませんでした（理由）」を出す。写し元の対応記録は写せた案件だけで最後に1行。保存中の入力は待ち、最後の自動保存が失敗していたら写さない。訪問日欄が案件の訪問予定日の表示だけなら先に `onsite.visitDate` を保存
- ルール・Functions は変更なし（catch-all の isEditor で通る）。練習モードは `fs.js` 経由で同じ道
- **独立レビュー（PR #60）の修正**: 中-1 メモ本文の firebasestorage URL を写真扱いしない（参照は `{url,path}`・`storagePath`・`gs://` だけ）／低-1 配列は中身で比べる／低-3 写し元の訪問日が空なら写し先の訪問日を残す・確認の文面に項目名（先頭3件＋ほか◯件）／低-4 保存待ちは onsite の節だけ・失敗は後から始めた保存の成功で解消・待ちは10秒まで／低-5 archived の案件は写し元にならない／低-2 指紋は写した時点の除外キー（`copiedFrom.excludeKeys`）で計算し直す
- **既知の制限（直さないと決めたもの）**:
  - 低-6: 写し先を完全削除・統合したあとも、写し元に「#◯◯へ写した」の表示が残る
  - 低-7: 練習モードで写し先のチェックリストを新規作成すると、作成者（`_practiceBy`）が写した人になる（既存の挙動と同じ）
  - 中-2: 画面に組み込んだ部分はエミュレータ・実機で未検証（エミュレータのテストは今回足さない）
- テスト `scripts/test-onsite-copy.mjs`（34件）。**未検証: 画面の実機確認**（練習モードで、同じ事業所の案件を2つ作って写す・もう一度写す・写し先で直してから写す、を確認してほしい）

## 2026-11-10 伴走支援と当日の統合・対応記録から当日を開く（PR #59・PR #57 の上・未マージ）

- **タブ**: 「対応記録→事前確認→当日→書類→出荷→申請→アフター→AI」。「伴走支援」タブは廃止し、伴走支援の記録（写真・メモ・sessions）は当日タブの末尾へ移した（データ構造・移行なし）。旧タブ名 `sessions` の指定は当日タブを開く
- **実施日の初期値**: 当日の訪問日（保存済み `onsite.visitDate`、無ければ訪問日欄に出ている案件の訪問予定日）を、伴走支援の記録の実施日（新規欄）と実施の記録の実施日の初期値に。欄が空、または「最後に自動で入れた値」のままで未保存でないときだけ入れる／置き換える。人が入れた値・保存済みの `performance.date` は変えない（評価IDを守る）。ヘッダーの訪問予定日を変えたら当日タブの表示と初期値も追従
- **当日の記録を確定**: 当日タブ末尾のボタン。画面の訪問日欄の値で、対応記録に1行（訪問日・完了工程の数だけ・`refType:onsite`・`refDate`）。同じ訪問日はこの案件の対応記録で1回だけ（統合で付け替わった行も数える）。伴走支援の記録の追加・編集の対応記録にも `refType:session`
- **対応記録のリンク**: 「当日の記録を開く」「伴走支援の記録を開く」→ 当日タブへ切り替えてスクロール（この機能より前の行には出ない）
- 独立レビューの「直してからマージ」指摘（中-1〜3・低-1〜3）は同じブランチで修正。**許容して直さないもの**: 2人が同時に確定を押すと2行入りうる（低-4）／確定の行の種別は「訪問・対面」のまま（低-5）
- 未検証: 画面の実機確認（練習モードのプレビューで要確認）。**#57 → #59 の順にマージ**

## 2026-11-10 記録のずれの修正（案件側・設計書 §3 点検4・5・ブランチ fix/record-gaps-case・未マージ）

- **点検4 承諾書の署名依頼メール・事前準備のご案内メール**: 送信（`sendCaseEmail`）と記録（`consentRequests.mailedAt/mailedTo`・`cases.preGuideMailedAt/To`）を別の try に分けた。送れたあと記録だけ失敗したら「送信済みです。記録だけ失敗しました（再送しないでください）」と出し、送信ボタンを「記録だけやり直す」（メールは送らない）に変え、宛先・件名・本文を触れなくする。記録待ちのまま閉じるときは確認。判定は `admin/js/record-gaps-case.js`（`scripts/test-record-gaps-case.mjs`）
- **点検4 の補強（PR #61 独立レビュー 中-A・中-B・低-C・低-D）**: 画面の結線は `admin/js/mail-send-guard.js`（`bindMailSend`）に1本化。①エラーの code が internal・deadline-exceeded・unavailable・unknown（`functions/` 接頭辞も）なら「送れたか不明」＝「対応記録に『メール送信』が出ていないか確かめてから送って」と出し、次の送信の前に確認を1回はさむ（明確な失敗は従来どおり「送信に失敗しました」）②記録待ちを sessionStorage（キー `kjk.mailRecordPending.{consent|preGuide}.{caseId}`・値は宛先・送信日時と、承諾書なら依頼IDの照合用の印 `reqKey`＝SHA-256 の16進の先頭16文字。**依頼IDそのもの（署名ページの URL の鍵）は入れない**）に持ち、モーダルを開き直すと最初から「記録だけやり直す」。承諾書は、画面が読み込んでいる未署名の依頼の ID から同じ印を計算して書き込み先を決める。一致する依頼が無い（取り消し・署名済み）ときは記録待ちを消し、「前回の送信の記録先が見つかりません。対応記録を確かめて」と出し、次の送信の前に確認をはさむ。`crypto.subtle` が無いときは承諾書の記録待ちを sessionStorage に書かない。古い形式（生の依頼ID入り）は読んだ時点で捨てる。同じページの中ではモジュール変数に依頼IDを持つ。記録待ちの間は `beforeunload` で確認。sessionStorage が使えなければモジュール変数だけ ③送信中は「×」「キャンセル」を押せない ④承諾書の `mailedAt` は送信成功時点の端末時刻（`serverTimestamp` をやめた・やり直しでも同じ値）。事前案内の送付日も同じ時刻の JST 日付
- **点検4 の再補強（PR #61 独立再レビュー 中-1・中-2・低-1）**: ①承諾書カードの読み込み（`consent-admin.js` の `reload`）でも記録待ちを照合し（`mail-send-guard.js` の `reconcilePending`＝モーダルを開いたときと同じ関数）、未署名の依頼に一致が無ければ記録待ちと `beforeunload` を外し、カードに「前回メールを送った依頼は署名済み・取り消し済みのため、記録待ちを解除しました…」と1行出す（署名済みのカードにはメールのボタンが無く、モーダルから解除できなかった）②「送れたか不明」の印を sessionStorage `kjk.mailUnknown.{consent|preGuide}.{caseId}`＝"1" にも持ち、再読み込みしても次の送信の前に確認が出る（送信成功・確認のうえ送り直す・記録待ちに移った時点で消す。読み書きは `record-gaps-case.js`）③`beforeunload` は送信を始めた時点で付け（失敗で外す）、送信成功の直後に印の計算を待たずモジュール変数へ記録待ちを入れ、sessionStorage へは印ができてから。モーダルを開いた直後の照合中は送信・×・キャンセルを押せず、照合中に続けて押しても先頭の1回だけ進む。`mail-send-guard.js` の import を相対パスにし、テストで偽の DOM から実際に動かす
- **既知の制限（今回は直さない）**:
  - ~~根本対応（`sendCaseEmail` が送信後の失敗を `{ok:true, recordError}` で返す）は別PR~~ → 2026-11-12 `fix/send-mail-record-error` で対応（`sendCaseEmail` のデプロイ後に効く）。Gmail 自体の送信失敗は 4xx なら「送信に失敗しました」、5xx・通信の失敗だけ「送れたか不明」
  - 点検5 で OK を押したあと、既存の請求書の確認で開く `window.open` はユーザー操作の直後でないためブロックされうる（ブロック時は既存コードどおり今のタブで請求書へ移る）
  - 記録待ちの印は sessionStorage なので、同じタブの中だけで効く（別タブ・別端末からは再送できてしまう）
  - 同じ案件を2つのタブで開いて同時に送ると、それぞれのタブの記録待ち・不明の印は相手のタブに伝わらない（再レビュー 低-2。MANUAL・manual.html に「同じ案件は1つのタブで開く」と書いた）
  - ~~承諾書の `mailedAt`・事前案内の `preGuideMailedAt` は端末の時刻~~ → 2026-11-12 `fix/send-mail-record-error` で、`sendCaseEmail` の返事の `sentAt`（サーバー時刻）を使うようにした。**`sendCaseEmail` をデプロイするまで（古い Functions のあいだ）は今までどおり端末の時刻**
  - 点検5 の「実施済にしますか」を聞くかどうかは、手元の `currentCase.status` で判断する。`currentCase` は案件を開いたとき `getDoc` で1回だけ読み（購読しない）、この画面で状態を変えたときだけ手元の値も更新する。開いているあいだに別の人・別のタブが状態を進めていた場合、古い状態をもとに聞くことがある
- **点検5 伴走支援の記録と案件の状態**: 当日タブの「伴走支援の記録」を新しく保存したあと、案件の状態が受注確定(3)・担当者決定(5)・事前準備中(6)・伴走支援待ち(7)なら「伴走支援実施済にしますか」と確認（**11/10 決定：受注前＝新規受信(1)・確認中(2)・状態なしは聞かない**。受注確定を通らずに実施済へ進むと受注日 `orderedAt` が付かず「見積もり発行済（未申込）」の絞り込みに残るため。聞かないときも保存はそのまま・文言なし）。OK のときだけヘッダーの状態の選択を 8 にして change を起こし、既存の状態変更の処理（請求書の確認・対応記録・次の一手）をそのまま通す。受注前・8 以降・完了・失注・対象外・閲覧のみ・記録の編集では聞かない。当日の記録（`onsite`）とはつながない（PR #60 と衝突させないため）
- 未検証: 画面の実機確認（記録だけ失敗する状態は練習モードでも作りにくい。点検5は練習モードで、伴走支援待ちの案件に記録を追加して確認）

## 2026-11-10 記録のずれの点検対応（請求・受注・出荷・見積／ブランチ `fix/record-gaps-billing`・未マージ）

- 設計書 `06_介護情報基盤事業/docs/CRM改善_設計書_20261110.md` §3 の点検3・7・8・10・11・12 を実装（項目ごとに1コミット）。判定は `admin/js/record-gaps.js`・テスト `scripts/test-record-gaps.mjs`。くわしくは ENGINEERING_NOTES §C7 末尾
- **点検9（出荷キャンセル時の受注の状態）は保留**: 戻し先が一意に決まらない。選択肢 ①受注確定に戻す（出し直せる）②受付済に戻す ③受注もキャンセル ④キャンセルの画面で人が選ぶ（推奨）
- functions/・firestore.rules・公開ページは不変。デプロイは Hosting（admin）だけで済む
- **既知の制限（直さない）**:
  - 点検10: 通信が遅いときにすばやく 受注確定→別→受注確定 と動かすと、受注日を入れ直すことがある
  - 点検7: 練習用の倉庫の発送で、商品マスタに無い品目の在庫の扱いが本番と違う（本番は在庫を動かさない・練習は在庫不足で止まる）
  - 点検9: 引き続き保留（次田さんの判断待ち・実装しない）
- 未検証: 画面の実機確認（練習モードのプレビューで、請求書・領収証・催促の送信→対応記録、領収証の送付済み・記録待ち、請求前入金の表示、見積もりカードの送付記録、手で受注確定→受注日、倉庫で発送済→受注が出荷済）

## 2026-11-10 の対応（領収証メール送信後の発行記録）

- **何が起きていたか**: 領収証をメールで送っても `receiptMailedAt` だけが付き、画面が見る `receiptIssuedAt` は領収証ページの「発行を記録」を別に押さないと付かなかった（SH-2026-0050・0063・0073・0117 など）。
- **経緯（バウンスを気にした仕様か）**: そうではない。発行記録（`09da5d1`・7/30）は印刷する領収書の控え・再発行用に先にでき、メール送信（`08adc72`・9/2）が後から足されて、つなぎ忘れた形。バウンス・不達を理由にした記述は、コード・コミット文・docs のどこにもない。
- **対応（PR #56・`d384169`・本番反映済み 11/10・Preview `receipt-issue-1110` から昇格）**: `admin/js/supply-print.js` のみ。領収証のメール送信が成功した直後に「領収証を送りました。発行として記録しますか？」を確認。OK＝送付PDFと同じ瞬間の明細で `receipts`・出荷の発行記録を保存／キャンセル＝何もしない（後から「発行を記録」）／既に発行済み＝聞かずに送った内容へ記録を更新。練習モードは `fs.js` が練習DBへ向けるので同じ流れ（スタブ変更なし）。
- **データ補正（次田さんの指示・11/10）**: 上の4件を領収証ページの「発行済にする」で記録（RCPT-2026-0050/0063/0073/0117・各 ¥64,000・発行日＝入金日・出荷側と receipts が一致）。金額が実際に送った PDF と同じかは未確認（PDFは保存されない）。
- 未検証: 案件画面の「領収証」の丸が埋まり「領収証を出す」が消えることを、目では見ていない（記録は本番データで確認済み）。

## 2026-11-07〜08 の対応（請求アラート・依頼側の分かりやすさ・フォルダ整理）

- **フォルダ整理**: 一時ファイル370件をゴミ箱（`~/.Trash/tadakayo-kiban_片付け_20261107`）へ。直下の書類26本を `docs/` へ（PR #45）。worktree 3つ削除・中身の無い子セッションをアーカイブ
- **請求アラート（PR #46・本番反映済み 11/8）**: 案件を伴走支援実施済(8)〜12 に初めて進めたとき、請求書未発行・未発送の出荷があれば本人に確認（案件詳細・カンバン。止めない・OKで出荷の画面）。毎朝の日次まとめに「伴走支援が終わったのに請求書を出していない」の節（担当別／担当なしは全体）。Functions `dailyFollowup`・`previewDailyFollowup` を列挙して反映 → Hosting admin をプレビュー `invoice-1108` から昇格。本番の全114ファイルが main と一致。初回は2人・7件が載る見込み（#303・#152・#153・#7・#96・#11・#78）
- **依頼する側の分かりやすさ（PR #47・本番反映済み 11/8・プレビュー `clarity-1108` から昇格・本番の全114ファイルが main と一致）**: 「発送済にする」の案内をやめ「倉庫の発送待ち」／行のボタンは主な1つ＋1〜2個、残りは「その他」／言葉の統一（出荷元・AB Circle・保管場所・倉庫の担当・直送）／manual.html・MANUAL.md。独立レビュー指摘6件対応・練習モードで実機確認済み。次田さんがプレビューを見て本番へ
- **マニュアル（PR #48・本番反映済み 11/8）**: MANUAL.md・admin/manual.html に請求書の確認と毎朝のまとめの請求書の節、FAQ 1問、変更履歴（11/8 の2改訂）
- **操作動画の作り直し（11/8 完了）**: U1/U2/U4/U8 v1.4・U3 v2.2・U6 v1.5 を作り直し、Storage `training/` に同期、目録（PR #50）。全編を組み直して YouTube に上げ直し `_octyd-yW-0`（限定公開・6909秒・自動字幕は削除）、旧版 `D8S1Nm_VWHE` は【旧版】で限定公開のまま。videos.html・learning.html のリンクと表紙を差し替え（PR #51・本番）。⚠️ `seed_v21.cjs` が読む `~/Projects/kjk-wt-warehouse` は 11/7 に消えた。作業用 worktree `~/Projects/kjk-wt-videos` とブランチ `docs/videos-1108` は 11/8 に削除（main に入っていない変更0件を確認のうえ）
- **告知（11/8・次田さんの「3通とも送って」）**: TM `spaces/AAQAsxvbafY/messages/l3h7MAVDPn4`・PM `spaces/AAQAkcdopcA/messages/-niaBS1DVV0`・社内ポータルに 11/8 の項目を追加して公開（次田さんの「代わりに押して」）。文面は `06_介護情報基盤事業/動画_研修動画全編_20261101/お知らせ・投稿文_下書き.md` §E
- **新メンバー 辻 構平さん（つじっち・熊本・kohei-tsuji@）**: TM のメンバーを確認／CRM は 10/25 から練習生、空だった chatUserId を設定／TM にウェルカム（11/8 14:31・`dc_YbHbGyXc`・Chat 送信台帳に記録。「@tadakayo.jp」は投稿ツールがメンションと読むため全角「＠」で送った）
- **バッジ（11/8・次田さんの了承）**: 石田 美奈・若杉 翔太のバッジ（10/18・認定 石田祐樹・特別裁量）を CRM のバッジ台帳に記録し、お二人を CRM にスタッフとして登録（chatUserId 設定）。バッジ保持者 20人（特別裁量19・評価シート1）・トレーナー8人・練習生27人
- **バッジ制度のMTG（11/8 20:00・法人経営室 宮崎さん主催）用の資料**: 3段階（練習生→サポーター→トレーナー）・これまでの流れ・人数・ルールブック案 v0.8 とぶつかる点（OJT受講者と育成コースが無報酬）・育成計画・チェックリスト。正本 `06_介護情報基盤事業/組織体制_素案_20261018/バッジ制度_3段階のまとめと育成計画_20261108.md`、配布 PDF は `00_outbox/バッジ制度_3段階のまとめと育成計画_20261108/`。**トレーナーの条件（次田さん案 11/8）**: ①伴走10件 ②セミナーへの登壇（タダスクを含む） ③標準スライドを使ったセミナーの開催 ④Windows＋Android＋iOS（Mac は任意）。MTG の結論の反映は未
- **脇山 由愛さん・柴田 裕治さんの評価を蜂須賀さんに依頼（11/8・次田さんが文面を渡した）**: 脇山さんはバッジあり（特別裁量）だが育成・OJT の記録なし、#331 Reir Chihaya を担当中 → 蜂須賀さんが #331 に OJT で同行し評価シート。「独り立ち可」になったらバッジの根拠を評価シートに付け替える（Claude 側）。柴田さんは練習生で育成コース未着手 → STEP1〜5 → OJT → 評価シート → バッジ → ロールをスタッフに（Claude 側）
- stash `warehouse-local-HANDOFF-20261025`（#306 湖水荘を三上さんへ依頼中、の2行）は、#306 の担当が三上さんになり済んでいたので 11/8 に捨てた（stash は0件）
- 見直しで出た残りの改善案（未着手）: ④案件の画面からその場で出荷を依頼できるようにする（中）⑤依頼する人向けのカード式の入口（倉庫画面と同じ考え方・中〜大）。全体では、案件詳細のタブ9つ・一覧の絞り込み11種・案件と出荷の状態が別々、も分かりにくさの元
- **AB Circle への支払い（11/8 確認・未払いかは銀行／会計で要確認）**: ①IN02-2600725（11/2・PO-2026-0054・CIR315A 1台＋送料・SH-0140 の直送分）税込 5,137円（計算値）②IN02-2600744（11/6・PO-2026-0055・CIR415A 125台・滋賀の倉庫へ）税込 969,375円。合計 974,512円。条件はどちらも「30 Days End of Month」＝**12月末ごろが期限**。8/19 送付分は入金済み（11/6 のメールで先方が確認）。CRM は仕入れ先への支払いを記録しない（発注書は「送付済」のまま）。経理（会計係）への支払い手配の依頼は未
- ログインの認可ドメインから、過去のプレビュー用10件を 11/8 に外した（15→5件）。残しているのは LP・CRM の本番4件と `kjk-tadakayo--tadamen-mock-zf52mgvf.web.app`（タダメン活動ダッシュボードのモック。統合MTG待ちのため）
- プレビューで実機確認するときは、Chrome（Claude in Chrome）でログイン前に `localStorage['crm.mode']='practice'` を入れると、確認の窓なしで練習モードで開ける

## ⏸ 保留中・次田さんの返事待ち（2026-11-01 記録「後で対応する。覚えておいて」）

**次に「再開」したら、まずこの2件を次田さんに聞き直す。**

1. **CRM対応ゼロ化 #5 いきいきケアサポート（千葉県大網白里市）の進め方**
   - 状況: 10/9 に先方から A希望の返信（ケアプー ↔ カナミックの件の質問つき）。以後、当方から未返信（Gmail・CRM とも）
   - 選択肢: ①（推奨）お詫び＋回答のメールを先に送り、TM へ Chat で近くの担当の調整を依頼する（両方の文面を見せてから送る）／② 先に Chat で担当を決め、担当から返信してもらう
   - 終わったら次は古い順に #13 アンドリング → #48 尚古園 → #54 はうすか → #84 コレカラ → #183 咲くら（栃木県佐野市）→ アーク #53/#62/#65（藤田）→ 高崎グループ（#15/16/17/20/106）→ 残り（未割当83件・先方が最後34件）。提示は「場所を先頭」「Chat 投稿で調整を依頼する」選択肢を必ず入れる
   - 10/31 時点の集計: 有効 294／未割当 83／先方が最後 34／新規・確認中で発信なし 33（台帳 `docs/CRM対応ゼロ化_台帳.md` は 10/21 のまま・未更新）
2. ~~教育系動画の見直しセッションの判断事項3~~ → **11/01 に決着**。7本作り直し・全編を YouTube 限定公開（https://youtu.be/lw3mbKDGHMM ）・CRM と Storage 本番反映・PM/TM 投稿・社内ポータルのお知らせ公開まで済み。**残り＝倉庫ロールの U3・U6 追補（PR #9 が main に入ってから）**。PR #9 のマージは次田さんの判断待ち
3. **蜂須賀さんの「11/10 の宿泊先は？」に未回答**
4. **ケアプー統括セッションからの FAQ 依頼（証明書エラー）に未返信**（下の持ち越し参照）

## 2026-10-31〜11-01 の対応

- **宛名ラベルを 縦14.5×横12.5cm に改修（千晶さんが郵便局に確認した要望）** — PR #33 を main にマージ（`dd2592c`）・プレビュー確認のうえ**本番反映済み**
  - 並びを お届け先 → ご依頼主 → 品名 に変更。台数は品名の欄に大きく表示（48pt）
  - 印刷時（A4幅 ≒794px）にラベルが190mm幅に広がる不具合を `@media print` で寸法を固定して解消（実測 125.0mm）
  - 長い住所は `fitLabel()` で文字を最大0.7倍まで縮める。それでも入らないときは警告を出し、印刷前に確認を挟む
  - 千晶さんへの返事は OP のスレッドにメンション付きで送信済み
  - 作業ツリー `~/Projects/kjk-wt-qty`（ブランチ feat/letterpack-label-size・マージ済み）は片付けてよい
- **#383 は新垣さんの担当になった** → CRM に反映済み（#181 いーとまんは同じ事業所で未割当）
- **CRM対応ゼロ化を再開** → 上の「保留中」1 を参照
- **ケアワークス有限会社 #384〜386（山梨県甲府市）の担当を青柳久実さんに**。オンラインサポートは藤田博之さん（各案件にメモ）。青柳さんに独り立ちバッジ（特別裁量）を付け、ロールを 練習生 → スタッフ に変更
- **安藤貴世さんにも独り立ちバッジ**（特別裁量・11/01）
- **11/8〜12 九州訪問（蜂須賀さん報告）**: 11/8 八代・11/9 佐伯 #304・11/10 大分2事業所・11/11 指宿。わっきぃ・ハッカの独り立ち予定。**蜂須賀さんの質問「10日の宿泊先は？」に未回答**
- **教育系動画の見直し**は別セッションで進行中（PR #9）→ 上の「保留中」2 を参照
- **FonLog Free の紹介動画を2本作成（11/01）→ 11/04 に v1.2 へ差し替え** — FonLog Free は **AUTOCARE（九工大発ベンチャー・タダカヨのスポンサー）の製品**。279 の商品ではない。279 には触れない
  - **現行 v1.2（YouTube・限定公開・自動字幕は削除済み）**
    - ① メンバー向け（伴走支援の最後にフライヤーを渡す理由とポイント・135秒）https://youtu.be/7UJ7Z6ofzog
    - ② 事業所向け（「無料で記録が書けるソフトのご案内」・男女の掛け合い・スポンサーには触れない・116秒）https://youtu.be/T1M5RP3oSEQ
  - **一般公開は「まだ」（11/01 次田さん）**。公開するときは Studio で公開範囲を「公開」に変えるだけ
  - v1.2 の変更点（11/03 AUTOCARE 岸田さん→藤田博之さん経由の指摘）: はじめかたの説明を「公式LINEを友だち追加したら、メニューの【受け取る】をタップ → FonLogポータルが開く」に。字幕・読み上げ・画面の見出しを直し、概要欄の目次も付け直した
  - 旧版は**すべて非公開**: v1.0（zKkISU0nIkw・2k0u8GKadPo）＝「NPO法人タダカヨ」の読みが不自然だった／v1.1（rfufjPNXLic・m4OzJQPry0g）＝「受け取る」の修正前。v1.1 の読みは「エヌピーオーほうじん タダカヨ」で文の途中に置く（文頭だと「戦」と聞き取られる）。**藤田さんには v1.1 の URL を 11/01 14:04 に送ってある。v1.2 の URL は未連絡（次田さんが Chat で連絡する）**
  - 申告: AI の使用＝はい／有料プロモーション＝いいえ（次田さんの判断）／子ども向けではない
  - 成果物: `00_outbox/FonLogFree紹介動画_20261101/`（v1.2 の mp4・台本.md・サムネイル。v1.0・v1.1 は `_旧版/`）https://drive.google.com/drive/folders/120zT6hVHcxBnbxVvBOIfZ9u_sTx2UeXV
  - 作り方の正本（台本・合成・音声のスクリプト・概要欄）: `~/Projects/tadakayo/06_介護情報基盤事業/FonLogFree紹介動画/`（README あり）

#### 11/01 午前〜午後（このセッション）
- **青柳さんの評価シート**: #384（ケアワークス）にひも付けて作成（8項目すべて◎・OJT合格・独り立ち可・トレーナー次田・11/01・コメント「初回は、トレーナーがリモートでサポートできる体制をとり、安心した環境で対応ができるようにする。」）。実施の記録（performance）は作っていない＝案件の「当日」タブには評価カードが出ない（バッジ台帳には出る）。青柳さんのバッジの根拠を評価シートに付け替え
- **TM 投稿**: 青柳さん・安藤さんのバッジ取得のお祝い／安藤さん（STEP1・5 が残り）と藤田さん（評価シートの記入）へのお願い
- **藤田さんへの訂正（TM スレッド・12:34）**: 評価シートは「伴走支援」タブではなく **「当日」タブ**。先に「実施の記録」を区分「トレーニング（トレーナー立会い）」で保存すると下に評価カードが出る。動画 https://kjk-tadakayo-admin.web.app/videos?v=L-T を案内。藤田さんの返事待ち
- **入隊（練習生として CRM 登録＋TM で歓迎・育成コースの紹介）**: 東川信一さん（にこにこ・shinichi-higashikawa@）／渡邊陽子さん（ケイト・yoko-watanabe@）。渡邊さんが TM のメンバーか未確認
- **#392 居宅介護事業所 彩葉（山梨県甲府市）** → 担当 青柳さん
- **宮古島市福祉機器展（10/31・11/1）の受付分を CRM へ**:
  - #393 にこにこプラン／#394 福祉用具店こころ／#395 デイサービスひまわり（Web申込・受注確定）
  - #396 宮古島徳洲会病院 居宅（楓を使用・介護情報基盤が必要か相談）／#397 老健 シルバーケア悠悠（名刺・yuuyuu99@miyako-ma.jp）を新規登録（確認中）
  - #398 訪問看護ステーション みどりの和（株式会社may）を新規登録し、見積 EST-2026-0230（BT3台・64,000円・自己負担0円）を作成。介護情報基盤の案内＋見積書PDF＋宮古島版の案内を **次田さんの Gmail から 13:24 送信**（CC kjk-staff）
  - 6件とも**担当は未割当**（TM で島袋さんにメンションして募集済み）
- **「楓」（ソフトウェア・サービス）の調査**: ケアプランデータ連携のベンダ試験 V4（2026-10-28公表）で D1〜D7 すべて完了。介護情報基盤への対応表明はメーカーのページに無し。ポータルの対応一覧は未確認
- **隊長・副隊長会議（11/01）の報告**: 報告文 `06_介護情報基盤事業/隊長副隊長会議_報告_20261101.md`・グラフ付きPDF `00_outbox/隊長副隊長会議_介護情報基盤を広め隊_20261101/`。数字の誤り5か所を直して差し替え済み。**毎月の報告はスキル `介護情報基盤_隊報告` にした**（279-claude-config に push 済み）
- **テーマソングの約1時間版**: `00_outbox/テーマソング4曲_約1時間_20261101/`（ケアプー・きばん・つなごう〔ラップ〕・みやこじまのやさしさ）。新しい2曲は **Mureka 製・所有証明の名義は 279 アカウント**（`06_介護情報基盤事業/テーマソング_20261101/`）
- **宮古島市福祉機器展のダイジェスト動画 v1.1**（2分03秒・表彰式を厚く・来場者と受賞者の顔はぼかし・集合写真は使わない）: `00_outbox/宮古島市福祉機器展_ダイジェスト動画_20261101/`・YouTube 限定公開 https://youtu.be/bcepQ-OaIxY 。**本来はケアプー事業の作業**（次田さん）→ 記録は `02_ケアプー事業/沖縄県_2026/05_周知・広報/20261101_宮古島市福祉機器展_ダイジェスト動画/`。宮古島市へのお礼メールは **ケアプー統括セッションが15時以降に送る**（自動字幕の削除→送信前ダイジェスト→次田さんOK）

### 持ち越し（ここ数日の分）

- ✅ PO-2026-0051（CIR415A 100台）: 10/31 にロジ着の連絡あり → 11/01 に入荷登録（ロジ 8 → 108台・全体 180台）
- ✅ SH-0140（#344 ケアプラン ウィル）: AB Circle 直送に切り替え済み（PO-2026-0054・10/30 送付）。AB Circle が 11/2 に佐川 358508211891 で出荷 → 11/8 に CRM を発送済に更新（発送日 11/2）。在庫締めシートの注記は不要になった。AB Circle の請求書の支払いは下の「AB Circle への支払い」を参照
- W&W #155: 島田さんから手渡されたら記録する
- 沖縄県 11/20 の資料: 11/11 までに骨子。宮古島の機器展の報告もあわせて
- 11/3 PM への書面報告
- #206 の住所を確認する
- ケアプー統括セッションからの依頼（証明書エラーの FAQ を CRM と kjk ポータルに入れる／ケアプー記録の FAQ と合わせて正本をどこに置くか）→ 次田さんに確認してから返事する。まだ返事していない
- ✅ 未コミットだった docs と `.gitignore` は PR #44 で main に入れた（11/7）

## 2026-10-24 伴走支援者の育成コース（PR #10・#11 を main にマージ・**本番反映済み** 2026-10-24 19:47 JST）

- **決まったこと（次田さん 2026-10-24）**: 提案 `docs/伴走支援者育成プログラム_提案_20261024.md` のとおり。7ステップ（はじめに→介護情報基盤→手順→CRM→練習モード→ロールプレイ・見学（任意）→OJT＝評価シート→バッジ＝独り立ち）。約束10項目と相談先（担当トレーナー → PM の Chat）・報告先（その日のうちに PM の Chat ＋次田さん）は確定（`docs/動画B_伴走支援者の約束_項目案_20261024.md`）
- **作ったもの**: `/learning.html`（育成コース）・`learningProgress/{メール}`（本番DB・本人だけ書ける・練習生も可）・確認テスト30問 `admin/js/learning-quiz.js`・練習課題の自動判定・評価シートに進み具合の1行・バッジ付与後に練習生ならロール変更の案内・動画マニュアルを2区分に（ガイドブック PART0〜3・ご案内・新しい動画2本を追加）
- **新しい動画2本**（制作フォルダ・Git 管理外）: `06_介護情報基盤事業/動画_育成_伴走支援者になるまで_20261024/`（2分30秒）・`動画_育成_伴走支援者の約束_20261024/`（3分49秒）。次田さんの声（eleven_v4・0.95）。B 冒頭の「タダカヨは」は STT が「戦いは」と誤認したが Gemini の聞き取りは「ただかよは」
- **検証**: 単体テスト全部・ルールのテスト（エミュレーター 144/144 ほか）・Codex レビュー6回（指摘はすべて修正）・独立検証（8項目合格）
- **本番反映の記録（2026-10-24・次田さんの「最後まで実施」の指示で実施）**: ① Storage `training/` に動画7本（guide-part0〜3・guide-annai・learn-intro・learn-pledge の mp4/vtt 14ファイル）② firestore.rules を ruleset `253300e2-ffa3-4d29-a81f-b5b771c49224` で反映（直前の ruleset は `7713c823-8279-46e5-a7fe-03110234b1a6`＝戻すときはこれ）。本番のルールとリポジトリが一致することを照合 ③ Hosting admin: プレビュー `learning-1024` で全97ファイル一致を確認 → live（version `6fb51e88a76a0a42`）。live も全97ファイルが main と一致。④ 本番で次田さんのログインのまま育成コース・動画マニュアルを表示し、動画B が Storage から読めること（3:48）を目視で確認
- **2026-10-25 追加: 育成コースの使い方の動画2本を本番に掲載**（次田さん試聴・了承）: 動画マニュアル「伴走支援ガイド」の先頭に L-0「育成コースの進め方（新人の方へ）」2分27秒・L-T「新人の見守り方（トレーナー・管理者の方へ）」1分56秒（PR #16）。次田さんの声（eleven_v4・0.95）・架空データ（撮影用エミュレーター）・字幕は焼き込みで vtt なし。制作フォルダは `06_介護情報基盤事業/動画_育成_コースの進め方_20261025/`（台本の生成 `build_scenes.py`・撮影 `cap_*.py`・架空データ `seed.cjs`）と `動画_育成_新人の見守り方_20261025/`。Storage `training/learn-course.mp4`・`learn-trainer.mp4`（`sync-training-videos.py --only course trainer`）。Hosting admin は main `b658dfd` の作業フォルダから出した: 版 `21bdf79e1f5d0682`（戻すなら `6fb51e88a76a0a42`）。本番と比べて変わったのは `js/video-catalog.js` だけ（130件のハッシュ照合）。本番で2本とも再生できることを確認。✅ 同日に見つけた不具合（縦の低い画面で左メニューの下〔マニュアル・育成コース・動画マニュアル・ログアウト〕に届かない。スマホのドロワーも）を直して本番反映（PR #18・次田さん確認後）: メニュー（`.sidebar-nav`）だけをスクロール、練習モードの帯の高さを `--mode-bar-h`（mode.js）で引く。Hosting admin 版 `cbfee8c11caf3742`（戻すなら `21bdf79e1f5d0682`）。本番と比べて変わったのは `css/crm.css`・`js/mode.js` だけ。本番（高さ801px）で育成コースまで届き、ログアウトが常に見えることを確認
- 反映前の確認: 本番の画面（91ファイル）とルールが、反映前の main と完全に一致していた＝今回の分以外は出ていない
- **当時の手順（記録）**: ① `zsh -ic 'gcp tadakayo && python3 scripts/sync-training-videos.py --only g0 g1 g2 g3 annai intro pledge'`（Storage `training/` へ）② firestore.rules のデプロイ ③ Hosting のプレビュー → 確認 → 本番。倉庫ブランチ（warehouse）も `firestore.rules` の `isRegistered()` を変えている（別の箇所なので衝突しない見込み）
- **残り**: 単元1・2・7 は9/14の画面のまま（撮り直しは改修が落ち着いてから）。ご案内動画の正本が共有ドライブに無い（制作フォルダの out.mp4 を使用）

## 2026-10-21 CRM改善（全項目を実装・未コミット・本番未反映）

- **統合マージ（10/21）**: main（テストモード・Node 22）を crm-ship-request に取り込み、両方が共存するように直した（push 前・司令塔の確認待ち）。
  requireStaff が練習生（trainee）も拒否（rejectTrainee は notifyShipment だけに残す・aiAssist も対象に）／通知トリガーは `database:"(default)"` を明示＝練習DBでは動かない／
  代役に staffAcceptQuote・previewDailyFollowup を追加、notifyShipment・reviseQuote の代役を依頼済（requested）に対応／bank-import.js を fs.js 経由に／
  練習DBのルールで _notifyLog を閉じる／emu.js が練習DBもエミュレーターにつなぐ／練習の初期データに依頼済の出荷を1件追加（出荷5件）。

- 設計 `docs/CRM改善_設計_20261021.md`（§9 判断16点は次田さん決定済み・§12 実装後の変更点）。出荷の二段階化（案B）・在庫バグ3件・担当通知・日次まとめの担当別化・署名完了通知・電話受注の受注確定・完了の警告・重複警告・入金明細CSV取り込み・権限（appConfig管理者のみ・requireStaff）・マニュアル。
- 検証: 単体テスト14本・ルールのテスト（エミュレーター）31/31・26/26・E2E 81項目すべて合格。Codex レビュー3回・独立レビュー1回の指摘は修正済み。
- **本番前に要るもの（次田さんの承認）**: ①コミット・push ②fn-ai-sa に roles/datastore.viewer（付けないと AI アシスタントが止まる）③fn-batch-sa に roles/eventarc.eventReceiver・トリガーの region と Firestore のロケーションの確認 ④Functions を先に `--only "functions:…"` で列挙して反映 → previewDailyFollowup で文面確認 → Hosting ⑤利用者に Chat ID を入れる（chat_write.py の who で23人分取得可）⑥銀行の入金明細CSVを1つ預かる
- crm スキル（Claude）で担当を変えるときも assignedBy・assignedAt を書かないと担当通知が出ない（スキル側は未対応）。
- 業務フロー図（改修後）: `docs/CRM業務フロー図_改修後_20261021.md/.html`、PDF（A3）は 00_outbox/CRM業務フロー図_改修後_20261021/。

## 2026-10-21 CRM対応ゼロ化プロジェクトの途中経過

- 台帳 `docs/CRM対応ゼロ化_台帳.md`（未コミット・ブランチ `crm-ship-request`）の **§N に「実施済み／未実施」を一覧**にした。続きはここから。
- 済み: チャットで決まった担当14件＋#288 をCRM反映／島袋さんをCRM利用者に追加／連絡リスト作り直し（新URLは台帳）／連絡係3名に編集権限／Chat 読み取り・投稿の道具（`_tools/chat_read.py`・`chat_write.py`）
- 未了の中心: 申込済み6件の残り（#252・#254・#255〜#257）／お詫び後・担当未割当の残り／しんあい8件／出荷の二段階化（案B）の実装
- **再開の先頭は #252 日本フレンズ（東京都世田谷区）。案件を出すときは場所を先頭に、担当・調整先の選択肢に「Chat 投稿で調整を依頼」を入れる**
- Chat への投稿は文面を見せてから `--send`（実際の送信はまだ1通もしていない）

## 2026-10-19〜20 の対応（PM打ち合わせの決定を受けたCRM改修・本番反映済み・main `53c5413`）

| # | 何 | 状態 |
|---|---|---|
| 改修（第1〜3波） | 初期連絡5営業日（年末年始12/29〜1/3休み）／Chat投稿先4つ（CRM通知・PM・出荷指示・経理、有効/停止・テスト送信）／通知に地域／発送済で出荷指示（notifyShipment）／宛名印刷A4（ライト青・プラス赤）／追跡番号の写真／請求書の発行日入力・支払期限＝発行日＋14日（net14・次の発送から）／失注の理由・訪問予定日・事業所マスター | 本番反映済み（Functions 7・storage.rules・Hosting）。Storage→Firestore の IAM（`roles/firebaserules.firestoreServiceAgent`）付与済み |
| 実地テスト | テスト出荷 SH-2026-0083 で出荷指示（OP_出荷依頼（カードリーダー）に到着）・宛名印刷・写真の追加/削除・請求書の発行日→期限再計算を確認 → キャンセル（誤登録）で在庫を戻した | 済 |
| Webhook | CRM通知＝TM_介護情報基盤普及推進室（伴走支援申し込み通知）／PM＝以前の通知先（AAQAkcdopcA）／出荷指示＝OP_出荷依頼（カードリーダー）／経理＝従来。4つともテスト送信が届いた（次田さん確認） | 済 |
| 見積書の書式 | 宛先を2行（法人名／事業所名＋御中）、発行元の担当＝案件の担当営業（未割当は次田芳尚）、明細を単価・金額つき（料金の正本 estimate-pricing.js で出し、quotes.amounts と一致するときだけ）、1ページに収める、長い事業所名は12.5ptで1行 | 本番反映済み。決まりは ENGINEERING_NOTES §16 |
| 栄寿園の見積 | 案件 #299（入所 EST-2026-0144・55,000円）＋#300（短期入所療養介護 EST-2026-0145・64,000円）。助成金要綱 第4条で上限を合算（申請は事業所番号ごとに1回）。砂川様と施設のメールへ送信（10/20 01:25・Gmail ID 1a154fb8f0f87dbc） | 送信済み・ケアプー事業セッションへ連絡済み |
| マニュアル・動画 | アプリ内マニュアルを改装（目次・検索・画像13枚）、動画「単元9 10月の改修のお知らせ」（5分10秒）を CRM と共有ドライブに公開、PMスペース（--space kiban）に告知 | 公開済み |
| 二重発送の防止 | 発送済にするとき「出荷指示を送らない（記録だけ残す）」。案件が伴走支援実施済(8)以降なら既定でチェック | 本番反映済み（`ebbab51`→main `53c5413`） |

### 次にやること
1. 宝生苑5件（#190〜195・藤田さん）・さくらんぼ（#211・蜂須賀さん）の下書きは、届いていれば「出荷指示を送らない」のまま発送済にしてよい（Chatで「押さないで」と伝えていた件は解除してよい）
2. 未発送の下書き31件の担当割り当て（Chat に一覧を投稿済み・次田さんが貼る）
3. ~~担当の絞り込みの本番反映~~ → 10/20 に main `9a43d8c` を本番反映済み（**main と本番は一致**。今後の作業は origin/main から始める）
4. 学習用テストモードは**本番反映・main マージ済み**（10/21・下の「2026-10-20 の対応」）。Functions は Node 22 に移行済み
5. 10/12 の「発送を依頼する」通知（下の節）は、出荷指示（notifyShipment＋出荷の投稿先）でおおむね実現済み。保管場所ごとの通知先が必要かだけ残る

### ハマりポイント
- 本番の Hosting は作業フォルダをそのまま出す → **未検収のファイルを混ぜない**ため、コミットを `git worktree add` した別フォルダから `deploy-hosting.mjs` を実行した
- Google スプレッドシートへの貼り付けは cmd+v が効かない → `ClipboardEvent('paste')` を activeElement に送る（memory 参照）
- `codex review` は ChatGPT アカウントでは `-c model="gpt-5.3-codex"` が使えない → 指定なしで実行

## 2026-10-20 の対応（担当の絞り込みと並び替え・学習用テストモードの設計）

| # | 何 | 状態 |
|---|---|---|
| **担当の絞り込みと並び替え** | 次田さん依頼（カンバンに「自分の担当だけ」→他の画面にも・並び替えも）。カンバン・案件一覧・ホーム・事業所・出荷・請求・入金の5画面に「担当：全員／自分／未割当／人」と「並び：」。ブランチ **`crm-assignee-filter`**（main b2000e3 から）。テスト27項目＋既存3本 合格・構文6ファイル OK | ✅ main `bf1864c`。**10/20 02:0x に main `9a43d8c` を本番反映**（CRM改修セッションが main と本番の食い違いを解消するため。カンバンで 全員229件→未割当95件→全員229件 を確認） |
| アプリ内マニュアル（manual.html） | MANUAL.md と同じ内容の節「自分の担当だけを見る・並び替える」（`#s-assignee`）を、改装後の manual.html に追加（`9a43d8c`） | ✅ 本番反映済み |
| **学習用テストモード**（議事録 T034・計画書 #11） | **実装済み（ブランチ `crm-test-mode`）**。設計・決定は `docs/テストモード設計_20261020.md`（案C＝練習専用DB `practice`／全画面・外部送信は送ったことにする／職員は切替・新人は「練習生」ロールで固定／ログアウト・毎晩3時・管理者ボタンでリセット／架空データ）。テスト: 漏れ検査47・seed 368・ルール111（エミュレータ）・構文35ファイル・Codex 5回目で指摘0（1〜4回目の計11件を修正） | ✅ コミット `45b9c85`（ブランチ crm-test-mode・push 済み・main 未マージ）。**①DB作成 済み**（10/20 09:37 JST・`practice`・asia-northeast1・空・ルール未反映＝画面からは読み書きできない状態）。**②ルール 済み**（10/21 01:47〜01:48 JST・本番 Firestore ruleset `18f754ad`（戻すなら `5e832de9`）／練習用DB `cloud.firestore/practice` ruleset `d7fda9f1`＋インデックス5／Storage ruleset `dafae8a3`（戻すなら `751040a3`）。3つとも本番から読み直して一致。⚠ 2DB配列の firebase.json では `--only firestore:rules` が何も反映しない・`firestore:(default)` は本番インデックスも出す → 本番ルールは一時設定ファイル（firestore だけの単一DB）で、練習用は `--only firestore:practice` で出した）。**③Functions 済み**（10/21 01:51 JST・13個を --only で名指し：新設 resetPractice・nightlyPracticeReset（fn-batch-sa）＋練習生を拒否する11個。ほかの7個は不変を確認。戻すなら main `21fe364` の functions から同じ11個を出し直し、新設2つは削除）。（③の直後は毎晩3時のスケジュールを一時停止していた＝④の承認前に自動で初期化が走らないため。④で再開済み）**④初回初期化 済み**（10/21 01:55 JST・スケジュールを再開して `gcloud scheduler jobs run` で即実行。ログ: 事業所12・案件12・活動24・見積5・出荷4・認定事業者1・商品3・保管場所3を書き込み＝68件。設定に Webhook・URL・@tadakayo.jp・印影なし、保管場所は架空の届け先。本番の件数は前後で不変）。**毎晩3時のスケジュールは再開済み（ENABLED）**。**⑤管理画面 済み**（10/21 02:03 JST・コミット 1e4f062 だけの作業フォルダから `deploy-hosting.mjs --target admin --live`。版 `cf0c9b9ace5eefed`（戻すなら `df9da8966ce537b3`）。配信114件がコミットとハッシュ一致）。**本番確認（次田さんの Chrome）**: 本番カンバン232件・練習データ混入0／動画マニュアル・見積PDF（Storage）読める／練習モード→帯・練習データのみ16件／テスト送信→「送っていません」・練習の設定は Webhook 空／見積作成の代役→練習DBに EST-2026-0005（64,000円）・本番件数不変・practiceSent 1件／本番に戻る→232件。**不具合1件**: CRM のタブを複数開いていると「あなたの担当」が4件できた（全タブが同時に練習モードへ読み込み直して各自が作った）→ 人ごとに決まった ID（UID）＋トランザクションで「無ければ作る」に修正（`7ac60e4`・Codex 指摘0）→ **管理画面に再反映**（10/21 06:20 JST・版 `d3ff4e09ea77c95f`・114件ハッシュ一致）→ **タブ2つで確認: 「あなたの担当」は A・B の2件だけ**（両タブとも練習モードに切り替わり、本番に戻すと両タブとも232件に戻る）。毎晩3時の自動初期化は 10/21 03:00 JST に正常終了（ログで確認）。✅ **10/21 に crm-test-mode と crm-node22（Node 22・`d74b1fd`）を main にマージ**＝main と本番（管理画面・ルール・Functions Node 22）が一致。残り: ログアウト時の片付けの実機確認（ログインが切れるため未確認）。ログアウト時の片付けは未確認（ログインが切れるため） |
| アプリ内マニュアル（テストモード） | manual.html に節「練習モードで操作を覚える」（`#s-practice`）を追加（MANUAL.md と同じ内容）。テストモードの Hosting 反映と一緒に出る | ⏳ |
| **ルールの穴の修正**（users を誰でも書けた） | ブランチ `fix-users-rules`（origin/main 1cca377 から）。`firestore.rules` 末尾の catch-all の書き込みから users・leadTokens・supportBadges・supportEvaluations を除外。テスト 26/26（変更前は穴の9件が落ちる）。テストモードのルールと自動統合でき、統合後も 111/111 | ✅ main `21fe364`・**本番の Firestore ルールに反映済み**（10/20 10:09 JST。本番から読み直して一致を確認。戻すなら直前の ruleset `0222ee0f-adc4-49f0-8bd6-9be36c17a6a2`） |

### ⚠ 期限つき（2026-10-21 判明）
- **Functions の実行環境 Node.js 20 は 2026-10-30 に提供終了**（3回目の反映で警告が出た）。それ以降は Functions を反映できなくなる → `functions/package.json` の engines を Node 22 にして全 Functions を出し直す作業が要る（firebase-functions も古いと警告）

### 合意事項（蒸し返さない）
- テストモードは案C（別データベース）。練習場は全員で共有（1人1つにすると全クエリに条件を足すことになり漏れの危険が大きい）
- 担当の絞り込みの選択肢は案件データから作る（職員は users を一覧で読めないため）

### 次にやること（2026-10-12 追記・**保管場所ごとの「発送を依頼する」通知**／仕様決定待ち）
- きっかけ: 滋賀のロジスティクスセンターから発送するとき、**CRMにはセンターへの通知（依頼）の機能が無い**（次田さんが確認）。当面は藤田さんへチャットで依頼 → CRMで「発送済」。
- 案: 出荷の画面に「**発送を依頼する**」ボタン。保管場所ごとの**通知先**（滋賀＝藤田さん ほか沖縄・宮崎）へ、送付先・品番・台数・希望日・送付状/宛名PDFを送る。送った日時・宛先を出荷に記録（二重依頼の防止）。
- **決めること**: ①通知の手段（メール／Google Chat／両方）②送るタイミング（ボタンで手動を推奨／確定で自動）③各保管場所の通知先アドレス ④送付状・宛名のPDFを添付するか
- ⚠ 藤田さんのアドレス要確認（yukihiro-fujita@ か hiroyuki-fujita@ か。確認できているのは hiroyuki-fujita@tadakayo.jp）
- 工数の目安: 半日〜1日（関数・保管場所の設定・出荷画面のボタン・テスト）。本番はプレビューで確認してから（rule05-3.5）。テストは実際に依頼が飛ばない宛先で。

## 2026-10-06〜07 の対応（資料ライブラリ公開・サトウ株式会社13件・国保中央会の回答・/crm スキル）

| # | 何 | 状態 |
|---|---|---|
| **資料・動画ライブラリ公開**（10-06） | kjk.tadakayo.jp に `/library`・`/terms`・`/permission` を公開（© NPO法人タダカヨ・事業所以外は活用許可の連絡・個人情報保護方針への同意つき）。ガイドブック導入編30p／活用編38p の公開版PDF。PR動画（YouTube https://youtu.be/Hyupn0EGmP8・クリック再生）をトップのバナー下と /library に掲載。「タダトモ」と認定マークは名称未決定のため一時非表示（画像は残す） | ✅ 本番 |
| ガイドブックの個人情報差し替え | 画像に個人情報が写っていた → 公開版・苫小牧ポータルPDF・共有ドライブPDFを差し替え（ケアプー課題一覧 #71）。**元の Google スライドはケアプー事業側の修正待ち** | ⏳ |
| **サトウ株式会社（沖縄）#212〜#224** | 13事業所×サービス（貸与＋販売／西原は貸与のみ）を案件登録。区分「その他」・BT1台・各 ¥42,000（EST-2026-0061〜0073・自己負担0・メール通知OFF）。`quoteGroupId=grp-satou-okinawa-20261007` で合計見積書が出る。金城様へ見積書PDF（合計1＋各13＝14p・角印あり）＋ KJKサイト／ケアプー事業との違い／申込代理を**メール送信済み**（送信元は yoshinao-tsukuda@、CC kjk@。Gmail連携から差出人を kjk@ にできないため）。CRMに電話（発信）とメール（送信）を記録。台帳 `06_介護情報基盤事業/outbox/送信台帳.csv` | ✅ |
| **西原の特定福祉用具販売を追加（10-08）** | 金城様がメール・電話で「西原営業所も販売を実施」と連絡 → **#227 西原営業所（特定福祉用具販売）**を登録（#225・#226 は別件で埋まっていたため #227）。見積 **EST-2026-0076**（¥42,000・自己負担0・通知OFF）。合計は **14件 ¥588,000**（見積番号は 0061〜0073・0076。0074・0075 は別件）。PDFを14事業所分（15p）に作り直し、**金城様へ返信メール送信済み**（スレッド返信・CC kjk@・Gmail ID 1a1193e367fd6abe）。台帳・CRM（#224・#227 にメール、#227 に着信とメール受信）記録済み。名護営業所から着信があった件は金城様に確認し「同様の内容」で解決 → #220・#221 に記録 | ✅ |
| 見積書の「担当」表記 | 見積書PDFは固定で「担当: 佐藤拡史」（`quote-doc.js` 159行・`quote-group-doc.js` 223行）。次田さん担当の案件でも変わらない | ⏳ 直すか未決 |
| **国保中央会の回答**（10-07） | 受付 20261005-00120190：**みなし介護事業所でない保険医療機関は介護WEBサービスを使えず、設定を頼んでも主治医意見書の助成は対象外**。台帳に記録、基盤スペースへ共有済み | ✅ |
| 追加問い合わせ（10-07 18:45） | 受付 **20261007-00120902**：「保険医療機関の指定があり別段の申出がなければ、みなしか／両方の助成が使えるか／例外と介護事業所番号の確認方法」。**回答待ち**（kjk@ に届く） | ⏳ |
| 医療機関向け資料①②の修正 | B方式（介護WEB電送）は「みなし介護事業所のみ」・「確認中」→「対象外」・内部ガイドの確認項目に「保険医療機関の指定・別段の申出」を足す。**追加回答を待って1回でまとめて直す**（元: `医療機関向け_主治医意見書_20261005/`、`build.py`） | ⏳ |
| **/crm スキル** | `~/.claude/skills/crm/`（`scripts/crm.py`: find / show / activity / retype / status。ステータス・活動種類・流入元の決まりを記載）。活動は種類を使い分ける（電話発信 `phone_out`・メール送信 `email_out`）。見積作成は現状まだ画面操作 | ✅ 私用 |

### 次にやること（優先順）
1. 国保中央会の追加回答 → 台帳更新 → 資料①②を直す → PDFを作り直す → 基盤スペースへ共有（文面は先に見せる）
2. 滞っている問い合わせへの**お詫びと意向確認メール**（下書き `outbox/お詫びと意向確認_20261007/`。送信元の名前・送信範囲・見積もり済みの方の扱いが未決）
3. **CRMの入口**（見積作成・活動追記を権限チェック付きで呼べる関数）→ 他の人へ配る。工数は2〜3営業日の目安
4. サトウ様の返信待ち（14件の見積送付済み・申込は貴社内で検討中）。ステータスの更新（見積送付済みの段階が未定義のため未実施）
5. 🔴 **ケアプー側から引き継ぎ（2026-10-13）**: 10/8お詫びメールへの返信A 4件が未対応（伏見・支援センターケイ・Hauska・ゴールデンゲート）＋浦添トシマスター EST-2026-0044 の確認＋10/14追記（feel line田川様A・立命会大山様 見積依頼・舞風台平田様 カードリーダー提案依頼） → `docs/引き継ぎ_ケアプー側から_20261013.md`
6. 🟡 **宮古島のケアマネ協会の会合（来週・日時未確認）で使う、介護情報基盤の「簡単な資料」を作る（2026-10-14 次田さん依頼）** → `docs/引き継ぎ_ケアプー側から_20261013.md` の §5。いわきケアマネ協会向け30分スライド v0.4（`_アウトボックス/20261014_いわきケアマネ協会研修_30分スライド/`）が土台に使える

### 合意事項（蒸し返さない）
- 見積もりは事業所×サービス別（領収書がサービス種類ごとに必要なため）。福祉用具貸与・特定福祉用具販売は区分「その他」1台
- 国保中央会へのポータル問い合わせは、文面をチャットで見せて了承後に Claude が送信まで行ってよい（スキル `/介護情報基盤問い合わせ`）。送信後の文面修正はできない

### ハマりポイント
- Gmail連携（mcp__gmail__）は yoshinao-tsukuda@tadakayo.jp 固定。kjk@ 名義で送るなら画面から
- Firestore REST の `runQuery` は **POST**（GET だと400のHTML）。Python のファイル名を標準モジュール名（`grp.py` 等）にしない
- 見積書PDFをローカルで描く時は角印 `admin/images/seal-tadakayo.png` を読ませる（無いと「印鑑」の枠だけ）

## 2026-09-16〜18 の対応（チラシ再差し替え・赤ボタン・合計見積もりの案内資料）

| # | 何 | 状態 |
|---|---|---|
| 出荷一覧の赤ボタン（09-14 夜） | 請求書メールを送っても状態は発送済のまま（`invoiceMailedAt` のみ記録）。発送済の行の「請求済にする」を赤（次の一手）に | ✅ admin live `73b1925418babcc3`・commit `0dfc987` |
| チラシ再差し替え（**09-16 朝**） | 次田さんから新版（同名末尾スペース付き・08:00 版・md5 `16ede467…`）。`images/tadakayo_kjk_flyer_20260916.pdf/.jpg` に版付け直し、`_202609` は `images/_旧版/` へ。index.html の参照3か所を置換。サムネイルは `pdftoppm -r 110`（910×1287） | ✅ lp live `723fafe2f8f9c496`・commit `9fbbf41`（push 済） |
| **合計お見積もりのご案内（09-18）** | 次田さん依頼「見積書の前に付ける、法人内で決裁に出せる横長の資料（申込→助成金申請の流れ入り）」。`scripts/quote-cover/build.mjs 入力.json 出力.html` → `CHROME_EXE=… python3 scripts/quote-cover/topdf.py 出力.html 出力.pdf`（A4横・8p）。金額は `functions/estimate-pricing.js` で計算（手計算なし）。入力例 `sample.json`。サンプルPDF: `_アウトボックス/20260918_介護情報基盤_合計見積もりのご案内_サンプル/`。⚠ Python Playwright は 1223 のブラウザを要求するが未導入 → `CHROME_EXE` で `chromium_headless_shell-1243` を指す。フォントは Google Fonts をローカル描画時のみ読み込む（配布物には埋め込まれた文字だけ） | ✅ 手動生成。CRMからの自動生成は未着手（次田さんの確認後に検討） ／ ⚠ **表紙に角印は押さない**（2026-09-20 次田さん指示・`6f4a79d` で一度押したが `736c3d2` で撤去）。「角印はどこにありますか？」は**データの所在の確認**であって押印の指示ではなかった |
| **合計見積書（法人まとめ）（09-20）** | 次田さん「法人でまとめて見積もりを作った場合、合計見積書のページを作れるか」→ 設計・実装・目視テストまで（/loop 指示）。`admin/quote-group-print.html?group=<quoteGroupId>&case=<caseId>` ＋ `admin/js/quote-group-doc.js`。**所属は `cases.quoteGroupId`、最新版は `cases.latestQuoteId`**（スタッフ改版は groupId を持たないため案件側で判定）。金額は `quotes.amounts` の合算のみ。入口は見積もりカード右上と `quote-print.html` ツールバー。テスト: 本番に【削除予定テスト】3事業所を `webhookMitsumori offices[]` で作成 → プレビューで表示・合計 ¥197,500 手計算一致 → 特養を「見積もりを作る」で第2版（追加台数なし）→ 合計見積書が第2版・¥183,000 に自動切替を確認 → 並び順（groupIndex 引き継ぎ）と合計欄の折り返しを修正 → 印刷メディア表示確認 → Codex 指摘なし → 本番昇格後も同じ表示を確認 → **テストデータ14件削除・プレビューの認可ドメイン削除済み** | ✅ admin live `35c182c67deb3a26`・commit `1ff4cea`。**未決: 法人へ正式に出す番号付き書類にするか**（いまは各見積書のまとめ・通し番号なし・Storage保存とメール送付なし） |
| **単元8 動画 v1.2（09-20）** | 合計見積書の場面 s11（8セリフ・約1分）を追加し、旧「まとめ」を s12 に繰り下げ（wav は改名で流用）。撮影は本番＋【削除予定テスト】サンプル法人3事業所（DOM からタグ除去して撮影→12件削除）。`素材/build_slides.py slide11/slide12`・`台本/U8.json`・`U8_撮影メモ.md` 更新。尺 7:08→**8:14**。共有ドライブ `研修動画/CRM操作説明_全7単元/…単元8_Web申し込み_v1.2`（v1.1 は `_旧版_20260920/`・`00_索引.md` 更新）。`sync-training-videos.py --only 8` で Storage 更新、`video-catalog.js` U8 v1.2/8分14秒 | ✅ Storage 同期済み（08:03 UTC）・admin live `b62c294f9908b258`（次田さん承認）・commit `b5140a5` |
| **TAKE4 請求書 ¥43,500 の件（09-22・藤田さん報告）** | 藤田さんが当日作った出荷3件（SH-2026-0029／0030／0031・株式会社TAKE4 3事業所・訪問・通所系 BT3）が「伴走支援費を含める」オフのまま保存され、請求書がカードリーダー代のみに。ケアプラン愛（09-14）と同じ穴。**3件とも本番UIの「送付先・数量を直す」でチェックON→区分 houmon→保存し ¥64,000 に修正**（請求書ページで ¥64,000・伴走支援費・金額調整を確認）。基盤スペースへ返信投稿済み（`06_介護情報基盤事業/outbox/20260922_基盤スペース_藤田さん_TAKE4請求書の件.txt`）。**再発防止**: `prefillShipFromCase` で案件に `subsidyCategory` があればチェックを最初からON＋区分を入れる／既存出荷でチェックを入れ直したとき `restoreSubsidyFromShip` が早期returnして区分が空のままだったのを、change ハンドラで `inferSubsidyFromLinks` を呼ぶよう補修 | ✅ admin live `c6f3a2fd927e251d`・commit `c60abaf`。プレビューでの実機確認は Google の追加認証で不可 → 本番でモーダルを開いて確認（保存なし）。⚠ 認可ドメインの一時追加は削除済み |

## 2026-09-30〜10-01 の対応（沖縄3事業所・請求書の再送・帳票PDF 1ページ化・バナー依頼）

| # | 何 | 状態 |
|---|---|---|
| 沖縄3事業所の登録〜請求 | #200 えびす家／#201・#202 愛介護センター（貸与・販売）／#98 まゆの里デイ（島袋さん担当）・#203 まゆの里訪問介護。記録・当日タブ・出荷 SH-2026-0045〜0049（沖縄スマイルプラスから BT 計11台・沖縄在庫 47→36）・請求済＋経理報告・請求書メール | ✅ 完了。⚠ 島袋さんは CRM 利用者に未登録 → #98 の担当営業は未割当（請求書の担当欄が空になる） |
| 請求書の再送（10-01） | 9/30 送付分が A4 2枚（2枚目はフッターのみ）だったため、1ページ化＋助成金申請の手順（8p）を付けて5通とも再送。件名「請求書の再送と助成金申請の手順のご案内」 | ✅ mailLog 各2件（初回＋再送） |
| 帳票PDF 1ページ化 | `invoice-doc.js` の `buildOnePagePdf`（1枚の画像に描いて A4 に縦横収めて貼る）。メール添付と経理報告の両方。経理報告は右端の切れも解消 | ✅ admin live `4e6de68d6d50b5c3`・commit `2971804` |
| 請求書にも手順書を同封 | 請求書の明細から A・B・台数を出す（税抜は区分小計に1回課税）。文言は「入金確認後にお送りする領収証」に出し分け。既定オン | ✅ 同上・commit `a2625ba` |
| 経理（田中さん）宛 9/30 の PDF | 右端が切れたまま届いている | ⏳ 再送するかは次田さん判断待ち |
| ケアプラン愛 入金 | SH-2026-0015 に ¥64,000（9/30）を記録→入金済 | ✅ 領収証は未送付 |
| バナースタンド（Xバナー W600×H1800） | 指示書 `06_介護情報基盤事業/バナースタンド_浅田さん依頼_20261001/`（LP の見た目を引き継ぎ・多田佳代ちゃん1体・QR は utm 付き） | ✅ 10-01 次田さんが浅田さんへ依頼済み。⏳ ラフ待ち・幅 600/800 と屋内/兼用は発注時に決める |

## 2026-09-30 の対応（保管場所・宝生苑・見積書の表記と印刷・領収証の添付・助成金申請の手順）

| # | 何 | 状態 |
|---|---|---|
| **保管場所の直接納品と移動** | 次田さん要望「滋賀以外（沖縄・宮崎）へ ABサークルから直接納品するパターンと、滋賀から移動するパターン」。保管場所に届け先（postal/address/recipient/phone）／発注に `deliverLocationId`（届け先自動入力・入荷先の初期値。古い発注は届け先の都道府県から推定）／在庫タブ「保管場所間の移動」＝ `stockTransfers`（TR番号・`in_transit`→`arrived`／`canceled`）。発送で移動元 `stockByLocation` を減らし `products.stockInTransit` へ、到着で移動先へ（**合計 stock は動かさない**・トランザクション）。`unassignedStock` は移動中を差し引く。Codex P2/P3（使っていない保管場所で納品先がずれる）修正。**本番で 滋賀→沖縄 発送→取消／発送→到着／沖縄→滋賀 戻し を目視確認 → 在庫 152/47・移動中0 に戻ったことを確認 → テスト記録（移動3・履歴6・採番）削除**。保管場所2か所の届け先は過去の発注の送付先から登録（次田さん了承） | ✅ admin live `10fdd91270e9035b`・commit `ccdf8a4` |
| **宝生苑 #194→#195 統合** | 藤田さん「事業所名を事業所番号で登録した（正: ショートステイ宝生苑）」。実データの誤りは #194「2670917117」（文面の 2670918586 ではない）。4回の送り直しで正しい名前の #195 が別にできていた。CRM の統合と同じ書き込みを REST で実行（見積もり2・出荷 SH-2026-0042・記録4 を #195 へ、#195 を受注確定、#194 は対象外（重複））。誤名の EST-2026-0051 第2版は旧版に（古いリンクから申込めないように） | ✅ 本番データ修正済み。**藤田さんへの返信は文面確認待ち** |
| **見積書の表記と印刷** | 藤田さん「正式名称は NPO法人タダカヨ」「余白デフォルトで2ページ、92%なら収まる」。発行元を全見積書で「NPO法人タダカヨ」に（請求書と同じ）。印刷は `beforeprint` で高さを測り1ページに収まる分だけ縮小、PDF は描画幅を広げて A4 に縮める。**修正前の見積もりツールと並べて、補助対象外の追加がある見積書が 2→1ページになることを確認**。CRM の実物（#195）で縮小率 0.926 | ✅ lp live `527ed57254c3c03a`・admin live `faeed58e30ab0d1b`・commit `5ed3d56` |
| **見積書の印刷 1ページ（再修正 10/4）** | 9/30 の `beforeprint` 縮小は**画面幅で高さを測っていたため効いていなかった**（実測 0.958・2ページのまま／藤田さん再指摘）。印刷と同じ本文幅180mmの複製を画面外で測り、縮めた幅で測り直して最大の縮小率を二分探索。BT×2=0.945／補助対象外あり=0.83／BT×1=0.945 で全て1ページ（本番で Playwright の PDF 実測）。検証: `beforeprint` を**画面表示のまま**発火→print に切替→PDF（実際の Chrome と同じ順序）。基盤スペースへ報告済み | ✅ lp live `4a50ae6c34b0bea8`（preview `est1page-1004` を clone）・commit `7a36620` |
| **見積書のメールPDF（10/4）** | 9/30 の「複製の幅を広げてA4に縮める」方式は html2pdf の描画枠が210mm固定のため**右端（金額列）が切れ、白紙の2ページ目**が付いていた。CRM請求書の buildOnePagePdf と同じ「A4幅で描いて1ページに縮めて貼る」に変更、本文幅190mm。本番で3パターン1ページ確認。**影響: #208 リアレイト株式会社（EST-2026-0058・10/3送信・申込済・SH-2026-0051・担当者空欄）**→ 基盤スペースで担当決めと先方連絡を依頼済み。⏳先方連絡の完了確認 | ✅ lp live `8a201cb738306f39`・commit `c8218f6` |
| **領収証のメール添付** | 次田さん「添付の形式が非常におかしい」「内訳がなければいけない」。送信時と同じ処理で PDF を作って目視 → 右端の切れ・単価が生の数字・「¥-29,500」・申請対象額の行が無い、を確認。複製を 190mm に固定、単価/数量に書式、区分表を「カードリーダー費の合計（A）」「伴走支援費・接続サポート等経費の合計（B）」＋申請対象額（A＋B）を書面に。負の金額は「−¥29,500」（請求書も）。読み戻しの正規表現も全角マイナス対応（Codex P1） | ✅ 同上 |
| **助成金申請の手順（A4）** | 次田さん「A4でまとめて、領収書に任意で添付できるように」。`admin/js/subsidy-guide.js`（正本＝国保中央会『助成金申請の手引き（令和8年度）』）。領収証の金額（A・B・台数・型名）を差し込み、申請画面のどの欄に何を入れるかを示す。領収証メールに「同封する」チェック（事業所への直接請求は既定オン・「中身を見る」あり）。1ページ版を出したあと、次田さん「実際の画像を入れて説明できるように・枚数が増えてよい」で **8ページに拡充**（`a1603fd`）。手引き R8 の画面12枚を `admin/images/subsidy-guide/`（ファイル名の pNN＝手引きのページ）に切り出し、各図に出典を表示（公式画面は出典付き引用の方針 2026-08-07）。PDFは1ページずつ描画（高さ297mmだと各ページ後に白紙が入るので296mm）。8ページを目視確認 | ✅ 1ページ版は本番。**8ページ版は本番反映の承認待ち**。**手引きが改訂されたら文面と画像を差し替える**。ポータルの実画面（ログイン後）の撮影は次田さんのログインが要る |

## 現在の状態（2026-09-14 午後・Issue #5 実装後）

- **Issue #5 の未着手3機能を実装**（下の節）。**Functions 6本は本番反映済み**（10:35 / 11:0x JST・後方互換）。**Hosting（lp・admin）も live 昇格済み**（lp live `6a453812c0183508`（CSS修正後）／admin live `7fe79a7484138e2e`・11:1x JST・次田さん承認）。
  - lp preview: https://kjk-tadakayo--sess-edit-aqvlhy8r.web.app（version `3805d44cd529cbb8`）
  - admin preview: https://kjk-tadakayo-admin--sess-edit-1tasqzda.web.app（version `e600f45a4b8e1c9a`）
- コミット: 本節の実装は 1コミット（`feat(見積もり): Issue #5 …`）で push 済み（ハッシュは git log）
- 通し確認は本番 Functions ＋ プレビュー Hosting で実施し、**テストデータ（案件 #157〜159・EST-2026-0023〜0025・SH-2026-0019/0020・事業所3・記録・leadToken・Storage PDF）はすべて削除済み**（0件を確認）。番号は進んでいる。認可ドメインは本番4件に戻した
- Chat 通知（🛒 お申し込み 2事業所／📥 LP問い合わせ ご希望: 正式に申込みたい）が基盤スペースに流れているはず。**テスト投稿なので無視してよい旨を一言入れると親切**

## 夕方の追加対応（2026-09-14 18:00〜19:20・次田さん指示）

| # | 何 | 状態 |
|---|---|---|
| チラシ | LPの紹介チラシを **2026年9月版（A4 表裏2ページ・`2605_NPO法人タダカヨ_介護情報基盤伴走支援事業.pdf`）** に差し替え。⚠ 画像・PDFは `cache-control: immutable（1年）` のため**同名で上書きすると再訪者に旧版が出続ける** → `images/tadakayo_kjk_flyer_202609.pdf/.jpg` と版付きに改名。旧版は `images/_旧版/`（hosting ignore） | ✅ lp live `1ee1bcf0bfe7a7d4`・commit `a2861f7` `9b3f6a7` |
| 報告書2本 | `docs/改修とテスト結果_20260914.md`（→ `00_outbox/_リリース記録/20260914_介護情報基盤_改修とテスト結果.pdf`・release-index で配置・索引6件）／`docs/PMS報告_見積もり機能の追加と個人情報の扱い_20260914.md`（→ `00_outbox/介護情報基盤_資料一式_20260902/15_…pdf`）。md→HTML（python-markdown）→ Playwright `page.pdf`（scratchpad `html2pdf.mjs`） | ✅ commit `a41ae46` |
| **伴走支援費を含む請求書（仕組みの穴）** | 次田さん発見: 伴走支援費入りの請求書は **Web申込で自動作成された出荷だけ**（`acceptQuote` が support-fee／discount 行を入れる）。CRM「新規出荷」で手作りした出荷は商品だけ → 請求書がカードリーダーのみ（ケアプラン愛 SH-2026-0015 ¥43,500）。さらに「送付先・数量を直す」で Web申込出荷の2行が**消える**穴もあった | ✅ 修正・admin live `5a3952ca47c0421e`・commit `caeba36` |
| ↳ 実装 | 出荷モーダル（新規・修正／事業所向けのみ）に**「伴走支援費を含める」**: プラン（訪問・通所／居住・入所／その他）＋補助対象台数（BT/USB・商品数量から自動）→ `EstimatePricing.computeAmounts` で `伴走支援費（補助対象N台）`・`金額調整` の2行を生成（acceptQuote と同じ形）。修正時は既存行から復元、プラン未保存なら紐づく見積もり→案件から補う（`inferSubsidyFromLinks`）。請求済以降はロック。`admin/js/estimate-pricing.js` を追加（3ファイル同期を `check-pricing-sync.sh` で確認）。acceptQuote も出荷下書きに `subsidyCategory/subsidyQty` を保存するように（Functions 反映） | ✅ |
| ↳ 実データ | **SH-2026-0015（ケアプラン愛）に訪問・通所 BT3 で伴走支援費を付けた → 請求書 ¥64,000**（伴走支援費 ¥50,000・金額調整 −¥29,500）。在庫は動かない（nonStock 行） | ✅ 次田さんが請求書を発行する |
| ↳ 検証 | サンプル出荷2件（手作り／Web申込形式）を本番に直接作って UI で保存・復元を確認 → 削除済み。計算3パターンは Node で一致確認 | ✅ |

## マニュアル改訂・動画8本の作り直し（2026-09-14 午後・進行中）

**次田さん指示「マニュアルと動画の改訂に移ってほしい」**。Fable 司令塔＋Sonnet 4体（マニュアル 27万／台本 23万／スライド文言 23万／写真差し替え 実行中）。撮影は司令塔が直営。

| # | 何 | 状態 |
|---|---|---|
| マニュアル | `MANUAL.md`（+122行・§4 に見積もり3機能・9/12〜14 分の節・§8 変更履歴）／`admin/manual.html`（同内容）／新規 `docs/CRM改訂のお知らせ_20260914.md`（旧名称→新名称の対応表つき） | ✅ commit `32748b1`・admin live `ab56ea324ae4bb4f` |
| 配布PDF | `00_outbox/介護情報基盤_資料一式_20260902/10_介護情報基盤CRM_操作マニュアル_20260914.pdf`（15p）・`14_2026-09-14_CRM改訂のお知らせ_v1.0.pdf`（3p）。旧 10_ は `_旧版/` | ✅ 配置済み。PDF は文言修正後に出し直し済み（14p・13:23）。作り方: `admin/` を `python3 -m http.server 8788` で配信し、Playwright で `docpage.js`/`sidebar.js` 等を空応答に差し替えて `page.pdf`（スクリプトは scratchpad の `manual_pdf.mjs`＝再利用するならリポの scripts/ へ） |
| 角印・ボタン幅（次田さん指摘） | 見積書2種（Web `mitsumori.html`・CRM `quote-doc.js`）の角印を右上ヘッダー→**発行者（法人名）欄の横**へ（請求書・領収証は元からこの置き方）／ホーム「はじめての方へ」右3ボタンを `min-width:200px` で統一 | ✅ lp live `3bdb6f138623caf1`・admin live `ab56ea324ae4bb4f` |
| 台本 U1〜U8 | 旧名称→新名称（供給管理／ダッシュボード／出荷を確定／領収書／認定事業所）を全単元で修正。**U8 に s08〜s10 を追加**（ご希望3択／複数事業所まとめ見積もり／スタッフの見積もり作成・見積書表示）、旧 s08 まとめ→s11。`check_script.py` は U 系（出典JSONなし）では動かないため目視照合 | ✅ `ガイドブック動画_パイプライン/台本/U*.json` `.md`・`撮り直し一覧_20260914.md`・`shots利用一覧_20260914.md`・`U8_撮影メモ.md`・`読み辞書_追加候補_20260914.tsv`（Web→ウェブ） |
| スライド生成コード | 8単元の `素材/build_slides.py` の文言を新名称に。U8 に s08〜s10 の関数を追加 | ✅ 全単元ビルド通過 |
| 画面写真 | 本番CRM＋**サンプルデータ（Firestore 直書き・案件 #9008〜9011・EST-2026-0000/0001・SH-2026-0000）**で 33枚を撮影（`ガイドブック動画_パイプライン/撮影/shots_20260914/`）。Playwright MCP のログイン済みブラウザで、**`document.documentElement.style.zoom='2'` ＋ viewport 2480px で2倍解像度**の要素スクリーンショット（Playwright の DPR は 1 なので `scale:'device'` では等倍になる）。ネイティブ `<select>` の展開はDOMに偽リストを描いて撮る。モーダルは viewport を 3400px にして全体を撮り PIL で切る | ✅ 撮影済み。サンプルデータは撮影後に削除済み（0件確認） |
| 写真差し替え→スライド再生成 | 共通素材・各単元 shots を新写真に差し替え（旧は `_旧版_20260914/`）、CROP 調整、U8 プレースホルダー置換。司令塔の検収で追加修正: U2 s04 のタブ列を1行版（CSS 1600px 幅で撮影）に／U8 s09 の合成写真からヘッダー帯を除去／**`slide_kit.py` の `UNITS`（全単元の表紙に出る単元一覧）を8単元・「認定事業者」に**（旧7単元・「認定事業所」のまま残っていた）／U1 台本「全7回」→「全8回」・s08 に単元8の案内を追加／U1 まとめの「受発注・物品」→「お金と物品」／U8 s07「出荷を確定します」→「発送済にする」 | ✅ |
| 音声・合成・配布 | 旧 wav を全削除 → `tts.py build Un`（読み辞書に `Web→ウェブ` 追記）→ `assemble.sh Un` → 各単元フォルダ v1.2（U5 v1.3・U8 v1.1）→ 共有ドライブ `研修動画/CRM操作説明_全7単元/`（旧版 `_旧版_20260914/`・`00_索引.md` 作り直し）→ `sync-training-videos.py` で Storage → `video-catalog.js` 更新。尺: U1 5:25／U2 6:42／U3 5:59／U4 5:49／U5 3:40／U6 5:05／U7 6:17／U8 7:08（計 46:05）。字幕の旧名称 grep は全8本 0件。検品はフレーム3か所の目視 | ✅ Storage 同期済み（8 mp4＋8 vtt・05:00 UTC）。admin live へ反映（video-catalog.js・次田さん承認）。Issue #4 クローズ |

**Playwright MCP の DPR は 1**（`scale:"device"` でも等倍）。2倍解像度は `zoom=2`＋viewport 倍で撮る。`sk.UNITS` は全単元の表紙に出るので単元を足したら必ず直す。
**撮っていない・保留**: 単元3 s07（発注一覧の「直送（入荷なし）」・文言不変の見込み）／単元4 s08d（領収証メール送付ボタン・build から未参照）／単元5（撮り直し不要）。
**ハマり**: 撮影時に `shipments.receiptIssuedAt` を timestamp で書くと一覧が「発行済 tamp(second…」と崩れる（実装は文字列 `YYYY-MM-DD`）。サンプルデータは実装の型に合わせる。

## 見積もり Phase 3・複数事業所まとめ見積もり・LPフォーム「ご希望」3択（2026-09-14 実装・Functions 本番反映済み）

Fable 司令塔＋Sonnet 4体（C: LPフォーム 18万／Bf: mitsumori 34万／Af: CRM 22万／Wave2: Functions 23万トークン）。検収・通し確認・Codex レビュー対応は司令塔が直営。
決定（次田さん・同日）: ①複数事業所は**事業所ごとに案件＋見積書（EST番号も別）、`groupId` で束ねる** ②LPの「正式に申込みたい」は**見積もりツールへ誘導し発行後すぐ申込モーダル**（申込には見積書が必須）。

| # | 何 | どこ |
|---|---|---|
| C | LPフォームに必須ラジオ「ご希望」（consult／quote／order）。完了画面を出し分け（order は「見積書を作って申し込む」→ `mitsumori.html?t=…&intent=order`）。`cases.inquiryIntent`、Chat 通知の2行目に「ご希望: …」（🛒📝📥）。案件一覧に「ご希望」バッジ＋絞り込み、案件詳細ヘッダーにバッジ。⚠ ラジオは既存の `[required]` 判定から漏れる作りだったので個別判定に | index.html / webhookLpInquiry / constants.js / cases.js / cases.html / case-detail.js |
| B | 見積もりツール「＋同一法人の事業所を追加」（最大10）。共通＝法人名・担当者・電話・メール、事業所ごと＝事業所名・住所・電話・URL・プラン・構成。見積書は事業所ごと1枚＋法人合計表。`webhookMitsumori(offices[])` → `sendQuotePdf(pdfs[])`（1通に全PDF）→ `acceptQuote(quotes[], deliveryMode each/single)`。**1事業所の送信JSONは従来と同一**。`?intent=order` で発行後に申込モーダル自動オープン。1事業所処理は `createOrUpdateMitsumoriQuote` / `acceptQuoteTransaction` に関数化して両経路から呼ぶ | mitsumori.html / functions |
| A | CRM 見積もりカード「見積もりを作る」（callable `staffCreateQuote`・`createdVia:"staff"`・任意でテキストメール `noticeMailedAt`）。「見積書を表示」＝ `admin/quote-print.html` + `quote-doc.js`（見積もりツールと同じ体裁・印刷／PDF保存のみ／PDFを保存して送付＝callable `saveQuotePdf`）。PDF未保存の版でもここから作れる。内部ヘルパー `saveQuotePdf` は `storeQuotePdfFile` に改名 | quote-admin.js / quote-doc.js / quote-print.html / functions |

**検収で直したもの**
- Codex P1: 一括申込・一括見積もりで一部失敗しても `status:"ok"` を返していた → `partial`／`error` を返し、画面は受け付けた分と失敗した事業所名を分けて表示
- duplicate 応答の `groupId` が保存値とズレる（毎リクエスト採番していた）→ 既存版の groupId を返す
- 申し込み済みの案件に「見積もりを作る」が出る → 非表示＋サーバで `failed-precondition`（改版は「内容を変更する」）
- まとめ見積もりの兄弟案件が「重複の可能性」に出て統合を誘う → 同じ `quoteGroupId` は除外
- ⚠ 「メール本文の金額に桁区切りが無い」は**誤認**だった（Gmail MCP の snippet がカンマを落とすだけで、本文は「¥64,000」で正しかった）。その過程で金額整形を Intl 非依存の `fmtNum()`（正規表現）に統一済み（害なし・そのまま使う）。**メール書式の検収は `get_thread(PLAIN_TEXT)` の本文で行う**
- 見積書の右上ラベルが縦に折れる → `white-space:nowrap`／「お客様ご負担額」→「事業所さまご負担額（自己負担）」

**通し確認（本番 Functions・プレビュー Hosting・2026-09-14 10:45〜10:55 JST）**: LP（order）→ 完了画面 → 見積もりツール引き継ぎ → 事業所2件で「メールで受け取る」（EST-0023/0024・1通にPDF2枚）→ 申込モーダル自動オープン → 一括申込（SH-0019/0020・確認メール1通）／ CRM: 一覧の「ご希望」列・詳細のバッジ・新規案件 #159 で「見積もりを作る」（EST-0025・テキストメール）→ 見積書を表示 → 「PDFを保存して事業所へ送付」（Storage＋添付メール）。すべて成功。

**全件テスト（2026-09-14 11:15〜11:35 JST・本番 Hosting＋本番 Functions・次田さん指示）**

| # | 経路 | 結果 |
|---|---|---|
| T1 | LP「まず相談したい」→ 完了画面 | ✅ 従来表示（見積もりリンクは控えめ）・`inquiryIntent:consult` |
| T2 | LP「見積書がほしい」→ 完了画面（主ボタン）→ 見積もりツール引き継ぎ（token）→ 1事業所「PDFでダウンロード」→ 申込（前払い） | ✅ 送信JSONは従来のフラット形・`window.print` 1回・メールなし（pdfPath null）・申込完了メール1通・出荷下書き1件 |
| T3 | 見積もりツール直接・2事業所（訪問／居住・USB Type-A）・「PDFでダウンロード」・お届け先「1か所へまとめる」 | ✅ 案件2・見積2（groupId 同一）・出荷下書き2件とも届け先＝本部住所・確認メール1通 |
| T4 | 一括申込の一部失敗（2件目のトークンを不正に） | ✅ サーバ `status:"partial"`＋`results[].error`／画面「事業所 1件／1件は受け付けられませんでした・受け付けられなかった事業所: G事業所」 |
| T5 | CRM「見積もりを作る」（メールなし）→「内容を変更する」（BT3＋USB追加1 Type-C・メールあり） | ✅ v2 発行・v1 旧版・¥70,500／自己負担 ¥6,500・変更後メール（差額 ＋¥6,500） |
| T6 | 期限切れ（validUntil を過去に）→ カードの帯・見積書の帯 | ✅ 両方に表示 |
| T7 | スマホ幅 375px で事業所ブロック追加 | ✅ ブロック自体は収まる。⚠ ヘッダーの2ボタンが 729px まではみ出す＝**変更前からの既存事象**（ヘッダーCSSは今回未変更） |
| T8 | **助成金3プラン × 補助対象外（追加）台数のマトリクス**（次田さん指摘で追加・11:35〜11:40）: H=訪問 BT3＋BT追加2／I=居住 BT1＋USB1(A)＋USB追加1／J=その他 USB1(C)＋BT追加1 を1グループで「メールで受け取る」→ 一括申込 | ✅ 画面・サーバ・出荷明細が三者一致。H ¥93,000（自己負担 ¥29,000）／I ¥61,500（¥6,500）／J ¥56,500（¥14,500）・法人合計 ¥211,000（助成金 ¥161,000・自己負担 ¥50,000）。出荷明細は H: CIR415A×5＋伴走支援費(3台)50,000＋金額調整−29,500／I: CIR415A×1＋CIR315A(A)×2＋55,000−21,000／J: CIR415A×1＋CIR315A(C)×1＋60,000−24,500。PDF3枚を1通で送付（Storage 3件・gmail_sent 記録あり） |
| 回帰 | 案件詳細の重複候補（同一法人グループ）／「ご希望」バッジ／一覧の絞り込み | ✅ グループ兄弟は重複候補に出ない・バッジ表示・絞り込み5択 |

テストデータ（案件 #160〜166・EST-2026-0026〜0032・SH-2026-0021〜0026・事業所7・記録・leadToken 2・Storage PDF 3）は削除済み（0件確認）。
追加で直したもの: 見積もりツールの `input[type=tel|url|email]` にスタイルが当たっておらず細かった → 追加（lp live `6a453812c0183508`）。

**小さな宿題は 2026-09-14 15:0x に5件まとめて解消**（commit `2a046e4`・lp live `d4b088ff3e7b254e`・admin live `3a3def7272b51db3`・Functions `reviseQuote`）: 改版時に有効期限を30日振り直す／LP完了画面の先頭文をご希望で出し分け／CSVに「ご希望」列／見積もりツール 560px 以下でヘッダー見出しを畳む／`splitCity` を `js/split-city.js` に共通化。**据え置き**:  `leadTokens.usedFor` に "order" を積んでいない（単一経路も同じ・実害なし）／LP完了画面の「2営業日以内にご連絡」が order でも出る（文言の整理）／CSV出力に `inquiryIntent` 列なし／複数事業所のPDFダウンロードは `window.print()` 一括（事業所ごとの分割保存はブラウザの印刷ダイアログで）。

## 現在の状態（2026-09-14 朝・前回終了時）

- LP（https://kjk.tadakayo.jp）・CRM（https://kjk-tadakayo-admin.web.app）とも本番稼働中。リポジトリ `npo-tadakayo/kjk-tadakayo`、最新 commit `ec7ee70`、admin live `2b3c7edec0168d71`、lp live `4828f4e0488c0262`。**未コミット0・stash 0・push 済み**。
- **この2日で本番に入ったもの**（各節に詳細）: 保管場所ごとの在庫（滋賀167／沖縄47）／消費税の二重計算の是正（事業所＝税込・卸＝税別）／帳票の書式（領収証・発行元・説明行・担当＝案件の担当営業）／請求書メールの宛先自動入力と支援報告書の同封／UI改善A（メニュー再編・今日やること・1行説明）・B（出荷・請求・入金タブ・ボタン文言・§0業務の流れ）・C（次の一手・3ステップ案内）／出荷のキャンセル／firestore.rules（本人の `onboardingDismissedAt` のみ）。
- **文書**: `docs/機能一覧_20260914.md`（486行・§11.3 で要確認5件すべて決着）。画面内マニュアル `admin/manual.html` は最新。**配布用PDFと動画8本は未更新**（下の「次回やること」1）。
- **次田さんの決定**: 「システムを最終形にしてから、マニュアルPDFと動画をまとめて直す」。予定していたシステム側の変更は**すべて本番に入った**ので、次回はその着手判断から。
- 認可ドメインは本番4件のみ（プレビュー用は検証のたびに足して外す）。Firestore に **本番テストデータは残していない**（キャンセルのモーダルは開いて閉じただけ）。
- 請求はいつでも出せる状態: 下書き4件（¥64,000×3・¥42,000）、ケアプラン愛 SH-2026-0015（¥43,500・宛先自動・担当 次田）。**担当営業が空**: SH-2026-0012（案件に未割当）・SH-2026-0011（案件が見つからない）→ 請求書の「担当」が空欄になりアラートが出る。

## 保管場所ごとの在庫管理と出荷元の指定（2026-09-12・本番反映済み）

**仕入れた在庫の置き場所が滋賀だけでなくなったため**、どこに何台あるか・どこから出したかを
管理できるようにした（次田さん要望）。admin live `500e0e9b39c0cbd7` ／ commit `e2b39d9`

| 何 | どうした |
|---|---|
| 保管場所マスタ | 新コレクション `locations`（名称・都道府県・使用中）。在庫タブから追加・編集。**増えたら足すだけ** |
| 場所ごとの在庫 | `products.stockByLocation`。**合計の `stock` は残した**（既存の表示・在庫判定・請求がそのまま動く） |
| 出荷 | `shipments.originLocationId`。発送済の確定でその場所から引く |
| 入荷 | 確認ダイアログ → **入荷先の保管場所を選ぶモーダル**に変更。`purchaseOrders.receivedLocationId` |
| 郵送なし | 配送方法に「郵送なし（手渡し・持参）」を追加（送料0） |
| 送料 | ゆうパックの発地表記を保管場所の都道府県に連動。滋賀以外なら注意書きを出す |

🔴 **在庫を動かすときは必ず `stockPatch()` を通すこと。** 合計と内訳を必ず一緒に動かすための入口で、
在庫を触る6か所（在庫調整・入荷・出荷確定・出荷修正・出荷削除・受注からの出荷）を全部ここに集約した。
`{stock:increment(...)}` を直接書くと**合計と内訳がずれて、どこに何台あるか分からなくなる**。

- 保管場所を作る前からある在庫は「**未割当**」として赤字で出る。在庫調整の「この場所に割り当て」で
  **合計を増やさずに**場所へ移せる（移行用。普通の入庫と混同しないこと）
- 出荷に `originLocationId` が無い過去データは、既定の保管場所から出したものとして扱う（`shipLocationOf()`）

### 実機で確かめたこと（プレビュー・2026-09-12）
保管場所の登録／未割当214台から10台の割り当て（**合計が214のまま**）／在庫一覧の内訳／保管場所の在庫合計／
出荷モーダルの発送元／「郵送なし」で送料0／ゆうパック表記が「滋賀県発」に変わること。
テストで発見1件（保管場所の在庫合計が更新されない＝products の購読で `renderLocations()` を呼んでいなかった）→ 修正済み。
**テストデータは削除済み**（在庫214台・locations 0件をAPIで確認）。

### まだ確かめていないこと
本番データが動くため、**出荷確定・入荷登録・出荷の修正/削除での在庫増減は実機未確認**。
次に実際の出荷・入荷が発生したときに、合計と内訳の両方が動いているか確認すること。

### 次田さんにお願いすること
1. 実際の**保管場所を登録**する（名前・都道府県。都道府県はゆうパックの発地に使う）
2. **未割当の214台を各場所に振り分ける**（在庫調整 →「この場所に割り当て」。合計は変わらない）

## 初見でも使えるように — 改善C ＋ 出荷のキャンセル（2026-09-14 実装・同日 本番反映済み・rules も反映）

**段取りの決定（次田さん・2026-09-14）: システムを最終形にしてから、マニュアルPDFと動画8本をまとめて直す**（手戻りを1回に）。
Fable 司令塔＋Sonnet 3体（C1/C2/キャンセル・消費 約48万トークン）。検収・プレビュー検証（`uxc-0914`）は司令塔が直営。
commit `5129b84`（C1/C2/rules）・キャンセルは本節と同じコミット。

| # | やったこと | 主なファイル |
|---|---|---|
| C1 | 案件詳細ヘッダー直下に**「次の一手」**。ステータス→次にやること・飛び先の表 **`NEXT_ACTION`** を constants.js に置き（マニュアル §0 と同じ内容を指す）、1行＋主ボタン1つ。未完了の出荷があれば「お金の流れ：次は…」を1行（B1 の `shipNextAction` を共通化・購読は1本）。完了13・失注4は非表示。タブ切替は `activateTab()` に共通化 | constants.js / case-detail.html / .js |
| C2 | ホームの「今日やること」の上に**「はじめての方へ — 3ステップ」**。「わかりました」で `users/{自分}` に `onboardingDismissedAt` を merge 保存（端末を変えても再表示しない）。読めない・書けないときは出さない側 | dashboard.html / .js |
| rules | `users/{email}`: **本人が自分の文書の `onboardingDismissedAt` だけ書ける**例外（`affectedKeys().hasOnly`・値は `request.time` 固定）。他は従来どおり管理者のみ。⚠ **Hosting とは別に `firestore:rules` のデプロイが要る**。users 文書が無い人は「作成」扱いで拒否されるが、職員14名全員に文書があり、無いとログイン自体が通らないので実害なし | firestore.rules |
| キャンセル | 出荷ステータス `canceled` に遷移する操作が無かった（機能一覧 §11 要確認1）→ **B「キャンセルにする」を追加**（次田さん判断）。draft/shipped/invoiced に表示、paid は返金フローに任せて出さない。理由（事業所の都合／重複登録／誤登録／その他）＋一言を保存、`statusBeforeCancel` も残す。**在庫の戻しは shipped/invoiced かつ自社在庫のときだけ**、`stockPatch`/`movement`/`shipLocationOf` 経由（draft・直送は動かない）。**「この出荷を削除」は draft のみ**に限定。キャンセル済みの行は薄く・ボタン無し・理由を表示。ホームの集計は canceled を既に除外 | supply.js / supply.html |
| 要確認2〜5 | すべて決着（`docs/機能一覧_20260914.md` §11.3）。`shipFeeIncl`→`hasShipFee`（`17aff6a`） | invoice-doc.js |

🔴 **プレビューのログインは、認可ドメインを足した直後は1回目が空振りする**（反映待ち）。2回目で通る。失敗＝壊れた、ではない。

### 次（システムが最終形になったら）
1. **配布用マニュアルPDF**（`00_outbox/介護情報基盤_資料一式_20260902/10_…`）を `admin/manual.html` から出し直す
2. **CRM動画8本の再生成**：順序 1 → 3・8 → 4 → 2 → 6 → 5・7（台本 U1〜U8 は `06_介護情報基盤事業/ガイドブック動画_パイプライン/台本/`。内容の誤りは無く名称・画面の差だけ。単元4の税のセリフは今も正しい）
3. マニュアル §0「この段階でやること」と `NEXT_ACTION`「次にやること」は**意味が違う**（現在の段階 vs 次）ので文言が一致しなくてよい。C1 担当が挙げた5件の差分は放置で問題なし

## 初見でも使えるように — 改善B（2026-09-14 実装・同日 本番反映済み）

A の続き。Fable 司令塔＋Sonnet サブエージェント4体（B1/B2/B3/機能一覧・消費 約99万トークン）。
検収・統合・プレビュー検証（`uxb-0914`）は司令塔が直営。commit `33fa945`（B1/B2/CSS）・`7716159`（機能一覧）・B3 は本節と同じコミット。

| # | やったこと | 主なファイル |
|---|---|---|
| B1 | 案件詳細に**「出荷・請求・入金」タブ**（書類チェックと申請情報の間）。その案件の出荷を一覧し、4段のステッパー（発送済→請求書→入金→領収証）と**「次にやること」を1つだけ**主ボタンで示す。**金額を動かす操作は複製しない**（`?so=` で該当行へ・帳票は PDF ページへ飛ばすだけ）。金額は `invoiceTotals` 経由。案件詳細のボタン文言も追従（モーダルの確定ボタンまで揃えた） | case-detail.html / .js |
| B2 | 出荷一覧のボタン文言を**「動詞＋結果」**に（発送済にする／入金を記録する／送付先・数量を直す／請求先を変える／この出荷を削除…。「取消」は入金・返金の種別で出し分け）。行内ボタンを**左から順に押せば進む**並びに。表示条件・動作・金額計算は不変。`?tab=shipments&so=SH-…` で該当行へスクロール＋3秒強調（最初の描画で1回だけ） | supply.js / supply-print.html |
| CSS | 文言が長くなり**ノートPC幅（約1470px）で操作ボタンが横スクロールの外へ163px 押し出されていた**。出荷一覧だけ、送付先・内容・状態列を折り返し可にし、操作ボタンを2列グリッドに → はみ出し0を実測 | crm.css（`#shipBody` 限定） |
| B3 | マニュアル冒頭に **§0 業務の流れ**（5段階×13ステータス＋失注：やること／使う画面／押すボタン／出る書類）＋表2 お金の流れ。ボタン名・画面名を最新に。「認定事業所→認定事業者」の古い告知は §4 FAQ へ。**動画内のボタン名は撮影時のもの**と1行注記 | manual.html |
| 機能一覧 | `docs/機能一覧_20260914.md`（486行）。コードを根拠に画面19／機能130行／帳票8種／Functions 13本／設定14項目／ステータス13。§11 に実装途中4・要確認5・古い名称の残存2を行番号付きで | docs/ |

契約（依存関係）: 案件詳細タブ →「出荷・請求・入金」の行へは **`supply.html?tab=shipments&so={soNumber}`**。ホームの「今日やること」→ `?tab=` のみ。

⚠️ 教訓: **ボタン文言を長くすると表がはみ出す**。文言変更のときは実機の幅（1470px 級）でスクリーンショットを撮る。
残件（次の候補）: 「次の一手」ガイド（C1）／初回ログイン時の3ステップ案内（C2）／機能一覧 §11 の要確認5件の潰し込み。

## 初見でも使えるように — 改善A（2026-09-13 実装・2026-09-14 本番反映済み `4b2c252`）

次田さん「業務の流れと操作メニューが分かりづらい。初見でも使えるようにしたい」。
根本は**メニューが業務の流れではなくデータの種類で切られていた**こと。まず小さく効く3点（A）を入れた。
プレビュー `ux-0913` で全項目を実測確認。**Fable を司令塔にし、実装は Sonnet のサブエージェント3体に分業**
（A1/A2/A3・消費 約54.5万トークン）。検収・統合・検証は司令塔が直営。

| # | やったこと | 主なファイル |
|---|---|---|
| A1 | メニューを業務の流れの順・業務の言葉に。**「供給管理」を「出荷・請求・入金」「在庫・発注」の2入口に**（同じ supply.html を `?tab=` で開くだけ・ページ分割なし）。開いたタブに合わせて見出し・`<title>` も変わる。タブごとに1行説明 | sidebar.js / supply.js / supply.html / manual.html |
| A2 | ホーム（旧ダッシュボード）の先頭に**「今日やること」**7行（新規問い合わせ／担当営業未割当／伴走支援待ち／出荷下書き／未請求／未入金／領収証未発行）。件数＋「開く」。0件も「なし」で残す＝チェックリスト | dashboard.html / dashboard.js / cases.js（`?status=` `?assigned=none`）/ constants.js（`ENGAGED_STATUSES` を SSOT 化）/ crm.css |
| A3 | 全画面のタイトル直下に**1行説明** `.page-intro`（crm.css に1回定義）。**画面ごとに主ボタン（.btn-primary）を1つ**に | cases / kanban / case-detail / partner-admin / pricing / simulator / settings / users |

契約: **`supply.html?tab=inventory|orders|shipments|partnerorders|partners`** でそのタブを開く（ホームのリンクと帳票ページの「戻る」が依存）。
サイドバーの強調は `tab` まで見る（inventory/orders→在庫・発注、それ以外→出荷・請求・入金）。

⚠️ ハマり: **Hosting の cleanUrls で実パスは `/supply`（.html なし）**。`"/supply.html"` を含むかで判定すると
一致せず強調が消える。正規表現 `/(^|\/)supply(\.html)?$/` で判定する。**プレビューのスクリーンショットで気づいた。**

次（B・未着手）: 案件詳細に「お金の流れ」タブ／ボタン文言を「動詞＋結果」に／マニュアル冒頭に業務の流れ1枚。

## 🔴 消費税の二重計算を是正（2026-09-13・本番反映済み）

**事業所向けの請求書・領収書が、税込の金額に さらに10%を上乗せしていた。**
次田さんが「伴走支援を提供した事業所へ出す領収書の書式」を持ってきたことで発覚。
admin live `8d489f0267d687f9` ／ commit `f231c16`

### 何が起きていたか

見積もりの価格は **すべて税込**（`js/estimate-pricing.js` の `BT_PRICE = 14500 // 税込`・
`ACCOMPANY_FEE` も税込）。見積書にも「金額はすべて税込」と明記している。
Web申込から作られる出荷明細にも **その税込の数字がそのまま** 入る
（`functions/index.js` の `unitPrice = Pricing.BT_PRICE`）。
ところが請求書・領収書・一覧はこれを **税抜** として集計し、10%を足していた。

| 3台構成 | 見積書（正） | 修正前の請求書 | 修正後 |
|---|---|---|---|
| 合計 | **¥64,000**（助成金上限ちょうど） | ¥70,400 | **¥64,000**（うち消費税 ¥5,818） |

上限 ¥64,000 を超えると「**自己負担ゼロ**」の料金設計（`docs/PRICING.md`）が崩れ、
事業所に ¥6,400 の負担が出るところだった。**誤った金額の請求書は1通も送られていない**
（事業所向け4件とも `invoiceMailedAt` 未設定。※CRM経由の送付記録上）。

### 直し方（ここを崩さない）

🔴 **明細の単価が税込か税抜かは請求先で変わる。** `invoice-doc.js` の `priceIsTaxIncluded()` が正本。

| 請求先 | 単価 | 扱い |
|---|---|---|
| 事業所へ直接販売（`direct`） | 定価＝**税込** | 合計から割り戻す（`floor(合計×10/110)`） |
| 認定事業者への卸（`dropship` / `partnerEmail` あり / 旧 `stock`） | 卸価格表＝**税別** | 従来どおり小計に10%を足す |

- 判定は `supply.js` の `billsPartner` と同じ。**`shipType` の文字だけで見ない**
  （旧 `stock` 型の SH-2026-0001 も `partnerEmail` があるので卸側に寄る）
- 金額計算は **`invoiceTotals` に一本化**した。supply.js の自前計算（`shipTotalIncl` ほか）と
  supply-print.js の `billableInclOf` は委譲に変更。**今後ここに自前の税計算を書かない**
- 請求書・領収書の列見出しと合計欄を税基準で出し分け（税込なら「税込小計／うち消費税(10%)」）
- **領収書の用途区分を品番から自動で振る**ようにした。以前は全部Aだったため、
  伴走支援費も値引きもカードリーダー費に混ざり、**助成金の申請対象額の内訳がずれていた**
  （いま: A ¥43,500 ／ B ¥20,500 ＝ 申請対象額 ¥64,000）
- 見本に合わせ **宛先の住所**と**関連請求書番号**を記載

### 検算（本番実測）

| 対象 | 結果 |
|---|---|
| SH-2026-0013（事業所・3台フル） | ¥64,000／うち消費税 ¥5,818・登録番号 T8010805002793 あり |
| SH-2026-0015（事業所・3台のみ） | ¥47,850 → **¥43,500** |
| SH-2026-0001〜0004（入金済みの卸） | 合計・消費税とも **変化なし**（4件確認） |

**インボイス登録番号は本番に入れる**（2026-09-13 次田さん指示）。設定に
`invoiceRegNo = T8010805002793` が入っており、請求書・領収書の両方に印字される。
⚠️ いただいた見本には登録番号が無かった。**見本の方を直す**こと
（無いと受け取った事業所が仕入税額控除を使えない）。

### 見本への書式合わせ（2026-09-13 完了・本番反映済み `5dd7316f04bde1c3` ／ commit `d94d0ee`）

- **発行元の連絡先**を設定に追加（`invoiceIssuerPostal/Address/Tel/Contact`）。請求書・領収証の
  発行元欄に印字。**入れた項目だけ出る**ので未設定なら従来どおりの表示
  → 本番の設定値: 〒143-0014 東京都大田区大森中2-1-20-1001 ／ TEL 050-6872-9884 ／ 担当 藤田 博之
  （見本に記載の値。担当者は発行する人で変わるので、変えるときは設定画面から）
- **品名の下に用途の説明**を出す。正本は `invoice-doc.js` の `itemPurposeNote()`
  （カードリーダー＝マイナ資格確認アプリ対応／伴走支援費＝導入設定・…・1年間サポート）。
  助成金の申請で「何に使うものか」が書面から分かるようにするため
- **表題を「領収証」に統一**（利用者に見える箇所のみ。エンジニアノートとコード内の
  コメントは経緯が追えるよう「領収書」のまま残した）
  ⚠️ 表題は全角スペース入りの **`領　収　書`** で、最初の一括置換から漏れていた。
  **文字列の一括置換は、実物のスクリーンショットで確かめること**（grep だけだと気づけない）

## 請求書メールの宛先自動入力と、支援報告書の同封（2026-09-12〜13）

ケアプラン愛様へ請求書を出す場面で分かった不足に対応した。

### ① 宛先の自動入力 — **本番反映済み**（admin live `3d87eb2b16cf90b6` ／ commit `0e12b60`）

事業所へ請求するとき、宛先が空欄で出てきて毎回手入力していた（画面が
**認定事業者のメールしか見ていなかった**）。

- 出荷に「送付先メール」欄（`email`）を追加。案件から出荷を作ると**案件の担当者メールを
  引き継ぎ、案件ID（`caseId`）も出荷に残す**
- 請求書・領収書のメール画面で、宛先を
  **「認定事業者 → 出荷の送付先メール → 案件の担当者メール」**の順に自動で入れる
- 入ったあとも画面で直せる（先方の担当が変わることがあるため）

### ② 支援報告書の同封 — **画面は本番未反映**（commit `077b019`）

「請求書と一緒に作業の報告も渡したい。送信前に選べるとよい」（次田さん）。

| 層 | 状態 |
|---|---|
| Functions `sendPartnerMail` | **本番反映済み**。追加の添付（`extraAttachments`・最大3つ）を受け取る。合計10MBの上限は帳票と同封ぶんを足して判定。**後方互換**なので今の本番画面は壊れない |
| 画面（admin） | **本番反映済み**（2026-09-13・`8d489f0267d687f9`）。消費税の是正を本番に出した際、admin は全ファイルまとめて配信されるため同時に出た |

- 支援報告書に `mode=client` を追加。事業所へ送る版では**社内の対応履歴（電話・メール・メモ）を載せない**（2026-09-12 次田さん判断）。伴走支援の記録と事業所情報は載る
- 請求書のメール画面に「支援報告書も同封する」を追加。**案件が紐づいた出荷のときだけ**出る
- 報告書は画面外の iframe で `report.html` を開き、**その中で** PDF 化する
  （別ページのスタイルのまま正しくPDFにするため。親から `contentWindow.__reportPdf()` を呼ぶ）
- プレビュー実測: PDF生成 **1.1秒・約207KB**／対応履歴が載っていないことを確認

⚠️ **未確認: 実際にメールを送って添付が2つ届くか**は試していない（本物の事業所へ送ることに
なるため止めた）。確かめるなら**次田さんのアドレス宛にテスト送信**するのが安全。
**メール送信は次田さんの明示承認が必要。**

### データの現況（2026-09-12 時点）

- CIR415A 214台 ＝ **ロジスティックセンター（滋賀）167台 ／ スマイルプラス（沖縄）47台**
  （沖縄は「50台保管」から当日3台出荷した後の残り＝次田さん確認済み）
- 今日の出荷 **SH-2026-0015**（ケアプラン愛・CIR415A×3・発送済）に
  **発送元＝スマイルプラス（沖縄）**を記録。在庫は出荷時に引かれ済みのため動かしていない。
  在庫ログにも場所を補記した
- 同出荷に `email`（案件の担当者メール）と `caseId` を補完済み＝宛先が自動で入る状態

### 認可ドメインの掃除（2026-09-13 実施済み）

Firebase Auth の認可ドメインを **15件 → 5件**にした。プレビュー用のチャンネル（ホスト名に
`--` を含むもの）10件をすべて削除し、本番の5件だけ残した。

| 残したもの |
|---|
| `kjk-tadakayo.firebaseapp.com` ／ `kjk-tadakayo.web.app` ／ `kjk-tadakayo-admin.web.app` ／ `kjk-tadakayo-admin.firebaseapp.com` ／ `admin.kjk.tadakayo.jp` |

⚠️ **プレビューでログインして検証したいときは、その都度そのホスト名を足して、終わったら外すこと。**
足したまま放置すると今回のように溜まる（判定は「ホスト名に `--` が入っていたらプレビュー用」）。

## 回答を待っていること（基盤スペースで報告済み・2026-09-07）

報告に対する返事が来たら、この順で進める。**こちらから催促しない。**

| # | 待っていること | 返事の内容で分かれるもの |
|---|---|---|
| 1 | <s>**Formspree の扱い**</s> → **2026-09-09 に送信を止めた**（通知はタダカヨのサーバーから事務局メールへ）。報告書 `docs/PMS報告_…_20260908.md` §0 に結果を追記済み | 残るのは **Formspree 側に残る過去データの削除依頼**と、**残存件数の確認**（管理画面へのログインが必要） |
| 2 | **zipcloud の扱い**（郵便番号→住所の自動入力・閲覧者のIPが外部へ） | (a)ポリシーに明記 (b)Functions 経由に変える (c)自動入力をやめる。⚠ 2026-09-14 の複数事業所対応で、見積もりツールの各事業所ブロックにも同じ自動入力が付いた（`wireZipAutofill` を各ブロックに配線）。(b)(c) なら LP・見積もりツール共通の `js/split-city.js` 周りと各ブロックの配線を直す |
| 3 | Microsoft Clarity・GA のポリシー記載の有無 | 記載が無ければ追記 |
| 4 | <s>介護情報基盤の部門保護管理者はどなたか</s> → **蜂須賀さん**（2026-09-08 次田さん回答・確定） | PMS報告の宛先はこの方 |
| 5 | 認定マーク中央の「2026」の扱い | そのまま／「2026年度」／外す |
| 6 | 認定書類3点の文言確認 | 確定後に様式を固定する |

## 次回やること（優先順・2026-09-18 更新）

**システム側でやることはほぼ残っていない。下の1〜3は次田さんの操作・判断待ち。**

1. **請求まわり（次田さんの操作）**: ケアプラン愛 SH-2026-0015 は金額修正済み・メール送付済み → 赤い「請求済にする」を押すだけ／下書きの請求書4件の発行／SH-2026-0012 に担当営業を割り当て／SH-2026-0011 は案件が消えているので出荷に案件を紐づけ直し。支援報告書の同封は**次田さん宛のテスト送信で添付2つを確認してから**
2. **経理への請求書発行報告の実機検証**（5分・上の請求1件で「経理へ報告する」ON）
3. **PMS・回答待ち**（催促しない）: Clarity のポリシー記載／zipcloud／Formspree 残存データの削除依頼／認定マーク「2026」／認定書類3点の文言／見本の領収証に登録番号を追記（次田さん側）／**PMS報告書を蜂須賀さんへ**
4. **アークメディカル 髙井様**（別件・`06_介護情報基盤事業/outbox/20260911_髙井様_…md` 下書き未送信）: 候補日3つ → 返信、CRM 重複6件を #90 に寄せて受注確定、担当割当、メール受領の申込を CRM に入れる運用
5. **残っている実装**: 認定事業者の書類サンプル（Issue #5・§6 の回答後）／CRM操作の追加動画3本（担当営業の割当・紹介元・統合。合計見積書は 09-20 に単元8へ追加済み）／**合計お見積もりのご案内（8ページの資料）を CRM から自動生成**（合計見積書は 09-20 に CRM 化済み。残るのは案内資料側。`scripts/quote-cover/` のロジックを `quote-group-doc.js` の `loadQuoteGroupData` に載せ替えれば出せる）／**合計見積書を「番号付きの正式書類」にするか**（採番・Storage 保存・メール送付が要る。次田さん判断）
6. 小さな宿題: 請求書の金額調整表記「¥-29,500」→「−¥29,500」（見た目のみ）／動画の写真2枚は旧画面のまま据え置き（単元3 s07・単元4 s08d）／PO-2026-0049 の入荷登録（届いたら）／**HANDOFF が 400行超 → 古い節を `HANDOFF_ARCHIVE.md` へ**
（運用）CIR415A は半年に1度の通電をアナウンス（2026-07-24 林さん）

## 未決事項

（2026-08-12 に3件すべて実装・本番反映して解消。下の「重要な合意事項」へ移動）

## 重要な合意事項（蒸し返し禁止）

- **認定事業者制度の運用方針**（2026-09-05 MTG・藤田/次田/蜂須賀）: スタッフ全員を一律にタダメンにしない／代表者または主担当者1名以上はタダメン加入／その他の実務担当者はゲストアカウント（1年更新）／理念の説明→共感→加入→認定手続きの順序／案件ごとに「タダメンとして」か「認定事業者として」かを選べる／自社対応分も**支援件数だけ**は報告してもらう／**2026年度はプロトタイプ運用で積極募集はしない**。議事録: Google ドキュメント「介護情報基盤 認定事業者・新タダメン運用相談MTG 議事録」
- **見積もり後の内容変更を容認する**（2026-09-06 次田さん）: 台数・BT/USB・Type-A/C・機種の変更を、支援の調整時にスタッフが CRM で行える設計にする。見積もりは版（version）で積み、出荷確定までは改版、確定後は供給管理の「出荷の修正」で。詳細 `docs/問い合わせ・見積もり・注文の統合_実装計画_20260906.md` §2.1
- **赤の正本は `#E33535`（タダカヨレッド）＋ `#FFE4EC`（ピンク）**。白文字ボタン・ピンク面の文字は `#c02828`
- 認定事業所卸は `appConfig.settings.partnerPricing`（非パススルー）。**CIR415Aは ¥8,000 固定**（2026-07-28）
- **送料は税抜で保存・入力**（発注・出荷とも）。請求書は税抜で積み上げ、消費税は小計に1回だけ
- **AB Circleの送料は1便100台以上が無料**（地域別は北海道¥1,500／関西¥1,100 ほか＝`supply-pricing.js`）
- **入金・未集金の管理単位は出荷(SH)単位**（月締めでまとめる方式は採らない・2026-07-30 次田さん）
- **過入金は返金より「次回請求から差し引く」が基本**（返金も選べる・2026-08-01 次田さん）
- 領収書の**明細編集**は印刷用の一時編集。ただし**発行記録**（番号・発行日・金額・明細）は `receipts` に保存する（2026-07-30 変更）
- **ICカードリーダーの供給・請求はこのCRMが正本**。ケアプー記録アプリには実装しない
- **過入金の充当は「充当元を人が選ぶ」方式**（2026-08-12 次田さん）。同一請求先は既定チェック＋古い順に自動配分＝従来と同結果。**別請求先（グループ会社）も選べるが既定はオフ・確認ダイアログ必須・自動では絶対に跨がない**。跨いだ場合は請求書に充当元の請求先名を印字する
- **返金の証憑は「返金明細書」**（`type=refund`・番号 RFND）。領収書ではなく当方が支払う側の書面なので印紙は不要。返金内容の正本は `shipments.refunds[]` で、別コレクションは作らない
- **領収書の領収金額は実入金から自動**（2026-08-12）＝`min(純入金, 請求額(充当後))`。過入金の超過分は含めない／一部入金は但し書きを「内金として」に自動変更／充当分は書面に注記。金額は画面で上書き可

## ハマりポイント・注意事項

- **ログインが要る CRM 画面を画像ファイルにする方法（2026-09-06 確立）**: Claude in Chrome の `javascript_tool` で html2canvas を読み込み、要素範囲を `scale:2` で描画 → **Firebase Storage `reports/{name}` に `uploadBytes`**（storage.rules で @tadakayo.jp が書ける）→ `gcloud storage cp` で取得 → 即 `rm`。`<a download>` はダウンロード確認ダイアログで止まり、`http://127.0.0.1` への fetch は **Chrome の Private Network Access で応答なし（45秒タイムアウト）**になるので使わない。一覧は撮る前に DOM のテキストノードをサンプル値へ置換し、正規表現で漏れ0を確認。**モーダルは背景の一覧が縁に写り込む**ので切り出しでモーダル本体だけにする
- **`mitsumori.html` の引き継ぎと郵便番号自動入力の順序**: `loadLeadToken()` が `contactZip` に値を入れて `input` を発火すると `wireZipAutofill` が zipcloud を引き、`city` を「◯◯市」に上書きする（区は住所欄が空のときだけ補われる）。引き継ぎ時は `contactZipAutofill.markLookedUp(digits)` で検索済み扱いにしてある。**注文モーダルの `set()` は input を発火しない**ので同じ問題は起きない
- **本番の通し確認は自動通知・メールが実際に飛ぶ**（webhookLpInquiry／webhookMitsumori／acceptQuote／reviseQuote の Chat 通知、事業所宛メール）。宛先は自分のアドレスにし、事業所名に【削除予定テスト】を付け、終わったら cases/quotes/shipments/offices/activities/leadTokens/Storage `quotes/{caseId}/` を REST で削除する（`scratchpad/fs_query.sh` のような runQuery ラッパーで残存確認）

- **html2canvas（html2pdf）は `@media print` を見ない**。画面の DOM をそのまま渡すと `.rcpt-noprint` や `<input>` が PDF に写る。帳票のメール添付は `printableClone()`（supply-print.js）で複製を整えてから渡す（2026-09-06）
- **html2pdf は「そのときの画面幅のレイアウト」をそのまま写す**（2026-09-06 見積書で発生）。`mitsumori.html` の `.est-doc` は `@media (max-width:820px)` で `width:100%` になるため、狭い窓でPDF化するとA4に収まらず左が切れて2ページになった。**A4幅をインラインで固定した複製**（`quotePrintableClone()`・インラインは @media より優先）を渡して解決。`html2canvas.windowWidth` を渡してもCSSのメディアクエリ評価は変わらないので効かない
- 🔴 **`authorizedDomains` を `updateMask` で PATCH するときは一覧の丸ごと置き換えになる。必ず GET してから和集合で送る**（2026-11-09 に一覧を空にして、本番で3日間ログインできなくなった）。手で curl を打たず `node scripts/auth-domains.mjs add <ドメイン>`（計画表示）→ 次田さんの指示のあと `--yes` を使う。スクリプトは GET → 正常時の4件を必ず含む和集合で PATCH → 読み戻して確認まで行い、`remove` でも4件は消せない。今の状態を見るだけなら `node scripts/auth-domains.mjs check`（欠けていれば終了コード2）
- **プレビューチャンネルでログインするには、そのアドレスを承認済みドメインに足す必要がある**（localhost も未登録）。上の `auth-domains.mjs add` で足す（`deploy-hosting.mjs --channel` は終了時に足すためのコマンドを表示する）。既に登録済みのチャンネル名（`sess-edit` 等）を再利用すると手間が省ける。使い終わったプレビューのアドレスは `auth-domains.mjs remove` で消す
- **Functions デプロイ（2026-12-11 に古い手順と新しい手順を1つにまとめた）**: Drive 上の作業フォルダは `functions/node_modules` の読み込みが遅く、Firebase CLI の既定の10秒制限に間に合わない（`Cannot determine backend specification. Timeout after 10000`）。
  - **基本はローカルディスクの作業ツリー（`~/work/…`。`git worktree add` で作る）から出す**
  - Drive 上から出すときは `NODE_OPTIONS=--max-old-space-size=8192 FUNCTIONS_DISCOVERY_TIMEOUT=180` を付ける（2026-09-06 はこれで通った）
  - どちらも `zsh -ic 'gcp tadakayo && …'` で1回にまとめる。`login:use` を設定していないフォルダでは `--account yoshinao-tsukuda@tadakayo.jp` を付ける（無いと279アカウントで `iam.serviceAccounts.ActAs` 403）
  - **成否は `gcloud functions describe … --format="value(updateTime)"` で確認**（`| tail` を挟むと exit code 0 に見える）
- **Playwright MCP のブラウザ（user-data-dir `~/Library/Caches/ms-playwright-mcp/`）に CRM のログインセッションが残っている**（2026-09-06・次田芳尚でログイン）。実機テストはまず `browser_navigate` で本番 URL を開いて試す。ログイン画面が出たら Google のポップアップで次田さんがサインインする必要がある（Claude は資格情報を入力しない）
- **AppleScript から Chrome に流す JS は分離ワールド**（ページの `window` が見えない）。ページの値が要るときは inline `<script>` を注入して `document.body.dataset` 経由で受け取る。ログイン済み窓が無いときは Playwright MCP も Google 認証を通せない（資格情報入力は不可）→ **ローカルハーネス＋Firestore エミュレータ**で検証する（2026-09-06 実施。ルールの境界テストは `firebase emulators:start --only firestore --project demo-kjk` に REST で当てる）
- **push・PR の手順（2026-12-11 書き換え）**: origin は `npo-tadakayo/kjk-tadakayo`。**`gh auth switch` は使わない**（マシン全体の切り替えで、並行中の279の作業を壊す）。タダカヨの gh は `GH_CONFIG_DIR=~/.config/gh-tadakayo` に分けてある。push はその場だけ gh に向ける: `GH_CONFIG_DIR="$HOME/.config/gh-tadakayo" git -c credential.helper= -c credential.helper='!gh auth git-credential' push origin <ブランチ>`。PR も `GH_CONFIG_DIR=… gh pr create …`。正本は親の `タダカヨ_project/CLAUDE.md`「アカウント切替」の節（認証が壊れたときの再ログイン手順もそこ）
- **firebase MCP は使わない**（279 の tougou-db に接続）。kjk-tadakayo の Firestore は**タダカヨのADCトークンで REST 直叩き**（`CLOUDSDK_ACTIVE_CONFIG_NAME=tadakayo` → `gcloud auth print-access-token` → `firestore.googleapis.com/v1/projects/kjk-tadakayo/...`）
- **デプロイは rule05 二段階**: `hosting:channel:deploy {ch} --only admin` → curl検証 → `hosting:clone …:live`（live 昇格は自動承認でブロックされるため次田さんが実行）
- 帳票ページ（supply-print / report）は crm.css を読まない独立CSS。ブランド色を変える時は両方直す
- `/supply.html` は 301 で `/supply` にリダイレクト（curl 検証時は `-L` を付ける）
- **「公開されているか」の確認は curl の目視ではなく version マニフェストで行う**（2026-08-12 に偽陰性を出した）。`GET https://firebasehosting.googleapis.com/v1beta1/sites/{site}/versions/{versionId}/files?pageSize=300` が**そのリリースで実際に配信されていた全ファイル**を返す。curl はファイル名にコロン・日本語・特殊文字が入ると照会が壊れて404になり「公開されていない」と誤読する
- **hosting lp の public は `.`（リポジトリ直下）**。git 管理外のファイルもデプロイされるので、**ルート直下に内部資料を置いたら firebase.json の ignore に必ず追記する**。確認は `node -e "const{listFiles}=require('/opt/homebrew/lib/node_modules/firebase-tools/lib/listFiles.js');console.log(listFiles('.',JSON.parse(require('fs').readFileSync('firebase.json','utf8')).hosting[0].ignore).sort().join('\n'))"`（hosting エミュレータは ignore を無視するので検証に使えない）
- **ignore に日本語パスを書くときは濁点に注意**: Drive上のフォルダ名は NFD（濁点分解）なので、JSON に NFC で書いた `議事録など/**` はマッチしない。濁点を含まない前方一致（`議事*/**`）にする
- **firebase CLI の認証情報が279のものと入れ替わることがある**（2026-08-10 発生・同日復旧済み）: 症状は「`login:list` は `yoshinao-tsukuda@tadakayo.jp` を active と表示するのに、`projects:list` に出るのは tougou-db / voice-memo など**279のプロジェクト**で kjk-tadakayo が無い」→ `hosting:channel:deploy` が「Failed to get Firebase project」で落ちる。**復旧は `firebase login --reauth --account yoshinao-tsukuda@tadakayo.jp`（ブラウザ＝次田さん操作）**。復旧確認は `projects:list` に `kjk-tadakayo (current)` が出ること＋`hosting:channel:list --site kjk-tadakayo` が通ること
  - **回避策は 2026-08-13 にスクリプト化してリポジトリに常設した**（`scripts/deploy-hosting.mjs`・Issue #3 クローズ）。まず `node scripts/deploy-hosting.mjs --target lp --dry-run` で配信対象を確認し、`--channel {名前}` でプレビュー → 確認後に `--live`。以下は同スクリプトが内部でやっていることの説明:
  - gcloud のタダカヨ認証が生きていれば、**Hosting REST API で直接デプロイできる**。`gcloud auth print-access-token --account yoshinao-tsukuda@tadakayo.jp` ＋ ヘッダー `x-goog-user-project: kjk-tadakayo`（これが無いと quota project 未設定で403）。versions作成 → populateFiles → gzipしたファイルをhash単位でアップロード → FINALIZE → releases。⚠️ **firebase.json の headers/redirects は REST では形が違う**（`source`→`glob`、`[{key,value}]`→`{k:v}`、`type`→`statusCode`）。スクリプトは `/private/tmp/.../scratchpad/deploy-hosting.mjs`（セッション破棄で消えるので必要なら repo に移す）
  - **ルール（firestore.rules／firestore.practice.rules／storage.rules）も 2026-10-25 に道具を常設した**（`scripts/deploy-rules.mjs`）。`--target firestore|practice|storage` に `--check`（本番との差分を見るだけ・差分ありは終了コード2）→ `--live`（コミット済みのものだけ・差分表示 → 5秒の猶予 → ruleset 作成 → release 差し替え → 読み直して一致確認）。完了表示に**直前の ruleset＝戻し先**と `--rollback <rulesetId>` のコマンドが出る。firestore 用の ruleset を storage に当てるような取り違えは止める。⚠ 2DB 配列の firebase.json では CLI の `--only firestore:rules` が何も反映しないので、CLI が復旧してもルールはこちらで出すのが確実
- **タダカヨの gcloud ユーザー認証が期限切れ**（2026-08-08 時点）。Firestore REST 直叩きの前に `gcloud auth login`（tadakayo 設定）を通す。ADC は 279 アカウント（y.tsukuda@279279.net）のままなので kjk-tadakayo には使えない

## 再開コマンド

cd ~/Projects/tadakayo/01_システム開発/tadakayo-kiban && claude

## 関連URL・リソース

- LP本番: https://kjk.tadakayo.jp ／ CRM本番: https://kjk-tadakayo-admin.web.app
- GitHub: https://github.com/npo-tadakayo/kjk-tadakayo
- 仕様書: `ENGINEERING_NOTES.md`（正本）／ `MANUAL.md` ／ アプリ内 `/manual` `/engineering`
- アクセス解析: Clarity `wax7x03bg8` ／ GA4 `G-V70326L8MW`（タダカヨ側プロパティ 541485334）
- 旧セッション詳細: `HANDOFF_ARCHIVE.md`

## 他プロジェクトからの受け取り

- **2026-10-31 ／ 送り元: ケアプー事業（02_ケアプー事業）／ 伴走支援 FAQ の展開依頼**
  - 要点: 介護WEBサービスを設定した後、ケアプーで証明書が正しく認識されない事例（10/31・北区・藤田さん対応）。**トップ画面は「有効」でも受信メニューでエラー**。対処＝介護DX証明書を削除（certmgr.msc → 個人 → 証明書 → 削除）→ 再インストール。**介護WEBサービスの設定後は、必ずケアプーの受信メニューを開いて確かめる**
  - 依頼: 介護情報基盤側でも同じ周知をしたい（次田さん）。①**CRM アプリ（kjk-tadakayo）に FAQ を載せる方法**の検討 ②**介護情報基盤のポータル**（社内ポータルの「介護情報基盤について」のページ等）への同じお知らせの掲載
  - 済んでいること: 社内ポータル（CPDS のページ）のお知らせ欄に公開済み（10/31）。ケアプー記録アプリにも FAQ 画面を作る予定（設計案はこれから）
  - 相談: **FAQ の正本をどちらに置くか**（ケアプー記録／CRM）を二重に作らないよう一緒に決めたい
  - 材料: `02_ケアプー事業/_共通/伴走支援FAQ/20261031_伴走支援FAQ_候補一覧.md`（25件・持ち帰り事項21件とサポートデスク相談482件から）／お知らせ文 `…/20261031_社内ポータル_お知らせ_証明書エラー.md`
