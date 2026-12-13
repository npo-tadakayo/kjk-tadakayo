// 伴走実績・報酬の Callable（2026-12-14 第3段・第4段）。数え方そのものは reward-core.mjs（正本 admin/js/reward-core.js のコピー）。
//   getRewardReport({ month })      … その月の報告。管理者は全員分、それ以外（スタッフ・閲覧のみ）は自分の分だけ。締めた月は締めた数字
//   closeRewardMonth({ month })     … 管理者だけ。その月の全員分を rewardClosings/{月} に固定して保存。二重には締めない
//   reopenRewardMonth({ month, reason }) … 管理者だけ。締めを外す。外した記録（理由つき）は rewardClosings/{月}/history に残る
//
// 決めたこと（設計 docs の「第3段・第4段」。迷って決めた点は報告に書いた）
//   ・読む量を絞る: 実施の記録（supportChecklists）は performance.date が対象月の末日以前のものだけ、
//     出荷（shipments）は invoicedAt が対象月の末日以前のものだけ読む（どちらも日付の文字列の範囲検索＝索引の追加は要らない）。
//     案件は、その2つに出てくる案件だけを getAll で読む（必要な項目だけ）。完了した月は記録と請求書の遅いほうの月なので、
//     対象月の末日より後の日付は、その月の数字にも「あと一歩」にも影響しない（OJT の累積は「その月の終わりまで」の数になる）。
//   ・締めた月の数字は動かさない。次の月の画面には「締め後の差分」（締めた月を今の記録・請求書で数え直した結果との違い）を出す。
//     差分は締めたときの単価で数え直して比べる（単価を変えただけで全行が差分に出ないように）。比べる単位は 案件・人・役・金額
//   ・非管理者には、ほかの人の行・氏名・金額を一切返さない（人・OJT・あと一歩・差分とも、サーバーで絞ってから返す）
//   ・練習生は requireStaff が止める（練習モードでは画面が練習用の代役を使う）
// index.js から require("./reward")(deps) で作る。
const { onCall, HttpsError } = require("firebase-functions/v2/https");

let _rc;
const loadReward = () => (_rc ||= import("./reward-core.mjs"));

const MONTH_RE = /^\d{4}-(0[1-9]|1[0-2])$/;
const validMonth = (m) => typeof m === "string" && MONTH_RE.test(m);
const monthEnd = (m) => `${m}-31`; // 日付の文字列の範囲検索の上端（その月のどの日より後ろ）
const CASE_FIELDS = ["caseNumber", "officeName", "serviceType", "assignedUserId", "triagedBy", "triagedByName"];
const GETALL_CHUNK = 300;
const REASON_MAX = 500;

function prevMonth(m) {
  const y = Number(m.slice(0, 4)), mo = Number(m.slice(5, 7));
  return mo === 1 ? `${y - 1}-12` : `${y}-${String(mo - 1).padStart(2, "0")}`;
}
function jstMonthNow(ms = Date.now()) {
  const t = new Date(ms + 9 * 3600e3);
  return `${t.getUTCFullYear()}-${String(t.getUTCMonth() + 1).padStart(2, "0")}`;
}
const idOf = (s) => String(s || "").trim().toLowerCase();

/** 締めた数字（snapshot.people）と、いま数え直した数字（live.people）の行の違い。比べる単位は 案件・人・役・金額 */
function diffLines(snapshotPeople, livePeople) {
  const keyOf = (l) => [l.caseId, l.userId, l.role, l.amount].join("|");
  const flat = (people) => (Array.isArray(people) ? people : []).flatMap((p) => p.lines || []);
  const before = new Map(flat(snapshotPeople).map((l) => [keyOf(l), l]));
  const now = new Map(flat(livePeople).map((l) => [keyOf(l), l]));
  const out = [];
  for (const [k, l] of now) if (!before.has(k)) out.push({ kind: "added", ...l });
  for (const [k, l] of before) if (!now.has(k)) out.push({ kind: "removed", ...l });
  out.sort((a, b) => (String(a.caseNumber).localeCompare(String(b.caseNumber), "ja", { numeric: true }))
    || (a.userId < b.userId ? -1 : a.userId > b.userId ? 1 : 0) || (a.kind < b.kind ? -1 : 1));
  return out.map((l) => ({
    kind: l.kind, caseId: l.caseId, caseNumber: l.caseNumber, officeName: l.officeName, userId: l.userId, userName: l.userName,
    role: l.role, amount: l.amount, month: l.month, invoiceNo: l.invoiceNo || "",
  }));
}

