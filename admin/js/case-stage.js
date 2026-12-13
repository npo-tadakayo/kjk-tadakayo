// admin/js/case-stage.js — 案件の「いまの区切り」で確かめること／次にやること（2026-12-13 画面の改良 第2弾 U4a・次田さん承認）
//
// 8つの区切り（case-progress.js の PROGRESS_STEPS）ごとに「確かめること」を決め、上から順に見て
// 最初の「まだ」を「次にやること」にする。全部済なら「状態を『○○』に進めます」を出すだけで、状態は自動で変えない（判断2）。
// 純粋関数だけを置く（DOM・Firestore に触れない）。画面（case-detail.js）は U4b で読む。テスト: node scripts/test-case-stage.mjs
//
// ctx（読み込んだ材料。無い／まだ届いていないものは null か未指定＝「分からない」）:
//   { activities, quotes, shipments, support: { pre, onsite, performance }, documents, subsidy, orderByConsent, today }
//   today は日本時間の "YYYY-MM-DD"（無ければ訪問日が来たかは「分からない」）。
//   事業所・事業種別・訪問日・担当営業・見積の有無・受注・承諾書は案件（kase）の項目だけで決まる（材料の読み込みを待たない）。
// 各項目の state: "done"（済）／"todo"（まだ）／"unknown"（材料がまだ届いていない）。
//
// nextStepOf は、前のほうの項目が "unknown" のとき null を返す（材料が届く前に「次にやること」を決めつけない。
//   画面は null のあいだ従来の「次の一手」（constants.js NEXT_ACTION）を出し、届いたら切り替える）。

import { caseProgress, PROGRESS_STEPS, shipStageOf } from "./case-progress.js";
import { esc } from "./html-escape.js";
import { PHASES, STATUS_LABELS, STATUS_ORDER, LOST } from "./constants.js";
import { PRE_KEYS, ONSITE_KEYS, DOC_FIELDS } from "./learning-core.js";
import { completionWarnings } from "./case-complete-check.js";
import { stepHelp, helpLinkHtml } from "./help-links.js"; // 「?」（マニュアルへ・U5）

/** 区切りの番号 → 5つの大きな見出し（PHASES）の添字 */
export const STEP_TO_PHASE_INDEX = [0, 0, 0, 1, 1, 2, 3, 4];

const D = "done", T = "todo", U = "unknown";
const STATUS_GO = { tab: null, focus: "statusSelect", button: "状態を選ぶ" }; // case-detail.html の状態の選択欄

const has = (v) => v !== null && v !== undefined;
const st = (b, unknownWhen) => (unknownWhen ? U : (b ? D : T));
/** 材料 x が読めていなければ unknown、読めていれば pred(x) で済/まだ */
const need = (x, pred) => (!has(x) ? U : (pred(x) ? D : T));

/** 案件の最新の見積（latestQuoteId に合うもの。無ければ一覧の最後） */
function latestQuote(kase, quotes) {
  if (!Array.isArray(quotes) || !quotes.length) return null;
  return quotes.find((q) => q && q.id === kase.latestQuoteId) || quotes[quotes.length - 1];
}

function isOrdered(kase) { return Number(kase.status) >= 3 || !!kase.orderedAt; }

