// 案件の区切りごとの「確かめること」「次にやること」（admin/js/case-stage.js）のテスト。node scripts/test-case-stage.mjs
// 訪問日が「今日」かどうかは日本時間の文字列で比べる。端末の時計の地域に左右されないこと: TZ=UTC / America/Los_Angeles / Asia/Tokyo の3つで
// このファイル自身を子プロセスとして走らせる（scripts/test-jst-date.mjs と同じ型・2026-12-13 画面の改良 U4a）。
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const TZS = ["UTC", "America/Los_Angeles", "Asia/Tokyo"];
if (!process.env.CASE_STAGE_CHILD) {
  const self = fileURLToPath(import.meta.url);
  for (const tz of TZS) {
    const r = spawnSync(process.execPath, [self], { env: { ...process.env, TZ: tz, CASE_STAGE_CHILD: "1" }, encoding: "utf8" });
    if (r.status !== 0) { console.error(`✗ TZ=${tz}\n${r.stdout}${r.stderr}`); process.exit(1); }
    console.log(`TZ=${tz}: ${r.stdout.trim()}`);
  }
  console.log(`合計: ${TZS.length}/${TZS.length} 合格（case-stage・TZ ${TZS.join("・")}）`);
  process.exit(0);
}

const { stageChecks, nextStepOf, phaseHeadings, nextStatusOf, STEP_TO_PHASE_INDEX, phaseBarHtml, checksHtml } = await import("../admin/js/case-stage.js");
const { caseProgress, PROGRESS_STEPS, stepIndexOfStatus } = await import("../admin/js/case-progress.js");
const { PHASES, STATUS_LABELS, STATUS_ORDER } = await import("../admin/js/constants.js");
const { jstYmd } = await import("../admin/js/jst-date.js");
const { PRE_KEYS, ONSITE_KEYS, DOC_FIELDS } = await import("../admin/js/learning-core.js");

let n = 0;
const t = (name, fn) => { try { fn(); n++; } catch (e) { console.error(`✗ ${name}`); throw e; } };
const states = (s) => s.checks.map((c) => c.state);

const today = "2026-12-13";
const preAll = Object.fromEntries(PRE_KEYS.map((k) => [k, { status: "ok" }]));
const onsiteAll = { steps: Object.fromEntries(ONSITE_KEYS.map((k) => [k, { done: true }])) };
const docsAll = Object.fromEntries(DOC_FIELDS.map((f) => [f, true]));
const shipOk = { status: "paid", soNumber: "SO1", receiptIssuedAt: "x", payments: [{ amount: 100 }], items: [], total: 0 };
const ctxAll = {
  activities: [{ type: "memo" }], quotes: [{ id: "q1", mailedAt: "x" }], shipments: [{ status: "shipped" }],
  support: { pre: preAll, onsite: onsiteAll, performance: { date: "2026-12-10" } }, documents: docsAll,
  subsidy: { applicationDate: "2026-12-01", decisionReceivedAt: "2026-12-05", actualDepositDate: "2026-12-09" },
  orderByConsent: false, today,
};

