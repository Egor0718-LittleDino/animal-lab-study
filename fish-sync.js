/* 魚堡 × 國防醫學院動物中心考前準備站 — 通用學習站自動同步橋接 (station-sync)
 * 完全相容魚堡 App（https://goldeeeefish.vercel.app）「學習站 → 新增學習站」之 st_ 同步碼協定：
 *   - 自動偵測網址 ?fish_token=st_...（亦支援 #fish_token= / #fish_sync=）
 *   - 透過 Supabase Edge Function `station-sync` 讀取綁定目標魚、回報刷題進度並達標自動餵魚
 *   - 內建 Canvas 學習報告圖卡 PNG 匯出（可供手動留存或打卡上傳）
 */
(function () {
  const ENDPOINT = "https://pcarafriddjfkzkxrvhw.supabase.co/functions/v1/station-sync";
  const ANON_KEY = "sb_publishable_pAtFJy33FOU21E3jnNAKOA_Oj1QmaUo";
  const FISH_APP_URL = "https://goldeeeefish.vercel.app/";
  const TOKEN_RE = /^st_[a-zA-Z0-9]{10,48}$/;

  const K_CFG = "ndmc_lab_fish_cfg_v1";
  const K_DAY = "ndmc_lab_fish_daily_v1";

  const load = (k, def) => {
    try {
      const raw = localStorage.getItem(k);
      return raw ? JSON.parse(raw) : def;
    } catch (_) {
      return def;
    }
  };
  const save = (k, v) => {
    try {
      localStorage.setItem(k, JSON.stringify(v));
    } catch (_) {}
  };
  const esc = (s) =>
    String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

  function todayKey() {
    const d = new Date();
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
  }

  function loadDaily() {
    const all = load(K_DAY, {});
    const t = todayKey();
    if (!all[t]) {
      all[t] = {
        mcqCount: 0,
        mcqCorrect: 0,
        essayCount: 0,
        essayOk: 0,
        matchGroups: 0,
        matchPairs: 0,
        toolDrills: 0,
        mockRuns: 0,
        units: [],
      };
    }
    return { all, t, cur: all[t] };
  }

  function saveDaily(all) {
    const ks = Object.keys(all).sort().slice(-60);
    const out = {};
    ks.forEach((k) => {
      out[k] = all[k];
    });
    save(K_DAY, out);
  }

  function showToast(msg, tone) {
    let el = document.getElementById("fish-toast");
    if (!el) {
      el = document.createElement("div");
      el.id = "fish-toast";
      el.className = "toast";
      el.setAttribute("role", "status");
      el.setAttribute("aria-live", "polite");
      document.body.appendChild(el);
    }
    el.textContent = msg;
    el.dataset.tone = tone || "info";
    el.classList.add("show");
    clearTimeout(el._t);
    el._t = setTimeout(() => el.classList.remove("show"), 3600);
  }

  const FishSync = {
    cfg: load(K_CFG, { token: "", dailyTarget: 15, goalUnit: "題" }),
    state: null,
    busy: false,
    syncTimer: null,
    barEl: null,

    saveCfg() {
      save(K_CFG, this.cfg);
    },

    captureUrlToken() {
      let found = "";
      try {
        const sp = new URLSearchParams(location.search);
        const qTok = sp.get("fish_token") || sp.get("token") || "";
        if (TOKEN_RE.test(qTok.trim())) {
          found = qTok.trim();
          sp.delete("fish_token");
          sp.delete("token");
          const qs = sp.toString();
          history.replaceState(null, "", location.pathname + (qs ? "?" + qs : "") + location.hash);
        }
      } catch (_) {}

      if (!found && location.hash) {
        const m = location.hash.match(/(?:fish_token|fish_sync)=([^&]+)/);
        if (m) {
          const hTok = decodeURIComponent(m[1]).trim();
          if (TOKEN_RE.test(hTok)) {
            found = hTok;
            history.replaceState(null, "", location.pathname + location.search);
          }
        }
      }

      if (found) {
        this.cfg.token = found;
        this.saveCfg();
        showToast("已自動帶入魚堡學習站同步碼，連線中…", "good");
      }
    },

    async post(payload) {
      const res = await fetch(ENDPOINT, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          apikey: ANON_KEY,
        },
        body: JSON.stringify(payload),
      });
      let data = {};
      try {
        data = await res.json();
      } catch (_) {}
      if (!res.ok) {
        throw new Error(data.error || `魚堡伺服器錯誤 (HTTP ${res.status})`);
      }
      return data;
    },

    metrics(cur) {
      const d = cur || loadDaily().cur;
      const count = (d.mcqCount || 0) + (d.essayCount || 0) + (d.matchGroups || 0) * 3 + (d.toolDrills || 0);
      const correct = (d.mcqCorrect || 0) + (d.essayOk || 0) + (d.matchGroups || 0) * 3 + (d.toolDrills || 0);
      const vocabReviewed = (d.matchPairs || 0) + (d.essayCount || 0) + (d.toolDrills || 0);
      const totalAns = (d.mcqCount || 0) + (d.essayCount || 0);
      const acc = totalAns > 0 ? Math.round((((d.mcqCorrect || 0) + (d.essayOk || 0)) / totalAns) * 100) : null;
      return { count, correct, vocabReviewed, acc, raw: d };
    },

    target() {
      const st = this.state && this.state.station;
      return {
        dailyTarget: Math.max(1, Number((st && st.dailyTarget) || this.cfg.dailyTarget) || 15),
        goalUnit: String((st && st.goalUnit) || this.cfg.goalUnit || "題"),
      };
    },

    buildSummary(custom) {
      if (custom) return custom.slice(0, 140);
      const d = loadDaily().cur;
      const parts = [];
      if (d.mcqCount) parts.push(`單選 ${d.mcqCount} 題（對 ${d.mcqCorrect || 0}）`);
      if (d.essayCount) parts.push(`問答自評 ${d.essayCount} 題`);
      if (d.matchGroups) parts.push(`連連看 ${d.matchGroups} 組`);
      if (d.toolDrills) parts.push(`實戰演練 ${d.toolDrills} 次`);
      if (d.mockRuns) parts.push(`模擬考 ${d.mockRuns} 回`);
      if (d.units && d.units.length) parts.push(`單元：${d.units.slice(-3).join("、")}`);
      return (parts.length ? `動物中心考題站：${parts.join("・")}` : "完成動物中心考前複習站練習").slice(0, 140);
    },

    async refresh() {
      if (!this.cfg.token) {
        this.state = null;
        this.renderBar();
        return;
      }
      this.busy = true;
      this.renderBar();
      try {
        const res = await this.post({ token: this.cfg.token, action: "status" });
        this.state = res;
        if (res.station) {
          this.cfg.dailyTarget = res.station.dailyTarget || this.cfg.dailyTarget;
          this.cfg.goalUnit = res.station.goalUnit || this.cfg.goalUnit;
          this.saveCfg();
        }
      } catch (err) {
        this.state = { error: err.message || "連線失敗" };
      } finally {
        this.busy = false;
        this.renderBar();
      }
    },

    async sync(manual, customSummary, forceFeed) {
      if (!this.cfg.token) {
        if (manual) this.openModal();
        return;
      }
      if (this.busy) return;
      this.busy = true;
      this.renderBar();
      try {
        const m = this.metrics();
        const tg = this.target();
        const sendCount = forceFeed ? Math.max(m.count, tg.dailyTarget) : m.count;
        const sendCorrect = forceFeed ? Math.max(m.correct, sendCount) : m.correct;
        const res = await this.post({
          token: this.cfg.token,
          action: "sync",
          count: sendCount,
          correct: sendCorrect,
          vocabReviewed: m.vocabReviewed,
          summary: this.buildSummary(customSummary),
          forceFeed: Boolean(forceFeed),
        });
        this.state = Object.assign({}, this.state || {}, {
          ok: true,
          fedToday: res.fedToday,
          todayLog: res.todayLog,
          error: null,
        });
        if (res.fedNow) {
          showToast(res.message || "已自動餵食目標魚！", "good");
        } else if (manual) {
          showToast(res.message || "進度已同步至魚堡", "good");
        }
      } catch (err) {
        this.state = Object.assign({}, this.state || {}, { error: err.message || "同步失敗" });
        if (manual) showToast("同步失敗：" + (err.message || "請檢查同步碼"), "bad");
      } finally {
        this.busy = false;
        this.renderBar();
      }
    },

    scheduleSync() {
      if (!this.cfg.token) return;
      clearTimeout(this.syncTimer);
      this.syncTimer = setTimeout(() => this.sync(false, "", false), 900);
    },

    track(kind, info) {
      const { all, cur } = loadDaily();
      const unitCode = info && info.unit ? String(info.unit) : "";
      if (unitCode && !cur.units.includes(unitCode)) {
        cur.units = [...cur.units, unitCode].slice(-8);
      }
      if (kind === "mcq") {
        cur.mcqCount = (cur.mcqCount || 0) + 1;
        if (info && info.ok) cur.mcqCorrect = (cur.mcqCorrect || 0) + 1;
      } else if (kind === "essay") {
        cur.essayCount = (cur.essayCount || 0) + 1;
        if (info && info.ok) cur.essayOk = (cur.essayOk || 0) + 1;
      } else if (kind === "match") {
        cur.matchGroups = (cur.matchGroups || 0) + 1;
        cur.matchPairs = (cur.matchPairs || 0) + Number((info && info.pairs) || 6);
      } else if (kind === "tool") {
        cur.toolDrills = (cur.toolDrills || 0) + 1;
      } else if (kind === "mock") {
        cur.mockRuns = (cur.mockRuns || 0) + 1;
      }
      saveDaily(all);
      this.renderBar();
      const m = this.metrics(cur);
      const tg = this.target();
      if (m.count >= tg.dailyTarget && this.cfg.token && !(this.state && this.state.fedToday)) {
        this.sync(true, "", false);
      } else {
        this.scheduleSync();
      }
    },

    finishStudy(note) {
      const { all, cur } = loadDaily();
      cur.toolDrills = (cur.toolDrills || 0) + 1;
      saveDaily(all);
      this.renderBar();
      if (!this.cfg.token) {
        showToast("已記錄本機複習完成！連結魚堡同步碼即可自動餵魚", "info");
        this.openModal();
        return;
      }
      this.sync(true, note || "完成動物中心重點考點複習", true);
    },

    getProgressSnapshot() {
      const st = window.NDMC_APP_STATS ? window.NDMC_APP_STATS() : null;
      const m = this.metrics();
      return {
        today: todayKey(),
        dailyCount: m.count,
        dailyAcc: m.acc,
        mcqDone: st ? st.mcqDone : 0,
        mcqTotal: st ? st.mcqTotal : (window.NDMC_MCQS || []).length,
        essayDone: st ? st.essayDone : 0,
        essayTotal: st ? st.essayTotal : (window.NDMC_ESSAYS || []).length,
        wrongCount: st ? st.wrongCount : 0,
        unitStats: st ? st.unitStats : [],
      };
    },

    downloadReportPng() {
      const snap = this.getProgressSnapshot();
      const cv = document.createElement("canvas");
      cv.width = 720;
      cv.height = 460;
      const ctx = cv.getContext("2d");
      const rr = (x, y, w, h, r) => {
        ctx.beginPath();
        ctx.moveTo(x + r, y);
        ctx.arcTo(x + w, y, x + w, y + h, r);
        ctx.arcTo(x + w, y + h, x, y + h, r);
        ctx.arcTo(x, y + h, x, y, r);
        ctx.arcTo(x, y, x + w, y, r);
        ctx.closePath();
      };

      ctx.fillStyle = "#F3F7F8";
      ctx.fillRect(0, 0, 720, 460);
      ctx.fillStyle = "#0F766E";
      ctx.fillRect(0, 0, 720, 72);
      ctx.fillStyle = "#FFFFFF";
      ctx.font = '700 21px "Noto Sans TC", sans-serif';
      ctx.fillText("國防醫學院動物中心 — 考前總複習學習報告", 24, 35);
      ctx.font = '500 12.5px "Noto Sans TC", sans-serif';
      ctx.fillStyle = "rgba(255,255,255,.88)";
      ctx.fillText(`魚堡學習站結算圖卡 ・ 更新日期：${snap.today}`, 24, 57);

      const cards = [
        { l: "今日刷題量", v: String(snap.dailyCount), s: snap.dailyAcc != null ? `今日正確率 ${snap.dailyAcc}%` : "今日累積進度", c: "#0F766E" },
        { l: "單選題覆蓋", v: `${snap.mcqDone}/${snap.mcqTotal}`, s: `${Math.round((snap.mcqDone / Math.max(1, snap.mcqTotal)) * 100)}% 完成`, c: "#15803D" },
        { l: "問答題掌握", v: `${snap.essayDone}/${snap.essayTotal}`, s: `${Math.round((snap.essayDone / Math.max(1, snap.essayTotal)) * 100)}% 過關`, c: "#0369A1" },
        { l: "待加強錯題", v: String(snap.wrongCount), s: "答對自動移出", c: "#DC2626" },
      ];
      cards.forEach((c, i) => {
        const x = 24 + i * 170;
        const y = 90;
        rr(x, y, 160, 76, 12);
        ctx.fillStyle = "#FFFFFF";
        ctx.fill();
        ctx.strokeStyle = "#CFE0E5";
        ctx.lineWidth = 1.5;
        ctx.stroke();
        ctx.fillStyle = "#4A6068";
        ctx.font = '600 12px "Noto Sans TC", sans-serif';
        ctx.fillText(c.l, x + 12, y + 23);
        ctx.fillStyle = c.c;
        ctx.font = '700 22px sans-serif';
        ctx.fillText(c.v, x + 12, y + 50);
        ctx.fillStyle = "#4A6068";
        ctx.font = '500 11px "Noto Sans TC", sans-serif';
        ctx.fillText(c.s, x + 12, y + 67);
      });

      rr(24, 184, 672, 248, 12);
      ctx.fillStyle = "#FFFFFF";
      ctx.fill();
      ctx.strokeStyle = "#CFE0E5";
      ctx.lineWidth = 1.5;
      ctx.stroke();
      ctx.fillStyle = "#0F2329";
      ctx.font = '700 14px "Noto Sans TC", sans-serif';
      ctx.fillText("各單元進度總覽（單選題庫）", 40, 210);

      snap.unitStats.forEach((u, idx) => {
        const y = 228 + idx * 28;
        ctx.fillStyle = "#0F2329";
        ctx.font = '600 12px "Noto Sans TC", sans-serif';
        ctx.fillText(`${u.code} ${u.title.slice(0, 16)}`, 40, y + 11);
        rr(280, y + 2, 330, 11, 5);
        ctx.fillStyle = "#EBF3F5";
        ctx.fill();
        if (u.pct > 0) {
          rr(280, y + 2, Math.max(10, (330 * u.pct) / 100), 11, 5);
          ctx.fillStyle = u.pct >= 80 ? "#15803D" : "#0F766E";
          ctx.fill();
        }
        ctx.fillStyle = "#4A6068";
        ctx.font = '600 12px sans-serif';
        ctx.textAlign = "right";
        ctx.fillText(`${u.done}/${u.total} (${u.pct}%)`, 676, y + 11);
        ctx.textAlign = "left";
      });

      const a = document.createElement("a");
      a.href = cv.toDataURL("image/png");
      a.download = `ndmc-animal-lab-report-${snap.today}.png`;
      a.click();
      showToast("已下載學習進度報告圖卡 PNG", "good");
    },

    renderBar() {
      if (!this.barEl) return;
      const m = this.metrics();
      const tg = this.target();
      const st = this.state;
      const connected = Boolean(this.cfg.token);
      const fed = Boolean(st && st.fedToday);
      const reached = m.count >= tg.dailyTarget;

      let statusLabel = "未連結";
      let barState = "";
      if (connected) {
        if (this.busy) statusLabel = "同步中…";
        else if (st && st.error) statusLabel = "連線異常";
        else if (fed) {
          statusLabel = "今日已自動餵魚";
          barState = "fed";
        } else if (reached) {
          statusLabel = "已達標・待餵魚";
          barState = "on";
        } else {
          statusLabel = "已連線魚堡";
          barState = "on";
        }
      }

      const goalLabel = st && st.goal ? st.goal.fishName || st.goal.title : (st && st.station ? st.station.title : "魚堡學習站同步");

      this.barEl.className = "fish-bar" + (barState ? " " + barState : "");
      this.barEl.innerHTML = `
        <div class="fish-bar-left">
          <span class="fish-icon-badge" aria-hidden="true">
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M6.5 12c.94-3.46 4.94-6 8.5-6 3.56 0 6.06 2.54 7 6-.94 3.47-3.44 6-7 6-3.56 0-7.56-2.53-8.5-6Z"/><path d="M18 12v.5"/><path d="M16 17.93a9.77 9.77 0 0 1 0-11.86"/><path d="M7 10.67C5.4 9.7 3.7 8.5 2 7c.5 3.3.5 6.7 0 10 1.7-1.5 3.4-2.7 5-3.67"/></svg>
          </span>
          <div class="fish-bar-meta">
            <strong>${esc(goalLabel)}</strong>
            <span class="fish-status-pill ${barState}">${esc(statusLabel)}</span>
          </div>
        </div>
        <div class="fish-pills">
          <span class="fish-pill ${reached ? "done" : ""}">今日進度 ${m.count}/${tg.dailyTarget} ${esc(tg.goalUnit)}</span>
          ${m.acc != null ? `<span class="fish-pill ${m.acc >= 80 ? "done" : ""}">正確率 ${m.acc}%</span>` : ""}
          ${m.raw.essayCount ? `<span class="fish-pill">問答 ${m.raw.essayCount} 題</span>` : ""}
          ${m.raw.matchGroups ? `<span class="fish-pill">連連看 ${m.raw.matchGroups} 組</span>` : ""}
        </div>
        <div class="fish-acts">
          ${
            connected
              ? `<button type="button" class="btn-pill primary" data-fa="sync" ${this.busy ? "disabled" : ""}>立即同步</button>
                 <button type="button" class="btn-pill" data-fa="modal">同步設定</button>`
              : `<button type="button" class="btn-pill primary" data-fa="modal">連結魚堡</button>`
          }
          <a class="btn-pill" href="${FISH_APP_URL}" target="_blank" rel="noopener">開啟魚堡</a>
        </div>
      `;
    },

    openModal() {
      let ov = document.getElementById("fish-modal-ov");
      if (ov) ov.remove();

      const st = this.state;
      const snap = this.getProgressSnapshot();
      const tg = this.target();
      const curUrl = location.protocol.startsWith("http") ? location.origin + location.pathname : "https://egor0718-littledino.github.io/animal-lab-study/";

      ov = document.createElement("div");
      ov.id = "fish-modal-ov";
      ov.className = "modal-backdrop";
      ov.innerHTML = `
        <div class="modal-sheet" role="dialog" aria-modal="true" aria-labelledby="fish-modal-title">
          <div class="modal-head">
            <h2 id="fish-modal-title">連結魚堡學習站（station-sync）</h2>
            <button type="button" class="icon-close" id="fm-close" aria-label="關閉">
              <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M18 6 6 18M6 6l12 12"/></svg>
            </button>
          </div>
          <p class="modal-desc">
            本站已內建魚堡 <code>station-sync</code> 自動同步協定！將本站發佈至 GitHub Pages 後，到 <strong>魚堡 App → 學習站 → 新增學習站</strong> 貼上網址，點「前往學習站」即會自動帶入 <code>st_...</code> 同步碼，或手動貼上於下方即可達標自動餵魚。
          </p>
          <div class="modal-kpi">
            <span>今日進度 <b>${snap.dailyCount}/${tg.dailyTarget} ${esc(tg.goalUnit)}</b></span>
            <span>單選進度 <b>${snap.mcqDone}/${snap.mcqTotal}</b></span>
            <span>問答掌握 <b>${snap.essayDone}/${snap.essayTotal}</b></span>
            <span>待複習錯題 <b>${snap.wrongCount}</b></span>
          </div>
          ${
            st && st.goal
              ? `<div class="modal-banner ok">已綁定目標魚：<strong>${esc(st.goal.title)}</strong>（已餵 ${st.goal.passCount}/${st.goal.total} 次・貝殼 ${st.shells || 0}）</div>`
              : ""
          }
          ${st && st.error ? `<div class="modal-banner err">${esc(st.error)}</div>` : ""}
          <label class="field-label" for="fm-token">魚堡學習站同步碼（st_ 開頭）</label>
          <input type="text" id="fm-token" class="field-input" value="${esc(this.cfg.token || "")}" placeholder="貼上從魚堡「學習站 → 同步碼」複製的 st_..." autocomplete="off">
          <div class="modal-actions">
            <button type="button" class="btn primary" id="fm-save">儲存並測試連線</button>
            ${this.cfg.token ? `<button type="button" class="btn" id="fm-feed">立即同步並達標餵魚</button>` : ""}
            <button type="button" class="btn" id="fm-png">下載學習報告圖卡 PNG</button>
            ${this.cfg.token ? `<button type="button" class="btn danger-ghost" id="fm-clear">解除連結</button>` : ""}
          </div>
          <details class="modal-guide">
            <summary>如何把本站推上魚堡？（3 步驟快速指南）</summary>
            <ol>
              <li>將 <code>animal-lab-study</code> 資料夾推上你的 GitHub Repo 並開啟 GitHub Pages（網址範例：<code>${esc(curUrl)}</code>）。</li>
              <li>打開 <a href="${FISH_APP_URL}" target="_blank" rel="noopener">魚堡 App</a> → 切換到「<strong>學習站</strong>」分頁 → 點右上角「<strong>新增學習站</strong>」。</li>
              <li>貼上網站網址、建議徽章填「<code>動</code>」、分類選「<strong>醫學國考</strong>」、每日門檻設 <code>15 題</code> → 建立後直接點「<strong>前往學習站</strong>」即自動連線並開始餵魚！</li>
            </ol>
          </details>
        </div>
      `;
      document.body.appendChild(ov);

      const close = () => ov.remove();
      ov.addEventListener("click", (e) => {
        if (e.target === ov) close();
      });
      ov.querySelector("#fm-close").onclick = close;
      ov.querySelector("#fm-png").onclick = () => this.downloadReportPng();
      const feedBtn = ov.querySelector("#fm-feed");
      if (feedBtn) {
        feedBtn.onclick = async () => {
          await this.sync(true, "手動完成動物中心考前複習站打卡", true);
          close();
        };
      }
      const clrBtn = ov.querySelector("#fm-clear");
      if (clrBtn) {
        clrBtn.onclick = () => {
          this.cfg.token = "";
          this.state = null;
          this.saveCfg();
          this.renderBar();
          showToast("已解除魚堡連結", "info");
          close();
        };
      }
      ov.querySelector("#fm-save").onclick = async () => {
        const tok = ov.querySelector("#fm-token").value.trim();
        if (!TOKEN_RE.test(tok)) {
          showToast("同步碼格式錯誤：應為 st_ 開頭（請從魚堡「學習站」複製）", "bad");
          return;
        }
        this.cfg.token = tok;
        this.saveCfg();
        await this.refresh();
        if (this.state && !this.state.error) {
          showToast("魚堡學習站連線成功！刷題達標將自動餵魚", "good");
          close();
        }
      };
      const inp = ov.querySelector("#fm-token");
      if (inp) inp.focus();
    },

    init(containerId) {
      this.captureUrlToken();
      this.barEl = document.getElementById(containerId);
      if (this.barEl) {
        this.barEl.addEventListener("click", (e) => {
          const btn = e.target.closest("button[data-fa]");
          if (!btn) return;
          if (btn.dataset.fa === "modal") this.openModal();
          else if (btn.dataset.fa === "sync") this.sync(true, "", false);
        });
      }
      this.renderBar();
      if (this.cfg.token) this.refresh();
    },
  };

  window.FishSync = FishSync;
  window.showToast = showToast;
})();
