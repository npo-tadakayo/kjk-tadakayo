import { esc as escAttr, esc as escHtml } from "./html-escape.js"; // HTML の文字の置き換えの正本（2026-12-13 CRM改良 2-7・M7）
import { initializeApp } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-app.js";
import { gateRole } from "/js/role.js";
import { getAuth, onAuthStateChanged, signOut } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-auth.js";
import { getFirestore, doc, getDoc, setDoc, getDocs, collection, serverTimestamp } from "/js/fs.js";
import { getFunctions, httpsCallable } from "/js/fn.js";
// 練習用データの初期化だけは、練習モード中でも本物の Functions を呼ぶ（練習DBにしか書かない関数のため）
import { httpsCallable as realCallable } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-functions.js";
import { DEFAULT_INVOICE_MAIL_SUBJECT, DEFAULT_INVOICE_MAIL_BODY } from "/js/invoice-doc.js";
import { REFERRAL_DEFAULTS } from "/js/constants.js";
import { dailyPreviewBlocks } from "/js/screen-rules.js";
import { validateReplyWaitDays, resolveReplyWaitConfig } from "/js/reply-wait.js"; // 返事待ちの日数（2026-12-13 U10）
import { PREFECTURES } from "/js/area.js";
import { triageMapForSave, missingTriageKeys, fillEmptyTriage, triageKeyLabel, TRIAGE_UNKNOWN_KEY } from "/js/triage-rules.js";
import { triageCandidates, triageRowHtml, triagePickerHtml, triageDraftFrom, triageEmailsFor } from "/js/triage-ui.js"; // 振り分け担当（2026-12-14 第1段）

// 経理報告の既定値（未設定のときの初期表示）
const DEFAULT_ACCOUNTING_EMAIL = "hidetoshi-tanaka@tadakayo.jp";
const DEFAULT_ACCOUNTING_NAME = "田中";

const app = initializeApp(firebaseConfig);
const auth = getAuth(app);
const db = getFirestore(app);
const functions = getFunctions(app, "asia-northeast1");

function $(id){ return document.getElementById(id); }
function toast(m){const t=$("toast");t.textContent=m;t.style.display="block";clearTimeout(t._t);t._t=setTimeout(()=>t.style.display="none",2500);}

// サイドメニューは sidebar.js（SSOT・非module）が #nav に描画する。ここでは扱わない。

function addSenderRow(d){
  const wrap=document.createElement("div");
  wrap.className="sender-row";
  wrap.style.cssText="border:1px solid var(--color-line);border-radius:8px;padding:10px 12px;margin-bottom:8px";
  wrap.innerHTML=`
    <div style="display:flex;gap:8px;align-items:flex-end">
      <div class="form-group" style="flex:1;margin:0"><label class="form-label">差出人名</label><input class="form-control s-name" type="text" value="${escAttr(d.name)}" placeholder="NPO法人タダカヨ 介護情報基盤伴走支援事業"></div>
      <button class="btn btn-danger s-del" type="button" style="font-size:12px;padding:6px 10px"><i class="ti ti-trash" aria-hidden="true"></i></button>
    </div>
    <div class="form-row" style="margin-top:8px">
      <div class="form-group" style="margin:0"><label class="form-label">郵便番号</label><input class="form-control s-postal" type="text" value="${escAttr(d.postal)}" placeholder="000-0000"></div>
      <div class="form-group" style="margin:0"><label class="form-label">電話番号</label><input class="form-control s-phone" type="text" value="${escAttr(d.phone)}"></div>
    </div>
    <div class="form-group" style="margin:8px 0 0"><label class="form-label">住所</label><input class="form-control s-address" type="text" value="${escAttr(d.address)}"></div>`;
  wrap.querySelector(".s-del").addEventListener("click",()=>wrap.remove());
  $("sendersList").appendChild(wrap);
}
function renderSenders(list){ $("sendersList").innerHTML=""; (list.length?list:[{}]).forEach(addSenderRow); }
function collectSenders(){
  return Array.from(document.querySelectorAll("#sendersList .sender-row")).map(r=>({
    name:r.querySelector(".s-name").value.trim(),
    postal:r.querySelector(".s-postal").value.trim(),
    phone:r.querySelector(".s-phone").value.trim(),
    address:r.querySelector(".s-address").value.trim(),
  })).filter(s=>s.name||s.address||s.postal||s.phone);
}

// 印影画像（発注書の角印）。data URI を appConfig/settings.poSealImage に保存
let poSealImage = "";
function updateSealPreview(){
  const pv = $("poSealPreview");
  if (poSealImage){ $("poSealImg").src = poSealImage; pv.style.display = "flex"; }
  else { pv.style.display = "none"; }
}
// アップロード画像を「黒背景→透過＋縮小」してdata URI化（Pillowのalpha=最大チャンネル方式をcanvasで再現）
function processSealImage(file){
  return new Promise((resolve, reject)=>{
    const img = new Image();
    img.onload = ()=>{
      const max = 200;
      const sc = Math.min(1, max / Math.max(img.width, img.height));
      const w = Math.max(1, Math.round(img.width * sc));
      const h = Math.max(1, Math.round(img.height * sc));
      const cv = document.createElement("canvas"); cv.width = w; cv.height = h;
      const ctx = cv.getContext("2d"); ctx.drawImage(img, 0, 0, w, h);
      const d = ctx.getImageData(0, 0, w, h); const p = d.data;
      for (let i=0; i<p.length; i+=4){ p[i+3] = Math.max(p[i], p[i+1], p[i+2]); } // alpha=max(R,G,B)
      ctx.putImageData(d, 0, 0);
      resolve(cv.toDataURL("image/png"));
    };
    img.onerror = reject;
    const fr = new FileReader();
    fr.onload = ()=>{ img.src = fr.result; };
    fr.onerror = reject;
    fr.readAsDataURL(file);
  });
}

