// 「同じ法人の事業所をまとめて見積もる」（まとめて作る）の画面の中身を作る部品（2026-12-13 画面の改良 第4弾 U9b）
//
// 純粋関数だけ（DOM・Firestore を使わない。Node のテスト scripts/test-quote-group-create-model.mjs で確かめる）。
// 画面の動き（読み込み・Callable・フォーカス）は quote-group-create-ui.js。判定は quote-group-join-rules.js（サーバーの staffCreateQuoteGroup も同じ判定）。
//   ステップ: ① 法人 → ② 事業所を選ぶ → ③ 事業所ごとの台数・プラン → ④ 確認 → ⑤ 作成（結果）
//   金額はここでは決めない。④の合計は、画面に読み込んである料金の正本（estimate-pricing.js）で出した「目安」で、確定額は作成時にサーバーが計算する。
import { esc } from "./html-escape.js";
import { yen } from "./money-format.js";
import { MAX_GROUP_SIZE, groupSizeAfterCreate, pickLatest } from "./quote-group-join-rules.js";

export const CREATE_BUTTON_LABEL = "同じ法人の事業所をまとめて見積もる";
// まとめに入れる（U9a）の警告と同じ文（1か所で持つ）
export const GROUP_WARNING = "まとめると、申し込みは全事業所で1件の承諾書になります。どれか1件でも承諾書が通らないと、どの事業所も受注確定になりません。";
export const CORP_NAME_HINT = "法人名の書き方が違う案件は出ないことがあります（全角・半角など）。"; // 同じ法人を探すのは法人名の完全一致（そのままと、全角半角をそろえた形）のため。まとめに入れる（U9a）の画面も同じ文
export const CREATE_NOMAIL = "作るだけで、メールは送りません。送るのは合計見積書の画面からです。";
export const CREATE_SCOPE_HINT = "この画面では、カードリーダーは事業所が購入（0台）・伴走支援費なしの見積もりは作れません。必要な事業所は、選ばずに、その案件の「見積もりを作る」から1件ずつ作ってください。";
export const NEW_CASE_NOTE = "先に新規案件登録をしてください";
export const NEW_CASE_URL = "/cases.html";

export const STEPS = [
  { n: 1, label: "法人" },
  { n: 2, label: "事業所を選ぶ" },
  { n: 3, label: "台数・プラン" },
  { n: 4, label: "確認" },
  { n: 5, label: "作成" },
];
/** 見出し（画面の読み上げ用）。例「ステップ2 / 5：事業所を選ぶ」 */
export function stepHeading(n) {
  const s = STEPS.find((x) => x.n === n) || STEPS[0];
  return `ステップ${s.n} / ${STEPS.length}：${s.label}`;
}

export const PLAN_MAX = { houmon: 3, kyojyu: 2, other: 1 }; // プランごとの補助対象の最大台数（quote-admin.js の1件ずつ作る画面と同じ）
export const PLAN_OPTIONS = [
  ["houmon", "訪問・通所・短期滞在系（最大3台）"],
  ["kyojyu", "居住・入所系（最大2台）"],
  ["other", "その他（最大1台）"],
];
/** 台数の選択肢（0〜max台） */
export function qtyOptions(max, sel) {
  let o = "";
  for (let i = 0; i <= max; i++) o += `<option value="${i}"${Number(sel) === i ? " selected" : ""}>${i}台</option>`;
  return o;
}

const STATE_LABEL = { issued: "発行済み", accepted: "申し込み済み", superseded: "旧版", expired: "期限切れ" };

/**
 * ②の一覧の1行ぶんの表示データ。cands は同じ法人の他の案件（entry）、check は checkCreateCandidates の結果。
 * 基準の案件（base）は先頭に「この案件」として入る（いつも選ばれていて外せない）。
 */
