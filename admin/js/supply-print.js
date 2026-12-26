import { esc } from "./html-escape.js"; // HTML の文字の置き換えの正本（2026-12-13 CRM改良 2-7・M7）
import { normalizeEmail } from "/js/normalize.js";
import { yen } from "./money-format.js"; // 円の表示の正本（2026-12-12 CRM改良 2-2b・決定22・23）
import { initializeApp } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-app.js";
import { gateRole } from "/js/role.js";
import { getAuth, onAuthStateChanged } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-auth.js";
import { getFirestore, doc, getDoc, getDocs, collection, setDoc, updateDoc, addDoc, serverTimestamp } from "/js/fs.js";
import { getFunctions, httpsCallable } from "/js/fn.js";
import { itemConnection } from "/js/product-label.js";
import { renderPOHtml } from "/js/po-doc.js";
import { renderInvoiceHtml, invoiceNoOf, invoiceTotals, priceIsTaxIncluded, issuerContactHtml, buildOnePagePdf, payerCodeOf,
  fillInvoiceReportText, billToForReportOf, DEFAULT_INVOICE_MAIL_SUBJECT, DEFAULT_INVOICE_MAIL_BODY } from "/js/invoice-doc.js";
// 請求書をメールで送ったあとの「請求済にする」（2026-11-10）。出荷の画面の「請求済にする」と同じ規則・同じ書き込み
import { askInvoicedAfterMail, mailedInvoiceDatesOf, accountingReportDestOf, printInvoiceShipOf, ACCOUNTING_MONTHLY_NOTE } from "/js/supply-rules.js";
import { markInvoiced } from "/js/invoice-mark.js";
import { readSettings, settingsBlockMessage } from "/js/settings-load.js"; // 設定の読み込み（読めなければ書類を出さない・2026-12-12 CRM改良 2-3・M6）
import { canceledOrderInvoiceConfirmText } from "/js/order-ship-rules.js"; // 受注がキャンセル済みのまま発送した出荷の確認（2026-11-15）
import { invoiceFeeConfirmText, invoiceFeeNoticeText } from "/js/ship-fee-rules.js"; // 事業所向けは送料を請求しない（2026-11-12）
import { invoiceBeforeSupportConfirmText } from "/js/invoice-support-rules.js"; // 後払いで支援がまだの請求書の確認（2026-12-26）
import { renderSubsidyGuideHtml, SUBSIDY_GUIDE_STYLE, buildSubsidyGuidePdf } from "/js/subsidy-guide.js";
import { SUPPORT_FEE_LABEL, SUPPORT_FEE_TOTAL_LABEL } from "/js/support-fee-names.js"; // 事業所向けの呼び名（2026-11-15）
// 助成金の A・B・X の振り分け（正本・2026-11-12）。領収証の初期明細・区分ごとの丸め・手順PDFの A・B はここを通す
import { receiptRowsFromShipment, receiptShippingWarning, taxFnsOf, guideAmountsFromShipment } from "/js/subsidy-amounts.js";
import { renderFurikomiGuideHtml, FURIKOMI_STYLE, buildFurikomiGuidePdf } from "/js/furikomi-guide.js";
// 送ったメールを案件の対応記録に残す（設計書 §3 点検3・2026-11-10）
import { billingMailActivityOf, mailRecordFailedText, receiptSaveInfoOf } from "/js/record-gaps.js";

const app = initializeApp(firebaseConfig);
const auth = getAuth(app);
const db = getFirestore(app);
const functions = getFunctions(app, "asia-northeast1");
const sendPartnerMailFn = httpsCallable(functions, "sendPartnerMail");
const reportInvoiceFn = httpsCallable(functions, "reportInvoiceToAccounting");

// 接続方式（USB Type-A / Type-C / Bluetooth）は新しい明細には焼き込まれているが、
// それ以前の出荷には入っていないので、商品マスタから引けるように読んでおく。
let products = [];
async function loadProducts(){
  try{ const s=await getDocs(collection(db,"products")); products=s.docs.map(d=>({id:d.id,...d.data()})); }
  catch(_){ products=[]; } // 読めなくても帳票は出す（接続方式が出ないだけ）
}

const params = new URLSearchParams(location.search);
const type = params.get("type"); // po | ship
const id = params.get("id");

// 設定を読めなかったとき、書類の代わりに出す知らせ（2026-12-12 CRM改良 2-3・M6）。知らせを印刷させない（印刷ボタン・Ctrl+P）
let settingsFailed = false;
function showSettingsFailed(msg){
  settingsFailed = true;
  const btn=document.getElementById("printBtn");
  if(btn) btn.disabled = true;
  document.title = "設定を読み込めませんでした — タダカヨ CRM";
  const body=document.getElementById("body");
  body.innerHTML = `<p role="alert" style="font-size:14px;line-height:1.8;color:#8a1c1c;font-weight:600;white-space:pre-line">${esc(msg)}</p>`;
}
// 発行日は必ず日本時間で数える（toISOString はUTCなので、午前9時前に発行すると前日日付になる）
function todayJst(){ return new Date().toLocaleDateString("sv-SE",{timeZone:"Asia/Tokyo"}); }
const today = new Date().toLocaleDateString("ja-JP",{timeZone:"Asia/Tokyo",year:"numeric",month:"long",day:"numeric"});
// 上の today と同じ瞬間の日付（YYYY-MM-DD）。請求書に印字した発行日と、メール送付後に請求済にするときの発行日をそろえる
const openedYmd = todayJst();

// 発注元の既定値と人名の扱いは po-doc.js（PO_DEFAULT）と doc-people.js（人名は設定から・2026-12-13 CRM改良 2-6c）
// 発注書の描画は po-doc.js の renderPOHtml に統合（確定プレビューと共通化）
function renderPO(o, st){ return renderPOHtml(o, st); }

function renderShip(s){
  // 品番だけでは事業所側で「自分のパソコンに挿さるのか」が分からないので、つなぎ方を必ず載せる
  const rows=(s.items||[]).map(i=>`<tr><td>${esc(i.sku)}</td><td>${esc(i.name)}</td><td>${esc(itemConnection(i, products))||"—"}</td><td class="num">${i.qty}</td></tr>`).join("");
  const addr=[s.postal?`〒${esc(s.postal)}`:"",esc(s.address||"")].filter(Boolean).join(" ");
  return `
    <div class="doc-head"><div></div>
      <div class="issuer"><div class="org">NPO法人タダカヨ</div>介護情報基盤伴走支援事業<br>発行日: ${today}</div></div>
    <h1 class="title">送　付　状</h1>
    <div class="to">${esc(s.company||"")}${s.company?"<br>":""}${esc(s.officeName||"")} 御中</div>
    <div class="meta">${addr}${s.contactName?`　／　ご担当: ${esc(s.contactName)} 様`:""}</div>
    <div class="meta">出荷番号: ${esc(s.soNumber)}　／　出荷日: ${esc(s.shipDate||"")}</div>
    <p style="margin-top:16px">平素より大変お世話になっております。下記のとおり送付いたします。ご査収のほどよろしくお願い申し上げます。</p>
    <table class="items"><thead><tr><th>品番</th><th>商品名</th><th style="width:150px">つなぎ方</th><th style="width:80px">数量</th></tr></thead>
      <tbody>${rows}</tbody></table>
    <p style="font-size:12px;color:var(--muted)">※ 不足・破損等ございましたらタダカヨ事務局までご連絡ください。</p>
    <div class="footer">NPO法人タダカヨ　介護情報基盤伴走支援事業　／　お問い合わせ: kjk-staff@tadakayo.jp</div>`;
}

// レターパックプラス(赤) 宛名ラベル：実物の記入欄を再現。A4に印刷→切り取り線で切って貼付
function zipBoxes(postal, n=7){
  const d=(postal||"").replace(/[^0-9]/g,"").padEnd(n," ").slice(0,n).split("");
  return `<span class="zip">${d.map(x=>`<span class="zbox">${x.trim()||"&nbsp;"}</span>`).join("")}</span>`;
}
function renderLetterpack(s, sender, variant){
  sender = sender || {};
  const isLight = variant === "light";
  const brandName = isLight ? "レターパックライト" : "レターパックプラス";
  const price = isLight ? "430円" : "600円";
  const colorName = isLight ? "青" : "赤";
  const fromName = sender.name || "";
  const fromPostal = sender.postal || "";
  const fromAddr = sender.address || "";
  const fromPhone = sender.phone || "";
  const toName = `${esc(s.company?s.company+"　":"")}${esc(s.officeName||"")}`;
  return `
    <div class="lp-note">A4で印刷 → 切り取り線（- - -）で切り取り → <strong>${brandName}（${colorName}）の宛名面にそのまま直接貼り付け</strong>てください。</div>
    <div class="lp-label ${isLight?"blue":""}">
      <div class="lp-brand">${brandName}　宛名ラベル <span>${price}</span></div>

      <div class="lp-sec">お届け先</div>
      <div class="lp-row"><span class="lp-k">郵便番号</span><span class="lp-zipmark">〒</span>${zipBoxes(s.postal)}</div>
      <div class="lp-row tall"><span class="lp-k">ご住所</span><span class="lp-v lp-addr">${esc(s.address||"")}</span></div>
      <div class="lp-row big"><span class="lp-k">お名前</span><span class="lp-v lp-name">${toName} <span class="lp-keisho">御中</span></span></div>
      <div class="lp-row"><span class="lp-k">電話番号</span><span class="lp-v">${esc(s.phone||"")}</span></div>

      <div class="lp-sec">ご依頼主</div>
      <div class="lp-row"><span class="lp-k">郵便番号</span><span class="lp-zipmark">〒</span>${zipBoxes(fromPostal)}</div>
      <div class="lp-row"><span class="lp-k">ご住所</span><span class="lp-v">${esc(fromAddr)}</span></div>
      <div class="lp-row"><span class="lp-k">お名前</span><span class="lp-v">${esc(fromName)}</span></div>
      <div class="lp-row"><span class="lp-k">電話番号</span><span class="lp-v">${esc(fromPhone)}</span></div>

      <div class="lp-sec">品名（内容品）</div>
      <div class="lp-row"><span class="lp-v">介護情報基盤 マイナ資格確認 カードリーダー</span></div>
    </div>
    <p style="font-size:11px;color:var(--muted);margin-top:14px">※ ラベルサイズは実物のレターパック宛名欄に合わせています。上部で種別（赤/青）と差出人を切り替えできます。差出人は「設定」で登録します。</p>`;
}

