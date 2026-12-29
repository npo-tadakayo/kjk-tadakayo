// メールアドレスの打ち間違いを防ぐ共通の部品（2026-12-29）。画面とサーバーで同じファイルを使う。
// 正本は functions/email-guard.js。js/email-guard.js（公開ページ）と admin/js/email-guard.js（CRM）は同じ中身の写し
// （scripts/test-email-guard.mjs がバイト単位で確かめる）。
//
// きっかけ: 申込フォームに、ハイフンが別の記号（U+2212 −）のアドレスと、存在しないドメインのアドレスが入り、受付メールが戻った。
//   clean      … 機械で直せるもの（全角・ハイフンに似た記号・空白）を直す
//   error      … 直しても残る誤りを、どこが悪いか分かる言葉で返す（問題なければ null）
//   suggestion … よくあるドメインの打ち間違いを「もしかして」で示す（止めない）
//   check      … 送信の直前に呼ぶ（上の3つ＋確認用の欄との一致）
// 存在しないドメインは、サーバーの functions/mail-address-check.js が DNS で確かめる。
// ケアプー側の lib/email-input.ts と同じ決まり（片方を直したら、もう片方にも伝える）。
(function (root, factory) {
  const api = factory();
  if (typeof module === "object" && module.exports) { module.exports = api; return; }
  root.EmailGuard = api;
  if (typeof document !== "undefined") api.install(document);
})(typeof self !== "undefined" ? self : this, function () {
  "use strict";
  const MAX = 254;
  // ハイフンに見える文字（ハイフン・ダッシュ・マイナス・長音・罫線・漢数字の一）
  const HYPHEN_LIKE = /[\u02D7\u058A\u2010-\u2015\u2043\u2212\u2500\u2501\u30FC\u4E00\uFE58\uFE63\uFF0D\uFF70]/g;
  const INVISIBLE = /[\u00AD\u200B-\u200F\u202A-\u202E\u2060\uFEFF]/g;

  function clean(raw) {
    const s = String(raw == null ? "" : raw);
    if (s.length > 2000) return s.slice(0, 2000); // 長すぎる入力は直さない（error が長さで止める）
    return s.replace(HYPHEN_LIKE, "-").normalize("NFKC").replace(INVISIBLE, "").replace(/[。｡]/g, ".")
      .replace(/\s+/g, "").replace(/^mailto:/i, "");
  }

  const CHAR_NAMES = { ",": "カンマ「,」", "、": "読点「、」", "(": "かっこ", ")": "かっこ" };

  function error(email) {
    if (!email) return "メールアドレスを入力してください。";
    if (email.length > MAX) return "メールアドレスが長すぎます。ご確認ください。";
    const bad = /[^A-Za-z0-9.!#$%&'*+/=?^_`{|}~@-]/u.exec(email);
    if (bad) return "メールアドレスに使えない文字（" + (CHAR_NAMES[bad[0]] || "「" + bad[0] + "」") + "）が入っています。半角の英数字と記号で入力してください。";
    const parts = email.split("@");
    if (parts.length === 1) return "メールアドレスに「@」がありません。";
    if (parts.length > 2) return "メールアドレスに「@」が2つ以上あります。1つだけ入力してください。";
    // 「..」や「.@」は古い携帯のアドレスに実在するので、「@」の前では止めない
    if (!parts[0]) return "メールアドレスの「@」の前が入力されていません。";
    if (!parts[1]) return "メールアドレスの「@」の後ろが入力されていません。";
    const labels = parts[1].split(".");
    const okLabel = (l) => /^[A-Za-z0-9-]{1,63}$/.test(l) && !l.startsWith("-") && !l.endsWith("-");
    if (labels.length < 2 || !labels.every(okLabel) || !/^([A-Za-z]{2,}|xn--[A-Za-z0-9-]+)$/i.test(labels[labels.length - 1])) {
      return "メールアドレスの「@」の後ろ（" + parts[1] + "）をご確認ください。";
    }
    return null;
  }

  // よくある打ち間違い → 正しいドメイン。実在して普通に使われるドメインは載せない
  const TYPOS = new Map();
  const typos = (correct, list) => list.split(" ").forEach((t) => TYPOS.set(t, correct));
  typos("gmail.com", "gmial.com gmai.com gamil.com gmaill.com gmal.com gmil.com gnail.com gmail.co gmail.con gmail.cm gmail.om gmail.comm gmail.jp gmail.co.jp gmail.ne.jp g-mail.com");
  typos("yahoo.co.jp", "yaho.co.jp yhoo.co.jp yahooo.co.jp yaoo.co.jp yahoo.cojp yahoo.co yahoo.jp yahoo.ne.jp yahoo.co.jo yahoo.c.jp");
  typos("icloud.com", "iclud.com icloud.co icloud.con icloud.co.jp icloud.jp iclould.com icoud.com");
  typos("outlook.com", "outlok.com outlook.con outllook.com");
  typos("outlook.jp", "outlok.jp outlook.co.jp outlook.ne.jp");
  typos("hotmail.com", "hotmai.com hotmal.com hotmail.con");
  typos("docomo.ne.jp", "docomo.co.jp docomo.ne.jo docomo.jp dokomo.ne.jp docom.ne.jp");
  typos("ezweb.ne.jp", "ezweb.co.jp ezwed.ne.jp ezweb.jp");
  typos("softbank.ne.jp", "sofbank.ne.jp softbank.ne.jo");

  function suggestion(email) {
    const at = String(email).lastIndexOf("@");
    if (at < 1) return null;
    const domain = email.slice(at + 1).toLowerCase();
    const fixed = TYPOS.get(domain) || domain
      .replace(/\.(co|or|ne|ac|go|gr|ed|lg)\.(jo|jpp|jl|kp|p|j)$/, ".$1.jp")
      .replace(/\.(co|or|ne|ac|go|gr|ed|lg)jp$/, ".$1.jp")
      .replace(/\.(con|comm|cpm|vom|xom)$/, ".com");
    return fixed !== domain ? email.slice(0, at) + "@" + fixed : null;
  }

  const same = (a, b) => clean(a).toLowerCase() === clean(b).toLowerCase();

  // ===== ここから画面用 =====
  const SELECTOR = 'input[type="email"], input[inputmode="email"]';
  const noted = new Set(); // 案内を出したことのある欄
  const seen = new WeakMap(); // 「もしかして」を一度見せたアドレス（同じ値の2回目の送信は止めない）

  // Chrome などの type="email" は、「@」の後ろの似た記号を xn--… に変えてしまい、あとから直せない。
  // 見た目とキーボードはそのままに、文字の欄として受け取る
  function asText(el) {
    if (el.type !== "email") return;
    el.setAttribute("inputmode", "email");
    el.setAttribute("autocapitalize", "none");
    el.setAttribute("spellcheck", "false");
    el.type = "text";
  }

  function noteOf(el) {
    if (el._emailNote) return el._emailNote;
    const n = el.ownerDocument.createElement("div");
    n.id = (el.id || "email") + "-guard-note";
    n.setAttribute("aria-live", "polite");
    n.className = "email-guard-note";
    n.style.cssText = "font-size:13px;line-height:1.6;font-weight:700;text-align:left;";
    el.insertAdjacentElement("afterend", n);
    el.setAttribute("aria-describedby", ((el.getAttribute("aria-describedby") || "") + " " + n.id).trim());
    el._emailNote = n;
    noted.add(el);
    return n;
  }

  function show(el, kind, text, fix) {
    if (!text && !el._emailNote) return;
    const n = noteOf(el);
    el._emailNoteFor = el.value;
    n.textContent = text || "";
    n.style.marginTop = text ? "6px" : "0";
    n.style.color = kind === "error" ? "#b3261e" : kind === "suggest" ? "#7a4a00" : "#444444";
    if (kind === "error") el.setAttribute("aria-invalid", "true"); else el.removeAttribute("aria-invalid");
    if (!fix) return;
    const b = el.ownerDocument.createElement("button");
    b.type = "button";
    b.textContent = "こちらに直す";
    b.style.cssText = "margin-left:8px;min-height:44px;padding:4px 14px;border:1px solid #7a4a00;border-radius:8px;background:#fff;color:#7a4a00;font:inherit;cursor:pointer;";
    b.addEventListener("mousedown", (e) => e.preventDefault()); // 欄から離れる処理で、押す前にボタンが作り直されないように
    b.addEventListener("click", () => {
      if (el.disabled || el.readOnly || el.value !== el._emailNoteFor) { show(el, "", ""); return; } // 別の相手の値に変わっていたら触らない
      setValue(el, fix); show(el, "info", "直しました。正しいかご確認ください。"); el.focus();
    });
    n.appendChild(b);
  }

  function setValue(el, v) {
    el.value = v;
    el._emailSetting = true; // 自分で起こした input では、案内を消さない
    try { ["input", "change"].forEach((t) => el.dispatchEvent(new Event(t, { bubbles: true }))); }
    finally { el._emailSetting = false; }
  }

  const confirmTarget = (el) => (el.dataset.emailConfirm ? el.ownerDocument.getElementById(el.dataset.emailConfirm) : null);
  const NOT_SAME = "上のメールアドレスと一致しません。もう一度ご確認ください。";

  // 欄を離れたとき: 直せるものは直し、誤りと「もしかして」を欄の下に出す
  function review(el) {
    const raw = el.value, v = clean(raw);
    if (v !== raw) setValue(el, v);
    if (!v) { show(el, "", ""); return; }
    const of = confirmTarget(el);
    if (of) { show(el, "error", same(v, of.value) ? "" : NOT_SAME); if (same(v, of.value)) el.removeAttribute("aria-invalid"); return; }
    const err = error(v);
    if (err) { show(el, "error", err); return; }
    const sug = suggestion(v);
    if (sug) { seen.set(el, v); show(el, "suggest", "もしかして「" + sug + "」ではありませんか？", sug); return; }
    show(el, "info", v !== raw.trim() ? "全角の文字や記号を半角に直しました。正しいかご確認ください。" : "");
  }

  /**
   * 送信の直前の確かめ。直した値を欄に戻し、止める理由を { el, message } で返す（問題なければ null）。
   * 「もしかして」は、まだ見せていないときだけ一度止める。
   */
  function check(el, confirmEl) {
    const already = seen.get(el) === clean(el.value);
    review(el);
    const v = el.value, err = error(v);
    if (err) return { el, message: err };
    if (suggestion(v) && !already) return { el, message: "メールアドレスの「@」の後ろをご確認ください。" };
    if (confirmEl) {
      if (!clean(confirmEl.value)) { show(confirmEl, "error", "確認のため、メールアドレスをもう一度入力してください。"); return { el: confirmEl, message: "確認用のメールアドレスを入力してください。" }; }
      review(confirmEl);
      if (!same(v, confirmEl.value)) return { el: confirmEl, message: "確認用のメールアドレスが一致しません。" };
    }
    return null;
  }

  // 窓を使い回す画面で、前の相手の案内を残さない（プログラムで値が変わった欄の案内を消す）
  function sweep() {
    noted.forEach((el) => {
      if (!el.isConnected) noted.delete(el);
      else if (el._emailNote.textContent && el.value !== el._emailNoteFor) show(el, "", "");
    });
  }

  function install(doc) {
    const isTarget = (t) => t && t.matches && t.matches(SELECTOR);
    const all = () => doc.querySelectorAll('input[type="email"]').forEach(asText);
    if (doc.readyState === "loading") doc.addEventListener("DOMContentLoaded", all); else all();
    doc.addEventListener("focusin", (e) => { sweep(); if (isTarget(e.target)) asText(e.target); }); // あとから作られた欄
    doc.addEventListener("focusout", (e) => { if (!isTarget(e.target) || e.target.readOnly || e.target.disabled) return;
      if (e.target._emailNote && e.target._emailNote.contains(e.relatedTarget)) return; // 「こちらに直す」へ移るとき
      review(e.target);
    });
    doc.addEventListener("click", () => setTimeout(sweep, 0));
    doc.addEventListener("input", (e) => { if (isTarget(e.target) && !e.target._emailSetting) show(e.target, "", ""); });
    doc.addEventListener("paste", (e) => { if (isTarget(e.target) && e.target.dataset.emailConfirm) e.preventDefault(); });
  }

  return { clean, error, suggestion, same, check, install, HYPHEN_LIKE };
});
