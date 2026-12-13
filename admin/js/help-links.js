// admin/js/help-links.js — 案件詳細の「?」リンク（マニュアルの節への対応表・2026-12-13 画面の改良 第2弾 U5・次田さん承認）
//
// 区切りのキー（case-progress.js の PROGRESS_STEPS）と、タブのキー（case-detail.html の data-tab）から、
// マニュアル（admin/manual.html）の節の id へ引く。対応表はここ1か所だけ。純粋関数のみ（DOM に触れない）。
// 行き先が実在するかは scripts/test-help-links.mjs が manual.html を読んで確かめる。
import { esc } from "./html-escape.js";

/** 区切り → マニュアルの節（id は manual.html の id="s-…"・label は「?」の読み上げ名） */
export const STEP_HELP = {
  intake:  { id: "s-first",       label: "初期連絡の期限（申込から5営業日）" },
  quote:   { id: "s-quote-view",  label: "見積書を表示・印刷・PDFで送る" },
  order:   { id: "s-quote-accept", label: "電話・メールで受けた申込を受注確定にする" },
  prep:    { id: "s-pre",         label: "事前準備のご案内" },
  ship:    { id: "s-ship",        label: "発注・出荷の基本" },
  support: { id: "s-support-edit", label: "伴走支援の記録を直す" },
  apply:   { id: "s-flow",        label: "案件の進み方（全体の流れ）" },
  done:    { id: "s-flow",        label: "案件の進み方（全体の流れ）" },
};

/** タブ → マニュアルの節 */
export const TAB_HELP = {
  timeline:  { id: "s-case",       label: "案件を進める（基本操作）" },
  pre:       { id: "s-pre",        label: "事前準備のご案内" },
  onsite:    { id: "s-support-edit", label: "伴走支援の記録を直す" },
  documents: { id: "s-flow",       label: "案件の進み方（全体の流れ）" },
  shipping:  { id: "s-shipnotice", label: "出荷の流れ：出荷を依頼する → 発送済にする" },
  subsidy:   { id: "s-flow",       label: "案件の進み方（全体の流れ）" },
  after:     { id: "s-flow",       label: "案件の進み方（全体の流れ）" },
  ai:        { id: "s-ai",         label: "AIアシスタントを使う" },
};

/** 区切りのキー → { id, label }。知らないキーは null */
export const stepHelp = (key) => STEP_HELP[key] || null;
/** タブのキー → { id, label }。知らないキーは null */
export const tabHelp = (key) => TAB_HELP[key] || null;

/** 「?」リンクの HTML（新しいタブで開く）。h が null なら "" */
export function helpLinkHtml(h, extraClass = "") {
  if (!h) return "";
  return `<a class="help-q${extraClass ? " " + esc(extraClass) : ""}" href="/manual.html#${esc(h.id)}" target="_blank" rel="noopener" aria-label="マニュアル: ${esc(h.label)}（新しいタブで開きます）">?</a>`;
}