const DEFAULT_PO_MAIL_BODY = `{{仕入先名}}
{{担当者}}

平素より大変お世話になっております。NPO法人タダカヨ 介護情報基盤伴走支援事業でございます。

下記のとおり発注いたします。発注書を添付いたしましたので、ご確認のほどよろしくお願いいたします。

■ 発注番号: {{発注番号}}
■ 品目: {{品目}}
■ 金額（税別）: {{金額}}
■ 希望納期: {{希望納期}}

お手数ですが、発注書にご署名・ご捺印の上、ご返送いただけますと幸いです。
何卒よろしくお願い申し上げます。

NPO法人タダカヨ 介護情報基盤伴走支援事業`;


// ===== 紹介元の種類（appConfig/settings.referralSources） =====
// 削除はさせない（既存案件の表示が壊れるため active:false で選択肢から外す）。
// id は不変。改名は name のみ変更する。並び順は行の並び（保存時に order を振り直す）。
function moveReferralRow(row, dir){
  const sib = dir < 0 ? row.previousElementSibling : row.nextElementSibling;
  if (!sib) return;
  if (dir < 0) row.parentNode.insertBefore(row, sib);
  else row.parentNode.insertBefore(sib, row);
  updateReferralMoveButtons();
}
function updateReferralMoveButtons(){
  const rows = Array.from(document.querySelectorAll("#referralList .referral-row"));
  rows.forEach((r,i)=>{
    r.querySelector(".r-up").disabled = (i === 0);
    r.querySelector(".r-down").disabled = (i === rows.length - 1);
  });
}
function addReferralRow(d){
  const row = document.createElement("div");
  row.className = "referral-row";
  row.dataset.id = d && d.id ? String(d.id) : ""; // 既存行は id を固定（変更不可）
  row.style.cssText = "border:1px solid var(--color-line);border-radius:8px;padding:10px 12px;margin-bottom:8px";
  const isNew = !row.dataset.id;
  row.innerHTML = `
    <div style="display:flex;gap:8px;align-items:flex-end;flex-wrap:wrap">
      <div class="form-group" style="flex:2 1 200px;margin:0">
        <label class="form-label">表示名</label>
        <input class="form-control r-name" type="text" value="${escAttr(d && d.name)}" placeholder="例: タダカヨ">
      </div>
      <div class="form-group" style="flex:1 1 160px;margin:0">
        <label class="form-label">ID（変更不可）</label>
        <input class="form-control r-id" type="text" value="${escAttr(d && d.id)}"
               ${isNew ? 'placeholder="例: tadakayo（半角英数）※空欄なら自動"' : "readonly"}>
      </div>
      <label style="display:flex;align-items:center;gap:6px;font-size:13px;min-height:44px;white-space:nowrap">
        <input type="checkbox" class="r-active" ${d && d.active === false ? "" : "checked"}>有効
      </label>
      <button class="btn btn-secondary r-up" type="button" aria-label="上へ移動" title="上へ移動"
              style="min-width:44px;min-height:44px;padding:6px 10px"><i class="ti ti-arrow-up" aria-hidden="true"></i></button>
      <button class="btn btn-secondary r-down" type="button" aria-label="下へ移動" title="下へ移動"
              style="min-width:44px;min-height:44px;padding:6px 10px"><i class="ti ti-arrow-down" aria-hidden="true"></i></button>
    </div>`;
  row.querySelector(".r-up").addEventListener("click", ()=>moveReferralRow(row, -1));
  row.querySelector(".r-down").addEventListener("click", ()=>moveReferralRow(row, 1));
  $("referralList").appendChild(row);
  updateReferralMoveButtons();
}
function renderReferrals(list){
  $("referralList").innerHTML = "";
  (Array.isArray(list) && list.length ? list : REFERRAL_DEFAULTS)
    .slice().sort((a,b)=>(a.order ?? 0)-(b.order ?? 0)).forEach(addReferralRow);
  updateReferralMoveButtons();
}
// 画面の並び順どおりに order を振り直して収集（10刻み。後から間に足しやすい）
function collectReferralSources(){
  return Array.from(document.querySelectorAll("#referralList .referral-row")).map((r,i)=>({
    id: (r.dataset.id || r.querySelector(".r-id").value.trim()),
    name: r.querySelector(".r-name").value.trim(),
    order: (i + 1) * 10,
    active: r.querySelector(".r-active").checked,
  }));
}
// 保存前の検証。問題なければ空文字、あればメッセージを返す（id は必要なら自動採番）
function validateReferralSources(rows){
  const seen = new Set();
  for (const r of rows){
    if (!r.name) return "紹介元の表示名を入力してください";
    if (!r.id) r.id = "ref_" + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
    if (!/^[A-Za-z0-9_-]+$/.test(r.id)) return `紹介元のIDは半角英数・ハイフン・アンダースコアのみです（${r.id}）`;
    if (seen.has(r.id)) return `紹介元のIDが重複しています（${r.id}）`;
    seen.add(r.id);
  }
  return "";
}

const testFn = httpsCallable(functions, "testChatNotify");
const previewDailyFn = httpsCallable(functions, "previewDailyFollowup");

