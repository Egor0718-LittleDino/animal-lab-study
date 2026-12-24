/* 國防醫學院動物中心考前準備站 — 核心互動引擎
 * 支援：7 單元考點速記與表格、觀念連連看、84 題單選、26 題問答默寫自評、
 *       房舍進出排序訓練器、SVG 小鼠耳號模擬器、全站即時搜尋、實戰模擬考、錯題本、魚堡同步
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
  const K_VOL = "ndmc_lab_vol_v1";
  const K_MUTE = "ndmc_lab_mute_v1";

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
    mcqFilter: "all",
    mcqOrder: null,
    essayFilter: "all",
    essayMode: "standard",
    essayOpen: {},
    mcqAns: load(K_MCQ, {}),
    wrongMcq: load(K_WRONG, {}),
    essayState: load(K_ESSAY, {}),
    matchDone: load(K_MATCH, {}),
    matchSess: null,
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
    if (opts && opts.unitId) state.unitId = opts.unitId;
    if (opts && opts.unitTab) state.unitTab = opts.unitTab;
    if (opts && opts.openEssay) state.essayOpen[opts.openEssay] = true;
    document.querySelectorAll(".nav-btn").forEach((b) => {
      b.classList.toggle("active", b.dataset.route === route);
    });
    render();
    window.scrollTo({ top: 0, behavior: "smooth" });
  }

  /* ===================== VOLUME & STUDY SFX ===================== */
  const VOL_SVG_ON = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5"/><path d="M15.5 8.5a5 5 0 0 1 0 7"/><path d="M19 5a10 10 0 0 1 0 14"/></svg>';
  const VOL_SVG_OFF = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5"/><line x1="22" y1="9" x2="16" y2="15"/><line x1="16" y1="9" x2="22" y2="15"/></svg>';
  const clampVol = (v) => {
    const n = Number(v);
    return Number.isFinite(n) ? Math.max(0, Math.min(1, Math.round(n * 100) / 100)) : 0.75;
  };
  const LabAudio = {
    vol: clampVol(load(K_VOL, 0.75)),
    muted: Boolean(load(K_MUTE, false)),
    prevVol: 0.75,
    ctx: null,
    eff() {
      return this.muted ? 0 : this.vol;
    },
    syncMedia() {
      const v = this.eff();
      document.querySelectorAll("audio,video").forEach((el) => {
        try {
          el.volume = v;
          el.muted = v <= 0.001;
        } catch (_) {}
      });
    },
    syncUI() {
      const pct = Math.round(this.eff() * 100);
      const isMuted = this.muted || this.vol <= 0.001;
      document.querySelectorAll(".vol-ctl").forEach((box) => {
        box.classList.toggle("muted", isMuted);
        const mb = box.querySelector(".vol-mute");
        if (mb) {
          mb.innerHTML = isMuted ? VOL_SVG_OFF : VOL_SVG_ON;
          mb.setAttribute("aria-pressed", String(!isMuted));
          mb.title = isMuted ? "點擊取消靜音" : "點擊靜音";
        }
        const rg = box.querySelector(".vol-range");
        if (rg && Number(rg.value) !== pct) rg.value = String(pct);
        const lb = box.querySelector(".vol-pct");
        if (lb) lb.textContent = pct + "%";
      });
    },
    setVolume(v, preview) {
      this.vol = clampVol(v);
      if (this.vol > 0.02) {
        this.prevVol = this.vol;
        if (this.muted) {
          this.muted = false;
          save(K_MUTE, false);
        }
      }
      save(K_VOL, this.vol);
      this.syncMedia();
      this.syncUI();
      if (preview && this.eff() > 0.02) this.play("step");
      return this.eff();
    },
    toggleMute() {
      if (!this.muted && this.vol > 0.001) {
        this.prevVol = this.vol;
        this.muted = true;
        save(K_MUTE, true);
      } else {
        this.muted = false;
        if (this.vol <= 0.001) {
          this.vol = this.prevVol || 0.75;
          save(K_VOL, this.vol);
        }
        save(K_MUTE, false);
        this.play("step");
      }
      this.syncMedia();
      this.syncUI();
      return !this.muted;
    },
    play(kind) {
      const v = this.eff();
      if (v <= 0.005) return;
      try {
        const AC = window.AudioContext || window.webkitAudioContext;
        if (!AC) return;
        if (!this.ctx) this.ctx = new AC();
        if (this.ctx.state === "suspended") this.ctx.resume().catch(() => {});
        const now = this.ctx.currentTime;
        const note = (freq, start, dur, type, amp) => {
          const osc = this.ctx.createOscillator();
          const g = this.ctx.createGain();
          osc.type = type || "sine";
          osc.frequency.setValueAtTime(freq, now + start);
          const peak = Math.max(0.0005, amp * v);
          g.gain.setValueAtTime(0.0001, now + start);
          g.gain.linearRampToValueAtTime(peak, now + start + 0.012);
          g.gain.exponentialRampToValueAtTime(0.0001, now + start + dur);
          osc.connect(g);
          g.connect(this.ctx.destination);
          osc.start(now + start);
          osc.stop(now + start + dur + 0.02);
        };
        if (kind === "ok") {
          note(587.33, 0, 0.11, "sine", 0.16);
          note(880, 0.07, 0.16, "sine", 0.15);
        } else if (kind === "group") {
          note(523.25, 0, 0.11, "sine", 0.15);
          note(659.25, 0.07, 0.12, "sine", 0.15);
          note(783.99, 0.14, 0.2, "sine", 0.16);
        } else if (kind === "bad") {
          note(240, 0, 0.14, "triangle", 0.14);
          note(196, 0.08, 0.16, "triangle", 0.12);
        } else {
          note(660, 0, 0.08, "sine", 0.12);
        }
      } catch (_) {}
    },
    init() {
      if (this.vol > 0.05) this.prevVol = this.vol;
      const mount = document.getElementById("lab-vol-mount");
      if (!mount) return;
      const pct = Math.round(this.eff() * 100);
      const isMuted = this.muted || this.vol <= 0.001;
      mount.innerHTML = `<div class="vol-ctl${isMuted ? " muted" : ""}" role="group" aria-label="音量大小調節">
        <button type="button" class="vol-mute" data-vol-mute aria-label="音效靜音開關" aria-pressed="${!isMuted}" title="${isMuted ? "點擊取消靜音" : "點擊靜音"}">${isMuted ? VOL_SVG_OFF : VOL_SVG_ON}</button>
        <button type="button" class="vol-step" data-vstep="-10" aria-label="降低音量">−</button>
        <input type="range" class="vol-range" min="0" max="100" step="1" value="${pct}" aria-label="音量大小">
        <button type="button" class="vol-step" data-vstep="10" aria-label="提高音量">＋</button>
        <span class="vol-pct" aria-live="polite">${pct}%</span>
      </div>`;
      mount.addEventListener("click", (e) => {
        if (e.target.closest("[data-vol-mute]")) {
          this.toggleMute();
          return;
        }
        const sb = e.target.closest("[data-vstep]");
        if (sb) {
          const base = this.muted ? 0 : Math.round(this.vol * 100);
          this.setVolume((base + Number(sb.dataset.vstep || 0)) / 100, true);
        }
      });
      mount.addEventListener("input", (e) => {
        const rg = e.target.closest(".vol-range");
        if (rg) this.setVolume(Number(rg.value) / 100, false);
      });
      this.syncMedia();
    },
  };
  window.LabAudio = LabAudio;

  /* ===================== THEME ===================== */
  function initTheme() {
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
            完整整合《動物中心簡介》、《大小鼠考題》、《大鼠／小鼠問答題》與《學長速記版》4 份教材。涵蓋 7 大單元、${MCQS.length} 題單選、${ESSAYS.length} 題必考簡答、72 組觀念連連看與實戰模擬考，刷題達標自動同步餵魚堡！
          </p>
          <div class="hero-actions">
            <button type="button" class="btn primary" data-go="mock">開始實戰模擬考（含死當關）</button>
            <button type="button" class="btn" data-go="essays">必考問答默寫（佔 50 分）</button>
            <button type="button" class="btn" data-go="tools">動線排序＆耳號互動模擬</button>
          </div>
        </div>

        <div class="card fatal-card">
          <div>
            <span class="fatal-badge">死當警戒・第 1 題必過</span>
            <h2 style="margin-top:8px">動物中心代養流程（不計分，答錯直接不及格！）</h2>
            <p style="margin-top:4px">
              ① 動物實驗申請表（IACUC） → ② 通行卡＆動物實驗資格證明 → ③ 動物中心管理系統「代養入室申請」與代養空間核准。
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
        <span>點選任一單元進入「考點速記・連連看・單選題・必考問答」四合一複習</span>
      </div>

      <section class="unit-grid">
        ${UNITS.map((u, idx) => {
          const us = st.unitStats[idx];
          return `
            <button type="button" class="unit-card" data-open-unit="${u.id}">
              <div class="unit-top">
                <span class="unit-code">${u.code}</span>
                <span class="unit-tag">${esc(u.tag)}</span>
              </div>
              <h3>${esc(u.title)}</h3>
              <div class="en">${esc(u.en)}</div>
              <p>${esc(u.desc)}</p>
              <div class="unit-meta">
                <span class="chip">${u.notes.length} 考點</span>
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

    let body = "";
    if (state.unitTab === "notes") body = renderUnitNotes(u);
    else if (state.unitTab === "match") body = renderUnitMatch(u);
    else if (state.unitTab === "mcq") body = renderMcqSection(uMcqs, u);
    else if (state.unitTab === "essay") body = renderEssayList(uEssays, false);

    return `
      <div class="breadcrumb">
        <button type="button" class="btn-pill" data-go="hub">← 回總覽</button>
        <div class="filter-group" aria-label="快速切換單元">
          ${UNITS.map(
            (x) => `<button type="button" class="filter-btn ${x.id === u.id ? "active" : ""}" data-switch-unit="${x.id}">${x.code}</button>`
          ).join("")}
        </div>
      </div>

      <div class="card" style="margin-bottom:14px">
        <div class="unit-top" style="margin-bottom:6px">
          <span class="unit-code">${u.code}</span>
          <span class="unit-tag">${esc(u.tag)}</span>
        </div>
        <h1 style="margin:0 0 4px;font-size:1.38rem">${esc(u.title)}</h1>
        <p style="margin:0;font-size:0.86rem;color:var(--muted)">參考出處：${esc(u.source)}</p>
      </div>

      <div class="sub-tabs" role="tablist" aria-label="單元模式切換">
        <button type="button" class="sub-tab ${state.unitTab === "notes" ? "active" : ""}" data-unit-tab="notes">考點速記與對照表（${u.notes.length}）</button>
        <button type="button" class="sub-tab ${state.unitTab === "match" ? "active" : ""}" data-unit-tab="match">觀念連連看（${u.matches.length} 對）</button>
        <button type="button" class="sub-tab ${state.unitTab === "mcq" ? "active" : ""}" data-unit-tab="mcq">單選題庫（${uMcqs.length} 題）</button>
        <button type="button" class="sub-tab ${state.unitTab === "essay" ? "active" : ""}" data-unit-tab="essay">必考問答（${uEssays.length} 題）</button>
      </div>

      ${body}
    `;
  }

  function renderUnitNotes(u) {
    return `
      <section class="mnemonic-grid">
        ${u.mnemonics
          .map(
            (m) => `
          <div class="mnemonic-box">
            <h3>${esc(m.title)}</h3>
            <div class="mnemonic-formula">${esc(m.formula)}</div>
            <p>${esc(m.tip)}</p>
          </div>
        `
          )
          .join("")}
      </section>

      <ul class="notes-list">
        ${u.notes
          .map(
            (n, i) => `
          <li class="note-item ${n.hot ? "hot" : ""}">
            <span class="note-dot">${n.hot ? "必考" : String(i + 1).padStart(2, "0")}</span>
            <div class="note-body">
              ${esc(n.text)}
              <span class="note-ref">[${esc(n.ref)}]</span>
            </div>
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
                ${t.rows.map((r) => `<tr>${r.map((c) => `<td>${esc(c)}</td>`).join("")}</tr>`).join("")}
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
          <div style="font-size:0.84rem;color:var(--muted)">直接切去玩連連看／刷單選，或點擊同步速記完成進度到魚堡！</div>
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
            <strong>第 ${ms.round + 1} / ${ms.totalRounds} 組觀念配對</strong>
            <span style="margin-left:8px;font-size:0.85rem;color:var(--muted)">已完成 ${ms.matched.size} / ${ms.left.length} 對</span>
          </div>
          <div style="display:flex;gap:6px;flex-wrap:wrap">
            <button type="button" class="btn-pill" data-match-nav="${ms.round - 1}" ${ms.totalRounds <= 1 ? "disabled" : ""}>上一組</button>
            <button type="button" class="btn-pill" data-match-nav="${ms.round + 1}" ${ms.totalRounds <= 1 ? "disabled" : ""}>下一組</button>
            <button type="button" class="btn-pill" data-match-reset="1">重新洗牌</button>
          </div>
        </div>

        <div class="match-board">
          <div class="match-col">
            <span class="match-col-label">關鍵詞／項目</span>
            ${ms.left
              .map((item) => {
                const isMatched = ms.matched.has(item.id);
                const isSel = ms.selLeft === item.id;
                const isWrong = ms.wrongPair && ms.wrongPair.l === item.id;
                return `<button type="button" class="match-card ${isMatched ? "matched" : ""} ${isSel ? "selected" : ""} ${isWrong ? "wrong" : ""}" data-match-l="${item.id}" ${isMatched ? "disabled" : ""}>${esc(item.a)}</button>`;
              })
              .join("")}
          </div>
          <div class="match-col">
            <span class="match-col-label">對應規則／意義</span>
            ${ms.right
              .map((item) => {
                const isMatched = ms.matched.has(item.id);
                const isSel = ms.selRight === item.id;
                const isWrong = ms.wrongPair && ms.wrongPair.r === item.id;
                return `<button type="button" class="match-card ${isMatched ? "matched" : ""} ${isSel ? "selected" : ""} ${isWrong ? "wrong" : ""}" data-match-r="${item.id}" ${isMatched ? "disabled" : ""}>${esc(item.b)}</button>`;
              })
              .join("")}
          </div>
        </div>

        ${
          ms.feedback
            ? `<div class="match-feedback ${ms.feedback.ok ? "ok" : "bad"}"><strong>${ms.feedback.ok ? "配對正確！" : "配對錯誤，再試一次："}</strong> ${esc(ms.feedback.text)}</div>`
            : `<div class="match-feedback">點擊左側項目，再點選右側對應的定義或規範。配對成功會立即顯示考點詳解！</div>`
        }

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
          LabAudio.play("group");
          state.matchDone[ms.unitId] = (state.matchDone[ms.unitId] || 0) + 1;
          persistAll();
          const u = unitById(ms.unitId);
          if (window.FishSync) window.FishSync.track("match", { unit: u.code, pairs: ms.left.length });
        } else {
          LabAudio.play("ok");
        }
      } else {
        LabAudio.play("bad");
        ms.wrongPair = { l: ms.selLeft, r: ms.selRight };
        ms.feedback = { ok: false, text: "左右兩項不屬於同一考點，請重新核對關鍵字。" };
        ms.selLeft = null;
        ms.selRight = null;
      }
    }
    render();
  }

  /* ===================== MCQ ENGINE ===================== */
  function renderMcqSection(list, unitObj) {
    let filtered = list.slice();
    if (state.mcqFilter === "hot") filtered = filtered.filter((q) => q.hot);
    else if (state.mcqFilter === "todo") filtered = filtered.filter((q) => !state.mcqAns[q.id]);
    else if (state.mcqFilter === "wrong") filtered = filtered.filter((q) => state.wrongMcq[q.id]);

    if (state.mcqOrder && state.mcqOrder.scope === (unitObj ? unitObj.id : "all")) {
      const idxMap = new Map(state.mcqOrder.ids.map((id, i) => [id, i]));
      filtered.sort((a, b) => (idxMap.get(a.id) ?? 999) - (idxMap.get(b.id) ?? 999));
    }

    const doneInList = list.filter((q) => state.mcqAns[q.id]).length;
    const rightInList = list.filter((q) => state.mcqAns[q.id] && state.mcqAns[q.id].ok).length;

    return `
      <div class="toolbar">
        <div class="filter-group">
          <button type="button" class="filter-btn ${state.mcqFilter === "all" ? "active" : ""}" data-mcq-filter="all">全部（${list.length}）</button>
          <button type="button" class="filter-btn ${state.mcqFilter === "hot" ? "active" : ""}" data-mcq-filter="hot">必考高頻（${list.filter((x) => x.hot).length}）</button>
          <button type="button" class="filter-btn ${state.mcqFilter === "todo" ? "active" : ""}" data-mcq-filter="todo">尚未作答</button>
          <button type="button" class="filter-btn ${state.mcqFilter === "wrong" ? "active" : ""}" data-mcq-filter="wrong">本區錯題</button>
        </div>
        <div style="display:flex;gap:6px;flex-wrap:wrap;align-items:center">
          <span style="font-size:0.84rem;color:var(--muted);font-variant-numeric:tabular-nums">進度 ${doneInList}/${list.length}・對 ${rightInList}</span>
          <button type="button" class="btn-pill" data-mcq-shuffle="${unitObj ? unitObj.id : "all"}">隨機打亂</button>
          <button type="button" class="btn-pill" data-mcq-reset="${unitObj ? unitObj.id : "all"}">清空重做</button>
        </div>
      </div>

      ${
        filtered.length
          ? `<div class="q-list">${filtered.map((q) => renderMcqCard(q)).join("")}</div>`
          : `<div class="card" style="text-align:center;color:var(--muted);padding:28px">此篩選條件下目前沒有題目！</div>`
      }
    `;
  }

  function renderMcqCard(q) {
    const rec = state.mcqAns[q.id];
    const letters = ["A", "B", "C", "D"];
    const u = unitById(q.unit);
    return `
      <article class="q-card" id="card-${q.id}">
        <div class="q-head">
          <span class="q-num">${q.id}</span>
          <span class="chip">${u.code}</span>
          ${q.hot ? `<span class="chip hot">必考高頻</span>` : ""}
          ${rec ? `<span class="chip ${rec.ok ? "ok" : "hot"}">${rec.ok ? "答對" : "待加強"}</span>` : ""}
        </div>
        <p class="q-stem">${esc(q.q)}</p>
        <div class="opt-list">
          ${q.opts
            .map((opt, idx) => {
              let cls = "";
              if (rec) {
                if (idx === q.ans) cls = "correct";
                else if (idx === rec.chosen && !rec.ok) cls = "wrong";
              }
              return `
                <button type="button" class="opt-btn ${cls}" data-ans-q="${q.id}" data-ans-idx="${idx}">
                  <span class="opt-letter">${letters[idx]}</span>
                  <span>${esc(opt)}</span>
                </button>
              `;
            })
            .join("")}
        </div>
        ${
          rec
            ? `<div class="q-exp ${rec.ok ? "ok" : "bad"}">
                <strong>${rec.ok ? "答對了！" : `正確答案是 (${letters[q.ans]})`}</strong>
                <div>${esc(q.exp)}</div>
                <div style="margin-top:4px;font-size:0.78rem;color:var(--muted)">出處：${esc(q.ref)}</div>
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
    LabAudio.play(ok ? "ok" : "bad");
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

  /* ===================== ESSAY WRITTEN DRILL ===================== */
  function renderEssaysView() {
    let list = ESSAYS.slice();
    if (state.essayFilter === "common") list = list.filter((e) => e.species === "大小鼠共通");
    else if (state.essayFilter === "mouse") list = list.filter((e) => e.species === "小鼠" || e.species === "大小鼠共通");
    else if (state.essayFilter === "rat") list = list.filter((e) => e.species === "大鼠" || e.species === "大小鼠共通");
    else if (state.essayFilter === "todo") list = list.filter((e) => !(state.essayState[e.id] && state.essayState[e.id].status === "mastered"));

    const st = getStats();
    return `
      <div class="card" style="margin-bottom:14px">
        <h1 style="margin:0 0 6px;font-size:1.35rem">必考簡答／問答題實戰默寫（共 ${ESSAYS.length} 題）</h1>
        <p style="margin:0;color:var(--muted);font-size:0.9rem">
          真實考卷簡答題佔 50 分（且第 1 題不計分但答錯直接不及格！）。建議先在草稿欄默寫關鍵字，再展開「標準詳解」或「學長速記版」逐條勾選自評，自評完成即同步至魚堡！
        </p>
      </div>

      <div class="toolbar">
        <div class="filter-group">
          <button type="button" class="filter-btn ${state.essayFilter === "all" ? "active" : ""}" data-essay-filter="all">全部（${ESSAYS.length}）</button>
          <button type="button" class="filter-btn ${state.essayFilter === "mouse" ? "active" : ""}" data-essay-filter="mouse">小鼠必考</button>
          <button type="button" class="filter-btn ${state.essayFilter === "rat" ? "active" : ""}" data-essay-filter="rat">大鼠必考</button>
          <button type="button" class="filter-btn ${state.essayFilter === "todo" ? "active" : ""}" data-essay-filter="todo">尚未掌握（${ESSAYS.length - st.essayDone}）</button>
        </div>
        <div class="filter-group">
          <button type="button" class="filter-btn ${state.essayMode === "standard" ? "active" : ""}" data-essay-mode="standard">預設：標準詳解</button>
          <button type="button" class="filter-btn ${state.essayMode === "senior" ? "active" : ""}" data-essay-mode="senior">預設：學長速記版</button>
        </div>
      </div>

      ${renderEssayList(list, true)}
    `;
  }

  function renderEssayList(list, showUnitBadge) {
    if (!list.length) {
      return `<div class="card" style="text-align:center;color:var(--muted);padding:28px">太棒了！此分類下所有問答題都已完全掌握！</div>`;
    }
    return list
      .map((e) => {
        const es = state.essayState[e.id] || { status: "", checks: [], draft: "" };
        const isOpen = Boolean(state.essayOpen[e.id]);
        const mode = es.mode || state.essayMode;
        const u = unitById(e.unit);
        const checkedCount = (es.checks || []).length;

        return `
          <article class="essay-card ${e.fatal ? "fatal" : ""}" id="essay-${e.id}">
            <div class="q-head">
              <span class="q-num">${e.id}</span>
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

            <textarea class="essay-textarea" data-essay-draft="${e.id}" placeholder="考場默寫草稿區（選填）：試著先打下關鍵字，再展開對答案…">${esc(es.draft || "")}</textarea>

            <div class="essay-controls">
              <button type="button" class="btn primary" data-essay-toggle="${e.id}">${isOpen ? "收起參考答案" : "對答案與逐點檢核"}</button>
              <button type="button" class="btn ${es.status === "mastered" ? "good" : ""}" data-essay-rate="${e.id}" data-rate="mastered">完全掌握</button>
              <button type="button" class="btn ${es.status === "review" ? "danger" : "danger-ghost"}" data-essay-rate="${e.id}" data-rate="review">標記待加強</button>
              <span style="margin-left:auto;font-size:0.78rem;color:var(--muted)">出處：${esc(e.source)}</span>
            </div>

            ${
              isOpen
                ? `<div class="essay-answer">
                    <div class="essay-mode-tabs">
                      <button type="button" class="filter-btn ${mode === "standard" ? "active" : ""}" data-essay-cardmode="${e.id}" data-cm="standard">標準完整詳解</button>
                      <button type="button" class="filter-btn ${mode === "senior" ? "active" : ""}" data-essay-cardmode="${e.id}" data-cm="senior">學長考場速記版</button>
                    </div>
                    <p class="essay-pre">${esc(mode === "senior" ? e.senior : e.standard)}</p>
                    <strong style="font-size:0.86rem">得分關鍵字自評清單（已勾選 ${checkedCount}/${e.checklist.length} 項）：</strong>
                    <div class="checklist">
                      ${e.checklist
                        .map((item, idx) => {
                          const ck = (es.checks || []).includes(idx);
                          return `<label class="check-row"><input type="checkbox" data-essay-chk="${e.id}" data-chk-idx="${idx}" ${ck ? "checked" : ""}><span>${esc(item)}</span></label>`;
                        })
                        .join("")}
                    </div>
                  </div>`
                : ""
            }
          </article>
        `;
      })
      .join("");
  }

  /* ===================== INTERACTIVE TOOLS ===================== */
  const ORDER_MODES = {
    std6: {
      label: "標準 6 區（考題 #2 原題）",
      answer: ["RB II 區", "RB I 區", "BH 區", "HA 區", "LA 區", "QU 區"],
      tip: "口訣「2, 1，照英文字母 B-H-L-Q」：RB II → RB I → BH → HA → LA → QU。",
    },
    full7: {
      label: "完整 7 區（含 RB III）",
      answer: ["RB III 區", "RB II 區", "RB I 區", "BH 區", "HA 區", "LA 區", "QU 區"],
      tip: "最高清淨度正壓 RB III 排最前，一路往負壓檢疫區 QU 走。",
    },
    rat5: {
      label: "大鼠考題 5 區版（大鼠 #15）",
      answer: ["SPF 區", "RB 區", "BH 區", "一般代養區", "LA 區"],
      tip: "大鼠問答題 #15 括號填空題原題：SPF 區(1) → RB 區(2) → BH 區(3) → 一般代養區(4) → LA 區(5)。",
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
    { id: "r1", label: "右耳上緣 (+1)", val: 1, cx: 74, cy: 52 },
    { id: "r2", label: "右耳中側 (+2)", val: 2, cx: 43, cy: 84 },
    { id: "r3", label: "右耳下緣 (+3)", val: 3, cx: 61, cy: 120 },
    { id: "l10", label: "左耳上緣 (+10)", val: 10, cx: 226, cy: 52 },
    { id: "l20", label: "左耳中側 (+20)", val: 20, cx: 257, cy: 84 },
    { id: "l30", label: "左耳下緣 (+30)", val: 30, cx: 239, cy: 120 },
    { id: "l50", label: "左耳中央孔 (+50)", val: 50, cx: 222, cy: 86 },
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
          if (n.text.toLowerCase().includes(q) || n.ref.toLowerCase().includes(q)) {
            hitNotes.push({ unit: u, note: n });
          }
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
        <div style="margin-top:12px;display:flex;flex-direction:column;gap:8px">
          <div style="font-size:0.86rem;color:var(--muted)">
            找到 <strong>${hitNotes.length}</strong> 條考點、<strong>${hitEssays.length}</strong> 題問答、<strong>${hitMcqs.length}</strong> 題單選：
          </div>
          ${hitNotes
            .slice(0, 8)
            .map(
              (h) => `<div class="note-item ${h.note.hot ? "hot" : ""}">
                <span class="note-dot">${h.unit.code}</span>
                <div class="note-body">${esc(h.note.text)} <span class="note-ref">[${esc(h.note.ref)}]</span></div>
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
                  <div style="font-size:0.85rem;color:var(--muted);margin-top:2px">${esc(e.senior)}</div>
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
                  <div style="font-size:0.85rem;color:var(--good);margin-top:2px">正解：${esc(m.opts[m.ans])}</div>
                </div>
              </div>`
            )
            .join("")}
          ${!hitNotes.length && !hitEssays.length && !hitMcqs.length ? `<p style="color:var(--muted)">查無包含「${esc(state.searchQuery)}」的項目。</p>` : ""}
        </div>
      `;
    }

    return `
      <div class="tool-grid">
        <!-- Tool 1: 房舍進出順序互動排序 -->
        <section class="card">
          <div class="unit-top" style="margin-bottom:6px">
            <span class="unit-code">互動特訓 1</span>
            <span class="unit-tag">必考填空＆排序</span>
          </div>
          <h2 style="margin:0 0 6px;font-size:1.18rem">動物中心房舍進出先後順序訓練器</h2>
          <p style="margin:0 0 10px;font-size:0.88rem;color:var(--muted)">請由「最乾淨正壓區」到「負壓／低潔淨區」依序點選下方區域方塊（點已選方塊可取消）。</p>

          <div class="filter-group" style="margin-bottom:10px">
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
                : `<span style="color:var(--muted);font-size:0.88rem">請依序點擊下方區域按鈕開始排列…</span>`
            }
          </div>

          <div class="order-pool">
            ${state.orderPool.map((z, i) => `<button type="button" class="zone-chip" data-order-pick="${i}">${esc(z)}</button>`).join("")}
          </div>

          <div style="display:flex;gap:8px;flex-wrap:wrap">
            <button type="button" class="btn primary" data-order-check="1" ${state.orderPool.length ? "disabled" : ""}>核對順序</button>
            <button type="button" class="btn" data-order-reset="1">重新洗牌</button>
          </div>

          ${
            state.orderResult
              ? `<div class="match-feedback ${state.orderResult.ok ? "ok" : "bad"}" style="margin-top:12px">
                  <strong>${state.orderResult.ok ? "完全正確！已計入魚堡特訓進度。" : "順序有誤！"}</strong>
                  <div>正確順序：<code>${esc(oCfg.answer.join(" → "))}</code></div>
                  <div style="margin-top:4px">${esc(oCfg.tip)}</div>
                </div>`
              : ""
          }
        </section>

        <!-- Tool 2: 小鼠耳號 SVG 模擬器 -->
        <section class="card">
          <div class="unit-top" style="margin-bottom:6px">
            <span class="unit-code">互動特訓 2</span>
            <span class="unit-tag">小鼠 #9 必考繪圖</span>
          </div>
          <h2 style="margin:0 0 6px;font-size:1.18rem">小鼠耳號（剪耳）互動繪圖與判讀模擬器</h2>
          <p style="margin:0 0 12px;font-size:0.88rem;color:var(--muted)">
            依據《動物中心問答題 p.4》手繪標號圖：面對老鼠正面時，<strong>老鼠右耳（圖左側）＝個位數（上 1、中 2、下 3）</strong>，<strong>老鼠左耳（圖右側）＝十位數（上 10、中 20、下 30、中央打孔 50）</strong>。
          </p>

          <div class="filter-group" style="margin-bottom:12px">
            <button type="button" class="filter-btn ${state.earMode === "free" ? "active" : ""}" data-ear-mode="free">自由練習模式</button>
            <button type="button" class="filter-btn ${state.earMode === "quiz" ? "active" : ""}" data-ear-mode="quiz">隨機剪耳測驗</button>
          </div>

          <div class="ear-layout">
            <div class="ear-svg-wrap">
              <svg class="ear-svg" viewBox="0 0 300 225" role="img" aria-label="小鼠正面左右耳標號互動圖">
                <!-- Right ear (viewer's left) -->
                <ellipse cx="82" cy="86" rx="44" ry="50" fill="var(--surface-2)" stroke="var(--ink)" stroke-width="2.5" transform="rotate(-18 82 86)"/>
                <!-- Left ear (viewer's right) -->
                <ellipse cx="218" cy="86" rx="44" ry="50" fill="var(--surface-2)" stroke="var(--ink)" stroke-width="2.5" transform="rotate(18 218 86)"/>
                <!-- Head -->
                <path d="M104 95 C104 64, 196 64, 196 95 C200 135, 174 188, 150 202 C126 188, 100 135, 104 95 Z" fill="var(--surface)" stroke="var(--ink)" stroke-width="2.5"/>
                <!-- Eyes & Nose & Whiskers -->
                <circle cx="131" cy="128" r="6" fill="var(--ink)"/>
                <circle cx="169" cy="128" r="6" fill="var(--ink)"/>
                <ellipse cx="150" cy="196" rx="8" ry="6" fill="var(--bad)"/>
                <path d="M124 180 L84 174 M124 188 L82 192 M176 180 L216 174 M176 188 L218 192" stroke="var(--muted)" stroke-width="1.8" stroke-linecap="round"/>
                <!-- Ear labels -->
                <text x="60" y="22" font-size="12" font-weight="700" fill="var(--muted)">右耳 (個位)</text>
                <text x="184" y="22" font-size="12" font-weight="700" fill="var(--muted)">左耳 (十位)</text>
                <!-- Interactive Notch Targets -->
                ${EAR_NOTCHES.map((n) => {
                  const on = state.earSelected.has(n.id);
                  return `
                    <g class="notch-btn" data-ear-toggle="${n.id}" role="button" tabindex="0" aria-label="${n.label}">
                      <circle cx="${n.cx}" cy="${n.cy}" r="15" fill="${on ? "var(--primary)" : "var(--surface)"}" stroke="${on ? "var(--primary)" : "var(--ink)"}" stroke-width="2"/>
                      <text x="${n.cx}" y="${n.cy + 4}" text-anchor="middle" font-size="11.5" font-weight="700" fill="${on ? "var(--primary-ink)" : "var(--ink)"}">${n.val}</text>
                    </g>
                  `;
                }).join("")}
              </svg>
            </div>

            <div>
              ${
                state.earMode === "quiz"
                  ? `<div class="chip hot" style="margin-bottom:6px">隨機測驗題</div>
                     <div style="font-size:1.1rem;font-weight:700">請在左圖點出編號：<span style="color:var(--primary);font-family:var(--font-mono);font-size:1.5rem">${state.earTarget} 號</span></div>
                     <p style="font-size:0.86rem;color:var(--muted)">目前已點選加總：<strong>${earSum} 號</strong>（${pickedLabels.length ? pickedLabels.join(" + ") : "尚未選擇"}）</p>
                     <div style="display:flex;gap:8px;flex-wrap:wrap;margin-top:10px">
                       <button type="button" class="btn primary" data-ear-check="1">確認送出</button>
                       <button type="button" class="btn" data-ear-next="1">換一題</button>
                       <button type="button" class="btn" data-ear-clear="1">清除缺口</button>
                     </div>`
                  : `<div style="font-size:0.86rem;color:var(--muted)">目前標記編號：</div>
                     <div class="ear-readout">${earSum} 號</div>
                     <p style="font-size:0.86rem;color:var(--muted);margin:0 0 12px">
                       已選位置：${pickedLabels.length ? esc(pickedLabels.join(" ＋ ")) : "點擊老鼠左右耳上的數字圓點試試看！"}
                     </p>
                     <button type="button" class="btn" data-ear-clear="1">清除重畫</button>`
              }
              ${
                state.earFeedback
                  ? `<div class="match-feedback ${state.earFeedback.ok ? "ok" : "bad"}" style="margin-top:12px">${esc(state.earFeedback.msg)}</div>`
                  : ""
              }
            </div>
          </div>
        </section>

        <!-- Tool 3: 全站考點極速查詢 -->
        <section class="card">
          <div class="unit-top" style="margin-bottom:6px">
            <span class="unit-code">互動特訓 3</span>
            <span class="unit-tag">考前秒查</span>
          </div>
          <h2 style="margin:0 0 8px;font-size:1.18rem">全站關鍵字秒查（橫跨 7 單元・84 單選・26 問答）</h2>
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
          <span class="fatal-badge" style="margin-bottom:8px">擬真考場規則</span>
          <h1 style="margin:0 0 8px;font-size:1.4rem">國防醫學院動物中心 — 實戰模擬考</h1>
          <p style="margin:0 0 14px;color:var(--muted)">
            完全還原真實考場配分：<strong>第 0 關為「死當關卡（代養流程）」</strong>（不計分但答錯直接不及格）＋ <strong>第一大題選擇題 20 題（50 分）</strong> ＋ <strong>第二大題必考簡答自評 5 題（50 分）</strong>。交卷後自動診斷弱項單元並同步進度至魚堡！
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
              <div style="font-size:0.92rem">
                死當關卡：<strong>${fatalOk ? "通過" : "未通過"}</strong> ｜
                選擇題：<strong>${mcqScore} / 50 分</strong>（對 ${mcqRight}/20 題）｜
                簡答自評：<strong>${essayScore} / 50 分</strong>
              </div>
            </div>
            <div style="font-family:var(--font-mono);font-size:2rem;font-weight:700">${totalScore} 分</div>
          </div>
          <div style="display:flex;gap:8px;flex-wrap:wrap;margin-top:12px">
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
          <strong style="font-size:1.1rem">${esc(mk.label)}</strong>
          <span style="margin-left:8px;font-size:0.85rem;color:var(--muted)">選擇已作答 ${Object.keys(mk.mcqAns).length}/20 題</span>
        </div>
        <button type="button" class="btn-pill" data-exit-mock="1">更換考卷類型</button>
      </div>

      ${resultBanner}

      <!-- Stage 0 Fatal Question -->
      <section class="q-card" style="border:2px solid var(--bad);margin-bottom:18px">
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
        ${mk.submitted ? `<div class="q-exp ${mk.fatalAns === mk.fatalQ.ans ? "ok" : "bad"}">${esc(mk.fatalQ.exp)}</div>` : ""}
      </section>

      <!-- Section 1: 20 MCQs -->
      <div class="sec-head">
        <h2>第一大題：選擇題（20 題，每題 2.5 分，共 50 分）</h2>
      </div>
      <div class="q-list" style="margin-bottom:22px">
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
                        <strong>${chosen === q.ans ? "答對！" : `正解：(${letters[q.ans]})`}</strong> ${esc(q.exp)}
                      </div>`
                    : ""
                }
              </article>
            `;
          })
          .join("")}
      </div>

      <!-- Section 2: 5 Essays -->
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
                <strong style="font-size:0.86rem">核對自評（勾選你有確實想出／寫出的要點）：</strong>
                <div class="checklist">
                  ${e.checklist
                    .map(
                      (item, idx) =>
                        `<label class="check-row"><input type="checkbox" data-mock-echk="${e.id}" data-echk-idx="${idx}" ${cks.includes(idx) ? "checked" : ""}><span>${esc(item)}</span></label>`
                    )
                    .join("")}
                </div>
                ${
                  mk.submitted
                    ? `<div style="margin-top:8px;font-size:0.85rem;color:var(--primary)"><strong>學長速記：</strong>${esc(e.senior)}</div>`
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
    // Sync wrong answers into wrong book & track progress to FishSync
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
        <h1 style="margin:0 0 6px;font-size:1.35rem">錯題與待加強清單</h1>
        <p style="margin:0;color:var(--muted);font-size:0.9rem">
          單選題只要重新答對即自動移出錯題本；問答題標記「完全掌握」即移出清單！
        </p>
      </div>

      <div class="sec-head">
        <h2>待重做單選題（${wrongMcqList.length} 題）</h2>
        ${wrongMcqList.length ? `<button type="button" class="btn-pill" data-clear-wrong-ans="1">清除作答狀態以便盲刷</button>` : ""}
      </div>
      ${
        wrongMcqList.length
          ? `<div class="q-list">${wrongMcqList.map((q) => renderMcqCard(q)).join("")}</div>`
          : `<div class="card" style="color:var(--good);font-weight:600">太讚了！目前沒有單選錯題！</div>`
      }

      <div class="sec-head" style="margin-top:26px">
        <h2>待加強問答題（${reviewEssays.length} 題）</h2>
      </div>
      ${
        reviewEssays.length
          ? renderEssayList(reviewEssays, true)
          : `<div class="card" style="color:var(--good);font-weight:600">目前沒有標記待加強的問答題！</div>`
      }
    `;
  }

  /* ===================== MAIN RENDER & EVENTS ===================== */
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
        state.matchSess = null;
        render();
        return;
      }
      if (el.dataset.unitTab) {
        state.unitTab = el.dataset.unitTab;
        render();
        return;
      }
      if (el.dataset.finishNotes) {
        const u = unitById(state.unitId);
        if (window.FishSync) window.FishSync.finishStudy(`完成 ${u.code} ${u.title} 考點速記`);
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
      if (el.dataset.mcqFilter) {
        state.mcqFilter = el.dataset.mcqFilter;
        render();
        return;
      }
      if (el.dataset.mcqShuffle) {
        const scope = el.dataset.mcqShuffle;
        const ids = shuffle(MCQS.filter((q) => scope === "all" || q.unit === scope).map((q) => q.id));
        state.mcqOrder = { scope, ids };
        render();
        return;
      }
      if (el.dataset.mcqReset) {
        const scope = el.dataset.mcqReset;
        MCQS.filter((q) => scope === "all" || q.unit === scope).forEach((q) => {
          delete state.mcqAns[q.id];
        });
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
      if (el.dataset.essayFilter) {
        state.essayFilter = el.dataset.essayFilter;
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
        const id = el.dataset.essayRate;
        const rate = el.dataset.rate;
        LabAudio.play(rate === "mastered" ? "ok" : "step");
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
        render();
        return;
      }
      // Tools: Room Order
      if (el.dataset.orderMode) {
        resetOrderDrill(el.dataset.orderMode);
        render();
        return;
      }
      if (el.dataset.orderPick != null) {
        const i = Number(el.dataset.orderPick);
        const item = state.orderPool.splice(i, 1)[0];
        if (item) state.orderPicked.push(item);
        state.orderResult = null;
        render();
        return;
      }
      if (el.dataset.orderUnpick != null) {
        const i = Number(el.dataset.orderUnpick);
        const item = state.orderPicked.splice(i, 1)[0];
        if (item) state.orderPool.push(item);
        state.orderResult = null;
        render();
        return;
      }
      if (el.dataset.orderReset) {
        resetOrderDrill(state.orderMode);
        render();
        return;
      }
      if (el.dataset.orderCheck) {
        const ans = ORDER_MODES[state.orderMode].answer;
        const ok = ans.length === state.orderPicked.length && ans.every((v, i) => v === state.orderPicked[i]);
        LabAudio.play(ok ? "group" : "bad");
        state.orderResult = { ok };
        if (ok && window.FishSync) window.FishSync.track("tool", { unit: "U1" });
        render();
        return;
      }
      // Tools: Ear Notch
      if (el.dataset.earMode) {
        if (el.dataset.earMode === "quiz") newEarChallenge();
        else {
          state.earMode = "free";
          state.earFeedback = null;
        }
        render();
        return;
      }
      if (el.dataset.earToggle) {
        const nid = el.dataset.earToggle;
        if (state.earSelected.has(nid)) state.earSelected.delete(nid);
        else state.earSelected.add(nid);
        state.earFeedback = null;
        render();
        return;
      }
      if (el.dataset.earClear) {
        state.earSelected = new Set();
        state.earFeedback = null;
        render();
        return;
      }
      if (el.dataset.earNext) {
        newEarChallenge();
        render();
        return;
      }
      if (el.dataset.earCheck) {
        const got = earCurrentTotal();
        const ok = got === state.earTarget;
        LabAudio.play(ok ? "group" : "bad");
        state.earFeedback = ok
          ? { ok: true, msg: `完全正確！這正是 ${state.earTarget} 號小鼠的剪耳標記，已計入魚堡進度！` }
          : { ok: false, msg: `目前點選加總為 ${got} 號，目標是 ${state.earTarget} 號（提示：右耳個位 1/2/3，左耳十位 10/20/30/50）。` };
        if (ok && window.FishSync) window.FishSync.track("tool", { unit: "U3" });
        render();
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

    // Checkbox & Input events
    main.addEventListener("change", (e) => {
      const t = e.target;
      if (t.dataset.essayChk) {
        const id = t.dataset.essayChk;
        const idx = Number(t.dataset.chkIdx);
        state.essayState[id] = Object.assign({ status: "", checks: [], draft: "" }, state.essayState[id]);
        const arr = new Set(state.essayState[id].checks || []);
        if (t.checked) arr.add(idx);
        else arr.delete(idx);
        state.essayState[id].checks = [...arr];
        persistAll();
        render();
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
    initTheme();
    LabAudio.init();
    bindGlobalEvents();
    render();
    if (window.FishSync) window.FishSync.init("fish-sync-bar");
  }

  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", boot);
  else boot();
})();
