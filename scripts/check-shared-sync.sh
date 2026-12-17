#!/bin/bash
# 画面（admin）と Functions で共有する純粋関数のコピーが一致しているか（check-pricing-sync.sh と同じ方式）。
#   ・functions/first-contact.mjs … 初期連絡の超過判定。正本は admin/js/first-contact.js（画面の案件一覧と同じ判定を日次まとめで使う）
#   ・functions/office-merge.mjs … 事業所の編集・統合の判定。正本は admin/js/office-merge.js（画面の重複候補・練習モードと Functions の統合で同じ判定を使う）
#   ・functions/warehouse-rules.mjs … 倉庫の画面と倉庫の Callable の判定。正本は admin/js/warehouse-rules.js（2026-10-24）
#   ・functions/trainer-rules.mjs … トレーナー認定の判定。正本は admin/js/trainer-rules.js（2026-11-12）
#   ・functions/ship-steps-rules.mjs … 発送の5段（依頼→受付→確認→発送準備→発送完了）の判定。正本は admin/js/ship-steps-rules.js（2026-11-12）
#   ・functions/pm-discount.mjs … 伴走支援費の PM 値引きの判定。正本は admin/js/pm-discount.js（2026-11-13）
#   ・functions/order-ship-rules.mjs … 認定事業者の受注と出荷のつなぎの判定。正本は admin/js/order-ship-rules.js（2026-11-15 倉庫の発送完了で使う）
#   ・functions/manual-support-fee.mjs … 伴走支援費の任意の金額の行の判定（標準額 belowStandardCheck ほか）。正本は admin/js/manual-support-fee.js
#     （2026-12-12 決定19・ズレ一覧 R3: 標準額より安い出荷の見張り onShipmentBelowStandard が画面と同じ判定を使う）
#   ・functions/quote-group-join-rules.mjs … 1件ずつ作った見積もりを「まとめ見積もり」に入れる・外すときの判定。正本は admin/js/quote-group-join-rules.js
#     （2026-12-13 画面の改良 第4弾 U9a: 画面の入れる画面と Callable staffJoinQuoteGroup / staffLeaveQuoteGroup が同じ判定を使う）
#   ・functions/quote-group-send-rules.mjs … 合計見積書から「まとめて事業所へ送付」するときの判定（1通10事業所・宛先の候補・件名）。正本は admin/js/quote-group-send-rules.js
#     （2026-12-13 画面の改良 第4弾 U9c: 画面の確認と Callable staffSendQuoteGroupMail が同じ判定を使う）
#     functions は CommonJS で ESM の admin 側を require できないため、拡張子だけ .mjs にしたバイト単位で同じコピーを置く。
#   ・functions/reply-wait.mjs … 返事待ちの判定（印を付ける項目・状態が進んだかの判定・日数）。正本は admin/js/reply-wait.js
#     （2026-12-13 画面の改良 第4弾 U10: ホーム・やりとり・案件詳細の画面と、見積メールの対応記録に印を付ける Functions が同じ項目名・判定を使う）
#   ・functions/triage-rules.mjs … 振り分け担当の読み方（空の県は空・県が不明は unknownPref の人たち）。正本は admin/js/triage-rules.js
#     （2026-12-14 第1段: 設定・ホーム・案件一覧の画面と、受付通知の Functions が同じ読み方をする）
#   ・functions/area.mjs … 案件の県の決め方（areaOf: 事業所の県→事業所の住所→案件の住所）。正本は admin/js/area.js
#     （2026-12-14 レビュー指摘: 画面の「振り分け待ち」と受付通知の 🧭📍 が同じ県を出す）
#   ・functions/reward-core.mjs … 伴走実績と報酬の数え方（完了の判定・報酬の行・月次の報告）。正本は admin/js/reward-core.js
#     （2026-12-14 第2段: 第3段の Callable と画面が同じ数え方を使う）
#   ・functions/quote-expiry.mjs … 見積もりの有効期限の判定（発行中で validUntil が今以前＝期限切れ）。正本は admin/js/quote-expiry.js
#     （2026-12-17: 画面の送付・再送・承諾書の印刷の止め方と、Functions の resendQuoteMail・saveQuotePdf が同じ判定を使う）
# 違っていたら正本（admin 側）からコピーし直して揃える。
cd "$(dirname "$0")/.."
ok=1
if cmp -s admin/js/first-contact.js functions/first-contact.mjs; then
  echo "OK: admin/js/first-contact.js と functions/first-contact.mjs は一致"
else
  echo "NG: admin/js/first-contact.js と functions/first-contact.mjs が違う。cp admin/js/first-contact.js functions/first-contact.mjs"
  ok=0
fi
if cmp -s admin/js/office-merge.js functions/office-merge.mjs; then
  echo "OK: admin/js/office-merge.js と functions/office-merge.mjs は一致"
else
  echo "NG: admin/js/office-merge.js と functions/office-merge.mjs が違う。cp admin/js/office-merge.js functions/office-merge.mjs"
  ok=0