export function selectRows(base, cands, check) {
  const byCase = new Map((check.results || []).map((r) => [r.caseId, r]));
  const rowOf = (c, extra) => {
    const latest = pickLatest(c);
    return {
      caseId: c.caseId, caseNumber: c.caseNumber || "", officeName: c.officeName || "（事業所名なし）",
      serviceType: c.serviceType || "",
      estNo: latest ? latest.estNo || "" : "", total: latest && latest.amounts ? latest.amounts.totalIncl : null,
      state: latest ? (STATE_LABEL[latest.status] || latest.status || "") : "見積もりなし",
      ...extra,
    };
  };
  const rows = [rowOf(base, { ok: true, isBase: true, member: false, reason: check.baseOk ? "この案件（外せません）" : check.baseReason })];
  for (const c of cands) {
    const r = byCase.get(c.caseId);
    if (!r) continue;
    rows.push(rowOf(c, { ok: !!r.ok, isBase: false, member: !!r.member, reason: r.reason || "" }));
  }
  return rows;
}

/**
 * 案件の無い事業所（同じ法人の offices のうち、案件が1件も無いもの）。薄く出して「先に新規案件登録を」と案内する。
 * offices … [{ id, officeName }]、withCase … 案件のある事業所のID（officeId）の集合
 */
export function missingOfficeRows(offices, withCase) {
  const have = withCase instanceof Set ? withCase : new Set(withCase || []);
  return (offices || []).filter((o) => o && o.id && !have.has(o.id)).map((o) => ({ officeId: o.id, officeName: o.officeName || "（事業所名なし）" }))
    .sort((a, b) => a.officeName.localeCompare(b.officeName, "ja"));
}

/**
 * ②の選択の確かめ。selectedIds は基準を含む今回作る案件。
 * @returns {{ok:boolean, message:string, size:number}}  size … 作ったあとのまとめの事業所数
 */
export function validateSelection({ base, members = [], selectedIds = [] } = {}) {
  const ids = [...new Set([base.caseId, ...selectedIds])];
  const size = groupSizeAfterCreate({ base, members, entryIds: ids });
  if (ids.length < 2) return { ok: false, message: "まとめるには、もう1つ以上の事業所を選んでください", size };
  if (size > MAX_GROUP_SIZE) return { ok: false, message: `1つのまとめに入れられるのは${MAX_GROUP_SIZE}事業所までです（いまのまとめを含めて${size}事業所になります）`, size };
  return { ok: true, message: "", size };
}

/** ③の入力の既定（案件の事業種別から。planDefault は quote-admin.js の createPlanDefault） */
export function defaultEntry(row, planDefault) {
  const svc = (row.serviceType || "").trim();
  const d = typeof planDefault === "function" ? planDefault(svc) : { plan: "houmon" };
  return { caseId: row.caseId, serviceType: svc, plan: d.plan, btQty: 1, btExtra: 0, usbQty: 0, usbExtra: 0, usbConnector: "", note: "" };
}

/** ③の1事業所ぶんの入力の確かめ（サーバーの buildStaffQuoteInput と同じ条件の手前の確認）。問題が無ければ "" */
export function validateEntry(e) {
  if (!(typeof e.serviceType === "string" && e.serviceType.trim())) return "事業種別を選んでください（プランの区分が決まります）";
  if (!PLAN_MAX[e.plan]) return "プランを選んでください";
  const bt = Number(e.btQty) || 0, usb = Number(e.usbQty) || 0;
  if (bt + usb < 1) return "補助対象のカードリーダーを1台以上にしてください";
  if (bt + usb > PLAN_MAX[e.plan]) return `このプランの補助対象は最大${PLAN_MAX[e.plan]}台です`;
  return "";
}

/** 作成の Callable に渡す entries（0台・伴走支援費なしの項目は持たせない） */
export function entriesPayload(entries) {
  return entries.map((e) => ({
    caseId: e.caseId, plan: e.plan, btQty: Number(e.btQty) || 0, usbQty: Number(e.usbQty) || 0,
    btExtra: Number(e.btExtra) || 0, usbExtra: Number(e.usbExtra) || 0,
    usbConnector: e.usbConnector === "A" || e.usbConnector === "C" ? e.usbConnector : null,
    note: String(e.note || "").trim(),
  }));
}

