// 事業所の編集・統合の判定（純粋関数のみ。DOM・Firestore に触れない・import なし）。
// 設計: docs/顧客情報の修正メニュー_設計_20261024.md §7（2026-10-24 確定）。
// 正本はこのファイル。functions/office-merge.mjs はバイト単位で同じコピー（scripts/check-shared-sync.sh で照合）。
// 画面（offices.js・練習モードの代役）と Functions（updateOffice / mergeOffices / unmergeOffice・findActiveCase・見積もり作成）が同じ判定を使う。
// テスト: node scripts/test-office-merge.mjs

// 編集・統合で書き換えてよい項目（これ以外は invalid-argument）
export const EDITABLE_FIELDS = ["officeName", "corpName", "address", "phone", "postalCode"];
const MAX_LEN = 200;
const MAX_HOPS = 5; // mergedInto をたどる上限（循環・長い鎖で止まらないように）

// 事業所名の比較用。空白（全角含む）・括弧・中黒を除き、NFKC で全角半角をそろえ、小文字にする。
// 「（株）タダカヨ 訪問介護」と「(株)タダカヨ訪問介護」を同じとみなすため。
export function normName(s) {
  return String(s == null ? "" : s)
    .normalize("NFKC")
    .replace(/[\s　（）()「」【】『』・･·]/g, "")
    .toLowerCase();
}
// 電話番号の比較用（数字だけ）
export function normPhone(s) {
  return String(s == null ? "" : s).normalize("NFKC").replace(/\D/g, "");
}
// 住所の比較用（NFKC・空白を除く）
export function normAddr(s) {
  return String(s == null ? "" : s).normalize("NFKC").replace(/[\s　]/g, "");
}

const isObj = (v) => v != null && typeof v === "object" && !Array.isArray(v);
const str = (v) => (v == null ? "" : String(v)).trim();

// updateOffice の patch を検証し、きれいにした patch を返す。
// 入れてよいのは EDITABLE_FIELDS だけ・文字列だけ・前後空白を除く・各200字まで・事業所名は空にできない。
export function validatePatch(patch) {
  if (!isObj(patch)) return { ok: false, error: "変更内容の形が正しくありません" };
  const keys = Object.keys(patch);
  if (!keys.length) return { ok: false, error: "変更する項目がありません" };
  const out = {};
  for (const k of keys) {
    if (!EDITABLE_FIELDS.includes(k)) return { ok: false, error: `この項目は変更できません: ${k}` };
    const v = patch[k];
    if (typeof v !== "string") return { ok: false, error: `${k} は文字で入れてください` };
    const t = v.trim();
    if (t.length > MAX_LEN) return { ok: false, error: `${k} は${MAX_LEN}字以内で入れてください` };
    out[k] = t;
  }
  if ("officeName" in out && !out.officeName) return { ok: false, error: "事業所名は空にできません" };
  return { ok: true, patch: out };
}

// 統合で残す側の値を決める。keep[項目] が "from" なら消える側、それ以外（省略含む）は残す側。
// 選んだ側が空で反対側に値があれば、値のある方を使う（片方だけ値があれば自動で残す）。
export function resolveKeep(from, to, keep) {
  const f = from || {}, t = to || {}, k = keep || {};
  const out = {};
  for (const key of EDITABLE_FIELDS) {
    const a = str(f[key]), b = str(t[key]);
    const pick = k[key] === "from" ? a : b;
    const other = k[key] === "from" ? b : a;
    out[key] = pick || other || "";
  }
  return out;
}

// 残す側の aliases（旧名）を組み立てる。to の aliases → from の aliases → to の事業所名 → from の事業所名 の順に
// 足し、最終の事業所名と空を除き、normName で重複を除く（最初に出た表記を残す）。
export function buildAliases(to, from, finalOfficeName) {
  const t = to || {}, f = from || {};
  const list = [
    ...(Array.isArray(t.aliases) ? t.aliases : []),
    ...(Array.isArray(f.aliases) ? f.aliases : []),
    t.officeName, f.officeName,
  ];
  const finalKey = normName(finalOfficeName);
  const seen = new Set(), out = [];
  for (const v of list) {
    const s = str(v);
    const key = normName(s);
    if (!key || key === finalKey || seen.has(key)) continue;
    seen.add(key);
    out.push(s);
  }
  return out;
}