// 請求書の描画は invoice-doc.js の renderInvoiceHtml に統合（経理報告のPDF生成と共通化）
// 発行日は「請求済にした日（invoicedAt）」。作り直した日にしない（再送で日付が変わらないように・2026-10-09）
function jpDateOf(ymd){ const m = String(ymd||"").match(/^(\d{4})-(\d{2})-(\d{2})/); return m ? `${+m[1]}年${+m[2]}月${+m[3]}日` : ""; }
// 発行日・支払期限（net14）の起点は、メール送付後に保存する値と同じ openedYmd（printInvoiceShipOf・2026-11-10）
function renderInvoice(s, st, contactName){
  const ps = printInvoiceShipOf(s, openedYmd);
  return renderInvoiceHtml(ps, st, { issueDate: jpDateOf(ps.invoicedAt) || today, products, contactName, serviceType: docServiceType });
}

// 領収証（請求書と同じ発行元・角印・登録番号。入金済み出荷に対し発行。
//   印影＝設定のpoSealImage、無ければ実際のタダカヨ印影 /images/seal-tadakayo.png を常に表示。
//   内訳＝見積のような編集可能な明細表（伴走支援サポート費など行を追加できる）。）
// 用途区分（助成金: A=カードリーダー / B=接続サポート等経費 / X=対象外）
const RCPT_KINDS=[["A","カードリーダー"],["B",SUPPORT_FEE_LABEL],["X","対象外(送料等)"]];
// 送料らしい品名の手がかり（用途区分の付け間違いを見つけるためだけに使う）
const RCPT_SHIP_WORDS=["送料","配送","レターパック","ゆうパック"];
// 助成金の取りこぼし・過大申請の注意を作る（画面のみ・保存も印刷も止めない）。
// rows = [{kind,name,qty,price}] の素の配列。DOMに触らないので単体で検証できる
// ship: 領収証の出荷（送料の税基準の確認に使う・2026-11-12）。省くと送料の確認はしない
function receiptWarnings(rows, ship){
  const list=[];
  const rs=Array.isArray(rows)?rows:[];
  // ① B区分（接続サポート等経費）の入れ忘れ＝事業所の申請額がそのぶん丸ごと減る
  if(!rs.some(r=>(r&&r.kind)==="B")){
    list.push({
      head:`${SUPPORT_FEE_LABEL}（B）の行がありません。`,
      body:"伴走支援のサポート費などがある場合は「行を追加」で入れてください。入れ忘れると事業所の助成金申請額が減ります。",
    });
  }
  // ② 送料らしい行が対象外(X)以外＝申請額が過大になる
  const bad=rs.filter(r=>r && r.kind!=="X" && RCPT_SHIP_WORDS.some(w=>String(r.name||"").includes(w)));
  if(bad.length){
    list.push({
      head:"送料は助成金の対象外です。",
      body:`用途区分が「対象外」になっているか確認してください（該当: ${bad.map(r=>String(r.name||"")).join("・")}）。`,
    });
  }
  // ③ 送料が税抜の額のまま税込の列に入っている（是正前に記録した領収証を開いたとき）
  const shipWarn = ship ? receiptShippingWarning(rs, ship) : null;
  if(shipWarn) list.push({ head: shipWarn.head, body: shipWarn.body });
  return list;
}
function rcptRow(r){
  r=r||{};
  const opts=RCPT_KINDS.map(([v,l])=>`<option value="${v}"${(r.kind||"A")===v?" selected":""}>${l}</option>`).join("");
  return `<tr>
      <td class="rcpt-noprint"><select class="ri-kind">${opts}</select></td>
      <td><input class="ri-name" value="${esc(r.name||"")}">${r.note?`<div class="ri-note" style="font-size:11px;color:#6a5e48;margin-top:2px">${esc(r.note)}</div>`:""}</td>
      <td><input class="ri-qty num" type="number" min="0" step="1" value="${Number(r.qty)||0}"></td>
      <td><input class="ri-price num" type="number" min="0" step="1" value="${Number(r.price)||0}"></td>
      <td class="num ri-amt"></td>
      <td class="rcpt-noprint"><button type="button" class="ri-del" aria-label="行を削除"><i class="ti ti-x"></i></button></td>
    </tr>`;
}
// 領収証の明細の単価が税込か（事業所向け＝税込／認定パートナー向けの卸＝税抜）。
// renderReceipt が入れ、wireReceiptEditor が集計に使う（2026-09-13）
let rcptTaxIncluded = false;
// 領収証の出荷（注意書きで送料の税基準を確かめるため。renderReceipt が入れる・2026-11-12）
let rcptShipment = null;
// 書面の「担当」に出す担当営業。案件から引いて入れる（無ければ空のまま）
let docContactName = "";
let docNeedsContact = false;
// 書面に出す事業種別（cases.serviceType・2026-11-01）。助成金は事業種別ごとに申請するため、どの事業の請求・領収かを出す。
// 案件に事業種別が無い・出荷が案件に紐づいていないときは空＝行を出さない（これまでと同じ見た目）
let docServiceType = "";
// 担当営業と事業種別を、案件を1回読んで取る
async function caseInfoOf(s){
  if(!s || !s.caseId) return { rep: "", serviceType: "", kase: null };
  try{
    const cs = await getDoc(doc(db,"cases",s.caseId));
    const c = cs.exists() ? cs.data() : {};
    return { rep: c.assignedUserName || "", serviceType: typeof c.serviceType === "string" ? c.serviceType.trim() : "", kase: cs.exists() ? c : null };
  }catch(_){ return { rep: "", serviceType: "", kase: null }; }
}
// 請求書を出す（印刷/PDF・メール）ときの送料の確認（2026-11-12 レビュー中-1）。
// 事業所向けで送料が入っていて、まだ金額を直せる出荷だけ確かめる（ship-fee-rules.js の invoiceFeeConfirmText）。止めはしない
let docInvoiceShip = null;
// 受注がキャンセル済みのまま倉庫が発送した出荷の請求書を出すときの確認（2026-11-15）。受注は読み込み時に読む（いまの状態）
let docInvoiceOrder = null;
function confirmInvoiceCanceledOrder(){
  const ask = canceledOrderInvoiceConfirmText(docInvoiceShip, docInvoiceOrder);
  return !ask || confirm(ask);
}
// 後払いの案件で伴走支援がまだのときの確認（2026-12-26）。案件は書面の読み込み時に読む（caseInfoOf）
let docInvoiceCase = null;
function confirmInvoiceBeforeSupport(){
  const ask = invoiceBeforeSupportConfirmText(docInvoiceShip, docInvoiceCase);
  return !ask || confirm(ask);
}
function confirmInvoiceShipFee(){
  const ask = invoiceFeeConfirmText(docInvoiceShip);
  return !ask || confirm(ask);
}
// Ctrl+P（⌘P）か。印刷ボタンと同じ確認を通すため、ブラウザの印刷を止めて自前の印刷に回す（2026-11-13）。
// ブラウザのメニュー（ファイル → 印刷）からの印刷は止められないので、画面上の注意（invoiceFeeNoticeText）で知らせる
function isPrintShortcut(e){
  return !!e && !!(e.ctrlKey || e.metaKey) && !e.altKey && !e.shiftKey && String(e.key || "").toLowerCase() === "p";
}
// 発行するとき、担当営業が空なら知らせる（書面の「担当」欄が空のまま出るため）
function confirmContactFilled(what){
  if(!docNeedsContact || docContactName) return true;
  return confirm(`担当営業が入っていないため、${what}の「担当」欄が空欄になります。\n\n`
    + `案件に担当営業が割り当てられていないか、この出荷が案件に紐づいていません。\n`
    + `案件一覧から担当営業を設定すると入ります。\n\nこのまま進めますか？`);
}
function renderReceipt(s, st, saved, contactName){
  st = st || {};
  const taxIncl = priceIsTaxIncluded(s);
  rcptTaxIncluded = taxIncl;
  rcptShipment = s;
  // 明細: 発行を記録済みならその内容を復元（同じ領収証を再発行できる）。無ければ出荷から組み立てる
  let rowsInit;
  if(saved && Array.isArray(saved.items) && saved.items.length){
    rowsInit = saved.items.map(r=>({ kind:r.usage||"A", name:r.name||"", note:r.note||"", qty:Number(r.qty)||0, price:Number(r.unitPrice)||0 }));
  }else{
    // 初期明細＝出荷の商品＋送料（X:対象外。事業所向けは税込に直した額・2026-11-12）。あとから編集・行追加できる。
    // 🔴 区分は品番から自動で振る（2026-09-13）。振り分けの正本は subsidy-amounts.js（2026-11-12 共通化）
    rowsInit = receiptRowsFromShipment(s);
  }
  const rcptNo=(s.soNumber||"").replace(/^SH/,"RCPT");
  const toName = s.shipType==="dropship" ? (s.partnerName||"") : (s.company||s.officeName||"");
  // 宛先の住所（見本の書式に合わせて記載。入っていない出荷では出さない）
  const toAddr = [s.postal?`〒${esc(s.postal)}`:"", esc(s.address||"")].filter(Boolean).join(" ");
  const issuerName = st.invoiceIssuerName || "NPO法人タダカヨ";
  const regNo = st.invoiceRegNo || "";
  const regLine = regNo
    ? `登録番号: <strong>${esc(regNo)}</strong>`
    : `<span style="color:#b84a4a">登録番号: 未登録（設定で登録してください）</span>`;
  // 発行日＝入金日（2026-10-15〜）。記録済みならその発行日（再発行しても同じ日付）→ 最後の入金日 → 今日
  const issueDate = saved?.issuedAt ? esc(saved.issuedAt) : esc(receiptDateOf(s) || today);
  // 領収金額（2026-08-12 変更）: 明細合計の従属値ではなく「実際に受け取った額」を初期値にする。
  // 純入金（入金−返金）と請求額（充当後）の小さい方＝過入金は領収額に含めない・一部入金はその額で内金として出す。
  const net = netPaidOf(s), billable = billableInclOf(s);
  const autoAmount = Math.max(0, Math.min(net, billable));
  const initAmount = Number(saved?.amountIncl)>0 ? Number(saved.amountIncl) : autoAmount;
  const isPartial = autoAmount>0 && autoAmount<billable;
  const overpay = Math.max(0, net-billable);
  const noteText = saved?.note || (isPartial
    ? `介護情報基盤の導入（カードリーダー・${SUPPORT_FEE_LABEL}）の内金として`
    : `介護情報基盤の導入（カードリーダー・${SUPPORT_FEE_LABEL}）として`);
  const sealSrc = st.poSealImage || "/images/seal-tadakayo.png";
  return `
    <div class="inv">
      <div class="doc-head"><div></div>
        <div class="issuer-wrap">
          <div class="issuer"><div class="org">${esc(issuerName)}</div>介護情報基盤伴走支援事業<br>${regLine}<br>${issuerContactHtml(st, contactName)}kjk-staff@tadakayo.jp<br>発行日: ${issueDate}</div>
          <img class="seal-kaku-img" src="${sealSrc}" alt="タダカヨの角印">
        </div></div>
      <h1 class="inv-title">領　収　証</h1>
      <div class="to">${esc(toName)} 御中</div>
      ${docServiceType ? `<div class="meta">事業種別: ${esc(docServiceType)}</div>` : ""}
      <div class="meta">領収証番号: ${esc(rcptNo)}　／　関連請求書番号: ${esc(invoiceNoOf(s))}　／　対応出荷: ${esc(s.soNumber)}（${esc(s.shipDate||"")}）</div>
      ${toAddr ? `<div class="meta">${toAddr}</div>` : ""}
      <div class="grand">領収金額（税込）　<strong id="rcptTotal">${yen(initAmount)}</strong></div>
      <!-- 実入金との突き合わせ。画面だけの案内で印刷には出さない -->
      <div class="rcpt-noprint" id="rcptPayInfo" style="font-size:12px;color:var(--muted);margin:6px 0 0;line-height:1.8">
        入金合計 ${yen(payListOf(s).reduce((a,p)=>a+(Number(p.amount)||0),0))}
        ${(Array.isArray(s.refunds)?s.refunds:[]).length?`／返金 −${yen((s.refunds||[]).reduce((a,r)=>a+(Number(r.amount)||0),0))}`:""}
        ／純入金 <strong>${yen(net)}</strong>　／　請求額（充当後）${yen(billable)}
        ${Number(s.creditApplied)>0?`（過入金の充当 −${yen(Number(s.creditApplied))} 済み）`:""}
        <br>領収金額は実入金から自動で入れています（純入金と請求額の小さい方）。必要なら下の入力欄で直せます。
        ${isPartial?`<br><strong style="color:#c87a1f">一部入金のため「内金として」で発行します（請求額との差 ${yen(billable-autoAmount)}）</strong>`:""}
        ${overpay>0?`<br><strong style="color:#c87a1f">過入金 ${yen(overpay)} は領収金額に含めていません（次回請求への充当または返金の対象）</strong>`:""}
        <div style="display:flex;align-items:center;gap:8px;margin-top:6px;flex-wrap:wrap">
          <label for="rcptAmountInput">領収金額（税込・円）</label>
          <input id="rcptAmountInput" type="number" min="0" step="1" value="${initAmount}"
                 data-credit="${Number(s.creditApplied)||0}" data-billable="${billable}"
                 style="width:140px;padding:8px;min-height:40px;border:1px solid var(--line);border-radius:6px">
          <button type="button" id="rcptAmountAuto" class="btn btn-secondary" data-v="${autoAmount}" style="font-size:12px;padding:6px 10px">実入金に戻す（${yen(autoAmount)}）</button>
          <button type="button" id="rcptAmountItems" class="btn btn-secondary" style="font-size:12px;padding:6px 10px">明細合計に合わせる</button>
          <span id="rcptDiffInfo"></span>
        </div>
      </div>
      <p style="margin:14px 0 4px">但　<span id="rcptNoteText">${esc(noteText)}</span></p>
      <p style="margin:4px 0 12px">上記正に領収いたしました。</p>
      <!-- 明細合計と領収金額がずれる理由（過入金の充当・内金）は書面にも印字する -->
      <p id="rcptAdjNote" style="margin:0 0 10px;font-size:12px;color:var(--muted)"></p>
      <table class="items rcpt-items"><thead><tr>
        <th class="rcpt-noprint" style="width:150px">用途区分</th>
        <th>品名（型名・用途）</th>
        <th style="width:60px">数量</th>
        <th style="width:104px">単価(${taxIncl?"税込":"税抜"})</th>
        <th style="width:116px">金額(${taxIncl?"税込":"税抜"})</th>
        <th class="rcpt-noprint" style="width:38px"></th>
      </tr></thead>
        <tbody id="rcptItems">${rowsInit.map(rcptRow).join("")}</tbody></table>
      <div class="rcpt-noprint" style="margin:6px 0 2px"><button type="button" id="rcptAddRow" class="btn btn-secondary" style="font-size:12px;padding:5px 10px"><i class="ti ti-plus"></i> 行を追加</button></div>
      <!-- 助成金の取りこぼし・過大申請の注意。画面だけの案内で印刷には出さない（保存・印刷は止めない） -->
      <div class="rcpt-noprint" id="rcptGuard" style="font-size:12px;line-height:1.8;margin:6px 0 0"></div>
      <div style="display:flex;gap:20px;align-items:flex-start">
        <table class="po-sum rcpt-sum" style="flex:1"><thead><tr><th>区分</th><th class="num">税抜</th><th class="num">消費税(10%)</th><th class="num">税込</th></tr></thead>
        <tbody>
          <tr><td class="lbl">カードリーダー費の合計（対象A）</td><td class="num" id="aExcl">¥0</td><td class="num" id="aTax">¥0</td><td class="num" id="aIncl">¥0</td></tr>
          <tr><td class="lbl">${SUPPORT_FEE_TOTAL_LABEL}</td><td class="num" id="bExcl">¥0</td><td class="num" id="bTax">¥0</td><td class="num" id="bIncl">¥0</td></tr>
          <!-- 助成金の申請対象額。事業所が申請書に書き写す額なので、書面（印刷・メール添付）にも出す（2026-09-30 次田さん指示） -->
          <tr><td class="lbl">助成金の申請対象額（A＋B・税込）</td><td class="num"></td><td class="num"></td><td class="num"><strong id="abIncl">¥0</strong></td></tr>
          <tr id="xRow" style="display:none"><td class="lbl">対象外（送料等）</td><td class="num" id="xExcl">¥0</td><td class="num" id="xTax">¥0</td><td class="num" id="xIncl">¥0</td></tr>
          <tr class="grand"><td class="lbl">明細合計（税込）</td><td class="num"></td><td class="num"></td><td class="num"><strong id="rcptGrand">¥0</strong></td></tr>
        </tbody></table>
        <div id="rcptStamp" style="display:none;border:1px solid var(--muted);width:120px;height:80px;align-items:center;justify-content:center;text-align:center;font-size:11px;color:var(--muted)">収入印紙<br>（5万円以上を紙で<br>発行する場合に貼付）</div>
      </div>
      <p style="font-size:11px;color:var(--muted);margin-top:8px">※ 助成金の申請額は「カードリーダー費の合計（対象A・税込）」＋「${SUPPORT_FEE_LABEL}の合計（対象B・税込）」です（対象外の送料等は申請対象に含みません）。カードリーダーはマイナ資格確認アプリ対応品です。</p>
      <div class="footer">${esc(issuerName)}　介護情報基盤伴走支援事業${regNo?`　登録番号 ${esc(regNo)}`:""}</div>
    </div>`;
}