/** 台数の表示「BT 2（追加1）・USB 1」 */
export function qtyText(e) {
  const part = (name, q, x) => ((Number(q) || 0) + (Number(x) || 0) > 0 ? `${name} ${Number(q) || 0}${Number(x) > 0 ? `（追加${Number(x)}）` : ""}` : "");
  return [part("BT", e.btQty, e.btExtra), part("USB", e.usbQty, e.usbExtra)].filter(Boolean).join("・") || "—";
}

/**
 * ④の確認の表。calcFn(plan, input) は料金の正本の calcFromInput（画面に読み込んである window.EstimatePricing）。使えなければ金額は「—」。
 * @returns {{rows:{caseId,label,planLabel,qty,total,replaces}[], grand:number|null}}
 */
export function confirmModel(entries, labelOf, calcFn, existingOf) {
  let grand = 0, unknown = false;
  const rows = entries.map((e) => {
    let total = null;
    try {
      const ci = typeof calcFn === "function" ? calcFn(e.plan, { btQty: e.btQty, usbQty: e.usbQty, btExtra: e.btExtra, usbExtra: e.usbExtra }) : null;
      if (ci && ci.ok) total = ci.calc.totalIncl;
    } catch (_) { total = null; }
    if (total == null) unknown = true; else grand += total;
    const prev = typeof existingOf === "function" ? existingOf(e.caseId) : null;
    return {
      caseId: e.caseId, label: labelOf(e.caseId), planLabel: (PLAN_OPTIONS.find((p) => p[0] === e.plan) || ["", e.plan])[1].replace(/（最大.*$/, ""),
      qty: qtyText(e), total,
      replaces: prev ? `${prev.estNo || "見積もり"}（v${prev.version}）は旧版になります` : "",
    };
  });
  return { rows, grand: unknown ? null : grand };
}

// ---- 画面の HTML ----
export function stepperHtml(step) {
  return `<ol class="qgc-steps" aria-label="進み具合">${STEPS.map((s) => `<li class="${s.n === step ? "on" : s.n < step ? "done" : ""}"${s.n === step ? ' aria-current="step"' : ""}><span class="qgc-n">${s.n}</span>${esc(s.label)}</li>`).join("")}</ol>`;
}

export function step1Html({ corpName, baseLabel }) {
  return `
    <p class="qgj-note">法人: <b>${esc(corpName)}</b><br>この案件: ${esc(baseLabel)}</p>
    <p class="qgj-note">この法人の事業所の見積もりを、1つの「まとめ見積もり」として一度に作ります。法人は、いま開いている案件の法人に決まっています。</p>
    <p class="qgj-warn" role="note"><i class="ti ti-alert-triangle" aria-hidden="true"></i> ${esc(GROUP_WARNING)}</p>
    <p class="qgj-note">${esc(CREATE_NOMAIL)}</p>
    <p class="qgj-note">${esc(CREATE_SCOPE_HINT)}</p>`;
}

