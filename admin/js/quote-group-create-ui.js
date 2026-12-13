// 見積もりカードの「同じ法人の事業所をまとめて見積もる」の画面（2026-12-13 画面の改良 第4弾 U9b）
//
// ステップ形式のモーダル: ① 法人 → ② 事業所を選ぶ → ③ 事業所ごとの台数・プラン → ④ 確認 → ⑤ 作成。
// 作成は Callable staffCreateQuoteGroup（全部できるか1件も作らないか・メールは送らない）。それまでは何も書かない
// （例外: ③で空だった事業種別を選ぶと、1件ずつ作る画面と同じく、その案件の「事業種別」にその場で保存する）。
// 画面の中身は quote-group-create-model.js（純粋関数）、判定は quote-group-join-rules.js（サーバーも同じ）。
// 開く・閉じる・Esc・フォーカスを中で回す部分は「まとめに入れる」（quote-group-join-ui.js）の mountModal を使う。
import { esc } from "./html-escape.js";
import { collection, query, where, getDocs, limit, doc, updateDoc, addDoc, serverTimestamp } from "/js/fs.js";
import { httpsCallable } from "/js/fn.js";
import { isServiceType, serviceTypeOptionsHtml } from "/js/service-types.js";
import { checkCreateCandidates, normalizeCorpName, corpOf, pickLatest } from "./quote-group-join-rules.js";
import { sameCorpNames, loadJoinContext, mountModal, ensureStyle } from "./quote-group-join-ui.js";
import {
  stepHeading, stepperHtml, step1Html, step2Html, step3Html, step4Html, entryBlockHtml, doneHtml,
  selectRows, missingOfficeRows, validateSelection, defaultEntry, validateEntry, entriesPayload, confirmModel,
} from "./quote-group-create-model.js";

const STYLE = `
.qgc-steps{list-style:none;margin:8px 0 0;padding:0;display:flex;gap:6px;flex-wrap:wrap;font-size:12px;color:#7d715b}
.qgc-steps li{display:flex;align-items:center;gap:4px;padding:2px 8px;border-radius:12px;background:#FAFAF8}
.qgc-steps li.on{background:#c02828;color:#fff;font-weight:600}
.qgc-steps li.done{color:#1F7A4F}
.qgc-n{display:inline-block;min-width:16px;text-align:center}
.qgc-blk{border:1px solid #E8E4DC;border-radius:8px;padding:10px 12px;margin:0;display:grid;gap:8px}
.qgc-blk legend{font-weight:600;padding:0 6px;font-size:13.5px}
.qgc-grid{display:grid;grid-template-columns:1fr 1fr;gap:8px 10px}
.qgc-lb{display:block;font-size:12.5px;margin-bottom:2px}
.qgc-in{width:100%;box-sizing:border-box;min-height:40px;border:1px solid #cfc8b8;border-radius:6px;padding:6px 8px;font-size:14px;background:#fff;color:#2C2416}
.qgc-svc{border:1px solid #c02828;border-radius:6px;padding:8px 10px}
.qgc-table{width:100%;border-collapse:collapse;font-size:13px}
.qgc-table th,.qgc-table td{border-bottom:1px solid #E8E4DC;padding:6px 8px;text-align:left;vertical-align:top}
.qgc-table .r{text-align:right;white-space:nowrap}
.qgc-link{font-size:12.5px;white-space:nowrap;color:#c02828}
#qgjTitle:focus{outline:2px solid #c02828;outline-offset:2px}
@media (max-width:560px){.qgc-grid{grid-template-columns:1fr}}
`;
function ensureCreateStyle() {
  ensureStyle();
  if (typeof document === "undefined" || document.getElementById("qgcStyle")) return;
  const el = document.createElement("style");
  el.id = "qgcStyle";
  el.textContent = STYLE;
  document.head.appendChild(el);
}

