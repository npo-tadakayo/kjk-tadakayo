// js/order-consent-page.js — 見積もりページ（mitsumori.html）の「承諾書のサイン＝発注」第2段（2026-11-12）の表示部品。
// 設計: 06_介護情報基盤事業/docs/改善1_承諾書で発注_設計書_20261112.md §4 段2（決定 CRM改善2_計画_20261112.md §2.1 発1・発3・発6）。
//
// ・スイッチ appConfig/settings.orderByConsent がオンのときだけ使う。公開ページは appConfig を読めないので、スイッチの状態・
//   承諾書の条文（v1.2 の全文）・各見積もりの「承諾書に焼き込む形」は、見積もりの登録（webhookMitsumori）の応答で受け取る。
//   **条文の写しはこのページに置かない**（サーバーの正本 functions/consent-document.js をそのまま表示する＝見せた文面と記録する文面が同じ）。
// ・DOM にも通信にも触れない文字列の部品だけ（node でテストできる: scripts/test-order-consent-web.mjs）。
// ・外部の読み込みなし。画面からは window.OrderConsentPage で使う。
(function (root) {
  "use strict";

  // 品番 → 表示名（functions/index.js の PRODUCT_NAMES・admin/js/order-consent.js と同じ。テストで照合）
  var PRODUCT_NAMES = {
    "cir415a-01": "介護情報基盤 汎用カードリーダ CIR415A",
    "cir315a-02": "介護情報基盤 汎用カードリーダ CIR315A（Type-A）",
    "cir315a-04": "介護情報基盤 汎用カードリーダ CIR315A（Type-C）",
  };

  // 伴走支援費の PM 値引きの行の名前（admin/js/pm-discount.js の PM_DISCOUNT_NAME と同じ。公開ページは import できないので直書き・テストで照合）
  var PM_DISCOUNT_NAME = "接続サポート等経費（伴走支援費）の値引き";
  // 事業所向けの呼び名（admin/js/support-fee-names.js の SUPPORT_FEE_LABEL と同じ。直書き・テストで照合・2026-11-15）
  var SUPPORT_FEE_LABEL = "接続サポート等経費（伴走支援費）";

  // スイッチがオンのときの画面の文言（オフのときは mitsumori.html の元の文言のまま）
  var TEXT = {
    ctaTitle: "この内容で発注しますか？",
    ctaNote: "次の画面で、お見積もりの内容と<b>承諾書（発注書を兼ねます）</b>をご確認ください。お名前を入れて同意すると、発注（受注確定）になります。"
      + "発注のあとで台数や機種を変える場合は、変更後のお見積書で、あらためて承諾書をご確認いただきます。",
    ctaButton: "この内容で発注へ進む",
    modalTitle: "ご発注の確認（承諾書への同意）",
    nameLabel: "承諾書に同意して発注される方のお名前（フルネーム）",
    nameNote: "ご入力のお名前で、上の承諾書（発注書を兼ねます）に署名したものとして記録します。署名の日時は送信した時刻です。",
    agreeText: "上の承諾書（発注書を兼ねます）の内容、利用規約・個人情報保護方針を確認し、同意して発注します",
    agreeMissing: "承諾書への同意にチェックをお願いします",
    submit: "承諾書に同意して発注する",
    sending: "送信中...",
  };

  // HTML の文字の置き換え。画面の JS の正本 admin/js/html-escape.js と同じ中身（& < > " ' の5文字・null と undefined だけ空）。
  // このページは import できない普通のスクリプトなので写しを持つ（2026-12-13 CRM改良 2-7・M7。scripts/test-html-escape.mjs が同じ答えか確かめる）
  function esc(t) {
    return String(t == null ? "" : t).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#39;");
  }
  function yen(n) { return "¥" + (Number(n) || 0).toLocaleString("ja-JP"); }

  /** 承諾書の条文として表示してよい形か（題名・版・条・同意文がそろっている） */
  function isValidDocument(d) {
    return !!d && typeof d === "object" && typeof d.version === "string" && !!d.version
      && typeof d.title === "string" && Array.isArray(d.sections) && d.sections.length > 0
      && d.sections.every(function (s) { return s && typeof s.title === "string" && typeof s.body === "string"; })
      && typeof d.consent_statement === "string" && !!d.consent_statement;
  }

  /** 見積もり1件の品目の行（「… CIR415A：3台（補助対象 2台＋追加 1台）」）。admin/js/order-consent.js の itemsText と同じ文面 */
  function itemsLines(items) {
    var list = Array.isArray(items) ? items : [];
    return list.map(function (i) {
      var sub = Number(i && i.subsidyQty) || 0, ext = Number(i && i.extraQty) || 0;
      if (sub + ext <= 0) return "";
      return (PRODUCT_NAMES[i.sku] || i.sku) + "：" + (sub + ext) + "台（補助対象 " + sub + "台" + (ext ? "＋追加 " + ext + "台" : "") + "）";
    }).filter(Boolean);
  }

  /**
   * 「本書に表示する見積書（発注の内容）」の HTML。entries は webhookMitsumori が返した consentEntry（承諾書に焼き込む形）。
   * 1件でも欠けていれば null（呼び出し側は申込の画面を開かない）。
   * opts.fromLink … 見積書メールのリンクから開いたとき（2026-12-04）。入力欄が無いので、末尾の「内容を変える場合」の案内を替える
   */
  function quotesHtml(entries, opts) {
    var list = Array.isArray(entries) ? entries : [];
    if (!list.length || list.some(function (e) { return !e || !e.estNo || !e.amounts; })) return null;
    var total = 0, grant = 0, self = 0;
    var cards = list.map(function (e) {
      var a = e.amounts || {};
      total += Number(a.totalIncl) || 0; grant += Number(a.grantAmt) || 0; self += Number(a.selfPay) || 0;
      var lines = itemsLines(e.items);
      return '<div class="oc-quote">'
        + '<div class="oc-row"><span class="oc-k">見積番号</span><span class="oc-v"><b>' + esc(e.estNo) + "</b>（第" + esc(e.version) + "版）</span></div>"
        + '<div class="oc-row"><span class="oc-k">事業所</span><span class="oc-v">' + esc([e.corpName, e.officeName].filter(Boolean).join("　")) + "</span></div>"
        + '<div class="oc-row"><span class="oc-k">品目・台数</span><span class="oc-v">' + (lines.length ? lines.map(esc).join("<br>") : "—") + "</span></div>"
        + '<div class="oc-row"><span class="oc-k">金額（税込）</span><span class="oc-v"><b>' + yen(a.totalIncl) + "</b>"
        // 伴走支援費なし（カードリーダーのみ・2026-12-10）は「うち接続サポート等経費 ¥0」とは書かず、カードリーダーのみであることと金額調整だけを書く
        + (a.noAccompany === true
          ? '<span class="oc-sub">（カードリーダーのみ・' + SUPPORT_FEE_LABEL + 'なし' + (Number(a.discount) ? "・金額調整 −" + yen(a.discount) : "") + "）</span>"
          : '<span class="oc-sub">（うち' + SUPPORT_FEE_LABEL + ' ' + yen(a.accompanyFee) + (Number(a.discount) ? "・金額調整 −" + yen(a.discount) : "") + "）</span>")
        // 承諾書に焼き込まれた PM 値引き（amounts.pmDiscount）があるときだけ1行足す（無い承諾書の出力は今までと同じ・2026-11-15）
        + (Number(a.pmDiscount) > 0 ? '<br><span class="oc-sub">' + esc(PM_DISCOUNT_NAME) + " −" + yen(a.pmDiscount) + "</span>" : "")
        + '<br><span class="oc-sub">助成金充当 ' + yen(a.grantAmt) + "　自己負担 " + yen(a.selfPay) + "</span></span></div>"
        + "</div>";
    }).join("");
    var sum = list.length > 1
      ? '<div class="oc-total">合計（' + list.length + "事業所）　<b>" + yen(total) + "</b>（助成金充当 " + yen(grant) + "／自己負担 " + yen(self) + "）</div>"
      : "";
    return '<div class="oc-head">本書に表示する見積書（発注の内容）</div>' + cards + sum
      + '<div class="oc-note">' + ((opts && opts.fromLink) ? LINK_TEXT.changeNote
        : "見積書の内容（品目・台数・金額）を変える場合は、「やめる」を押して、お見積もりの入力欄で選び直してください（新しい版のお見積書になります）。") + "</div>";
  }

  // ===== 見積書メールのリンクから開いたとき（mitsumori.html#order=…・2026-12-04）=====
  // サーバーの functions/quote-order-link.js と同じ規則（テストで照合）。見積もりIDは英数字、鍵は16進32文字、"." でつなぎ "-" で区切る
  var MAX_LINK_QUOTES = 20;
  /**
   * order= の値（mitsumori.html の head の script が #order= ／旧 ?order= から取り出した、デコード前の文字列）を読む。形が違えば null
   */
  function parseOrderParam(raw) {
    if (raw == null) return null;
    var v;
    try { v = decodeURIComponent(String(raw)).trim(); } catch (e) { return null; }
    if (!v || v.length > 2000) return null;
    var parts = v.split("-");
    if (parts.length > MAX_LINK_QUOTES) return null;
    var out = [], seen = {};
    for (var i = 0; i < parts.length; i++) {
      var p = /^([A-Za-z0-9]{1,40})\.([0-9a-f]{32})$/.exec(parts[i]);
      if (!p || seen[p[1]]) return null;
      seen[p[1]] = true;
      out.push({ quoteId: p[1], quoteToken: p[2] });
    }
    return out;
  }

  var LINK_TEXT = {
    title: "お見積もりのご発注（承諾書への同意）",
    loading: "お見積もりを確認しています...",
    lead: "担当スタッフがお送りしたお見積もりです。内容をご確認のうえ、「承諾書を確認して発注へ進む」から、承諾書（発注書を兼ねます）にお名前を入れて同意してください。同意すると、ご発注（受注確定）になります。",
    button: "承諾書を確認して発注へ進む",
    changeNote: "見積書の内容（品目・台数・金額）を変えたい場合は、ここでは発注せずに、お見積書のメールにご返信ください。担当スタッフが新しいお見積書をお送りします。",
    paperNote: "紙の承諾書でのご発注をご希望の場合も、お見積書のメールにご返信ください。",
    doneEmail: "ご登録のメールアドレス",
  };
  // 電話はサポートデスクの番号だけ（タダカヨが対外的に書く番号はこれだけ・2026-11-16 決定）
  var LINK_CONTACT = "お手数ですが、お見積書のメールにご返信いただくか、お電話（NPO法人タダカヨ 介護情報基盤伴走支援サポートデスク 050-8894-9502）でご連絡ください。";

  /**
   * リンクから開いたときに、発注を受けられない理由の文（サーバー getQuoteForOrder の code・acceptQuote の断りの code）。
   * 事業所向けの言い回し。知らない code は汎用の文。
   */
  function linkStateText(code) {
    var c = String(code || "");
    if (c === "order_by_consent_off") return "このアドレスからのオンラインでのご発注は、いま受け付けていません。" + LINK_CONTACT;
    if (c === "not_found" || c === "invalid_quotes") return "お見積もりが見つかりませんでした。メールのアドレスが途中で切れていないかご確認ください。" + LINK_CONTACT;
    if (c === "already_accepted") return "このお見積もりは、すでにお申し込み済みです。内容を変えたい場合は、" + LINK_CONTACT;
    if (c === "old_version" || c === "not_issued") return "このお見積もりには、新しい版のお見積書が出ています。いちばん新しいお見積書のメールのアドレスからお進みください。見当たらない場合は、" + LINK_CONTACT;
    if (c === "expired") return "このお見積もりは有効期限が切れています。新しいお見積書をお送りしますので、" + LINK_CONTACT;
    if (c === "consent_version_mismatch") return "承諾書の版が新しくなりました。お手数ですが、ページを読み込み直して、最新の承諾書をご確認ください。";
    return "このアドレスからはご発注いただけませんでした。" + LINK_CONTACT;
  }

  /** 承諾書の全文（題名・前文・各条・利用規約とプライバシーポリシーのアドレス・発行者）の HTML */
  function documentHtml(d) {
    if (!isValidDocument(d)) return null;
    var secs = d.sections.map(function (s) {
      return '<section class="oc-sec"><h4>' + esc(s.title) + "</h4><p>" + esc(s.body) + "</p></section>";
    }).join("");
    var links = (d.terms_url ? '利用規約: <a href="' + esc(d.terms_url) + '" target="_blank" rel="noopener noreferrer">' + esc(d.terms_url) + "</a>" : "")
      + (d.privacy_url ? '<br>プライバシーポリシー: <a href="' + esc(d.privacy_url) + '" target="_blank" rel="noopener noreferrer">' + esc(d.privacy_url) + "</a>" : "");
    return '<div class="oc-doc-title">' + esc(d.title) + "</div>"
      + '<div class="oc-doc-ver">条文の版 ' + esc(d.version) + "</div>"
      + (d.preamble ? '<p class="oc-pre">' + esc(d.preamble) + "</p>" : "")
      + secs
      + (links ? '<p class="oc-links">' + links + "</p>" : "")
      + '<div class="oc-statement"><div class="oc-statement-h">確認・承諾</div><p>' + esc(d.consent_statement) + "</p></div>"
      + (d.issuer ? '<p class="oc-issuer">' + esc(d.issuer) + (d.issuer_detail ? "<br>" + esc(d.issuer_detail) : "") + "</p>" : "");
  }

  /** acceptQuote に足す同意の印 */
  function consentPayload(d) { return { agreed: true, version: String((d && d.version) || "") }; }

  /** 承諾書のアドレスとして載せてよいか（サーバーが返した consentUrl。https の /consent?t= だけ） */
  function safeConsentUrl(u) {
    var s = String(u || "");
    return /^https:\/\/[a-z0-9.-]+\/consent\?t=[A-Za-z0-9_-]{16,128}$/.test(s) ? s : "";
  }

  /**
   * 受け付けたあとの表示（承諾書のアドレス入り）。
   * mailed はサーバーの応答（受注確認のメールを送れたか）。false のときだけ「お送りしました」と書かず、担当から連絡すると書く
   * （送れなかったのに「お送りしました」と出さない・2026-11-12 スイッチ前の点検。未指定は従来の文言）。
   * already が true（同じ見積もりの二重送信。サーバーの応答 status:"already"）のときは「すでに受け付けています」と出し、
   * このときはメールを送っていないので「お送りしました」とは書かない（2026-11-12 画面確認 低-4）。
   */
  function doneHtml(p) {
    var o = p || {};
    var url = safeConsentUrl(o.consentUrl);
    var head = o.already
      ? "<b>このご発注（承諾書への同意）は、すでに受け付けています。</b>"
      : "<b>ご発注（承諾書への同意）を受け付けました。</b>";
    var mailLine = o.already ? "" : (o.mailed === false
      ? "受注確認のメールを自動でお送りできませんでした。担当スタッフから、あらためて受注確認のご連絡をいたします。<br>"
      : "受注確認のメールを " + esc(o.email || "") + " 宛にお送りしました。<br>");
    return head + (o.label ? "（" + esc(o.label) + "）" : "") + "<br>"
      + (o.listHtml ? o.listHtml + "<br>" : "")
      + (o.failedHtml ? o.failedHtml + "<br>" : "")
      + (url ? 'ご同意いただいた承諾書は、<a href="' + esc(url) + '" target="_blank" rel="noopener">こちらのアドレス</a>でいつでもご覧いただけます（印刷・PDF保存もできます）。<br>' : "")
      + mailLine
      // 伴走支援費なし（カードリーダーのみ・2026-12-10）のときは、伴走支援の日程の話を出さない（o.noAccompany は呼び出し側が全件の amounts から決める）
      + (o.noAccompany === true ? "このあと担当スタッフから、カードリーダーの発送についてご連絡します。"
        : "このあと担当スタッフから、カードリーダーの発送と伴走支援の日程についてご連絡します。");
  }

  /**
   * 受け付けた事業所の一覧（まとめ申込の完了の表示。スイッチのオン・オフ共通）。2026-11-12 画面確認 低。
   * 1行＝「・事業所名（案件#9101）」。事業所名は画面が持っている名前（nameOf(quoteId) が返す。見積もりの登録の応答の
   * officeName ／ 入力欄の事業所名）。出荷番号（SO-…）は事業所には意味の無い内部の番号なので出さない。
   * 名前が分からないときは「・案件#9101」だけ（従来の形から出荷番号を除いたもの）。
   */
  function doneListHtml(results, nameOf) {
    return (results || []).filter(function (r) { return r && !r.error; }).map(function (r) {
      var name = typeof nameOf === "function" ? String(nameOf(r.quoteId) || "").trim() : "";
      var no = r.caseNumber != null ? "案件#" + r.caseNumber : "";
      if (name) return "・" + esc(name) + (no ? "（" + esc(no) + "）" : "");
      return no ? "・" + esc(no) : "";
    }).filter(Boolean).join("<br>");
  }

  var CONTACT = "お電話またはメールでご連絡ください"; // ページの他のエラーと同じ書き方（新しい連絡先は書かない）

  /**
   * 発注の送信が断られたときに事業所の画面に出す文（スイッチがオンの道の応答の code で出し分ける。2026-11-12 画面確認 低）。
   * サーバーの文は職員の画面と共通の言い回し（「最新の版の承諾書をいただいてください」など）を含むので、ここで事業所向けに置き換える。
   * 置き換えないもの（そのままで事業所向けの文）は "" を返す＝呼ぶ側はサーバーの message をそのまま出す。
   * @param {{code?:string, message?:string, multi?:boolean, nameOfEstNo?:function}} p
   *   multi: まとめ発注（2事業所以上）か。nameOfEstNo: 見積番号 → 事業所名（サーバーの文の末尾「（見積番号）」から引く）
   */
  function errorText(p) {
    var o = p || {};
    var code = String(o.code || "");
    var m = /（([^（）]+)）\s*$/.exec(String(o.message || ""));
    var label = m ? m[1] : "";
    var name = label && typeof o.nameOfEstNo === "function" ? String(o.nameOfEstNo(label) || "").trim() : "";
    var who = name ? "「" + name + "」" : ""; // 事業所名に（）が入ることがあるので「」で囲む
    if (code === "already_accepted") {
      return o.multi
        ? "すでにお申し込み済みの事業所" + who + "が含まれているため、まとめての発注を受け付けられませんでした。"
          + "お手数ですが、その事業所を外してお見積もりを作り直すか、" + CONTACT + "。"
        : "このお見積もりは、すでにお申し込み済みです。内容を変えたい場合は、お手数ですが、" + CONTACT + "。";
    }
    if (code === "old_version" || code === "not_issued") {
      return o.multi
        ? "新しいお見積書が発行されている事業所" + who + "が含まれているため、まとめての発注を受け付けられませんでした。"
          + "お手数ですが、ページを読み込み直してお見積もりを作り直すか、" + CONTACT + "。"
        : "新しいお見積書が発行されているため、このお見積もりでは発注を受け付けられませんでした。"
          + "お手数ですが、ページを読み込み直してお見積もりを作り直すか、" + CONTACT + "。";
    }
    if (code === "not_group" || code === "group_mismatch" || code === "duplicate_case" || code === "duplicate_quote") {
      return "まとめての発注を受け付けられませんでした。お手数ですが、ページを読み込み直してお見積もりを作り直すか、" + CONTACT + "。";
    }
    if (code === "order_by_consent_off") {
      // サーバーの入口で返す事業所向けの文と同じ（トランザクションの中で切れたときは職員向けの文で返るため、ここでそろえる）
      return "設定が変わりました。お手数ですが、ページを読み込み直してからもう一度お試しください";
    }
    return "";
  }

  root.OrderConsentPage = {
    PRODUCT_NAMES: PRODUCT_NAMES, PM_DISCOUNT_NAME: PM_DISCOUNT_NAME, TEXT: TEXT, isValidDocument: isValidDocument, itemsLines: itemsLines,
    quotesHtml: quotesHtml, documentHtml: documentHtml, consentPayload: consentPayload, safeConsentUrl: safeConsentUrl, doneHtml: doneHtml,
    doneListHtml: doneListHtml, errorText: errorText,
    parseOrderParam: parseOrderParam, LINK_TEXT: LINK_TEXT, linkStateText: linkStateText, MAX_LINK_QUOTES: MAX_LINK_QUOTES,
  };
})(typeof window !== "undefined" ? window : globalThis);