/** ②。rows は selectRows の結果、missing は missingOfficeRows の結果、checked は選択中の案件ID（基準を含む） */
export function step2Html({ rows, missing, checked, baseReason }) {
  const set = new Set(checked);
  const list = rows.map((r, i) => {
    const id = `qgcRow${i}`;
    const disabled = !r.ok || r.isBase;
    const note = r.isBase ? `<span class="qgj-badge ok">${esc(r.reason)}</span>` : r.member ? `<span class="qgj-badge ok">${esc(r.reason)}</span>` : (r.reason ? `<span class="qgj-reason">${esc(r.reason)}</span>` : "");
    return `<li class="qgj-row${!r.ok ? " off" : ""}">
      <label for="${id}"><input type="checkbox" id="${id}" data-case="${esc(r.caseId)}" ${set.has(r.caseId) ? "checked" : ""} ${disabled ? "disabled" : ""}>
        <span class="qgj-main"><b>#${esc(r.caseNumber)}　${esc(r.officeName)}</b>
          <span class="qgj-sub">${esc(r.serviceType || "事業種別なし")}　${esc(r.estNo || "見積もりなし")}${r.total == null ? "" : `　合計 ${esc(yen(r.total))}（税込）`}　${esc(r.state)}</span></span></label>${note}</li>`;
  }).join("");
  const miss = (missing || []).map((m) => `<li class="qgj-row off"><span class="qgj-main"><b>${esc(m.officeName)}</b>
      <span class="qgj-sub">この法人の事業所ですが、案件がありません。${esc(NEW_CASE_NOTE)}。</span></span>
      <a class="qgc-link" href="${esc(NEW_CASE_URL)}" target="_blank" rel="noopener">案件一覧で新規案件登録を開く</a></li>`).join("");
  return `
    ${baseReason ? `<p class="qgj-err" role="alert">${esc(baseReason)}</p>` : ""}
    <p class="qgj-note">いっしょに見積もる事業所を選んでください（全部で${MAX_GROUP_SIZE}事業所まで）。新しい見積もりを作れるのは、申し込み済みでない案件だけです。</p>
    <p class="qgj-note">${esc(CORP_NAME_HINT)}</p>
    <ul class="qgj-list" id="qgcList">${list}${miss}</ul>
    <p class="qgj-note" id="qgcCount" aria-live="polite"></p>`;
}

/** ③の1事業所ぶんの欄。svcOptions は事業種別の <option> の HTML（空のときだけ使う）、err は確かめの結果 */
export function entryBlockHtml({ i, label, entry, needSvc, svcOptions, err, planHint, svcMsg }) {
  const f = (name) => `data-i="${i}" data-f="${name}"`;
  const sel = (k) => (k === entry.plan ? " selected" : "");
  return `
    <fieldset class="qgc-blk" id="qgcBlk${i}">
      <legend>${esc(label)}</legend>
      ${needSvc ? `<div class="qgc-svc"><label class="qgc-lb" for="qgcSvc${i}">事業種別を選んでください（プランの区分が決まります）</label>
        <select id="qgcSvc${i}" class="qgc-in" ${f("svc")} required>${svcOptions}</select>
        <p class="qgj-sub" id="qgcSvcMsg${i}">${esc(svcMsg || "選ぶと、この案件の「事業種別」に保存されます。")}</p></div>` : ""}
      <div class="qgc-grid">
        <div><label class="qgc-lb" for="qgcPlan${i}">プラン</label>
          <select id="qgcPlan${i}" class="qgc-in" ${f("plan")}>${PLAN_OPTIONS.map(([k, t]) => `<option value="${k}"${sel(k)}>${esc(t)}</option>`).join("")}</select></div>
        <div><label class="qgc-lb" for="qgcConn${i}">USBの口の形</label>
          <select id="qgcConn${i}" class="qgc-in" ${f("usbConnector")}>
            <option value=""${entry.usbConnector ? "" : " selected"}>未定（Type-A で手配）</option>
            <option value="A"${entry.usbConnector === "A" ? " selected" : ""}>Type-A（四角い口）</option>
            <option value="C"${entry.usbConnector === "C" ? " selected" : ""}>Type-C（小さい楕円）</option></select></div>
        <div><label class="qgc-lb" for="qgcBt${i}">CIR415A（Bluetooth）補助対象</label>
          <select id="qgcBt${i}" class="qgc-in" ${f("btQty")}>${qtyOptions(3, entry.btQty)}</select></div>
        <div><label class="qgc-lb" for="qgcBtx${i}">同・追加（自己負担）</label>
          <select id="qgcBtx${i}" class="qgc-in" ${f("btExtra")}>${qtyOptions(10, entry.btExtra)}</select></div>
        <div><label class="qgc-lb" for="qgcUsb${i}">CIR315A（USB）補助対象</label>
          <select id="qgcUsb${i}" class="qgc-in" ${f("usbQty")}>${qtyOptions(3, entry.usbQty)}</select></div>
        <div><label class="qgc-lb" for="qgcUsbx${i}">同・追加（自己負担）</label>
          <select id="qgcUsbx${i}" class="qgc-in" ${f("usbExtra")}>${qtyOptions(10, entry.usbExtra)}</select></div>
      </div>
      <p class="qgj-sub" id="qgcHint${i}">${esc(planHint || "")}</p>
      <div><label class="qgc-lb" for="qgcNote${i}">メモ（任意）</label>
        <input id="qgcNote${i}" class="qgc-in" ${f("note")} maxlength="500" value="${esc(entry.note)}" placeholder="例: 〇月〇日 電話でのご相談を受けて作成"></div>
      <p class="qgj-err" id="qgcErr${i}" role="alert"${err ? "" : " hidden"}>${esc(err || "")}</p>
    </fieldset>`;
}

