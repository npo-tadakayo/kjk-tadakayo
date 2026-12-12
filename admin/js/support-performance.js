// 伴走支援「実施の記録」の純粋関数（誰が・いつ・どの区分で実施したか）。
// support-checklist.js から使う。Firebase に依存しないので node で単体テストできる
// （scripts/test-support-performance.mjs）。
// 運用: CRMの営業担当＝伴走支援者。トレーナーなしのOJTによる認定は認めない
//   ＝区分「トレーニング」はトレーナー必須。

import { ROLE, hasRole } from "./role-rules.js";
import { PURPOSE, peopleOptionsHtml as pickOptionsHtml } from "./people-pick.js";

export const MODES = [
  { v: "solo", t: "単独" },
  { v: "training", t: "トレーニング（トレーナー立会い）" },
  { v: "observe", t: "見学" },
];

export function modeLabel(v) {
  const m = MODES.find((x) => x.v === v);
  return m ? m.t.replace(/（.*）/, "") : "";
}

// 入力 → 保存用の performance オブジェクト。エラーなら { error } を返す。
// users は [{ _id(email), name }] 。名前は users から引き直して保存する（画面の表示文字列を信用しない）。
export function buildPerformance(input, users, actor, now) {
  const list = Array.isArray(users) ? users : [];
  // 人は ID（メール）で探す。完全に一致する人がいなければ、大文字小文字の違いだけの人（2-4a レビュー低1）
  const findUser = (id) => list.find((x) => x._id === id)
    || list.find((x) => String(x._id || "").toLowerCase() === String(id || "").toLowerCase());
  const nameOf = (id) => {
    const u = findUser(id);
    return u ? (u.name || u._id) : id;
  };
  const date = String(input.date || "").trim();
  const performerId = String(input.performerId || "").trim();
  const mode = String(input.mode || "").trim();
  const trainerId = String(input.trainerId || "").trim();
  if (!date) return { error: "実施日を入れてください。" };
  if (!performerId) return { error: "実施者を選んでください。" };
  if (!MODES.some((m) => m.v === mode)) return { error: "区分を選んでください。" };
  if (mode === "training" && !trainerId) {
    return { error: "区分が「トレーニング」のときは、トレーナーを選んでください（トレーナーなしの認定は行いません）。" };
  }
  // 練習生を実施者にできるのは、トレーナーが立ち会うトレーニングのときだけ（決定32・D-ROLE-03）。
  // 画面の候補でも出さないが、保存の前にもう一度確かめる（候補に残した「いまの人」を選んだまま区分を変えた場合など）
  const performer = findUser(performerId);
  if (mode !== "training" && performer && hasRole(performer, ROLE.TRAINEE)) {
    return { error: "練習生の方を実施者にできるのは、区分が「トレーニング（トレーナー立会い）」のときだけです。" };
  }
  const companions = mode === "solo" ? "" : String(input.companions || "").trim();
  return {
    performance: {
      date,
      performerId,
      performerName: nameOf(performerId),
      mode,
      trainerId: trainerId || null,
      trainerName: trainerId ? nameOf(trainerId) : "",
      companions,
      note: String(input.note || "").trim(),
      recordedAt: now,
      recordedBy: actor || "",
    },
  };
}

// 保存済みの performance → タブ上部の1行
export function summaryLine(p) {
  if (!p || !p.date) return "";
  const parts = [`実施：${p.date}`, `実施者：${p.performerName || p.performerId || "—"}`, `区分：${modeLabel(p.mode) || "—"}`];
  if (p.trainerName) parts.push(`トレーナー：${p.trainerName}`);
  return parts.join("／");
}

// 実施者・トレーナーの選択肢。だれを出すか・並び・いまの人の残し方は people-pick.js が決める（2026-12-13 2-4a）。
//   pick: { purpose（既定は実施者）, myId（自分のメール）, mode（いまの区分）, trainerIds（トレーナー名簿）, practice（練習モード） }
export function peopleOptionsHtml(users, selectedId, withBlank, pick) {
  const p = pick || {};
  return pickOptionsHtml(users, p.purpose || PURPOSE.PERFORMER,
    { ...p, selectedId, blankLabel: withBlank ? "—" : "選んでください" });
}

// 選択肢を作り直す。keepCurrent=true（未保存の入力がある・区分を変えた・名簿が届いた）ときは、いま選んでいる値を保つ
// （まだ一度も作っていない欄で、選んでいなければ fallbackId）。職員一覧が後から届いても、選択肢が空のまま残らないようにする。
// 一度作った欄は、わざと空（「—」「選んでください」）にした選択も保つ（区分を変えたら保存済みの人に戻る、を起こさない・2-4a レビュー中1）
export function fillPeopleSelect(sel, users, fallbackId, withBlank, keepCurrent, pick) {
  if (!sel) return;
  const built = !!(sel.dataset && sel.dataset.peopleBuilt);
  const value = keepCurrent ? (built ? (sel.value || "") : (sel.value || fallbackId || "")) : (fallbackId || "");
  sel.innerHTML = peopleOptionsHtml(users, value, withBlank, pick);
  sel.value = value;
  if (sel.dataset) sel.dataset.peopleBuilt = "1";
}
