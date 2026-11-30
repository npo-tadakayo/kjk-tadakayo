// ===== 案件の「次にやること」（2026-11-30） =====
// 受け付けた案件を「次に誰が何をするか」で9つに分ける。案件一覧の列と絞り込みで使う（画面は読むだけ）。
//
// 分け方の正本は、経理月次レポートの試作で作った Python
//   タダカヨ_project/06_介護情報基盤事業/経理月次レポート_試作_202610/build_moushikomi_list.py
// （スプレッドシート「申し込みの整理一覧」と同じ規則）。ここを直すときは、あちらも同じに直す。
// scripts/test-next-action.mjs が、Python と同じ入力で同じ分類になることを代表ケースで確かめている。
//
// 入力は案件の文書と、その案件の出荷（shipments）だけ。見積もり・活動は読まない。
// 純粋関数だけを置く（Firestore・DOM に触らない）ので node のテストからそのまま読める。

export const NEXT_ACTIONS = [
  { key: "assign", label: "① 担当を決める" },
  { key: "confirm", label: "② 続けるか確かめる" },
  { key: "fixStatus", label: "③ 状態を直す" },
  { key: "ship", label: "④ 出荷を進める" },
  { key: "fixShip", label: "⑤ 出荷の記録を直す" },
  { key: "invoice", label: "⑥ 請求する" },
  { key: "checkShipInvoice", label: "⑦ 出荷と請求を確かめる" },
  { key: "awaitPayment", label: "入金待ち（経理が確認）" },
  { key: "doneComplete", label: "対応なし（完了）" },
  { key: "doneLost", label: "対応なし（失注）" },
];
export const NEXT_ACTION_LABELS = Object.fromEntries(NEXT_ACTIONS.map((a) => [a.key, a.label]));
/** 要対応（①〜⑦）の分類か */
export const NEXT_ACTION_TODO_KEYS = ["assign", "confirm", "fixStatus", "ship", "fixShip", "invoice", "checkShipInvoice"];
export const isTodoAction = (key) => NEXT_ACTION_TODO_KEYS.includes(key);

/** 今日の日付（JST・YYYY-MM-DD） */
export function todayJst(now = new Date()) {
  return new Date(now.getTime() + 9 * 3600e3).toISOString().slice(0, 10);
}

/** 担当がいるか（Python の has と同じ: assignedUserId か、古い項目 assignee） */
export function hasAssignee(c) {
  return !!((c && (c.assignedUserId || c.assignee)));
}

/** 出荷を案件ごとに分ける（取消は除く。Python の shc と同じ） */
export function groupShipmentsByCase(shipments) {
  const m = new Map();
  (shipments || []).forEach((s) => {
    if (!s || s.status === "canceled") return;
    const id = s.caseId;
    if (!m.has(id)) m.set(id, []);
    m.get(id).push(s);
  });
  return m;
}

/**
 * 案件1件の「次にやること」を決める。
 * @param c 案件の文書（status・assignedUserId 等）
 * @param shipments その案件の出荷（取消を含んでいてもよい。ここで除く）
 * @param opts.today 'YYYY-MM-DD'（JST）。出荷日（予定）を過ぎているかの判定に使う
 * @returns { key, label, todo, pastShipDate } ／ アーカイブ済みは null
 */