// 統合してよいか。from（消える側）・to（残す側）は doc の中身（無ければ null/undefined）。
// from が同じ to へ統合中（mergeStatus:"running"）なら resume:true（続きから再開）。
export function checkMerge(from, to, fromId, toId) {
  if (!fromId || !toId || typeof fromId !== "string" || typeof toId !== "string") {
    return { ok: false, code: "invalid-argument", error: "統合する2つの事業所を指定してください" };
  }
  if (fromId === toId) return { ok: false, code: "invalid-argument", error: "同じ事業所どうしは統合できません" };
  if (!from || !to) return { ok: false, code: "not-found", error: "事業所が見つかりません（削除された可能性があります）" };
  if (to.mergedInto) return { ok: false, code: "failed-precondition", error: "残す側の事業所はすでにほかの事業所に統合されています" };
  if (from.mergedInto) {
    if (from.mergedInto !== toId) return { ok: false, code: "failed-precondition", error: "この事業所はすでに別の事業所に統合されています" };
    if (from.mergeStatus === "running") return { ok: true, resume: true };
    return { ok: false, code: "failed-precondition", error: "この事業所はすでにこの事業所に統合済みです" };
  }
  return { ok: true, resume: false };
}

// mergedInto をたどって、いま残っている事業所の ID を返す（最大5段）。
// 循環・行き先の事業所が無いときは、その手前で止まる。getById は id → doc の中身|undefined（同期）。
export function resolveMergedId(id, getById) {
  if (!id) return id;
  let cur = id;
  const seen = new Set([cur]);
  let d = getById(cur);
  for (let i = 0; i < MAX_HOPS; i++) {
    const next = d && d.mergedInto;
    if (!next || seen.has(next)) return cur;
    const nd = getById(next);
    if (!nd) return cur;
    seen.add(next);
    cur = next; d = nd;
  }
  return cur;
}
// 非同期版（Functions で offices を1件ずつ読むとき）。getByIdAsync は id → Promise<doc|undefined>
export async function resolveMergedIdAsync(id, getByIdAsync) {
  if (!id) return id;
  let cur = id;
  const seen = new Set([cur]);
  let d = await getByIdAsync(cur);
  for (let i = 0; i < MAX_HOPS; i++) {
    const next = d && d.mergedInto;
    if (!next || seen.has(next)) return cur;
    const nd = await getByIdAsync(next);
    if (!nd) return cur;
    seen.add(next);
    cur = next; d = nd;
  }
  return cur;
}

// 問い合わせの事業所名 name が、案件（事業所名の写し caseOfficeName）とその事業所 office に一致するか。
// 完全一致は従来どおり必ず true（findActiveCase の挙動を変えない）。加えて normName で
// 案件の写し・事業所の現在名・aliases（旧名・統合で消えた側の名前）のどれかと同じなら true。
export function nameMatchesOffice(name, caseOfficeName, office) {
  if ((name || "") === (caseOfficeName || "")) return true;
  const n = normName(name);
  if (!n) return false;
  if (n === normName(caseOfficeName)) return true;
  const o = office || {};
  if (n === normName(o.officeName)) return true;
  return (Array.isArray(o.aliases) ? o.aliases : []).some((a) => normName(a) === n);
}

// 取り消しで戻してよい ID（いまも officeId が残す側のものだけ。統合後に別へ動かしたものは触らない）。
// currentOfficeIdById は Map・関数（id → officeId）・普通のオブジェクトのどれでもよい。
export function pickRestorable(ids, currentOfficeIdById, toId) {
  const m = currentOfficeIdById;
  const get = typeof m === "function" ? m
    : m instanceof Map ? (id) => m.get(id)
      : (id) => (m && Object.prototype.hasOwnProperty.call(m, id) ? m[id] : undefined);
  return (Array.isArray(ids) ? ids : []).filter((id) => toId && get(id) === toId);
}

// 統合で残す側（to）に書いた値（mergeWrote）と比べる項目。住所は見積書の宛名が読む3つの分割も含める
export const TO_RESTORE_FIELDS = [...EDITABLE_FIELDS, "prefecture", "city", "addressDetail"];

// 統合の取り消しで、残す側（to）の値を統合前（mergeToBefore）に戻してよいか。
// 統合のあとに to が編集されていない（いまの値が統合で書いた値 wrote のまま）ときだけ true。
// 編集されていたら戻さない（人が直した値を取り消しで消さないため）。wrote が無い（古い統合）ときも false。
export function canRestoreTo(currentTo, wrote) {
  if (!currentTo || !isObj(wrote)) return false;
  return TO_RESTORE_FIELDS.every((f) => str(currentTo[f]) === str(wrote[f]));
}

