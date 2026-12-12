import { initializeApp } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-app.js";
import { yen } from "./money-format.js"; // 円の表示の正本（2026-12-12 CRM改良 2-2b・決定22・23）
import { gateRole } from "/js/role.js";
import { getAuth, onAuthStateChanged, signOut } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-auth.js";
import { getFirestore, getProdFirestore, doc, getDoc, setDoc, serverTimestamp, deleteField } from "/js/fs.js";
// 料金・区分・1件の計算は simulator-model.js（2026-12-12 CRM改良 2-2c・ズレ一覧 M3・決定24・25）。税の計算もそちら（money-rules.js）
import { buildGroups, caseFigures, costsFromProducts, priceNote, COST_SKU } from "/js/simulator-model.js";

const app = initializeApp(firebaseConfig);
const auth = getAuth(app);
const db = getFirestore(app);
function $(id){ return document.getElementById(id); }
function toast(m){ const t=$("toast"); t.textContent=m; t.style.display="block"; clearTimeout(t._t); t._t=setTimeout(()=>t.style.display="none",2500); }

// 料金の正本（estimate-pricing.js を simulator.html で先に読み込む。window.EstimatePricing）
const EP = window.EstimatePricing;
// 区分とカードリーダー組み合わせ（上限・最大台数は料金の正本から。並び順は simulator-model.js の COMBOS）
let GROUPS = [];
const DONATIONS = [3000,4000,5000];
let donation = 5000;

function rowId(gk,i){ return `${gk}_${i}`; }

function renderDonSeg(){
  $("donSeg").innerHTML = DONATIONS.map(d=>`<button class="seg ${d===donation?"active":""}" data-d="${d}" type="button">${yen(d)}</button>`).join("");
  $("donSeg").querySelectorAll(".seg").forEach(b=>b.addEventListener("click",()=>{ donation=Number(b.dataset.d); renderDonSeg(); compute(); }));
}

function renderRows(){
  let html = "";
  for(const g of GROUPS){
    html += `<tr class="sim-grp"><td colspan="6">${g.label}</td></tr>`;
    g.combos.forEach((c)=>{
      const id = rowId(g.key,c[3]); // 4つ目＝COMBOS の中の元の並び順（保存の件数のキー）
      html += `<tr data-plan="${g.key}" data-bt="${c[1]}" data-usb="${c[2]}">
        <td>${c[0]}</td>
        <td><input class="form-control sim-num cnt" id="cnt_${id}" type="number" min="0" value="0"></td>
        <td class="rCR">¥0</td><td class="rBan">¥0</td><td class="rPer">¥0</td><td class="rYear">¥0</td>
      </tr>`;
    });
  }
  $("rows").innerHTML = html;
  $("rows").querySelectorAll(".cnt").forEach(inp=>inp.addEventListener("input", compute));
}

function compute(){
  const costBT = Number($("costBT").value)||0;
  const costUSB = Number($("costUSB").value)||0;
  const reward = Number($("reward").value)||0;
  let count=0, crSalesT=0, banSalesT=0, salesT=0, crCostT=0, baseProfit=0; // baseProfit = 寄付抜き
  $("rows").querySelectorAll("tr[data-plan]").forEach(tr=>{
    const nBT=Number(tr.dataset.bt), nUSB=Number(tr.dataset.usb);
    const q=Number(tr.querySelector(".cnt").value)||0;
    // 売上は税込（見積もりと同じ computeAmounts）、仕入・純利益は税別
    const { crSales, banSales, sales, crCost, perBase } = caseFigures(EP, tr.dataset.plan, nBT, nUSB, { costBT, costUSB, reward });
    const perProfit = perBase + donation;
    tr.querySelector(".rCR").textContent = yen(crSales);
    tr.querySelector(".rBan").textContent = yen(banSales);
    tr.querySelector(".rPer").textContent = yen(perProfit);
    tr.querySelector(".rYear").textContent = q?yen(perProfit*q):"–";
    count+=q; crSalesT+=crSales*q; banSalesT+=banSales*q; salesT+=sales*q; crCostT+=crCost*q; baseProfit+=perBase*q;
  });
  const rewardT = reward*count, donT = donation*count, profitT = baseProfit + donT;
  $("kCount").textContent = count.toLocaleString("ja-JP")+" 件";
  $("kCR").textContent = yen(crSalesT);
  $("kBan").textContent = yen(banSalesT);
  $("kSales").textContent = yen(salesT);
  $("kProfit").textContent = yen(profitT);
  // 内訳バー（売上合計を基準にスケール）
  const max = Math.max(salesT,1);
  const bars=[
    ["カードリーダー売上", crSalesT, "var(--app-color,#238e3a)"],
    ["伴走支援売上", banSalesT, "#3a6e9e"],
    ["（−）カードリーダー仕入", crCostT, "#c87a1f"],
    ["（−）会員報酬", rewardT, "#b84a4a"],
    ["（＋）寄付収入", donT, "#5a8a3a"],
    ["＝ タダカヨ純利益", profitT, "#6b3a8a"],
  ];
  $("bars").innerHTML = bars.map(([l,v,c])=>`<div class="bar-row"><div>${l}</div><div class="bar-track"><div class="bar-fill" style="width:${Math.min(100,v/max*100)}%;background:${c}"></div></div><div style="text-align:right;font-weight:600">${yen(v)}</div></div>`).join("");
  // 寄付3パターン比較
  $("donCompare").innerHTML = DONATIONS.map(d=>{
    const p = baseProfit + d*count;
    return `<div class="box"><div class="lbl">寄付 ${yen(d)}/件 のとき純利益(年)</div><div class="val" style="color:var(--app-color,#238e3a)">${yen(p)}</div><div class="lbl" style="margin-top:2px">寄付収入計 ${yen(d*count)}</div></div>`;
  }).join("");
}