// ---- 区切りごと（todo 1つ以上／全部済）----
t("受付: まだ（対応記録なし）→ 最初の次にやること＝対応記録を残す", () => {
  const k = { status: 1, officeId: "o1", serviceType: "kjk" };
  const s = stageChecks(k, { activities: [] });
  assert.equal(s.stepKey, "intake"); assert.equal(s.stepIndex, 0);
  assert.deepEqual(states(s), ["todo", "done", "done"]);
  const nx = nextStepOf(k, { activities: [] });
  assert.equal(nx.kind, "check"); assert.deepEqual(nx.go, { tab: "timeline", focus: "addActivityBtn", button: "対応記録を追加" });
});
t("受付: 事業所なし → 事業所を登録（caseTitle）", () => {
  const nx = nextStepOf({ status: 2, serviceType: "kjk" }, { activities: [{}] });
  assert.equal(nx.go.focus, "caseTitle"); assert.equal(nx.text, "事業所を登録します");
});
t("受付: 全部済 → 状態を『確認中』に進めます（1→2）", () => {
  const k = { status: 1, officeId: "o1", serviceType: "kjk" };
  assert.deepEqual(states(stageChecks(k, { activities: [{}] })), ["done", "done", "done"]);
  const nx = nextStepOf(k, { activities: [{}] });
  assert.equal(nx.kind, "advance"); assert.equal(nx.text, "状態を『確認中』に進めます");
  assert.deepEqual(nx.go, { tab: null, focus: "statusSelect", button: "状態を選ぶ" });
});
t("見積: 見積はあるが送っていない → 見積を送る", () => {
  const k = { status: 2, latestQuoteId: "q1" };
  const s = stageChecks(k, { quotes: [{ id: "q1" }] });
  assert.equal(s.stepKey, "quote"); assert.deepEqual(states(s), ["done", "todo", "todo"]);
  assert.equal(nextStepOf(k, { quotes: [{ id: "q1" }] }).text, "見積を事業所へ送ります");
});
t("見積: noticeMailedAt でも送った扱い／別の見積の送付は latestQuoteId のものだけ見る", () => {
  const k = { status: 2, latestQuoteId: "q2" };
  assert.deepEqual(states(stageChecks(k, { quotes: [{ id: "q1", mailedAt: "x" }, { id: "q2", noticeMailedAt: "y" }] })), ["done", "done", "todo"]);
  assert.deepEqual(states(stageChecks(k, { quotes: [{ id: "q1", mailedAt: "x" }, { id: "q2" }] })), ["done", "todo", "todo"]);
});
t("見積: 受注済み（orderedAt）なら お返事は済", () => {
  const k = { status: 2, latestQuoteId: "q1", orderedAt: "x" };
  assert.deepEqual(states(stageChecks(k, { quotes: [{ id: "q1", mailedAt: "x" }] })), ["done", "done", "done"]);
});
t("発注: 承諾書オフ → 2項目（受注確定・担当営業）。担当なし → 担当営業を選ぶ", () => {
  const k = { status: 3 };
  const s = stageChecks(k, { orderByConsent: false });
  assert.equal(s.stepKey, "order"); assert.deepEqual(s.checks.map((c) => c.key), ["ordered", "assignee"]);
  assert.deepEqual(nextStepOf(k, {}).go, { tab: null, focus: "assigneeSelect", button: "担当営業を選ぶ" });
});
t("発注: 承諾書オン → 3項目。署名なし → 承諾書、署名あり・担当あり → 全部済 → 3→5 を進める", () => {
  const k = { status: 3 };
  const s = stageChecks(k, { orderByConsent: true });
  assert.deepEqual(s.checks.map((c) => c.key), ["ordered", "orderConsent", "assignee"]);
  assert.deepEqual(states(s), ["done", "todo", "todo"]);
  assert.equal(s.checks[1].label, "承諾書の署名がある");
  const k2 = { status: 3, orderConsentToken: "tok", assignedUserId: "a@b" };
  const nx = nextStepOf(k2, { orderByConsent: true });
  assert.equal(nx.kind, "advance"); assert.equal(nx.text, "状態を『担当営業決定』に進めます");
});
t("準備: 全部まだ → ご案内を送る／材料 pre が null なら事前確認は unknown", () => {
  const k = { status: 5 };
  assert.deepEqual(states(stageChecks(k, { support: { pre: {} } })), ["todo", "todo", "todo"]);
  assert.deepEqual(states(stageChecks(k, {})), ["todo", "todo", "unknown"]);
  assert.equal(nextStepOf(k, {}).go.focus, "preGuideMailBtn");
});
t("準備: 事前確認は「○」だけ済（△要対応は済にしない）", () => {
  const k = { status: 6, preGuideMailedAt: "2026-12-01", visitDate: "2026-12-20" };
  const warn = { ...preAll, cert: { status: "warn" } };
  assert.deepEqual(states(stageChecks(k, { support: { pre: warn } })), ["done", "done", "todo"]);
  assert.equal(nextStepOf(k, { support: { pre: warn } }).go.tab, "pre");
});
t("準備: 全部済 → 状態を『伴走支援待ち』へ（6→7）", () => {
  const k = { status: 6, preGuideMailedAt: "2026-12-01", visitDate: "2026-12-20" };
  const nx = nextStepOf(k, { support: { pre: preAll } });
  assert.equal(nx.kind, "advance"); assert.equal(nx.text, "状態を『伴走支援待ち』に進めます");
});
t("出荷: 準備で出荷を依頼済みだと区切りが出荷へ／下書きなら準備のまま", () => {
  const k = { status: 5 };
  assert.equal(stageChecks(k, { shipments: [{ status: "requested" }] }).stepKey, "ship");
  assert.deepEqual(states(stageChecks(k, { shipments: [{ status: "requested" }] })), ["done", "todo"]);
  assert.equal(stageChecks(k, { shipments: [{ status: "draft" }] }).stepKey, "prep");
});
t("出荷: 依頼済み → 次は発送。両方済（状態は準備のまま・出荷が先に済んだ）なら出荷の区切りには入らない", () => {
  const nx = nextStepOf({ status: 5 }, { shipments: [{ status: "requested" }] });
  assert.equal(nx.go.tab, "shipping"); assert.equal(nx.text, "発送します（発送済みにします）");
  assert.equal(stageChecks({ status: 5 }, { shipments: [{ status: "shipped" }] }).stepKey, "prep");
  assert.deepEqual(states(stageChecks({ status: 5 }, { shipments: null })), ["todo", "todo", "unknown"]);
  assert.equal(nextStepOf({ status: 5 }, { shipments: [] }).go.focus, "preGuideMailBtn");
});
t("伴走支援: 訪問日 未来／今日／過去（日本時間の文字列で比べる）", () => {
  const base = { status: 7 };
  const of = (v) => states(stageChecks({ ...base, visitDate: v }, { today, support: { onsite: {}, performance: null } }))[0];
  assert.equal(of("2026-12-14"), "todo");
  assert.equal(of(today), "done");
  assert.equal(of("2026-12-12"), "done");
  assert.equal(of(""), "todo");
  assert.equal(states(stageChecks({ ...base, visitDate: today }, {}))[0], "unknown"); // today が無い
});
t("伴走支援: 今日（JST）の組み立ては jstYmd と一致（TZ に左右されない）", () => {
  const ymd = jstYmd(new Date("2026-12-12T16:30:00Z")); // JST では 12/13 01:30
  assert.equal(ymd, "2026-12-13");
  assert.equal(states(stageChecks({ status: 7, visitDate: ymd }, { today: ymd }))[0], "done");
});
t("伴走支援: 当日7項目・実施の記録（null は unknown で nextStepOf は null）", () => {
  const k = { status: 7, visitDate: "2026-12-10" };
  const oneMissing = { steps: { ...onsiteAll.steps, userNotice: { done: false } } };
  assert.deepEqual(states(stageChecks(k, { today, support: { onsite: oneMissing, performance: null } })), ["done", "todo", "unknown"]);
  assert.equal(nextStepOf(k, { today, support: { onsite: oneMissing, performance: null } }).go.tab, "onsite");
  assert.equal(nextStepOf(k, { today, support: { onsite: null } }), null);
  assert.deepEqual(states(stageChecks(k, { today, support: { onsite: onsiteAll, performance: { date: "2026-12-10" } } })), ["done", "done", "done"]);
  assert.equal(nextStepOf(k, { today, support: { onsite: onsiteAll, performance: { date: "2026-12-10" } } }).text, "状態を『伴走支援実施済』に進めます");
});
t("申請: 書類5/6 → 書類をそろえる。全部済（8→9 ではなく 9 の中）", () => {
  const k = { status: 9 };
  const docs5 = { ...docsAll, receiptReady: false };
  assert.deepEqual(states(stageChecks(k, { documents: docs5, subsidy: {} })), ["todo", "todo", "todo", "todo"]);
  assert.deepEqual(nextStepOf(k, { documents: docs5, subsidy: {} }).go, { tab: "documents", focus: null, button: "書類チェックへ" });
  assert.equal(nextStepOf(k, { documents: docsAll, subsidy: {} }).go.focus, "applicationDate");
});
t("申請: 材料 null は unknown・全部済は状態を進める（9→10, 10→11, 11→12）", () => {
  assert.deepEqual(states(stageChecks({ status: 9 }, {})), ["unknown", "unknown", "unknown", "unknown"]);
  assert.equal(nextStepOf({ status: 9 }, {}), null);
  for (const [s, to] of [[9, 10], [10, 11], [11, 12]]) {
    const nx = nextStepOf({ status: s }, { documents: docsAll, subsidy: ctxAll.subsidy });
    assert.equal(nx.text, `状態を『${STATUS_LABELS[to]}』に進めます`);
  }
});
t("完了: 出荷の請求・入金・領収証が未了 → 出荷タブ／済 → 状態を『案件完了』に（12→13）", () => {
  const k = { status: 12 };
  const unpaid = [{ status: "invoiced", soNumber: "SO9", items: [{ qty: 1, unitPrice: 1000, taxRate: 10 }] }];
  const s = stageChecks(k, { shipments: unpaid });
  assert.equal(s.stepKey, "done"); assert.deepEqual(states(s), ["todo", "todo"]);
  assert.equal(nextStepOf(k, { shipments: unpaid }).go.tab, "shipping");
  assert.equal(stageChecks(k, { shipments: [] }).checks[0].state, "done"); // 出荷なし（支援だけの案件）は出荷のお金は済。完了時の警告は completionWarnings が別に出す
  assert.equal(stageChecks(k, { shipments: [{ status: "canceled" }] }).checks[0].state, "todo");
  const done = nextStepOf(k, { shipments: [shipOk] });
  assert.equal(done.kind, "advance"); assert.equal(done.text, "状態を『案件完了』に進めます");
  assert.equal(nextStepOf(k, {}), null); // 出荷が未読み込み
});
t("受付: 全部済でも状態が確認中(2)なら『見積を作ります』（受注確定を勧めない）", () => {
  const k = { status: 2, officeId: "o1", serviceType: "kjk" };
  const nx = nextStepOf(k, { activities: [{}], quotes: [] });
  assert.equal(nx.kind, "check"); assert.equal(nx.text, "見積を作ります");
  assert.deepEqual(nx.go, { tab: "timeline", focus: "quoteCard", button: "見積もりを作る" });
  assert.equal(nextStepOf({ ...k, status: 1 }, { activities: [{}] }).kind, "advance");
});
t("申請: 状態9は書類＋申請日で出口／10は採択まで／11は入金まで（出口まで済なら進める）", () => {
  const docs = docsAll;
  const sub1 = { applicationDate: "2026-12-01" };
  assert.equal(nextStepOf({ status: 9 }, { documents: docs, subsidy: sub1 }).text, `状態を『${STATUS_LABELS[10]}』に進めます`);
  assert.equal(states(stageChecks({ status: 9 }, { documents: docs, subsidy: sub1 })).length, 4); // 4項目は出したまま
  const n10 = nextStepOf({ status: 10 }, { documents: docs, subsidy: sub1 });
  assert.equal(n10.kind, "check"); assert.equal(n10.go.focus, "decisionReceivedAt");
  assert.equal(nextStepOf({ status: 10 }, { documents: docs, subsidy: { ...sub1, decisionReceivedAt: "x" } }).text, `状態を『${STATUS_LABELS[11]}』に進めます`);
  const n11 = nextStepOf({ status: 11 }, { documents: docs, subsidy: { ...sub1, decisionReceivedAt: "x" } });
  assert.equal(n11.go.focus, "actualDepositDate");
  assert.equal(nextStepOf({ status: 11 }, { documents: docs, subsidy: ctxAll.subsidy }).text, `状態を『${STATUS_LABELS[12]}』に進めます`);
  assert.equal(nextStepOf({ status: 9 }, { documents: null, subsidy: sub1 }), null); // 出口までに分からないがあれば待つ
});
t("申請: 不採択は『結果（不採択）を記録した』で入金の項目は無い", () => {
  const sub = { applicationDate: "x", status: "rejected" };
  const s = stageChecks({ status: 10 }, { documents: docsAll, subsidy: sub });
  assert.deepEqual(s.checks.map((c) => c.key), ["docs", "applied", "adopted"]);
  assert.equal(s.checks[2].label, "結果（不採択）を記録した"); assert.equal(s.checks[2].state, "done");
  assert.equal(stageChecks({ status: 10 }, { documents: docsAll, subsidy: { applicationDate: "x", status: "applied" } }).checks[2].label, "採択を記録した");
  assert.equal(stageChecks({ status: 10 }, { documents: docsAll, subsidy: { applicationDate: "x", status: "rejected", decisionReceivedAt: "x" } }).checks[2].state, "done");
});
t("申請: status deposited は入金日が空でも入金は済", () => {
  const s = stageChecks({ status: 11 }, { documents: docsAll, subsidy: { applicationDate: "x", decisionReceivedAt: "x", status: "deposited" } });
  assert.equal(s.checks[3].state, "done");
  assert.equal(stageChecks({ status: 11 }, { documents: docsAll, subsidy: { applicationDate: "x", decisionReceivedAt: "x" } }).checks[3].state, "todo");
});
t("発注: 承諾書の取り直し印(orderConsentStale)があれば承諾書は『まだ』", () => {
  const k = { status: 3, orderConsentToken: "tok", assignedUserId: "a@b", orderConsentStale: true };
  const s = stageChecks(k, { orderByConsent: true });
  assert.deepEqual(states(s), ["done", "todo", "done"]);
  assert.equal(s.checks[1].label, "承諾書の署名がある");
  assert.equal(nextStepOf(k, { orderByConsent: true }).go.focus, "quoteCard");
  assert.equal(stageChecks({ ...k, orderConsentStale: false }, { orderByConsent: true }).checks[1].state, "done");
});
t("失注・完了済・状態不明は null", () => {
  for (const status of [4, 13, 99]) { assert.equal(stageChecks({ status }, ctxAll), null); assert.equal(nextStepOf({ status }, ctxAll), null); }
  assert.equal(stageChecks(null, ctxAll), null);
});
t("nextStatusOf は失注(4)を飛ばす: 3→5, 5→6, 8→9, 12→13, 13→null", () => {
  assert.equal(nextStatusOf(3), 5); assert.equal(nextStatusOf(5), 6); assert.equal(nextStatusOf(8), 9);
  assert.equal(nextStatusOf(12), 13); assert.equal(nextStatusOf(13), null); assert.equal(nextStatusOf(1), 2);
});
t("advance 全状態: 2→3, 7→8 も STATUS_ORDER どおり", () => {
  assert.equal(nextStatusOf(2), 3); assert.equal(nextStatusOf(7), 8);
});
t("全部の区切りで stageChecks の形（key・label・action・state・go）がそろう", () => {
  const cases = [[{ status: 1 }, {}], [{ status: 2, latestQuoteId: "q" }, {}], [{ status: 3 }, {}], [{ status: 5 }, {}],
    [{ status: 5 }, { shipments: [{ status: "requested" }] }], [{ status: 7 }, {}], [{ status: 9 }, {}], [{ status: 12 }, {}]];
  const seen = new Set();
  for (const [k, cx] of cases) {
    const s = stageChecks(k, cx);
    seen.add(s.stepKey);
    for (const c of s.checks) {
      assert.ok(c.key && c.label && c.action); assert.ok(["done", "todo", "unknown"].includes(c.state));
      assert.ok("tab" in c.go && "focus" in c.go && c.go.button);
    }
    assert.ok(s.phase.id && s.phase.label && s.phase.color);
  }
  assert.equal(seen.size, 8); // 8つの区切りすべて
});

