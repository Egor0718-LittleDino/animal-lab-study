/* 國防醫學院動物中心考前準備站 — 全鍵盤互動投影片與題庫引擎
 * 支援：放大版投影片模式、逐題焦點模式、語意重點高亮、字體縮放 (+ / -)、
 *       全鍵盤切換（←/→、1–4、Space、V、S、G/F、Q–T、? 快捷鍵說明）、
 *       房舍排序、SVG 耳號模擬、全站搜尋、實戰模擬考、錯題本、魚堡同步
 */
(function () {
  const UNITS = window.NDMC_UNITS || [];
  const MCQS = window.NDMC_MCQS || [];
  const ESSAYS = window.NDMC_ESSAYS || [];

  const K_MCQ = "ndmc_lab_mcq_v1";
  const K_WRONG = "ndmc_lab_wrong_mcq_v1";
  const K_ESSAY = "ndmc_lab_essay_v1";
  const K_MATCH = "ndmc_lab_match_v1";
  const K_THEME = "ndmc_lab_theme_v1";
  const K_SCALE = "ndmc_lab_scale_v1";

  const SCALES = ["md", "lg", "xl", "xxl"];
  const SCALE_LABELS = { md: "標準 (16px)", lg: "放大 (18px)", xl: "特大 (20px)", xxl: "超大 (22px)" };
  const UNIT_TABS = ["notes", "match", "mcq", "essay"];
  const RIGHT_KEYS = ["Q", "W", "E", "R", "T"];

  const load = (k, d) => {
    try {
      const r = localStorage.getItem(k);
      return r ? JSON.parse(r) : d;
    } catch (_) {
      return d;
    }
  };
  const save = (k, v) => {
    try {
      localStorage.setItem(k, JSON.stringify(v));
    } catch (_) {}
  };
  const esc = (s) =>
    String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

  /* Safe semantic text formatter: escapes HTML first, then converts !!...!!, ==...==, **...** */
  function rich(raw) {
    let s = esc(raw);
    s = s.replace(/!!([^!]+?)!!/g, '<mark class="hl-danger">$1</mark>');
    s = s.replace(/==([^=]+?)==/g, '<mark class="hl-key">$1</mark>');
    s = s.replace(/\*\*([^*]+?)\*\*/g, '<strong class="hl-strong">$1</strong>');
    return s;
  }

  /* Auto-highlight key numbers & high-yield phrases in MCQ explanations */
  function richMcqExp(raw) {
    let s = esc(raw);
    const dangerRe =
      /(不能超過\s*100g|不能超過\s*130g|100g|130g|15–20%|20–25%|25%\s*以上|10%|20%|小於\s*2\s*秒|&lt;\s*2\s*秒|超過\s*2\s*秒|2\s*週|1\s*週|一週後|3\s*天前|24\s*小時|21\s*天|30\s*分鐘|0–7\s*天|7–14\s*天|14\s*天至離乳|1\.6\s*至\s*3\.2\s*mL|0\.2\s*至\s*0\.3\s*mL|1\s*至\s*1\.5\s*mL|&gt;\s*20\s*mm|&gt;\s*40\s*mm|超過\s*10\s*分鐘|超過\s*3\s*小時|全區負壓|嚴禁[^。！；，]+|不得[^。！；，]+)/g;
    s = s.replace(dangerRe, '<mark class="hl-danger">$1</mark>');
    s = s.replace(/「([^」]+)」/g, '「<mark class="hl-key">$1</mark>」');
    return s;
  }

  function formatTableCell(cell) {
    const s = esc(cell);
    if (/全區負壓|不可|不能|建議安樂死|25%\s*以上|腹式呼吸|血壓\s*↓↓|無膽囊/.test(cell)) {
      return `<span class="tbl-neg">${s}</span>`;
    }
    if (/正壓|有膽囊|適宜手術/.test(cell)) {
      return `<span class="tbl-pos">${s}</span>`;
    }
    return s;
  }

  function shuffle(arr) {
    const a = arr.slice();
    for (let i = a.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [a[i], a[j]] = [a[j], a[i]];
    }
    return a;
  }

  const state = {
    route: "hub",
    unitId: UNITS[0] ? UNITS[0].id : "center",
    unitTab: "notes",
    notesView: "slide",
    slideIdx: 0,
    mcqView: "focus",
    mcqIdx: 0,
    mcqFilter: "all",
    mcqOrder: null,
    essayView: "focus",
    essayIdx: 0,
    essayFilter: "all",
    essayMode: "standard",
    essayOpen: {},
    mcqAns: load(K_MCQ, {}),
    wrongMcq: load(K_WRONG, {}),
    essayState: load(K_ESSAY, {}),
    matchDone: load(K_MATCH, {}),
    matchSess: null,
    activeTool: "order",
    orderMode: "std6",
    orderPool: [],
    orderPicked: [],
    orderResult: null,
    earMode: "free",
    earSelected: new Set(),
    earTarget: null,
    earFeedback: null,
    searchQuery: "",
    mock: null,
    kbdModalOpen: false,
  };

  function persistAll() {
    save(K_MCQ, state.mcqAns);
    save(K_WRONG, state.wrongMcq);
    save(K_ESSAY, state.essayState);
    save(K_MATCH, state.matchDone);
    updateNavBadge();
  }

  function unitById(id) {
    return UNITS.find((u) => u.id === id) || UNITS[0];
  }

  function getStats() {
    const mcqDone = Object.keys(state.mcqAns).length;
    const mcqRight = Object.values(state.mcqAns).filter((x) => x && x.ok).length;
    const essayMastered = Object.values(state.essayState).filter((x) => x && x.status === "mastered").length;
    const essayReview = Object.values(state.essayState).filter((x) => x && x.status === "review").length;
    const wrongMcqCount = Object.keys(state.wrongMcq).length;
    const matchRounds = Object.values(state.matchDone).reduce((a, b) => a + (Number(b) || 0), 0);
    const unitStats = UNITS.map((u) => {
      const qs = MCQS.filter((q) => q.unit === u.id);
      const done = qs.filter((q) => state.mcqAns[q.id]).length;
      const right = qs.filter((q) => state.mcqAns[q.id] && state.mcqAns[q.id].ok).length;
      const es = ESSAYS.filter((e) => e.unit === u.id);
      const eDone = es.filter((e) => state.essayState[e.id] && state.essayState[e.id].status === "mastered").length;
      return {
        id: u.id,
        code: u.code,
        title: u.title,
        done,
        right,
        total: qs.length,
        pct: qs.length ? Math.round((done / qs.length) * 100) : 0,
        eDone,
        eTotal: es.length,
      };
    });
    return {
      mcqDone,
      mcqRight,
      mcqTotal: MCQS.length,
      essayDone: essayMastered,
      essayReview,
      essayTotal: ESSAYS.length,
      wrongMcqCount,
      wrongCount: wrongMcqCount + essayReview,
      matchRounds,
      unitStats,
    };
  }
  window.NDMC_APP_STATS = getStats;

  function updateNavBadge() {
    const badge = document.getElementById("nav-wrong-count");
    if (!badge) return;
    const c = getStats().wrongCount;
    badge.textContent = String(c);
    badge.hidden = c === 0;
  }

  function setRoute(route, opts) {
    state.route = route;
    if (opts && opts.unitId) {
      if (state.unitId !== opts.unitId) {
        state.slideIdx = 0;
        state.mcqIdx = 0;
        state.matchSess = null;
      }
      state.unitId = opts.unitId;
    }
    if (opts && opts.unitTab) state.unitTab = opts.unitTab;
    if (opts && opts.openEssay) {
      state.essayOpen[opts.openEssay] = true;
      const idx = getFilteredEssays().findIndex((e) => e.id === opts.openEssay);
      if (idx >= 0) state.essayIdx = idx;
    }
    document.querySelectorAll(".nav-btn").forEach((b) => {
      b.classList.toggle("active", b.dataset.route === route);
    });
    render();
    window.scrollTo({ top: 0, behavior: "smooth" });
  }

  /* ===================== THEME & FONT SCALE ===================== */
  function initThemeAndScale() {
    const saved = load(K_THEME, "");
    const prefersDark = window.matchMedia && window.matchMedia("(prefers-color-scheme: dark)").matches;
    const active = saved || (prefersDark ? "dark" : "light");
    applyTheme(active, false);
    const btn = document.getElementById("theme-toggle");
    if (btn) {
      btn.addEventListener("click", () => {
        const cur = document.documentElement.dataset.theme || active;
        applyTheme(cur === "dark" ? "light" : "dark", true);
      });
    }

    const savedScale = load(K_SCALE, "lg");
    applyScale(SCALES.includes(savedScale) ? savedScale : "lg", false);
    const dec = document.getElementById("scale-dec");
    const inc = document.getElementById("scale-inc");
    if (dec) dec.addEventListener("click", () => stepScale(-1));
    if (inc) inc.addEventListener("click", () => stepScale(1));

    const kbdBtn = document.getElementById("kbd-help-btn");
    if (kbdBtn) kbdBtn.addEventListener("click", () => toggleKbdModal(true));
  }

  function applyTheme(mode, store) {
    document.documentElement.dataset.theme = mode;
    if (store) save(K_THEME, mode);
    const sun = document.getElementById("theme-icon-sun");
    const moon = document.getElementById("theme-icon-moon");
    if (sun && moon) {
      sun.hidden = mode === "dark";
      moon.hidden = mode !== "dark";
    }
  }

  function applyScale(scale, announce) {
    document.documentElement.dataset.scale = scale;
    save(K_SCALE, scale);
    if (announce && window.showToast) {
      window.showToast(`字體大小：${SCALE_LABELS[scale]}`, "info");
    }
  }

  function stepScale(delta) {
    const cur = document.documentElement.dataset.scale || "lg";
    const idx = Math.max(0, Math.min(SCALES.length - 1, SCALES.indexOf(cur) + delta));
    applyScale(SCALES[idx], true);
  }

  function toggleKbdModal(open) {
    const existing = document.getElementById("kbd-modal-ov");
    if (existing) existing.remove();
    state.kbdModalOpen = Boolean(open);
    if (!open) return;

    const ov = document.createElement("div");
    ov.id = "kbd-modal-ov";
    ov.className = "modal-backdrop";
    ov.innerHTML = `
      <div class="modal-sheet" role="dialog" aria-modal="true" aria-labelledby="kbd-modal-title">
        <div class="modal-head">
          <h2 id="kbd-modal-title">鍵盤快捷鍵總覽</h2>
          <button type="button" class="icon-close" id="kbd-close" aria-label="關閉">
            <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M18 6 6 18M6 6l12 12"/></svg>
          </button>
        </div>
        <p class="modal-desc">所有主要介面皆可免滑鼠操作；輸入草稿或搜尋文字時快捷鍵會自動暫停，按 <kbd class="kbd">Esc</kbd> 可離開輸入框或關閉視窗。</p>
        <table class="kbd-table">
          <thead><tr><th>適用畫面</th><th>按鍵</th><th>功能</th></tr></thead>
          <tbody>
            <tr><td>全站通用</td><td><kbd class="kbd">Alt</kbd> + <kbd class="kbd">1</kbd>–<kbd class="kbd">5</kbd></td><td>切換 總覽／必考問答／互動特訓／模擬考／錯題本</td></tr>
            <tr><td>全站通用</td><td><kbd class="kbd">+</kbd> / <kbd class="kbd">-</kbd></td><td>即時放大／縮小全站字體</td></tr>
            <tr><td>全站通用</td><td><kbd class="kbd">?</kbd> / <kbd class="kbd">Esc</kbd></td><td>開啟快捷鍵說明 ／ 關閉彈窗</td></tr>
            <tr><td>首頁總覽</td><td><kbd class="kbd">1</kbd>–<kbd class="kbd">7</kbd></td><td>直接進入單元 U1–U7 投影片</td></tr>
            <tr><td>單元頁內</td><td><kbd class="kbd">[</kbd> / <kbd class="kbd">]</kbd></td><td>切換分頁（投影片／連連看／單選／問答）</td></tr>
            <tr><td>單元頁內</td><td><kbd class="kbd">Shift</kbd> + <kbd class="kbd">←</kbd>/<kbd class="kbd">→</kbd></td><td>切換上一個／下一個單元（U1–U7）</td></tr>
            <tr><td>考點投影片</td><td><kbd class="kbd">←</kbd> <kbd class="kbd">→</kbd> / <kbd class="kbd">Space</kbd> / <kbd class="kbd">V</kbd></td><td>上一張／下一張 ／ 切換投影片或全部清單</td></tr>
            <tr><td>單選題庫</td><td><kbd class="kbd">1</kbd>–<kbd class="kbd">4</kbd> (或 <kbd class="kbd">A</kbd>–<kbd class="kbd">D</kbd>)</td><td>直接作答選項 A–D；<kbd class="kbd">←</kbd>/<kbd class="kbd">→</kbd> 換題；<kbd class="kbd">V</kbd> 切列表</td></tr>
            <tr><td>必考問答</td><td><kbd class="kbd">Space</kbd> / <kbd class="kbd">S</kbd> / <kbd class="kbd">G</kbd> / <kbd class="kbd">F</kbd></td><td>看答案 ／ 切學長速記 ／ 標掌握 ／ 標待加強（<kbd class="kbd">1</kbd>–<kbd class="kbd">9</kbd> 勾清單）</td></tr>
            <tr><td>觀念連連看</td><td>左 <kbd class="kbd">1</kbd>–<kbd class="kbd">5</kbd> ｜ 右 <kbd class="kbd">Q</kbd>–<kbd class="kbd">T</kbd></td><td>鍵盤配對卡片；<kbd class="kbd">←</kbd>/<kbd class="kbd">→</kbd> 換組；<kbd class="kbd">R</kbd> 重洗</td></tr>
            <tr><td>房舍排序</td><td><kbd class="kbd">1</kbd>–<kbd class="kbd">7</kbd> / <kbd class="kbd">Backspace</kbd> / <kbd class="kbd">Enter</kbd></td><td>依序排入區域 ／ 退回上一步 ／ 核對順序</td></tr>
            <tr><td>小鼠耳號</td><td>右耳 <kbd class="kbd">1</kbd>–<kbd class="kbd">3</kbd> ｜ 左耳 <kbd class="kbd">Q</kbd><kbd class="kbd">W</kbd><kbd class="kbd">E</kbd><kbd class="kbd">R</kbd></td><td>切換剪耳缺口；<kbd class="kbd">Enter</kbd> 送出；<kbd class="kbd">N</kbd> 換題；<kbd class="kbd">C</kbd> 清除</td></tr>
          </tbody>
        </table>
      </div>
    `;
    document.body.appendChild(ov);
    ov.addEventListener("click", (e) => {
      if (e.target === ov) toggleKbdModal(false);
    });
    ov.querySelector("#kbd-close").onclick = () => toggleKbdModal(false);
    ov.querySelector("#kbd-close").focus();
  }

  /* ===================== HELPER: BUILD UNIT SLIDES ===================== */
  function buildUnitSlides(u) {
    const slides = [];
    if (u.mnemonics && u.mnemonics.length) {
      slides.push({ kind: "mnemonics", title: `${u.code} 核心口訣與必考地圖`, hot: true, mnemonics: u.mnemonics });
    }
    (u.notes || []).forEach((n, idx) => {
      slides.push({ kind: "note", index: idx + 1, ...n });
    });
    (u.tables || []).forEach((t) => {
      slides.push({ kind: "table", title: t.title, hot: true, table: t });
    });
    return slides;
  }

  function getFilteredMcqs(list, scopeKey) {
    let filtered = list.slice();
    if (state.mcqFilter === "hot") filtered = filtered.filter((q) => q.hot);
    else if (state.mcqFilter === "todo") filtered = filtered.filter((q) => !state.mcqAns[q.id]);
    else if (state.mcqFilter === "wrong") filtered = filtered.filter((q) => state.wrongMcq[q.id]);
    if (state.mcqOrder && state.mcqOrder.scope === scopeKey) {
      const idxMap = new Map(state.mcqOrder.ids.map((id, i) => [id, i]));
      filtered.sort((a, b) => (idxMap.get(a.id) ?? 999) - (idxMap.get(b.id) ?? 999));
    }
    return filtered;
  }

  function getFilteredEssays(unitFilterId) {
    let list = unitFilterId ? ESSAYS.filter((e) => e.unit === unitFilterId) : ESSAYS.slice();
    if (!unitFilterId) {
      if (state.essayFilter === "common") list = list.filter((e) => e.species === "大小鼠共通");
      else if (state.essayFilter === "mouse") list = list.filter((e) => e.species === "小鼠" || e.species === "大小鼠共通");
      else if (state.essayFilter === "rat") list = list.filter((e) => e.species === "大鼠" || e.species === "大小鼠共通");
      else if (state.essayFilter === "todo") list = list.filter((e) => !(state.essayState[e.id] && state.essayState[e.id].status === "mastered"));
    }
    return list;
  }

  /* ===================== HUB VIEW ===================== */
  function renderHub() {
    const st = getStats();
    const acc = st.mcqDone ? Math.round((st.mcqRight / st.mcqDone) * 100) : 0;
    const e01Mastered = state.essayState.E01 && state.essayState.E01.status === "mastered";

    return `
      <section class="hero-grid">
        <div class="card hero-card">
          <h1>國防醫學院動物中心 — 考前總複習與出題訓練站</h1>
          <p>
            完整整合 4 份原廠教材：<strong>放大版考點投影片</strong>（螢光重點＋紅底紅線標記）、<strong>${MCQS.length} 題單選</strong>、<strong>${ESSAYS.length} 題必考問答（含學長速記版）</strong>、72 組連連看與實戰模擬考，全面支援鍵盤快速切換與魚堡自動餵魚！
          </p>
          <div class="hero-actions">
            <button type="button" class="btn primary" data-go="mock">開始實戰模擬考（含死當關）</button>
            <button type="button" class="btn" data-go="essays">必考問答默寫（佔 50 分）</button>
            <button type="button" class="btn" data-go="tools">動線排序＆耳號互動模擬</button>
          </div>
          <div class="kbd-strip">
            <span><kbd class="kbd">1</kbd>–<kbd class="kbd">7</kbd> 直開單元 U1–U7</span>
            <span><kbd class="kbd">+</kbd>/<kbd class="kbd">-</kbd> 縮放字體</span>
            <span><kbd class="kbd">?</kbd> 全部快捷鍵</span>
          </div>
        </div>

        <div class="card fatal-card">
          <div>
            <span class="fatal-badge">死當警戒・第 1 題必過</span>
            <h2 style="margin-top:10px">動物中心代養流程（不計分，答錯直接不及格！）</h2>
            <p style="margin-top:6px">
              ${rich("① ==動物實驗申請表（IACUC）== → ② ==通行卡＆動物實驗資格證明== → ③ ==動物中心管理系統「代養入室申請」==與==代養空間==核准。")}
            </p>
          </div>
          <div style="display:flex;gap:8px;flex-wrap:wrap;align-items:center">
            <button type="button" class="btn danger" data-open-fatal="E01">立即默寫檢核第 1 題</button>
            ${e01Mastered ? `<span class="chip ok">已檢核過關</span>` : `<span class="chip hot">尚未完成自評</span>`}
          </div>
        </div>
      </section>

      <section class="kpi-grid" aria-label="學習進度統計">
        <div class="kpi-box">
          <small>單選題庫進度</small>
          <strong>${st.mcqDone} / ${st.mcqTotal}</strong>
          <span class="kpi-sub">${st.mcqDone ? `累計正確率 ${acc}%` : "尚未開始刷題"}</span>
        </div>
        <div class="kpi-box">
          <small>必考問答掌握</small>
          <strong>${st.essayDone} / ${st.essayTotal}</strong>
          <span class="kpi-sub">佔真實考卷 50% 分數</span>
        </div>
        <div class="kpi-box">
          <small>連連看通關</small>
          <strong>${st.matchRounds} 回</strong>
          <span class="kpi-sub">共 72 組高頻配對概念</span>
        </div>
        <div class="kpi-box">
          <small>待加強錯題</small>
          <strong style="color:${st.wrongCount ? "var(--bad)" : "var(--good)"}">${st.wrongCount}</strong>
          <span class="kpi-sub">單選 ${st.wrongMcqCount}・問答 ${st.essayReview}</span>
        </div>
      </section>

      <div class="sec-head">
        <h2>7 大核心單元總覽</h2>
        <span>點選或按數字鍵 <kbd class="kbd">1</kbd>–<kbd class="kbd">7</kbd> 進入「考點投影片・連連看・單選題・必考問答」</span>
      </div>

      <section class="unit-grid">
        ${UNITS.map((u, idx) => {
          const us = st.unitStats[idx];
          return `
            <button type="button" class="unit-card" data-open-unit="${u.id}">
              <div class="unit-top">
                <span class="unit-code">${u.code} <kbd class="kbd" style="margin-left:4px">${idx + 1}</kbd></span>
                <span class="unit-tag">${esc(u.tag)}</span>
              </div>
              <h3>${esc(u.title)}</h3>
              <div class="en">${esc(u.en)}</div>
              <p>${esc(u.desc)}</p>
              <div class="unit-meta">
                <span class="chip">${u.notes.length + (u.tables ? u.tables.length : 0) + 1} 張投影片</span>
                <span class="chip">${u.matches.length} 配對</span>
                <span class="chip">${us.total} 單選</span>
                <span class="chip">${us.eTotal} 問答</span>
              </div>
              <div class="prog-track" aria-hidden="true"><div class="prog-fill" style="width:${us.pct}%"></div></div>
              <div class="unit-foot">
                <span>單選 ${us.done}/${us.total}（${us.pct}%）</span>
                <span>問答掌握 ${us.eDone}/${us.eTotal}</span>
              </div>
            </button>
          `;
        }).join("")}
      </section>
    `;
  }

  /* ===================== UNIT VIEW ===================== */
  function renderUnit() {
    const u = unitById(state.unitId);
    const uMcqs = MCQS.filter((q) => q.unit === u.id);
    const uEssays = ESSAYS.filter((e) => e.unit === u.id);
    const slides = buildUnitSlides(u);

    let body = "";
    if (state.unitTab === "notes") body = renderUnitNotes(u, slides);
    else if (state.unitTab === "match") body = renderUnitMatch(u);
    else if (state.unitTab === "mcq") body = renderMcqSection(uMcqs, u);
    else if (state.unitTab === "essay") body = renderEssayCollection(uEssays, false, true);

    return `
      <div class="breadcrumb">
        <button type="button" class="btn-pill" data-go="hub">← 回總覽</button>
        <div class="filter-group" aria-label="快速切換單元">
          ${UNITS.map(
            (x) => `<button type="button" class="filter-btn ${x.id === u.id ? "active" : ""}" data-switch-unit="${x.id}">${x.code}</button>`
          ).join("")}
        </div>
        <span style="margin-left:auto;font-size:0.8rem;color:var(--muted)"><kbd class="kbd">Shift</kbd>+<kbd class="kbd">←</kbd><kbd class="kbd">→</kbd> 換單元 ｜ <kbd class="kbd">[</kbd><kbd class="kbd">]</kbd> 換分頁</span>
      </div>

      <div class="card" style="margin-bottom:14px">
        <div class="unit-top" style="margin-bottom:6px">
          <span class="unit-code">${u.code}</span>
          <span class="unit-tag">${esc(u.tag)}</span>
        </div>
        <h1 style="margin:0 0 4px;font-size:1.48rem">${esc(u.title)}</h1>
        <p style="margin:0;font-size:0.88rem;color:var(--muted)">參考出處：${esc(u.source)}</p>
      </div>

      <div class="sub-tabs" role="tablist" aria-label="單元模式切換">
        <button type="button" class="sub-tab ${state.unitTab === "notes" ? "active" : ""}" data-unit-tab="notes">考點投影片（${slides.length} 張）</button>
        <button type="button" class="sub-tab ${state.unitTab === "match" ? "active" : ""}" data-unit-tab="match">觀念連連看（${u.matches.length} 對）</button>
        <button type="button" class="sub-tab ${state.unitTab === "mcq" ? "active" : ""}" data-unit-tab="mcq">單選題庫（${uMcqs.length} 題）</button>
        <button type="button" class="sub-tab ${state.unitTab === "essay" ? "active" : ""}" data-unit-tab="essay">必考問答（${uEssays.length} 題）</button>
      </div>

      ${body}
    `;
  }

  function renderUnitNotes(u, slides) {
    const total = slides.length;
    if (state.slideIdx >= total) state.slideIdx = total - 1;
    if (state.slideIdx < 0) state.slideIdx = 0;

    const modeBar = `
      <div class="toolbar">
        <div class="filter-group">
          <button type="button" class="filter-btn ${state.notesView === "slide" ? "active" : ""}" data-notes-view="slide">投影片模式（大字專注）</button>
          <button type="button" class="filter-btn ${state.notesView === "list" ? "active" : ""}" data-notes-view="list">全部考點清單</button>
        </div>
        <span style="font-size:0.84rem;color:var(--muted)">
          <mark class="hl-key">重點高亮</mark>　<mark class="hl-danger">必考數字／禁令</mark>　按 <kbd class="kbd">V</kbd> 切換檢視
        </span>
      </div>
    `;

    if (state.notesView === "slide") {
      const cur = slides[state.slideIdx];
      const pct = Math.round(((state.slideIdx + 1) / Math.max(1, total)) * 100);
      let inner = "";
      if (cur.kind === "mnemonics") {
        inner = `
          <h2 class="slide-title">${esc(cur.title)}</h2>
          <div class="mnemonic-grid" style="margin:0">
            ${cur.mnemonics
              .map(
                (m) => `
              <div class="mnemonic-box">
                <h3>${esc(m.title)}</h3>
                <div class="mnemonic-formula">${esc(m.formula)}</div>
                <p>${rich(m.tip)}</p>
              </div>
            `
              )
              .join("")}
          </div>
        `;
      } else if (cur.kind === "note") {
        inner = `
          <h2 class="slide-title">${esc(cur.title)}</h2>
          <ul class="slide-bullets">
            ${(cur.bullets || [cur.text]).map((b) => `<li>${rich(b)}</li>`).join("")}
          </ul>
          ${cur.takeaway ? `<div class="slide-takeaway"><strong>考場秒記：</strong>${rich(cur.takeaway)}</div>` : ""}
        `;
      } else if (cur.kind === "table") {
        const t = cur.table;
        inner = `
          <h2 class="slide-title">${esc(t.title)}</h2>
          <div class="table-wrap" style="margin-top:0">
            <div class="table-scroll">
              <table class="ref-table">
                <thead><tr>${t.headers.map((h) => `<th>${esc(h)}</th>`).join("")}</tr></thead>
                <tbody>
                  ${t.rows.map((r) => `<tr>${r.map((c) => `<td>${formatTableCell(c)}</td>`).join("")}</tr>`).join("")}
                </tbody>
              </table>
            </div>
          </div>
        `;
      }

      return `
        ${modeBar}
        <section class="slide-stage ${cur.hot ? "hot" : ""}" aria-live="polite">
          <div class="slide-topbar">
            <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap">
              <span class="slide-counter">投影片 ${state.slideIdx + 1} / ${total}</span>
              ${cur.hot ? `<span class="chip hot">必考重點</span>` : `<span class="chip">基礎概念</span>`}
              ${cur.ref ? `<span class="note-ref">[${esc(cur.ref)}]</span>` : ""}
            </div>
            <span style="font-size:0.82rem;color:var(--muted)">${u.code}・${esc(u.title)}</span>
          </div>
          <div class="slide-prog-bar" aria-hidden="true"><i style="width:${pct}%"></i></div>
          <div class="slide-body">${inner}</div>
          <div class="slide-controls">
            <button type="button" class="btn" data-slide-step="-1" ${state.slideIdx === 0 ? "disabled" : ""}>← 上一張</button>
            <div class="slide-dots" aria-label="跳至指定投影片">
              ${slides
                .map(
                  (s, i) => `<button type="button" class="slide-dot ${i === state.slideIdx ? "active" : ""} ${s.hot ? "hot-dot" : ""}" data-slide-go="${i}" title="${esc(s.title)}">${i + 1}</button>`
                )
                .join("")}
            </div>
            ${
              state.slideIdx < total - 1
                ? `<button type="button" class="btn primary" data-slide-step="1">下一張 →</button>`
                : `<button type="button" class="btn good" data-unit-tab="mcq">看完囉！去刷單選題 →</button>`
            }
          </div>
        </section>

        <div class="kbd-strip">
          <span><kbd class="kbd">←</kbd> / <kbd class="kbd">→</kbd> 或 <kbd class="kbd">Space</kbd> 切換投影片</span>
          <span><kbd class="kbd">Home</kbd> / <kbd class="kbd">End</kbd> 第一張／最後一張</span>
          <span><kbd class="kbd">V</kbd> 切換全部清單</span>
          <span><kbd class="kbd">]</kbd> 進入連連看</span>
        </div>

        <div class="done-bar">
          <div>
            <strong>看完 ${u.code} 全部投影片了嗎？</strong>
            <div style="font-size:0.88rem;color:var(--muted)">立即同步速記完成進度至魚堡，或按 <kbd class="kbd">]</kbd> 進連連看／單選題驗收！</div>
          </div>
          <div style="display:flex;gap:8px;flex-wrap:wrap">
            <button type="button" class="btn" data-unit-tab="mcq">接著刷本單元單選 →</button>
            <button type="button" class="btn primary" data-finish-notes="${u.code}">讀完了！同步至魚堡</button>
          </div>
        </div>
      `;
    }

    // List mode (also upgraded with title, structured bullets, semantic highlights & takeaway!)
    return `
      ${modeBar}
      <section class="mnemonic-grid">
        ${u.mnemonics
          .map(
            (m) => `
          <div class="mnemonic-box">
            <h3>${esc(m.title)}</h3>
            <div class="mnemonic-formula">${esc(m.formula)}</div>
            <p>${rich(m.tip)}</p>
          </div>
        `
          )
          .join("")}
      </section>

      <ul class="notes-list">
        ${u.notes
          .map(
            (n, i) => `
          <li class="note-card ${n.hot ? "hot" : ""}">
            <div class="note-card-head">
              <span class="note-dot">${n.hot ? "必考" : String(i + 1).padStart(2, "0")}</span>
              <h3>${esc(n.title)}</h3>
              <span class="note-ref">[${esc(n.ref)}]</span>
              <button type="button" class="btn-pill" data-open-slide="${i + (u.mnemonics.length ? 1 : 0)}">放大投影片</button>
            </div>
            <ul class="note-bullets">
              ${(n.bullets || [n.text]).map((b) => `<li>${rich(b)}</li>`).join("")}
            </ul>
            ${n.takeaway ? `<div class="note-takeaway"><strong>考場秒記：</strong>${rich(n.takeaway)}</div>` : ""}
          </li>
        `
          )
          .join("")}
      </ul>

      ${(u.tables || [])
        .map(
          (t) => `
        <div class="table-wrap">
          <h3 class="table-title">${esc(t.title)}</h3>
          <div class="table-scroll">
            <table class="ref-table">
              <thead><tr>${t.headers.map((h) => `<th>${esc(h)}</th>`).join("")}</tr></thead>
              <tbody>
                ${t.rows.map((r) => `<tr>${r.map((c) => `<td>${formatTableCell(c)}</td>`).join("")}</tr>`).join("")}
              </tbody>
            </table>
          </div>
        </div>
      `
        )
        .join("")}

      <div class="done-bar">
        <div>
          <strong>看完 ${u.code}「${esc(u.title)}」重點整理了嗎？</strong>
          <div style="font-size:0.88rem;color:var(--muted)">直接切去玩連連看／刷單選，或點擊同步速記完成進度到魚堡！</div>
        </div>
        <div style="display:flex;gap:8px;flex-wrap:wrap">
          <button type="button" class="btn" data-unit-tab="mcq">接著刷本單元單選 →</button>
          <button type="button" class="btn primary" data-finish-notes="${u.code}">讀完了！同步至魚堡</button>
        </div>
      </div>
    `;
  }

  /* ===================== MATCHING GAME ===================== */
  function initMatchSession(u, roundIdx) {
    const chunkSize = 5;
    const totalRounds = Math.ceil(u.matches.length / chunkSize);
    const r = ((roundIdx || 0) % totalRounds + totalRounds) % totalRounds;
    const slice = u.matches.slice(r * chunkSize, (r + 1) * chunkSize).map((m, idx) => ({
      id: r * chunkSize + idx,
      a: m.a,
      b: m.b,
      exp: m.exp,
    }));
    state.matchSess = {
      unitId: u.id,
      round: r,
      totalRounds,
      left: shuffle(slice),
      right: shuffle(slice),
      matched: new Set(),
      selLeft: null,
      selRight: null,
      wrongPair: null,
      feedback: null,
      reported: false,
    };
  }

  function renderUnitMatch(u) {
    if (!state.matchSess || state.matchSess.unitId !== u.id) {
      initMatchSession(u, 0);
    }
    const ms = state.matchSess;
    const allDone = ms.matched.size === ms.left.length;

    return `
      <div class="card">
        <div class="match-header">
          <div>
            <strong style="font-size:1.1rem">第 ${ms.round + 1} / ${ms.totalRounds} 組觀念配對</strong>
            <span style="margin-left:10px;font-size:0.9rem;color:var(--muted)">已完成 ${ms.matched.size} / ${ms.left.length} 對</span>
          </div>
          <div style="display:flex;gap:6px;flex-wrap:wrap">
            <button type="button" class="btn-pill" data-match-nav="${ms.round - 1}" ${ms.totalRounds <= 1 ? "disabled" : ""}>← 上一組</button>
            <button type="button" class="btn-pill" data-match-nav="${ms.round + 1}" ${ms.totalRounds <= 1 ? "disabled" : ""}>下一組 →</button>
            <button type="button" class="btn-pill" data-match-reset="1">重新洗牌 (Shift+R)</button>
          </div>
        </div>

        <div class="match-board">
          <div class="match-col">
            <span class="match-col-label">關鍵詞／項目（鍵盤 1–${ms.left.length}）</span>
            ${ms.left
              .map((item, i) => {
                const isMatched = ms.matched.has(item.id);
                const isSel = ms.selLeft === item.id;
                const isWrong = ms.wrongPair && ms.wrongPair.l === item.id;
                return `<button type="button" class="match-card ${isMatched ? "matched" : ""} ${isSel ? "selected" : ""} ${isWrong ? "wrong" : ""}" data-match-l="${item.id}" ${isMatched ? "disabled" : ""}>
                  <kbd class="kbd">${i + 1}</kbd><span>${esc(item.a)}</span>
                </button>`;
              })
              .join("")}
          </div>
          <div class="match-col">
            <span class="match-col-label">對應規則／意義（鍵盤 Q–${RIGHT_KEYS[ms.right.length - 1] || "T"}）</span>
            ${ms.right
              .map((item, i) => {
                const isMatched = ms.matched.has(item.id);
                const isSel = ms.selRight === item.id;
                const isWrong = ms.wrongPair && ms.wrongPair.r === item.id;
                return `<button type="button" class="match-card ${isMatched ? "matched" : ""} ${isSel ? "selected" : ""} ${isWrong ? "wrong" : ""}" data-match-r="${item.id}" ${isMatched ? "disabled" : ""}>
                  <kbd class="kbd">${RIGHT_KEYS[i] || ""}</kbd><span>${esc(item.b)}</span>
                </button>`;
              })
              .join("")}
          </div>
        </div>

        ${
          ms.feedback
            ? `<div class="match-feedback ${ms.feedback.ok ? "ok" : "bad"}"><strong>${ms.feedback.ok ? "配對正確！" : "配對錯誤，再試一次："}</strong> ${richMcqExp(ms.feedback.text)}</div>`
            : `<div class="match-feedback">用滑鼠點擊，或直接按鍵盤左欄 <kbd class="kbd">1</kbd>–<kbd class="kbd">5</kbd> ＋ 右欄 <kbd class="kbd">Q</kbd>–<kbd class="kbd">T</kbd> 完成配對！</div>`
        }

        <div class="kbd-strip">
          <span><kbd class="kbd">1</kbd>–<kbd class="kbd">5</kbd> 選左欄</span>
          <span><kbd class="kbd">Q</kbd> <kbd class="kbd">W</kbd> <kbd class="kbd">E</kbd> <kbd class="kbd">R</kbd> <kbd class="kbd">T</kbd> 選右欄</span>
          <span><kbd class="kbd">←</kbd> / <kbd class="kbd">→</kbd> 換組</span>
          <span><kbd class="kbd">Shift</kbd>+<kbd class="kbd">R</kbd> 重新洗牌</span>
        </div>

        ${
          allDone
            ? `<div class="done-bar">
                <strong>本組連連看全數過關！已計入魚堡同步進度。</strong>
                <div style="display:flex;gap:8px;flex-wrap:wrap">
                  ${ms.round + 1 < ms.totalRounds ? `<button type="button" class="btn primary" data-match-nav="${ms.round + 1}">挑戰下一組 →</button>` : `<button type="button" class="btn primary" data-unit-tab="mcq">前往本單元單選題 →</button>`}
                </div>
              </div>`
            : ""
        }
      </div>
    `;
  }

  function handleMatchPick(side, id) {
    const ms = state.matchSess;
    if (!ms || ms.matched.has(id)) return;
    ms.wrongPair = null;
    if (side === "l") ms.selLeft = ms.selLeft === id ? null : id;
    else ms.selRight = ms.selRight === id ? null : id;

    if (ms.selLeft != null && ms.selRight != null) {
      if (ms.selLeft === ms.selRight) {
        const pair = ms.left.find((x) => x.id === ms.selLeft);
        ms.matched.add(ms.selLeft);
        ms.feedback = { ok: true, text: `${pair.a} → ${pair.exp}` };
        ms.selLeft = null;
        ms.selRight = null;
        if (ms.matched.size === ms.left.length && !ms.reported) {
          ms.reported = true;
          state.matchDone[ms.unitId] = (state.matchDone[ms.unitId] || 0) + 1;
          persistAll();
          const u = unitById(ms.unitId);
          if (window.FishSync) window.FishSync.track("match", { unit: u.code, pairs: ms.left.length });
        }
      } else {
        ms.wrongPair = { l: ms.selLeft, r: ms.selRight };
        ms.feedback = { ok: false, text: "左右兩項不屬於同一考點，請重新核對關鍵字。" };
        ms.selLeft = null;
        ms.selRight = null;
      }
    }
    render();
  }

  /* ===================== MCQ ENGINE (FOCUS CARD + ALL LIST) ===================== */
  function renderMcqSection(list, unitObj) {
    const scopeKey = unitObj ? unitObj.id : "all";
    const filtered = getFilteredMcqs(list, scopeKey);
    const doneInList = list.filter((q) => state.mcqAns[q.id]).length;
    const rightInList = list.filter((q) => state.mcqAns[q.id] && state.mcqAns[q.id].ok).length;

    if (state.mcqIdx >= filtered.length) state.mcqIdx = Math.max(0, filtered.length - 1);
    if (state.mcqIdx < 0) state.mcqIdx = 0;

    const bar = `
      <div class="toolbar">
        <div class="filter-group">
          <button type="button" class="filter-btn ${state.mcqView === "focus" ? "active" : ""}" data-mcq-view="focus">逐題焦點模式</button>
          <button type="button" class="filter-btn ${state.mcqView === "list" ? "active" : ""}" data-mcq-view="list">全部列表</button>
          <button type="button" class="filter-btn ${state.mcqFilter === "all" ? "active" : ""}" data-mcq-filter="all">全部（${list.length}）</button>
          <button type="button" class="filter-btn ${state.mcqFilter === "hot" ? "active" : ""}" data-mcq-filter="hot">必考高頻（${list.filter((x) => x.hot).length}）</button>
          <button type="button" class="filter-btn ${state.mcqFilter === "todo" ? "active" : ""}" data-mcq-filter="todo">尚未作答</button>
          <button type="button" class="filter-btn ${state.mcqFilter === "wrong" ? "active" : ""}" data-mcq-filter="wrong">本區錯題</button>
        </div>
        <div style="display:flex;gap:6px;flex-wrap:wrap;align-items:center">
          <span style="font-size:0.86rem;color:var(--muted);font-variant-numeric:tabular-nums">進度 ${doneInList}/${list.length}・對 ${rightInList}</span>
          <button type="button" class="btn-pill" data-mcq-shuffle="${scopeKey}">隨機打亂 (R)</button>
          <button type="button" class="btn-pill" data-mcq-reset="${scopeKey}">清空重做</button>
        </div>
      </div>
    `;

    if (!filtered.length) {
      return `${bar}<div class="card" style="text-align:center;color:var(--muted);padding:32px">此篩選條件下目前沒有題目！</div>`;
    }

    if (state.mcqView === "focus") {
      const curQ = filtered[state.mcqIdx];
      return `
        ${bar}
        ${renderMcqCard(curQ, true, state.mcqIdx, filtered.length)}
        <div class="slide-controls" style="margin-top:14px;border-radius:var(--radius);border:1.5px solid var(--line)">
          <button type="button" class="btn" data-mcq-step="-1" ${state.mcqIdx === 0 ? "disabled" : ""}>← 上一題</button>
          <div class="slide-dots">
            ${filtered
              .map((q, i) => {
                const r = state.mcqAns[q.id];
                const extra = r ? (r.ok ? "background:var(--good-soft);border-color:var(--good);color:var(--good)" : "background:var(--bad-soft);border-color:var(--bad);color:var(--bad)") : "";
                return `<button type="button" class="slide-dot ${i === state.mcqIdx ? "active" : ""}" style="${i === state.mcqIdx ? "" : extra}" data-mcq-go="${i}">${i + 1}</button>`;
              })
              .join("")}
          </div>
          <button type="button" class="btn primary" data-mcq-step="1" ${state.mcqIdx >= filtered.length - 1 ? "disabled" : ""}>下一題 →</button>
        </div>
        <div class="kbd-strip">
          <span><kbd class="kbd">1</kbd>–<kbd class="kbd">4</kbd> 或 <kbd class="kbd">A</kbd>–<kbd class="kbd">D</kbd> 直接選答案</span>
          <span><kbd class="kbd">←</kbd> / <kbd class="kbd">→</kbd> 切換題目</span>
          <span><kbd class="kbd">Space</kbd> / <kbd class="kbd">Enter</kbd> 答完直接進下一題</span>
          <span><kbd class="kbd">V</kbd> 切換列表模式</span>
          <span><kbd class="kbd">R</kbd> 隨機打亂</span>
        </div>
      `;
    }

    return `${bar}<div class="q-list">${filtered.map((q, i) => renderMcqCard(q, false, i, filtered.length)).join("")}</div>`;
  }

  function renderMcqCard(q, isFocus, idx, total) {
    const rec = state.mcqAns[q.id];
    const letters = ["A", "B", "C", "D"];
    const u = unitById(q.unit);
    return `
      <article class="q-card ${isFocus ? "focus-q" : ""}" id="card-${q.id}">
        <div class="q-head">
          <span class="q-num">${q.id}${total ? ` ・ 第 ${idx + 1} / ${total} 題` : ""}</span>
          <span class="chip">${u.code}</span>
          ${q.hot ? `<span class="chip hot">必考高頻</span>` : ""}
          ${rec ? `<span class="chip ${rec.ok ? "ok" : "hot"}">${rec.ok ? "答對" : "待加強"}</span>` : ""}
        </div>
        <p class="q-stem">${esc(q.q)}</p>
        <div class="opt-list">
          ${q.opts
            .map((opt, i) => {
              let cls = "";
              if (rec) {
                if (i === q.ans) cls = "correct";
                else if (i === rec.chosen && !rec.ok) cls = "wrong";
              }
              return `
                <button type="button" class="opt-btn ${cls}" data-ans-q="${q.id}" data-ans-idx="${i}">
                  <span class="opt-letter">${letters[i]}</span>
                  <span style="flex:1">${esc(opt)}</span>
                  ${isFocus ? `<kbd class="kbd" style="margin-left:auto">${i + 1}</kbd>` : ""}
                </button>
              `;
            })
            .join("")}
        </div>
        ${
          rec
            ? `<div class="q-exp ${rec.ok ? "ok" : "bad"}">
                <strong>${rec.ok ? "答對了！" : `正確答案是 (${letters[q.ans]})`}</strong>
                <div>${richMcqExp(q.exp)}</div>
                <div style="margin-top:6px;font-size:0.82rem;color:var(--muted)">出處：${esc(q.ref)}</div>
              </div>`
            : ""
        }
      </article>
    `;
  }

  function answerMcq(qid, idx) {
    const q = MCQS.find((x) => x.id === qid);
    if (!q) return;
    const already = state.mcqAns[qid];
    const ok = idx === q.ans;
    state.mcqAns[qid] = { chosen: idx, ok, ts: Date.now() };
    if (!ok) {
      state.wrongMcq[qid] = (state.wrongMcq[qid] || 0) + 1;
    } else if (state.wrongMcq[qid]) {
      delete state.wrongMcq[qid];
      if (window.showToast) window.showToast(`${qid} 已答對，自動移出錯題本！`, "good");
    }
    persistAll();
    if (!already || !already.ok) {
      const u = unitById(q.unit);
      if (window.FishSync) window.FishSync.track("mcq", { ok, unit: u.code });
    }
    render();
  }

  /* ===================== ESSAY WRITTEN DRILL (FOCUS + LIST) ===================== */
  function renderEssaysView() {
    const list = getFilteredEssays(null);
    const st = getStats();
    return `
      <div class="card" style="margin-bottom:16px">
        <h1 style="margin:0 0 6px;font-size:1.45rem">必考簡答／問答題實戰默寫（共 ${ESSAYS.length} 題）</h1>
        <p style="margin:0;color:var(--muted);font-size:0.95rem">
          真實考卷簡答題佔 50 分（且第 1 題不計分但答錯直接不及格！）。支援<strong>逐題投影片默寫模式</strong>：按 <kbd class="kbd">←</kbd>/<kbd class="kbd">→</kbd> 換題、<kbd class="kbd">Space</kbd> 展開解答、<kbd class="kbd">S</kbd> 秒切「學長考場速記版」！
        </p>
      </div>

      <div class="toolbar">
        <div class="filter-group">
          <button type="button" class="filter-btn ${state.essayView === "focus" ? "active" : ""}" data-essay-view="focus">逐題投影片</button>
          <button type="button" class="filter-btn ${state.essayView === "list" ? "active" : ""}" data-essay-view="list">全部列表</button>
          <button type="button" class="filter-btn ${state.essayFilter === "all" ? "active" : ""}" data-essay-filter="all">全部（${ESSAYS.length}）</button>
          <button type="button" class="filter-btn ${state.essayFilter === "mouse" ? "active" : ""}" data-essay-filter="mouse">小鼠必考</button>
          <button type="button" class="filter-btn ${state.essayFilter === "rat" ? "active" : ""}" data-essay-filter="rat">大鼠必考</button>
          <button type="button" class="filter-btn ${state.essayFilter === "todo" ? "active" : ""}" data-essay-filter="todo">尚未掌握（${ESSAYS.length - st.essayDone}）</button>
        </div>
        <div class="filter-group">
          <button type="button" class="filter-btn ${state.essayMode === "standard" ? "active" : ""}" data-essay-mode="standard">標準詳解</button>
          <button type="button" class="filter-btn ${state.essayMode === "senior" ? "active" : ""}" data-essay-mode="senior">學長速記版 (S)</button>
        </div>
      </div>

      ${renderEssayCollection(list, true, false)}
    `;
  }

  function renderEssayCollection(list, showUnitBadge, forceListToggle) {
    if (!list.length) {
      return `<div class="card" style="text-align:center;color:var(--muted);padding:32px">太棒了！此分類下所有問答題都已完全掌握！</div>`;
    }
    if (state.essayView === "focus") {
      if (state.essayIdx >= list.length) state.essayIdx = list.length - 1;
      if (state.essayIdx < 0) state.essayIdx = 0;
      const cur = list[state.essayIdx];
      return `
        ${
          forceListToggle
            ? `<div class="toolbar">
                <div class="filter-group">
                  <button type="button" class="filter-btn active" data-essay-view="focus">逐題投影片</button>
                  <button type="button" class="filter-btn" data-essay-view="list">全部列表</button>
                </div>
                <span style="font-size:0.84rem;color:var(--muted)">第 ${state.essayIdx + 1} / ${list.length} 題</span>
              </div>`
            : ""
        }
        ${renderEssayCard(cur, showUnitBadge, true, state.essayIdx, list.length)}
        <div class="slide-controls" style="border-radius:var(--radius);border:1.5px solid var(--line)">
          <button type="button" class="btn" data-essay-step="-1" ${state.essayIdx === 0 ? "disabled" : ""}>← 上一題</button>
          <div class="slide-dots">
            ${list
              .map((e, i) => {
                const st = state.essayState[e.id] && state.essayState[e.id].status;
                const extra =
                  st === "mastered"
                    ? "background:var(--good-soft);border-color:var(--good);color:var(--good)"
                    : st === "review"
                    ? "background:var(--bad-soft);border-color:var(--bad);color:var(--bad)"
                    : "";
                return `<button type="button" class="slide-dot ${i === state.essayIdx ? "active" : ""}" style="${i === state.essayIdx ? "" : extra}" data-essay-go="${i}">${i + 1}</button>`;
              })
              .join("")}
          </div>
          <button type="button" class="btn primary" data-essay-step="1" ${state.essayIdx >= list.length - 1 ? "disabled" : ""}>下一題 →</button>
        </div>
        <div class="kbd-strip">
          <span><kbd class="kbd">←</kbd> / <kbd class="kbd">→</kbd> 換題</span>
          <span><kbd class="kbd">Space</kbd> 展開／收起答案</span>
          <span><kbd class="kbd">S</kbd> 切換學長速記版</span>
          <span><kbd class="kbd">1</kbd>–<kbd class="kbd">9</kbd> 勾選得分要點</span>
          <span><kbd class="kbd">G</kbd> 標記掌握</span>
          <span><kbd class="kbd">F</kbd> 標記待加強</span>
          <span><kbd class="kbd">V</kbd> 切全部列表</span>
        </div>
      `;
    }

    return `
      ${
        forceListToggle
          ? `<div class="toolbar">
              <div class="filter-group">
                <button type="button" class="filter-btn" data-essay-view="focus">逐題投影片</button>
                <button type="button" class="filter-btn active" data-essay-view="list">全部列表</button>
              </div>
            </div>`
          : ""
      }
      ${list.map((e, i) => renderEssayCard(e, showUnitBadge, false, i, list.length)).join("")}
    `;
  }

  function renderEssayCard(e, showUnitBadge, isFocus, idx, total) {
    const es = state.essayState[e.id] || { status: "", checks: [], draft: "" };
    const isOpen = Boolean(state.essayOpen[e.id]);
    const mode = es.mode || state.essayMode;
    const u = unitById(e.unit);
    const checkedCount = (es.checks || []).length;

    return `
      <article class="essay-card ${isFocus ? "focus-e" : ""} ${e.fatal ? "fatal" : ""}" id="essay-${e.id}">
        <div class="q-head">
          <span class="q-num">${e.id}${total ? ` ・ 第 ${idx + 1} / ${total} 題` : ""}</span>
          ${e.fatal ? `<span class="chip hot">死當題・一定要對</span>` : ""}
          <span class="chip">${esc(e.species)}</span>
          ${showUnitBadge ? `<span class="chip">${u.code}</span>` : ""}
          ${
            es.status === "mastered"
              ? `<span class="chip ok">已掌握</span>`
              : es.status === "review"
              ? `<span class="chip hot">待加強（錯題本）</span>`
              : ""
          }
        </div>
        <h3>${esc(e.title)}</h3>
        <p class="essay-prompt">${esc(e.prompt)}</p>

        <textarea class="essay-textarea" data-essay-draft="${e.id}" placeholder="考場默寫草稿區（選填）：試著先打下關鍵字，按 Esc 離開輸入框再用 Space 對答案…">${esc(es.draft || "")}</textarea>

        <div class="essay-controls">
          <button type="button" class="btn primary" data-essay-toggle="${e.id}">${isOpen ? "收起參考答案 (Space)" : "對答案與逐點檢核 (Space)"}</button>
          <button type="button" class="btn ${es.status === "mastered" ? "good" : ""}" data-essay-rate="${e.id}" data-rate="mastered">完全掌握 (G)</button>
          <button type="button" class="btn ${es.status === "review" ? "danger" : "danger-ghost"}" data-essay-rate="${e.id}" data-rate="review">標記待加強 (F)</button>
          <span style="margin-left:auto;font-size:0.82rem;color:var(--muted)">出處：${esc(e.source)}</span>
        </div>

        ${
          isOpen
            ? `<div class="essay-answer">
                <div class="essay-mode-tabs">
                  <button type="button" class="filter-btn ${mode === "standard" ? "active" : ""}" data-essay-cardmode="${e.id}" data-cm="standard">標準完整詳解</button>
                  <button type="button" class="filter-btn ${mode === "senior" ? "active" : ""}" data-essay-cardmode="${e.id}" data-cm="senior">學長考場速記版 (S)</button>
                </div>
                <p class="essay-pre">${rich(mode === "senior" ? e.senior : e.standard)}</p>
                <strong style="font-size:0.92rem">得分關鍵字自評清單（已勾選 ${checkedCount}/${e.checklist.length} 項，鍵盤 1–${e.checklist.length} 可直接勾選）：</strong>
                <div class="checklist">
                  ${e.checklist
                    .map((item, i) => {
                      const ck = (es.checks || []).includes(i);
                      return `<label class="check-row"><input type="checkbox" data-essay-chk="${e.id}" data-chk-idx="${i}" ${ck ? "checked" : ""}><kbd class="kbd">${i + 1}</kbd><span>${rich(item)}</span></label>`;
                    })
                    .join("")}
                </div>
              </div>`
            : ""
        }
      </article>
    `;
  }

  /* ===================== INTERACTIVE TOOLS ===================== */
  const ORDER_MODES = {
    std6: {
      label: "標準 6 區（考題 #2 原題）",
      answer: ["RB II 區", "RB I 區", "BH 區", "HA 區", "LA 區", "QU 區"],
      tip: "口訣 ==「2, 1，照英文字母 B-H-L-Q」==：!!RB II → RB I → BH → HA → LA → QU!!。",
    },
    full7: {
      label: "完整 7 區（含 RB III）",
      answer: ["RB III 區", "RB II 區", "RB I 區", "BH 區", "HA 區", "LA 區", "QU 區"],
      tip: "最高清淨度正壓 ==RB III== 排最前，一路往負壓檢疫區 ==QU== 走。",
    },
    rat5: {
      label: "大鼠考題 5 區版（大鼠 #15）",
      answer: ["SPF 區", "RB 區", "BH 區", "一般代養區", "LA 區"],
      tip: "大鼠問答題 #15 括號填空題原題：==SPF 區(1) → RB 區(2) → BH 區(3) → 一般代養區(4) → LA 區(5)==。",
    },
  };

  function resetOrderDrill(mode) {
    state.orderMode = mode || state.orderMode;
    const cfg = ORDER_MODES[state.orderMode];
    state.orderPool = shuffle(cfg.answer);
    state.orderPicked = [];
    state.orderResult = null;
  }

  const EAR_NOTCHES = [
    { id: "r1", key: "1", label: "右耳上緣 (+1)", val: 1, cx: 74, cy: 52 },
    { id: "r2", key: "2", label: "右耳中側 (+2)", val: 2, cx: 43, cy: 84 },
    { id: "r3", key: "3", label: "右耳下緣 (+3)", val: 3, cx: 61, cy: 120 },
    { id: "l10", key: "Q", label: "左耳上緣 (+10)", val: 10, cx: 226, cy: 52 },
    { id: "l20", key: "W", label: "左耳中側 (+20)", val: 20, cx: 257, cy: 84 },
    { id: "l30", key: "E", label: "左耳下緣 (+30)", val: 30, cx: 239, cy: 120 },
    { id: "l50", key: "R", label: "左耳中央孔 (+50)", val: 50, cx: 222, cy: 86 },
  ];

  function earCurrentTotal() {
    let sum = 0;
    EAR_NOTCHES.forEach((n) => {
      if (state.earSelected.has(n.id)) sum += n.val;
    });
    return sum;
  }

  function newEarChallenge() {
    const ones = [0, 1, 2, 3, 4, 5, 6][Math.floor(Math.random() * 7)];
    const tens = [0, 10, 20, 30, 50, 60, 70, 80][Math.floor(Math.random() * 8)];
    let target = ones + tens;
    if (target === 0) target = 12;
    state.earMode = "quiz";
    state.earTarget = target;
    state.earSelected = new Set();
    state.earFeedback = null;
  }

  function renderTools() {
    if (!state.orderPool.length && !state.orderPicked.length) resetOrderDrill("std6");
    const oCfg = ORDER_MODES[state.orderMode];
    const earSum = earCurrentTotal();
    const pickedLabels = EAR_NOTCHES.filter((n) => state.earSelected.has(n.id)).map((n) => n.label);

    const q = state.searchQuery.trim().toLowerCase();
    let searchHtml = "";
    if (q.length >= 1) {
      const hitNotes = [];
      UNITS.forEach((u) => {
        u.notes.forEach((n) => {
          const blob = [n.title, ...(n.bullets || []), n.takeaway || "", n.ref || ""].join(" ").toLowerCase();
          if (blob.includes(q)) hitNotes.push({ unit: u, note: n });
        });
      });
      const hitEssays = ESSAYS.filter(
        (e) =>
          e.title.toLowerCase().includes(q) ||
          e.standard.toLowerCase().includes(q) ||
          e.senior.toLowerCase().includes(q)
      );
      const hitMcqs = MCQS.filter((m) => m.q.toLowerCase().includes(q) || m.exp.toLowerCase().includes(q));

      searchHtml = `
        <div style="margin-top:14px;display:flex;flex-direction:column;gap:10px">
          <div style="font-size:0.9rem;color:var(--muted)">
            找到 <strong>${hitNotes.length}</strong> 張考點卡、<strong>${hitEssays.length}</strong> 題問答、<strong>${hitMcqs.length}</strong> 題單選：
          </div>
          ${hitNotes
            .slice(0, 8)
            .map(
              (h) => `<div class="note-item ${h.note.hot ? "hot" : ""}">
                <span class="note-dot">${h.unit.code}</span>
                <div class="note-body">
                  <strong>${esc(h.note.title)}</strong> <span class="note-ref">[${esc(h.note.ref)}]</span>
                  <div style="margin-top:4px">${(h.note.bullets || []).map((b) => `<div>• ${rich(b)}</div>`).join("")}</div>
                </div>
              </div>`
            )
            .join("")}
          ${hitEssays
            .slice(0, 5)
            .map(
              (e) => `<div class="note-item">
                <span class="note-dot">${e.id}</span>
                <div class="note-body">
                  <strong>${esc(e.title)}</strong>
                  <div style="font-size:0.9rem;margin-top:4px">${rich(e.senior)}</div>
                </div>
              </div>`
            )
            .join("")}
          ${hitMcqs
            .slice(0, 5)
            .map(
              (m) => `<div class="note-item">
                <span class="note-dot">${m.id}</span>
                <div class="note-body">
                  <strong>${esc(m.q)}</strong>
                  <div style="font-size:0.9rem;color:var(--good);font-weight:700;margin-top:4px">正解：${esc(m.opts[m.ans])}</div>
                </div>
              </div>`
            )
            .join("")}
          ${!hitNotes.length && !hitEssays.length && !hitMcqs.length ? `<p style="color:var(--muted)">查無包含「${esc(state.searchQuery)}」的項目。</p>` : ""}
        </div>
      `;
    }

    return `
      <div class="toolbar">
        <div class="filter-group">
          <span style="font-size:0.86rem;color:var(--muted);font-weight:700">目前鍵盤焦點工具：</span>
          <button type="button" class="filter-btn ${state.activeTool === "order" ? "active" : ""}" data-active-tool="order">1. 房舍進出排序</button>
          <button type="button" class="filter-btn ${state.activeTool === "ear" ? "active" : ""}" data-active-tool="ear">2. 小鼠耳號模擬</button>
        </div>
        <span style="font-size:0.82rem;color:var(--muted)">按 <kbd class="kbd">/</kbd> 直接跳到下方搜尋框</span>
      </div>

      <div class="tool-grid">
        <!-- Tool 1: 房舍進出順序互動排序 -->
        <section class="card" style="${state.activeTool === "order" ? "border-color:var(--primary);border-width:2px" : ""}" data-focus-tool="order">
          <div class="unit-top" style="margin-bottom:6px">
            <span class="unit-code">互動特訓 1</span>
            <span class="unit-tag">必考填空＆排序</span>
          </div>
          <h2 style="margin:0 0 6px;font-size:1.25rem">動物中心房舍進出先後順序訓練器</h2>
          <p style="margin:0 0 12px;font-size:0.92rem;color:var(--muted)">由「最乾淨正壓區」到「負壓／低潔淨區」依序點選（或直接按鍵盤 <kbd class="kbd">1</kbd>–<kbd class="kbd">7</kbd> 依序排入）。</p>

          <div class="filter-group" style="margin-bottom:12px">
            ${Object.entries(ORDER_MODES)
              .map(
                ([k, v]) => `<button type="button" class="filter-btn ${state.orderMode === k ? "active" : ""}" data-order-mode="${k}">${esc(v.label)}</button>`
              )
              .join("")}
          </div>

          <div class="order-slots" aria-label="已排列順序">
            ${
              state.orderPicked.length
                ? state.orderPicked
                    .map(
                      (z, i) =>
                        `${i > 0 ? `<span class="zone-arrow">→</span>` : ""}<button type="button" class="zone-chip picked" data-order-unpick="${i}">${esc(z)}</button>`
                    )
                    .join("")
                : `<span style="color:var(--muted);font-size:0.92rem">請依序點擊或按數字鍵排入下方區域…</span>`
            }
          </div>

          <div class="order-pool">
            ${state.orderPool
              .map((z, i) => `<button type="button" class="zone-chip" data-order-pick="${i}"><kbd class="kbd">${i + 1}</kbd>${esc(z)}</button>`)
              .join("")}
          </div>

          <div style="display:flex;gap:8px;flex-wrap:wrap">
            <button type="button" class="btn primary" data-order-check="1" ${state.orderPool.length ? "disabled" : ""}>核對順序 (Enter)</button>
            <button type="button" class="btn" data-order-reset="1">重新洗牌 (R)</button>
          </div>

          ${
            state.orderResult
              ? `<div class="match-feedback ${state.orderResult.ok ? "ok" : "bad"}" style="margin-top:14px">
                  <strong>${state.orderResult.ok ? "完全正確！已計入魚堡特訓進度。" : "順序有誤！"}</strong>
                  <div style="margin-top:4px">正確順序：<code>${esc(oCfg.answer.join(" → "))}</code></div>
                  <div style="margin-top:4px">${rich(oCfg.tip)}</div>
                </div>`
              : ""
          }
          <div class="kbd-strip">
            <span><kbd class="kbd">1</kbd>–<kbd class="kbd">7</kbd> 排入區域</span>
            <span><kbd class="kbd">Backspace</kbd> 退回上一個</span>
            <span><kbd class="kbd">Enter</kbd> 核對答案</span>
            <span><kbd class="kbd">R</kbd> 重新洗牌</span>
          </div>
        </section>

        <!-- Tool 2: 小鼠耳號 SVG 模擬器 -->
        <section class="card" style="${state.activeTool === "ear" ? "border-color:var(--primary);border-width:2px" : ""}" data-focus-tool="ear">
          <div class="unit-top" style="margin-bottom:6px">
            <span class="unit-code">互動特訓 2</span>
            <span class="unit-tag">小鼠 #9 必考繪圖</span>
          </div>
          <h2 style="margin:0 0 6px;font-size:1.25rem">小鼠耳號（剪耳）互動繪圖與判讀模擬器</h2>
          <p style="margin:0 0 12px;font-size:0.92rem;color:var(--muted)">
            ${rich("面對老鼠正面時：**老鼠右耳（圖左側）＝個位數（!!1、2、3!!）**，**老鼠左耳（圖右側）＝十位數（!!10、20、30、中央孔 50!!）**。")}
          </p>

          <div class="filter-group" style="margin-bottom:14px">
            <button type="button" class="filter-btn ${state.earMode === "free" ? "active" : ""}" data-ear-mode="free">自由練習模式</button>
            <button type="button" class="filter-btn ${state.earMode === "quiz" ? "active" : ""}" data-ear-mode="quiz">隨機剪耳測驗</button>
          </div>

          <div class="ear-layout">
            <div class="ear-svg-wrap">
              <svg class="ear-svg" viewBox="0 0 300 225" role="img" aria-label="小鼠正面左右耳標號互動圖">
                <ellipse cx="82" cy="86" rx="44" ry="50" fill="var(--surface-2)" stroke="var(--ink)" stroke-width="2.5" transform="rotate(-18 82 86)"/>
                <ellipse cx="218" cy="86" rx="44" ry="50" fill="var(--surface-2)" stroke="var(--ink)" stroke-width="2.5" transform="rotate(18 218 86)"/>
                <path d="M104 95 C104 64, 196 64, 196 95 C200 135, 174 188, 150 202 C126 188, 100 135, 104 95 Z" fill="var(--surface)" stroke="var(--ink)" stroke-width="2.5"/>
                <circle cx="131" cy="128" r="6" fill="var(--ink)"/>
                <circle cx="169" cy="128" r="6" fill="var(--ink)"/>
                <ellipse cx="150" cy="196" rx="8" ry="6" fill="var(--bad)"/>
                <path d="M124 180 L84 174 M124 188 L82 192 M176 180 L216 174 M176 188 L218 192" stroke="var(--muted)" stroke-width="1.8" stroke-linecap="round"/>
                <text x="50" y="22" font-size="12.5" font-weight="700" fill="var(--muted)">右耳 (個位 1/2/3)</text>
                <text x="172" y="22" font-size="12.5" font-weight="700" fill="var(--muted)">左耳 (十位 Q/W/E/R)</text>
                ${EAR_NOTCHES.map((n) => {
                  const on = state.earSelected.has(n.id);
                  return `
                    <g class="notch-btn" data-ear-toggle="${n.id}" role="button" tabindex="0" aria-label="${n.label}">
                      <circle cx="${n.cx}" cy="${n.cy}" r="16" fill="${on ? "var(--primary)" : "var(--surface)"}" stroke="${on ? "var(--primary)" : "var(--ink)"}" stroke-width="2.2"/>
                      <text x="${n.cx}" y="${n.cy + 4.5}" text-anchor="middle" font-size="12" font-weight="800" fill="${on ? "var(--primary-ink)" : "var(--ink)"}">${n.val}</text>
                    </g>
                  `;
                }).join("")}
              </svg>
            </div>

            <div>
              ${
                state.earMode === "quiz"
                  ? `<div class="chip hot" style="margin-bottom:8px">隨機測驗題</div>
                     <div style="font-size:1.18rem;font-weight:800">請點出編號：<span style="color:var(--primary);font-family:var(--font-mono);font-size:1.75rem">${state.earTarget} 號</span></div>
                     <p style="font-size:0.94rem;color:var(--muted)">目前已點選加總：<strong>${earSum} 號</strong>（${pickedLabels.length ? pickedLabels.join(" + ") : "尚未選擇"}）</p>
                     <div style="display:flex;gap:8px;flex-wrap:wrap;margin-top:12px">
                       <button type="button" class="btn primary" data-ear-check="1">確認送出 (Enter)</button>
                       <button type="button" class="btn" data-ear-next="1">換一題 (N)</button>
                       <button type="button" class="btn" data-ear-clear="1">清除缺口 (C)</button>
                     </div>`
                  : `<div style="font-size:0.92rem;color:var(--muted)">目前標記編號：</div>
                     <div class="ear-readout">${earSum} 號</div>
                     <p style="font-size:0.94rem;color:var(--muted);margin:0 0 14px">
                       已選位置：${pickedLabels.length ? esc(pickedLabels.join(" ＋ ")) : "點擊老鼠左右耳數字，或用鍵盤 1–3 / Q–R 試試看！"}
                     </p>
                     <button type="button" class="btn" data-ear-clear="1">清除重畫 (C)</button>`
              }
              ${
                state.earFeedback
                  ? `<div class="match-feedback ${state.earFeedback.ok ? "ok" : "bad"}" style="margin-top:12px">${esc(state.earFeedback.msg)}</div>`
                  : ""
              }
            </div>
          </div>
          <div class="kbd-strip">
            <span>右耳個位 <kbd class="kbd">1</kbd> <kbd class="kbd">2</kbd> <kbd class="kbd">3</kbd></span>
            <span>左耳十位 <kbd class="kbd">Q</kbd>(10) <kbd class="kbd">W</kbd>(20) <kbd class="kbd">E</kbd>(30) <kbd class="kbd">R</kbd>(50)</span>
            <span><kbd class="kbd">Enter</kbd> 送出</span>
            <span><kbd class="kbd">N</kbd> 換題</span>
            <span><kbd class="kbd">C</kbd> 清除</span>
          </div>
        </section>

        <!-- Tool 3: 全站考點極速查詢 -->
        <section class="card">
          <div class="unit-top" style="margin-bottom:6px">
            <span class="unit-code">互動特訓 3</span>
            <span class="unit-tag">考前秒查</span>
          </div>
          <h2 style="margin:0 0 10px;font-size:1.25rem">全站關鍵字秒查（按 <kbd class="kbd">/</kbd> 立即聚焦搜尋）</h2>
          <input type="search" id="global-search-input" class="search-input" value="${esc(state.searchQuery)}" placeholder="試試輸入：膽囊、Vircon、100g、CRT、LCMV、球型、斷頭、24 小時、RB-04…">
          ${searchHtml}
        </section>
      </div>
    `;
  }

  /* ===================== MOCK EXAM ===================== */
  function startMockExam(kind) {
    const fatalQ = {
      q: "【死當第 0 關・不計分但答錯直接不及格】在國防醫學院動物中心執行動物實驗與代養訂購之正確先後程序為何？",
      opts: [
        "填寫動物實驗申請表（IACUC 審核）→ 參加動物中心使用課程取得通行卡及動物實驗資格證明 → 登入動物中心管理系統填寫代養入室申請並確認代養空間核准後才訂購",
        "先直接上網訂購動物 → 送到 RB-04 拆箱後再補填動物實驗申請表 → 最後補考資格證明",
        "登入動物中心管理系統申請代養空間 → 借用實驗室學長通行卡進出 → 計畫結束前再補填動物實驗申請表",
        "參加動物中心使用課程 → 直接把動物帶入實驗室飼養隔夜 → 不需經 IACUC 審核"
      ],
      ans: 0,
      exp: "三步驟缺一不可：(一) 動物實驗申請表送 IACUC 審核通過 → (二) 動物中心使用課程取得通行卡及國防醫學院動物實驗資格證明 → (三) 動物中心管理系統「代養入室申請」核准「動物代養空間」後才可訂購動物！",
    };

    const hotMcqs = shuffle(MCQS.filter((q) => q.hot && q.id !== "Q15"));
    const otherMcqs = shuffle(MCQS.filter((q) => !q.hot && q.id !== "Q15"));
    const selectedMcqs = [...hotMcqs.slice(0, 14), ...otherMcqs.slice(0, 6)];

    let essayPool = ESSAYS.filter((e) => e.id !== "E01");
    if (kind === "mouse") essayPool = essayPool.filter((e) => e.species === "小鼠" || e.species === "大小鼠共通");
    else if (kind === "rat") essayPool = essayPool.filter((e) => e.species === "大鼠" || e.species === "大小鼠共通");
    const selectedEssays = shuffle(essayPool).slice(0, 5);

    state.mock = {
      kind,
      label: kind === "mouse" ? "小鼠資格考模擬卷" : kind === "rat" ? "大鼠資格考模擬卷" : "大小鼠綜合實戰卷",
      fatalQ,
      fatalAns: null,
      mcqs: selectedMcqs,
      mcqAns: {},
      essays: selectedEssays,
      essayChecks: {},
      submitted: false,
    };
    render();
  }

  function renderMock() {
    if (!state.mock) {
      return `
        <div class="card" style="margin-bottom:16px">
          <span class="fatal-badge" style="margin-bottom:10px">擬真考場規則</span>
          <h1 style="margin:0 0 8px;font-size:1.5rem">國防醫學院動物中心 — 實戰模擬考</h1>
          <p style="margin:0 0 16px;color:var(--muted);font-size:0.98rem">
            完全還原真實考場配分：<strong>第 0 關為「死當關卡（代養流程）」</strong>（不計分但答錯直接不及格）＋ <strong>第一大題選擇題 20 題（50 分）</strong> ＋ <strong>第二大題必考簡答自評 5 題（50 分）</strong>。交卷後自動診斷弱項並同步進度至魚堡！
          </p>
          <div class="hero-actions">
            <button type="button" class="btn primary" data-start-mock="all">開始：大小鼠綜合模擬卷</button>
            <button type="button" class="btn" data-start-mock="mouse">開始：小鼠資格考專場</button>
            <button type="button" class="btn" data-start-mock="rat">開始：大鼠資格考專場</button>
          </div>
        </div>
      `;
    }

    const mk = state.mock;
    const letters = ["A", "B", "C", "D"];
    let resultBanner = "";

    if (mk.submitted) {
      const fatalOk = mk.fatalAns === mk.fatalQ.ans;
      const mcqRight = mk.mcqs.filter((q) => mk.mcqAns[q.id] === q.ans).length;
      const mcqScore = mcqRight * 2.5;
      let essayScore = 0;
      mk.essays.forEach((e) => {
        const ck = (mk.essayChecks[e.id] || []).length;
        essayScore += Math.round((ck / Math.max(1, e.checklist.length)) * 10);
      });
      const totalScore = mcqScore + essayScore;
      const passed = fatalOk && totalScore >= 70;

      resultBanner = `
        <div class="score-banner ${passed ? "pass" : "fail"}">
          <div style="display:flex;justify-content:space-between;flex-wrap:wrap;gap:12px;align-items:center">
            <div>
              <h2 style="margin:0 0 4px">${passed ? "恭喜通過模擬測驗！" : !fatalOk ? "死當警報：第 0 關代養流程答錯，實戰直接不及格！" : "未達及格標準（建議 70 分以上）"}</h2>
              <div style="font-size:0.96rem">
                死當關卡：<strong>${fatalOk ? "通過" : "未通過"}</strong> ｜
                選擇題：<strong>${mcqScore} / 50 分</strong>（對 ${mcqRight}/20 題）｜
                簡答自評：<strong>${essayScore} / 50 分</strong>
              </div>
            </div>
            <div style="font-family:var(--font-mono);font-size:2.2rem;font-weight:800">${totalScore} 分</div>
          </div>
          <div style="display:flex;gap:8px;flex-wrap:wrap;margin-top:14px">
            <button type="button" class="btn primary" data-start-mock="${mk.kind}">再抽一份新考卷</button>
            <button type="button" class="btn" data-go="wrong">前往錯題本補強</button>
            <button type="button" class="btn" data-mock-sync="${totalScore}">同步模擬考紀錄至魚堡</button>
          </div>
        </div>
      `;
    }

    return `
      <div class="toolbar">
        <div>
          <strong style="font-size:1.18rem">${esc(mk.label)}</strong>
          <span style="margin-left:10px;font-size:0.9rem;color:var(--muted)">選擇已作答 ${Object.keys(mk.mcqAns).length}/20 題</span>
        </div>
        <button type="button" class="btn-pill" data-exit-mock="1">更換考卷類型</button>
      </div>

      ${resultBanner}

      <section class="q-card" style="border:2px solid var(--bad);margin-bottom:20px">
        <div class="q-head">
          <span class="fatal-badge">第 0 關・死當必過題（不計分，答錯直接不及格）</span>
        </div>
        <p class="q-stem">${esc(mk.fatalQ.q)}</p>
        <div class="opt-list">
          ${mk.fatalQ.opts
            .map((opt, idx) => {
              let cls = "";
              if (mk.submitted) {
                if (idx === mk.fatalQ.ans) cls = "correct";
                else if (idx === mk.fatalAns) cls = "wrong";
              } else if (mk.fatalAns === idx) {
                cls = "correct";
              }
              return `<button type="button" class="opt-btn ${cls}" data-mock-fatal="${idx}" ${mk.submitted ? "disabled" : ""}>
                <span class="opt-letter">${letters[idx]}</span><span>${esc(opt)}</span>
              </button>`;
            })
            .join("")}
        </div>
        ${mk.submitted ? `<div class="q-exp ${mk.fatalAns === mk.fatalQ.ans ? "ok" : "bad"}">${richMcqExp(mk.fatalQ.exp)}</div>` : ""}
      </section>

      <div class="sec-head">
        <h2>第一大題：選擇題（20 題，每題 2.5 分，共 50 分）</h2>
      </div>
      <div class="q-list" style="margin-bottom:24px">
        ${mk.mcqs
          .map((q, i) => {
            const chosen = mk.mcqAns[q.id];
            return `
              <article class="q-card">
                <div class="q-head">
                  <span class="q-num">第 ${i + 1} 題</span>
                  <span class="chip">${unitById(q.unit).code}</span>
                </div>
                <p class="q-stem">${esc(q.q)}</p>
                <div class="opt-list">
                  ${q.opts
                    .map((opt, idx) => {
                      let cls = "";
                      if (mk.submitted) {
                        if (idx === q.ans) cls = "correct";
                        else if (idx === chosen) cls = "wrong";
                      } else if (chosen === idx) {
                        cls = "correct";
                      }
                      return `<button type="button" class="opt-btn ${cls}" data-mock-q="${q.id}" data-mock-idx="${idx}" ${mk.submitted ? "disabled" : ""}>
                        <span class="opt-letter">${letters[idx]}</span><span>${esc(opt)}</span>
                      </button>`;
                    })
                    .join("")}
                </div>
                ${
                  mk.submitted
                    ? `<div class="q-exp ${chosen === q.ans ? "ok" : "bad"}">
                        <strong>${chosen === q.ans ? "答對！" : `正解：(${letters[q.ans]})`}</strong> ${richMcqExp(q.exp)}
                      </div>`
                    : ""
                }
              </article>
            `;
          })
          .join("")}
      </div>

      <div class="sec-head">
        <h2>第二大題：必考簡答／問答題（5 題，每題 10 分，共 50 分）</h2>
        <span>請先心中作答或打草稿，交卷時依關鍵字清單誠實勾選計分</span>
      </div>
      ${mk.essays
        .map((e, i) => {
          const cks = mk.essayChecks[e.id] || [];
          return `
            <article class="essay-card">
              <div class="q-head">
                <span class="q-num">問答 ${i + 1}（10 分）</span>
                <span class="chip">${esc(e.species)}</span>
              </div>
              <h3>${esc(e.title)}</h3>
              <p class="essay-prompt">${esc(e.prompt)}</p>
              <textarea class="essay-textarea" placeholder="在此練習作答關鍵字…"></textarea>
              <div class="essay-answer">
                <strong style="font-size:0.9rem">核對自評（勾選你有確實想出／寫出的要點）：</strong>
                <div class="checklist">
                  ${e.checklist
                    .map(
                      (item, idx) =>
                        `<label class="check-row"><input type="checkbox" data-mock-echk="${e.id}" data-echk-idx="${idx}" ${cks.includes(idx) ? "checked" : ""}><span>${rich(item)}</span></label>`
                    )
                    .join("")}
                </div>
                ${
                  mk.submitted
                    ? `<div style="margin-top:10px;font-size:0.92rem"><strong>學長速記：</strong>${rich(e.senior)}</div>`
                    : ""
                }
              </div>
            </article>
          `;
        })
        .join("")}

      ${
        !mk.submitted
          ? `<div class="done-bar">
              <strong>完成檢查了嗎？</strong>
              <button type="button" class="btn primary" data-submit-mock="1">交卷並計算總分</button>
            </div>`
          : ""
      }
    `;
  }

  function submitMockExam() {
    const mk = state.mock;
    if (!mk) return;
    mk.submitted = true;
    let mcqRight = 0;
    mk.mcqs.forEach((q) => {
      const ch = mk.mcqAns[q.id];
      const ok = ch === q.ans;
      if (ok) mcqRight++;
      else state.wrongMcq[q.id] = (state.wrongMcq[q.id] || 0) + 1;
      if (ch != null) state.mcqAns[q.id] = { chosen: ch, ok, ts: Date.now() };
    });
    persistAll();
    if (window.FishSync) {
      window.FishSync.track("mock", { unit: "模擬考" });
      for (let i = 0; i < Math.min(mk.mcqs.length, Object.keys(mk.mcqAns).length); i++) {
        window.FishSync.track("mcq", { ok: i < mcqRight, unit: "模擬考" });
      }
    }
    render();
    window.scrollTo({ top: 0, behavior: "smooth" });
  }

  /* ===================== WRONG BOOK ===================== */
  function renderWrongBook() {
    const wrongMcqList = MCQS.filter((q) => state.wrongMcq[q.id]);
    const reviewEssays = ESSAYS.filter((e) => state.essayState[e.id] && state.essayState[e.id].status === "review");

    return `
      <div class="card" style="margin-bottom:16px">
        <h1 style="margin:0 0 6px;font-size:1.45rem">錯題與待加強清單</h1>
        <p style="margin:0;color:var(--muted);font-size:0.95rem">
          單選題只要重新答對即自動移出錯題本；問答題標記「完全掌握」即移出清單！
        </p>
      </div>

      <div class="sec-head">
        <h2>待重做單選題（${wrongMcqList.length} 題）</h2>
        ${wrongMcqList.length ? `<button type="button" class="btn-pill" data-clear-wrong-ans="1">清除作答狀態以便盲刷</button>` : ""}
      </div>
      ${
        wrongMcqList.length
          ? `<div class="q-list">${wrongMcqList.map((q, i) => renderMcqCard(q, false, i, wrongMcqList.length)).join("")}</div>`
          : `<div class="card" style="color:var(--good);font-weight:700">太讚了！目前沒有單選錯題！</div>`
      }

      <div class="sec-head" style="margin-top:26px">
        <h2>待加強問答題（${reviewEssays.length} 題）</h2>
      </div>
      ${
        reviewEssays.length
          ? reviewEssays.map((e, i) => renderEssayCard(e, true, false, i, reviewEssays.length)).join("")
          : `<div class="card" style="color:var(--good);font-weight:700">目前沒有標記待加強的問答題！</div>`
      }
    `;
  }

  /* ===================== FULL KEYBOARD CONTROLLER ===================== */
  function bindKeyboard() {
    document.addEventListener("keydown", (e) => {
      const tag = (e.target && e.target.tagName) || "";
      const isTyping = tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT" || (e.target && e.target.isContentEditable);

      if (e.key === "Escape") {
        if (state.kbdModalOpen) {
          toggleKbdModal(false);
          return;
        }
        const fm = document.getElementById("fish-modal-ov");
        if (fm) {
          fm.remove();
          return;
        }
        if (isTyping) {
          e.target.blur();
          return;
        }
        return;
      }

      if (isTyping || e.ctrlKey || e.metaKey) return;

      // Alt + 1..5 main navigation
      if (e.altKey && !e.shiftKey) {
        const navMap = { "1": "hub", "2": "essays", "3": "tools", "4": "mock", "5": "wrong" };
        if (navMap[e.key]) {
          e.preventDefault();
          setRoute(navMap[e.key]);
        }
        return;
      }

      // Global ? help & + / - font zoom
      if (e.key === "?") {
        e.preventDefault();
        toggleKbdModal(!state.kbdModalOpen);
        return;
      }
      if (state.kbdModalOpen || document.getElementById("fish-modal-ov")) return;

      if (e.key === "+" || e.key === "=") {
        e.preventDefault();
        stepScale(1);
        return;
      }
      if (e.key === "-" || e.key === "_") {
        e.preventDefault();
        stepScale(-1);
        return;
      }

      const k = e.key.toLowerCase();

      // HUB shortcuts: 1-7 jump directly into Unit U1-U7
      if (state.route === "hub") {
        const n = Number(e.key);
        if (n >= 1 && n <= UNITS.length) {
          e.preventDefault();
          setRoute("unit", { unitId: UNITS[n - 1].id, unitTab: "notes" });
        }
        return;
      }

      // UNIT shortcuts
      if (state.route === "unit") {
        const u = unitById(state.unitId);

        // Shift + Left / Right switches unit U1-U7
        if (e.shiftKey && (e.key === "ArrowLeft" || e.key === "ArrowRight")) {
          e.preventDefault();
          const curIdx = UNITS.findIndex((x) => x.id === u.id);
          const nextIdx = (curIdx + (e.key === "ArrowRight" ? 1 : -1) + UNITS.length) % UNITS.length;
          setRoute("unit", { unitId: UNITS[nextIdx].id, unitTab: state.unitTab });
          return;
        }

        // [ or ] switches unit sub-tabs
        if (e.key === "[" || e.key === "]") {
          e.preventDefault();
          const ti = UNIT_TABS.indexOf(state.unitTab);
          const nextTi = (ti + (e.key === "]" ? 1 : -1) + UNIT_TABS.length) % UNIT_TABS.length;
          state.unitTab = UNIT_TABS[nextTi];
          render();
          return;
        }

        // Sub-tab: Notes Slide Deck
        if (state.unitTab === "notes") {
          const slides = buildUnitSlides(u);
          if (k === "v") {
            e.preventDefault();
            state.notesView = state.notesView === "slide" ? "list" : "slide";
            render();
            return;
          }
          if (state.notesView === "slide") {
            if (e.key === "ArrowRight" || e.key === " " || k === "d") {
              e.preventDefault();
              if (state.slideIdx < slides.length - 1) {
                state.slideIdx++;
                render();
              }
            } else if (e.key === "ArrowLeft" || k === "a") {
              e.preventDefault();
              if (state.slideIdx > 0) {
                state.slideIdx--;
                render();
              }
            } else if (e.key === "Home") {
              e.preventDefault();
              state.slideIdx = 0;
              render();
            } else if (e.key === "End") {
              e.preventDefault();
              state.slideIdx = slides.length - 1;
              render();
            }
          }
          return;
        }

        // Sub-tab: Matching Game
        if (state.unitTab === "match" && state.matchSess) {
          const ms = state.matchSess;
          if (e.key === "ArrowRight") {
            e.preventDefault();
            initMatchSession(u, ms.round + 1);
            render();
            return;
          }
          if (e.key === "ArrowLeft") {
            e.preventDefault();
            initMatchSession(u, ms.round - 1);
            render();
            return;
          }
          if (e.shiftKey && k === "r") {
            e.preventDefault();
            initMatchSession(u, ms.round);
            render();
            return;
          }
          const num = Number(e.key);
          if (num >= 1 && num <= ms.left.length) {
            e.preventDefault();
            handleMatchPick("l", ms.left[num - 1].id);
            return;
          }
          const rkIdx = RIGHT_KEYS.indexOf(e.key.toUpperCase());
          if (rkIdx >= 0 && rkIdx < ms.right.length) {
            e.preventDefault();
            handleMatchPick("r", ms.right[rkIdx].id);
            return;
          }
          return;
        }

        // Sub-tab: MCQ Quiz
        if (state.unitTab === "mcq") {
          const uMcqs = MCQS.filter((q) => q.unit === u.id);
          const filtered = getFilteredMcqs(uMcqs, u.id);
          if (k === "v") {
            e.preventDefault();
            state.mcqView = state.mcqView === "focus" ? "list" : "focus";
            render();
            return;
          }
          if (k === "r") {
            e.preventDefault();
            state.mcqOrder = { scope: u.id, ids: shuffle(uMcqs.map((q) => q.id)) };
            state.mcqIdx = 0;
            render();
            return;
          }
          if (state.mcqView === "focus" && filtered.length) {
            const curQ = filtered[state.mcqIdx];
            const ansIdx = { "1": 0, "2": 1, "3": 2, "4": 3, a: 0, b: 1, c: 2, d: 3 }[k];
            if (ansIdx != null && curQ) {
              e.preventDefault();
              answerMcq(curQ.id, ansIdx);
              return;
            }
            if (e.key === "ArrowRight") {
              e.preventDefault();
              if (state.mcqIdx < filtered.length - 1) {
                state.mcqIdx++;
                render();
              }
              return;
            }
            if (e.key === "ArrowLeft") {
              e.preventDefault();
              if (state.mcqIdx > 0) {
                state.mcqIdx--;
                render();
              }
              return;
            }
            if ((e.key === " " || e.key === "Enter") && curQ && state.mcqAns[curQ.id]) {
              e.preventDefault();
              if (state.mcqIdx < filtered.length - 1) {
                state.mcqIdx++;
                render();
              }
              return;
            }
          }
          return;
        }

        // Sub-tab: Unit Essays
        if (state.unitTab === "essay") {
          handleEssayKeys(e, getFilteredEssays(u.id));
          return;
        }
      }

      // Dedicated ESSAYS page shortcuts
      if (state.route === "essays") {
        handleEssayKeys(e, getFilteredEssays(null));
        return;
      }

      // INTERACTIVE TOOLS shortcuts
      if (state.route === "tools") {
        if (e.key === "/") {
          e.preventDefault();
          const inp = document.getElementById("global-search-input");
          if (inp) inp.focus();
          return;
        }
        if (state.activeTool === "order") {
          const num = Number(e.key);
          if (num >= 1 && num <= state.orderPool.length) {
            e.preventDefault();
            const item = state.orderPool.splice(num - 1, 1)[0];
            if (item) state.orderPicked.push(item);
            state.orderResult = null;
            render();
            return;
          }
          if (e.key === "Backspace" && state.orderPicked.length) {
            e.preventDefault();
            const item = state.orderPicked.pop();
            if (item) state.orderPool.push(item);
            state.orderResult = null;
            render();
            return;
          }
          if (e.key === "Enter" && !state.orderPool.length) {
            e.preventDefault();
            checkOrderAnswer();
            return;
          }
          if (k === "r") {
            e.preventDefault();
            resetOrderDrill(state.orderMode);
            render();
            return;
          }
        } else if (state.activeTool === "ear") {
          const hit = EAR_NOTCHES.find((n) => n.key.toLowerCase() === k);
          if (hit) {
            e.preventDefault();
            if (state.earSelected.has(hit.id)) state.earSelected.delete(hit.id);
            else state.earSelected.add(hit.id);
            state.earFeedback = null;
            render();
            return;
          }
          if (k === "c") {
            e.preventDefault();
            state.earSelected = new Set();
            state.earFeedback = null;
            render();
            return;
          }
          if (k === "n") {
            e.preventDefault();
            newEarChallenge();
            render();
            return;
          }
          if (e.key === "Enter" && state.earMode === "quiz") {
            e.preventDefault();
            checkEarAnswer();
            return;
          }
        }
      }
    });
  }

  function handleEssayKeys(e, list) {
    const k = e.key.toLowerCase();
    if (k === "v") {
      e.preventDefault();
      state.essayView = state.essayView === "focus" ? "list" : "focus";
      render();
      return;
    }
    if (state.essayView !== "focus" || !list.length) return;
    if (state.essayIdx >= list.length) state.essayIdx = list.length - 1;
    const cur = list[state.essayIdx];
    if (!cur) return;

    if (e.key === "ArrowRight") {
      e.preventDefault();
      if (state.essayIdx < list.length - 1) {
        state.essayIdx++;
        render();
      }
    } else if (e.key === "ArrowLeft") {
      e.preventDefault();
      if (state.essayIdx > 0) {
        state.essayIdx--;
        render();
      }
    } else if (e.key === " " || e.key === "Enter") {
      e.preventDefault();
      state.essayOpen[cur.id] = !state.essayOpen[cur.id];
      render();
    } else if (k === "s") {
      e.preventDefault();
      state.essayOpen[cur.id] = true;
      state.essayState[cur.id] = Object.assign({ status: "", checks: [], draft: "" }, state.essayState[cur.id]);
      const curMode = state.essayState[cur.id].mode || state.essayMode;
      state.essayState[cur.id].mode = curMode === "senior" ? "standard" : "senior";
      persistAll();
      render();
    } else if (k === "g" || k === "f") {
      e.preventDefault();
      rateEssay(cur.id, k === "g" ? "mastered" : "review");
      if (state.essayIdx < list.length - 1) state.essayIdx++;
      render();
    } else if (state.essayOpen[cur.id]) {
      const num = Number(e.key);
      if (num >= 1 && num <= cur.checklist.length) {
        e.preventDefault();
        toggleEssayCheck(cur.id, num - 1);
      }
    }
  }

  function rateEssay(id, rate) {
    const prev = state.essayState[id] && state.essayState[id].status;
    state.essayState[id] = Object.assign({ status: "", checks: [], draft: "" }, state.essayState[id], { status: rate });
    persistAll();
    if (prev !== rate && window.FishSync) {
      const eObj = ESSAYS.find((x) => x.id === id);
      window.FishSync.track("essay", { ok: rate === "mastered", unit: eObj ? unitById(eObj.unit).code : "問答" });
    }
    if (window.showToast) {
      window.showToast(rate === "mastered" ? `${id} 已標記為完全掌握！` : `${id} 已加入錯題本待加強`, rate === "mastered" ? "good" : "info");
    }
  }

  function toggleEssayCheck(id, idx) {
    state.essayState[id] = Object.assign({ status: "", checks: [], draft: "" }, state.essayState[id]);
    const arr = new Set(state.essayState[id].checks || []);
    if (arr.has(idx)) arr.delete(idx);
    else arr.add(idx);
    state.essayState[id].checks = [...arr];
    persistAll();
    render();
  }

  function checkOrderAnswer() {
    const ans = ORDER_MODES[state.orderMode].answer;
    const ok = ans.length === state.orderPicked.length && ans.every((v, i) => v === state.orderPicked[i]);
    state.orderResult = { ok };
    if (ok && window.FishSync) window.FishSync.track("tool", { unit: "U1" });
    render();
  }

  function checkEarAnswer() {
    const got = earCurrentTotal();
    const ok = got === state.earTarget;
    state.earFeedback = ok
      ? { ok: true, msg: `完全正確！這正是 ${state.earTarget} 號小鼠的剪耳標記，已計入魚堡進度！` }
      : { ok: false, msg: `目前點選加總為 ${got} 號，目標是 ${state.earTarget} 號（提示：右耳個位 1/2/3，左耳十位 10/20/30/50）。` };
    if (ok && window.FishSync) window.FishSync.track("tool", { unit: "U3" });
    render();
  }

  /* ===================== MAIN RENDER & POINTER EVENTS ===================== */
  function render() {
    const main = document.getElementById("main-content");
    if (!main) return;
    if (state.route === "hub") main.innerHTML = renderHub();
    else if (state.route === "unit") main.innerHTML = renderUnit();
    else if (state.route === "essays") main.innerHTML = renderEssaysView();
    else if (state.route === "tools") main.innerHTML = renderTools();
    else if (state.route === "mock") main.innerHTML = renderMock();
    else if (state.route === "wrong") main.innerHTML = renderWrongBook();
    updateNavBadge();
  }

  function bindGlobalEvents() {
    document.getElementById("brand-home").addEventListener("click", () => setRoute("hub"));
    document.querySelectorAll(".nav-btn").forEach((b) => {
      b.addEventListener("click", () => setRoute(b.dataset.route));
    });

    const main = document.getElementById("main-content");
    main.addEventListener("click", (e) => {
      const toolCard = e.target.closest("[data-focus-tool]");
      if (toolCard && state.route === "tools") {
        state.activeTool = toolCard.dataset.focusTool;
      }

      const el = e.target.closest("button, g[data-ear-toggle]");
      if (!el) return;

      if (el.dataset.go) {
        setRoute(el.dataset.go);
        return;
      }
      if (el.dataset.openFatal) {
        state.essayFilter = "all";
        setRoute("essays", { openEssay: el.dataset.openFatal });
        return;
      }
      if (el.dataset.openUnit) {
        state.unitTab = "notes";
        state.mcqFilter = "all";
        setRoute("unit", { unitId: el.dataset.openUnit, unitTab: "notes" });
        return;
      }
      if (el.dataset.switchUnit) {
        state.unitId = el.dataset.switchUnit;
        state.slideIdx = 0;
        state.mcqIdx = 0;
        state.matchSess = null;
        render();
        return;
      }
      if (el.dataset.unitTab) {
        state.unitTab = el.dataset.unitTab;
        render();
        return;
      }
      if (el.dataset.notesView) {
        state.notesView = el.dataset.notesView;
        render();
        return;
      }
      if (el.dataset.openSlide != null) {
        state.slideIdx = Number(el.dataset.openSlide);
        state.notesView = "slide";
        render();
        window.scrollTo({ top: 0, behavior: "smooth" });
        return;
      }
      if (el.dataset.slideStep != null) {
        const slides = buildUnitSlides(unitById(state.unitId));
        state.slideIdx = Math.max(0, Math.min(slides.length - 1, state.slideIdx + Number(el.dataset.slideStep)));
        render();
        return;
      }
      if (el.dataset.slideGo != null) {
        state.slideIdx = Number(el.dataset.slideGo);
        render();
        return;
      }
      if (el.dataset.finishNotes) {
        const u = unitById(state.unitId);
        if (window.FishSync) window.FishSync.finishStudy(`完成 ${u.code} ${u.title} 考點投影片`);
        return;
      }
      // Match
      if (el.dataset.matchL != null) {
        handleMatchPick("l", Number(el.dataset.matchL));
        return;
      }
      if (el.dataset.matchR != null) {
        handleMatchPick("r", Number(el.dataset.matchR));
        return;
      }
      if (el.dataset.matchNav != null) {
        initMatchSession(unitById(state.unitId), Number(el.dataset.matchNav));
        render();
        return;
      }
      if (el.dataset.matchReset) {
        initMatchSession(unitById(state.unitId), state.matchSess ? state.matchSess.round : 0);
        render();
        return;
      }
      // MCQ
      if (el.dataset.mcqView) {
        state.mcqView = el.dataset.mcqView;
        render();
        return;
      }
      if (el.dataset.mcqStep != null) {
        state.mcqIdx = Math.max(0, state.mcqIdx + Number(el.dataset.mcqStep));
        render();
        return;
      }
      if (el.dataset.mcqGo != null) {
        state.mcqIdx = Number(el.dataset.mcqGo);
        render();
        return;
      }
      if (el.dataset.mcqFilter) {
        state.mcqFilter = el.dataset.mcqFilter;
        state.mcqIdx = 0;
        render();
        return;
      }
      if (el.dataset.mcqShuffle) {
        const scope = el.dataset.mcqShuffle;
        const ids = shuffle(MCQS.filter((q) => scope === "all" || q.unit === scope).map((q) => q.id));
        state.mcqOrder = { scope, ids };
        state.mcqIdx = 0;
        render();
        return;
      }
      if (el.dataset.mcqReset) {
        const scope = el.dataset.mcqReset;
        MCQS.filter((q) => scope === "all" || q.unit === scope).forEach((q) => {
          delete state.mcqAns[q.id];
        });
        state.mcqIdx = 0;
        persistAll();
        render();
        return;
      }
      if (el.dataset.ansQ) {
        answerMcq(el.dataset.ansQ, Number(el.dataset.ansIdx));
        return;
      }
      if (el.dataset.clearWrongAns) {
        Object.keys(state.wrongMcq).forEach((qid) => delete state.mcqAns[qid]);
        persistAll();
        render();
        return;
      }
      // Essays
      if (el.dataset.essayView) {
        state.essayView = el.dataset.essayView;
        render();
        return;
      }
      if (el.dataset.essayStep != null) {
        state.essayIdx = Math.max(0, state.essayIdx + Number(el.dataset.essayStep));
        render();
        return;
      }
      if (el.dataset.essayGo != null) {
        state.essayIdx = Number(el.dataset.essayGo);
        render();
        return;
      }
      if (el.dataset.essayFilter) {
        state.essayFilter = el.dataset.essayFilter;
        state.essayIdx = 0;
        render();
        return;
      }
      if (el.dataset.essayMode) {
        state.essayMode = el.dataset.essayMode;
        Object.values(state.essayState).forEach((x) => {
          if (x) delete x.mode;
        });
        render();
        return;
      }
      if (el.dataset.essayToggle) {
        const id = el.dataset.essayToggle;
        state.essayOpen[id] = !state.essayOpen[id];
        render();
        return;
      }
      if (el.dataset.essayCardmode) {
        const id = el.dataset.essayCardmode;
        state.essayState[id] = Object.assign({ status: "", checks: [], draft: "" }, state.essayState[id]);
        state.essayState[id].mode = el.dataset.cm;
        persistAll();
        render();
        return;
      }
      if (el.dataset.essayRate) {
        rateEssay(el.dataset.essayRate, el.dataset.rate);
        render();
        return;
      }
      // Tools
      if (el.dataset.activeTool) {
        state.activeTool = el.dataset.activeTool;
        render();
        return;
      }
      if (el.dataset.orderMode) {
        state.activeTool = "order";
        resetOrderDrill(el.dataset.orderMode);
        render();
        return;
      }
      if (el.dataset.orderPick != null) {
        state.activeTool = "order";
        const i = Number(el.dataset.orderPick);
        const item = state.orderPool.splice(i, 1)[0];
        if (item) state.orderPicked.push(item);
        state.orderResult = null;
        render();
        return;
      }
      if (el.dataset.orderUnpick != null) {
        state.activeTool = "order";
        const i = Number(el.dataset.orderUnpick);
        const item = state.orderPicked.splice(i, 1)[0];
        if (item) state.orderPool.push(item);
        state.orderResult = null;
        render();
        return;
      }
      if (el.dataset.orderReset) {
        state.activeTool = "order";
        resetOrderDrill(state.orderMode);
        render();
        return;
      }
      if (el.dataset.orderCheck) {
        state.activeTool = "order";
        checkOrderAnswer();
        return;
      }
      if (el.dataset.earMode) {
        state.activeTool = "ear";
        if (el.dataset.earMode === "quiz") newEarChallenge();
        else {
          state.earMode = "free";
          state.earFeedback = null;
        }
        render();
        return;
      }
      if (el.dataset.earToggle) {
        state.activeTool = "ear";
        const nid = el.dataset.earToggle;
        if (state.earSelected.has(nid)) state.earSelected.delete(nid);
        else state.earSelected.add(nid);
        state.earFeedback = null;
        render();
        return;
      }
      if (el.dataset.earClear) {
        state.activeTool = "ear";
        state.earSelected = new Set();
        state.earFeedback = null;
        render();
        return;
      }
      if (el.dataset.earNext) {
        state.activeTool = "ear";
        newEarChallenge();
        render();
        return;
      }
      if (el.dataset.earCheck) {
        state.activeTool = "ear";
        checkEarAnswer();
        return;
      }
      // Mock Exam
      if (el.dataset.startMock) {
        startMockExam(el.dataset.startMock);
        return;
      }
      if (el.dataset.exitMock) {
        state.mock = null;
        render();
        return;
      }
      if (el.dataset.mockFatal != null && state.mock && !state.mock.submitted) {
        state.mock.fatalAns = Number(el.dataset.mockFatal);
        render();
        return;
      }
      if (el.dataset.mockQ && state.mock && !state.mock.submitted) {
        state.mock.mcqAns[el.dataset.mockQ] = Number(el.dataset.mockIdx);
        render();
        return;
      }
      if (el.dataset.submitMock) {
        submitMockExam();
        return;
      }
      if (el.dataset.mockSync) {
        if (window.FishSync) window.FishSync.finishStudy(`完成動物中心模擬考（${el.dataset.mockSync} 分）`);
        return;
      }
    });

    main.addEventListener("change", (e) => {
      const t = e.target;
      if (t.dataset.essayChk) {
        toggleEssayCheck(t.dataset.essayChk, Number(t.dataset.chkIdx));
      } else if (t.dataset.mockEchk && state.mock) {
        const id = t.dataset.mockEchk;
        const idx = Number(t.dataset.echkIdx);
        const arr = new Set(state.mock.essayChecks[id] || []);
        if (t.checked) arr.add(idx);
        else arr.delete(idx);
        state.mock.essayChecks[id] = [...arr];
      }
    });

    main.addEventListener("input", (e) => {
      const t = e.target;
      if (t.dataset.essayDraft) {
        const id = t.dataset.essayDraft;
        state.essayState[id] = Object.assign({ status: "", checks: [], draft: "" }, state.essayState[id]);
        state.essayState[id].draft = t.value;
        save(K_ESSAY, state.essayState);
      } else if (t.id === "global-search-input") {
        const pos = t.selectionStart;
        state.searchQuery = t.value;
        render();
        const fresh = document.getElementById("global-search-input");
        if (fresh) {
          fresh.focus();
          try {
            fresh.setSelectionRange(pos, pos);
          } catch (_) {}
        }
      }
    });
  }

  function boot() {
    initThemeAndScale();
    bindGlobalEvents();
    bindKeyboard();
    render();
    if (window.FishSync) window.FishSync.init("fish-sync-bar");
  }

  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", boot);
  else boot();
})();
