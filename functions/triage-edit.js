// 振り分けた人を変える Callable（2026-12-21・提案「担当の並びと振り分けの表示・変更・締め後のロック」決定3・4）。
//   setCaseTriage({ caseId, userId, reason?, confirmClosed? })
//
// 決めたこと（サーバーが正本。画面からは cases.triagedBy などを書けないまま＝firestore.rules caseTriageUntouched）
//   ・呼べるのはスタッフ・管理者（requireStaff の既定＝閲覧のみ・練習生・倉庫・未登録は止まる）
//   ・新しい人は、有効なスタッフ・管理者（ロール未設定はスタッフと同じ・people-pick の担当営業と同じ決まり）。いまの人と同じなら変えない
//   ・締める前に変えられるのは、管理者と、その案件の県の振り分け担当（settings.triageAssignees。県が分からない案件は unknownPref の人）（決定3）
//   ・案件が完了していて（reward-core の completionOf）、その完了月が締めてある（rewardClosings/{月}）ときは（決定4）:
//       管理者でない人 → 変えられない（管理者に頼む）
//       管理者 → confirmClosed が無ければ { locked, month } を付けて止める（画面が警告を出す）。理由が要る
//     締めた月の数字は動かさない。変えたぶんは次の締めで「締め後の差分」として精算される（reward.js が自動で出す）
//   ・triagedAt（最初に振り分けた時刻）は変えない。変えた記録は triageChangedAt・triageChangedBy・triageChangedByName と対応記録（activities）に残す
//   ・担当（assignedUserId・assignedAt）は触らない＝onCaseAssigned の通知・振り分けの記録は動かない
// index.js から require("./triage-edit")(deps) で作る。

let _rc, _tr;
const loadReward = () => (_rc ||= import("./reward-core.mjs"));
const loadTriage = () => (_tr ||= import("./triage-rules.mjs"));

const REASON_MAX = 500;
const WORKER_ROLES = ["", "staff", "admin"];
const low = (s) => String(s == null ? "" : s).trim().toLowerCase();
const nameOf = (u, fallback) => (u && (u.displayName || u.name)) || fallback || "";
const monthLabel = (m) => `${Number(String(m).slice(5, 7))}月`;

/** 振り分けた人にできる人か（有効なスタッフ・管理者。ロール未設定はスタッフと同じ） */
function isTriageCandidate(u) {
  if (!u || u.active !== true) return false;
  const r = u.role == null ? "" : u.role;
  return typeof r === "string" && WORKER_ROLES.includes(r);
}