// ===== 日次まとめのプレビュー（投稿しない）=====
// サーバ（previewDailyFollowup・管理者のみ）が本番データで本文を作って返す。ここは表示するだけ。
let previewBusy = false;
async function runDailyPreview(){
  if (previewBusy) return;
  previewBusy = true;
  const btn = $("dailyPreviewBtn"), out = $("dailyPreviewOut");
  btn.disabled = true;
  out.innerHTML = '<p style="font-size:12px;color:var(--color-ink-muted);margin:0"><i class="ti ti-loader-2 ti-spin" aria-hidden="true"></i> 作成中...</p>';
  try{
    const r = await previewDailyFn({});
    const blocks = dailyPreviewBlocks(r.data);
    out.innerHTML = blocks.map(b=>`
      <div style="border:1px solid var(--color-line);border-radius:8px;padding:10px 12px;margin-bottom:8px">
        <div style="font-weight:600;font-size:13px;margin-bottom:6px">${escHtml(b.title)}</div>
        <pre style="white-space:pre-wrap;word-break:break-word;font-family:inherit;font-size:12.5px;line-height:1.7;margin:0;color:${b.empty?"var(--color-ink-muted)":"inherit"}">${escHtml(b.text)}</pre>
      </div>`).join("");
  }catch(e){
    out.innerHTML = `<p style="font-size:12px;color:var(--color-danger);margin:0">プレビューを作れませんでした: ${escHtml(e.message || e)}</p>`;
  }finally{
    previewBusy = false;
    btn.disabled = false;
  }
}

