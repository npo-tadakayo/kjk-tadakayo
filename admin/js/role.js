import { esc } from "./html-escape.js"; // HTML の文字の置き換えの正本（2026-12-13 CRM改良 2-7・M7）
import "/js/emu.js"; // ローカルのエミュレーター接続（localhost かつ ?emu=1 のときだけ。本番では何もしない）
import { doc, getDoc, getFirestore } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-firestore.js";
import { setupModeUi } from "/js/mode.js";
import { ROLE, hasRole, isAdmin, roleInfoOf } from "/js/role-rules.js";
// ロールの判定の正本は role-rules.js（2026-12-12 CRM改良 2-1d・ズレ一覧 M10）。画面のコードはロールの文字列を直接比べない
export { ROLE, hasRole, isAdmin, canEdit, canUseWarehouse, roleAllows, isActiveUser } from "/js/role-rules.js";

// ログインユーザーのロール情報を取得（未登録ならnull）
// ロールは常に本番DBの users で決まる。練習モードの画面は db が練習DBなので、
// 同じ app の既定DB（本番）を取り直して読む（2026-10-20 テストモード）。
// active は true のときだけ有効（2026-12-12 R6: 以前は項目が無ければ有効としていて、サーバーの rules〔active == true〕と食い違っていた）
export async function getMyRole(db, email){
  try{
    const prod = db && db.app ? getFirestore(db.app) : db;
    const s = await getDoc(doc(prod, "users", email));
    if(s.exists()){
      return roleInfoOf(s.data());
    }
  }catch(e){ console.warn("getMyRole error:", e.message); }
  return null;
}

// アクセス拒否画面（body差し替え）
export function showAccessDenied(email, msg, detail){
  document.body.innerHTML = `
    <div style="min-height:100vh;display:flex;align-items:center;justify-content:center;flex-direction:column;gap:14px;padding:24px;text-align:center;font-family:'Hiragino Sans','Noto Sans JP',system-ui,sans-serif;background:#FAFAF8;color:#2C2416">
      <i class="ti ti-lock" style="font-size:44px;color:#9a8e78" aria-hidden="true"></i>
      <div style="font-size:17px;font-weight:700">${(msg||"アクセス権限がありません")}</div>
      <div style="font-size:13px;color:#6a5e48;max-width:440px;line-height:1.7">
        ${detail ? esc(detail)
          : msg
          ? `このアカウント（${esc(email)}）では、この画面を使えません。<br>必要なときは管理者に依頼してください。`
          : `このアカウント（${esc(email)}）は<strong>ユーザー登録がありません</strong>。<br>
        管理者にユーザー登録（ロール付与）を依頼してください。`}
      </div>
      <a href="/index.html" style="font-size:13px;color:#3a6e9e">別のアカウントでログインし直す</a>
    </div>`;
}

// 倉庫の画面のパスか（cleanUrls で "/warehouse"・直接なら "/warehouse.html"。宛名印刷の /warehouse-print も倉庫の画面）
export function isWarehousePath(path){ return /^\/warehouse(-print)?(\.html)?\/?$/.test(String(path||"")); }

// ゲート共通処理：登録＋active確認。adminOnly指定時は管理者のみ。
// 通過したら role情報を返す。拒否時はnullを返す（呼び出し側はreturnする）
export async function gateRole(db, user, opts){
  opts = opts || {};
  const r = await getMyRole(db, user.email);
  if(!r){ showAccessDenied(user.email); return null; }
  if(!r.active){
    showAccessDenied(user.email, "このアカウントは停止されています",
      `このアカウント（${String(user.email||"")}）は、ユーザー管理で「有効」になっていません。使う必要があるときは管理者に依頼してください。`);
    return null;
  }
  // サイドメニューの出し分け用（sidebar.js は module ではないので window 経由で渡す）。次回の最初の描画のちらつき防止に控えも残す
  try{ window.crmRole = r.role; localStorage.setItem("crmRole", r.role); }catch(e){}
  if(typeof window.renderCrmNav === "function") window.renderCrmNav();
  // 倉庫の人は倉庫の画面だけ（2026-10-24 倉庫メニュー §9.1）。他の画面を開いたら /warehouse へ移す
  if(hasRole(r, ROLE.WAREHOUSE)){
    if(!isWarehousePath(location.pathname)){ location.replace("/warehouse"); return null; }
  }
  if(opts.adminOnly && !isAdmin(r)){ showAccessDenied(user.email, "この画面は管理者のみ利用できます"); return null; }
  // 練習モード（練習生は常に練習。帯・切替ボタン・ログアウト時の片付け）
  const mode = setupModeUi(r, user);
  if(mode === false) return null; // 練習モードへ読み込み直す
  if(mode === "no-storage"){
    showAccessDenied(user.email, "このブラウザでは練習モードを使えません",
      "練習生のアカウントは、ブラウザに設定を保存できないと使えません（プライベートウィンドウなど）。通常のウィンドウで開いてください。");
    return null;
  }
  return r;
}