export function classifyNextAction(c, shipments, { today = todayJst() } = {}) {
  if (!c || c.archived) return null;
  const st = parseInt(c.status, 10) || 0;
  const has = hasAssignee(c);
  const ss = (shipments || []).filter((s) => s && s.status !== "canceled");
  const sst = new Set(ss.map((s) => s.status));
  const pastShipDate = ss.some((s) => (s.status === "draft" || s.status === "requested")
    && String(s.shipDate || "9").slice(0, 10) < today);
  const r = (key, todo) => ({ key, label: NEXT_ACTION_LABELS[key], todo, pastShipDate });

  if (st === 4) return r("doneLost", "");
  if (!has && [1, 2, 3].includes(st)) return r("assign", "担当者を決める（PM）");
  if (st === 1 || st === 2) return r("confirm", "事業所に連絡し、申し込むか・訪問日を確かめる。取りやめなら失注にする");
  if (st < 8) {
    if (sst.has("invoiced") || sst.has("paid")) return r("fixStatus", "請求・入金まで進んでいる。伴走支援が済んでいれば「伴走支援実施済」以降に直す");
    if (sst.has("shipped")) return r("fixStatus", "カードリーダーは発送済。伴走支援の日を確かめ、済んでいれば「伴走支援実施済」にして請求する");
    if (sst.has("draft") || sst.has("requested")) {
      return r("ship", pastShipDate
        ? "出荷日（予定）を過ぎている。渡した→発送済／まだ→予定日を直す／取りやめ→取消"
        : "予定どおり出荷する（訪問日と出荷日を確かめる）");
    }
    return r("ship", "出荷がまだ作られていない。訪問日を決めて出荷を作る（不要なら理由を活動に残す）");
  }
  if (sst.has("draft") || sst.has("requested")) return r("fixShip", "伴走支援は済んでいるのに出荷が下書き・依頼のまま。渡した→発送済にして請求／取りやめ→取消");
  if (sst.has("shipped")) return r("invoice", "発送済で請求書が出ていない。請求書を出す（出していれば「請求済」に直す）");
  if (!ss.length) return r("checkShipInvoice", "出荷の記録がない。カードリーダーを渡したか・伴走支援費だけの請求か確かめ、出荷を作って請求する");
  if (sst.has("invoiced")) return r("awaitPayment", "");
  return r("doneComplete", "");
}

/** 案件の一覧に分類を付けた Map（caseId → 結果）を作る */
export function classifyAll(cases, shipments, opts = {}) {
  const by = groupShipmentsByCase(shipments);
  const out = new Map();
  (cases || []).forEach((c) => {
    const res = classifyNextAction(c, by.get(c._id) || [], opts);
    if (res) out.set(c._id, res);
  });
  return out;
}

/** 分類ごとの件数（並びは NEXT_ACTIONS の順） */
export function countByAction(results) {
  const cnt = Object.fromEntries(NEXT_ACTIONS.map((a) => [a.key, 0]));
  for (const r of results.values ? results.values() : results) if (r && r.key in cnt) cnt[r.key] += 1;
  return cnt;
}

/** 担当者別の要対応（①〜⑦）の件数。担当がいないものは「（未定）」 */
export function countTodoByAssignee(cases, results) {
  const m = new Map();
  (cases || []).forEach((c) => {
    const r = results.get(c._id);
    if (!r || !isTodoAction(r.key)) return;
    const who = hasAssignee(c) ? (c.assignedUserName || c.assigneeName || c.assignedUserId || c.assignee) : "（未定）";
    m.set(who, (m.get(who) || 0) + 1);
  });
  return [...m.entries()].sort((a, b) => b[1] - a[1] || String(a[0]).localeCompare(String(b[0]), "ja"));
}

// ===== 後から担当を登録した印（cases.assignedLate = { at, reason }） =====
/** 後から担当を登録した印があれば { at: 'YYYY-MM-DD' 等, reason } を返す */
export function assignedLateOf(c) {
  const a = c && c.assignedLate;
  if (!a || typeof a !== "object") return null;
  let at = a.at;
  if (at && typeof at.toDate === "function") at = todayJst(at.toDate());
  else if (at && at._ts) at = todayJst(new Date(at._ts));
  return { at: at ? String(at).slice(0, 10) : "", reason: String(a.reason || "") };
}

// ===== 重複の候補（同じ法人名・事業所名で、archived でない案件が2件以上） =====
const normName = (s) => String(s || "").normalize("NFKC").replace(/[\s　]+/g, "").toLowerCase();

/**
 * 重複の候補の案件ID → 同じ名前の他の案件番号の配列。
 * ・アーカイブ済みは数えない
 * ・同じ quoteGroupId（まとめ見積もり）どうしは重複と見なさない（意図して分けた案件）
 * ・事業所名が空の案件は対象にしない
 */