/** 区切りの番号 → 確かめること（kase・ctx から）。go は押すと開く場所（case-detail.js の nextStepBtn と同じ形） */
function checksOf(index, kase, ctx) {
  const c = ctx || {};
  const support = c.support || {};
  const preOk = (pre) => PRE_KEYS.every((k) => pre && pre[k] && pre[k].status === "ok"); // 「△要対応」「×NG」は済にしない
  const g = (tab, focus, button) => ({ tab, focus, button });
  switch (index) {
    case 0: // 受付
      return [
        { key: "activity", label: "対応記録を残した", action: "対応記録を残します",
          state: need(c.activities, (a) => Array.isArray(a) && a.length > 0), go: g("timeline", "addActivityBtn", "対応記録を追加") },
        { key: "office", label: "事業所を登録した", action: "事業所を登録します",
          state: st(!!(kase.officeId || (c.office && c.office.id))), go: g(null, "caseTitle", "事業所を確かめる") },
        { key: "serviceType", label: "事業種別を入れた", action: "事業種別を入れます",
          state: st(!!kase.serviceType), go: g(null, "serviceTypeSelect", "事業種別を選ぶ") },
      ];
    case 1: { // 見積
      const lq = latestQuote(kase, c.quotes);
      return [
        { key: "quoteMade", label: "見積を作った", action: "見積を作ります",
          state: kase.latestQuoteId ? D : need(c.quotes, (q) => Array.isArray(q) && q.length > 0), go: g("timeline", "quoteCard", "見積を見る") },
        // メールで送った（mailedAt＝PDF送付済み・noticeMailedAt＝お知らせメール）。手渡しを記録する項目は見積に無いので、手渡しは対応記録で残す
        { key: "quoteSent", label: "見積を送った", action: "見積を事業所へ送ります",
          state: need(c.quotes, () => !!(lq && (lq.mailedAt || lq.noticeMailedAt))), go: g("timeline", "quoteCard", "見積を見る") },
        { key: "quoteReply", label: "お返事（発注）をもらった", action: "お返事（発注）を待ち、届いたら受注確定にします",
          state: st(isOrdered(kase)), go: g("timeline", "quoteCard", "見積を見る") },
      ];
    }
    case 2: { // 発注
      const list = [
        { key: "ordered", label: "受注確定にした", action: "受注確定にします",
          state: st(isOrdered(kase)), go: g("timeline", "quoteCard", "見積を見る") },
      ];
      if (c.orderByConsent) {
        list.push({ key: "orderConsent", label: "承諾書の署名がある", action: "承諾書の署名を受け取ります",
          state: st(!!kase.orderConsentToken && kase.orderConsentStale !== true), go: g("timeline", "quoteCard", "見積を見る") });
      }
      list.push({ key: "assignee", label: "担当営業が決まっている", action: "担当営業を決めます",
        state: st(!!kase.assignedUserId), go: g(null, "assigneeSelect", "担当営業を選ぶ") });
      return list;
    }
    case 3: // 準備
      return [
        { key: "preGuide", label: "事前準備のご案内を送った", action: "事前準備のご案内を送ります",
          state: st(!!kase.preGuideMailedAt), go: g("pre", "preGuideMailBtn", "ご案内を送る") },
        { key: "visitDate", label: "訪問日が決まっている", action: "訪問日を決めます",
          state: st(!!kase.visitDate), go: g(null, "visitDateInput", "訪問日を入れる") },
        { key: "preChecks", label: "事前確認8項目がそろっている", action: "事前確認8項目をそろえます",
          state: need(support.pre, preOk), go: g("pre", null, "事前確認へ") },
      ];
    case 4: { // 出荷
      const ship = has(c.shipments) ? shipStageOf(c.shipments) : null;
      return [
        { key: "shipRequested", label: "出荷を依頼した", action: "出荷を依頼します",
          state: !has(c.shipments) ? U : (ship === "requested" || ship === "shipped" ? D : T), go: g("shipping", null, "出荷・請求・入金へ") },
        { key: "shipped", label: "発送済みになった", action: "発送します（発送済みにします）",
          state: !has(c.shipments) ? U : (ship === "shipped" ? D : T), go: g("shipping", null, "出荷・請求・入金へ") },
      ];
    }
    case 5: // 伴走支援
      return [
        { key: "visitCame", label: "訪問日が来た", action: "訪問日を待ちます",
          state: !kase.visitDate ? T : (typeof c.today === "string" && c.today ? (kase.visitDate <= c.today ? D : T) : U),
          go: g(null, "visitDateInput", "訪問日を確かめる") },
        { key: "onsiteSteps", label: "当日の工程7項目を終えた", action: "当日の工程7項目を実施します",
          state: need(support.onsite, (o) => ONSITE_KEYS.every((k) => o && o.steps && o.steps[k] && o.steps[k].done === true)), go: g("onsite", null, "当日タブへ") },
        // 実施の記録は日付・実施者・区分を保存したときにできる（buildPerformance）。日付があれば記録済み
        { key: "performance", label: "伴走支援の実施を記録した", action: "伴走支援の実施を記録します",
          state: need(support.performance, (p) => !!(p && (p.date || p.performerId))), go: g("onsite", null, "当日タブへ") },
      ];
    case 6: { // 申請
      const sub = (f) => need(c.subsidy, (s) => !!(s && s[f]));
      const rejected = has(c.subsidy) && c.subsidy && c.subsidy.status === "rejected"; // 不採択は入金が来ない（case-complete-check.js と同じ）
      const list = [
        { key: "docs", label: "申請の書類6点がそろった", action: "申請の書類6点をそろえます",
          state: need(c.documents, (d) => DOC_FIELDS.every((f) => d && d[f] === true)), go: g("documents", null, "書類チェックへ") },
        { key: "applied", label: "申請日を記録した", action: "申請日を記録します",
          state: sub("applicationDate"), go: g("subsidy", "applicationDate", "申請情報へ") },
        rejected
          ? { key: "adopted", label: "結果（不採択）を記録した", action: "結果（不採択）を記録します",
              state: need(c.subsidy, (s) => !!(s && (s.decisionReceivedAt || s.status === "rejected"))), go: g("subsidy", "decisionReceivedAt", "申請情報へ") }
          : { key: "adopted", label: "採択を記録した", action: "採択の結果を待ち、届いたら記録します",
              state: sub("decisionReceivedAt"), go: g("subsidy", "decisionReceivedAt", "申請情報へ") },
      ];
      if (!rejected) {
        // 入金済み（status deposited）は入金日が空でも済（completionWarnings と同じ）
        list.push({ key: "deposited", label: "入金を記録した", action: "入金を確認して記録します",
          state: need(c.subsidy, (s) => !!(s && (s.actualDepositDate || s.status === "deposited"))), go: g("subsidy", "actualDepositDate", "申請情報へ") });
      }
      return list;
    }
    case 7: { // 完了
      // 出荷側の請求・入金・領収証（completionWarnings の先頭5種）だけを見る。助成金側の2種は上の申請の区切りの話なので、ダミーで外す
      const shipOk = (ships) => completionWarnings({ shipments: ships, subsidy: { applicationDate: "x", actualDepositDate: "x" } }).length === 0;
      return [
        { key: "shipMoney", label: "出荷の請求・入金・領収証が済んだ", action: "出荷の請求・入金・領収証を済ませます",
          state: need(c.shipments, (ships) => (Array.isArray(ships) && ships.length === 0) || shipOk(ships)), go: g("shipping", null, "出荷・請求・入金へ") },
        { key: "completed", label: "完了にした", action: "完了にします", state: T, go: { ...STATUS_GO }, advance: true },
      ];
    }
    default: return [];
  }
}