// ===== 閲覧のみ（viewer）の画面制御 =====
// Firestore ルール側で書き込みは止めてある（isEditor）。ここは「押しても・変えても保存できない」ものを
// 画面で先に止めるための手当て。押してからエラーで気づく体験を避ける。各画面は applyViewerMode(role) を呼ぶだけで、
// 画面ごとに「閲覧のみなら」の分岐は書かない（見分け方はここに集める・2026-12-12 2-1c・ズレ一覧 R5）。
//
// ■ 印（属性）は2つ。要素自身か祖先に付ける。近い方の印が勝つ（同じ要素に両方あれば lock）
//    data-viewer-ok   … 読むための操作（検索・絞り込み・並べ替え・タブ・自分の学習の記録など）。閲覧のみでもそのまま使える
//    data-viewer-lock … 書き込みの操作で、文言では見分けられないもの（「新規案件」「見積もりを作る」「担当営業を選ぶ」など）
// ■ 何を止めるか
//    ・ボタン（button・a.btn・input[type=submit|button|reset]）: 印が無ければ、これまでどおり文言で見分ける
//      （WRITE_WORDS に当たり、KEEP_WORDS に当たらないものを止める）
//    ・入力欄・選択欄・チェックボックス・ファイル（input・select・textarea・contenteditable）: 印が無ければ止める。
//      検索欄（type=search）だけは印が無くても読むための欄として残す。
//      文字の欄は読み取り専用（readOnly。値を選んでコピーできる）、選択欄・チェックボックス・ファイルは無効（disabled）
//    ・ドラッグ（draggable=true の要素。カンバンのカード）: draggable を外し、dragstart・drop も止める
//    ・あとから描かれる一覧・モーダルも止める。画面のコードが disabled・readOnly・draggable を戻しても止め直す
// ■ 欄は「止めるのが既定」、ボタンは「文言で見分ける」にした理由（取りこぼしたときの害で決めた）
//    ・欄: 書き込みの欄が大半（モーダル・案件詳細の編集・チェックリスト・見積もり。8つほどの部品が JS で描く）で、
//      読むための欄は少ない（各画面の上の絞り込みの帯・タブ・育成コースの自分の記録）。少ない方に印を付ける方が取りこぼしにくい。
//      取りこぼしたときの害を比べると、書き込みの欄が動く方は「変えてから保存の失敗で気づく」うえに、気づくまで誰にも見えない。
//      読むための欄が止まる方は、閲覧のみの人の仕事が止まる（害は大きい）が、灰色になるのでその場で気づき、印を1つ足せば直る。
//      そこで読むための欄は、画面テスト（scripts/ui）で画面ごとに「閲覧のみでも使える」を確かめて取りこぼしを防ぐ。
//    ・ボタン: 読むための操作（タブ・詳細を開く・閉じる・印刷・ページ送り・CSV）が多く、止めるのを既定にすると
//      取りこぼしの害（仕事が止まる）の方が大きい。これまでの文言の見分けを残し、文言で拾えないものにだけ data-viewer-lock を付ける。
//    どちらの場合も、データはルール（isEditor）で守られている。
// ■ 練習モードでも同じように止める（これまでどおり）。管理者・スタッフ・練習生には何もしない（印の属性は読まれないだけ）。
const WRITE_WORDS = /保存|登録|追加|削除|変更|記録|送信|確定|取り込|統合|調整|入荷|発行|報告|充当|返金|案内|作成|更新|戻す|停止|再開|対象外|修正/;
const KEEP_WORDS = /検索|絞|閉じる|キャンセル|印刷|PDF|開く|戻る|ログアウト|コピー|表示/;