export function duplicateCandidates(cases) {
  const groups = new Map();
  (cases || []).forEach((c) => {
    if (!c || c.archived) return;
    const office = normName(c.officeName);
    if (!office) return;
    const key = `${normName(c.corpName)}|${office}`;
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(c);
  });
  const out = new Map();
  for (const g of groups.values()) {
    if (g.length < 2) continue;
    for (const c of g) {
      const others = g.filter((o) => o !== c && !(c.quoteGroupId && o.quoteGroupId && c.quoteGroupId === o.quoteGroupId));
      if (others.length) out.set(c._id, others.map((o) => o.caseNumber || o._id));
    }
  }
  return out;
}

// ===== メールの印（2026-11-30・受け取ったメールの取り込み functions/inbound-mail.js が案件に書く項目） =====
// 「次にやること」の9分類（Python と同じ）とは別に、案件に付く印。絞り込みと件数にも出す。
//   checkReply  … 返事を確かめる（返事が来たのに、そのあと案件が動いていない：lastReplyAt が updatedAt・statusChangedAt より後）
//   mailBounced … 届いていないメールがある（mailBounce.to が、いまの連絡先アドレスと同じ。アドレスを直せば消える）
//   decline     … 見送りの返事あり（replyFlag === 'decline'。失注にしたら出さない）
export const MAIL_FLAGS = [
  { key: "checkReply", label: "返事を確かめる（返事が未反映）" },
  { key: "mailBounced", label: "届いていないメールがある" },
  { key: "decline", label: "見送りの返事あり" },
];
const tsMs = (v) => {
  if (!v) return 0;
  if (typeof v.toMillis === "function") return v.toMillis();
  if (v._ts) return Date.parse(v._ts) || 0;
  if (typeof v.seconds === "number") return v.seconds * 1000;
  const t = new Date(v).getTime();
  return Number.isFinite(t) ? t : 0;
};
const mailAddr = (s) => String(s || "").normalize("NFKC").trim().toLowerCase();
/** 案件のメールの印（キーの配列） */
export function mailFlagsOf(c) {
  if (!c || c.archived) return [];
  const out = [];
  const reply = tsMs(c.lastReplyAt);
  if (reply && reply > Math.max(tsMs(c.updatedAt), tsMs(c.statusChangedAt))) out.push("checkReply");
  if (c.mailBounce && c.mailBounce.to && mailAddr(c.mailBounce.to) === mailAddr(c.contactEmail)) out.push("mailBounced");
  if (c.replyFlag === "decline" && parseInt(c.status, 10) !== 4) out.push("decline");
  return out;
}
export const MAIL_FLAG_LABELS = Object.fromEntries(MAIL_FLAGS.map((f) => [f.key, f.label]));

// ===== CSV =====
export const NEXT_ACTION_CSV_HEADERS = ["分類", "次にやること", "担当", "後から担当を登録", "その理由", "案件番号", "法人名", "事業所名",
  "状態", "訪問日", "出荷日を過ぎている", "重複の候補", "メール"];

/** 絞り込んだ案件を CSV の行（配列の配列）にする。statusLabels は STATUS_LABELS */
export function nextActionCsvRows(cases, results, { statusLabels = {}, dups = new Map() } = {}) {
  return (cases || []).map((c) => {
    const r = results.get(c._id) || {};
    const late = assignedLateOf(c);
    const d = dups.get(c._id);
    return [r.label || "", r.todo || "",
      hasAssignee(c) ? (c.assignedUserName || c.assigneeName || c.assignedUserId || "") : "（未定）",
      late ? (late.at || "あり") : "", late ? late.reason : "",
      c.caseNumber || "", c.corpName || "", c.officeName || "",
      statusLabels[c.status] || String(c.status ?? ""), c.visitDate || "",
      r.pastShipDate ? "はい" : "", d ? d.map((n) => `#${n}`).join(" ") : "",
      mailFlagsOf(c).map((k) => MAIL_FLAG_LABELS[k]).join("・")];
  });
}

export function csvCell(v) {
  const s = String(v ?? "");
  return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}
export function toCsv(headers, rows) {
  return [headers, ...rows].map((r) => r.map(csvCell).join(",")).join("\r\n");
}