// ===== 返金明細書（2026-08-12 追加）=====
// 過入金の返金・返品やキャンセルに伴う返金の「相手に渡す証憑」。
// 領収証と違い当方が支払う側の書面なので、金額の内訳（請求額・入金額・返金額）を並べて経緯が追えるようにする。
function renderRefundStatement(s, st){
  st = st || {};
  const refunds = Array.isArray(s.refunds) ? s.refunds : [];
  const paid = payListOf(s).reduce((a,p)=>a+(Number(p.amount)||0),0);
  const refundTotal = refunds.reduce((a,r)=>a+(Number(r.amount)||0),0);
  const billable = billableInclOf(s);
  const stNo = (s.soNumber||"").replace(/^SH/,"RFND");
  const toName = s.shipType==="dropship" ? (s.partnerName||"") : (s.company||s.officeName||"");
  const issuerName = st.invoiceIssuerName || "NPO法人タダカヨ";
  const regNo = st.invoiceRegNo || "";
  const issueDate = s.refundStatementIssuedAt ? esc(s.refundStatementIssuedAt) : today;
  const lastDate = refunds.length ? (refunds[refunds.length-1].date||"") : "";
  const rows = refunds.map(r=>`<tr>
      <td>${esc(r.date||"")}</td>
      <td>${esc(r.method||"振込")}</td>
      <td>${esc(r.note||"")}</td>
      <td class="num">${yen(Number(r.amount)||0)}</td>
    </tr>`).join("");
  return `
    <div class="inv">
      <div class="doc-head"><div></div>
        <div class="issuer-wrap">
          <div class="issuer"><div class="org">${esc(issuerName)}</div>介護情報基盤伴走支援事業<br>${regNo?`登録番号: <strong>${esc(regNo)}</strong>`:""}<br>kjk-staff@tadakayo.jp<br>発行日: ${issueDate}</div>
          <img class="seal-kaku-img" src="${st.poSealImage || "/images/seal-tadakayo.png"}" alt="タダカヨの角印">
        </div></div>
      <h1 class="inv-title">返 金 明 細 書</h1>
      <div class="to">${esc(toName)} 御中</div>
      <div class="meta">返金明細書番号: ${esc(stNo)}　／　対応出荷: ${esc(s.soNumber)}（${esc(s.shipDate||"")}）　／　請求書番号: ${esc((s.soNumber||"").replace(/^SH/,"INV"))}</div>
      <p style="margin:16px 0 6px">下記のとおりご返金いたしましたので、ご連絡申し上げます。</p>
      <div class="grand">返金金額（税込）　<strong>${yen(refundTotal)}</strong></div>
      <table class="items" style="margin-top:10px"><thead><tr>
        <th style="width:120px">返金日</th><th style="width:110px">返金方法</th><th>摘要</th><th style="width:130px">金額（税込）</th>
      </tr></thead>
      <tbody>${rows || `<tr><td colspan="4">返金の記録がありません</td></tr>`}</tbody></table>
      <table class="po-sum" style="margin-top:10px"><tbody>
        <tr><td class="lbl">ご請求金額（税込）</td><td class="num">${yen(billable)}</td></tr>
        <tr><td class="lbl">ご入金額（税込・合計）</td><td class="num">${yen(paid)}</td></tr>
        <tr><td class="lbl">返金額（税込・合計）</td><td class="num">−${yen(refundTotal)}</td></tr>
        <tr class="grand"><td class="lbl">差引後のご入金額（税込）</td><td class="num"><strong>${yen(paid-refundTotal)}</strong></td></tr>
      </tbody></table>
      <p style="font-size:12px;color:var(--muted);margin-top:10px">※ 本書は当方からのご返金の明細です（領収証ではありません）。${lastDate?`最終の返金日は ${esc(lastDate)} です。`:""}お振込の場合、着金までお時間をいただくことがあります。</p>
      <div class="footer">${esc(issuerName)}　介護情報基盤伴走支援事業${regNo?`　登録番号 ${esc(regNo)}`:""}　／　お問い合わせ: kjk-staff@tadakayo.jp</div>
    </div>`;
}
// 返金明細書の発行記録（誰にいつ何円の明細を出したかを出荷側に残す）
async function saveRefundStatementIssue(s, shipmentId, userEmail){
  const btn=document.getElementById("rfSaveBtn");
  const info=document.getElementById("rfSaveInfo");
  const refunds = Array.isArray(s.refunds)?s.refunds:[];
  const amount = refunds.reduce((a,r)=>a+(Number(r.amount)||0),0);
  if(!(amount>0)){ if(info) info.textContent="返金の記録がありません"; return; }
  const no=(s.soNumber||"").replace(/^SH/,"RFND");
  const issuedAt=todayJst();
  btn.disabled=true;
  try{
    await updateDoc(doc(db,"shipments",shipmentId),{
      refundStatementNo:no, refundStatementIssuedAt:issuedAt, refundStatementIssuedBy:userEmail,
      refundStatementAmount:amount, updatedAt:serverTimestamp(),
    });
    if(info) info.textContent=`発行を記録しました（${no}・${issuedAt}・${yen(amount)}）`;
    btn.innerHTML='<i class="ti ti-device-floppy"></i> 記録を更新';
  }catch(e){ if(info) info.textContent=`記録に失敗: ${e.message}`; }
  finally{ btn.disabled=false; }
}

