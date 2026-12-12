#!/usr/bin/env bash
# CRM の画面テストを1コマンドで動かす（2026-12-12）
#   bash scripts/ui/run.sh
#
# エミュレータ（Auth・Firestore）を起動 → ダミーデータ → admin/ を http://localhost:${UI_PORT:-5055}/ で配信
# → Playwright（Chromium）で 4ロール × 4画面（＋閲覧のみ・スタッフはほかの画面の読むための操作）を確かめる → 後片付け（エミュレータ・サーバを止める）。
# 本番（kjk-tadakayo）には繋がない。プロジェクトIDは demo-kjk 以外を受け付けない。
# 終了コード: 全部合格 0 ／ 1件でも不合格 1 ／ 準備ができない 2
#
# 環境変数（どれも任意）
#   CHROME_EXE    使うブラウザの実行ファイル（Playwright の既定のブラウザが入っていないとき）
#   FIREBASE_BIN  firebase CLI のコマンド（既定: PATH の firebase → 無ければ npx firebase-tools@15.13.0）
#   UI_PORT       admin/ を配るポート（既定 5055）
#   UI_ROLES      確かめるロール（既定 admin,staff,trainee,viewer）
set -uo pipefail

UI_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd -P)"
PROJECT="${UI_PROJECT:-demo-kjk}"
FIREBASE_TOOLS_VERSION="15.13.0"

# 本番に繋がないための関所
if [ "$PROJECT" != "demo-kjk" ]; then
  echo "プロジェクトID '$PROJECT' では動かさない（demo-kjk だけ）" >&2; exit 2
fi

# Java（Firestore エミュレータに要る）
if [ -x /opt/homebrew/opt/openjdk/bin/java ]; then export PATH="/opt/homebrew/opt/openjdk/bin:$PATH"; fi
if ! java -version >/dev/null 2>&1; then
  echo "Java が見つからない（Mac: brew install openjdk ／ CI: actions/setup-java）" >&2; exit 2
fi

# firebase CLI（zsh の関数ラッパーは bash から見えないので、実体かnpxを使う）
if [ -n "${FIREBASE_BIN:-}" ]; then
  read -r -a FB <<< "$FIREBASE_BIN"
elif command -v firebase >/dev/null 2>&1 && firebase --version >/dev/null 2>&1; then
  FB=(firebase)
else
  FB=(npx --yes "firebase-tools@${FIREBASE_TOOLS_VERSION}")
fi

# Playwright（scripts/ui の中だけに入れる。版は package.json / package-lock.json で固定）
cd "$UI_DIR"
if [ ! -d node_modules/playwright ]; then
  echo "== Playwright を入れる（scripts/ui/node_modules）"
  npm ci --no-audit --no-fund || { echo "npm ci に失敗" >&2; exit 2; }
fi

# ブラウザ: CHROME_EXE があればそれ。無ければ Playwright の既定。既定が入っていなければ手元の headless shell を探す
if [ -z "${CHROME_EXE:-}" ]; then
  DEF="$(node -e 'console.log(require("playwright").chromium.executablePath())' 2>/dev/null || true)"
  if [ -z "$DEF" ] || [ ! -x "$DEF" ]; then
    CAND="$(ls -d "$HOME"/Library/Caches/ms-playwright/chromium_headless_shell-*/chrome-headless-shell-*/chrome-headless-shell \
                  "$HOME"/.cache/ms-playwright/chromium_headless_shell-*/chrome-headless-shell-*/chrome-headless-shell 2>/dev/null | sort -V | tail -1)"
    if [ -n "$CAND" ]; then
      export CHROME_EXE="$CAND"
      echo "== Playwright の既定のブラウザが無いので、手元のものを使う: $CHROME_EXE"
    else
      echo "ブラウザが無い: cd scripts/ui && npx playwright install chromium（または CHROME_EXE を指定）" >&2; exit 2
    fi
  fi
fi

# 後片付け（エミュレータのログ。エミュレータとサーバは emulators:exec が終わると止まる）
cleanup() { rm -f "$UI_DIR"/firestore-debug.log "$UI_DIR"/firebase-debug.log; }
trap cleanup EXIT

START=$(date +%s)
echo "== エミュレータを起動してテスト（project=$PROJECT・firebase: ${FB[*]}）"
"${FB[@]}" emulators:exec --config "$UI_DIR/firebase.json" --only auth,firestore --project "$PROJECT" \
  "node screens.test.mjs" < /dev/null
rc=$?
echo "== 終了コード $rc（$(( $(date +%s) - START )) 秒）"
[ "$rc" = 0 ] || rc=1
exit "$rc"