const VIEWER_TITLE = "閲覧のみの権限では操作できません";
const BUTTON_SEL = "button, a.btn, input[type=submit], input[type=button], input[type=reset]";
const FIELD_SEL = "input, select, textarea, [contenteditable]";
// 欄として扱わない input（ボタン扱い・見えない）と、印が無くても残す読むための input
const NOT_FIELD_TYPES = new Set(["submit", "button", "reset", "image", "hidden"]);
const READ_TYPES = new Set(["search"]);
// 読み取り専用（readOnly）で止める input の種類。これ以外（チェックボックス・ラジオ・ファイル・色・範囲など）と select は disabled
const TEXT_TYPES = new Set(["", "text", "email", "tel", "url", "number", "password", "date", "time", "datetime-local", "month", "week"]);

export function isViewer(role){ return hasRole(role, ROLE.VIEWER); }

/** 要素の印。近い方の印を返す: "ok"（読むための操作）／"lock"（書き込み）／""（印なし） */
export function viewerMarkOf(el){
  const m = el && el.closest ? el.closest("[data-viewer-ok],[data-viewer-lock]") : null;
  if(!m) return "";
  return m.hasAttribute("data-viewer-lock") ? "lock" : "ok";
}

const inputType = (el) => (el.getAttribute("type") || "").toLowerCase();

/** 閲覧のみで止めるボタンか（印 → 文言の順に見る） */
function buttonBlocked(b){
  const mark = viewerMarkOf(b);
  if(mark) return mark === "lock";
  const t = (b.textContent || b.value || "").trim();
  return !!t && !KEEP_WORDS.test(t) && WRITE_WORDS.test(t);
}

/** 閲覧のみで止める欄か（印が無ければ止める。検索欄は残す） */
function fieldBlocked(el){
  if(el.tagName === "INPUT"){
    const ty = inputType(el);
    if(NOT_FIELD_TYPES.has(ty)) return false;
    const mark = viewerMarkOf(el);
    if(mark) return mark === "lock";
    return !READ_TYPES.has(ty);
  }
  if(el.tagName !== "SELECT" && el.tagName !== "TEXTAREA"){
    // contenteditable は「編集できる」ものだけ（"false" は対象外）
    const ce = (el.getAttribute("contenteditable") || "").toLowerCase();
    if(ce === "false") return false;
  }
  return viewerMarkOf(el) !== "ok";
}

function lockButton(b){
  if(b.getAttribute("data-viewer-locked") !== "button") b.setAttribute("data-viewer-locked", "button");
  if(b.tagName !== "A" && !b.disabled) b.disabled = true;
  if(b.getAttribute("aria-disabled") !== "true") b.setAttribute("aria-disabled", "true");
  if(b.title !== VIEWER_TITLE) b.title = VIEWER_TITLE;
  if(b.style.opacity !== "0.45") b.style.opacity = "0.45";
  if(b.style.pointerEvents !== "none") b.style.pointerEvents = "none";
}

function lockField(el){
  if(el.getAttribute("data-viewer-locked") !== "field") el.setAttribute("data-viewer-locked", "field");
  const tag = el.tagName;
  if(tag === "TEXTAREA" || (tag === "INPUT" && TEXT_TYPES.has(inputType(el)))){
    if(!el.readOnly) el.readOnly = true;
    if(el.getAttribute("aria-readonly") !== "true") el.setAttribute("aria-readonly", "true");
  }else if(tag === "INPUT" || tag === "SELECT"){
    if(!el.disabled) el.disabled = true;
  }else{
    el.setAttribute("contenteditable", "false"); // 編集できる領域（今は使っていない。将来の備え）
  }
  if(el.title !== VIEWER_TITLE) el.title = VIEWER_TITLE;
}