// 入金・返金・充当の共通計算（supply.js と同じ考え方。帳票側でも実入金を扱うため最小限だけ持つ）
function payListOf(s){
  if(Array.isArray(s.payments) && s.payments.length) return s.payments;
  if(Number(s.paymentAmount)>0) return [{ amount:Number(s.paymentAmount), date:s.paidAt||"" }];
  return [];
}
// 領収証の発行日＝入金日（2026-10-15 次田さん決定）。入金が複数あるときは最後の入金日。
// 入金の記録が無い出荷は null（呼び出し側で今日にする）
function receiptDateOf(s){
  const ds = payListOf(s).map(p=>String(p.date||"")).filter(d=>/^\d{4}-\d{2}-\d{2}$/.test(d)).sort();
  if(ds.length) return ds[ds.length-1];
  return /^\d{4}-\d{2}-\d{2}$/.test(String(s.paidAt||"")) ? String(s.paidAt) : null;
}
function netPaidOf(s){
  const paid=payListOf(s).reduce((a,p)=>a+(Number(p.amount)||0),0);
  const ref=(Array.isArray(s.refunds)?s.refunds:[]).reduce((a,r)=>a+(Number(r.amount)||0),0);
  return paid-ref;
}
// 請求額（税込・過入金の充当後）＝相手に実際に支払ってもらう額。
// 税基準（事業所向け＝税込／認定パートナー向け＝税抜）は invoiceTotals に任せる
function billableInclOf(s){
  return Math.max(0, invoiceTotals(s).payable);
}

// 領収証の明細表を編集可能にし、用途区分A/B/対象外ごとの税込小計・領収金額・収入印紙欄を自動再計算する
function wireReceiptEditor(){
  const tbody=document.getElementById("rcptItems"); if(!tbody) return;
  const set=(id,v)=>{ const el=document.getElementById(id); if(el) el.textContent=yen(v); };
  // 単価が税込のときは足さずに割り戻す。税抜のときは従来どおり10%を足す
  const { incl, taxOf, exclOf } = taxFnsOf(rcptTaxIncluded); // 丸め方の正本は subsidy-amounts.js
  const amtInput=document.getElementById("rcptAmountInput");
  let itemsTotal=0;
  // 領収金額は明細合計と別建て（実入金を初期値にしている）。ズレは画面上で知らせる
  function syncAmount(){
    const v=Math.max(0, Number(amtInput?.value)||0);
    set("rcptTotal", v);
    const diff=v-itemsTotal;
    const info=document.getElementById("rcptDiffInfo");
    if(info) info.innerHTML = diff===0
      ? `<span style="color:#5a8a3a">明細合計と一致</span>`
      : `<strong style="color:#c87a1f">明細合計との差 ${diff>0?"+":"−"}${yen(Math.abs(diff))}</strong>`;
    // 書面に出す注記: 不足分は「過入金の充当」→ 残りは「内金」の順で説明する
    const note=document.getElementById("rcptAdjNote");
    if(note){
      const credit=Number(amtInput?.dataset.credit)||0;
      const short=itemsTotal-v;
      const parts=[];
      if(short>0 && credit>0) parts.push(`上記明細のうち ${yen(Math.min(short,credit))} は、過入金のお預かり分を充当させていただきました。`);
      const rest=short-Math.min(Math.max(short,0),credit);
      if(rest>0) parts.push(`今回のご入金分を内金として領収いたしました（残額 ${yen(rest)}）。`);
      if(short<0) parts.push(`領収金額が明細合計を上回っています（差 ${yen(-short)}）。明細をご確認ください。`);
      note.textContent = parts.length ? "※ "+parts.join(" ") : "";
    }
    const stamp=document.getElementById("rcptStamp"); if(stamp) stamp.style.display = v>=50000 ? "flex" : "none";
  }
  // 注意書きの描画。気づける形にするだけで、保存も印刷も止めない
  function renderGuard(rows){
    const box=document.getElementById("rcptGuard"); if(!box) return;
    const list=receiptWarnings(rows, rcptShipment);
    box.innerHTML = list.map(w=>
      `<div style="color:#c87a1f"><i class="ti ti-alert-triangle"></i> <strong>${esc(w.head)}</strong>${esc(w.body)}</div>`
    ).join("");
  }
  function recompute(){
    const sub={A:0,B:0,X:0};
    const rows=[];
    tbody.querySelectorAll("tr").forEach(tr=>{
      const k=tr.querySelector(".ri-kind")?.value||"A";
      const q=Number(tr.querySelector(".ri-qty")?.value)||0;
      const p=Number(tr.querySelector(".ri-price")?.value)||0;
      rows.push({kind:k, name:tr.querySelector(".ri-name")?.value||"", qty:q, price:p});
      const amt=q*p; sub[k]=(sub[k]||0)+amt;
      const cell=tr.querySelector(".ri-amt"); if(cell) cell.textContent=yen(amt);
    });
    set("aExcl",exclOf(sub.A)); set("aTax",taxOf(sub.A)); set("aIncl",incl(sub.A));
    set("bExcl",exclOf(sub.B)); set("bTax",taxOf(sub.B)); set("bIncl",incl(sub.B));
    // 助成金の申請対象額＝A(税込)＋B(税込)。表示中の aIncl・bIncl と同じ丸め方で足す
    set("abIncl", incl(sub.A)+incl(sub.B));
    renderGuard(rows);
    const xRow=document.getElementById("xRow"); if(xRow) xRow.style.display = sub.X>0 ? "" : "none";
    set("xExcl",exclOf(sub.X)); set("xTax",taxOf(sub.X)); set("xIncl",incl(sub.X));
    itemsTotal=incl(sub.A)+incl(sub.B)+incl(sub.X);
    set("rcptGrand",itemsTotal);
    syncAmount();
  }
  if(amtInput){
    amtInput.addEventListener("input", syncAmount);
    const auto=document.getElementById("rcptAmountAuto");
    const toItems=document.getElementById("rcptAmountItems");
    if(auto) auto.addEventListener("click", ()=>{ amtInput.value=String(auto.dataset.v||amtInput.dataset.auto||0); syncAmount(); });
    if(toItems) toItems.addEventListener("click", ()=>{ amtInput.value=String(itemsTotal); syncAmount(); });
  }
  tbody.addEventListener("input", recompute);
  tbody.addEventListener("change", recompute);
  tbody.addEventListener("click", e=>{ const b=e.target.closest(".ri-del"); if(b){ b.closest("tr").remove(); recompute(); } });
  const add=document.getElementById("rcptAddRow");
  if(add) add.addEventListener("click", ()=>{
    tbody.insertAdjacentHTML("beforeend", rcptRow({kind:"B",name:"",qty:1,price:0}));
    recompute();
    const last=tbody.querySelector("tr:last-child .ri-name"); if(last) last.focus();
  });
  recompute();
}