// 重複の理由（同じ名前・同じ電話・同じ住所）。電話は9桁以上のときだけ比べる。
function dupReasons(a, b) {
  const r = [];
  const na = normName(a.officeName);
  if (na && na === normName(b.officeName)) r.push("name");
  const pa = normPhone(a.phone);
  if (pa.length >= 9 && pa === normPhone(b.phone)) r.push("phone");
  const aa = normAddr(a.address);
  if (aa && aa === normAddr(b.address)) r.push("address");
  return r;
}

// 統合の相手の候補。offices は [{ id, ...doc }]。自分自身と統合済み（mergedInto あり）は除く。
// 戻り値 [{ id, reasons }]（理由の多い順。同数は元の並び）
export function dupCandidates(office, offices) {
  if (!office) return [];
  const out = [];
  for (const o of offices || []) {
    if (!o || o.id === office.id || o.mergedInto) continue;
    const reasons = dupReasons(office, o);
    if (reasons.length) out.push({ id: o.id, reasons });
  }
  return out
    .map((x, i) => ({ x, i }))
    .sort((p, q) => q.x.reasons.length - p.x.reasons.length || p.i - q.i)
    .map((p) => p.x);
}

// 重複の候補の組の数（統合済みを除き、どれかの理由でつながる事業所を1組とする。2件以上の組だけ数える）
export function dupGroupCount(offices) {
  const list = (offices || []).filter((o) => o && !o.mergedInto);
  const parent = list.map((_, i) => i);
  const find = (i) => { while (parent[i] !== i) { parent[i] = parent[parent[i]]; i = parent[i]; } return i; };
  const union = (a, b) => { const ra = find(a), rb = find(b); if (ra !== rb) parent[ra] = rb; };
  // 正規化した値ごとに束ねる（全組み合わせを比べない）
  const byKey = new Map();
  list.forEach((o, i) => {
    const keys = [];
    const n = normName(o.officeName); if (n) keys.push("n:" + n);
    const p = normPhone(o.phone); if (p.length >= 9) keys.push("p:" + p);
    const a = normAddr(o.address); if (a) keys.push("a:" + a);
    for (const k of keys) {
      if (byKey.has(k)) union(i, byKey.get(k)); else byKey.set(k, i);
    }
  });
  const size = new Map();
  list.forEach((_, i) => { const r = find(i); size.set(r, (size.get(r) || 0) + 1); });
  let groups = 0;
  for (const s of size.values()) if (s >= 2) groups++;
  return groups;
}

