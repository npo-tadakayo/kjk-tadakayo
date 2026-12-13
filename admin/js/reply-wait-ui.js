// admin/js/reply-wait-ui.js — 返事待ちの画面部品（2026-12-13 U10）。ホーム以外の2画面（やりとり・案件詳細）が同じ表示・同じ操作を使う。
// 判定は reply-wait.js（純粋関数）。ここは HTML の部品と、Firestore への書き込み（「返事があった」「対応不要にする」）だけ。
// 書き込みは editor（閲覧のみ以外）。画面側でボタンを出さない・data-viewer-lock を付けるの二重で止める（ルールは activities を editor に許可している）。
import { esc } from "./html-escape.js";
import { doc, collection, writeBatch, serverTimestamp } from "/js/fs.js";
import { REPLY_CHOICES, replyStatusOf, daysWaiting, buildReplyActivity, repliedPatch, closedPatch } from "./reply-wait.js";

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
export function askReply() {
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
  d.classList.add("open");
  return new Promise((resolve) => {
    const done = (v) => { d.classList.remove("open"); d.querySelector("#replyOk").onclick = null; d.querySelector("#replyCancel").onclick = null; resolve(v); };
    d.querySelector("#replyOk").onclick = () => done({
      choice: (d.querySelector('input[name="replyChoice"]:checked') || {}).value || REPLY_CHOICES[0].type,
      note: d.querySelector("#replyNote").value,
    });
    d.querySelector("#replyCancel").onclick = () => done(null);
  });
}

/** 「返事があった」: 返事の対応記録を足し、元の記録を replied にする（1回の書き込み）。act は { _id, caseId, subject }。user は { uid, name } */
export async function markReplied(db, act, { choice, note }, user) {
  const batch = writeBatch(db);
  const newRef = doc(collection(db, "activities"));
  const ts = serverTimestamp();
  batch.set(newRef, buildReplyActivity({ caseId: act.caseId, choice, note, userId: user.uid, userName: user.name, ts, source: { id: act._id, subject: act.subject } }));
  batch.update(doc(db, "activities", act._id), repliedPatch({ by: user.name, ts, replyActivityId: newRef.id }));
  batch.update(doc(db, "cases", act.caseId), { updatedAt: ts });
  await batch.commit();
  return newRef.id;
}

/** 「対応不要にする」: 元の記録を closed にする（対応記録は足さない） */
export async function markClosed(db, act, user) {
  const batch = writeBatch(db);
  batch.update(doc(db, "activities", act._id), closedPatch({ by: user.name, ts: serverTimestamp() }));
  await batch.commit();
}

/**
 * 一覧の中のボタンを受ける（イベント委譲）。root … ボタンを含む要素。getAct(id) … 対応記録（{_id, caseId, subject}）を返す。
 * 押したら窓（返事があった）または確認（対応不要）→ 書き込み → onDone()。失敗は onError(メッセージ)
 */
export function bindReplyActions(root, { db, getAct, getUser, onDone, onError }) {
  root.addEventListener("click", async (e) => {
    const b = e.target.closest && e.target.closest("[data-reply-act]");
    if (!b || b.disabled) return;
    const act = getAct(b.dataset.replyId);
    if (!act) return;
    b.disabled = true;
    try {
      if (b.dataset.replyAct === "replied") {
        const v = await askReply();
        if (!v) return;
        await markReplied(db, act, v, getUser());
      } else {
        if (!window.confirm("この返事待ちを「対応不要」にします。対応記録は残ります。よろしいですか？")) return;
        await markClosed(db, act, getUser());
      }
      if (onDone) await onDone(b.dataset.replyAct);
    } catch (err) {
      if (onError) onError(`できませんでした。通信を確かめて、もう一度押してください。（${err.message || err}）`);
    } finally { b.disabled = false; }
  });
}