// 領収証の発行記録: 画面の明細・但し書き・用途区分の集計を receipts/{出荷ID} にスナップショット保存し、
// 出荷側にも発行日を書き戻す（誰にいつ何を発行したか後から確認でき、再発行も同じ内容で出せる）
function collectReceiptSnapshot(){
  const tbody=document.getElementById("rcptItems");
  // 表示の「−¥29,500」（全角のマイナス記号）も負の数として読む（Codex P1・2026-09-30）
  const num=(t)=>Number(String(t||"").replace(/[−–]/g,"-").replace(/[^0-9-]/g,""))||0;
  const items=[...(tbody?tbody.querySelectorAll("tr"):[])].map(tr=>({
    usage: tr.querySelector(".ri-kind")?.value||"A",
    name: tr.querySelector(".ri-name")?.value||"",
    note: tr.querySelector(".ri-note")?.textContent||"",
    qty: Number(tr.querySelector(".ri-qty")?.value)||0,
    unitPrice: Number(tr.querySelector(".ri-price")?.value)||0,
  })).filter(r=>r.name||r.qty);
  return {
    items,
    usageTotalsIncl: {
      A: num(document.getElementById("aIncl")?.textContent),
      B: num(document.getElementById("bIncl")?.textContent),
      X: num(document.getElementById("xIncl")?.textContent),
    },
    // 領収金額は明細合計ではなく画面の領収金額（実入金を初期値にした値）を保存する
    amountIncl: Number(document.getElementById("rcptAmountInput")?.value)||num(document.getElementById("rcptTotal")?.textContent),
    itemsTotalIncl: num(document.getElementById("rcptGrand")?.textContent),
    note: document.getElementById("rcptNoteText")?.textContent || "",
  };
}
// opts.snap: 送付PDFを作った時点で取った明細（メール送信後の記録で使う。送ったPDFと記録を一致させる）
// opts.skipContactCheck: メール送信側で連絡先の確認を済ませている場合に二重で聞かない
// 戻り値: 記録できたら true
async function saveReceiptIssue(s, shipmentId, userEmail, opts={}){
  if(!opts.skipContactCheck && !confirmContactFilled("この領収証")) return false;
  const btn=document.getElementById("rcptSaveBtn");
  const info=document.getElementById("rcptSaveInfo");
  const snap=opts.snap||collectReceiptSnapshot();
  if(!(snap.amountIncl>0)){ if(info) info.textContent="金額が0円です（明細を入力してください）"; return false; }
  const rcptNo=(s.soNumber||"").replace(/^SH/,"RCPT");
  const issuedAt=receiptDateOf(s)||todayJst();   // 発行日＝入金日
  if(btn) btn.disabled=true;
  let ok=false;
  try{
    await setDoc(doc(db,"receipts",shipmentId),{
      receiptNo: rcptNo, shipmentId, soNumber:s.soNumber||"",
      billToName: s.shipType==="dropship" ? (s.partnerName||"") : (s.company||s.officeName||""),
      billToEmail: s.partnerEmail||"",
      // 実入金との関係も残す（あとで「なぜこの金額で出したか」を追えるようにする）
      netPaid: netPaidOf(s), billableIncl: billableInclOf(s),
      isPartial: snap.amountIncl < billableInclOf(s),
      ...snap, issuedAt, issuedBy:userEmail, updatedAt:serverTimestamp(),
    },{merge:true});
    await updateDoc(doc(db,"shipments",shipmentId),{
      receiptNo: rcptNo, receiptIssuedAt:issuedAt, receiptIssuedBy:userEmail,
      receiptAmountIncl:snap.amountIncl, updatedAt:serverTimestamp(),
    });
    // 画面内の状態も更新（メール送信後の記録でも、以後「記録を更新」の扱いになる）
    s.receiptNo=rcptNo; s.receiptIssuedAt=issuedAt; s.receiptIssuedBy=userEmail; s.receiptAmountIncl=snap.amountIncl;
    if(info){ info.textContent=`発行を記録しました（${rcptNo}・${issuedAt}・${yen(snap.amountIncl)}）`; info.style.color=""; } // 記録待ちの注意の色を戻す
    if(btn) btn.innerHTML='<i class="ti ti-device-floppy"></i> 記録を更新';
    ok=true;
  }catch(e){ if(info) info.textContent=`記録に失敗: ${e.message}`; }
  finally{ if(btn) btn.disabled=false; }
  return ok;
}

const TITLES={po:"発注書 ",ship:"送付状 ",letterpack:"宛名 ",plabel:"宛名 ",invoice:"請求書 ",receipt:"領収証 ",refund:"返金明細書 "};

// ===== 帳票のメール送付（請求書・領収証）=====
// いま画面に出ている帳票をそのままPDF化して、請求先へ添付メールで送る（2026-09-01 新設）。
// 今までメールで送れるのは経理への報告だけで、請求先には印刷して渡すしかなかった。
// ・PDFは経理報告と同じ html2pdf（画面の見た目のまま添付される）
// ・送信は sendPartnerMail（添付対応版）。出荷に invoiceMailedAt / receiptMailedAt が残る
// ・宛先の初期値: 認定パートナーへの請求なら partnerEmail（ドキュメントIDがメールアドレス）
const MAIL_DOC_LABEL = { invoice: "請求書", receipt: "領収証" };

function mailDocTemplate(kind, s, st){
  const label = MAIL_DOC_LABEL[kind];
  const toName = s.shipType === "dropship" || s.partnerEmail
    ? (s.partnerName || s.company || s.officeName || "")
    : (s.company || s.officeName || "");
  const issuerName = st.invoiceIssuerName || "NPO法人タダカヨ";
  const lines = kind === "invoice"
    ? `平素より大変お世話になっております。\n` +
      `出荷（${s.soNumber || ""}）の請求書をPDFにてお送りいたします。\n` +
      `お支払期限・お振込先はPDFに記載しております。ご確認のほどよろしくお願い申し上げます。\n\n` +
      (payerCodeOf(s) ? `【お振込のときのお願い】\nご依頼人名の前に「${payerCodeOf(s)}」を付けてください（例：${payerCodeOf(s)} ユ）○○○○）。\n` +
      `似たお名前の法人さまが多いため、どの請求書へのお振込みかを確かめるためのお願いです。` : "")
    : `平素より大変お世話になっております。\n` +
      `ご入金を確認いたしましたので、領収証（出荷 ${s.soNumber || ""}）をPDFにてお送りいたします。\n` +
      `助成金の申請書類としてもご利用いただけます。`;
  return {
    subject: `【${issuerName}】${label}のご送付（${s.soNumber || ""}）`,
    body: `${toName} 御中\n\n${lines}\n\n` +
      `ご不明な点は、このメールへの返信でお気軽にお尋ねください。\n\n` +
      `${issuerName} 介護情報基盤伴走支援事業\nkjk-staff@tadakayo.jp`,
  };
}

// 画面の #body を「印刷と同じ見え方」に整えた複製にして返す。
// 複製側で input/select を確定値の文字に置き換え、編集専用（.rcpt-noprint）の要素を取り除く。
// cloneNode は属性しか写さない（入力中の値は写らない）ので、値は元の要素から読む。
export function printableClone(){
  const src = document.getElementById("body");
  const clone = src.cloneNode(true);
  const srcIn = src.querySelectorAll("input, select, textarea");
  const dstIn = clone.querySelectorAll("input, select, textarea");
  dstIn.forEach((el, i) => {
    const o = srcIn[i];
    const span = document.createElement("span");
    let text = !o ? "" : (o.tagName === "SELECT" ? (o.options[o.selectedIndex]?.text || "") : o.value);
    // 単価は金額表記、数量は3桁区切り（生の数字「14500」「-29500」のまま出さない・2026-09-30）
    if (el.classList.contains("ri-price")) text = yen(Number(text) || 0);
    else if (el.classList.contains("ri-qty")) text = (Number(text) || 0).toLocaleString("ja-JP");
    span.textContent = text;
    if (el.classList.contains("num")) { span.className = "num"; span.style.display = "block"; span.style.textAlign = "right"; }
    el.replaceWith(span);
  });
  clone.querySelectorAll(".rcpt-noprint").forEach((n) => n.remove());
  // html2canvas は描画済みのDOMが要るので、画面外に置いて渡す
  // A4 の本文幅（210mm − 左右8mm）より少し狭く固定する。画面の幅で描くと右端（角印・枠・表）が切れていた（2026-09-30）
  clone.style.width = "190mm";
  clone.style.boxSizing = "border-box";
  const holder = document.createElement("div");
  holder.style.cssText = "position:fixed;left:-10000px;top:0;width:190mm;background:#fff";
  holder.appendChild(clone);
  document.body.appendChild(holder);
  return { clone, cleanup: () => holder.remove() };
}

// 宛先は「認定パートナー → 出荷の送付先メール → 案件の担当者メール」の順で自動で入れる。
// 入れたあとも画面で直せる（先方の担当が変わることがあるため）。
async function defaultMailTo(d){
  if(d.partnerEmail) return d.partnerEmail;
  if(d.email) return d.email;
  if(d.contactEmail) return d.contactEmail;
  if(d.caseId){
    try{
      const cs = await getDoc(doc(db,"cases",d.caseId));
      if(cs.exists()) return cs.data().contactEmail || "";
    }catch(_){ /* 案件が消えていても送付自体は手入力で続けられる */ }
  }
  return "";
}

// 支援報告書は別ページ（report.html）で作っている。スタイルごと正しくPDFにするため、
// 画面外に置いた iframe でそのページを開き、中で html2pdf を走らせて base64 を受け取る。
// mode=client を付けているので、社内の対応履歴は載らない。
function buildReportPdf(caseId){
  return new Promise((resolve, reject)=>{
    const ifr=document.createElement("iframe");
    ifr.style.cssText="position:fixed;left:-10000px;top:0;width:820px;height:1400px;border:0";
    ifr.src=`/report.html?id=${encodeURIComponent(caseId)}&mode=client`;
    let finished=false;
    const finish=(fn,v)=>{ if(finished) return; finished=true; clearTimeout(timer); ifr.remove(); fn(v); };
    const timer=setTimeout(()=>finish(reject,new Error("支援報告書の読み込みに時間がかかっています。もう一度お試しください")), 40000);
    ifr.onload=async ()=>{
      try{
        const w=ifr.contentWindow;
        // ログイン確認と案件の読み込みが終わるまで待つ（最大30秒）
        for(let i=0;i<60 && !w.__reportReady;i++) await new Promise(r=>setTimeout(r,500));
        if(!w.__reportReady) throw new Error("支援報告書を作れませんでした（案件が見つからない可能性があります）");
        finish(resolve, await w.__reportPdf());
      }catch(e){ finish(reject, e); }
    };
    ifr.onerror=()=>finish(reject,new Error("支援報告書の画面を開けませんでした"));
    document.body.appendChild(ifr);
  });
}

