// 伴走実績と報酬の数え方（2026-12-14 第2段・R1〜R3 決定済み）。
//
// 「完了」＝実施の記録（supportChecklists/{案件}.performance.date）と、取り消していない請求書（shipments の status が invoiced か paid で
// invoicedAt あり）の両方がそろった案件。単位は案件1件。完了した月＝記録の日付と請求書の発行日（JST）の遅いほうの月。
// 報酬の役（単価は appConfig/settings.rewardRates。無ければ DEFAULT_RATES）:
//   solo     実施者に performer
//   training トレーナーに performer の単価（役 trainer）・実施者（練習生）に trainee の単価（役 trainee）。OJT 1回に数える
//   observe  実施者に performer（見学した人には付けない・OJT に数えない）【R1】
//   振り分けた人（cases.triagedBy）に triage。triagedBy が無ければ付けない。同じ人が複数の役なら、それぞれ足す【R2】
// OJT の回数: 練習生ごと・記録の日付の月で数える（完了かどうかは問わない）。累積が 3 回を超えたら over【R3】
//
// 純粋関数だけ（DOM・Firestore・import なし）。正本はこのファイル。functions/reward-core.mjs はバイト単位で同じコピー
// （functions は CommonJS で ESM を require できないため。scripts/check-shared-sync.sh が一致を見張る）。
// 日付は自前の JST 変換（+9時間して UTC の部品で読む。端末の時計の地域に左右されない）。
// テスト: node scripts/test-reward-core.mjs

export const DEFAULT_RATES = Object.freeze({ performer: 15000, trainee: 5000, triage: 1000 });
export const OJT_LIMIT = 3;
export const ROLE_LABEL = Object.freeze({ performer: "実施者", trainer: "トレーナー", trainee: "練習生", triage: "振り分け" });

const JST_MS = 9 * 3600e3;
const YMD = /^(\d{4})-(\d{2})-(\d{2})$/;
const pad2 = (n) => String(n).padStart(2, "0");

/** いろいろな形の日時 → JST の "YYYY-MM-DD"。読めなければ "" */
function ymdOf(v) {
  if (v == null || v === "") return "";
  let ms;
  if (typeof v === "string") {
    const s = v.trim();
    if (YMD.test(s)) return s;
    ms = Date.parse(s);
  } else if (typeof v === "number") ms = v;
  else if (v instanceof Date) ms = v.getTime();
  else if (typeof v === "object") {
    if (typeof v.toMillis === "function") ms = v.toMillis();
    else if (typeof v.toDate === "function") ms = v.toDate().getTime();
    else if (typeof v.seconds === "number") ms = v.seconds * 1000;
    else if (typeof v._seconds === "number") ms = v._seconds * 1000;
    else if (typeof v._ts === "string") ms = Date.parse(v._ts);
  }
  if (!Number.isFinite(ms)) return "";
  const t = new Date(ms + JST_MS);
  return `${t.getUTCFullYear()}-${pad2(t.getUTCMonth() + 1)}-${pad2(t.getUTCDate())}`;
}
const monthOf = (ymd) => (ymd ? ymd.slice(0, 7) : "");
const idOf = (s) => String(s || "").trim().toLowerCase(); // 人はメール（小文字）でまとめる
const caseIdOf = (k) => String((k && (k._id || k.id)) || "");
const invoiceNoOf = (s) => String((s && s.soNumber) || "").replace(/^SH/, "INV"); // invoice-doc.js の invoiceNoOf と同じ式

/** appConfig/settings から単価。rewardRates の各値が正の整数ならそれ、無ければ既定 */
export function ratesFrom(settings) {
  const r = (settings && settings.rewardRates) || {};
  const pick = (k) => (Number.isInteger(r[k]) && r[k] > 0 ? r[k] : DEFAULT_RATES[k]);
  return { performer: pick("performer"), trainee: pick("trainee"), triage: pick("triage") };
}

