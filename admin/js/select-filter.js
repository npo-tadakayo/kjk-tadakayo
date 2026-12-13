// admin/js/select-filter.js — 選択欄に「打って絞れる入力欄」を添える（2026-12-13 CRM改良 2-5b・ズレ一覧 S7・決め事 D-SORT-03）
//
// 次田さんの決定（12/13）: 今のプルダウンはそのまま残し、すぐ前に小さな入力欄を付ける。
// 打つと、プルダウンの選択肢が当たるものだけに減る（「すべて」「未割当」など値が空・"__" の選択肢と、
// いま選ばれている値は残す）。選択肢が10件未満のときは入力欄を出さない。
// 決まり（どれを残すか・何件から出すか）は search-rules.js の filterOptions・showFilterFor。
//
// ほかのコードとの付き合い方（2-5b レビュー中1〜3）
//   ・ほかのコードが選択肢を作り直したら（窓を開き直すたびの innerHTML の差し替えなど）、その一式を覚え直し、
//     入力欄の文字は消す（前に打った文字で新しい選択肢を絞って「選べない」に見せないため）
//   ・見出し（optgroup）は残す。中の選択肢が1つも当たらない見出しだけ隠す
//   ・選択欄が使えない（disabled）ときは入力欄も使えなくする（直すときのロック・閲覧専用）
import { filterOptions, showFilterFor } from "./search-rules.js";

export function attachSelectFilter(sel, { placeholder = "打って絞り込み" } = {}) {
  if (!sel || !sel.parentNode || sel.dataset.selectFilter) return null;
  sel.dataset.selectFilter = "1";
  const input = document.createElement("input");
  input.type = "search";
  input.className = "select-filter";
  input.placeholder = placeholder;
  input.autocomplete = "off";
  input.setAttribute("aria-label", `${sel.getAttribute("aria-label") || "選択肢"}（打って絞り込み）`);
  input.style.cssText = "width:8.5em;max-width:40%;margin-right:4px";
  sel.parentNode.insertBefore(input, sel);

  // 作り直される前の中身（見出しを含む）をそのまま覚えておき、絞るたびにそこから組み立てる
  let master = document.createDocumentFragment();
  const remember = () => {
    master = document.createDocumentFragment();
    [...sel.childNodes].forEach((n) => master.appendChild(n.cloneNode(true)));
  };
  const optionsOf = (root) => [...root.querySelectorAll("option")];
  remember();

  const apply = () => {
    const cur = sel.value;
    const copy = master.cloneNode(true);
    const opts = optionsOf(copy);
    const keep = new Set(filterOptions(opts.map((o, i) => ({ value: o.value, text: o.textContent, i })), input.value, cur).map((o) => o.i));
    opts.forEach((o, i) => { if (!keep.has(i)) o.remove(); });
    copy.querySelectorAll("optgroup").forEach((g) => { if (!g.querySelector("option")) g.remove(); });
    sel.replaceChildren(copy);
    sel.value = cur;
    mo.takeRecords(); // 自分で差し替えた分は「作り直された」と数えない
  };
  const syncState = () => {
    input.hidden = !showFilterFor(optionsOf(master).filter((o) => o.value !== "").length);
    input.disabled = sel.disabled;
  };
  const mo = new MutationObserver((records) => {
    if (records.some((r) => r.type === "childList")) {
      remember();
      input.value = ""; // 作り直された＝別の場面。前の文字は持ち越さない
    }
    syncState();
  });
  mo.observe(sel, { childList: true, attributes: true, attributeFilter: ["disabled"] });
  input.addEventListener("input", apply);
  syncState();
  return input;
}

/** id で付ける（要素が無い画面では何もしない） */
export function attachSelectFilterById(id, opts) {
  return attachSelectFilter(document.getElementById(id), opts);
}
