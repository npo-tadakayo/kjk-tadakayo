// 伴走支援者バッジ台帳（supportBadges）。付与履歴の一覧・特別裁量での付与・CSV 出力。
// 判定・検証・CSV は support-evaluation.js（scripts/test-support-evaluation.mjs）。
// 付与できるのはトレーナーのみ（画面側の制限。firestore.rules は登録スタッフの作成可・訂正削除は管理者のみ）。
// 付けられる相手は有効な練習生だけ（2026-12-13 決定31・ズレ一覧 P3）。付けたらサーバーがロールをスタッフに変える（決定30・functions/badge-role-watch.js）。
import { initializeApp } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-app.js";
import { getAuth, onAuthStateChanged, signOut } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-auth.js";
import { getFirestore, getProdFirestore, collection, doc, getDoc, onSnapshot, addDoc, serverTimestamp, isPracticeMode }
  from "/js/fs.js";
import { gateRole } from "/js/role.js";
import { buildGrant, badgeHolders, badgesToCsv, trainerIds, isTrainer, confirmGrantText, roleAfterGrantText, grantErrorText }
  from "/js/support-evaluation.js";
import { PURPOSE, peopleChoices } from "/js/people-pick.js";
import { roleLabel, isActiveUser } from "/js/role-rules.js";

const app = initializeApp(firebaseConfig);
const auth = getAuth(app);
const db = getFirestore(app);