// performance は { date, … } そのもの、または supportChecklists の文書（.performance を持つ）のどちらでもよい
function perfOf(p) {
  if (!p || typeof p !== "object") return null;
  if (p.performance && typeof p.performance === "object" && p.date == null) return p.performance;
  return p;
}

/** 取り消していない請求書のうち、最初に発行したもの（同じ日なら請求書番号の小さいほう）。無ければ null */
function firstInvoice(kase, shipments) {
  const id = caseIdOf(kase);
  const list = (Array.isArray(shipments) ? shipments : [])
    .filter((s) => s && id && String(s.caseId || "") === id && (s.status === "invoiced" || s.status === "paid"))
    .map((s) => ({ date: ymdOf(s.invoicedAt), no: invoiceNoOf(s) }))
    .filter((x) => x.date);
  list.sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : a.no < b.no ? -1 : a.no > b.no ? 1 : 0));
  return list[0] || null;
}

/** 案件の完了判定。月は記録の日付と請求書の発行日（JST）の遅いほう */
export function completionOf(kase, performance, shipments) {
  const p = perfOf(performance);
  const recordDate = p ? ymdOf(p.date) : "";
  const inv = firstInvoice(kase, shipments);
  const invoiceDate = inv ? inv.date : "";
  const invoiceNo = inv ? inv.no : "";
  if (!recordDate) return { done: false, month: null, recordDate, invoiceDate, invoiceNo, reason: "no-record" };
  if (!invoiceDate) return { done: false, month: null, recordDate, invoiceDate, invoiceNo, reason: "no-invoice" };
  const late = recordDate >= invoiceDate ? recordDate : invoiceDate;
  return { done: true, month: monthOf(late), recordDate, invoiceDate, invoiceNo, reason: null };
}

/** 完了した案件の報酬の行（人 × 役）。完了していなければ [] */
export function rewardLines(kase, performance, completion, rates) {
  if (!completion || !completion.done) return [];
  const p = perfOf(performance) || {};
  const r = rates || DEFAULT_RATES;
  const base = {
    caseId: caseIdOf(kase), caseNumber: kase.caseNumber == null ? "" : kase.caseNumber, officeName: kase.officeName || "",
    serviceType: kase.serviceType || "", invoiceNo: completion.invoiceNo || "", month: completion.month,
  };
  const out = [];
  const add = (id, name, role, amount) => {
    const userId = idOf(id);
    if (userId) out.push({ userId, userName: name || userId, role, amount, ...base });
  };
  if (p.mode === "training") {
    add(p.trainerId, p.trainerName, "trainer", r.performer);
    add(p.performerId, p.performerName, "trainee", r.trainee);
  } else if (p.mode === "solo" || p.mode === "observe") {
    add(p.performerId, p.performerName, "performer", r.performer);
  }
  add(kase.triagedBy, kase.triagedByName, "triage", r.triage);
  return out;
}

function perfMapOf(performances) {
  const map = new Map();
  if (Array.isArray(performances)) {
    for (const x of performances) if (x) map.set(String(x.caseId || x._id || x.id || ""), x.performance || x);
  } else if (performances && typeof performances === "object") {
    for (const k of Object.keys(performances)) map.set(k, performances[k]);
  }
  return map;
}

/**
 * 月ごとの報告。
 *   performances: { 案件ID: performance } か [{ caseId, performance }]（supportChecklists の文書でもよい）
 *   viewerId を渡したら、その人の行だけ（OJT もその人だけ・almost は自分が実施者・トレーナー・担当の案件だけ）
 *   almost は月に関係なく、いま「あと一歩」の案件すべて（記録だけ／請求書だけ。どちらも無い案件は出さない）
 */