// 助成金申請の手順（A4・6ページ）に差し込む値。領収証画面に表示中の金額をそのまま読む（ここでは計算しない）
function subsidyGuideData(d){
  // 請求書から送るとき（領収証の明細欄が無い）は、出荷の明細から A・B を出す（領収証と同じ振り分け: 2026-10-01）
  if(!document.querySelector("#rcptItems tr")){
    // 振り分け・丸めは subsidy-amounts.js の guideAmountsFromShipment（領収証画面の sub.A / sub.B と同じ計算）
    const g = guideAmountsFromShipment(d);
    return { corpName: d.company || "", officeName: d.officeName || "", rcptNo: "RCPT-" + String(d.soNumber || "").replace(/^SH-/, ""),
             aIncl: g.aIncl, bIncl: g.bIncl, units: g.units, readerName: g.readerName, fromInvoice: true };
  }
  const yenNum = (id) => Number(String(document.getElementById(id)?.textContent || "").replace(/[−–]/g, "-").replace(/[^\d-]/g, "")) || 0;
  const aRows = [...document.querySelectorAll("#rcptItems tr")].filter(tr => (tr.querySelector(".ri-kind")?.value || "A") === "A");
  const units = aRows.reduce((n, tr) => n + (Number(tr.querySelector(".ri-qty")?.value) || 0), 0);
  const readerName = aRows.map(tr => tr.querySelector(".ri-name")?.value || "").filter(Boolean).join("／");
  return { corpName: d.company || "", officeName: d.officeName || "", rcptNo: d.receiptNo || ("RCPT-" + (d.soNumber || "")),
           aIncl: yenNum("aIncl"), bIncl: yenNum("bIncl"), units, readerName };
}

function setupMailDoc(kind, d, st, userEmail){
  const btn = document.getElementById("mailDocBtn");
  if(!btn) return;
  btn.style.display = "inline-flex";
  btn.innerHTML = `<i class="ti ti-mail-forward"></i> ${MAIL_DOC_LABEL[kind]}をメールで送付`;
  const modal = document.getElementById("mailDocModal");
  const close = ()=>{ modal.style.display = "none"; };
  document.getElementById("mailDocClose").onclick = close;
  document.getElementById("mailDocCancel").onclick = close;
  modal.onclick = (e)=>{ if(e.target === modal) close(); };

  btn.onclick = async ()=>{
    const t = mailDocTemplate(kind, d, st);
    document.getElementById("mailDocTitle").textContent = `${MAIL_DOC_LABEL[kind]}をメールで送付（${d.soNumber || ""}）`;
    const sentAt = kind === "invoice" ? d.invoiceMailedAt : d.receiptMailedAt;
    const sentTo = kind === "invoice" ? d.invoiceMailedTo : d.receiptMailedTo;
    document.getElementById("mailDocSummary").innerHTML =
      `請求先: <strong>${esc(d.shipType === "dropship" || d.partnerEmail ? (d.partnerName || d.partnerEmail || "") : (d.company || d.officeName || ""))}</strong>`
      + (sentAt ? `<br><span style="color:#c87a1f">この${MAIL_DOC_LABEL[kind]}は ${esc(sentAt)} に ${esc(sentTo || "")} へ送付済みです（再送になります）</span>` : "");
    document.getElementById("mailDocTo").value = await defaultMailTo(d);
    document.getElementById("mailDocCc").value = "";
    document.getElementById("mailDocSubject").value = t.subject;
    document.getElementById("mailDocBody").value = t.body;
    const rWrap=document.getElementById("mailDocReportWrap");
    const rChk=document.getElementById("mailDocReport");
    if(rWrap) rWrap.style.display = (kind === "invoice" && d.caseId) ? "" : "none";
    if(rChk) rChk.checked = false;
    // 請求書・領収証とも助成金申請の手順を同封できる。既定はオン（2026-09-30 次田さん「付けるがデフォルト、付けないもできる」、
    // 2026-10-01 請求書にも同封する運用に）
    const gWrap=document.getElementById("mailDocGuideWrap");
    const gChk=document.getElementById("mailDocGuide");
    const guideOk = kind === "receipt" || kind === "invoice";
    if(gWrap) gWrap.style.display = guideOk ? "" : "none";
    if(gChk) gChk.checked = guideOk;
    // お振込方法のご案内は請求書のときだけ。既定はオン（2026-10-03）
    const fWrap=document.getElementById("mailDocFurikomiWrap");
    const fChk=document.getElementById("mailDocFurikomi");
    if(fWrap) fWrap.style.display = kind === "invoice" ? "" : "none";
    if(fChk) fChk.checked = kind === "invoice";
    const fPrev=document.getElementById("mailDocFurikomiPreview");
    if(fPrev) fPrev.onclick = (ev)=>{ ev.preventDefault();
      const w=window.open("", "_blank"); if(!w) return;
      w.document.write(`<!doctype html><meta charset="utf-8"><title>お振込方法のご案内</title><style>body{margin:0;background:#666;padding:16px}${FURIKOMI_STYLE}.fg{margin:0 auto;box-shadow:0 2px 10px rgba(0,0,0,.4)}</style>${renderFurikomiGuideHtml(d, st)}`);
      w.document.close(); };
    const gPrev=document.getElementById("mailDocGuidePreview");
    if(gPrev) gPrev.onclick = (ev)=>{ ev.preventDefault();
      const w=window.open("", "_blank"); if(!w) return;
      w.document.write(`<!doctype html><meta charset="utf-8"><title>助成金申請の手順</title><style>body{margin:0;background:#666;padding:16px}${SUBSIDY_GUIDE_STYLE}.sg{margin:0 auto}.sgp{margin:0 0 14px;box-shadow:0 2px 10px rgba(0,0,0,.4)}</style><base href="${location.origin}/">${renderSubsidyGuideHtml(subsidyGuideData(d))}`);
      w.document.close(); };
    document.getElementById("mailDocError").style.display = "none";
    modal.style.display = "flex";
  };

  document.getElementById("mailDocSend").onclick = async (e)=>{
    if(!confirmContactFilled(`この${MAIL_DOC_LABEL[kind]}`)) return;
    if(kind==="invoice" && !confirmInvoiceBeforeSupport()) return;
    if(kind==="invoice" && !confirmInvoiceCanceledOrder()) return;
    if(kind==="invoice" && !confirmInvoiceShipFee()) return;
    const to = normalizeEmail(document.getElementById("mailDocTo").value);
    const cc = normalizeEmail(document.getElementById("mailDocCc").value);
    const subject = document.getElementById("mailDocSubject").value.trim();
    const body = document.getElementById("mailDocBody").value;
    const err = document.getElementById("mailDocError");
    err.style.display = "none";
    if(!to || !subject || !body.trim()){ err.textContent = "宛先・件名・本文は必須です"; err.style.display = "block"; return; }
    const sendBtn = e.currentTarget; const orig = sendBtn.innerHTML;
    sendBtn.disabled = true;
    try{
      sendBtn.innerHTML = '<i class="ti ti-loader-2 ti-spin"></i> PDFを作成中...';
      // 領収証の編集用input・印刷対象外の列を落とすため、印刷時と同じ見た目に整えた複製をPDF化する
      // （html2canvas は @media print を適用しないので、画面の #body をそのまま渡すと編集UIが写る）
      const { clone, cleanup } = printableClone();
      let dataUri;
      // 領収証は、送るPDFと同じ瞬間の明細・金額を控えておく（送信後の「発行として記録」でこれを使う）
      const issueSnap = kind === "receipt" ? collectReceiptSnapshot() : null;
      // 請求書は、送るPDFに印字した発行日・支払期限を控えておく（送信後の「請求済にする」でこれを保存する）
      const invoiceDates = kind === "invoice" ? mailedInvoiceDatesOf(d, openedYmd) : null;
      try{
        // A4 1枚に収める（フッターだけが2ページ目に出ていた・2026-10-01）
        dataUri = await buildOnePagePdf(clone);
      }finally{ cleanup(); }
      const pdfBase64 = String(dataUri||"").split(",")[1] || "";
      if(!pdfBase64) throw new Error("PDFの生成に失敗しました");
      const filename = kind === "invoice"
        ? `${invoiceNoOf(d)}.pdf`
        : `${d.receiptNo || ("RCPT-" + (d.soNumber || id))}.pdf`;
      // 同封する書類（いまは支援報告書のみ）
      const extraAttachments = [];
      if(document.getElementById("mailDocReport")?.checked && d.caseId){
        sendBtn.innerHTML = '<i class="ti ti-loader-2 ti-spin"></i> 支援報告書を作成中...';
        const reportB64 = await buildReportPdf(d.caseId);
        if(!reportB64) throw new Error("支援報告書のPDFを作れませんでした");
        // 添付名は英数字にする（日本語はメール側で _ に置き換わるため）
        extraAttachments.push({ filename: `support-report-${d.soNumber || id}.pdf`, contentBase64: reportB64 });
      }
      if(kind === "invoice" && document.getElementById("mailDocFurikomi")?.checked){
        sendBtn.innerHTML = '<i class="ti ti-loader-2 ti-spin"></i> お振込方法のご案内を作成中...';
        const fB64 = await buildFurikomiGuidePdf(d, st);
        if(!fB64) throw new Error("お振込方法のご案内のPDFを作れませんでした");
        extraAttachments.push({ filename: `payment-instructions-${d.soNumber || id}.pdf`, contentBase64: fB64 });
      }
      if((kind === "receipt" || kind === "invoice") && document.getElementById("mailDocGuide")?.checked){
        sendBtn.innerHTML = '<i class="ti ti-loader-2 ti-spin"></i> 助成金申請の手順を作成中...';
        const guideB64 = await buildSubsidyGuidePdf(subsidyGuideData(d));
        if(!guideB64) throw new Error("助成金申請の手順のPDFを作れませんでした");
        // 添付名は英数字にする（日本語はメール側で _ に置き換わるため）
        extraAttachments.push({ filename: `subsidy-application-guide-${d.soNumber || id}.pdf`, contentBase64: guideB64 });
      }
      sendBtn.innerHTML = '<i class="ti ti-loader-2 ti-spin"></i> 送信中...';
      await sendPartnerMailFn({ to, cc: cc || undefined, subject, body, shipmentId: id, kind, pdfBase64, filename,
        extraAttachments: extraAttachments.length ? extraAttachments : undefined });
      // 画面内の状態も更新（再送の注意書きに効く）
      if(kind === "invoice"){ d.invoiceMailedAt = todayJst(); d.invoiceMailedTo = to; }
      else { d.receiptMailedAt = todayJst(); d.receiptMailedTo = to; }
      document.getElementById("mailDocModal").style.display = "none";
      const encl = [document.getElementById("mailDocReport")?.checked && kind==="invoice" ? "支援報告書" : "",
                    document.getElementById("mailDocGuide")?.checked && (kind==="receipt" || kind==="invoice") ? "助成金申請の手順" : "",
                    document.getElementById("mailDocFurikomi")?.checked && kind==="invoice" ? "お振込方法のご案内" : ""].filter(Boolean);
      // 案件の対応記録に1件足す（2026-11-10 点検3）。送信は済んでいるので、記録の失敗は「送信の失敗」にしない
      const recFail = await logBillingMailActivity(d, kind, { to, cc, subject, body, attachments: [filename, ...encl] });
      alert(`${MAIL_DOC_LABEL[kind]}${encl.length ? "と" + encl.join("・") : ""}を ${to} へ送付しました`
        + (recFail ? `\n\n※ ${recFail}` : ""));
      // 領収証を送ったら、発行として記録するか確認する（2026-11-10）。
      // 送信と発行記録が別操作で、「メール送信済みなのに画面は領収証を出すのまま」の出荷が出ていたため。
      // 送信は取り消せないので、記録の確認は送信成功の後に出す。キャンセルなら従来どおり後から「発行を記録」で記録できる。
      if(kind === "receipt" && issueSnap){
        try{
          if(d.receiptIssuedAt){
            // 発行済みなら聞かずに、送ったPDFと同じ内容へ記録を更新する（再送で記録だけ古いまま残らないように）
            const ok = await saveReceiptIssue(d, id, userEmail, { snap: issueSnap, skipContactCheck: true });
            alert(ok ? "発行記録を、送った領収証の内容に更新しました" : "発行記録の更新に失敗しました。領収証ページの「記録を更新」から記録してください");
          }else if(confirm("領収証を送りました。発行として記録しますか？\n\nOK＝記録する ／ キャンセル＝あとで記録する（領収証ページの「発行を記録」から）")){
            const ok = await saveReceiptIssue(d, id, userEmail, { snap: issueSnap, skipContactCheck: true });
            if(!ok) alert("発行の記録に失敗しました。領収証ページの「発行を記録」から記録してください");
          }
        }catch(_){ /* 送信は成功済み。記録は後からでもできる */ }
        // キャンセル・記録の失敗のときは「送付済み・記録待ち」を出す（2026-11-10 点検11）。
        // 記録できたときは saveReceiptIssue の「発行を記録しました（…）」を残す
        if(!d.receiptIssuedAt) showReceiptSaveInfo(d);
      }
      // 請求書を送ったら、請求済として記録するか確認する（2026-11-10）。
      // メール送付は invoiceMailedAt しか書かず、状態・請求日・支払期限は出荷の画面の「請求済にする」でしか付かなかったため、
      // 送ったのに未請求の件数に残り、支払期限も入らず、経理への報告にも乗らなかった。
      // 発送済（未請求）のときだけ聞く。下書き・依頼済（まだ発送していない）・請求済以降は聞かない。
      if(kind === "invoice" && invoiceDates && askInvoicedAfterMail(d)){
        await afterInvoiceMailed(d, st, invoiceDates, { pdfBase64, filename });
      }
    }catch(ex){
      err.textContent = `送信に失敗しました: ${ex.message || ex}`;
      err.style.display = "block";
    }finally{
      sendBtn.disabled = false; sendBtn.innerHTML = orig;
    }
  };
}