/**
 * いまの区切りの「確かめること」。失注・案件完了（13）・状態が分からない案件は null。
 * @returns {{stepIndex:number, stepKey:string, phase:{id:number,label:string,color:string},
 *   checks:{key:string,label:string,action:string,state:"done"|"todo"|"unknown",go:{tab:string|null,focus:string|null,button:string}}[]}|null}
 */
export function stageChecks(kase, ctx) {
  if (!kase) return null;
  const status = Number(kase.status);
  if (status === LOST || status === 13) return null;
  const p = caseProgress(kase, { shipments: has(ctx && ctx.shipments) ? ctx.shipments : null, orderByConsent: !!(ctx && ctx.orderByConsent) });
  if (p.lost || p.finished || p.current < 0) return null;
  const idx = p.current;
  const ph = PHASES[STEP_TO_PHASE_INDEX[idx]];
  return {
    stepIndex: idx,
    stepKey: PROGRESS_STEPS[idx].key,
    phase: { id: ph.id, label: ph.label, color: ph.color },
    checks: checksOf(idx, kase, ctx),
  };
}

/** 次の状態（STATUS_ORDER で今の次。失注 4 は飛ばす）。無ければ null */
export function nextStatusOf(status) {
  const order = STATUS_ORDER.filter((s) => s !== LOST);
  const i = order.indexOf(Number(status));
  return i >= 0 && i + 1 < order.length ? order[i + 1] : null;
}

const advanceStep = (status) => {
  const n = nextStatusOf(status);
  return n ? { text: `状態を『${STATUS_LABELS[n]}』に進めます`, go: { ...STATUS_GO }, kind: "advance" } : null;
};

/**
 * 次にやること。最初の「まだ」の項目＝ { text, go, kind: "check" }。全部済なら kind "advance"（状態の選択欄へ移るだけ）。
 * 手前に "unknown"（材料がまだ届いていない）があれば null（画面は従来の次の一手のまま待つ）。
 * 失注・完了済・分からない案件も null。
 */