// ===== Google Chat の投稿先（7つ・各「有効／停止」とテスト送信）=====
// 受付通知・今日の対応（2026-11-22）は空欄なら CRM通知の投稿先へ回る（functions/webhook-route.js の WEBHOOK_FALLBACK と同じ）
// 受注後の業務通知（2026-11-30）は空欄でも停止でも受付通知の投稿先へ回る（fallbackWhenOff・FALLBACK_WHEN_DISABLED と同じ）
// 未定義の <kind>Enabled は「有効」扱い（functions の resolveWebhook と同じ）
const WEBHOOK_PREFIX = "https://chat.googleapis.com/";
const HOOKS = [
  { kind:"crm",        label:"CRM通知の投稿先",  url:"chatWebhookUrl",           en:"chatWebhookEnabled",
    note:"予備の投稿先。受付通知・今日の対応が空欄のときはここへ送ります。PMが空欄のときの点検・送信数の上限の警報もここへ送ります（以前はすべての CRM 通知がここに流れていました）。停止すると、ここへ回る通知も止まります。" },
  { kind:"reception",  label:"受付通知の投稿先", url:"receptionChatWebhookUrl",  en:"receptionChatWebhookEnabled", fallback:"crm",
    note:"受注前の通知先（TM_介護情報基盤_受付通知）。【新規】LP問い合わせ・【追記】既存の案件への問い合わせ・【担当】ほかの人が担当を割り当てたとき（自分で自分を担当にしたときは送りません）。空欄なら CRM通知の投稿先へ送ります。" },
  { kind:"order",      label:"受注後の業務通知（TM_介護情報基盤_業務通知）", url:"orderChatWebhookUrl", en:"orderChatWebhookEnabled", fallback:"reception", fallbackWhenOff:true,
    note:"受注後の通知先。【受注】ご発注（承諾書への同意）・【署名】承諾書のオンライン署名・【受注確定】署名済みの承諾書の受け取りなど。同じ案件の続報はスレッドにまとめます。空欄または停止のときは、取りこぼさないよう受付通知の投稿先へ送ります。" },
  { kind:"daily",      label:"今日の対応の投稿先", url:"dailyChatWebhookUrl",    en:"dailyChatWebhookEnabled", fallback:"crm",
    note:"毎朝9時の日次フォローアップ（担当者ごとのメンション）の投稿先（TM介護情報基盤_今日の対応）。空欄なら CRM通知の投稿先へ送ります。" },
  { kind:"pm",         label:"PMの投稿先",       url:"pmChatWebhookUrl",         en:"pmChatWebhookEnabled",
    note:"PM（プロジェクト管理）向けの投稿先。ログインの点検（毎朝8時・異常時のみ）と見積書メールの送信数の上限の警報が届きます。空欄なら CRM通知の投稿先へ送ります。" },
  { kind:"shipping",   label:"出荷指示の投稿先", url:"shippingChatWebhookUrl",   en:"shippingChatWebhookEnabled",
    note:"出荷指示の投稿先。" },
  { kind:"accounting", label:"経理の投稿先",     url:"accountingChatWebhookUrl", en:"accountingChatWebhookEnabled",
    note:"請求書発行の報告先（経理スペース）。空欄または停止にすると Chat へは投稿せず、メールのみ送ります。" },
];
const PH = "https://chat.googleapis.com/v1/spaces/.../messages?key=...&token=...";
function renderWebhookRows(){
  $("webhookRows").innerHTML = HOOKS.map(h=>`
    <div class="form-group" style="border:1px solid var(--color-line);border-radius:8px;padding:10px 12px;margin-bottom:8px">
      <label class="form-label" for="${h.url}">${h.label}</label>
      <input class="form-control" id="${h.url}" type="text" placeholder="${PH}">
      <div style="display:flex;gap:12px;align-items:center;flex-wrap:wrap;margin-top:6px">
        <label style="display:flex;align-items:center;gap:8px;min-height:44px;cursor:pointer;font-weight:400;font-size:13px">
          <input type="checkbox" id="${h.en}" style="width:18px;height:18px;flex:none"><span>有効</span>
        </label>
        <button class="btn btn-secondary" type="button" data-test="${h.kind}" style="font-size:12px;padding:6px 12px"><i class="ti ti-bell" aria-hidden="true"></i> テスト送信</button>
        <span id="test_${h.kind}" style="font-size:12px"></span>
      </div>
      <p style="font-size:11px;color:var(--color-ink-muted);margin:4px 0 0">${h.note}</p>
      <p id="note_${h.kind}" style="font-size:11px;color:var(--color-warn,#c87a1f);margin:4px 0 0;display:none"></p>
    </div>`).join("");
}
// 回し先をたどって、実際にどこへ届くかを表示する（stop:true＝どこにも届かない）
function hookState(h){
  const url = $(h.url).value.trim(), on = $(h.en).checked;
  if (url && on) return { t:"有効", c:"var(--color-success)" };
  // crm の空欄は Secret（予備の投稿先）へ。ただし停止なら Functions もどこにも送らない（2026-12-03 レビュー指摘2）
  if (!url && h.kind==="crm") return on ? { t:"未設定（予備の投稿先を使います）", c:"var(--color-ink-muted)" } : { t:"停止", c:"var(--color-danger)", stop:true };
  // 回し先へ流すのは: 空欄で有効のとき／fallbackWhenOff の行は空欄でも停止でも
  const passOn = !!h.fallback && (h.fallbackWhenOff || (on && !url));
  if (passOn){
    const to = HOOKS.find(x=>x.kind===h.fallback);
    const head = (url || !on) ? "停止" : "未設定";
    const st = to ? hookState(to) : { stop:true };
    if (st.stop) return { t:`${head}（回し先の${to ? to.label : ""}も届かない設定です）`, c:"var(--color-danger)", stop:true };
    return { t:`${head}（${to.label}へ送ります）`, c:"var(--color-ink-muted)" };
  }
  if (!on) return { t:"停止", c:"var(--color-danger)", stop:true };
  return { t:"未設定", c:"var(--color-ink-muted)", stop:true };
}
function updateWebhookStatus(){
  $("webhookStatus").innerHTML = HOOKS.map(h=>{ const st=hookState(h);
    return `<div style="display:flex;justify-content:space-between;gap:8px;padding:2px 0"><span>${h.label}</span><strong style="color:${st.c}">${st.t}</strong></div>`; }).join("");
}
function validateWebhooks(){
  for (const h of HOOKS){
    const v = $(h.url).value.trim();
    if (v && !v.startsWith(WEBHOOK_PREFIX)) return `${h.label}のURLは ${WEBHOOK_PREFIX} で始まる形式にしてください`;
  }
  return "";
}
function loadWebhooks(s){
  renderWebhookRows();
  for (const h of HOOKS){
    let v = s[h.url];
    // PMの投稿先は新設。未保存なら、いまの CRM通知の投稿先を取り込んで表示する（保存して確定）
    if (h.kind==="pm" && v === undefined){
      v = s.chatWebhookUrl || "";
      if (v){ const n=$("note_pm"); n.textContent="いまのCRM通知の投稿先をコピーしました。保存すると確定します"; n.style.display="block"; }
    }
    $(h.url).value = v || "";
    $(h.en).checked = s[h.en] !== false;
    $(h.url).addEventListener("input", updateWebhookStatus);
    $(h.en).addEventListener("change", updateWebhookStatus);
  }
  document.querySelectorAll("[data-test]").forEach(btn=>btn.addEventListener("click", async ()=>{
    const kind = btn.dataset.test, out = $("test_"+kind);
    out.style.color="var(--color-ink-muted)"; out.innerHTML='<i class="ti ti-loader-2 ti-spin"></i> 送信中...';
    try{ const r = await testFn({ kind }); out.style.color="var(--color-success)";
      out.textContent = r?.data?.routed ? "送信しました（この投稿先は停止中か未設定のため、回し先のスペースへ届いています）" : "送信しました（保存済みのURLへ）"; }
    catch(e){ out.style.color="var(--color-danger)"; out.textContent=`失敗: ${e.message}`; }
  }));
  updateWebhookStatus();
}
function collectWebhooks(){
  const o = {};
  for (const h of HOOKS){ o[h.url] = $(h.url).value.trim(); o[h.en] = $(h.en).checked; }
  return o;
}

// 練習用データの初期化（管理者のみ・Functions resetPractice）
async function resetPractice(){
  const btn=$("practiceResetBtn"), out=$("practiceResetOut");
  if(!confirm("練習用のデータをすべて初期の架空データに戻します。\n練習中の人のデータも消えます（本番には触れません）。よろしいですか？")) return;
  btn.disabled=true; out.style.color=""; out.textContent="初期化しています…";
  try{
    const r = await realCallable(functions, "resetPractice")({});
    const d = (r && r.data) || {};
    out.style.color="var(--color-success)";
    const sd = d.seeded || {};
    out.textContent = `初期化しました${sd.cases!=null?`（案件 ${sd.cases}件・事業所 ${sd.offices}件・出荷 ${sd.shipments}件）`:""}`;
  }catch(e){
    out.style.color="var(--color-danger)"; out.textContent=`初期化できませんでした: ${e.message||e}`;
  }finally{ btn.disabled=false; }
}