fi
if cmp -s admin/js/warehouse-rules.js functions/warehouse-rules.mjs; then
  echo "OK: admin/js/warehouse-rules.js と functions/warehouse-rules.mjs は一致"
else
  echo "NG: admin/js/warehouse-rules.js と functions/warehouse-rules.mjs が違う。cp admin/js/warehouse-rules.js functions/warehouse-rules.mjs"
  ok=0
fi
if cmp -s admin/js/trainer-rules.js functions/trainer-rules.mjs; then
  echo "OK: admin/js/trainer-rules.js と functions/trainer-rules.mjs は一致"
else
  echo "NG: admin/js/trainer-rules.js と functions/trainer-rules.mjs が違う。cp admin/js/trainer-rules.js functions/trainer-rules.mjs"
  ok=0
fi
if cmp -s admin/js/ship-steps-rules.js functions/ship-steps-rules.mjs; then
  echo "OK: admin/js/ship-steps-rules.js と functions/ship-steps-rules.mjs は一致"
else
  echo "NG: admin/js/ship-steps-rules.js と functions/ship-steps-rules.mjs が違う。cp admin/js/ship-steps-rules.js functions/ship-steps-rules.mjs"
  ok=0
fi
if cmp -s admin/js/pm-discount.js functions/pm-discount.mjs; then
  echo "OK: admin/js/pm-discount.js と functions/pm-discount.mjs は一致"
else
  echo "NG: admin/js/pm-discount.js と functions/pm-discount.mjs が違う。cp admin/js/pm-discount.js functions/pm-discount.mjs"
  ok=0
fi
if cmp -s admin/js/order-ship-rules.js functions/order-ship-rules.mjs; then
  echo "OK: admin/js/order-ship-rules.js と functions/order-ship-rules.mjs は一致"
else
  echo "NG: admin/js/order-ship-rules.js と functions/order-ship-rules.mjs が違う。cp admin/js/order-ship-rules.js functions/order-ship-rules.mjs"
  ok=0
fi
if cmp -s admin/js/manual-support-fee.js functions/manual-support-fee.mjs; then
  echo "OK: admin/js/manual-support-fee.js と functions/manual-support-fee.mjs は一致"
else
  echo "NG: admin/js/manual-support-fee.js と functions/manual-support-fee.mjs が違う。cp admin/js/manual-support-fee.js functions/manual-support-fee.mjs"
  ok=0
fi
if cmp -s admin/js/quote-group-join-rules.js functions/quote-group-join-rules.mjs; then
  echo "OK: admin/js/quote-group-join-rules.js と functions/quote-group-join-rules.mjs は一致"
else
  echo "NG: admin/js/quote-group-join-rules.js と functions/quote-group-join-rules.mjs が違う。cp admin/js/quote-group-join-rules.js functions/quote-group-join-rules.mjs"
  ok=0
fi
if cmp -s admin/js/quote-group-send-rules.js functions/quote-group-send-rules.mjs; then
  echo "OK: admin/js/quote-group-send-rules.js と functions/quote-group-send-rules.mjs は一致"
else
  echo "NG: admin/js/quote-group-send-rules.js と functions/quote-group-send-rules.mjs が違う。cp admin/js/quote-group-send-rules.js functions/quote-group-send-rules.mjs"
  ok=0
fi
if cmp -s admin/js/reply-wait.js functions/reply-wait.mjs; then
  echo "OK: admin/js/reply-wait.js と functions/reply-wait.mjs は一致"
else
  echo "NG: admin/js/reply-wait.js と functions/reply-wait.mjs が違う。cp admin/js/reply-wait.js functions/reply-wait.mjs"
  ok=0
fi
if cmp -s admin/js/triage-rules.js functions/triage-rules.mjs; then
  echo "OK: admin/js/triage-rules.js と functions/triage-rules.mjs は一致"
else
  echo "NG: admin/js/triage-rules.js と functions/triage-rules.mjs が違う。cp admin/js/triage-rules.js functions/triage-rules.mjs"
  ok=0
fi
if cmp -s admin/js/area.js functions/area.mjs; then
  echo "OK: admin/js/area.js と functions/area.mjs は一致"
else
  echo "NG: admin/js/area.js と functions/area.mjs が違う。cp admin/js/area.js functions/area.mjs"
  ok=0
fi
if cmp -s admin/js/reward-core.js functions/reward-core.mjs; then
  echo "OK: admin/js/reward-core.js と functions/reward-core.mjs は一致"
else
  echo "NG: admin/js/reward-core.js と functions/reward-core.mjs が違う。cp admin/js/reward-core.js functions/reward-core.mjs"
  ok=0
fi
if cmp -s admin/js/quote-expiry.js functions/quote-expiry.mjs; then
  echo "OK: admin/js/quote-expiry.js と functions/quote-expiry.mjs は一致"
else
  echo "NG: admin/js/quote-expiry.js と functions/quote-expiry.mjs が違う。cp admin/js/quote-expiry.js functions/quote-expiry.mjs"
  ok=0
fi
[ "$ok" = "1" ] && exit 0 || exit 1