async function save(user){
  const counts={};
  $("rows").querySelectorAll("tr[data-plan]").forEach((tr)=>{ const inp=tr.querySelector(".cnt"); counts[inp.id.replace("cnt_","")] = Number(inp.value)||0; });
  try{
    await setDoc(doc(db,"appConfig","simulator"),{
      counts, donation,
      reward:Number($("reward").value)||0,
      // 仕入値は保存しない（いつも商品マスタから読む。決定24）。以前に保存した値は消す
      costBT: deleteField(), costUSB: deleteField(),
      updatedAt: serverTimestamp(), updatedBy: user.email,
    },{merge:true});
    toast("件数を保存しました");
  }catch(e){ toast("保存に失敗: "+e.message); }
}

onAuthStateChanged(auth, async (user)=>{
  if(!user || !user.email?.endsWith("@tadakayo.jp")){ location.href="/index.html"; return; }
  if(!(await gateRole(db,user,{adminOnly:true}))) return;
  $("userEmail").textContent = user.displayName || user.email;
  $("logoutBtn").addEventListener("click", ()=>signOut(auth).then(()=>location.href="/index.html"));
  if(!EP){ $("loadingEl").querySelector(".card-body").textContent = "料金表（estimate-pricing.js）を読み込めませんでした。ページを開き直してください。"; return; }
  GROUPS = buildGroups(EP);
  $("priceNote").textContent = priceNote(EP);
  renderRows();
  // 仕入値は商品マスタの卸値（31台〜の段）から（決定24・25）。読めなければ空欄のまま知らせる。
  // 商品マスタは練習モード中も本番から読む（読むだけ。練習DBの products は片付けで消えるため。accounting.js と同じ）
  try{
    const products = {};
    const prodDb = getProdFirestore(app);
    for(const sku of Object.values(COST_SKU)){
      const ps = await getDoc(doc(prodDb,"products",sku));
      if(ps.exists()) products[sku] = ps.data();
    }
    const c = costsFromProducts(products);
    if(c.bt!=null) $("costBT").value = c.bt;
    if(c.usb!=null) $("costUSB").value = c.usb;
    if(c.bt==null || c.usb==null) $("costWarn").style.display = "block";
  }catch(_){ $("costWarn").style.display = "block"; }
  // 保存済みデータの読み込み
  try{
    const snap = await getDoc(doc(db,"appConfig","simulator"));
    if(snap.exists()){
      const s=snap.data();
      if(typeof s.donation==="number" && DONATIONS.includes(s.donation)) donation=s.donation;
      if(s.reward!=null) $("reward").value=s.reward;
      if(s.counts){ for(const [k,v] of Object.entries(s.counts)){ const inp=$("cnt_"+k); if(inp) inp.value=v; } }
    }
  }catch(_){}
  renderDonSeg();
  ["costBT","costUSB","reward"].forEach(id=>$(id).addEventListener("input", compute));
  $("saveBtn").addEventListener("click", ()=>save(user));
  compute();
  $("loadingEl").style.display="none";
  $("app").style.display="block";
});
