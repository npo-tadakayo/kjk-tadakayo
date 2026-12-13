// admin/js/reply-wait-ui.js — 返事待ちの画面部品（2026-12-13 U10）。ホーム以外の2画面（やりとり・案件詳細）が同じ表示・同じ操作を使う。
// 判定は reply-wait.js（純粋関数）。ここは HTML の部品と、Firestore への書き込み（「返事があった」「対応不要にする」）だけ。
// 書き込みは editor（閲覧のみ以外）。画面側でボタンを出さない・data-viewer-lock を付けるの二重で止める（ルールは activities を editor に許可している）。
import { esc } from "./html-escape.js";
import { doc, collection, writeBatch, serverTimestamp, getDocs, query, where } from "/js/fs.js";
import { REPLY_CHOICES, replyStatusOf, daysWaiting, buildReplyActivity, repliedPatch, closedPatch, supersededPatch } from "./reply-wait.js";

/** 返事待ちの印（状態の見た目）。status は replyStatusOf の結果。days は送ってからの日数。lateDays は設定の日数（過ぎたら赤み） */
export function replyBadgeHtml(status, days, lateDays) {
  if (status === "waiting") {
    const late = Number.isInteger(lateDays) && days != null && days >= lateDays;
    return `<span class="badge badge-reply${late ? " badge-reply-late" : ""}" data-reply-badge="waiting">返事待ち（${days == null ? "—" : days}日）</span>`;
  }
  if (status === "replied") return `<span class="badge badge-reply-done" data-reply-badge="replied">返事あり</span>`;
  if (status === "closed") return `<span class="badge badge-reply-done" data-reply-badge="closed">対応不要</span>`;
  if (status === "advanced") return `<span class="badge badge-reply-done" data-reply-badge="advanced">案件が進んだので外れました</span>`;
  return "";
}

/** 返事待ちの行のボタン（canAct が偽なら空）。id は対応記録の ID */
export function replyActionsHtml(id, canAct) {
  if (!canAct) return "";
  return `<span class="reply-actions">
    <button type="button" class="btn btn-secondary" data-reply-act="replied" data-reply-id="${esc(id)}" data-viewer-lock data-tip="返事が来たことを対応記録に残して、返事待ちから外します。">返事があった</button>
    <button type="button" class="btn btn-secondary" data-reply-act="closed" data-reply-id="${esc(id)}" data-viewer-lock data-tip="返事を待たなくてよいとき（間違って付けた・電話で済んだなど）に、返事待ちから外します。対応記録は残ります。">対応不要にする</button>
  </span>`;
}

/** 1つの対応記録の表示用の状態（バッジの材料）: { status, days } */
export function replyViewOf(act, kase, now = new Date()) {
  const status = replyStatusOf(act, kase);
  return { status, days: status === "waiting" ? daysWaiting(act, now) : null };
}