// ===== 振り分け担当（appConfig/settings.triageAssignees・2026-12-14 第1段・同日 必須化）=====
// 47県と「県が分からない問い合わせ」（キー "unknownPref"）の48行。各行は（名前・選ばれている人・「変える」）。「変える」で人を選ぶ欄を開き、「決める」で下書きに入れる。保存は画面下の「保存」で、ほかの設定と一緒に。
// どれか1行でも空なら保存できない（空の行を赤で示して保存全体を止める）。「全部の県に同じ人を入れる」は、空の行だけに入れる（入っている行は変えない）。
let triageDraft = {};      // { 県 or "unknownPref": [メール] }（人がいる行だけ。無い行は未設定）
let triageUsers = [];      // users（候補と名前）
let triageTrainerIds = []; // appConfig/supportTrainers.ids
let triageMe = "";
let triageInvalid = false; // 保存を止められたあとは、空の行を赤で囲む
const TRIAGE_KEYS = () => [...PREFECTURES, TRIAGE_UNKNOWN_KEY];
function renderTriage(){
  const wrap = $("triageList"); if(!wrap) return;
  wrap.innerHTML = TRIAGE_KEYS().map(k => triageRowHtml(k, triageEmailsFor(triageDraft, k === TRIAGE_UNKNOWN_KEY ? "" : k), triageUsers, triageInvalid)).join("");
  wrap.querySelectorAll(".triage-edit").forEach(btn => btn.addEventListener("click", ()=>openTriagePicker(btn.closest(".triage-row"))));
}
function openTriagePicker(row){
  const wrap = $("triageList");
  const pref = row.dataset.pref;
  const was = wrap.querySelector(".triage-picker");
  if (was) { const same = was.dataset.pref === pref; was.remove(); wrap.querySelectorAll(".triage-edit").forEach(b=>b.setAttribute("aria-expanded","false")); if (same) return; }
  const cur = triageEmailsFor(triageDraft, pref === TRIAGE_UNKNOWN_KEY ? "" : pref);
  const cands = triageCandidates(triageUsers, triageTrainerIds, { myId: triageMe, keep: cur });
  row.insertAdjacentHTML("afterend", triagePickerHtml(pref, cands, cur));
  row.querySelector(".triage-edit").setAttribute("aria-expanded","true");
  const pk = row.nextElementSibling;
  pk.querySelector(".triage-ok").addEventListener("click", ()=>{
    const picked = Array.from(pk.querySelectorAll(".triage-pick:checked")).map(x=>x.value);
    if (picked.length) triageDraft[pref] = picked; else delete triageDraft[pref]; // 1人も選ばなければ未設定（保存できない）
    renderTriage();
    markDirty("uketsuke");
    toast(`${triageKeyLabel(pref)}の振り分け担当を変えました。画面の下の「保存」で確定します`);
  });
  pk.querySelector(".triage-cancel").addEventListener("click", ()=>{ pk.remove(); row.querySelector(".triage-edit").setAttribute("aria-expanded","false"); });
}
// 「全部の県に同じ人を入れる」: 人を選ぶ欄を開き、「空いている行に入れる」で、空の行（47県と県が不明）だけに入れる。下書きに入るだけで、「保存」で確定
function openTriageBulk(){
  const host = $("triageBulk"); if(!host) return;
  const was = host.querySelector(".triage-picker");
  if (was) { was.remove(); return; }
  const cands = triageCandidates(triageUsers, triageTrainerIds, { myId: triageMe });
  host.insertAdjacentHTML("beforeend", triagePickerHtml("__bulk__", cands, [], {
    title: "全部の県に同じ人を入れる（何人でも選べます）",
    note: "選んだ人を、まだ誰も入っていない県と「県が分からない問い合わせ」に入れます。すでに人が入っている行は変えません。「保存」を押すまで確定しません。",
    okLabel: "空いている行に入れる",
  }));
  const pk = host.querySelector(".triage-picker");
  pk.querySelector(".triage-ok").addEventListener("click", ()=>{
    const picked = Array.from(pk.querySelectorAll(".triage-pick:checked")).map(x=>x.value);
    if (!picked.length){ toast("人を1人以上選んでください"); return; }
    const before = missingTriageKeys(triageDraft, PREFECTURES).length;
    triageDraft = fillEmptyTriage(triageDraft, PREFECTURES, picked);
    pk.remove();
    renderTriage();
    markDirty("uketsuke");
    toast(`空いている ${before} 行に入れました。画面の下の「保存」で確定します`);
  });
  pk.querySelector(".triage-cancel").addEventListener("click", ()=>pk.remove());
}
async function loadTriage(s, myEmail){
  triageDraft = triageDraftFrom(s);
  triageMe = myEmail || "";
  triageInvalid = false;
  try{ triageUsers = (await getDocs(collection(db,"users"))).docs.map(d=>({ _id:d.id, ...d.data() })); }catch(_){ triageUsers = []; }
  try{ const t = await getDoc(doc(db,"appConfig","supportTrainers")); triageTrainerIds = t.exists() && Array.isArray(t.data().ids) ? t.data().ids : []; }catch(_){ triageTrainerIds = []; }
  renderTriage();
  $("triageBulkBtn")?.addEventListener("click", openTriageBulk);
}


