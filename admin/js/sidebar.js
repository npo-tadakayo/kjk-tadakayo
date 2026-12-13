// admin/js/sidebar.js — サイドメニューの単一情報源（SSOT・非module・全画面共通）
// 旧: docpage.js / settings.js / users.js / 各HTML直書き に重複していた NAV をここへ集約。
// <nav class="sidebar-nav" id="nav"></nav> を見つけて、8グループ＋ヘルプを描画する。
// 現在地は location.pathname から自動でハイライト。mobilenav.js はイベント委譲なので順序非依存。
(function () {
  // ===== グループ定義（ここだけ直せば全画面に反映）=====
  // 2026-12-13 U1: 業務の順（今日やること→受付→見積・発注→訪問・伴走→出荷・請求・入金→申請・完了）＋調べる・管理。
  // 案件を業務ごとに絞って開く項目は /cases.html?work=○○（区分の中身は work-filters.js）
  var GROUPS = [
    { title: "今日やること", items: [
      ["/dashboard.html", "ti-chart-bar", "ホーム（今日やること）"],
    ]},
    { title: "受付・担当", items: [
      ["/cases.html?work=intake", "ti-inbox", "新しい問い合わせ・担当待ち"],
    ]},
    { title: "見積・発注", items: [
      ["/cases.html?work=quote", "ti-file-invoice", "見積・発注の案件"],
    ]},
    { title: "訪問・伴走支援", items: [
      ["/schedule.html", "ti-calendar-event", "予定（訪問カレンダー）"],
      ["/cases.html?work=visit", "ti-users-group", "伴走支援の案件"],
    ]},
    { title: "出荷・請求・入金", items: [
      ["/supply.html?tab=shipments", "ti-truck-delivery", "出荷・請求・入金"],
      ["/supply.html?tab=inventory", "ti-building-warehouse", "在庫・発注"],
      ["/warehouse.html", "ti-package", "倉庫"],
    ]},
    { title: "申請・完了", items: [
      ["/cases.html?work=apply", "ti-flag-check", "申請・完了の案件"],
    ]},
    { title: "調べる", items: [
      ["/cases.html", "ti-list-search", "案件一覧（すべて）"],
      ["/exchanges.html", "ti-messages", "やりとり（返事待ち）"], // 2026-12-13 U10: メール・電話・訪問の記録を案件をまたいで見る・返事待ち
      ["/rewards.html", "ti-report-money", "伴走実績・報酬"], // 2026-12-14 第3段: 伴走支援の記録と請求書がそろった件の月ごとの数と報酬・月の締め（管理者は全員分・ほかは自分の分）
      ["/kanban.html", "ti-layout-kanban", "カンバン"],
      ["/offices.html", "ti-building", "事業所"],
      ["/partner-admin.html", "ti-certificate", "認定パートナー"],
      ["/pricing.html", "ti-coin", "料金・送料"],
      ["/simulator.html", "ti-calculator", "売上シミュレーター"],
      ["/analytics.html", "ti-chart-arcs", "アクセス解析"],
    ]},
    { title: "管理", items: [
      ["/settings.html", "ti-settings", "設定"],
      ["/users.html", "ti-users", "ユーザー管理"],
      ["/badges.html", "ti-award", "伴走支援者バッジ"],
      // 4番目の "adminOnly" は管理者（role admin）にだけ出す（2026-11-24 経理への期末報告）。画面側も gateRole の adminOnly で止める
      ["/accounting.html", "ti-report-money", "経理報告", "adminOnly"],
    ]},
  ];
  // 倉庫の人（role=warehouse）には「倉庫」だけを出す（2026-10-24 倉庫メニュー §9.1）。
  // ロールは role.js の gateRole が window.crmRole に入れて renderCrmNav() を呼び直す。最初の描画は前回の控えを使う
  var WAREHOUSE_GROUPS = [
    { title: "倉庫", items: [["/warehouse.html", "ti-building-warehouse", "倉庫"]] },
  ];
  function currentRole() {
    if (window.crmRole) return window.crmRole;
    try { return localStorage.getItem("crmRole") || ""; } catch (e) { return ""; }
  }
  var HELP = [
    ["/manual.html", "ti-book-2", "マニュアル"],
    ["/learning.html", "ti-school", "育成コース"],
    ["/videos.html", "ti-video", "動画マニュアル"],
    ["/trainer-course.html", "ti-certificate", "トレーナーコース"], // 2026-11-12 練習生には出さない（下の render）
    ["/engineering.html", "ti-notebook", "エンジニアノート"],
  ];

  var KNOWN_WORK = { intake: 1, quote: 1, visit: 1, apply: 1 }; // work-filters.js の WORK_FILTERS と同じ4つ（見張りのテストで照合）
  function isActive(href, path) {
    // 詳細画面は親メニューをハイライト
    if (path.indexOf("case-detail") >= 0) return href === "/cases.html";
    // 案件一覧は入口が5つ（同じ cases を ?work= で開く）。work の値が項目の ?work= と一致したものだけ強調。
    // work が無い・未知の値なら「案件一覧（すべて）」（/cases.html）。Hosting の cleanUrls で path は "/cases"（.html なし）にもなる
    if (/(^|\/)cases(\.html)?$/.test(path)) {
      var work = "";
      try { work = new URLSearchParams(location.search).get("work") || ""; } catch (e) {}
      var m = /^\/cases\.html\?work=(\w+)$/.exec(href);
      if (m) return m[1] === work;
      if (href === "/cases.html") return !KNOWN_WORK[work];
      return false;
    }
    if (path.indexOf("partner") >= 0) return href === "/partner-admin.html";
    // 供給管理は入口が2つ（同じ supply.html を ?tab= で開く）。パス一致だけでなく
    // tab パラメータまで見て、一致した項目だけを強調する（in/orders=在庫・発注 / それ以外・無指定=出荷・請求・入金）
    // Hosting の cleanUrls で実際のパスは "/supply"（.html なし）になる。supply-print は別画面なので除く
    if (/(^|\/)supply(\.html)?$/.test(path)) {
      var tab = "";
      try { tab = new URLSearchParams(location.search).get("tab") || ""; } catch (e) {}
      var isStockTab = (tab === "inventory" || tab === "orders");
      return isStockTab ? href === "/supply.html?tab=inventory" : href === "/supply.html?tab=shipments";
    }
    // 末尾のファイル名で厳密一致（/cases.html・/cases いずれも可）
    var file = (path.split("/").pop() || "dashboard.html").replace(/\.html$/, "") || "dashboard";
    return href === "/" + file + ".html";
  }
  function link(it, path) {
    var active = isActive(it[0], path) ? " active" : "";
    // 折り畳み時にラベルだけ隠せるよう span で包む。title は畳んだときの吹き出しになる。
    return '<a class="nav-item' + active + '" href="' + it[0] + '" title="' + it[2] + '">'
      + '<i class="ti ' + it[1] + '" aria-hidden="true"></i><span>' + it[2] + '</span></a>';
  }
  function render() {
    var el = document.getElementById("nav");
    if (!el) return;
    var path = location.pathname;
    var html = "";
    var wh = currentRole() === "warehouse";
    (wh ? WAREHOUSE_GROUPS : GROUPS).forEach(function (g) {
      html += '<div class="nav-section">' + g.title + '</div>';
      g.items.forEach(function (it) {
        if (it[3] === "adminOnly" && currentRole() !== "admin") return;
        html += link(it, path);
      });
    });
    if (!wh) {
      html += '<div class="nav-divider-line"></div>';
      var trainee = currentRole() === "trainee";
      HELP.forEach(function (it) { if (trainee && it[0] === "/trainer-course.html") return; html += link(it, path); });
    }
    el.innerHTML = html;
  }

  // ===== 折り畳み（箱型）=====
  // 状態は localStorage に持ち、全画面で共通にする。
  // モバイル（1024px以下）はドロワー方式なので、畳んだ状態でも幅は変えない（CSS側で分岐）。
  var KEY = "crmNavCollapsed";

  function applyCollapsed(on) {
    var layout = document.querySelector(".layout");
    if (layout) layout.classList.toggle("nav-collapsed", !!on);
    var btn = document.getElementById("navToggleBtn");
    if (btn) {
      btn.setAttribute("aria-expanded", on ? "false" : "true");
      btn.setAttribute("aria-label", on ? "メニューを広げる" : "メニューを畳む");
      btn.title = on ? "メニューを広げる" : "メニューを畳む";
      var ic = btn.querySelector("i");
      if (ic) ic.className = "ti " + (on ? "ti-layout-sidebar-left-expand" : "ti-layout-sidebar-left-collapse");
    }
  }

  function mountToggle() {
    var brand = document.querySelector(".sidebar-brand");
    if (!brand || document.getElementById("navToggleBtn")) return;
    var row = document.createElement("div");
    row.className = "nav-toggle-row";
    row.innerHTML = '<span class="nav-toggle-label">メニュー</span>'
      + '<button type="button" id="navToggleBtn" class="nav-toggle" style="margin-left:auto">'
      + '<i class="ti ti-layout-sidebar-left-collapse" aria-hidden="true"></i></button>';
    brand.insertAdjacentElement("afterend", row);
    document.getElementById("navToggleBtn").addEventListener("click", function () {
      var now = !document.querySelector(".layout").classList.contains("nav-collapsed");
      try { localStorage.setItem(KEY, now ? "1" : "0"); } catch (e) {}
      applyCollapsed(now);
    });
  }

  // ログアウトボタンのラベルは各HTMLに素のテキストで書かれていて、畳んだときに
  // CSS で隠せない（折り返して崩れる）。16枚のHTMLを直すより、ここで span に包む。
  function wrapLogoutLabel() {
    var btn = document.getElementById("logoutBtn");
    if (!btn || btn.querySelector("span")) return;
    var nodes = Array.prototype.filter.call(btn.childNodes, function (n) {
      return n.nodeType === 3 && n.textContent.trim();
    });
    nodes.forEach(function (n) {
      var sp = document.createElement("span");
      sp.textContent = n.textContent.trim();
      n.parentNode.replaceChild(sp, n);
    });
    if (!btn.getAttribute("title")) btn.setAttribute("title", "ログアウト");
  }

  function boot() {
    render();
    mountToggle();
    wrapLogoutLabel();
    var on = false;
    try { on = localStorage.getItem(KEY) === "1"; } catch (e) {}
    applyCollapsed(on);
  }

  // 他JSから明示的に呼べるよう公開（任意）
  window.renderCrmNav = render;

  if (document.readyState !== "loading") boot();
  else document.addEventListener("DOMContentLoaded", boot);
})();