// 「返事があった」の窓（種類を選び、メモは任意）。決めたら { choice, note }、やめたら null
let dlg = null;
export function askReply({ groupCount = 1, caseOptions = null } = {}) {
  if (!dlg) {
    dlg = document.createElement("div");
    dlg.className = "modal-overlay";
    dlg.id = "replyModal";
    dlg.setAttribute("role", "dialog");
    dlg.setAttribute("aria-modal", "true");
    dlg.setAttribute("aria-label", "返事があった");
    dlg.innerHTML = `<div class="modal"><div class="modal-header"><h2>返事があった</h2></div>
      <div class="modal-body">
        <p style="font-size:13px;color:var(--color-ink-muted);margin:0 0 10px">どんな形で返事が来ましたか。対応記録に1行残して、返事待ちから外します。</p>
        <p id="replyGroupNote" hidden style="font-size:13px;margin:0 0 10px;color:var(--color-ink-muted)"></p>
        <div id="replyCaseRow" class="form-group" hidden style="margin:0 0 10px"><label class="form-label" for="replyCase">返事を記録する事業所</label><select class="form-control" id="replyCase" data-viewer-lock></select></div>
        <div id="replyChoices" role="radiogroup" aria-label="返事の種類">${REPLY_CHOICES.map((c, i) => `
          <label class="reply-choice"><input type="radio" name="replyChoice" value="${c.type}"${i === 0 ? " checked" : ""} data-viewer-lock> ${esc(c.label)}</label>`).join("")}</div>
        <div class="form-group" style="margin:12px 0 0"><label class="form-label" for="replyNote">メモ（任意）</label>
          <textarea class="form-control" id="replyNote" rows="3" placeholder="返事の内容など" data-viewer-lock></textarea></div>
      </div>
      <div class="modal-footer"><button type="button" class="btn btn-secondary" id="replyCancel" data-viewer-ok>やめる</button>
        <button type="button" class="btn btn-primary" id="replyOk" data-viewer-lock>記録して外す</button></div></div>`;
    document.body.appendChild(dlg);
  }
  const d = dlg;
  d.querySelector("#replyNote").value = "";
  d.querySelector('input[name="replyChoice"]').checked = true;
  const gn = d.querySelector("#replyGroupNote"), cr = d.querySelector("#replyCaseRow"), cs = d.querySelector("#replyCase");
  gn.hidden = !(groupCount > 1);
  gn.textContent = groupCount > 1 ? `同じまとめの${groupCount}事業所の返事待ちも外れます。` : "";
  cr.hidden = !(groupCount > 1 && caseOptions && caseOptions.length > 1);
  cs.innerHTML = (caseOptions || []).map((o) => `<option value="${esc(o.caseId)}">${esc(o.label)}</option>`).join(""); // 先頭が既定（まとめの最初の事業所）
  const prev = document.activeElement; // 閉じたら、押したボタンへフォーカスを戻す
  d.classList.add("open");
  const first = d.querySelector('input[name="replyChoice"]');
  if (first && first.focus) first.focus();
  return new Promise((resolve) => {
    const onKey = (e) => {
      if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); done(null); return; }
      if (e.key === "Tab") { // フォーカスを窓の中で回す
        const items = [...d.querySelectorAll("button:not([disabled]),input:not([disabled]),textarea:not([disabled])")];
        if (!items.length) return;
        const f = items[0], l = items[items.length - 1];
        if (!items.includes(document.activeElement)) { e.preventDefault(); (e.shiftKey ? l : f).focus(); }
        else if (e.shiftKey && document.activeElement === f) { e.preventDefault(); l.focus(); }
        else if (!e.shiftKey && document.activeElement === l) { e.preventDefault(); f.focus(); }
      }
    };
    document.addEventListener("keydown", onKey, true);
    const done = (v) => {
      document.removeEventListener("keydown", onKey, true);
      d.classList.remove("open"); d.querySelector("#replyOk").onclick = null; d.querySelector("#replyCancel").onclick = null;
      if (prev && typeof prev.focus === "function" && document.contains(prev)) prev.focus();
      resolve(v);
    };
    d.querySelector("#replyOk").onclick = () => done({
      choice: (d.querySelector('input[name="replyChoice"]:checked') || {}).value || REPLY_CHOICES[0].type,
      note: d.querySelector("#replyNote").value,
      caseId: !cr.hidden && cs.value ? cs.value : null,
    });
    d.querySelector("#replyCancel").onclick = () => done(null);
  });
}

/**
 * 対応記録を1件書く。返事待ちの印（awaitReply）が付くときは、同じ案件の古い「返事待ち」を同じ書き込みで閉じる（closedReason: "superseded"）。
 * 1案件に生きている印は1つ。古い印を読めなくても記録は書く（印を付けない記録は今までどおり1件だけ）。data は対応記録の中身。戻り値は新しい記録の ID
 */
export async function addActivityWithMark(db, data) {
  const batch = writeBatch(db);
  const ref = doc(collection(db, "activities"));
  batch.set(ref, data);
  if (data.awaitReply === true && data.caseId) {
    try {
      const olds = await getDocs(query(collection(db, "activities"), where("caseId", "==", data.caseId), where("awaitReply", "==", true), where("replyState", "==", "waiting")));
      olds.docs.forEach((d) => { if (d.id !== ref.id) batch.update(d.ref, supersededPatch({ ts: serverTimestamp(), byActivityId: ref.id })); });
    } catch (e) { console.warn("addActivityWithMark: 古い返事待ちを読めませんでした:", e.message); }
  }
  await batch.commit();
  return ref.id;
}