// ---- phaseHeadings ----
t("見出し5つ: 区切りの帰属（0,1,2／3,4／5／6／7）と PHASES の名前・色", () => {
  const h = phaseHeadings(caseProgress({ status: 3 }));
  assert.equal(h.length, 5);
  assert.deepEqual(h.map((x) => x.steps), [[0, 1, 2], [3, 4], [5], [6], [7]]);
  assert.deepEqual(h.map((x) => x.label), PHASES.map((p) => p.label));
  assert.deepEqual(h.map((x) => x.color), PHASES.map((p) => p.color));
  assert.deepEqual(h.map((x) => x.label), ["受付・受注", "準備", "伴走支援", "申請・採択", "完了・フォロー"]);
  assert.equal(STEP_TO_PHASE_INDEX.length, PROGRESS_STEPS.length);
});
t("見出し: PHASES の各状態の区切りが、その見出しの区切りに入る（constants.js との整合）", () => {
  const h = phaseHeadings(caseProgress({ status: 3 }));
  PHASES.forEach((ph, pi) => {
    for (const status of ph.statuses) {
      for (const k of [{ status }, { status, latestQuoteId: "q" }]) {
        const idx = stepIndexOfStatus(status, k);
        assert.ok(h[pi].steps.includes(idx), `状態${status}(${STATUS_LABELS[status]}) の区切り${idx} が見出し「${ph.label}」に入る`);
      }
    }
  });
});
t("見出し: いまの強調（状態3→受付・受注／6→準備／9→申請・採択／12→完了・フォロー）", () => {
  const cur = (k, o) => phaseHeadings(caseProgress(k, o)).findIndex((x) => x.current);
  assert.equal(cur({ status: 3 }), 0); assert.equal(cur({ status: 1 }), 0); assert.equal(cur({ status: 2, latestQuoteId: "q" }), 0);
  assert.equal(cur({ status: 6 }), 1); assert.equal(cur({ status: 5 }, { shipments: [{ status: "requested" }] }), 1);
  assert.equal(cur({ status: 8 }), 2); assert.equal(cur({ status: 11 }), 3); assert.equal(cur({ status: 12 }), 4);
  const h = phaseHeadings(caseProgress({ status: 7 }));
  assert.deepEqual(h.map((x) => x.state), ["done", "done", "current", "todo", "todo"]);
});
t("見出し: 失注・完了・不明", () => {
  assert.ok(phaseHeadings(caseProgress({ status: 4 })).every((x) => !x.current && x.state === "todo"));
  assert.ok(phaseHeadings(caseProgress({ status: 99 })).every((x) => !x.current));
  const f = phaseHeadings(caseProgress({ status: 13 }));
  assert.ok(f.every((x) => x.state === "done" && !x.current));
  assert.ok(phaseHeadings(null).every((x) => !x.current));
});
t("STATUS_ORDER は失注を除いて 1→13 の順", () => {
  assert.deepEqual(STATUS_ORDER.filter((s) => s !== 4), [1, 2, 3, 5, 6, 7, 8, 9, 10, 11, 12, 13]);
});