export function nextStepOf(kase, ctx) {
  const s = stageChecks(kase, ctx);
  if (!s) return null;
  const status = Number(kase.status);
  // 申請の区切りは状態ごとに出口が違う: 9→書類6点と申請日／10→採択（決定通知）／11→入金。出口までの項目だけで「進める」かを決める
  const upto = s.stepKey === "apply" ? Math.min(s.checks.length, ({ 9: 2, 10: 3, 11: 4 })[status] || s.checks.length) : s.checks.length;
  for (const c of s.checks.slice(0, upto)) {
    if (c.state === U) return null;
    if (c.state === T) {
      if (c.advance) return advanceStep(kase.status); // 完了の区切りの最後（完了にした）は状態を進める
      return { text: c.action, go: { ...c.go }, kind: "check" };
    }
  }
  // 受付の確認が全部済でも、状態が「確認中」（2）なら受付の区切りのまま＝まだ見積が無い。受注確定を勧めず、見積づくりを案内する
  if (s.stepKey === "intake" && status === 2) {
    return { text: "見積を作ります", go: { tab: "timeline", focus: "quoteCard", button: "見積もりを作る" }, kind: "check" };
  }
  return advanceStep(kase.status);
}

/**
 * 5つの大きな見出し（受付・受注／準備／伴走支援／申請・採択／完了・フォロー）。
 * @param {object} p caseProgress の結果
 * @returns {{id:number,label:string,color:string,steps:number[],current:boolean,state:"done"|"current"|"todo"}[]}
 *   steps = その見出しに入る区切りの番号。失注・状態が分からないときは current も done も無し（すべて "todo"）
 */
export function phaseHeadings(p) {
  const cur = p && !p.lost && typeof p.current === "number" ? p.current : -1;
  return PHASES.map((ph, pi) => {
    const steps = STEP_TO_PHASE_INDEX.map((x, i) => (x === pi ? i : -1)).filter((i) => i >= 0);
    const current = cur >= 0 && steps.includes(cur);
    const allDone = !!p && !p.lost && cur >= 0 && steps.every((i) => p.steps[i] && p.steps[i].state === "done");
    return { id: ph.id, label: ph.label, color: ph.color, steps, current: current && !p.finished, state: allDone ? "done" : (current ? "current" : "todo") };
  });
}

const HEAD_STATE_JA = { done: "済", current: "いま", todo: "まだ" };

/**
 * 段階バーの見出し（5つ。帯の8区切りの上に、それぞれがまたぐ区切りの数だけ横に広げて出す）。HTML の文字列だけ作る。
 * 色は見出しの上の線にだけ使い、文字は濃い色のまま（背景と文字のコントラストを4.5:1以上に保つ・色だけに頼らず「いま」の文字も付ける）。
 * 失注・状態が分からない案件（帯の区切りが出ないもの）は "" を返す。
 * @param {object} p caseProgress の結果
 */
export function phaseBarHtml(p) {
  if (!p || p.lost || p.current < 0) return "";
  const heads = phaseHeadings(p);
  const items = heads.map((h) => {
    const first = h.steps[0] + 1, span = h.steps.length;
    const cur = h.current ? ' aria-current="step"' : "";
    return `<li class="cp-phase cp-phase-${h.state}${h.current ? " cp-phase-current" : ""}" data-phase="${h.id}" style="grid-column:${first} / span ${span};--cp-phase-color:${esc(h.color)}"${cur}>`
      + `<span class="cp-phase-name">${esc(h.label)}</span><span class="visually-hidden">（${HEAD_STATE_JA[h.state]}）</span></li>`;
  }).join("");
  return `<ol class="cp-phases" aria-label="大きな段階">${items}</ol>`;
}

const CHECK_MARK = { done: "✓", todo: "□", unknown: "—" };
const CHECK_JA = { done: "済", todo: "まだ", unknown: "分からない" };

/**
 * いまの区切りの「確かめること」の短い一覧（済は ✓・まだは □・分からないは —。読み上げ用に「済／まだ／分からない」の文字も付ける）。
 * @param {object|null} stage stageChecks の結果。null なら ""
 */
export function checksHtml(stage) {
  if (!stage || !stage.checks || !stage.checks.length) return "";
  const lis = stage.checks.map((c) =>
    `<li class="cp-check cp-check-${c.state}" data-check="${esc(c.key)}"><span class="cp-check-mark" aria-hidden="true">${CHECK_MARK[c.state]}</span>`
    + `<span class="visually-hidden">${CHECK_JA[c.state]}：</span><span class="cp-check-label">${esc(c.label)}</span></li>`).join("");
  return `<div class="cp-checks" data-stage="${esc(stage.stepKey)}"><div class="cp-checks-title">いまの区切り（${esc(PROGRESS_STEPS[stage.stepIndex].label)}）で確かめること${helpLinkHtml(stepHelp(stage.stepKey))}</div><ul>${lis}</ul></div>`;
}