function lockDrag(el){
  if(el.getAttribute("data-viewer-locked") !== "drag") el.setAttribute("data-viewer-locked", "drag");
  if(el.getAttribute("draggable") !== "false") el.setAttribute("draggable", "false");
}

/** 画面全体を見て、閲覧のみで止めるものを止める（何度呼んでも同じ結果になる） */
// 限界（2026-12-12 独立レビュー）: 止めるだけで、戻しはしない。止めたボタンの文言があとで読む操作（「閉じる」など）に
//   変わっても止まったまま（画面のコードが自分で止めたボタンと見分けがつかないので、勝手に戻さない）。そういうボタンには data-viewer-ok を付ける。
//   変化のたびに画面全体を見直す。閲覧のみの人だけに効くので、重くなったら「足された要素だけ」を見る形にする。
function lockViewerControls(root){
  root.querySelectorAll(BUTTON_SEL).forEach((b) => { if(buttonBlocked(b)) lockButton(b); });
  root.querySelectorAll(FIELD_SEL).forEach((el) => { if(fieldBlocked(el)) lockField(el); });
  root.querySelectorAll('[draggable="true"]').forEach((el) => { if(viewerMarkOf(el) !== "ok") lockDrag(el); });
}

const elementOf = (t) => (t && t.nodeType === 1 ? t : t && t.parentElement) || null;
let viewerModeOn = false;

/** 閲覧のみなら、書き込みのボタン・欄・ドラッグを止めて、画面上部に帯を出す。止めたら true。 */
export function applyViewerMode(role){
  if(!isViewer(role)) return false;
  if(viewerModeOn) return true; // 2回呼ばれても見張りを重ねない
  viewerModeOn = true;

  // 文字の欄は readOnly なので見た目が変わらない。止まっていることが分かるよう地の色を変える
  const st = document.createElement("style");
  st.textContent = '[data-viewer-locked="field"]{background-color:#F3F1EC !important;cursor:not-allowed}';
  document.head.appendChild(st);

  lockViewerControls(document);
  // あとから描かれる一覧・モーダルにも効かせる。画面のコードが disabled 等を戻したときも止め直す
  new MutationObserver(() => lockViewerControls(document))
    .observe(document.body, { childList: true, subtree: true, attributes: true,
      attributeFilter: ["disabled", "readonly", "draggable", "contenteditable"] });

  // 念のための見張り（止める前の一瞬・キーボードでの操作）。止めた要素から始まる操作だけを止める
  document.addEventListener("dragstart", (e) => {
    const el = elementOf(e.target);
    if(el && el.closest('[data-viewer-locked="drag"]')){ e.preventDefault(); e.stopImmediatePropagation(); }
  }, true);
  document.addEventListener("drop", (e) => {
    const el = elementOf(e.target);
    if(el && (viewerMarkOf(el) === "ok" || (el.tagName === "INPUT" && READ_TYPES.has(inputType(el))))) return;
    e.preventDefault(); e.stopImmediatePropagation();
  }, true);
  // a.btn は disabled が効かない（pointer-events で止めているが、キーボードの Enter では押せる）
  document.addEventListener("click", (e) => {
    const el = elementOf(e.target);
    if(el && el.closest('[data-viewer-locked="button"]')){ e.preventDefault(); e.stopImmediatePropagation(); }
  }, true);

  const bar = document.createElement("div");
  bar.setAttribute("role", "status");
  bar.style.cssText = "position:sticky;top:0;z-index:9999;background:#FCF0F0;border-bottom:2px solid #E33535;"
    + "color:#2C2416;font-size:14px;font-weight:700;padding:10px 16px;text-align:center;"
    + "font-family:'Hiragino Sans','Noto Sans JP',system-ui,sans-serif";
  bar.textContent = "閲覧のみの権限でログインしています。保存・登録・削除はできません。";
  document.body.insertBefore(bar, document.body.firstChild);
  return true;
}