function modalHtml() {
  return `
    <div class="qgj-overlay" id="qgjOverlay">
      <div class="qgj-modal" role="dialog" aria-modal="true" aria-labelledby="qgjTitle" style="width:min(780px,100%)">
        <div class="qgj-head"><h3 id="qgjTitle" tabindex="-1"></h3><div id="qgcSteps"></div></div>
        <div class="qgj-body" id="qgjBody"></div>
        <div class="qgj-foot">
          <button type="button" class="qgj-btn" id="qgjCancel">やめる</button>
          <button type="button" class="qgj-btn" id="qgcBack" hidden>戻る</button>
          <button type="button" class="qgj-btn primary" id="qgcNext">次へ</button>
        </div>
      </div>
    </div>`;
}

/** 案件の無い事業所（同じ法人の offices のうち、案件が1件も無いもの）。読めなければ空 */
async function loadMissingOffices(db, base, cands) {
  try {
    const norm = normalizeCorpName(corpOf(base));
    const found = new Map();
    for (const name of sameCorpNames(corpOf(base))) {
      const snap = await getDocs(query(collection(db, "offices"), where("corpName", "==", name)));
      snap.docs.forEach((d) => { if (normalizeCorpName(d.data().corpName) === norm) found.set(d.id, { id: d.id, officeName: d.data().officeName || d.data().name || "" }); });
    }
    const have = new Set([base.officeId, ...cands.map((c) => c.officeId)].filter(Boolean));
    const out = [];
    for (const o of [...found.values()].slice(0, 40)) {
      if (have.has(o.id)) continue;
      const any = await getDocs(query(collection(db, "cases"), where("officeId", "==", o.id), limit(1))); // アーカイブ済みの案件があっても「案件あり」
      if (any.empty) out.push(o);
    }
    return missingOfficeRows(out, new Set());
  } catch (e) { console.warn("group create: offices load failed", e.message); return []; }
}

// 事業種別をその案件に保存する（1件ずつ作る画面の U6 と同じ: 案件の更新 → 対応記録。記録だけ失敗しても保存は済んでいる）
async function saveCaseServiceType(ctx, caseId, value) {
  if (caseId === ctx.caseId && ctx.saveServiceType) {
    try { await ctx.saveServiceType(value); }
    catch (e) {
      if (((ctx.getCase ? ctx.getCase() : {}) || {}).serviceType === value) return { logError: e };
      throw e;
    }
    return {};
  }
  if (!isServiceType(value)) throw new Error("一覧にない事業種別です");
  await updateDoc(doc(ctx.db, "cases", caseId), { serviceType: value, updatedAt: serverTimestamp() });
  try {
    await addDoc(collection(ctx.db, "activities"), {
      caseId, type: "memo", occurredAt: serverTimestamp(), userId: ctx.userId || null, userName: ctx.userName || "",
      subject: `事業種別変更 → ${value}`, body: "変更前: 未設定", attachmentUrls: [],
    });
  } catch (e) { return { logError: e }; }
  return {};
}

/**
 * 「同じ法人の事業所をまとめて見積もる」画面を出す。
 *   ctx … { db, caseId, functions, toast, saveServiceType, userId, userName }
 *   base … 基準の案件の材料（entry。quote-admin.js の joinBaseEntry）  planDefault … 事業種別→プランの既定（quote-admin.js の createPlanDefault）
 *   onDone … 作ったあとに呼ぶ
 */