/** 管理者でない人に返す形に絞る（その人の行だけ）。締めた数字・差分にも使う */
function onlyViewer(report, viewerId) {
  const v = idOf(viewerId);
  const people = (report.people || []).filter((p) => p.userId === v);
  return {
    ...report,
    people,
    ojt: (report.ojt || []).filter((o) => o.userId === v),
    totals: { count: people.reduce((s, x) => s + x.count, 0), total: people.reduce((s, x) => s + x.total, 0), people: people.length },
  };
}
const onlyViewerLines = (lines, viewerId) => lines.filter((l) => l.userId === idOf(viewerId));

module.exports = function makeReward(deps) {
  const { db, admin, requireStaff, SA_BATCH } = deps;
  const FV = admin.firestore.FieldValue;
  const closingRef = (m) => db.collection("rewardClosings").doc(m);

  async function loadRates(RC) {
    let s = {};
    try { const snap = await db.collection("appConfig").doc("settings").get(); if (snap.exists) s = snap.data(); } catch (e) {
      console.warn("reward: settings の読み取りに失敗（既定の単価で数えます）", e && e.message);
    }
    return RC.ratesFrom(s);
  }

  // 対象月の末日以前の記録と請求書を読み、案件を必要な分だけ読む
  async function loadData(month) {
    const end = monthEnd(month);
    const [scSnap, shSnap] = await Promise.all([
      db.collection("supportChecklists").where("performance.date", "<=", end).get(),
      db.collection("shipments").where("invoicedAt", "<=", end).get(),
    ]);
    const performances = {};
    const ids = new Set();
    for (const d of scSnap.docs) {
      const p = (d.data() || {}).performance;
      if (p && typeof p === "object" && p.date) { performances[d.id] = p; ids.add(d.id); }
    }
    const shipments = [];
    for (const d of shSnap.docs) {
      const s = d.data() || {};
      if ((s.status === "invoiced" || s.status === "paid") && s.caseId) {
        shipments.push({ caseId: String(s.caseId), status: s.status, invoicedAt: s.invoicedAt, soNumber: s.soNumber || "" });
        ids.add(String(s.caseId));
      }
    }
    const list = [...ids];
    const cases = [];
    for (let i = 0; i < list.length; i += GETALL_CHUNK) {
      const refs = list.slice(i, i + GETALL_CHUNK).map((id) => db.collection("cases").doc(id));
      const snaps = await db.getAll(...refs, { fieldMask: CASE_FIELDS });
      for (const s of snaps) if (s.exists) cases.push({ _id: s.id, ...s.data() });
    }
    return { cases, performances, shipments };
  }

  async function build(RC, month, rates, viewerId) {
    const data = await loadData(month);
    return RC.buildMonthlyReport({ ...data, rates, month, viewerId: viewerId || undefined });
  }

  const tsIso = (t) => (t && typeof t.toDate === "function" ? t.toDate().toISOString() : null);
  function closingInfo(c) {
    return { closedAt: tsIso(c.closedAt), closedBy: c.closedBy || "", closedByName: c.closedByName || "" };
  }
  function requireMonth(data) {
    const month = data && data.month;
    if (!validMonth(month)) throw new HttpsError("invalid-argument", "月は YYYY-MM の形で指定してください");
    return month;
  }

  const getRewardReport = onCall(
    { region: "asia-northeast1", timeoutSeconds: 120, serviceAccount: SA_BATCH },
    async (request) => {
      const me = await requireStaff(request, { allow: "viewer" });
      const month = requireMonth(request.data);
      const isAdmin = me.user && me.user.role === "admin";
      const viewerId = isAdmin ? "" : idOf(me.email);
      const RC = await loadReward();
      const rates = await loadRates(RC);

      const live = await build(RC, month, rates, viewerId);
      const cSnap = await closingRef(month).get();
      let report = { people: live.people, ojt: live.ojt, almost: live.almost, totals: live.totals };
      let closing = null;
      if (cSnap.exists) {
        const c = cSnap.data();
        const snap = isAdmin ? c.report : onlyViewer(c.report || {}, viewerId);
        report = { people: snap.people || [], ojt: snap.ojt || [], almost: live.almost, totals: snap.totals || { count: 0, total: 0, people: 0 } };
        closing = closingInfo(c);
      }

      // 前の月を締めてあれば、その月の「締め後の差分」
      let diff = null;
      const pm = prevMonth(month);
      const pSnap = await closingRef(pm).get();
      if (pSnap.exists) {
        const pc = pSnap.data();
        const prates = (pc.report && pc.report.rates) || rates;
        const nowP = await build(RC, pm, prates, viewerId);
        let lines = diffLines((pc.report && pc.report.people) || [], nowP.people);
        if (!isAdmin) lines = onlyViewerLines(lines, viewerId);
        diff = { month: pm, ...closingInfo(pc), lines };
      }

      const closedMonths = (await db.collection("rewardClosings").select().get()).docs.map((d) => d.id).sort();
      return {
        ok: true, month, scope: isAdmin ? "all" : "self", viewer: idOf(me.email),
        rates: isAdmin ? rates : null,
        report, closing, diff, closedMonths, generatedAt: new Date().toISOString(),
      };
    }
  );

  const closeRewardMonth = onCall(
    { region: "asia-northeast1", timeoutSeconds: 120, serviceAccount: SA_BATCH },
    async (request) => {
      const me = await requireStaff(request, { allow: "admin" });
      const month = requireMonth(request.data);
      if (month > jstMonthNow()) throw new HttpsError("failed-precondition", "まだ来ていない月は締められません");
      const RC = await loadReward();
      const rates = await loadRates(RC);
      const rep = await build(RC, month, rates, "");
      const ref = closingRef(month);
      try {
        // create は文書がすでにあれば失敗する＝二重に締めない（同時に2人が押しても1つだけ）
        await ref.create({
          month, status: "closed",
          report: { people: rep.people, ojt: rep.ojt, totals: rep.totals, rates },
          closedAt: FV.serverTimestamp(), closedBy: me.email, closedByName: me.name,
        });
      } catch (e) {
        if (e && (e.code === 6 || e.code === "already-exists")) throw new HttpsError("already-exists", "この月はすでに締めてあります。画面を読み込み直してください");
        throw e;
      }
      return { ok: true, month, totals: rep.totals };
    }
  );

  const reopenRewardMonth = onCall(
    { region: "asia-northeast1", timeoutSeconds: 120, serviceAccount: SA_BATCH },
    async (request) => {
      const me = await requireStaff(request, { allow: "admin" });
      const month = requireMonth(request.data);
      const reason = String((request.data && request.data.reason) || "").trim();
      if (!reason) throw new HttpsError("invalid-argument", "締めを外す理由を入れてください");
      if (reason.length > REASON_MAX) throw new HttpsError("invalid-argument", `理由は ${REASON_MAX} 字までです`);
      const ref = closingRef(month);
      await db.runTransaction(async (tx) => {
        const snap = await tx.get(ref);
        if (!snap.exists) throw new HttpsError("failed-precondition", "この月は締めていません。画面を読み込み直してください");
        const c = snap.data();
        tx.set(ref.collection("history").doc(), {
          reopenedAt: FV.serverTimestamp(), reopenedBy: me.email, reopenedByName: me.name, reason,
          previous: { closedAt: c.closedAt || null, closedBy: c.closedBy || "", closedByName: c.closedByName || "", report: c.report || null },
        });
        tx.delete(ref);
      });
      return { ok: true, month };
    }
  );

  return { getRewardReport, closeRewardMonth, reopenRewardMonth };
};

module.exports.helpers = { validMonth, prevMonth, jstMonthNow, monthEnd, diffLines, onlyViewer, onlyViewerLines };
