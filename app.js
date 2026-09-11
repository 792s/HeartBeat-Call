/**
 * ============================================================================
 * 课堂点名系统 - 前端核心交互引擎 (app.js)
 * 纯净教育版 · 双模架构 · 智能识别 · OCR图片解析
 * ============================================================================
 */

(function () {
  'use strict';

  // --- 速度控制曲线配置 ---
  const SPEED_PRESETS = {
    slow:   { totalSteps: 32, baseInterval: 120, decelStep: 22 },
    normal: { totalSteps: 26, baseInterval: 75,  decelStep: 18 },
    fast:   { totalSteps: 20, baseInterval: 45,  decelStep: 14 }
  };

  const STORAGE_KEY = 'CLASS_RANDOM_PICKER_DASHBOARD_V2';
  const THEME_STORAGE_KEY = 'CLASS_RANDOM_PICKER_THEME';

  let currentStudents = []; // 当前名单列表 { name, pickCount, isLeave }
  let pickHistory = [];     // 历史提问流水 [{ name, time }]
  let isSpinning = false;
  let audioEnabled = true;
  let speedMode = 'normal';
  let noRepeat = false;     // 是否开启轮流抽选 (不重复)
  let isRosterLocked = false; // 是否开启防误触锁定模式
  let drawCount = 1;        // 单次抽取人数 (1人/2人/4人)
  let lastPickedNames = []; // 供撤销所用
  let hideSidebar = false;  // 是否隐藏右侧排行榜（大字模式）
  let currentTheme = 'light'; // 主题：light 或 dark

  let audioCtx = null;
  let isOcrProcessing = false;

  // --- Web Audio 纯合成音效 ---
  function initAudio() {
    if (!audioCtx) {
      const AudioContext = window.AudioContext || window.webkitAudioContext;
      if (AudioContext) audioCtx = new AudioContext();
    }
    if (audioCtx && audioCtx.state === 'suspended') {
      audioCtx.resume();
    }
  }

  function playTick() {
    if (!audioEnabled) return;
    try {
      initAudio();
      if (!audioCtx) return;
      const osc = audioCtx.createOscillator();
      const gain = audioCtx.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(750 + Math.random() * 250, audioCtx.currentTime);
      gain.gain.setValueAtTime(0.04, audioCtx.currentTime);
      gain.gain.exponentialRampToValueAtTime(0.001, audioCtx.currentTime + 0.045);
      osc.connect(gain);
      gain.connect(audioCtx.destination);
      osc.start();
      osc.stop(audioCtx.currentTime + 0.045);
    } catch (e) {}
  }

  function playWinSound() {
    if (!audioEnabled) return;
    try {
      initAudio();
      if (!audioCtx) return;
      const chords = [523.25, 659.25, 783.99, 1046.50]; // C5, E5, G5, C6
      chords.forEach((freq, idx) => {
        const osc = audioCtx.createOscillator();
        const gain = audioCtx.createGain();
        osc.type = 'sine';
        const startTime = audioCtx.currentTime + idx * 0.085;
        osc.frequency.setValueAtTime(freq, startTime);
        gain.gain.setValueAtTime(0.12, startTime);
        gain.gain.exponentialRampToValueAtTime(0.001, startTime + 0.45);
        osc.connect(gain);
        gain.connect(audioCtx.destination);
        osc.start(startTime);
        osc.stop(startTime + 0.45);
      });
    } catch (e) {}
  }

  // --- 吐司提示系统 ---
  function showToast(message, type = 'info', duration = 3000) {
    const container = document.getElementById('toast-container');
    if (!container) return;
    const toast = document.createElement('div');
    toast.className = `toast ${type}`;
    toast.innerHTML = `<span>${message}</span>`;
    container.appendChild(toast);
    setTimeout(() => {
      toast.style.opacity = '0';
      toast.style.transform = 'translateY(-8px)';
      toast.style.transition = 'all 0.25s ease';
      setTimeout(() => toast.remove(), 250);
    }, duration);
  }

  // --- 主题模式控制 (深色 / 浅色) ---
  function applyTheme(theme) {
    currentTheme = theme === 'dark' ? 'dark' : 'light';
    document.documentElement.setAttribute('data-theme', currentTheme);
    try {
      localStorage.setItem(THEME_STORAGE_KEY, currentTheme);
    } catch (e) {}

    const iconMoon = document.getElementById('theme-icon-moon');
    const iconSun = document.getElementById('theme-icon-sun');
    const btnToggle = document.getElementById('btn-toggle-theme');

    if (currentTheme === 'dark') {
      if (iconMoon) iconMoon.style.display = 'none';
      if (iconSun) iconSun.style.display = 'inline-block';
      if (btnToggle) btnToggle.title = '切换为浅色模式';
    } else {
      if (iconMoon) iconMoon.style.display = 'inline-block';
      if (iconSun) iconSun.style.display = 'none';
      if (btnToggle) btnToggle.title = '切换为深色模式';
    }
  }

  function toggleTheme() {
    const nextTheme = currentTheme === 'light' ? 'dark' : 'light';
    applyTheme(nextTheme);
    showToast(nextTheme === 'dark' ? '已切换为深色模式' : '已切换为浅色模式', 'info', 1500);
  }

  // --- 状态持久化 ---
  function saveState() {
    try {
      const payload = {
        students: currentStudents,
        history: pickHistory,
        noRepeat,
        isRosterLocked,
        hideSidebar,
        className: document.getElementById('current-class-name').textContent
      };
      localStorage.setItem(STORAGE_KEY, JSON.stringify(payload));
    } catch (e) {}
  }

  function syncLockStateUI() {
    const btnImport = document.getElementById('btn-open-import');
    const btnLock = document.getElementById('btn-lock-roster');
    const secretZone = document.getElementById('secret-unlock-zone');
    if (!btnImport || !btnLock) return;

    if (!currentStudents || currentStudents.length === 0) {
      btnLock.style.display = 'none';
      btnImport.style.display = 'inline-flex';
      if (secretZone) secretZone.style.display = 'none';
      return;
    }

    if (isRosterLocked) {
      btnImport.style.display = 'none';
      btnLock.style.display = 'none';
      if (secretZone) secretZone.style.display = 'block';
    } else {
      btnImport.style.display = 'inline-flex';
      btnLock.style.display = 'inline-flex';
      if (secretZone) secretZone.style.display = 'none';
    }
  }

  function syncSidebarUI() {
    const grid = document.querySelector('.main-dashboard-grid');
    const btnShow = document.getElementById('btn-show-sidebar');
    const btnHide = document.getElementById('btn-hide-sidebar');
    if (!grid) return;
    if (hideSidebar) {
      grid.classList.add('sidebar-hidden');
      if (btnHide) btnHide.classList.add('active');
      if (btnShow) btnShow.classList.remove('active');
    } else {
      grid.classList.remove('sidebar-hidden');
      if (btnShow) btnShow.classList.add('active');
      if (btnHide) btnHide.classList.remove('active');
    }
  }

  function syncUndoButtonUI() {
    const btnUndo = document.getElementById('btn-undo-draw');
    if (!btnUndo) return;
    if (lastPickedNames && lastPickedNames.length > 0 && !isSpinning) {
      btnUndo.classList.add('active-ready');
      btnUndo.title = `撤销对【${lastPickedNames.join('、')}】的本次记录`;
    } else {
      btnUndo.classList.remove('active-ready');
      btnUndo.title = '当前无点名记录可撤销';
    }
  }

  function loadState() {
    // 0. 优先检查内嵌导出的班级种子数据 (离线单文件运行无需依赖任何外部存储)
    let initialData = null;
    if (typeof window.__INITIAL_CLASS_DATA__ === 'object' && window.__INITIAL_CLASS_DATA__ !== null) {
      initialData = window.__INITIAL_CLASS_DATA__;
    }

    // 读取持久化主题
    try {
      const savedTheme = (initialData && initialData.theme) || localStorage.getItem(THEME_STORAGE_KEY);
      if (savedTheme) {
        applyTheme(savedTheme);
      } else {
        applyTheme('light');
      }
    } catch (e) {
      applyTheme('light');
    }

    try {
      if (initialData && initialData.students && initialData.students.length > 0) {
        currentStudents = initialData.students.map(s => ({
          name: s.name,
          pickCount: s.pickCount || 0,
          isLeave: !!s.isLeave
        }));
        pickHistory = initialData.history || [];
        noRepeat = !!initialData.noRepeat;
        isRosterLocked = !!initialData.isRosterLocked;
        hideSidebar = !!initialData.hideSidebar;
        const savedName = initialData.className || '授课班级';
        document.getElementById('current-class-name').textContent = savedName;
        document.getElementById('hero-name-text').textContent = '准备就绪 · 点击点名';
        syncNoRepeatUI();
        syncSidebarUI();
        syncUndoButtonUI();
        renderStudentMatrix();
        updateDashboardStats();
        syncLockStateUI();
        return;
      }

      const raw = localStorage.getItem(STORAGE_KEY);
      if (raw) {
        const data = JSON.parse(raw);
        if (data.students && data.students.length > 0) {
          currentStudents = data.students.map(s => ({
            name: s.name,
            pickCount: s.pickCount || 0,
            isLeave: !!s.isLeave
          }));
          pickHistory = data.history || [];
          noRepeat = !!data.noRepeat;
          isRosterLocked = !!data.isRosterLocked;
          hideSidebar = !!data.hideSidebar;
          const savedName = data.className || '授课班级';
          document.getElementById('current-class-name').textContent = savedName;
          document.getElementById('hero-name-text').textContent = '准备就绪 · 点击点名';
          syncNoRepeatUI();
          syncSidebarUI();
          syncUndoButtonUI();
          renderStudentMatrix();
          updateDashboardStats();
          syncLockStateUI();
          return;
        }
      }
    } catch (e) {}

    // 初次进入：名单置空，提示导入名单
    initEmptyState();
  }

  function initEmptyState() {
    currentStudents = [];
    pickHistory = [];
    lastPickedNames = [];
    document.getElementById('current-class-name').textContent = '未录入名单';
    document.getElementById('hero-name-text').textContent = '等待录入名单';
    syncSidebarUI();
    syncUndoButtonUI();
    renderStudentMatrix();
    updateDashboardStats();
    syncLockStateUI();
    saveState();
  }

  function syncNoRepeatUI() {
    const btnRep = document.getElementById('mode-repeat');
    const btnNoRep = document.getElementById('mode-norepeat');
    if (!btnRep || !btnNoRep) return;
    if (noRepeat) {
      btnNoRep.classList.add('active');
      btnRep.classList.remove('active');
    } else {
      btnRep.classList.add('active');
      btnNoRep.classList.remove('active');
    }
  }

  function tryOpenImportModal() {
    if (isRosterLocked) {
      showToast('当前处于锁定模式，名单修改已被隐藏', 'warning');
      return;
    }
    document.getElementById('modal-import').classList.add('active');
  }

  function renderStudentMatrix() {
    const container = document.getElementById('student-matrix');
    document.getElementById('grid-student-count').textContent = currentStudents.length;

    if (currentStudents.length === 0) {
      container.innerHTML = `
        <div class="empty-roster-placeholder" id="btn-trigger-import-empty">
          <svg viewBox="0 0 24 24" width="32" height="32" fill="none" stroke="currentColor" stroke-width="1.8">
            <path d="M12 5v14M5 12h14"/>
          </svg>
          <span style="font-weight:700; font-size:0.95rem;">暂无学生名单，点击此处导入</span>
        </div>
      `;
      const btnEmpty = document.getElementById('btn-trigger-import-empty');
      if (btnEmpty) {
        btnEmpty.addEventListener('click', () => tryOpenImportModal());
      }
      return;
    }

    container.innerHTML = currentStudents.map((s, idx) => {
      const isPicked = s.pickCount > 0;
      const isLeave = !!s.isLeave;
      let cellClasses = ['matrix-cell'];
      if (isPicked) cellClasses.push('picked');
      if (isLeave) cellClasses.push('leave');
      
      const titleHint = isLeave 
        ? `${s.name} [请假免抽中] · 点击恢复在席` 
        : `${s.name} (已点名 ${s.pickCount} 次) · 点击可标记请假免抽`;

      return `
        <div class="${cellClasses.join(' ')}" id="matrix-cell-${idx}" title="${titleHint}" data-idx="${idx}">
          <span>${s.name}</span>
          ${isPicked && !isLeave ? `<span class="count-badge">${s.pickCount}</span>` : ''}
        </div>
      `;
    }).join('');
  }

  // --- 看板与排行常驻数据动态刷新 ---
  function updateDashboardStats() {
    const activeStudents = currentStudents.filter(s => !s.isLeave);
    const leaveCount = currentStudents.filter(s => s.isLeave).length;
    const activeTotal = activeStudents.length;

    const totalPicks = currentStudents.reduce((sum, s) => sum + (s.pickCount || 0), 0);
    const uniquePicked = activeStudents.filter(s => s.pickCount > 0).length;
    const coverage = activeTotal > 0 ? Math.round((uniquePicked / activeTotal) * 100) : 0;

    document.getElementById('stat-total-picks').textContent = totalPicks;
    document.getElementById('stat-unique-picks').textContent = uniquePicked;
    document.getElementById('grid-student-count').textContent = activeTotal;
    document.getElementById('grid-coverage-text').textContent = `覆盖 ${coverage}%`;

    const elLeave = document.getElementById('grid-leave-text');
    if (elLeave) {
      if (leaveCount > 0) {
        elLeave.style.display = 'inline-block';
        elLeave.textContent = `请假 ${leaveCount}人`;
      } else {
        elLeave.style.display = 'none';
      }
    }

    const elBar = document.getElementById('progress-bar-fill');
    if (elBar) {
      elBar.style.width = coverage + '%';
    }

    // 统计发言最多同学
    let maxS = null;
    activeStudents.forEach(s => {
      if (s.pickCount > 0) {
        if (!maxS || s.pickCount > maxS.pickCount) maxS = s;
      }
    });
    document.getElementById('stat-max-student').textContent = maxS ? `${maxS.name} (${maxS.pickCount}次)` : '-';

    // 渲染 Top 5 排行榜
    const sorted = activeStudents.slice().sort((a, b) => (b.pickCount || 0) - (a.pickCount || 0)).slice(0, 5);
    const topContainer = document.getElementById('top-list-container');
    if (topContainer) {
      if (sorted.length === 0 || sorted[0].pickCount === 0) {
        topContainer.innerHTML = `<div class="empty-state-text">暂无发言记录</div>`;
      } else {
        topContainer.innerHTML = sorted.map((s, i) => `
          <div class="rank-item">
            <span class="badge">${i + 1}</span>
            <span style="font-weight:700; flex:1; margin-left:8px;">${s.name}</span>
            <span style="font-weight:800; color:var(--accent-primary);">${s.pickCount}次</span>
          </div>
        `).join('');
      }
    }

    // 渲染点名记录流水
    const logContainer = document.getElementById('history-log-container');
    if (logContainer) {
      const recent = pickHistory.slice(-15).reverse();
      if (recent.length === 0) {
        logContainer.innerHTML = `<div class="empty-state-text">等待开始点名...</div>`;
      } else {
        logContainer.innerHTML = recent.map((h, idx) => `
          <div class="log-item">
            <span>#${pickHistory.length - idx} <strong>${h.name}</strong></span>
            <span style="font-size:0.75rem; color:var(--text-muted);">${h.time}</span>
          </div>
        `).join('');
      }
    }
  }

  // ============================================================================
  // 核心随机点名减速算法
  // ============================================================================
  function startQuantumDraw() {
    if (isSpinning) return;
    if (currentStudents.length === 0) {
      showToast('请先导入班级学生名单', 'warning');
      tryOpenImportModal();
      return;
    }

    // 筛选在席学生候选池 (跳过请假人员)
    const activeIndices = currentStudents.map((s, i) => (!s.isLeave ? i : -1)).filter(i => i !== -1);
    if (activeIndices.length === 0) {
      showToast('当前全员均已标记为请假，无在席学生可抽取', 'warning');
      return;
    }

    initAudio();

    // 抽取池构建
    let eligibleIndices = [];
    if (noRepeat) {
      currentStudents.forEach((s, idx) => {
        if (!s.isLeave && s.pickCount === 0) eligibleIndices.push(idx);
      });
      if (eligibleIndices.length === 0) {
        showToast('全班同学已完成一轮抽查，已自动开启新一轮', 'info');
        currentStudents.forEach(s => {
          if (!s.isLeave) s.pickCount = 0;
        });
        eligibleIndices = currentStudents.map((s, i) => (!s.isLeave ? i : -1)).filter(i => i !== -1);
      }
    } else {
      eligibleIndices = activeIndices;
    }

    isSpinning = true;
    syncUndoButtonUI();
    const btnStart = document.getElementById('btn-start-draw');
    btnStart.disabled = true;
    btnStart.innerHTML = `
      <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2.5" class="spin-icon">
        <circle cx="12" cy="12" r="10"/><path d="M12 6v6l4 2"/>
      </svg>
      <span>正在抽取中...</span>
    `;

    const pill = document.getElementById('stage-status-pill');
    pill.innerHTML = `
      <span class="status-dot"></span>
      <span>正在抽取...</span>
    `;

    const elDisplayBox = document.getElementById('name-display-box');

    // 提前计算本次中选结果
    const winners = [];
    const poolCopy = eligibleIndices.slice();
    for (let i = 0; i < drawCount && poolCopy.length > 0; i++) {
      const rIdx = Math.floor(Math.random() * poolCopy.length);
      winners.push(poolCopy.splice(rIdx, 1)[0]);
    }

    const config = SPEED_PRESETS[speedMode] || SPEED_PRESETS.normal;
    let step = 0;
    let elapsed = 0;
    let lastTick = 0;

    // 清空上次高亮
    document.querySelectorAll('.matrix-cell.active-scan').forEach(c => c.classList.remove('active-scan'));

    function drawTick() {
      elapsed += 16;
      let interval = config.baseInterval;

      // 指数阻尼减速
      if (step >= config.decelStep) {
        const decelRatio = (step - config.decelStep) / (config.totalSteps - config.decelStep);
        interval = config.baseInterval + decelRatio * decelRatio * 350;
      }

      if (elapsed - lastTick >= interval) {
        lastTick = elapsed;

        // 随机跳动显示
        let scanIdx;
        if (step >= config.totalSteps - 3 && winners.length === 1) {
          scanIdx = winners[0];
        } else {
          scanIdx = eligibleIndices[Math.floor(Math.random() * eligibleIndices.length)];
        }

        if (drawCount === 1) {
          elDisplayBox.innerHTML = `<div class="hero-name-text" id="hero-name-text">${currentStudents[scanIdx].name}</div>`;
        } else {
          const temps = [];
          for (let k = 0; k < drawCount; k++) {
            temps.push(currentStudents[eligibleIndices[Math.floor(Math.random() * eligibleIndices.length)]].name);
          }
          elDisplayBox.innerHTML = `
            <div style="display:flex; gap:1.5vw; justify-content:center; align-items:center; flex-wrap:wrap;">
              ${temps.map(n => `<div style="font-size:clamp(2rem, 3.8vw, 3.2rem); font-weight:900; background:var(--bg-tertiary); border:1px solid var(--card-border); padding:8px 20px; border-radius:12px; color:var(--text-primary);">${n}</div>`).join('')}
            </div>
          `;
        }

        playTick();

        // 矩阵高亮联动
        document.querySelectorAll('.matrix-cell.active-scan').forEach(c => c.classList.remove('active-scan'));
        const cell = document.getElementById(`matrix-cell-${scanIdx}`);
        if (cell) {
          cell.classList.add('active-scan');
        }

        step++;
      }

      if (step < config.totalSteps) {
        requestAnimationFrame(drawTick);
      } else {
        finishQuantumDraw(winners);
      }
    }

    requestAnimationFrame(drawTick);
  }

  // --- 抽取定格动效 ---
  function finishQuantumDraw(winnerIndices) {
    const elDisplayBox = document.getElementById('name-display-box');
    const pill = document.getElementById('stage-status-pill');

    winnerIndices.forEach(idx => {
      currentStudents[idx].pickCount = (currentStudents[idx].pickCount || 0) + 1;
      pickHistory.push({
        name: currentStudents[idx].name,
        time: new Date().toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit', second: '2-digit' })
      });
    });

    lastPickedNames = winnerIndices.map(idx => currentStudents[idx].name);

    if (winnerIndices.length === 1) {
      const winnerName = currentStudents[winnerIndices[0]].name;
      const count = currentStudents[winnerIndices[0]].pickCount;
      elDisplayBox.innerHTML = `<div class="hero-name-text highlight-win" id="hero-name-text">${winnerName}</div>`;
      pill.innerHTML = `
        <span class="status-dot" style="background-color:var(--win-color); box-shadow:0 0 6px var(--win-color);"></span>
        <span style="color:var(--win-color);">已选中 · 累计点名 ${count} 次</span>
      `;
    } else {
      elDisplayBox.innerHTML = `
        <div style="display:flex; gap:1.5vw; justify-content:center; align-items:center; flex-wrap:wrap;">
          ${winnerIndices.map(idx => `<div style="font-size:clamp(2rem, 3.8vw, 3.2rem); font-weight:900; background:var(--win-bg); border:1.5px solid var(--win-border); color:var(--win-color); padding:8px 20px; border-radius:12px;">${currentStudents[idx].name}</div>`).join('')}
        </div>
      `;
      pill.innerHTML = `
        <span class="status-dot" style="background-color:var(--win-color); box-shadow:0 0 6px var(--win-color);"></span>
        <span style="color:var(--win-color);">已选中组员名单</span>
      `;
    }

    // 矩阵高光格定格
    document.querySelectorAll('.matrix-cell.active-scan').forEach(c => c.classList.remove('active-scan'));
    winnerIndices.forEach(idx => {
      const cell = document.getElementById(`matrix-cell-${idx}`);
      if (cell) {
        cell.classList.add('picked', 'active-scan');
        if (typeof gsap !== 'undefined') {
          gsap.fromTo(cell, { scale: 1.25 }, { scale: 1, duration: 0.4, ease: 'back.out(2)' });
        }
      }
    });

    playWinSound();
    launchConfetti();

    const heroText = document.getElementById('hero-name-text');
    if (typeof gsap !== 'undefined' && heroText) {
      gsap.fromTo(heroText, { scale: 1.15 }, { scale: 1, duration: 0.5, ease: 'back.out(1.8)' });
    }

    renderStudentMatrix();
    updateDashboardStats();
    saveState();

    const btnStart = document.getElementById('btn-start-draw');
    btnStart.disabled = false;
    btnStart.innerHTML = `
      <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2.5">
        <polygon points="6 3 20 12 6 21 6 3"/>
      </svg>
      <span>开始点名</span>
    `;
    isSpinning = false;
    syncUndoButtonUI();
  }

  // --- 撤销上一次点名 ---
  function undoLastPick() {
    if (isSpinning || lastPickedNames.length === 0) {
      showToast('当前无点名记录可撤销', 'warning');
      return;
    }
    lastPickedNames.forEach(name => {
      const s = currentStudents.find(item => item.name === name);
      if (s && s.pickCount > 0) s.pickCount--;
      
      const hIdx = pickHistory.map(h => h.name).lastIndexOf(name);
      if (hIdx !== -1) {
        pickHistory.splice(hIdx, 1);
      }
    });

    const undoneNames = lastPickedNames.join('、');
    showToast(`已撤销对【${undoneNames}】的点名记录`, 'info');
    lastPickedNames = [];
    syncUndoButtonUI();
    renderStudentMatrix();
    updateDashboardStats();
    saveState();
  }

  // --- 庆祝粒子特效 ---
  function launchConfetti() {
    const canvas = document.getElementById('confetti-canvas');
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    canvas.width = window.innerWidth;
    canvas.height = window.innerHeight;

    const particles = [];
    const colors = ['#2563eb', '#059669', '#d97706', '#e11d48', '#8b5cf6', '#38bdf8', '#34d399'];

    for (let i = 0; i < 70; i++) {
      particles.push({
        x: canvas.width * 0.5 + (Math.random() - 0.5) * 200,
        y: canvas.height * 0.35,
        size: Math.random() * 8 + 4,
        color: colors[Math.floor(Math.random() * colors.length)],
        vx: (Math.random() - 0.5) * 16,
        vy: (Math.random() - 0.8) * 16,
        rotation: Math.random() * 360,
        vRot: (Math.random() - 0.5) * 12,
        alpha: 1
      });
    }

    function animate() {
      ctx.clearRect(0, 0, canvas.width, canvas.height);
      let alive = false;
      particles.forEach(p => {
        p.x += p.vx;
        p.y += p.vy;
        p.vy += 0.45;
        p.rotation += p.vRot;
        p.alpha -= 0.018;

        if (p.alpha > 0) {
          alive = true;
          ctx.save();
          ctx.translate(p.x, p.y);
          ctx.rotate((p.rotation * Math.PI) / 180);
          ctx.globalAlpha = p.alpha;
          ctx.fillStyle = p.color;
          ctx.fillRect(-p.size / 2, -p.size / 2, p.size, p.size);
          ctx.restore();
        }
      });

      if (alive) requestAnimationFrame(animate);
      else ctx.clearRect(0, 0, canvas.width, canvas.height);
    }
    animate();
  }

  // ============================================================================
  // 名单深度解析引擎 (涵盖 Excel 多列、各类文本格式、图片 OCR 结果)
  // ============================================================================

  const NON_STUDENT_LABELS = new Set([
    '学号', '姓名', '学生姓名', '考生姓名', '学生', '名字', '姓名学号', '序号', '考号',
    '最高分', '最低分', '平均分', '平均总分', '最高总分', '最低总分', '总计', '合计', '小计',
    '及格率', '优秀率', '及格人数', '优秀人数', '中位数', '标准差', '方差', '满分', '赋分',
    '成绩', '总分', '总成绩', '排名', '班级排名', '年级排名', '名次', '对比', '进退步',
    '语文', '数学', '英语', '外语', '物理', '化学', '生物', '政治', '历史', '地理', '体育', '美术', '音乐', '信息', '道法', '综合',
    '男', '女', '男生', '女生', '性别', '备注', '说明', '缺考', '请假', '未考', '缓考', '免考',
    '班级', '座位号', '考场', '准考证号', '学校', '年级', '准考证', '得分', '扣分', '折算',
    '班主任', '教师', '授课', '课程', '日期', '时间', '星期', '状态', '考勤', '出勤', '签到',
    '花名册', '名单', '人数', '统计', '分析', '报告', '第一名', '第二名', '第三名',
    '班长', '副班长', '团支书', '支书', '学委', '学习委员', '体委', '体育委员', '文娱委员', '文艺委员',
    '劳动委员', '纪律委员', '生活委员', '宣传委员', '心理委员', '课代表', '科代表', '组长', '组员',
    '值日生', '普通学生', '借读生', '走读生', '住宿生', '团员', '党员', '少先队员',
    '在籍', '在校', '休学', '转出', '转入', '退学', '毕业', '借读', '迟到', '早退', '旷课', '职务', '职位', '身份',
    '高一', '高二', '高三', '初一', '初二', '初三', '大一', '大二', '大三', '大四',
    '一年级', '二年级', '三年级', '四年级', '五年级', '六年级', '七年级', '八年级', '九年级',
    '一班', '二班', '三班', '四班', '五班', '六班', '七班', '八班', '九班', '十班',
    '讲桌', '讲台', '黑板', '大门', '后门', '前门', '走廊', '靠窗',
    '第一排', '第二排', '第三排', '第四排', '第五排', '第六排', '第七排', '第八排',
    '第一组', '第二组', '第三组', '第四组', '第五组', '第六组', '第七组', '第八组',
    '月考', '期中', '期末', '考试', '测试', '阶段', '测验', '模拟', '联考', '总评', '无', '共人', '男女'
  ]);

  function normalizeCellToName(cell) {
    if (cell === null || cell === undefined) return '';
    let s = String(cell).replace(/[\u200B-\u200D\uFEFF]/g, '').trim();
    if (!s) return '';
    // 1. 规范化少数民族名字点号
    s = s.replace(/([\u4e00-\u9fa5])\s*[•\.\*·・]\s*([\u4e00-\u9fa5])/g, '$1·$2');
    // 2. 移除括号内任何附加说明：(班长)、（课代表）、[请假]、【借读】等
    s = s.replace(/[\(\（\[\【\{][^\)\）\]\】\}]*[\)\）\]\】\}]/g, ' ');
    // 3. 移除尾部的身份/职务/状态后缀，例如 "-数学课代表"、"-班长"、" 班长"、"/组长"
    s = s.replace(/[-_/:：\s]+(第[一二三四五六七八九十\d]组)?(语文|数学|英语|外语|物理|化学|生物|政治|历史|地理|体育|美术|音乐|信息|道法|综合)?(课代表|科代表|组长|委员|副班长|班长|学委|体委|团支书|值日生|请假|借读|缺席|男生|女生|男|女|无)$/g, '');
    // 4. 移除开头的数字编号或序号前缀："1."、"01、"、"1-"、"(1)"、"第1名"、"No.1"
    s = s.replace(/^(\d+[\.\、\-\_\:\：\s\)\]\】]+|[①②③④⑤⑥⑦⑧⑨⑩\(\（\[\【]\d+[\)\）\]\】\.\、\-\s]*|第?\d+[名号个]?[\.\、\:\：\s]*)/g, '');
    // 5. 剔除除居中点外的多余空格
    s = s.replace(/[\s\u3000\u00A0]+/g, '');
    // 6. 去除纯数字与多余标点
    s = s.replace(/[\d\+\-\、\)\）\]\】\:\：\_]+/g, '');
    s = s.replace(/[,，。;；/\\|!！?？~～'\"“”‘’\[\]\{\}]/g, '');
    return s.trim();
  }

  function isRealStudentName(raw) {
    const s = normalizeCellToName(raw);
    if (!s || s.length < 2 || s.length > 6) return false;
    if (NON_STUDENT_LABELS.has(s)) return false;
    if (/(最高分|最低分|平均分|及格|优秀|总分|赋分|分析|报告|统计|花名册|成绩单|考勤表|年级|班级|委员|课代表|组长|考试|测验|学校|职务|备注|讲桌|讲台)/.test(s)) return false;
    // 纯中文名字 (2-5字)，或带间隔号的少数民族名字 (2-12字，如 买买提·艾山)
    if (/^[\u4e00-\u9fa5]{2,5}(·[\u4e00-\u9fa5]{2,8})?$/.test(s)) return true;
    return false;
  }

  // --- 智能多列深度 Excel 表格解析器 ---
  function parseRows(rows) {
    if (!rows || rows.length === 0) return [];
    const seen = new Set();
    const names = [];

    const maxCols = rows.reduce((max, r) => Array.isArray(r) ? Math.max(max, r.length) : max, 0);
    if (maxCols === 0) return [];

    // 1. 扫描前 25 行所有显式包含"姓名"的列 (支持男女分列或多组并列名册)
    const headerCols = new Set();
    const searchLimit = Math.min(25, rows.length);

    for (let r = 0; r < searchLimit; r++) {
      const row = rows[r];
      if (!Array.isArray(row)) continue;
      for (let c = 0; c < row.length; c++) {
        const cellText = String(row[c] || '').replace(/[\s\u3000\u00A0]+/g, '');
        if (/^(姓名|学生姓名|考生姓名|名字|学生|被提问人|学员姓名|学员|name|student)$/i.test(cellText)) {
          headerCols.add(c);
        }
      }
    }

    if (headerCols.size > 0) {
      rows.forEach(row => {
        if (!Array.isArray(row)) return;
        headerCols.forEach(colIdx => {
          if (row[colIdx] !== undefined) {
            const clean = normalizeCellToName(row[colIdx]);
            if (isRealStudentName(clean) && !seen.has(clean)) {
              seen.add(clean);
              names.push(clean);
            }
          }
        });
      });
      if (names.length >= 2) return names;
    }

    // 2. 无表头时打分评估每一列
    const colScores = new Array(maxCols).fill(0);
    const colTotal = new Array(maxCols).fill(0);
    rows.forEach(row => {
      if (!Array.isArray(row)) return;
      row.forEach((cell, c) => {
        if (cell !== null && cell !== undefined && String(cell).trim() !== '') {
          colTotal[c]++;
          if (isRealStudentName(cell)) {
            colScores[c]++;
          }
        }
      });
    });

    // 找出得分最高的一批纯姓名列 (人名命中率 >= 35%)
    const candidateCols = [];
    colScores.forEach((score, c) => {
      if (score >= 2 && score / (colTotal[c] || 1) >= 0.35) {
        candidateCols.push(c);
      }
    });

    if (candidateCols.length > 0) {
      rows.forEach(row => {
        if (!Array.isArray(row)) return;
        candidateCols.forEach(colIdx => {
          if (row[colIdx] !== undefined) {
            const clean = normalizeCellToName(row[colIdx]);
            if (isRealStudentName(clean) && !seen.has(clean)) {
              seen.add(clean);
              names.push(clean);
            }
          }
        });
      });
      if (names.length >= 2) return names;
    }

    // 3. 兜底扫描全表
    rows.forEach(row => {
      if (!Array.isArray(row)) return;
      row.forEach(cell => {
        const clean = normalizeCellToName(cell);
        if (isRealStudentName(clean) && !seen.has(clean)) {
          seen.add(clean);
          names.push(clean);
        }
      });
    });

    return names;
  }

  // --- 智能文本分词解析 (用于粘贴名单) ---
  function smartCleanText(text) {
    if (!text) return [];
    // 按照换行、各类逗号、顿号、分号、斜杠、竖线及空格切分
    const tokens = text
      .split(/[\r\n,，、;；/\\|\t\s]+/)
      .map(t => t.trim())
      .filter(Boolean);

    const names = [];
    const seen = new Set();

    tokens.forEach(token => {
      const n = normalizeCellToName(token);
      if (isRealStudentName(n) && !seen.has(n)) {
        seen.add(n);
        names.push(n);
      }
    });

    return names;
  }

  // --- CSV / TXT 编码自动识别 (GBK / UTF-8 无缝自适应) ---
  function readTextFileWithEncoding(file, callback) {
    const reader = new FileReader();
    reader.onload = function(e) {
      const buffer = e.target.result;
      let text = '';
      try {
        const utf8Decoder = new TextDecoder('utf-8', { fatal: true });
        text = utf8Decoder.decode(buffer);
      } catch (err) {
        try {
          const gbkDecoder = new TextDecoder('gbk');
          text = gbkDecoder.decode(buffer);
        } catch (err2) {
          text = new TextDecoder().decode(buffer);
        }
      }
      callback(text);
    };
    reader.readAsArrayBuffer(file);
  }

  // --- 文件导入读取 (Excel / CSV / TXT 100% 本地极速读取) ---
  function handleFileImport(file) {
    if (!file) return;
    const name = file.name;
    const ext = name.substring(name.lastIndexOf('.')).toLowerCase();

    if ((ext === '.xlsx' || ext === '.xls' || ext === '.csv') && typeof XLSX !== 'undefined') {
      const reader = new FileReader();
      reader.onload = function (e) {
        try {
          const workbook = XLSX.read(new Uint8Array(e.target.result), { type: 'array' });
          let bestNames = [];
          workbook.SheetNames.forEach(sheetName => {
            const sheet = workbook.Sheets[sheetName];
            if (!sheet) return;
            const json = XLSX.utils.sheet_to_json(sheet, { header: 1 });
            const parsed = parseRows(json);
            if (parsed && parsed.length > bestNames.length) {
              bestNames = parsed;
            }
          });
          if (bestNames.length > 0) {
            showImportPreview(bestNames);
            showToast(`已成功从表格解析出 ${bestNames.length} 位同学`, 'info', 2500);
          } else {
            showToast('未能在表格中识别到符合规范的学生姓名列', 'warning');
          }
        } catch (err) {
          console.error(err);
          showToast('表格文件解析异常，建议复制名单并使用【粘贴名单文本】', 'warning');
        }
      };
      reader.readAsArrayBuffer(file);
    } else {
      // CSV 或 TXT 纯文本导入，采用 GBK/UTF-8 自动识别
      readTextFileWithEncoding(file, (text) => {
        const parsed = smartCleanText(text);
        if (parsed.length > 0) {
          showImportPreview(parsed);
          showToast(`已成功从文本导入 ${parsed.length} 位同学`, 'info', 2500);
        } else {
          showToast('未能从文件中识别到有效学生姓名', 'warning');
        }
      });
    }
  }

  // --- 图像预处理增强 (温和自适应对比度，大幅提升座次表及反光照片识别率) ---
  function preprocessImageForOcr(imageSource) {
    const canvas = document.createElement('canvas');
    let width = imageSource.naturalWidth || imageSource.width || 800;
    let height = imageSource.naturalHeight || imageSource.height || 600;

    // 最佳 OCR 分辨率缩放 (长边限制在 1600~2400 像素之间)
    const maxDim = 2400;
    const minDim = 1200;
    let scale = 1;
    const currentMax = Math.max(width, height);
    if (currentMax > maxDim) {
      scale = maxDim / currentMax;
    } else if (currentMax < minDim && currentMax > 0) {
      scale = Math.min(2.0, minDim / currentMax);
    }

    canvas.width = Math.round(width * scale);
    canvas.height = Math.round(height * scale);
    const ctx = canvas.getContext('2d');
    ctx.drawImage(imageSource, 0, 0, canvas.width, canvas.height);

    try {
      const imgData = ctx.getImageData(0, 0, canvas.width, canvas.height);
      const data = imgData.data;

      // 统计灰度极值
      let minGray = 255;
      let maxGray = 0;
      const grays = new Uint8Array(data.length / 4);

      for (let i = 0; i < data.length; i += 4) {
        const g = (data[i] * 0.299 + data[i + 1] * 0.587 + data[i + 2] * 0.114) | 0;
        grays[i / 4] = g;
        if (g < minGray) minGray = g;
        if (g > maxGray) maxGray = g;
      }

      // 温和对比度动态拉伸，避免粗暴二值化产生黑斑
      const range = maxGray - minGray;
      if (range > 35) {
        for (let i = 0; i < data.length; i += 4) {
          const g = grays[i / 4];
          const stretched = Math.min(255, Math.max(0, ((g - minGray) / range) * 255));
          data[i] = stretched;
          data[i + 1] = stretched;
          data[i + 2] = stretched;
        }
        ctx.putImageData(imgData, 0, 0);
      }
    } catch (e) {
      console.warn('Canvas preprocess skipped:', e);
    }

    return canvas;
  }

  // --- OCR 花名册深度文本重构与清洗 (解决汉字间空格断字、过滤表头及杂质) ---
  function parseOcrRosterText(rawText) {
    if (!rawText) return [];

    let text = rawText
      .replace(/[\u200B-\u200D\uFEFF]/g, '')
      .replace(/[|丨!¡_—\#\$\^\~`]/g, ' ');

    const lines = text.split(/\r?\n/);
    const candidates = [];
    const seen = new Set();

    function addCandidate(name) {
      const clean = normalizeCellToName(name);
      if (isRealStudentName(clean) && !seen.has(clean)) {
        seen.add(clean);
        candidates.push(clean);
      }
    }

    lines.forEach(rawLine => {
      let line = rawLine.trim();
      if (!line) return;

      // 1. 过滤花名册总标题与纯表头行
      if (/(花名册|成绩单|座次表|座位表|学生表|考勤表|登记表|点名册)/.test(line) && line.length > 4) return;
      if (/(序号|学号|姓名|性别|职务|备注|成绩|排名|考号|考场|讲桌|讲台)/.test(line) && !/\d{2,}/.test(line)) return;

      // 2. 规范化少数民族居中点 (在标点清洗之前处理)
      line = line.replace(/([\u4e00-\u9fa5])\s*[•\.\*·・]\s*([\u4e00-\u9fa5])/g, '$1·$2');

      // 3. 剔除行首序号前缀（如 "1 "、"2. "、"3 ，"、"07、"）
      line = line.replace(/^[\d\s\.\、\，\,\。\:\：\-\—\~\*\?？\!！\'\"“”‘’了\(\)\[\]\{\}]+/, '');

      // 4. 剔除行尾的性别或多余状态词 (如 " 男 班长"、" 女 语文课代表"、" 男 无"、"男无")
      line = line.replace(/[\s\t]*(男|女|男生|女生)[\s\t]*(无|请假|缺考|班长|课代表|组长|学委|体委)?(.*)$/, '');

      // 5. 将大间距替换为制表符（应对多列并排排版）
      line = line.replace(/\s{2,}/g, '\t');
      const segs = line.split('\t');

      segs.forEach(seg => {
        // 重构被 Tesseract 误切分的单字间空格："张 三" -> "张三"
        let cleanSeg = seg.replace(/([\u4e00-\u9fa5])\s+([\u4e00-\u9fa5])/g, '$1$2');
        cleanSeg = cleanSeg.replace(/([\u4e00-\u9fa5])\s+([\u4e00-\u9fa5])/g, '$1$2');

        // 剔除前后残余符号
        cleanSeg = cleanSeg.replace(/^[^\u4e00-\u9fa5A-Za-z]+/, '').replace(/[^\u4e00-\u9fa5A-Za-z]+$/, '');
        addCandidate(cleanSeg);
      });
    });

    // 若按行解析未提取到结果，则按连续文字片段进行兜底匹配
    if (candidates.length === 0) {
      // 整体重合汉字间空格
      let mergedText = text.replace(/([\u4e00-\u9fa5])\s+([\u4e00-\u9fa5])/g, '$1$2');
      mergedText = mergedText.replace(/([\u4e00-\u9fa5])\s+([\u4e00-\u9fa5])/g, '$1$2');
      const fallbackTokens = mergedText.split(/[\r\n,，、;；/\\|\t\s]+/);
      fallbackTokens.forEach(t => addCandidate(t));
    }

    return candidates;
  }

  // --- 图片文字 OCR 解析 (支持 Windows 本地原生极速引擎 + 浏览器本地 Tesseract 双引擎) ---
  async function handleImageOcr(file) {
    if (!file) return;
    if (isOcrProcessing) {
      showToast('正在识别图片中，请稍候', 'warning');
      return;
    }

    const dropzone = document.getElementById('ocr-dropzone-area');
    const previewContainer = document.getElementById('ocr-preview-container');
    const imgPreview = document.getElementById('ocr-image-preview');
    const statusBox = document.getElementById('ocr-status-container');
    const statusText = document.getElementById('ocr-status-text');
    const statusPercent = document.getElementById('ocr-status-percent');
    const progressFill = document.getElementById('ocr-progress-fill');
    const rawContainer = document.getElementById('ocr-raw-container');
    const rawTextarea = document.getElementById('ocr-raw-textarea');

    // 显示图片预览缩略图
    const objectUrl = URL.createObjectURL(file);
    if (imgPreview) imgPreview.src = objectUrl;
    if (dropzone) dropzone.style.display = 'none';
    if (previewContainer) previewContainer.style.display = 'flex';
    if (statusBox) statusBox.style.display = 'block';
    if (statusText) statusText.textContent = '正在检测本地高精度识别引擎...';
    if (statusPercent) statusPercent.textContent = '10%';
    if (progressFill) progressFill.style.width = '10%';

    isOcrProcessing = true;

    // 引擎 1：优先尝试本地 Windows 原生神经识别服务 (端口 8989)
    try {
      const pingController = new AbortController();
      const pingTimeout = setTimeout(() => pingController.abort(), 600);
      const pingRes = await fetch('http://127.0.0.1:8989/ping', { signal: pingController.signal }).catch(() => null);
      clearTimeout(pingTimeout);

      if (pingRes && pingRes.ok) {
        if (statusText) statusText.textContent = '正在使用 Windows 原生超清引擎解析照片...';
        if (statusPercent) statusPercent.textContent = '50%';
        if (progressFill) progressFill.style.width = '50%';

        const ocrRes = await fetch('http://127.0.0.1:8989/ocr', {
          method: 'POST',
          body: file
        });
        const ocrData = await ocrRes.json();

        if (ocrData.success && ocrData.names && ocrData.names.length > 0) {
          if (statusText) statusText.textContent = `Windows 离线原生引擎识别完成！提取到 ${ocrData.names.length} 人`;
          if (statusPercent) statusPercent.textContent = '100%';
          if (progressFill) progressFill.style.width = '100%';

          if (rawTextarea) rawTextarea.value = ocrData.rawText || (ocrData.names.join(' '));
          if (rawContainer) rawContainer.style.display = 'block';

          showImportPreview(ocrData.names);
          showToast(`已通过 Windows 原生高精度引擎成功识别 ${ocrData.names.length} 位同学！`, 'success', 3500);
          isOcrProcessing = false;
          return;
        }
      }
    } catch (e) {
      console.log('Local OCR bridge not active, using in-browser engine');
    }

    // 引擎 2：浏览器内置轻量 Tesseract 引擎 (PSM 11 稀疏网格模式)
    if (typeof Tesseract === 'undefined') {
      isOcrProcessing = false;
      if (statusBox) statusBox.style.display = 'none';
      if (rawContainer) rawContainer.style.display = 'block';
      showToast('可双击目录下的【本地识图助手.bat】秒级识别座次表，或在下方文本框输入名单', 'warning', 5000);
      return;
    }

    try {
      // 1. 先将图片载入并执行温和增强预处理
      const img = new Image();
      await new Promise((resolve, reject) => {
        img.onload = resolve;
        img.onerror = reject;
        img.src = objectUrl;
      });

      if (statusText) statusText.textContent = '正在优化图片清晰度...';
      const enhancedCanvas = preprocessImageForOcr(img);

      if (statusText) statusText.textContent = '正在加载汉字识别核心...';
      if (statusPercent) statusPercent.textContent = '35%';
      if (progressFill) progressFill.style.width = '35%';

      // 2. 使用高速 1.7MB 极速模型字典并配置 PSM 11 稀疏排版扫描
      const worker = await Tesseract.createWorker('chi_sim', 1, {
        langPath: 'https://cdn.jsdelivr.net/gh/naptha/tessdata@gh-pages/4.0.0_fast',
        gzip: true,
        logger: m => {
          if (m.status === 'recognizing text') {
            const pct = 35 + Math.round((m.progress || 0) * 65);
            if (statusText) statusText.textContent = `正在逐格精准扫描文字 (${pct}%)...`;
            if (statusPercent) statusPercent.textContent = `${pct}%`;
            if (progressFill) progressFill.style.width = `${pct}%`;
          }
        }
      });

      // 关键参数：设置 PSM 11 (Sparse Text)，避免表格网格线切断文字流
      await worker.setParameters({
        tessedit_pageseg_mode: '11'
      });

      const res = await worker.recognize(enhancedCanvas);
      await worker.terminate();

      const text = res.data.text || '';

      if (statusText) statusText.textContent = '识别完成，已提取名单！';
      if (statusPercent) statusPercent.textContent = '100%';
      if (progressFill) progressFill.style.width = '100%';

      // 3. 将识别到的原始文字填充到文本框
      if (rawTextarea) rawTextarea.value = text.trim();
      if (rawContainer) rawContainer.style.display = 'block';

      // 4. 解析学生名单
      const extracted = parseOcrRosterText(text);

      setTimeout(() => {
        isOcrProcessing = false;
        if (extracted && extracted.length > 0) {
          showImportPreview(extracted);
          showToast(`已从图片中提取出 ${extracted.length} 位同学`, 'success', 3500);
        } else {
          showToast('手机拍照反光或网格线较重，推荐直接将图片拖到【本地识图助手.bat】上秒级识别', 'warning', 5500);
        }
      }, 400);

    } catch (err) {
      console.error('OCR Error:', err);
      isOcrProcessing = false;
      if (statusText) statusText.textContent = '识别遇到异常';
      if (rawContainer) rawContainer.style.display = 'block';
      showToast('图片识别遇到异常，推荐直接将图片拖到【本地识图助手.bat】上秒级识别', 'warning', 4500);
    }
  }

  // --- 导入预览台状态 ---
  let previewList = [];

  function showImportPreview(names) {
    if (!names || names.length === 0) {
      showToast('未识别到有效学生姓名', 'warning');
      return;
    }
    const seen = new Set();
    previewList = [];
    names.forEach(n => {
      if (!seen.has(n)) {
        seen.add(n);
        previewList.push({ name: n, selected: true });
      }
    });
    document.getElementById('import-preview-box').style.display = 'block';
    renderPreviewCloud();
  }

  function renderPreviewCloud() {
    const cloud = document.getElementById('preview-cloud');
    if (!cloud) return;
    const selectedCount = previewList.filter(item => item.selected).length;
    const elSelected = document.getElementById('preview-selected-count');
    const elTotal = document.getElementById('preview-total-count');
    if (elSelected) elSelected.textContent = selectedCount;
    if (elTotal) elTotal.textContent = previewList.length;

    cloud.innerHTML = previewList.map((item, idx) => `
      <div class="preview-chip ${item.selected ? 'active' : ''}" data-preview-idx="${idx}">
        <span>${item.name}</span>
        <span class="preview-chip-delete" data-delete-idx="${idx}" title="从导入列表中移除">×</span>
      </div>
    `).join('');
  }

  // ============================================================================
  // 事件委托与页面生命周期绑定
  // ============================================================================
  function bindEvents() {
    // 核心开始抽选按钮
    document.getElementById('btn-start-draw').addEventListener('click', () => {
      startQuantumDraw();
    });

    // 触屏撤回按钮
    const btnUndo = document.getElementById('btn-undo-draw');
    if (btnUndo) {
      btnUndo.addEventListener('click', (e) => {
        e.stopPropagation();
        undoLastPick();
      });
    }

    // 主题切换按钮
    const btnTheme = document.getElementById('btn-toggle-theme');
    if (btnTheme) {
      btnTheme.addEventListener('click', () => {
        toggleTheme();
      });
    }

    // 侧边栏/排行榜显隐切换 (大字模式)
    const btnShowSide = document.getElementById('btn-show-sidebar');
    const btnHideSide = document.getElementById('btn-hide-sidebar');
    if (btnShowSide) {
      btnShowSide.addEventListener('click', () => {
        hideSidebar = false;
        syncSidebarUI();
        saveState();
        showToast('已恢复双栏显示', 'info', 1500);
      });
    }
    if (btnHideSide) {
      btnHideSide.addEventListener('click', () => {
        hideSidebar = true;
        syncSidebarUI();
        saveState();
        showToast('已开启单栏大字模式', 'info', 1500);
      });
    }

    // 名单矩阵点击切换请假免抽状态
    const matrixContainer = document.getElementById('student-matrix');
    if (matrixContainer) {
      matrixContainer.addEventListener('click', (e) => {
        if (isSpinning) return;
        const cell = e.target.closest('.matrix-cell');
        if (!cell) return;
        const idx = parseInt(cell.dataset.idx, 10);
        if (isNaN(idx) || !currentStudents[idx]) return;

        currentStudents[idx].isLeave = !currentStudents[idx].isLeave;
        if (currentStudents[idx].isLeave) {
          showToast(`已将【${currentStudents[idx].name}】标记为请假免抽`, 'info', 1500);
        } else {
          showToast(`已恢复【${currentStudents[idx].name}】正常在席`, 'info', 1500);
        }
        renderStudentMatrix();
        updateDashboardStats();
        saveState();
      });
    }

    // 抽取人数配置
    document.querySelectorAll('[data-count]').forEach(btn => {
      btn.addEventListener('click', () => {
        document.querySelectorAll('[data-count]').forEach(b => b.classList.remove('active'));
        btn.classList.add('active');
        drawCount = parseInt(btn.dataset.count, 10) || 1;
        showToast(`已设置为 ${drawCount}人 模式`, 'info');
      });
    });

    // 速度参数配置
    document.querySelectorAll('[data-speed]').forEach(btn => {
      btn.addEventListener('click', () => {
        document.querySelectorAll('[data-speed]').forEach(b => b.classList.remove('active'));
        btn.classList.add('active');
        speedMode = btn.dataset.speed;
        showToast(`滚动节奏已调整为: ${btn.textContent.trim()}`, 'info', 1500);
      });
    });

    // 重复抽选规则
    const btnRep = document.getElementById('mode-repeat');
    if (btnRep) {
      btnRep.addEventListener('click', function () {
        noRepeat = false;
        this.classList.add('active');
        document.getElementById('mode-norepeat').classList.remove('active');
        saveState();
        showToast('已设置为：完全随机 (可重复)', 'info');
      });
    }

    const btnNoRep = document.getElementById('mode-norepeat');
    if (btnNoRep) {
      btnNoRep.addEventListener('click', function () {
        noRepeat = true;
        this.classList.add('active');
        document.getElementById('mode-repeat').classList.remove('active');
        saveState();
        showToast('已设置为：轮流抽查 (不重复)', 'info');
      });
    }

    // 音效开关
    document.getElementById('btn-toggle-audio').addEventListener('click', () => {
      audioEnabled = !audioEnabled;
      const icon = document.getElementById('audio-icon');
      
      if (audioEnabled) {
        icon.innerHTML = `
          <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2">
            <path d="M11 5L6 9H2v6h4l5 4V5zM15.54 8.46a5 5 0 0 1 0 7.07M19.07 4.93a10 10 0 0 1 0 14.14"/>
          </svg>
        `;
        showToast('音效已开启', 'info');
      } else {
        icon.innerHTML = `
          <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2">
            <path d="M11 5L6 9H2v6h4l5 4V5zM23 9l-6 6M17 9l6 6"/>
          </svg>
        `;
        showToast('音效已静音', 'info');
      }
    });

    // 全屏切换
    const btnFullscreen = document.getElementById('btn-toggle-fullscreen');
    if (btnFullscreen) {
      btnFullscreen.addEventListener('click', () => {
        if (!document.fullscreenElement) {
          document.documentElement.requestFullscreen().catch(err => {
            showToast('建议按 F11 开启全屏模式', 'info');
          });
        } else {
          if (document.exitFullscreen) document.exitFullscreen();
        }
      });
    }

    // 锁定防误触
    const btnLock = document.getElementById('btn-lock-roster');
    if (btnLock) {
      btnLock.addEventListener('click', () => {
        isRosterLocked = true;
        syncLockStateUI();
        saveState();
        showToast('已开启锁定模式', 'info', 2000);
      });
    }

    // 打开导入模态框
    document.getElementById('btn-open-import').addEventListener('click', () => {
      tryOpenImportModal();
    });

    // 隐蔽感应区解锁
    const secretZone = document.getElementById('secret-unlock-zone');
    let stealthHoldTimer = null;

    function doUnlockStealth() {
      if (!isRosterLocked) return;
      isRosterLocked = false;
      syncLockStateUI();
      saveState();
      showToast('已解除锁定模式', 'info', 2000);
    }

    if (secretZone) {
      secretZone.addEventListener('dblclick', (e) => {
        e.preventDefault();
        doUnlockStealth();
      });

      secretZone.addEventListener('touchstart', () => {
        if (!isRosterLocked) return;
        clearTimeout(stealthHoldTimer);
        stealthHoldTimer = setTimeout(() => doUnlockStealth(), 1500);
      }, { passive: true });

      secretZone.addEventListener('touchend', () => {
        clearTimeout(stealthHoldTimer);
      });

      secretZone.addEventListener('mousedown', () => {
        if (!isRosterLocked) return;
        clearTimeout(stealthHoldTimer);
        stealthHoldTimer = setTimeout(() => doUnlockStealth(), 1500);
      });

      window.addEventListener('mouseup', () => {
        clearTimeout(stealthHoldTimer);
      });
    }

    // 班级名称徽标点击
    const elSwitchClass = document.getElementById('btn-switch-class');
    elSwitchClass.addEventListener('click', (e) => {
      if (isRosterLocked) {
        e.preventDefault();
        e.stopPropagation();
        return;
      }
      tryOpenImportModal();
    });

    // 备用快捷键 Ctrl+L 或 F2 切换锁定
    document.addEventListener('keydown', (e) => {
      if ((e.ctrlKey && (e.key === 'l' || e.key === 'L')) || e.key === 'F2') {
        e.preventDefault();
        isRosterLocked = !isRosterLocked;
        syncLockStateUI();
        saveState();
        showToast(isRosterLocked ? '已开启锁定模式' : '已解除锁定模式', 'info', 1500);
      }
    });

    // 设置弹窗
    document.getElementById('btn-open-settings').addEventListener('click', () => {
      document.getElementById('modal-settings').classList.add('active');
    });

    document.querySelectorAll('[data-close]').forEach(btn => {
      btn.addEventListener('click', () => {
        document.getElementById(btn.dataset.close).classList.remove('active');
      });
    });

    document.querySelectorAll('.modal-backdrop').forEach(modal => {
      modal.addEventListener('click', (e) => {
        if (e.target === modal) {
          modal.classList.remove('active');
        }
      });
    });

    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') {
        document.querySelectorAll('.modal-backdrop.active').forEach(m => m.classList.remove('active'));
      }
    });

    // 导入模式页签切换 (3个Tab)
    document.querySelectorAll('[data-import-tab]').forEach(tab => {
      tab.addEventListener('click', () => {
        const mode = tab.dataset.importTab;
        document.querySelectorAll('[data-import-tab]').forEach(t => {
          t.classList.toggle('btn-primary', t === tab);
          t.classList.toggle('btn-glass', t !== tab);
        });
        document.getElementById('import-panel-file').classList.toggle('hidden', mode !== 'file');
        document.getElementById('import-panel-paste').classList.toggle('hidden', mode !== 'paste');
        document.getElementById('import-panel-ocr').classList.toggle('hidden', mode !== 'ocr');
      });
    });

    // 清空名单
    const btnClearRoster = document.getElementById('btn-clear-roster');
    if (btnClearRoster) {
      btnClearRoster.addEventListener('click', (e) => {
        e.preventDefault();
        e.stopPropagation();
        if (!confirm('确定要清空当前的班级名单吗？')) return;
        initEmptyState();
        document.getElementById('modal-import').classList.remove('active');
        showToast('已清空当前名单', 'info');
      });
    }

    // 文件导入
    const dropzone = document.getElementById('dropzone-area');
    const fileInput = document.getElementById('file-input');
    dropzone.addEventListener('click', () => fileInput.click());
    dropzone.addEventListener('dragover', (e) => {
      e.preventDefault();
      dropzone.style.borderColor = 'var(--accent-primary)';
    });
    dropzone.addEventListener('dragleave', () => {
      dropzone.style.borderColor = '';
    });
    dropzone.addEventListener('drop', (e) => {
      e.preventDefault();
      dropzone.style.borderColor = '';
      if (e.dataTransfer.files[0]) handleFileImport(e.dataTransfer.files[0]);
    });
    fileInput.addEventListener('change', (e) => {
      if (e.target.files[0]) handleFileImport(e.target.files[0]);
    });

    // 粘贴名单解析
    document.getElementById('btn-parse-paste').addEventListener('click', () => {
      const parsed = smartCleanText(document.getElementById('paste-textarea').value);
      showImportPreview(parsed);
    });

    // 图片 OCR 导入
    const ocrDropzone = document.getElementById('ocr-dropzone-area');
    const ocrFileInput = document.getElementById('file-input-ocr');
    if (ocrDropzone && ocrFileInput) {
      ocrDropzone.addEventListener('click', () => ocrFileInput.click());
      ocrDropzone.addEventListener('dragover', (e) => {
        e.preventDefault();
        ocrDropzone.style.borderColor = 'var(--accent-primary)';
      });
      ocrDropzone.addEventListener('dragleave', () => {
        ocrDropzone.style.borderColor = '';
      });
      ocrDropzone.addEventListener('drop', (e) => {
        e.preventDefault();
        ocrDropzone.style.borderColor = '';
        if (e.dataTransfer.files[0]) handleImageOcr(e.dataTransfer.files[0]);
      });
      ocrFileInput.addEventListener('change', (e) => {
        if (e.target.files[0]) handleImageOcr(e.target.files[0]);
      });
    }

    // 更换图片按钮
    const btnOcrReupload = document.getElementById('btn-ocr-reupload');
    if (btnOcrReupload && ocrFileInput) {
      btnOcrReupload.addEventListener('click', () => {
        ocrFileInput.click();
      });
    }

    // 重新从 OCR 原始文本框解析
    const btnReparseOcr = document.getElementById('btn-reparse-ocr');
    if (btnReparseOcr) {
      btnReparseOcr.addEventListener('click', () => {
        const rawEl = document.getElementById('ocr-raw-textarea');
        if (!rawEl) return;
        const text = rawEl.value.trim();
        if (!text) {
          showToast('请先输入或粘贴花名册文字', 'warning');
          return;
        }
        const parsed = parseOcrRosterText(text);
        if (parsed && parsed.length > 0) {
          showImportPreview(parsed);
          showToast(`已重新提取出 ${parsed.length} 位同学`, 'success', 2500);
        } else {
          showToast('未能从文本中提取到有效学生姓名，请核对文字', 'warning', 3000);
        }
      });
    }

    // 监听剪贴板图片粘贴 (Ctrl + V 直接识别花名册截图)
    window.addEventListener('paste', (e) => {
      const modalImport = document.getElementById('modal-import');
      if (!modalImport || !modalImport.classList.contains('active')) return;
      const items = e.clipboardData && e.clipboardData.items;
      if (!items) return;
      for (let i = 0; i < items.length; i++) {
        if (items[i].type.indexOf('image') !== -1) {
          const file = items[i].getAsFile();
          if (file) {
            const ocrTab = document.querySelector('[data-import-tab="ocr"]');
            if (ocrTab) ocrTab.click();
            handleImageOcr(file);
            e.preventDefault();
            break;
          }
        }
      }
    });

    // 预览台交互事件
    const previewCloud = document.getElementById('preview-cloud');
    if (previewCloud) {
      previewCloud.addEventListener('click', (e) => {
        const delBtn = e.target.closest('[data-delete-idx]');
        if (delBtn) {
          e.stopPropagation();
          const idx = parseInt(delBtn.dataset.deleteIdx, 10);
          previewList.splice(idx, 1);
          renderPreviewCloud();
          return;
        }
        const chip = e.target.closest('[data-preview-idx]');
        if (chip) {
          const idx = parseInt(chip.dataset.previewIdx, 10);
          if (previewList[idx]) {
            previewList[idx].selected = !previewList[idx].selected;
            renderPreviewCloud();
          }
        }
      });
    }

    const btnSelectAll = document.getElementById('btn-preview-select-all');
    if (btnSelectAll) {
      btnSelectAll.addEventListener('click', () => {
        previewList.forEach(item => item.selected = true);
        renderPreviewCloud();
      });
    }

    const btnInvert = document.getElementById('btn-preview-invert');
    if (btnInvert) {
      btnInvert.addEventListener('click', () => {
        previewList.forEach(item => item.selected = !item.selected);
        renderPreviewCloud();
      });
    }

    const inputAddCustom = document.getElementById('custom-add-name-input');
    const btnAddCustom = document.getElementById('btn-custom-add-name');
    function handleCustomAddName() {
      if (!inputAddCustom) return;
      const raw = inputAddCustom.value.trim();
      const n = normalizeCellToName(raw);
      if (!n || n.length < 2) {
        showToast('请输入有效学生姓名', 'warning');
        return;
      }
      if (previewList.some(item => item.name === n)) {
        showToast(`该同学「${n}」已在名单中`, 'info');
        inputAddCustom.value = '';
        return;
      }
      previewList.unshift({ name: n, selected: true });
      inputAddCustom.value = '';
      renderPreviewCloud();
      showToast(`已添加同学「${n}」`, 'info', 1500);
    }

    if (btnAddCustom) btnAddCustom.addEventListener('click', handleCustomAddName);
    if (inputAddCustom) {
      inputAddCustom.addEventListener('keydown', (e) => {
        if (e.key === 'Enter') {
          e.preventDefault();
          handleCustomAddName();
        }
      });
    }

    // --- 导出当前班级专属独立 HTML 网页 ---
    function exportCurrentClassAsHtml(overrideStudents, overrideClassName) {
      const studentsToExport = overrideStudents || currentStudents;
      const className = overrideClassName || (document.getElementById('current-class-name').textContent.trim() || '班级');

      if (!studentsToExport || studentsToExport.length === 0) {
        showToast('当前名单为空，请先录入学生名单后再导出', 'warning');
        return;
      }

      const studentData = studentsToExport.map(s => ({
        name: s.name,
        pickCount: 0,
        isLeave: false
      }));

      // 构建自注入种子数据脚本
      const seedScript = `
<script id="embedded-class-data">
  window.__INITIAL_CLASS_DATA__ = {
    students: ${JSON.stringify(studentData)},
    history: [],
    noRepeat: false,
    isRosterLocked: false,
    hideSidebar: false,
    className: ${JSON.stringify(className)},
    theme: ${JSON.stringify(currentTheme)}
  };
  try {
    localStorage.setItem('CLASS_RANDOM_PICKER_DASHBOARD_V2', JSON.stringify(window.__INITIAL_CLASS_DATA__));
    localStorage.setItem('CLASS_RANDOM_PICKER_THEME', ${JSON.stringify(currentTheme)});
  } catch(e) {}
<\/script>`;

      let htmlDoc = '<!DOCTYPE html>\n' + document.documentElement.outerHTML;

      // 清除旧的注入种子
      htmlDoc = htmlDoc.replace(/<script id="embedded-class-data">[\s\S]*?<\/script>/g, '');

      // 确保 html 包含当前主题
      htmlDoc = htmlDoc.replace(/<html([^>]*)>/, `<html$1 data-theme="${currentTheme}">`);

      // 注入新班级种子数据
      if (htmlDoc.includes('</head>')) {
        htmlDoc = htmlDoc.replace('</head>', seedScript + '\n</head>');
      } else {
        htmlDoc = seedScript + '\n' + htmlDoc;
      }

      // 清除弹窗激活状态及临时吐司
      htmlDoc = htmlDoc.replace(/class="modal-backdrop active"/g, 'class="modal-backdrop"');
      htmlDoc = htmlDoc.replace(/<div class="toast[\s\S]*?<\/div>/g, '');

      const blob = new Blob([htmlDoc], { type: 'text/html;charset=utf-8' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `${className}-点名.html`;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      URL.revokeObjectURL(url);

      showToast(`已成功导出独立文件：【${className}-点名.html】`, 'info', 3500);
    }

    // 顶部导航栏导出按钮
    const btnExportNav = document.getElementById('btn-export-standalone');
    if (btnExportNav) {
      btnExportNav.addEventListener('click', () => {
        exportCurrentClassAsHtml();
      });
    }

    // 弹窗内快捷导出独立网页按钮
    const btnExportModal = document.getElementById('btn-export-from-modal');
    if (btnExportModal) {
      btnExportModal.addEventListener('click', () => {
        const selectedItems = previewList.filter(item => item.selected);
        const className = document.getElementById('new-class-name').value.trim() || '新授课班级';
        if (selectedItems.length === 0 && (!currentStudents || currentStudents.length === 0)) {
          showToast('请先选择或录入要导出的学生名单', 'warning');
          return;
        }
        const exportList = selectedItems.length > 0 
          ? selectedItems.map(item => ({ name: item.name, pickCount: 0 }))
          : currentStudents;
        exportCurrentClassAsHtml(exportList, className);
      });
    }

    // 保存选中录入的名册
    document.getElementById('btn-save-import').addEventListener('click', () => {
      const selectedItems = previewList.filter(item => item.selected);
      if (selectedItems.length === 0) {
        showToast('请至少勾选一位要录入的同学', 'warning');
        return;
      }
      const className = document.getElementById('new-class-name').value.trim() || '新授课班级';
      currentStudents = selectedItems.map(item => ({ name: item.name, pickCount: 0, isLeave: false }));
      document.getElementById('current-class-name').textContent = className;
      document.getElementById('hero-name-text').textContent = '准备就绪 · 点击点名';
      renderStudentMatrix();
      updateDashboardStats();
      syncLockStateUI();
      saveState();
      document.getElementById('modal-import').classList.remove('active');
      showToast(`已成功导入《${className}》共 ${currentStudents.length} 位同学`, 'info', 3000);
    });

    // 重置本次记录
    document.getElementById('btn-reset-pool').addEventListener('click', () => {
      if (!confirm('确定要重置本次的所有点名记录吗？（学生名单与请假状态将保持保留）')) return;
      currentStudents.forEach(s => s.pickCount = 0);
      pickHistory = [];
      lastPickedNames = [];
      syncUndoButtonUI();
      renderStudentMatrix();
      updateDashboardStats();
      saveState();
      showToast('已重置本次点名记录', 'info');
    });

    // 翻页笔及键盘按键监听
    window.addEventListener('keydown', (e) => {
      if (['INPUT', 'TEXTAREA'].includes(document.activeElement.tagName)) return;
      const code = e.keyCode || e.which;

      // 翻页笔下翻页 / 空格 / 回车 -> 开始点名
      if (code === 32 || code === 34 || code === 40 || code === 13) {
        e.preventDefault();
        startQuantumDraw();
      }
      // 翻页笔上翻页 / 上方向键 -> 撤销上一次点名
      if (code === 33 || code === 38) {
        e.preventDefault();
        undoLastPick();
      }
    });


  }

  function startEngine() {
    loadState();
    bindEvents();
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', startEngine);
  } else {
    startEngine();
  }
})();