module.exports = function makeTriageEdit(deps) {
  // firebase-functions はここで読む（reward.js と同じ）
  const { onCall, HttpsError } = require("firebase-functions/v2/https");
  const { db, admin, requireStaff, prefectureOfOffice, userDocByEmail, SA_BATCH } = deps;
  const FV = admin.firestore.FieldValue;

  async function loadSettings() {
    const snap = await db.collection("appConfig").doc("settings").get();
    return snap.exists ? snap.data() || {} : {};
  }

  // 案件の完了月と、その月が締めてあるか
  async function lockOf(caseId, kase) {
    const RC = await loadReward();
    const [scSnap, shSnap] = await Promise.all([
      db.collection("supportChecklists").doc(caseId).get(),
      db.collection("shipments").where("caseId", "==", caseId).get(),
    ]);
    const perf = scSnap.exists ? (scSnap.data() || {}).performance || null : null;
    const shipments = shSnap.docs.map((d) => {
      const s = d.data() || {};
      return { caseId: String(s.caseId || ""), status: s.status, invoicedAt: s.invoicedAt, soNumber: s.soNumber || "" };
    });
    const comp = RC.completionOf({ ...kase, id: caseId }, perf, shipments);
    if (!comp.done || !comp.month) return { locked: false, month: null };
    const cl = await db.collection("rewardClosings").doc(comp.month).get();
    const closed = cl.exists && (cl.data() || {}).status === "closed";
    return { locked: closed, month: comp.month };
  }

  const setCaseTriage = onCall(
    { region: "asia-northeast1", timeoutSeconds: 60, serviceAccount: SA_BATCH },
    async (request) => {
      const me = await requireStaff(request); // editor（閲覧のみ・練習生・倉庫は止まる）
      const d = request.data || {};
      const caseId = String(d.caseId || "").trim();
      const userId = String(d.userId || "").trim();
      const reason = String(d.reason || "").trim();
      const confirmClosed = d.confirmClosed === true;
      if (!caseId || caseId.includes("/")) throw new HttpsError("invalid-argument", "案件が指定されていません");
      if (!userId) throw new HttpsError("invalid-argument", "振り分けた人を選んでください");
      if (reason.length > REASON_MAX) throw new HttpsError("invalid-argument", `理由は ${REASON_MAX} 字までです`);

      const ref = db.collection("cases").doc(caseId);
      const snap = await ref.get();
      if (!snap.exists) throw new HttpsError("not-found", "案件が見つかりません。画面を読み込み直してください");
      const kase = snap.data() || {};

      // 締める前に変えられる人（決定3）
      const isAdmin = me.user && me.user.role === "admin";
      if (!isAdmin) {
        const tr = await loadTriage();
        const settings = await loadSettings();
        const pref = await prefectureOfOffice(kase.officeId, kase);
        const allowed = tr.triageEmailsFor(settings.triageAssignees, pref).map(low);
        if (!allowed.includes(low(me.email))) {
          throw new HttpsError("permission-denied", "振り分けた人を変えられるのは、管理者と、この県の振り分け担当の人です");
        }
      }

      const target = await userDocByEmail(userId);
      if (!isTriageCandidate(target)) {
        throw new HttpsError("invalid-argument", "選んだ人は振り分けた人にできません（有効なスタッフ・管理者だけです）");
      }
      const prevId = String(kase.triagedBy || "").trim();
      if (prevId && low(prevId) === low(target.email)) {
        throw new HttpsError("invalid-argument", "いまの振り分けた人と同じです");
      }

      // 締めたあとのロック（決定4）
      const lock = await lockOf(caseId, kase);
      if (lock.locked) {
        const ml = monthLabel(lock.month);
        if (!isAdmin) {
          throw new HttpsError("failed-precondition",
            `${ml}分の報酬は締めてあります。締めた月の報酬に入っているため変えられません。管理者に頼んでください`,
            { locked: true, month: lock.month });
        }
        if (!confirmClosed) {
          throw new HttpsError("failed-precondition", `${ml}分の報酬は締めてあります。変えるには理由を入れて確かめてください`,
            { locked: true, month: lock.month });
        }
        if (!reason) throw new HttpsError("invalid-argument", "理由を入れてください");
      }

      const newId = target.email;
      const newName = nameOf(target, newId);
      await db.runTransaction(async (tx) => {
        const cur = (await tx.get(ref)).data() || {};
        // 読んでから書くまでに、ほかの人が変えていたら止める（同時に2人が変えたとき）
        if (low(cur.triagedBy) !== low(prevId)) {
          throw new HttpsError("aborted", "ほかの人が振り分けた人を変えました。画面を読み込み直してください");
        }
        // 確かめてから書くまでに、その月が締められていたら止める（管理者でない人・確かめていない管理者・レビュー低3）
        if (lock.month && !lock.locked) {
          const cl = await tx.get(db.collection("rewardClosings").doc(lock.month));
          if (cl.exists && (cl.data() || {}).status === "closed") {
            throw new HttpsError("aborted", `${monthLabel(lock.month)}分の報酬がいま締められました。画面を読み込み直してください`);
          }
        }
        const prevName = String(cur.triagedByName || "").trim() || prevId || "（なし）";
        const now = FV.serverTimestamp();
        tx.update(ref, {
          triagedBy: newId, triagedByName: newName,
          triageChangedAt: now, triageChangedBy: me.email, triageChangedByName: me.name,
          updatedAt: now,
        });
        let body = `変更前: ${prevName}`;
        if (lock.locked) body += `\n${monthLabel(lock.month)}分は締め済み。次の締めで差分として精算。理由: ${reason}`;
        tx.set(db.collection("activities").doc(), {
          caseId, type: "memo", occurredAt: now,
          userId: me.uid || null, userName: me.name,
          subject: `振り分け変更 → ${newName}`, body, attachmentUrls: [],
        });
      });
      return { ok: true, triagedBy: newId, triagedByName: newName, locked: lock.locked, month: lock.month };
    }
  );

  return { setCaseTriage };
};

module.exports.helpers = { isTriageCandidate, monthLabel };