function $(id){ return document.getElementById(id); }
function esc(s){return String(s??"").replace(/&/g,"&amp;").replace(/</g,"&lt;").replace(/>/g,"&gt;").replace(/"/g,"&quot;");}
function toast(m){const t=$("toast");t.textContent=m;t.style.display="block";clearTimeout(t._t);t._t=setTimeout(()=>t.style.display="none",2500);}

let me = { email: "", name: "" };
let users = [], grants = [], evals = [], rosterIds = null;

function render() {
  const trainers = trainerIds(users, rosterIds).map((id) => (users.find((u) => u._id === id) || {}).name || id);
  $("trainers").textContent = trainers.length ? trainers.join(" ／ ") : "（トレーナーが users に見つかりません）";

  const rows = grants.slice().sort((a, b) => String(b.grantedDate).localeCompare(String(a.grantedDate)));
  $("badgeEmpty").style.display = rows.length ? "none" : "block";
  $("badgeBody").innerHTML = rows.map((g) => `
    <tr>
      <td>${esc(g.grantedDate)}</td>
      <td><strong>${esc(g.userName)}</strong><div style="font-size:12px;color:var(--color-ink-muted)">${esc(g.userId)}</div></td>
      <td>${esc(roleCell(g.userId))}</td>
      <td>${esc(g.grantedByName)}</td>
      <td>${g.basis === "discretion" ? '<span class="badge badge-4">特別裁量</span>' : '<span class="badge badge-3">評価シート</span>'}</td>
      <td style="font-size:12px">${esc(g.reason)}${g.caseId ? ` <a href="/case-detail.html?id=${encodeURIComponent(g.caseId)}">案件</a>` : ""}</td>
    </tr>`).join("");

  // 付与フォーム: トレーナーだけ。対象は有効な練習生で未付与の人（決定31。並びは人を選ぶ部品 people-pick.js の BADGE）
  // 職員の名簿は練習モード中も本番の users なので、ロールで絞れる（練習モードの名簿〔ロールなし〕は評価シートの側）
  const canGrant = isTrainer(me.email, users, rosterIds);
  $("grantBtn").disabled = !canGrant;
  $("grantBtn").title = canGrant ? "" : "付与できるのはトレーナーのみです";
  const cand = peopleChoices(users, PURPOSE.BADGE, { excludeIds: [...badgeHolders(grants)], myId: me.email });
  const keep = $("gUser").value;
  $("gUser").innerHTML = `<option value="">${cand.length ? "選んでください" : "（付けられる練習生はいません）"}</option>`
    + cand.map((c) => `<option value="${esc(c.id)}">${esc(c.name)}</option>`).join("");
  $("gUser").value = keep;
  refreshBasis();
}

// 根拠の選択肢: 特別裁量 ＋ その人の「独り立ち可」の評価シート
function refreshBasis() {
  const uid = $("gUser").value;
  const opts = evals.filter((e) => e.traineeId === uid && e.judgement === "independent")
    .map((e) => `<option value="ev:${esc(e._id)}">評価シート（${esc(e.date)}・トレーナー ${esc(e.trainerName)}）</option>`).join("");
  const keep = $("gBasis").value;
  $("gBasis").innerHTML = `<option value="">選んでください</option>${opts}<option value="discretion">特別裁量（理由必須・先例にしない）</option>`;
  if ([...$("gBasis").options].some((o) => o.value === keep)) $("gBasis").value = keep;
}

async function grant() {
  const err = $("gError"); err.style.display = "none";
  const b = $("gBasis").value;
  const r = buildGrant({
    userId: $("gUser").value, date: $("gDate").value,
    basis: b.startsWith("ev:") ? "evaluation" : b, evaluationId: b.startsWith("ev:") ? b.slice(3) : null,
    reason: $("gReason").value,
  }, { users, rosterIds, grants, evaluations: evals, actorId: me.email, actor: me.name, now: Date.now(), practice: isPracticeMode() });
  if (r.error) { err.textContent = r.error; err.style.display = "inline"; return; }
  if (!confirm(confirmGrantText(r.grant, { practice: isPracticeMode() }))) return;
  try {
    await addDoc(collection(db, "supportBadges"), { ...r.grant, createdAt: serverTimestamp() });
    $("gReason").value = ""; $("gUser").value = "";
    toast("付与しました");
    showRoleNote(r.grant);
  } catch (e) {
    err.textContent = grantErrorText(e); err.style.display = "inline"; // 理由を出す（ズレ一覧 R7）
    console.error("[badges] grant failed", e);
  }
}

// 付与した人が練習生なら、ロールがスタッフに変わることを知らせる（変えるのはサーバー・決定30。練習モードでは変わらない）
function showRoleNote(g) {
  const el = $("gRoleNote");
  const text = roleAfterGrantText(findUser(g.userId), { practice: isPracticeMode() });
  if (!text) { el.style.display = "none"; return; }
  el.innerHTML = `<i class="ti ti-info-circle" aria-hidden="true"></i> ${esc(text)}`;
  el.style.display = "block";
  toast(text);
}

// 台帳の「ロール」の列（いまのロール。サーバーが変えたあとはスタッフと出る）
function findUser(id) {
  const low = String(id || "").toLowerCase();
  return users.find((u) => u._id === id) || users.find((u) => String(u._id).toLowerCase() === low) || null;
}
function roleCell(id) {
  const u = findUser(id);
  if (!u) return "（ユーザー管理にいない）";
  return isActiveUser(u) ? roleLabel(u) : `${roleLabel(u)}（停止）`;
}

function downloadCsv() {
  const blob = new Blob(["﻿" + badgesToCsv(grants)], { type: "text/csv;charset=utf-8;" });
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = `伴走支援者バッジ台帳_${new Date(Date.now() + 9 * 3600e3).toISOString().slice(0, 10)}.csv`;
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}

onAuthStateChanged(auth, async (user) => {
  if (!user || !user.email?.endsWith("@tadakayo.jp")) { location.href = "/index.html"; return; }
  if (!(await gateRole(db, user))) return;
  me = { email: user.email, name: user.displayName || user.email };
  $("userEmail").textContent = me.name;
  $("logoutBtn").addEventListener("click", () => signOut(auth).then(() => location.href = "/index.html"));
  $("gDate").value = new Date(Date.now() + 9 * 3600e3).toISOString().slice(0, 10);
  $("gUser").addEventListener("change", refreshBasis);
  $("grantBtn").addEventListener("click", grant);
  $("csvBtn").addEventListener("click", downloadCsv);
  $("gate").style.display = "none"; $("main").style.display = "block";
  // 名簿はトレーナー合格・取り消し（trainer-badges.js）で変わるので、読み続ける（2026-11-12）
  onSnapshot(doc(db, "appConfig", "supportTrainers"), (d) => { rosterIds = d.exists() ? (d.data().ids || null) : null; render(); }, () => {});
  // 職員の名簿は練習モード中も本番の users（練習DBに users は置かない）
  onSnapshot(collection(getProdFirestore(app), "users"), (s) => { users = s.docs.map((d) => ({ _id: d.id, ...d.data() })); render(); },
    (e) => console.warn("users:", e.message));
  onSnapshot(collection(db, "supportBadges"), (s) => { grants = s.docs.map((d) => ({ _id: d.id, ...d.data() })); render(); });
  onSnapshot(collection(db, "supportEvaluations"), (s) => { evals = s.docs.map((d) => ({ _id: d.id, ...d.data() })); render(); });
});