// 領収証ページの「発行を記録」の横の状態（発行済／送付済み・記録待ち）。発行を記録したあとの文は saveReceiptIssue が上書きする
function showReceiptSaveInfo(d){
  const el=document.getElementById("rcptSaveInfo");
  if(!el) return;
  const txt=receiptSaveInfoOf(d);
  el.textContent=txt;
  el.style.color = (!d.receiptIssuedAt && txt) ? "#c87a1f" : ""; // 記録待ちは #58 の「送付済み・記録待ち」と同じ注意の色
}

// 送った請求書・領収証のメールを、案件の対応記録（activities）に残す（2026-11-10 設計書 §3 点検3）。
// 戻り値: 記録できた（または案件にひも付かず記録先が無い）なら ""、記録だけ失敗したら知らせる文。
// 例外は外に出さない（呼び出し側の catch に落ちると「送信に失敗しました」と出て、二重送信を招くため）。
async function logBillingMailActivity(d, kind, { to, cc, subject, body, attachments }){
  try{
    const act = billingMailActivityOf({ kind, ship: d, to, cc, subject, body, attachments });
    if(!act) return "";
    const u = auth.currentUser;
    await addDoc(collection(db,"activities"), { ...act, occurredAt: serverTimestamp(),
      userId: u?.uid || null, userName: u?.displayName || u?.email || "" });
    // 本番の sendCaseEmail と同じく案件の更新日時も進める（updatedAt だけ。失敗しても記録の成否にしない）
    try{ await updateDoc(doc(db,"cases",act.caseId), { updatedAt: serverTimestamp() }); }
    catch(e2){ console.warn("案件の更新日時の更新に失敗", e2); }
    return "";
  }catch(e){
    console.warn("メール送付の対応記録に失敗", e);
    return mailRecordFailedText(e);
  }
}

// 請求書のメール送付が成功した直後の「請求済にする」と経理への報告（2026-11-10）。
// 出荷の画面の「請求済にする」と同じ書き込み（invoice-mark.js）・同じ文面（fillInvoiceReportText）・同じ報告（reportInvoiceToAccounting）。
// 発行日・支払期限は、送ったPDFに印字したもの（dates）を保存する。報告には送ったPDFそのものを添付する。
// 送信は済んでいるので、ここで失敗しても送信の失敗にはしない（出荷の画面から後で記録・報告できる）。
async function afterInvoiceMailed(d, st, dates, { pdfBase64, filename }){
  if(!confirm("請求書を送りました。請求済として記録しますか？\n\nOK＝請求済にする ／ キャンセル＝あとで記録する（出荷の画面の「請求済にする」から）")) return;
  let r;
  try{
    r = await markInvoiced(db, id, { invoicedAt: dates.invoicedAt, dueDate: dates.dueDate, today: todayJst(), requireShipped: true });
  }catch(e){
    alert(`請求済の記録に失敗しました: ${e.message || e}\n出荷の画面の「請求済にする」から記録してください`);
    return;
  }
  Object.assign(d, r.latest, r.patch);
  const doneMsg = (r.paid
    ? "請求済にしました。全額入金済みのため「入金済」にしました"
    : `請求済にしました（請求日 ${dates.invoicedAt}・支払期限 ${dates.dueDate || "未設定"}）`)
    // 過入金の充当（次回の請求から引く）は、出荷の画面にしかない（この画面には他の出荷の一覧が無いため）
    + "\n※ 同じ請求先に過入金がある場合の充当は、出荷の画面で行ってください";
  // 経理への報告: 出荷の画面と同じく、送り先が設定されていて未報告なら報告する（確認してから）
  const dest = accountingReportDestOf(st);
  // 報告先が無い＝請求書ごとの報告は停止中（2026-11-26〜）。「設定してください」とは言わない（2026-11-30 次田さん決定）
  if(!dest.ready){
    alert(`${doneMsg}\n\n${ACCOUNTING_MONTHLY_NOTE}`);
    return;
  }
  if(d.accountingReportedAt){ alert(`${doneMsg}\n\nこの出荷は ${d.accountingReportedAt} に経理へ報告済みのため、報告はしていません`); return; }
  const destText = [dest.webhook ? "経理スペースへChat投稿" : "", dest.acctEmail ? `${dest.acctEmail} へPDF添付メール` : ""].filter(Boolean).join("・");
  if(!confirm(`${doneMsg}\n\n続けて経理へ報告しますか？（${destText}）\n\nOK＝報告する ／ キャンセル＝あとで報告する（出荷の画面の「経理へ報告する」から）`)) return;
  try{
    const invNo = invoiceNoOf(d);
    const vars = {
      contactName: dest.contactName, invNo, billTo: billToForReportOf(d),
      deliverTo: [d.company, d.officeName].filter(Boolean).join(" / "),
      // 出荷の画面の billableIncl と同じ（税込合計 − 過入金の充当）
      amountText: yen(Math.max(0, invoiceTotals(d).total - (Number(d.creditApplied)||0))),
      due: dates.dueDate, soNumber: d.soNumber, shipDate: d.shipDate,
    };
    const res = await reportInvoiceFn({
      shipmentId: id, pdfBase64, filename,
      subject: fillInvoiceReportText(st.invoiceMailSubject || DEFAULT_INVOICE_MAIL_SUBJECT, vars),
      body: fillInvoiceReportText(st.invoiceMailBody || DEFAULT_INVOICE_MAIL_BODY, vars),
      invNo, billName: vars.billTo, deliverTo: vars.deliverTo, amountText: vars.amountText,
      dueDate: dates.dueDate || "", soNumber: d.soNumber || "", shipDate: d.shipDate || "",
    });
    const warn = (res && res.data && res.data.warnings) || [];
    alert(warn.length ? `経理への報告に一部失敗しました: ${warn[0]}` : "経理へ報告しました");
  }catch(e){
    alert(`経理への報告に失敗しました: ${e.message || e}\n出荷の画面の「経理へ報告する」から報告してください（請求済の記録は済んでいます）`);
  }
}