export async function openCreateModal({ ctx, base, planDefault, onDone }) {
  ensureCreateStyle();
  const { cands, members } = await loadJoinContext(ctx.db, base);
  const missing = await loadMissingOffices(ctx.db, base, cands);
  const check = checkCreateCandidates({ base, candidates: cands, members });
  const rows = selectRows(base, cands, check);
  const entryOf = new Map([[base.caseId, base], ...cands.map((c) => [c.caseId, c])]);
  const labelOf = (id) => { const e = entryOf.get(id); return e ? `#${e.caseNumber || ""}　${e.officeName || "（事業所名なし）"}` : id; };
  const corp = corpOf(base);
  const api = mountModal(modalHtml(), { closeOnOverlay: false });
  const $ = api.$;
  const state = { step: 1, checked: [base.caseId], entries: new Map(), busy: false, saving: 0 };
  const baseLabel = `${labelOf(base.caseId)}${pickLatest(base) && pickLatest(base).estNo ? `（${pickLatest(base).estNo}）` : ""}`;
  const next = $("qgcNext"), back = $("qgcBack"), cancel = $("qgjCancel"), body = $("qgjBody");

  const checkedIds = () => state.checked.slice();
  const orderedEntries = () => state.checked.map((id) => state.entries.get(id)).filter(Boolean);
  const planHintOf = (e) => { const d = planDefault ? planDefault(e.serviceType) : null; return d ? d.hint : ""; };
  const EP = () => (typeof window !== "undefined" ? window.EstimatePricing : null);

  function syncEntries() {
    for (const id of [...state.entries.keys()]) if (!state.checked.includes(id)) state.entries.delete(id);
    for (const id of state.checked) if (!state.entries.has(id)) state.entries.set(id, defaultEntry(rows.find((r) => r.caseId === id), planDefault));
  }

  function renderStep() {
    const n = state.step;
    const title = $("qgjTitle");
    title.textContent = stepHeading(n);
    $("qgcSteps").innerHTML = stepperHtml(n);
    back.hidden = n === 1 || n === 5;
    cancel.textContent = n === 5 ? "閉じる" : "やめる";
    next.hidden = n === 5;
    next.textContent = n === 4 ? "この内容で作る" : "次へ";
    next.disabled = false;
    if (n === 1) {
      body.innerHTML = step1Html({ corpName: corp, baseLabel });
      if (!check.baseOk) { body.insertAdjacentHTML("afterbegin", `<p class="qgj-err" role="alert">${esc(check.baseReason)}</p>`); next.disabled = true; }
    } else if (n === 2) {
      body.innerHTML = step2Html({ rows, missing, checked: state.checked, baseReason: check.baseOk ? "" : check.baseReason });
      updateCount();
    } else if (n === 3) {
      syncEntries();
      renderEntries();
    } else if (n === 4) {
      renderConfirm();
    }
    title.focus(); // 見出しにフォーカスを置く（画面の読み上げが「ステップN / 5：…」を伝える）
  }

  // ---- ② ----
  function updateCount() {
    const v = validateSelection({ base, members, selectedIds: state.checked });
    const el = $("qgcCount");
    if (el) el.textContent = `選んだ事業所: ${state.checked.length}　／　できあがるまとめ: ${v.size}事業所（全部で20事業所まで）${v.ok ? "" : `　${v.message}`}`;
    next.disabled = !v.ok;
    // 上限に達したら、ほかのチェックは入れられない
    body.querySelectorAll('input[type="checkbox"][data-case]').forEach((b) => {
      const r = rows.find((x) => x.caseId === b.getAttribute("data-case"));
      if (r && r.ok && !r.isBase) b.disabled = !b.checked && v.size >= 20;
    });
  }

  // ---- ③ ----
  function blockOf(i, e, err) {
    const needSvc = !(e.serviceType && e.serviceType.trim());
    return entryBlockHtml({ i, label: labelOf(e.caseId), entry: e, needSvc, svcOptions: serviceTypeOptionsHtml("", esc, { emptyLabel: "選んでください" }), err, planHint: planHintOf(e) });
  }
  function renderEntries(errs = {}) {
    const list = orderedEntries();
    body.innerHTML = step3Html({ blocks: list.map((e, i) => blockOf(i, e, errs[e.caseId] || "")) });
    next.disabled = list.some((e) => !(e.serviceType && e.serviceType.trim()));
  }
  async function onSvcChange(i, sel) {
    const e = orderedEntries()[i];
    const msg = $(`qgcSvcMsg${i}`);
    const v = sel.value;
    if (!v) { next.disabled = true; return; }
    sel.disabled = true; next.disabled = true; state.saving++;
    try {
      const r = await saveCaseServiceType(ctx, e.caseId, v);
      e.serviceType = v;
      const d = planDefault ? planDefault(v) : null;
      if (d) { e.plan = d.plan; const p = $(`qgcPlan${i}`); if (p) p.value = d.plan; const h = $(`qgcHint${i}`); if (h) h.textContent = d.hint; }
      if (msg) { msg.style.color = ""; msg.textContent = `この案件の事業種別を「${v}」にしました。` + (r.logError ? "（対応記録は書けませんでした。あとで案件詳細から確かめてください）" : ""); }
    } catch (err) {
      if (msg) { msg.style.color = "#c02828"; msg.textContent = `保存できませんでした。通信を確かめて、もう一度選んでください。（${(err && err.message) || err}）`; }
      sel.value = "";
    } finally {
      sel.disabled = false; state.saving--;
      if (!state.saving) next.disabled = orderedEntries().some((x) => !(x.serviceType && x.serviceType.trim()));
    }
  }
  function validateAll() {
    const errs = {};
    for (const e of orderedEntries()) { const m = validateEntry(e); if (m) errs[e.caseId] = m; }
    return errs;
  }

  // ---- ④ ----
  function renderConfirm() {
    const list = orderedEntries();
    const existing = (id) => { const e = entryOf.get(id); const l = e ? pickLatest(e) : null; return l && l.status === "issued" ? { estNo: l.estNo, version: l.version } : null; };
    const ep = EP();
    const model = confirmModel(list, labelOf, ep && ep.calcFromInput ? (plan, input) => ep.calcFromInput(plan, input) : null, existing);
    body.innerHTML = step4Html({ model, corpName: corp });
  }

  async function create() {
    if (state.busy) return;
    state.busy = true; next.disabled = true; back.disabled = true; cancel.disabled = true;
    const err = $("qgcError"); if (err) err.hidden = true;
    try {
      const r = await httpsCallable(ctx.functions, "staffCreateQuoteGroup")({ baseCaseId: base.caseId, entries: entriesPayload(orderedEntries()) });
      const d = r.data || {};
      state.step = 5;
      state.done = true;
      renderStep();
      body.innerHTML = doneHtml({ groupId: d.groupId, baseCaseId: base.caseId, quotes: d.quotes || [], labelOf });
      cancel.disabled = false; back.disabled = false;
      ($("qgcDoc") || cancel).focus();
      if (ctx.toast) ctx.toast(`まとめ見積もりを作りました（${d.size}事業所）`);
      if (onDone) onDone(d);
    } catch (e) {
      state.busy = false; next.disabled = false; back.disabled = false; cancel.disabled = false;
      const m = $("qgcError");
      if (m) { m.textContent = ((e && e.message) || "作成できませんでした。") + "　（1件も作られていません。通信が切れたときは、案件の見積もりの欄を確かめてから、もう一度押してください）"; m.hidden = false; }
    }
  }

  // ---- 動き ----
  next.addEventListener("click", () => {
    if (state.step === 4) { create(); return; }
    if (state.step === 3) {
      const errs = validateAll();
      if (Object.keys(errs).length) {
        renderEntries(errs);
        const first = orderedEntries().findIndex((e) => errs[e.caseId]);
        const el = $(`qgcErr${first}`);
        if (el) el.scrollIntoView({ block: "center" });
        const blk = $(`qgcBlk${first}`); const f = blk && blk.querySelector("select,input"); if (f) f.focus();
        return;
      }
    }
    state.step += 1;
    renderStep();
  });
  back.addEventListener("click", () => { if (state.step > 1 && state.step < 5) { state.step -= 1; renderStep(); } });
  body.addEventListener("change", (ev) => {
    const t = ev.target;
    if (state.step === 2 && t.matches('input[type="checkbox"][data-case]')) {
      const id = t.getAttribute("data-case");
      state.checked = t.checked ? [...state.checked.filter((x) => x !== id), id] : state.checked.filter((x) => x !== id);
      // 並びは「この案件 → 一覧の順」
      const order = rows.map((r) => r.caseId);
      state.checked.sort((a, b) => order.indexOf(a) - order.indexOf(b));
      updateCount();
      return;
    }
    if (state.step === 3 && t.dataset && t.dataset.f) {
      const i = Number(t.dataset.i), e = orderedEntries()[i];
      if (!e) return;
      if (t.dataset.f === "svc") { onSvcChange(i, t); return; }
      e[t.dataset.f] = t.value;
      const er = $(`qgcErr${i}`); if (er) er.hidden = true;
    }
  });
  body.addEventListener("input", (ev) => {
    const t = ev.target;
    if (state.step === 3 && t.dataset && t.dataset.f === "note") { const e = orderedEntries()[Number(t.dataset.i)]; if (e) e.note = t.value; }
  });

  renderStep();
  return api;
}