/** まとめ見積もりに入っている印のとき、同じまとめの「返事待ち」の記録（{_id, caseId, ...}）を読む。まとめでなければ空 */
export async function loadGroupWaiting(db, act) {
  if (!act || !act.quoteGroupId) return [];
  const snap = await getDocs(query(collection(db, "activities"), where("quoteGroupId", "==", act.quoteGroupId), where("awaitReply", "==", true), where("replyState", "==", "waiting")));
  return snap.docs.map((d) => ({ _id: d.id, ...d.data() }));
}
/** 外す対象: 押した記録と、同じまとめの返事待ちすべて（重ならないように） */
function targetsOf(act, group) {
  const m = new Map([[act._id, act]]);
  for (const g of group || []) m.set(g._id, g);
  return [...m.values()];
}

/**
 * 「返事があった」: 返事の対応記録を足し、元の記録を replied にする（1回の書き込み）。act は { _id, caseId, subject, quoteGroupId }。user は { uid, name }。
 * group … 同じまとめの返事待ち（loadGroupWaiting の結果）。まとめのときは、そのすべてを同じ書き込みで外し、返事の記録は v.caseId（無ければ act の案件）に書く
 */
export async function markReplied(db, act, { choice, note, caseId = null }, user, group = []) {
  const batch = writeBatch(db);
  const targets = targetsOf(act, group);
  const target = caseId || act.caseId;
  const newRef = doc(collection(db, "activities"));
  const ts = serverTimestamp();
  const n = new Set(targets.map((t) => t.caseId)).size;
  batch.set(newRef, buildReplyActivity({ caseId: target, choice, note, userId: user.uid, userName: user.name, ts, source: { id: act._id, subject: act.subject }, groupCount: n }));
  for (const t of targets) batch.update(doc(db, "activities", t._id), repliedPatch({ by: user.name, ts, replyActivityId: newRef.id }));
  batch.update(doc(db, "cases", target), { updatedAt: ts });
  await batch.commit();
  return newRef.id;
}

/** 「対応不要にする」: 元の記録（まとめのときは同じまとめの返事待ちすべて）を closed にする（対応記録は足さない） */
export async function markClosed(db, act, user, group = []) {
  const batch = writeBatch(db);
  const ts = serverTimestamp();
  for (const t of targetsOf(act, group)) batch.update(doc(db, "activities", t._id), closedPatch({ by: user.name, ts }));
  await batch.commit();
}

/**
 * 一覧の中のボタンを受ける（イベント委譲）。root … ボタンを含む要素。getAct(id) … 対応記録（{_id, caseId, subject}）を返す。
 * 押したら窓（返事があった）または確認（対応不要）→ 書き込み → onDone()。失敗は onError(メッセージ)
 */
export function bindReplyActions(root, { db, getAct, getUser, onDone, onError, hasCase = () => true, pickCase = true, caseLabel = (id) => id }) {
  root.addEventListener("click", async (e) => {
    const b = e.target.closest && e.target.closest("[data-reply-act]");
    if (!b || b.disabled) return;
    const act = getAct(b.dataset.replyId);
    if (!act) return;
    if (!hasCase(act)) { if (onError) onError("案件が見つからないため、この記録は操作できません。"); return; } // 案件が無いまま書き込まない
    b.disabled = true;
    try {
      let group = [];
      try { group = await loadGroupWaiting(db, act); } catch (_) { group = []; } // 読めなければ、この1件だけ外す
      const targets = targetsOf(act, group);
      const n = new Set(targets.map((t) => t.caseId)).size;
      if (b.dataset.replyAct === "replied") {
        const caseOptions = pickCase && n > 1 ? [...new Set([act.caseId, ...targets.map((t) => t.caseId)])].map((id) => ({ caseId: id, label: caseLabel(id) })) : null;
        const v = await askReply({ groupCount: n, caseOptions });
        if (!v) return;
        if (v.caseId && !hasCase({ caseId: v.caseId })) { if (onError) onError("案件が見つからないため、この記録は操作できません。"); return; }
        await markReplied(db, act, v, getUser(), group);
      } else {
        const extra = n > 1 ? `同じまとめの${n}事業所の返事待ちも外れます。` : "";
        if (!window.confirm(`この返事待ちを「対応不要」にします。${extra}対応記録は残ります。よろしいですか？`)) return;
        await markClosed(db, act, getUser(), group);
      }
      if (onDone) await onDone(b.dataset.replyAct);
    } catch (err) {
      if (onError) onError(`できませんでした。通信を確かめて、もう一度押してください。（${err.message || err}）`);
    } finally {
      b.disabled = false;
      if (document.contains(b) && b.focus) b.focus(); // 窓を閉じたあと、押したボタンへフォーカスを戻す（一覧を描き直したときは消えている）
    }
  });
}