// ===== タブと「保存していない変更」の追跡（2026-12-21）=====
// 保存は全タブまとめて1回。どのタブの欄を変えたかを覚えておき、タブに印・下の帯に文言を出す。
// 振り分けの人を選ぶ欄（.triage-picker）の中の操作は、下書きの途中なので変更にしない（「決める」「空いている行に入れる」を押したときだけ）。
const TABS = [
  { id:"uketsuke",  label:"受付・振り分け" },
  { id:"tsuchi",    label:"通知（Chat）" },
  { id:"mitsumori", label:"見積・書類" },
  { id:"hacchu",    label:"発注・仕入" },
  { id:"seikyu",    label:"請求・経理" },
  { id:"sonota",    label:"その他" },
];
const dirtyTabs = new Set();
function tabOf(el){ const p = el && el.closest ? el.closest(".settings-panel") : null; return p ? p.dataset.tab : ""; }
function showTab(id, opts = {}){
  if (!TABS.some(t=>t.id===id)) id = TABS[0].id;
  document.querySelectorAll(".settings-tab").forEach(b=>{
    const on = b.dataset.tab === id;
    b.classList.toggle("active", on);
    b.setAttribute("aria-selected", on ? "true" : "false");
    b.tabIndex = on ? 0 : -1;
  });
  document.querySelectorAll(".settings-panel").forEach(p=>{ p.hidden = p.dataset.tab !== id; });
  if (opts.updateHash !== false) history.replaceState(null, "", "#tab-" + id);
  if (opts.focus) $("tabbtn-" + id)?.focus();
}
function tabFromHash(){
  const h = (location.hash || "").replace(/^#/, "");
  if (h.startsWith("tab-")) return TABS.some(t=>t.id===h.slice(4)) ? h.slice(4) : "";
  if (h === "triageSection") return "uketsuke"; // 以前の通知のリンク
  return "";
}
function applyHash(){
  const id = tabFromHash();
  if (!id) return;
  showTab(id, { updateHash:false });
  if ((location.hash || "") === "#triageSection") $("triageSection")?.scrollIntoView({ block:"start" });
}
function updateSaveBar(){
  const bar = $("saveBar"), st = $("saveStatus");
  document.querySelectorAll(".settings-tab").forEach(b=>{ const d = dirtyTabs.has(b.dataset.tab); b.querySelector(".tab-dirty").hidden = !d; b.setAttribute("aria-label", b.querySelector(".tab-label").textContent + (d ? "（保存していない変更があります）" : "")); });
  if (dirtyTabs.size){
    const names = TABS.filter(t=>dirtyTabs.has(t.id)).map(t=>t.label).join("、");
    bar.classList.add("is-dirty");
    st.style.color = ""; st.textContent = `保存していない変更があります（${names}）`;
  } else {
    bar.classList.remove("is-dirty");
  }
}
function markDirty(el){
  const t = typeof el === "string" ? el : tabOf(el);
  if (!t) return;
  dirtyTabs.add(t);
  updateSaveBar();
}
function clearDirty(){ dirtyTabs.clear(); updateSaveBar(); }
function setupTabs(){
  const list = $("settingsTabs");
  list.addEventListener("click", (e)=>{ const b = e.target.closest(".settings-tab"); if (b) showTab(b.dataset.tab); });
  list.addEventListener("keydown", (e)=>{
    const ids = TABS.map(t=>t.id);
    const cur = document.activeElement?.dataset?.tab; const i = ids.indexOf(cur);
    if (i < 0) return;
    let n = -1;
    if (e.key === "ArrowRight") n = (i + 1) % ids.length;
    else if (e.key === "ArrowLeft") n = (i - 1 + ids.length) % ids.length;
    else if (e.key === "Home") n = 0;
    else if (e.key === "End") n = ids.length - 1;
    if (n < 0) return;
    e.preventDefault(); showTab(ids[n], { focus:true });
  });
  // 欄の変更（入力・選択・チェック）。人を選ぶ欄は対象外
  const form = $("form");
  const onEdit = (e)=>{ if (e.target.closest && e.target.closest(".triage-picker")) return; markDirty(e.target); };
  form.addEventListener("input", onEdit);
  form.addEventListener("change", onEdit);
  // 行の追加・削除・並べ替え（差出人・紹介元）は input/change が出ないので、ボタンの押下で印を付ける
  form.addEventListener("click", (e)=>{
    // 削除ボタンは押した瞬間に行ごと消える（パネルをたどれない）ので、どのタブの操作かは欄の種類で決める
    const t = e.target.closest && e.target.closest("#addSenderBtn,.s-del,#addReferralBtn,.r-up,.r-down,#poSealClear");
    if (!t || t.disabled) return;
    markDirty(t.matches("#addSenderBtn,.s-del") ? "mitsumori" : t.matches("#poSealClear") ? "hacchu" : "uketsuke");
  });
  window.addEventListener("hashchange", applyHash);
  window.addEventListener("beforeunload", (e)=>{ if (dirtyTabs.size){ e.preventDefault(); e.returnValue = ""; return ""; } });
}
// 保存できないときの知らせ。その欄があるタブへ切り替えてから、欄を見せる
function failSave(tab, msg, focusEl){
  const st = $("saveStatus");
  showTab(tab);
  st.style.color = "var(--color-danger)"; st.textContent = `保存できません: ${msg}`; toast(msg);
  if (focusEl){ focusEl.scrollIntoView({ block:"center", behavior:"smooth" }); try{ focusEl.focus({ preventScroll:true }); }catch(_){} }
}

onAuthStateChanged(auth, async (user)=>{
  if(!user || !user.email?.endsWith("@tadakayo.jp")){ location.href="/index.html"; return; }
  if(!(await gateRole(db,user,{adminOnly:true}))) return;
  $("userEmail").textContent = user.displayName || user.email;
  $("logoutBtn").addEventListener("click", ()=>{
    // 保存していない変更があるときは、ログアウトの前に確かめる（先にログアウトすると「このページを離れますか」で留まっても保存できない）
    if (dirtyTabs.size && !confirm("保存していない変更があります。保存せずにログアウトしますか？")) return;
    dirtyTabs.clear(); // 了承したので、離れるときの確認は出さない
    signOut(auth).then(()=>location.href="/index.html");
  });
  $("dailyPreviewBtn").addEventListener("click", runDailyPreview);
  $("practiceResetBtn")?.addEventListener("click", resetPractice);

  const snap = await getDoc(doc(db,"appConfig","settings"));
  const s = snap.exists() ? snap.data() : {};
  loadWebhooks(s);
  $("gmailSender").value = s.gmailSender || "kjk-staff@tadakayo.jp";
  // 見積もり作成時の Chat 通知は既定オフ（2026-09-11）。未設定＝オフとして扱う
  $("notifyQuoteChat").checked = s.notifyQuoteChat === true;
  // 出荷の依頼者の最終確認（2026-11-12 発送の5段 送3）。未設定＝行う
  $("shipFinalConfirm").checked = s.shipFinalConfirm !== false;
  // 差出人リスト（旧単一値があれば移行）
  let senders = Array.isArray(s.senders) ? s.senders.slice() : [];
  if (!senders.length && s.senderName) senders = [{ name:s.senderName, postal:s.senderPostal||"", address:s.senderAddress||"", phone:s.senderPhone||"" }];
  renderSenders(senders);
  $("addSenderBtn").addEventListener("click", ()=>{ addSenderRow({}); });
  // 発注書（発行元・発注者）
  $("poIssuerName").value = s.poIssuerName || "";
  $("poIssuerAddr").value = s.poIssuerAddr || "";
  $("poIssuerRep").value = s.poIssuerRep || "";
  // 発注者一覧（旧単一値 poOrdererName があれば移行）
  $("poOrderers").value = (Array.isArray(s.poOrderers) ? s.poOrderers : (s.poOrdererName ? [s.poOrdererName] : [])).join("\n");
  $("poSealText").value = s.poSealText || "";
  // 書類に出す担当・連絡先（2026-12-13 CRM改良 2-6c・M8）
  for (const k of ["quoteDefaultStaff","partnerContactName","partnerContactEmail","partnerContactPhone"]) $(k).value = s[k] || "";
  poSealImage = s.poSealImage || "";
  updateSealPreview();
  $("poSealFile").addEventListener("change", async (e)=>{
    const f = e.target.files && e.target.files[0]; if(!f) return;
    try{ poSealImage = await processSealImage(f); updateSealPreview(); markDirty("hacchu"); toast("印影を読み込みました（黒背景を透過処理）。画面の下の「保存」で確定します"); }
    catch(_){ toast("画像の読み込みに失敗しました"); }
  });
  $("poSealClear").addEventListener("click", ()=>{ poSealImage=""; $("poSealFile").value=""; updateSealPreview(); markDirty("hacchu"); });
  // 仕入先（ABサークル）— 確定値を初期表示（未保存でも見える。発注機能側にもフォールバックあり）
  $("supplierName").value = s.supplierName || "AB Circle Japan 株式会社";
  $("supplierContact").value = s.supplierContact || "野田 様";
  $("supplierEmail").value = s.supplierEmail || "h.noda@abcircle.com";
  $("supplierCc").value = s.supplierCc || "n.taniguchi@abcircle.com, s.oda@abcircle.co.jp";
  $("supplierPostal").value = s.supplierPostal || "";
  $("supplierAddress").value = s.supplierAddress || "";
  // 発注メール定型文（未保存ならデフォルト文面）
  $("poMailSubject").value = s.poMailSubject || "【発注書送付】NPO法人タダカヨ（{{発注番号}}）";
  $("poMailBody").value = s.poMailBody || DEFAULT_PO_MAIL_BODY;
  $("subsidyDeadline").value = s.subsidyDeadline || "";
  $("replyWaitDays").value = String(resolveReplyWaitConfig(s).days); // 未設定・正しくない値は既定の3日で表示（保存で確定）
  await loadTriage(s, user.email);
  renderReferrals(s.referralSources);
  $("addReferralBtn").addEventListener("click", ()=>{ addReferralRow({ active:true }); });
  $("invoiceIssuerName").value = s.invoiceIssuerName || "";
  $("invoiceRegNo").value = s.invoiceRegNo || "";
  $("invoiceIssuerPostal").value = s.invoiceIssuerPostal || "";
  $("invoiceIssuerTel").value = s.invoiceIssuerTel || "";
  $("invoiceIssuerAddress").value = s.invoiceIssuerAddress || "";
  $("billingBankName").value = s.billingBankName || "";
  $("billingBranchName").value = s.billingBranchName || "";
  $("billingAccountType").value = s.billingAccountType || "普通";
  $("billingAccountNumber").value = s.billingAccountNumber || "";
  $("billingAccountHolder").value = s.billingAccountHolder || "";
  // 経理への請求書発行報告（Chat Webhook はファイル添付不可のため、Chatにはリンク／メールにPDF添付）
  $("accountingEmail").value = s.accountingEmail || DEFAULT_ACCOUNTING_EMAIL;
  $("accountingContactName").value = s.accountingContactName || DEFAULT_ACCOUNTING_NAME;
  $("accountingEmailCc").value = s.accountingEmailCc || "";
  $("invoiceMailSubject").value = s.invoiceMailSubject || DEFAULT_INVOICE_MAIL_SUBJECT;
  $("invoiceMailBody").value = s.invoiceMailBody || DEFAULT_INVOICE_MAIL_BODY;
  $("loadingEl").style.display = "none";
  $("form").style.display = "block";
  $("saveBar").style.display = "flex";
  setupTabs();
  applyHash();

  $("saveBtn").addEventListener("click", async ()=>{
    const st=$("saveStatus");
    const referralSources = collectReferralSources();
    const rErr = validateReferralSources(referralSources);
    if (rErr){ failSave("uketsuke", rErr, document.querySelector("#referralList .referral-row")); return; }
    const wErr = validateWebhooks();
    if (wErr){ failSave("tsuchi", wErr, HOOKS.map(h=>$(h.url)).find(el=>{ const v=el.value.trim(); return v && !v.startsWith(WEBHOOK_PREFIX); })); return; }
    // 説明資料のメール（2026-12-13 CRM改良 2-6c）。空は可（そのときは説明資料を作らずに知らせる）、入れたならアドレスの形
    const pcMail=$("partnerContactEmail").value.trim();
    if (pcMail && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(pcMail)){ failSave("mitsumori", "説明資料のメールの形が正しくありません", $("partnerContactEmail")); return; }
    // 返事待ちの日数（1〜30の整数）。空・範囲外は保存しない
    const rwd = validateReplyWaitDays($("replyWaitDays").value);
    if (!rwd.ok){ failSave("uketsuke", rwd.message, $("replyWaitDays")); return; }
    // 振り分け担当: 47県と「県が分からない問い合わせ」のどれかが空なら、保存全体を止める（空の行を赤で示す）
    const tMissing = missingTriageKeys(triageDraft, PREFECTURES);
    if (tMissing.length){
      triageInvalid = true; renderTriage();
      const m = `振り分け担当が空の県があります：${tMissing.map(triageKeyLabel).join("、")}`;
      failSave("uketsuke", m, $("triageSection"));
      return;
    }
    try{
      await setDoc(doc(db,"appConfig","settings"),{
        ...collectWebhooks(),
        gmailSender: $("gmailSender").value.trim(),
        notifyQuoteChat: $("notifyQuoteChat").checked,
        shipFinalConfirm: $("shipFinalConfirm").checked,
        senders: collectSenders(),
        poIssuerName: $("poIssuerName").value.trim(),
        poIssuerAddr: $("poIssuerAddr").value.trim(),
        poIssuerRep: $("poIssuerRep").value.trim(),
        poOrderers: $("poOrderers").value.split("\n").map(x=>x.trim()).filter(Boolean),
        poOrdererName: ($("poOrderers").value.split("\n").map(x=>x.trim()).filter(Boolean)[0]) || "",
        poSealText: $("poSealText").value.trim(),
        quoteDefaultStaff: $("quoteDefaultStaff").value.trim(),
        partnerContactName: $("partnerContactName").value.trim(),
        partnerContactEmail: $("partnerContactEmail").value.trim(),
        partnerContactPhone: $("partnerContactPhone").value.trim(),
        poSealImage: poSealImage || "",
        supplierName: $("supplierName").value.trim(),
        supplierContact: $("supplierContact").value.trim(),
        supplierEmail: $("supplierEmail").value.trim(),
        supplierCc: $("supplierCc").value.trim(),
        supplierPostal: $("supplierPostal").value.trim(),
        supplierAddress: $("supplierAddress").value.trim(),
        poMailSubject: $("poMailSubject").value.trim(),
        poMailBody: $("poMailBody").value,
        subsidyDeadline: $("subsidyDeadline").value || "",
        replyWaitDays: rwd.value,
        triageAssignees: triageMapForSave(triageDraft, PREFECTURES), // 47県＋"unknownPref"（空の行は上で止めてある）
        referralSources,
        invoiceIssuerName: $("invoiceIssuerName").value.trim(),
        invoiceRegNo: $("invoiceRegNo").value.trim(),
        invoiceIssuerPostal: $("invoiceIssuerPostal").value.trim(),
        invoiceIssuerTel: $("invoiceIssuerTel").value.trim(),
        invoiceIssuerAddress: $("invoiceIssuerAddress").value.trim(),
        billingBankName: $("billingBankName").value.trim(),
        billingBranchName: $("billingBranchName").value.trim(),
        billingAccountType: $("billingAccountType").value,
        billingAccountNumber: $("billingAccountNumber").value.trim(),
        billingAccountHolder: $("billingAccountHolder").value.trim(),
        accountingEmail: $("accountingEmail").value.trim(),
        accountingContactName: $("accountingContactName").value.trim(),
        accountingEmailCc: $("accountingEmailCc").value.trim(),
        invoiceMailSubject: $("invoiceMailSubject").value.trim(),
        invoiceMailBody: $("invoiceMailBody").value,
        updatedAt: serverTimestamp(), updatedBy: user.email,
      },{merge:true});
      renderReferrals(referralSources); // 追加した行のIDを確定して以後は変更不可にする
      triageDraft = triageDraftFrom({ triageAssignees: triageMapForSave(triageDraft, PREFECTURES) }); renderTriage(); // 保存した値（全県）で描き直す
      clearDirty();
      st.style.color="var(--color-success)"; st.textContent="保存しました（反映まで最大60秒）";
      toast("設定を保存しました");
    }catch(e){ st.style.color="var(--color-danger)"; st.textContent=`保存に失敗: ${e.message}`; toast(`保存に失敗しました: ${e.message}`); }
  });
});
