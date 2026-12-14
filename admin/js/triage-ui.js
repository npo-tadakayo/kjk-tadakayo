// 設定画面の「振り分け担当」の部品（2026-12-14 第1段）。47都道府県と「県が分からない問い合わせ」の48行に、それぞれ複数人を選ぶ。
//   候補: トレーナー名簿（appConfig/supportTrainers.ids）の人を先頭に、有効なスタッフ・管理者。練習生・閲覧のみ・倉庫は出さない（people-pick.js の決まり）
//   空の行は保存できない（triage-rules.js の missingTriageKeys）。ここは見た目と候補だけを持つ（Firebase に依存しない。テスト: scripts/test-triage-ui.mjs は screens.test.mjs が兼ねる）
import { esc } from "./html-escape.js";
import { PURPOSE, isPickable, sortPeople, personId, personName } from "./people-pick.js";
import { triageEmailsFor, triageKeyLabel } from "./triage-rules.js";

const low = (s) => String(s == null ? "" : s).trim().toLowerCase();

/** 候補 { trainers: [{id,name}], others: [{id,name}] }（それぞれ自分を先頭に名前順）。draftEmails に居る人が候補から外れていても、印を付けて others の末尾に残す */
export function triageCandidates(users, trainerIds, { myId = "", keep = [] } = {}) {
  const list = Array.isArray(users) ? users : [];
  const trainers = sortPeople(list.filter((u) => isPickable(u, PURPOSE.TRAINER, { trainerIds })), myId);
  const tIds = new Set(trainers.map((u) => low(personId(u))));
  const others = sortPeople(list.filter((u) => isPickable(u, PURPOSE.ASSIGNEE) && !tIds.has(low(personId(u)))), myId);
  const out = {
    trainers: trainers.map((u) => ({ id: personId(u), name: personName(u) })),
    others: others.map((u) => ({ id: personId(u), name: personName(u) })),
  };
  const shown = new Set([...out.trainers, ...out.others].map((c) => low(c.id)));
  for (const e of keep) {
    if (!e || shown.has(low(e))) continue;
    const known = list.find((u) => low(personId(u)) === low(e));
    out.others.push({ id: e, name: `${known ? personName(known) : e}（候補にいない）`, kept: true });
    shown.add(low(e));
  }
  return out;
}

/** 行に出す名前（users から引く。無ければメール） */
export function triageNames(emails, users) {
  const list = Array.isArray(users) ? users : [];
  return (emails || []).map((e) => {
    const u = list.find((x) => low(personId(x)) === low(e));
    return u ? personName(u) : e;
  });
}

/** 1行（県名・選ばれている人の名前・「変える」ボタン）。key は県名か "__unknown__"。人がいない行は「未設定」を赤で出す。invalid=保存を止められた後（行を赤で囲む） */
export function triageRowHtml(key, emails, users, invalid = false) {
  const names = triageNames(emails, users).join("、");
  const empty = !(emails && emails.length);
  const bad = empty && invalid;
  return `<div class="triage-row${bad ? " triage-row-bad" : ""}" data-pref="${esc(key)}" style="display:flex;gap:8px;align-items:center;flex-wrap:wrap;border-bottom:1px solid var(--color-line);padding:6px 2px${bad ? ";background:#FDECEC;border:1px solid var(--color-danger);border-radius:6px" : ""}">
    <div style="width:${key === "__unknown__" ? "12em" : "6.5em"};font-weight:600;font-size:13px">${esc(triageKeyLabel(key))}</div>
    <div class="triage-names" style="flex:1 1 200px;font-size:13px">${esc(names)}${empty ? `<span style="color:var(--color-danger);font-weight:600">未設定（選んでください）</span>` : ""}</div>
    <button class="btn btn-secondary triage-edit" type="button" style="font-size:12px;padding:4px 10px" aria-expanded="false">変える</button>
  </div>`;
}

/** 「変える」を押したときに開く選択欄（チェックボックス）。selected はいま選ばれている人のメール。opts.title / opts.okLabel / opts.note で「全部の県に同じ人を入れる」用に変えられる */
export function triagePickerHtml(key, cands, selected, opts = {}) {
  const sel = new Set((selected || []).map(low));
  const group = (title, arr) => arr.length ? `<div style="font-size:12px;color:var(--color-ink-muted);margin:6px 0 2px">${esc(title)}</div>`
    + arr.map((c) => `<label style="display:flex;align-items:center;gap:6px;font-size:13px;min-height:32px"><input type="checkbox" class="triage-pick" value="${esc(c.id)}"${sel.has(low(c.id)) ? " checked" : ""}> ${esc(c.name)}</label>`).join("") : "";
  const title = opts.title || `${triageKeyLabel(key)}の振り分け担当（何人でも選べます）`;
  const note = opts.note || "1人以上選んでください。1人も選ばないと「未設定」のままで、保存できません。";
  return `<div class="triage-picker" data-pref="${esc(key)}" style="border:1px solid var(--color-line);border-radius:8px;padding:8px 12px;margin:4px 0 8px;background:#fff">
    <div style="font-weight:600;font-size:13px">${esc(title)}</div>
    ${group("トレーナーの人", cands.trainers)}${group("スタッフ・管理者", cands.others)}
    <p class="triage-picker-note" style="font-size:12px;color:var(--color-ink-muted);margin:6px 0">${esc(note)}</p>
    <div style="display:flex;gap:8px"><button class="btn btn-primary triage-ok" type="button" style="font-size:12px;padding:4px 12px">${esc(opts.okLabel || "決める")}</button>
    <button class="btn btn-secondary triage-cancel" type="button" style="font-size:12px;padding:4px 12px">やめる</button></div>
  </div>`;
}

/** 設定の値を、いま画面で持っている下書き { 県: [メール] } に取り込む（値が無い行は入れない＝未設定のまま） */
export function triageDraftFrom(settings) {
  const raw = settings && settings.triageAssignees && typeof settings.triageAssignees === "object" ? settings.triageAssignees : {};
  const out = {};
  for (const [p, v] of Object.entries(raw)) if (Array.isArray(v)) out[p] = v.slice();
  return out;
}
export { triageEmailsFor, triageKeyLabel };
