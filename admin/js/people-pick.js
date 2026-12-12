// 人を選ぶプルダウンの決まり（2026-12-13 CRM改良 2-4a・ズレ一覧 P1・P2・P7／計画書の決定31・32／決め事台帳 D-ASSIGN-03・D-ROLE-03）。
// 担当営業・実施者・トレーナー・持ち出す人の候補を、ここ1か所で決める。画面ごとに別の絞り込み・並べ替えを書かない。
//
//   候補（だれを出すか）
//     担当営業（ASSIGNEE） … 有効なスタッフ・管理者（ロール未設定はスタッフと同じ）。練習生・閲覧のみ・倉庫は出さない（D-ROLE-03）
//     実施者（PERFORMER）  … 担当営業と同じ。区分が「トレーニング（トレーナー立会い）」のときだけ練習生も出す（決定32）
//     トレーナー（TRAINER）… トレーナー名簿にいて、動ける人（有効なスタッフ・管理者）だけ
//     持ち出す人（PICKUP） … 有効なスタッフ・管理者・倉庫の人
//     バッジの相手（BADGE）… 有効な練習生で、まだバッジのない人（opts.excludeIds＝バッジを持っている人。決定31・2-4b）
//   並び … 自分を先頭、そのあと名前順（P7・案L）
//   いま選ばれている人 … 候補から外れていても消さない（別の人や「未割当」に化けないように）。理由を名前のあとに付けて残す
//   練習モード … 練習用の名簿（自分と架空の人。ロールも名簿も無い）なので、ロール・トレーナー名簿では絞らない
//
// Firebase に依存しない（node で読める・scripts/test-people-pick.mjs）。画面からは "/js/people-pick.js" で読む。
import { ROLE, roleOf, hasRole, isActiveUser } from "./role-rules.js";

export const PURPOSE = Object.freeze({
  ASSIGNEE: "assignee",
  PERFORMER: "performer",
  TRAINER: "trainer",
  PICKUP: "pickup",
  BADGE: "badge",
});

const UNSET = ""; // ロール未設定（スタッフと同じ扱い・role-rules.js）
const WORKER_ROLES = [UNSET, ROLE.STAFF, ROLE.ADMIN];
const low = (s) => String(s == null ? "" : s).trim().toLowerCase();

/** 人の ID（users の文書ID＝メール）。画面によって _id / id / email で持っている */
export function personId(u) {
  return (u && (u._id || u.id || u.email)) || "";
}
/** 表示する名前（無ければメール） */
export function personName(u) {
  return (u && (u.name || personId(u))) || "";
}

/** 自分を先頭、そのあと名前順に並べた新しい配列を返す（元の配列は変えない） */
export function sortPeople(list, myId) {
  const me = low(myId);
  return (Array.isArray(list) ? list : []).slice().sort((a, b) => {
    const am = !!me && low(personId(a)) === me, bm = !!me && low(personId(b)) === me;
    if (am !== bm) return am ? -1 : 1;
    return personName(a).localeCompare(personName(b), "ja");
  });
}

/** その用途の候補に入る人か（練習モードでないとき） */
export function isPickable(u, purpose, opts) {
  const o = opts || {};
  if (!isActiveUser(u)) return false;
  switch (purpose) {
    case PURPOSE.ASSIGNEE:
      return hasRole(u, ...WORKER_ROLES);
    case PURPOSE.PERFORMER:
      return hasRole(u, ...WORKER_ROLES) || (o.mode === "training" && hasRole(u, ROLE.TRAINEE));
    case PURPOSE.TRAINER: {
      const ids = (Array.isArray(o.trainerIds) ? o.trainerIds : []).map(low);
      return hasRole(u, ...WORKER_ROLES) && ids.includes(low(personId(u)));
    }
    case PURPOSE.PICKUP:
      return hasRole(u, ...WORKER_ROLES, ROLE.WAREHOUSE);
    case PURPOSE.BADGE: {
      const held = (Array.isArray(o.excludeIds) ? o.excludeIds : []).map(low);
      return hasRole(u, ROLE.TRAINEE) && !held.includes(low(personId(u)));
    }
    default:
      return false; // 知らない用途は誰も出さない
  }
}

// 候補から外れている「いまの人」に付ける印
function keptMark(u, purpose) {
  if (!u || !isActiveUser(u)) return "（無効）";
  if (hasRole(u, ROLE.TRAINEE)) return "（練習生）";
  if (hasRole(u, ROLE.VIEWER)) return "（閲覧のみ）";
  if (hasRole(u, ROLE.WAREHOUSE)) return "（倉庫）";
  if (purpose === PURPOSE.TRAINER && hasRole(u, ...WORKER_ROLES)) return "（トレーナー名簿にいない）";
  return typeof roleOf(u) === "string" && roleOf(u) ? `（${roleOf(u)}）` : "（対象外）";
}

/**
 * 候補 → [{ id, name, user, kept? }]。
 *   opts: { myId（自分のメール）, selectedId（いま選ばれている人）, fallbackName（users にいないときの名前・案件に入っている氏名など）,
 *           mode（実施の区分・PERFORMER のとき）, trainerIds（トレーナー名簿・TRAINER のとき）,
 *           excludeIds（外す人・BADGE のとき＝バッジを持っている人）, practice（練習モード） }
 */
export function peopleChoices(users, purpose, opts) {
  const o = opts || {};
  const list = Array.isArray(users) ? users : [];
  const skip = (Array.isArray(o.excludeIds) ? o.excludeIds : []).map(low);
  const ok = o.practice
    ? list.filter((u) => u && u.active !== false && !skip.includes(low(personId(u))))
    : list.filter((u) => isPickable(u, purpose, o));
  const out = sortPeople(ok, o.myId).map((u) => ({ id: personId(u), name: personName(u), user: u }));
  const sel = String(o.selectedId || "");
  // いまの人が候補にいる（メールの大文字小文字の違いだけ）なら、その行の値をいまの値にそろえる（同じ人を2行出さない・値を書き換えない）
  const same = sel ? out.findIndex((c) => c.id !== sel && low(c.id) === low(sel)) : -1;
  if (same >= 0 && !out.some((c) => c.id === sel)) out[same] = { ...out[same], id: sel };
  if (sel && !out.some((c) => c.id === sel)) {
    const known = list.find((u) => personId(u) === sel) || list.find((u) => low(personId(u)) === low(sel));
    const name = known ? personName(known) : (o.fallbackName || sel);
    out.push({ id: sel, name: `${name}${known ? keptMark(known, purpose) : "（無効）"}`, user: known || null, kept: true });
  }
  return out;
}

const esc = (s) => String(s == null ? "" : s).replace(/[&<>"']/g, (c) =>
  ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

/**
 * <select> の中身（option の並び）。opts は peopleChoices と同じ＋ blankLabel（先頭の空の行の文言・無ければ空の行を出さない）。
 * 値は人の ID（メール）、表示は名前。
 */
export function peopleOptionsHtml(users, purpose, opts) {
  const o = opts || {};
  const blank = o.blankLabel != null ? `<option value="">${esc(o.blankLabel)}</option>` : "";
  return blank + peopleChoices(users, purpose, o)
    .map((c) => `<option value="${esc(c.id)}">${esc(c.name)}</option>`).join("");
}