t("段階バーの見出しHTML: 5つ・またぐ数・いまは1つ・失注と不明は空", () => {
  const html = phaseBarHtml(caseProgress({ status: 6 }));
  assert.equal((html.match(/<li class="cp-phase /g) || []).length, 5);
  assert.equal((html.match(/ cp-phase-current"/g) || []).length, 1);
  assert.ok(html.includes('data-phase="2"') && html.includes("grid-column:4 / span 2"), "準備は4番目から2つ");
  assert.ok(html.includes("grid-column:1 / span 3") && html.includes("grid-column:6 / span 1"));
  for (const l of ["受付・受注", "準備", "伴走支援", "申請・採択", "完了・フォロー"]) assert.ok(html.includes(l), l);
  assert.ok(html.includes("（いま）") && html.includes("（済）") && html.includes("（まだ）"));
  assert.equal(phaseBarHtml(caseProgress({ status: 4 })), "");
  assert.equal(phaseBarHtml(caseProgress({ status: 99 })), "");
  assert.equal(phaseBarHtml(null), "");
});
t("確かめること一覧HTML: 済✓・まだ□・分からない—と読み上げの文字・null は空", () => {
  const s = stageChecks({ status: 3, assignedUserId: "a@x" }, { orderByConsent: false });
  const html = checksHtml(s);
  assert.ok(html.includes("✓") && html.includes("済：") && html.includes("受注確定にした"));
  const s2 = stageChecks({ status: 1 }, {}); // 受付: 対応記録は材料なし＝分からない
  const h2 = checksHtml(s2);
  assert.ok(h2.includes("—") && h2.includes("分からない：") && h2.includes("□") && h2.includes("まだ："));
  assert.equal(checksHtml(null), "");
  assert.ok(!checksHtml({ ...s, checks: [{ key: "k", label: "<b>x</b>", state: "todo" }] }).includes("<b>"), "文字は置き換える");
});

console.log(`${n}/${n} 合格`);