// ===== 事業所を直したとき、まだ出していない出荷の届け先をどうするか（2026-12-12 CRM改良 2-2d・ズレ N6・決定26・27） =====
// 出荷の届け先は、申し込みのときの届け先の写し（functions/accept-flow.js shipmentFieldsFromAccept）。
// 住所の比べ方は normAddr に加えてハイフンの仲間（‐ ‑ ‒ – — ― − ー）を「-」にそろえる
// （normAddr は重複の候補探しにも使うので変えない。倉庫の一覧 warehouse-sheet.js と同じ考え方）。
const normAddrShip = (v) => normAddr(v).replace(/[\u2010-\u2015\u2212\u30fc\uff70-]/g, "-");
// 事業所の項目 → 出荷の項目。group が同じ項目（郵便番号と住所）は1組で扱う
const SHIP_SYNC_FIELDS = [
  { office: "officeName", ship: "officeName", label: "事業所名", norm: normName },
  { office: "corpName", ship: "company", label: "法人名", norm: normName },
  { office: "postalCode", ship: "postal", label: "郵便番号", norm: normPhone, group: "addr" }, // 数字だけで比べる
  { office: "address", ship: "address", label: "住所", norm: normAddrShip, group: "addr" },
  { office: "phone", ship: "phone", label: "電話", norm: normPhone },
];
// 請求書・領収証を送った（発行した）印。書類は出荷の届け先から描き直すので、印のある出荷は自動で直さない
const SHIP_ISSUED_MARKS = ["invoiceMailedAt", "receiptMailedAt", "receiptIssuedAt"];
// before / after は事業所の直す前・直したあとの値、ship は出荷（status・届け先の5項目・書類の印）。
// 直すのは「出荷の値が直す前の事業所の値と同じ（＝写し）」で「事業所の値が変わった」項目だけ。
//   ・出荷の値が事業所と違う項目（申し込みで別の届け先を入れた）は触らない
//   ・郵便番号と住所は1組: どちらかが事業所と違う出荷は、両方とも触らない（ちぐはぐな宛名を作らない）
//   ・出荷の空の項目は埋めない。事業所で空にした項目は出荷から消さない
//   ・書き方だけの直し（そろえると同じ）は直さない
// 戻り値 { action, why, patch, changes:[{label, from, to}] }
//   update … 下書き（draft）で書類の印が無い: patch を書く（決定27: 宛名も同じ扱い）
//   notify … 書かずに知らせる。why = "requested"（依頼済み。倉庫が直す前の出荷指示で準備している・決定26）
//            ／ "issued"（下書きだが請求書・領収証を送った。発行した書類の宛名は変えない・10/24 の決まり）
//   none   … 直す項目が無い・発送済み以降・取り消し（状態の無い古い出荷は発送済みとみなす）
export function shipmentSyncPlan(before, after, ship) {
  const b = isObj(before) ? before : {}, a = isObj(after) ? after : {}, s = isObj(ship) ? ship : {};
  const none = { action: "none", why: "", patch: {}, changes: [] };
  const rows = SHIP_SYNC_FIELDS.map((f) => {
    const oldV = str(b[f.office]), newV = str(a[f.office]), cur = str(s[f.ship]);
    const copy = !!cur && !!oldV && f.norm(cur) === f.norm(oldV);
    return { f, oldV, newV, cur, copy, change: copy && !!newV && f.norm(oldV) !== f.norm(newV) };
  });
  // 組の中に「値があるのに写しでない」項目があれば、その組は丸ごと触らない
  const brokenGroups = new Set(rows.filter((r) => r.f.group && r.cur && !r.copy).map((r) => r.f.group));
  const patch = {}, changes = [];
  for (const r of rows) {
    if (!r.change || (r.f.group && brokenGroups.has(r.f.group))) continue;
    patch[r.f.ship] = r.newV;
    changes.push({ label: r.f.label, from: r.cur, to: r.newV });
  }
  if (!changes.length) return none;
  const st = str(s.status) || "shipped";
  if (st === "requested") return { action: "notify", why: "requested", patch, changes };
  if (st !== "draft") return none;
  if (SHIP_ISSUED_MARKS.some((k) => s[k])) return { action: "notify", why: "issued", patch, changes };
  return { action: "update", why: "", patch, changes };
}
// shipmentSyncPlan の結果を案件の対応記録の文面にする（本物の updateOffice と練習モードの代役で同じ文面にするため）。
// so は出荷番号、who は実行した人の名前。plan.action が none のときは null
export function shipmentSyncActivity(so, plan, who) {
  if (!plan || (plan.action !== "update" && plan.action !== "notify")) return null;
  const no = str(so) || "（番号なし）", by = str(who) || "（不明）";
  const labels = plan.changes.map((c) => c.label).join("・");
  const lines = plan.changes.map((c) => `・${c.label}: ${c.from} → ${c.to}`).join("\n");
  if (plan.action === "update") {
    return {
      subject: `出荷 ${no} の届け先を直しました（事業所の変更に合わせて）`,
      body: `事業所画面で事業所の${labels}を直したので、まだ出荷を依頼していないこの出荷の届け先も同じ値に直しました（実行者: ${by}）。\n${lines}`,
    };
  }
  if (plan.why === "issued") {
    return {
      subject: `⚠ 出荷 ${no} の届け先は直す前のままです（請求書・領収証を送付済み）`,
      body: `事業所画面で事業所の${labels}を直しましたが、この出荷は請求書・領収証を送ったあとなので、届け先（書類の宛名）を自動では直していません。\n`
        + `届け先を直すときは、出荷・請求の「送付先・数量を直す」で直し、書類を送り直すかどうかも確かめてください（実行者: ${by}）。\n${lines}`,
    };
  }
  return {
    subject: `⚠ 出荷 ${no} の届け先は直す前のままです（出荷を依頼済み）`,
    body: `事業所画面で事業所の${labels}を直しましたが、この出荷は出荷を依頼済みのため、届け先を自動では直していません（倉庫が直す前の内容で準備しているおそれがあります）。\n`
      + `届け先を直すときは、出荷・請求の「送付先・数量を直す」で直してから、出荷指示を再送してください（実行者: ${by}）。\n${lines}`,
  };
}
// 対応記録の文書 ID を決まった形にする（途中で落ちて呼び直したとき、同じ知らせを二重に残さないため）。
// shipId は出荷の文書 ID、stamp は直す前の事業所の updatedAt（同じ編集の呼び直しなら同じ・別の編集なら違う）
export function shipmentSyncActivityId(shipId, plan, stamp) {
  const key = JSON.stringify([str(shipId), str(stamp), plan && plan.action, plan && plan.why, plan ? plan.changes : []]);
  let h = 5381;
  for (let i = 0; i < key.length; i++) h = ((h * 33) ^ key.charCodeAt(i)) >>> 0;
  return `shipsync_${str(shipId).replace(/[^A-Za-z0-9_-]/g, "_")}_${h.toString(36)}`;
}
