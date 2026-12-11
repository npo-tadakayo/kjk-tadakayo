# CRM の画面テスト（scripts/ui）

実際のブラウザ（Playwright の Chromium）で CRM の主要3画面を開き、ロールごとに「見えるべきものが見え、押せないはずのものが押せない」ことを確かめる。

## 使い方

```bash
bash scripts/ui/run.sh          # 全部（4ロール × 3画面）。合格 0 ／ 不合格 1 ／ 準備ができない 2
UI_ROLES=viewer bash scripts/ui/run.sh   # ロールを絞る
```

`run.sh` がやること: エミュレータ（Auth・Firestore）を起動 → ダミーデータを入れる（`seed.mjs`）→ `admin/` を `http://localhost:5055/` で配る（`serve.mjs`）→ テスト（`screens.test.mjs`）→ 後片付け。毎回データを空にしてから入れるので、何度動かしても同じ結果になる。手元で15秒ほど。

要るもの: Java（11以上）、firebase CLI（PATH に無ければ `npx firebase-tools@15.13.0` を使う）、Node 22。Playwright は `scripts/ui/node_modules` にだけ入る（版は `package.json` で固定。無ければ `run.sh` が `npm ci` する）。

ブラウザ: Playwright の既定のブラウザが入っていなければ、手元の `ms-playwright/chromium_headless_shell-*` を自動で探す。決め打ちしたいときは `CHROME_EXE=<実行ファイル>`。

### CI（GitHub Actions・ubuntu）で動かすとき

```yaml
- uses: actions/setup-java   # temurin 21 など（SHA で固定）
- run: npm i -g firebase-tools@15.13.0
- run: cd scripts/ui && npm ci && npx playwright install --with-deps --only-shell chromium
- run: bash scripts/ui/run.sh
```

使うポート: 5055（画面）・8080（Firestore）・9099（Auth）・4400/4500/9150（エミュレータの管理用）。エミュレータの本体は初回に `~/.cache/firebase/emulators` へ取得される（キャッシュすると速い）。秘密の値は要らない。

## 確かめていること

| ロール | 案件一覧 | 案件詳細 | 出荷・請求（supply.html） |
|---|---|---|---|
| admin | 案件2件が出る／新規案件の「登録する」が押せる | 行から開ける（タイトルに事業所名）／「対応記録を追加」が押せる／「完全に削除」が出る | 出荷1件が出る／「新規出荷」が押せる |
| staff | 同上 | 同上。ただし「完全に削除」は出ない | 同上 |
| trainee（練習生） | 練習モードの帯が出る／練習用の案件（あなたの担当 A・B）だけで、本番の案件は出ない | 本番の案件を開くと「案件が見つかりません」で一覧へ戻される／練習用の案件は開ける | 練習モードの帯／本番の出荷は出ない |
| viewer（閲覧のみ） | 閲覧のみの帯／案件2件が出る／新規案件の「登録する」が押せない | 閲覧のみの帯／「対応記録を追加」「連絡先を直す」「重複として対象外にする」が押せない／「完全に削除」は出ない | 閲覧のみの帯／出荷が出る／「新規出荷」「新規発注」・行の「キャンセルにする」が押せない |

どのロール・どの画面でも: ページのエラー（`pageerror`・`console.error`）が0件、思わぬ `alert`/`confirm` が出ていない。準備として、エミュレータにルールが読み込まれている（ログインなしの読み取りが拒否される）ことも確かめる。

ここで確かめるのは「いまの画面の動き」。決め事台帳とのズレはここでは赤にしない（`scripts/guard-ledger.mjs` が持つ）。

## ログインの仕組み

画面のログインは Google の `signInWithPopup`。エミュレータ接続中は、ポップアップが Auth エミュレータの画面（`localhost:9099`）になるので、Playwright で「Add new account」→ メールと表示名を入れる →「Sign in with Google.com」を押す。CRM は `@tadakayo.jp` しか通さないため、テスト用のアドレスは `uitest-*@tadakayo.jp`（エミュレータの中だけに存在するダミー）。ロールは `seed.mjs` が `users/{email}`（`role`・`active: true`）に入れる。

## 本番に繋がない理由

- 画面は `admin/js/emu.js` の条件（ホスト名が `localhost`/`127.0.0.1`・`http:`・`?emu=1`）がそろったときだけ、`projectId` を `demo-kjk` に差し替えてエミュレータへつなぐ。`demo-` で始まるプロジェクトは本番への経路を持たない。
- `run.sh`・`seed.mjs`・`screens.test.mjs` はそれぞれ、プロジェクトIDが `demo-kjk` であること、エミュレータの宛先がローカルであることを確かめてから動く。ログインのポップアップがエミュレータ以外を開いたら不合格にする。
- 外への通信は Firebase SDK（gstatic）と、画面がもともと読む CDN（tabler 等）と npm の取得だけ。

## ルールについて（エミュレータの制約）

本番は DB ごとにルールが違う（`(default)`＝`firestore.rules`、練習DB `practice`＝`firestore.practice.rules`）が、Firestore エミュレータは1つのルールを全DBに当てる。そこで `seed.mjs` が「本番DBのルール ＋ 練習DBのルール（`database == 'practice'` のときだけ効くよう絞ったもの）」を組み立ててエミュレータに読み込ませる。元のルールファイルは書き換えない。`(default)` は本番のルールそのもので、練習DBは練習DBのルールに本番のルールの許可が足されるだけ（練習DBに `users` は無いので実質同じ）。