export function step3Html({ blocks }) {
  return `
    <p class="qgj-note">事業所ごとに、プランと台数を決めてください。金額はこの画面では確定せず、作るときにサーバーで計算します。</p>
    <p class="qgj-note">${esc(CREATE_SCOPE_HINT)}</p>
    ${blocks.join("")}`;
}

export function step4Html({ model, corpName }) {
  const yenOr = (n) => (n == null ? "—" : yen(n));
  return `
    <p class="qgj-note">法人: <b>${esc(corpName)}</b>　${esc(model.rows.length)}事業所を、1つのまとめ見積もりとして作ります。</p>
    <table class="qgc-table"><thead><tr><th scope="col">事業所</th><th scope="col">プラン</th><th scope="col">台数</th><th scope="col" class="r">合計（税込）</th></tr></thead>
      <tbody>${model.rows.map((r) => `<tr><td>${esc(r.label)}${r.replaces ? `<br><span class="qgj-sub">${esc(r.replaces)}</span>` : ""}</td><td>${esc(r.planLabel)}</td><td>${esc(r.qty)}</td><td class="r">${esc(yenOr(r.total))}</td></tr>`).join("")}</tbody>
      <tfoot><tr><th scope="row" colspan="3">合計</th><td class="r"><b>${esc(yenOr(model.grand))}</b></td></tr></tfoot></table>
    <p class="qgj-sub">${model.grand == null ? "金額は作るときにサーバーで計算します。" : "金額は目安です。確定額は作るときにサーバーで計算します（同じ料金表です）。"}</p>
    <p class="qgj-warn" role="note"><i class="ti ti-alert-triangle" aria-hidden="true"></i> ${esc(GROUP_WARNING)}</p>
    <p class="qgj-note">${esc(CREATE_NOMAIL)}</p>
    <p class="qgj-err" id="qgcError" role="alert" hidden></p>`;
}

/** ⑤の本文（作ったあと）。groupId は URL に入れる前に符号化する */
export function doneHtml({ groupId, baseCaseId, quotes, labelOf }) {
  const q = `group=${encodeURIComponent(groupId)}${baseCaseId ? `&case=${encodeURIComponent(baseCaseId)}` : ""}`;
  return `
    <p class="qgj-ok" role="status"><i class="ti ti-circle-check" aria-hidden="true"></i> ${esc(quotes.length)}事業所の見積もりを、1つのまとめ見積もりとして作りました。メールは送っていません。</p>
    <ul class="qgj-list">${quotes.map((x) => `<li class="qgj-row"><span class="qgj-main"><b>${esc(labelOf(x.caseId))}</b><span class="qgj-sub">${esc(x.estNo)}（v${esc(x.version)}）　合計 ${esc(yen(x.totalIncl))}（税込）</span></span></li>`).join("")}</ul>
    <p class="qgj-note">送るときは、合計見積書の画面の「まとめて事業所へ送付」から行います。</p>
    <p><a class="qgj-btn primary" id="qgcDoc" href="/quote-group-print.html?${q}" target="_blank" rel="noopener" style="text-decoration:none;display:inline-block">合計見積書を開く</a></p>`;
}