export function buildMonthlyReport({ cases, performances, shipments, rates, month, viewerId } = {}) {
  const r = rates || DEFAULT_RATES;
  const pmap = perfMapOf(performances);
  const viewer = viewerId ? idOf(viewerId) : "";
  const people = new Map();
  const ojt = new Map();
  const almost = [];
  for (const kase of Array.isArray(cases) ? cases : []) {
    if (!kase) continue;
    const id = caseIdOf(kase);
    const perf = perfOf(pmap.get(id));
    const comp = completionOf(kase, perf, shipments);
    if (comp.done) {
      if (comp.month === month) {
        for (const ln of rewardLines(kase, perf, comp, r)) {
          let pr = people.get(ln.userId);
          if (!pr) people.set(ln.userId, (pr = { userId: ln.userId, userName: ln.userName, count: 0, total: 0, lines: [], _cases: new Set() }));
          pr.lines.push(ln);
          pr.total += ln.amount;
          pr._cases.add(ln.caseId);
          pr.count = pr._cases.size;
        }
      }
    } else if (comp.recordDate || comp.invoiceDate) {
      const mine = !viewer || [perf && perf.performerId, perf && perf.trainerId, kase.assignedUserId].some((x) => idOf(x) === viewer);
      if (mine) almost.push({ caseId: id, caseNumber: kase.caseNumber == null ? "" : kase.caseNumber, officeName: kase.officeName || "", reason: comp.reason });
    }
    if (perf && perf.mode === "training" && ymdOf(perf.date) && idOf(perf.performerId)) {
      const uid = idOf(perf.performerId);
      let o = ojt.get(uid);
      if (!o) ojt.set(uid, (o = { userId: uid, userName: perf.performerName || uid, month: {}, cumulative: 0, over: false }));
      const m = monthOf(ymdOf(perf.date));
      o.month[m] = (o.month[m] || 0) + 1;
      o.cumulative += 1;
      o.over = o.cumulative > OJT_LIMIT;
    }
  }
  const byName = (a, b) => (a.userName < b.userName ? -1 : a.userName > b.userName ? 1 : a.userId < b.userId ? -1 : 1);
  let peopleOut = [...people.values()].map(({ _cases, ...x }) => x).sort(byName);
  let ojtOut = [...ojt.values()].sort(byName);
  if (viewer) {
    peopleOut = peopleOut.filter((x) => x.userId === viewer);
    ojtOut = ojtOut.filter((x) => x.userId === viewer);
  }
  const totals = { count: peopleOut.reduce((s, x) => s + x.count, 0), total: peopleOut.reduce((s, x) => s + x.total, 0), people: peopleOut.length };
  return { month: month || null, people: peopleOut, ojt: ojtOut, almost, totals };
}

/**
 * CSV 用の行（最初の行が見出し）。列: 月・氏名・役・案件番号・事業所・サービス種別・請求書番号・金額
 * diffs（締め後の差分・[{ month, lines }]）を渡すと、その行も最後に足す。月は元の月・役の列は「差分（◯月分）」＋役・取り消しの金額はマイナス
 */
export function reportCsvRows(report, diffs) {
  const rows = [["月", "氏名", "役", "案件番号", "事業所", "サービス種別", "請求書番号", "金額"]];
  for (const p of (report && report.people) || []) {
    for (const l of p.lines) {
      rows.push([l.month, l.userName, ROLE_LABEL[l.role] || l.role, l.caseNumber, l.officeName, l.serviceType, l.invoiceNo, l.amount]);
    }
  }
  for (const g of Array.isArray(diffs) ? diffs : []) {
    const mo = Number(String(g.month || "").slice(5, 7));
    for (const l of g.lines || []) {
      const role = `差分（${mo}月分）${ROLE_LABEL[l.role] || l.role}${l.kind === "removed" ? "・取り消し" : ""}`;
      rows.push([l.month || g.month, l.userName, role, l.caseNumber, l.officeName, l.serviceType || "", l.invoiceNo, l.kind === "removed" ? -l.amount : l.amount]);
    }
  }
  return rows;
}