onAuthStateChanged(auth, async (user)=>{
  if(!user || !user.email?.endsWith("@tadakayo.jp")){ location.href="/index.html"; return; }
  if(!(await gateRole(db,user))) return;
  const startPrint=()=>{
    if(settingsFailed) return; // 設定を読めず書類を出していない（2-3）
    if(!confirmContactFilled("この書面")) return;
    if(type==="invoice" && !confirmInvoiceBeforeSupport()) return;
    if(type==="invoice" && !confirmInvoiceCanceledOrder()) return;
    if(type==="invoice" && !confirmInvoiceShipFee()) return;
    try{ document.activeElement&&document.activeElement.blur(); }catch(_){}
    window.print();
  };
  document.getElementById("printBtn").addEventListener("click",startPrint);
  // Ctrl+P（⌘P）でも印刷ボタンと同じ確認を出す（2026-11-13）。読み込みが終わる前は何もしない（ブラウザの印刷も止める）
  document.addEventListener("keydown",(e)=>{
    if(!isPrintShortcut(e)) return;
    e.preventDefault();
    if(document.getElementById("body").style.display!=="none") startPrint();
  });
  // 「供給管理へ」の戻り先を、この帳票を開いた元タブにする（一覧へ戻す）
  const backTab = { po:"orders", invoice:"shipments", receipt:"shipments", refund:"shipments", ship:"shipments", letterpack:"shipments", plabel:"partners" }[type];
  const backBtn = document.querySelector(".btn-back");
  if (backBtn && backTab) {
    backBtn.href = `/supply.html?tab=${backTab}`;
    // メニューの名前に合わせる（在庫・発注 ／ 出荷・請求・入金）。「供給管理」という名前は 2026-09-13 に廃止
    const lbl = backBtn.querySelector(".btn-back-label");
    if (lbl) lbl.textContent = (backTab==="orders" || backTab==="inventory") ? "在庫・発注へ" : "出荷・請求・入金へ";
  }
  await loadProducts();
  const docId = type==="plabel" ? params.get("pid") : id;
  if(!type||!docId){ document.getElementById("loadingEl").textContent="パラメータが不正です"; return; }
  try{
    const col = type==="po"?"purchaseOrders" : type==="plabel"?"partners" : "shipments";
    // 返金明細書はデータの持ち主が shipments なので col はそのまま
    const snap = await getDoc(doc(db,col,docId));
    if(!snap.exists()){ document.getElementById("loadingEl").textContent="データが見つかりません"; return; }
    const d=snap.data();
    document.getElementById("loadingEl").style.display="none";
    document.getElementById("body").style.display="block";
    document.title = (TITLES[type]||"")+(d.poNumber||d.soNumber||"");

    if(type==="letterpack" || type==="plabel"){
      // plabel=認定パートナー宛（partners/{pid}）／letterpack=出荷のお届け先
      let toObj = d;
      if(type==="plabel"){
        toObj = { company:d.corpName||"", officeName:d.partnerName||"", postal:d.postal||"", address:d.address||"", phone:d.phone||"" };
      }
      const loaded = await readSettings(()=>getDoc(doc(db,"appConfig","settings")));
      if(loaded.error){ showSettingsFailed(settingsBlockMessage("宛名の作成", loaded.error)); return; }
      const settings = loaded.data;
      let senders = Array.isArray(settings.senders)?settings.senders:[];
      if(!senders.length && settings.senderName) senders=[{name:settings.senderName,postal:settings.senderPostal||"",address:settings.senderAddress||"",phone:settings.senderPhone||""}];
      const ctrl=document.getElementById("lpControls"); ctrl.style.display="flex";
      const selS=document.getElementById("lpSender");
      selS.innerHTML = senders.length
        ? senders.map((s,i)=>`<option value="${i}">${esc(s.name||"(無名)")}</option>`).join("")
        : `<option value="-1">（設定で差出人を登録してください）</option>`;
      const draw=()=>{
        const v=document.getElementById("lpVariant").value;
        const idx=parseInt(selS.value,10);
        // 倉庫が「ゆうパック（元払い）」で発送した出荷は、レターパックの宛名を出さない（2026-11-12 レビュー低6）
        document.getElementById("body").innerHTML = (type==="letterpack" && d.packType==="yupack")
          ? `<div class="doc-head"></div><p style="font-size:14px;line-height:1.8">この出荷（${esc(d.soNumber||"")}）は<strong>ゆうパック（元払い）</strong>で発送する出荷です。レターパックの宛名は使いません。<br>郵便局の伝票に書き写すときは「宛名印刷（A4）」のお届け先の控えを使ってください。</p>`
          : renderLetterpack(toObj, senders[idx]||{}, v);
      };
      document.getElementById("lpVariant").addEventListener("change",draw);
      selS.addEventListener("change",draw);
      draw();
      return;
    }

    if(type==="po" || type==="invoice" || type==="receipt" || type==="refund"){
      // 振込先・発行者・登録番号・角印は設定から。読めないと「振込先は別途ご案内」「登録番号 未登録」の書類が出るので出さない（2026-12-12 2-3・M6）
      const loaded = await readSettings(()=>getDoc(doc(db,"appConfig","settings")));
      if(loaded.error){ showSettingsFailed(settingsBlockMessage(`${(TITLES[type]||"書類").trim()}の作成`, loaded.error)); return; }
      const settings = loaded.data;
      // 領収証: 発行を記録済みなら保存内容（明細・但し書き・発行日）を復元して同じものを再発行できるようにする
      let savedReceipt=null;
      if(type==="receipt"){
        try{ const rs=await getDoc(doc(db,"receipts",docId)); if(rs.exists()) savedReceipt=rs.data(); }catch(_){}
      }
      // 書面の「担当」は案件の担当営業を出す（請求書・領収証のみ）
      docNeedsContact = (type==="invoice" || type==="receipt");
      docInvoiceShip = type==="invoice" ? d : null;
      docInvoiceOrder = null;
      if(docInvoiceShip && docInvoiceShip.partnerOrderId && docInvoiceShip.partnerOrderNote){
        try{ const os=await getDoc(doc(db,"partnerOrders",String(docInvoiceShip.partnerOrderId))); docInvoiceOrder=os.exists()?os.data():null; }catch(_){}
      }
      // 送料を請求しない決まりの出荷に送料が入っていたら、画面の上に注意を出す（印刷には出ない・2026-11-13）
      const feeNote = document.getElementById("feeNotice");
      const feeNoteText = invoiceFeeNoticeText(docInvoiceShip);
      if(feeNote && feeNoteText){ feeNote.textContent = feeNoteText; feeNote.style.display = "block"; }
      const ci = docNeedsContact ? await caseInfoOf(d) : { rep: "", serviceType: "", kase: null };
      docInvoiceCase = type==="invoice" ? ci.kase : null;
      docContactName = ci.rep;
      docServiceType = ci.serviceType;
      document.getElementById("body").innerHTML =
        type==="po" ? renderPO(d, settings)
        : type==="invoice" ? renderInvoice(d, settings, docContactName)
        : type==="refund" ? renderRefundStatement(d, settings)
        : renderReceipt(d, settings, savedReceipt, docContactName);
      // 発注書を作れなかったとき（設定の代表者・発注者が空＝doc-people.js の知らせだけ）は印刷のボタンを出さない（2-6c レビュー低6）
      if(type==="po" && !document.querySelector("#body .po")){ const pb=document.getElementById("printBtn"); if(pb) pb.style.display="none"; return; }
      // 請求書・領収証はメールでも送れる（送付状・宛名・発注書は対象外）
      if(type==="invoice" || type==="receipt") setupMailDoc(type, d, settings, user.email);
      // 返金明細書: 発行記録のボタンを出す（返金がある出荷のみ意味を持つ）
      if(type==="refund"){
        const ctrl=document.getElementById("rfControls");
        const btn=document.getElementById("rfSaveBtn");
        const info=document.getElementById("rfSaveInfo");
        if(ctrl) ctrl.style.display="flex";
        if(btn){
          if(d.refundStatementIssuedAt){
            btn.innerHTML='<i class="ti ti-device-floppy"></i> 記録を更新';
            if(info) info.textContent=`発行済 ${d.refundStatementIssuedAt}（${d.refundStatementNo||""}）`;
          }
          btn.addEventListener("click",()=>saveRefundStatementIssue(d, docId, user.email));
        }
        return;
      }
      // 領収証: 明細表を編集可能に（行追加で伴走支援サポート費など見積内容を記載）＋但し書き編集
      if(type==="receipt"){
        wireReceiptEditor();
        const out=document.getElementById("rcptNoteText");
        const ctrl=document.getElementById("rcptControls");
        const inp=document.getElementById("rcptNote");
        if(out && ctrl && inp){
          ctrl.style.display="flex";
          inp.value = out.textContent;
          inp.addEventListener("input", ()=>{ out.textContent = inp.value; });
        }
        // 発行記録（receipts コレクション）。既に発行済みなら日付を出して「記録を更新」に
        const saveBtn=document.getElementById("rcptSaveBtn");
        const saveInfo=document.getElementById("rcptSaveInfo");
        if(saveBtn){
          if(d.receiptIssuedAt){
            saveBtn.innerHTML='<i class="ti ti-device-floppy"></i> 記録を更新';
          }
          // 発行済み／メールで送付済み・記録待ち（2026-11-10 点検11）の表示は receiptSaveInfoOf に寄せる
          showReceiptSaveInfo(d);
          saveBtn.addEventListener("click",()=>saveReceiptIssue(d, docId, user.email));
        }
      }
      return;
    }
    document.getElementById("body").innerHTML = renderShip(d);
  }catch(e){ document.getElementById("loadingEl").textContent=`読み込み失敗: ${e.message}`; }
});
