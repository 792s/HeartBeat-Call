/**
 * ============================================================================
 * 课堂互动空间 Pro - 前端交互引擎 (app.js)
 * Designed & Created by shen
 * ============================================================================
 */

(function () {
  'use strict';

  console.log(
    '%c [System Boot] %c Kernel: Shen-Engine v2.6 | Audio: WebAudio | Render: GSAP Core ',
    'background:#0f172a;color:#06b6d4;font-weight:bold;padding:3px 6px;border-radius:3px 0 0 3px;',
    'background:#1e293b;color:#94a3b8;padding:3px 8px;border-radius:0 3px 3px 0;'
  );

  // --- 速度控制曲线配置 ---
  const SPEED_PRESETS = {
    slow:   { totalSteps: 32, baseInterval: 120, decelStep: 22 },
    normal: { totalSteps: 26, baseInterval: 75,  decelStep: 18 },
    fast:   { totalSteps: 20, baseInterval: 45,  decelStep: 14 }
  };

  let currentStudents = []; // 当前名单列表 { name, pickCount, isLeave }
  let pickHistory = [];     // 历史提问流水 [{ name, time }]
  let isSpinning = false;
  let audioEnabled = true;
  let speedMode = 'normal';
  let noRepeat = false;     // 是否开启不重复提问
  let isRosterLocked = false; // 是否开启隐形纯净授课锁定模式
  let drawCount = 1;        // 提问人数 (1人/2人/4人)
  let lastPickedNames = []; // 供撤销所用
  let hideSidebar = false;  // 是否隐藏右侧排行榜（大字模式）

  let audioCtx = null;

  // --- Web Audio 声音合成器 ---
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

  // --- 吐司系统 ---
  function showToast(message, type = 'info', duration = 3000) {
    const container = document.getElementById('toast-container');
    const toast = document.createElement('div');
    toast.className = `toast ${type}`;
    toast.innerHTML = `<span>${message}</span>`;
    container.appendChild(toast);
    setTimeout(() => {
      toast.style.opacity = '0';
      toast.style.transform = 'translateX(30px)';
      toast.style.transition = 'all 0.25s ease';
      setTimeout(() => toast.remove(), 250);
    }, duration);
  }

  // --- 本地持久化 ---
  const STORAGE_KEY = 'CLASS_RANDOM_PICKER_DASHBOARD_V2';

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
      btnUndo.title = `撤销对【${lastPickedNames.join('、')}】的本次抽取`;
    } else {
      btnUndo.classList.remove('active-ready');
      btnUndo.title = '当前无点名记录可撤销';
    }
  }

  function loadState() {
    try {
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
          if (data.className) {
            document.getElementById('current-class-name').textContent = data.className;
          }
          document.getElementById('hero-name-text').textContent = '准备就绪 · 点击开始';
          syncNoRepeatUI();
          syncLockStateUI();
          syncSidebarUI();
          syncUndoButtonUI();
          renderStudentMatrix();
          updateDashboardStats();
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
    document.getElementById('current-class-name').textContent = '未导入名单';
    document.getElementById('hero-name-text').textContent = '请点击导入班级名单';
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
      showToast('当前处于纯净授课防篡改模式，名单修改已被隐藏锁定', 'warning');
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
          <svg viewBox="0 0 24 24" width="32" height="32" fill="none" stroke="currentColor" stroke-width="1.5">
            <path d="M12 5v14M5 12h14"/>
          </svg>
          <span>暂无学生名单，点击此处或顶部一键导入</span>
        </div>
      `;
      // 绑定点击事件触发导入
      document.getElementById('btn-trigger-import-empty').addEventListener('click', () => {
        tryOpenImportModal();
      });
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
    document.getElementById('grid-coverage-text').textContent = `已抽 ${coverage}%`;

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

    // 统计提问之王 (仅统计在席同学)
    let maxS = null;
    activeStudents.forEach(s => {
      if (s.pickCount > 0) {
        if (!maxS || s.pickCount > maxS.pickCount) maxS = s;
      }
    });
    document.getElementById('stat-max-student').textContent = maxS ? `${maxS.name} (${maxS.pickCount}次)` : '-';

    // 渲染 Top 5 排行榜常驻卡片
    const sorted = activeStudents.slice().sort((a, b) => (b.pickCount || 0) - (a.pickCount || 0)).slice(0, 5);
    const topContainer = document.getElementById('top-list-container');
    const maxCount = sorted[0] && sorted[0].pickCount > 0 ? sorted[0].pickCount : 1;

    if (sorted.length === 0 || sorted[0].pickCount === 0) {
      topContainer.innerHTML = `<div class="empty-state-text">暂无排行数据</div>`;
    } else {
      topContainer.innerHTML = sorted.map((s, i) => `
        <div class="top-row-item">
          <span class="rank-num">#${i + 1}</span>
          <span class="student-name">${s.name}</span>
          <span class="pick-count">${s.pickCount}次</span>
          <div class="bar-track">
            <div class="bar-fill" style="width: ${((s.pickCount || 0) / maxCount) * 100}%;"></div>
          </div>
        </div>
      `).join('');
    }

    // 渲染提问日志常驻栏
    const logContainer = document.getElementById('history-log-container');
    const recent = pickHistory.slice(-15).reverse(); // 显示最近15次记录

    if (recent.length === 0) {
      logContainer.innerHTML = `<div class="empty-state-text">等待互动开始...</div>`;
    } else {
      logContainer.innerHTML = recent.map((h, idx) => `
        <div class="log-row-item">
          <span>#${pickHistory.length - idx} 选中: <strong class="log-student">${h.name}</strong></span>
          <span class="log-time">${h.time}</span>
        </div>
      `).join('');
    }

    if (typeof gsap !== 'undefined') {
      gsap.fromTo('.stat-val', { scale: 1.15 }, { scale: 1, duration: 0.2, ease: 'power1.out' });
    }
  }

  // ============================================================================
  // 核心全自动物理减速提问算法 ("我就想要随机的，而不是暂停的")
  // ============================================================================
  function startQuantumDraw() {
    if (isSpinning) return;
    if (currentStudents.length === 0) {
      showToast('请先导入班级学生名单！', 'warning');
      tryOpenImportModal();
      return;
    }

    // 筛选在席学生候选池
    const activeIndices = currentStudents.map((s, i) => (!s.isLeave ? i : -1)).filter(i => i !== -1);
    if (activeIndices.length === 0) {
      showToast('⚠️ 当前无在席学生（所有人都已被标记为请假）！', 'warning');
      return;
    }

    initAudio();

    // 抽取池构建 (严格跳过请假人员)
    let eligibleIndices = [];
    if (noRepeat) {
      currentStudents.forEach((s, idx) => {
        if (!s.isLeave && s.pickCount === 0) eligibleIndices.push(idx);
      });
      if (eligibleIndices.length === 0) {
        showToast('所有在席同学已完成一轮，已自动开启新一轮！', 'info');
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
      <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2.5" class="btn-svg-icon spin-icon">
        <circle cx="12" cy="12" r="10"/><path d="M12 6v6l4 2"/>
      </svg>
      <span>正在随机选择中...</span>
    `;

    const pill = document.getElementById('stage-status-pill');
    pill.innerHTML = `
      <svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" stroke-width="2.5" class="btn-svg-icon spin-icon" style="margin-right:4px;">
        <circle cx="12" cy="12" r="10"/><path d="M12 6v6l4 2"/>
      </svg>
      <span>正在随机选择...</span>
    `;

    const elDisplayBox = document.getElementById('name-display-box');

    // 提前在后台算出本次中签结果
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

    // 清空上次扫描高亮
    document.querySelectorAll('.matrix-cell.active-scan').forEach(c => c.classList.remove('active-scan'));

    function drawTick() {
      elapsed += 16;
      let interval = config.baseInterval;

      // 物理非线性指数阻尼减速
      if (step >= config.decelStep) {
        const decelRatio = (step - config.decelStep) / (config.totalSteps - config.decelStep);
        interval = config.baseInterval + decelRatio * decelRatio * 350;
      }

      if (elapsed - lastTick >= interval) {
        lastTick = elapsed;

        // 随机切换显示人名 (严格在在席池中切换)
        let scanIdx;
        if (step >= config.totalSteps - 3 && winners.length === 1) {
          scanIdx = winners[0];
        } else {
          scanIdx = eligibleIndices[Math.floor(Math.random() * eligibleIndices.length)];
        }

        if (drawCount === 1) {
          elDisplayBox.innerHTML = `<div class="hero-name-text spinning" id="hero-name-text">${currentStudents[scanIdx].name}</div>`;
        } else {
          // 多选跳动
          const temps = [];
          for (let k = 0; k < drawCount; k++) {
            temps.push(currentStudents[eligibleIndices[Math.floor(Math.random() * eligibleIndices.length)]].name);
          }
          elDisplayBox.innerHTML = `
            <div class="multi-names-container">
              ${temps.map(n => `<div class="multi-name-box">${n}</div>`).join('')}
            </div>
          `;
        }

        playTick();

        // 矩阵高亮激光雷达跟踪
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

  // --- 自动定格与巅峰庆祝动效 ---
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
      elDisplayBox.innerHTML = `<div class="hero-name-text winner" id="hero-name-text">${winnerName}</div>`;
      pill.innerHTML = `
        <svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="var(--win-color)" stroke-width="2.5" class="btn-svg-icon" style="margin-right:4px;">
          <path d="M22 11.08V12a10 10 0 1 1-5.93-9.14"/><polyline points="22 4 12 14.01 9 11.01"/>
        </svg>
        <span>已被选中 · 累计记录 ${count} 次</span>
      `;
    } else {
      elDisplayBox.innerHTML = `
        <div class="multi-names-container">
          ${winnerIndices.map(idx => `<div class="multi-name-box" style="border-color:var(--win-color); background:rgba(16,185,129,0.15);">${currentStudents[idx].name}</div>`).join('')}
        </div>
      `;
      pill.innerHTML = `
        <svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="var(--win-color)" stroke-width="2.5" class="btn-svg-icon" style="margin-right:4px;">
          <path d="M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/>
        </svg>
        <span>已锁定小组</span>
      `;
    }

    // 矩阵高光格定格
    document.querySelectorAll('.matrix-cell.active-scan').forEach(c => c.classList.remove('active-scan'));
    winnerIndices.forEach(idx => {
      const cell = document.getElementById(`matrix-cell-${idx}`);
      if (cell) {
        cell.classList.add('picked', 'active-scan');
        if (typeof gsap !== 'undefined') {
          gsap.fromTo(cell, { scale: 1.3 }, { scale: 1, duration: 0.45, ease: 'back.out(2)' });
        }
      }
    });

    playWinSound();
    launchConfetti();

    // 教室后排高可见度高光震动聚焦特效
    const heroCard = document.getElementById('hero-card');
    const heroText = document.getElementById('hero-name-text');
    if (typeof gsap !== 'undefined') {
      gsap.fromTo(heroCard, 
        { boxShadow: '0 0 45px rgba(6, 182, 212, 0.95)', borderColor: 'rgba(6, 182, 212, 0.9)' }, 
        { boxShadow: '0 8px 32px rgba(0, 0, 0, 0.45)', borderColor: 'rgba(255, 255, 255, 0.1)', duration: 1.8, ease: 'power2.out' }
      );
      gsap.fromTo(heroText, 
        { scale: 1.15, textShadow: '0 0 25px rgba(6, 182, 212, 0.95)' }, 
        { scale: 1, textShadow: '0 0 0px rgba(0,0,0,0)', duration: 0.8, ease: 'back.out(1.7)' }
      );
    }

    renderStudentMatrix();
    updateDashboardStats();
    saveState();

    const btnStart = document.getElementById('btn-start-draw');
    btnStart.disabled = false;
    btnStart.innerHTML = `
      <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2.5" class="btn-svg-icon">
        <polygon points="5 3 19 12 5 21 5 3"/>
      </svg>
      <span>开始选择</span>
    `;
    isSpinning = false;
    syncUndoButtonUI();
  }

  // --- 一键撤销上次点名 ---
  function undoLastPick() {
    if (isSpinning || lastPickedNames.length === 0) {
      showToast('⚠️ 当前无最近记录供撤销', 'warning');
      return;
    }
    lastPickedNames.forEach(name => {
      const s = currentStudents.find(item => item.name === name);
      if (s && s.pickCount > 0) s.pickCount--;
      
      // 在历史记录中剔除对应的这一笔
      const hIdx = pickHistory.map(h => h.name).lastIndexOf(name);
      if (hIdx !== -1) {
        pickHistory.splice(hIdx, 1);
      }
    });

    const undoneNames = lastPickedNames.join('、');
    showToast(`↩️ 已撤销对【${undoneNames}】的记录，统计已回滚`, 'success');
    lastPickedNames = [];
    syncUndoButtonUI();
    renderStudentMatrix();
    updateDashboardStats();
    saveState();
  }

  // --- 礼花粒子效果 ---
  function launchConfetti() {
    const canvas = document.getElementById('confetti-canvas');
    const ctx = canvas.getContext('2d');
    canvas.width = window.innerWidth;
    canvas.height = window.innerHeight;

    const particles = [];
    const colors = ['#06b6d4', '#3b82f6', '#10b981', '#f59e0b', '#ec4899', '#ffffff'];

    for (let i = 0; i < 90; i++) {
      particles.push({
        x: canvas.width / 2,
        y: canvas.height / 2,
        vx: (Math.random() - 0.5) * 20,
        vy: (Math.random() - 0.75) * 18,
        size: Math.random() * 8 + 4,
        color: colors[Math.floor(Math.random() * colors.length)],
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
        p.vy += 0.45; // 重力
        p.rotation += p.vRot;
        p.alpha -= 0.015;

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

  // --- 一键导入数据读取与正则智能清洗 ---
  function handleFileImport(file) {
    if (!file) return;
    const name = file.name;
    const ext = name.substring(name.lastIndexOf('.')).toLowerCase();

    if ((ext === '.xlsx' || ext === '.xls') && typeof XLSX !== 'undefined') {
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
          showImportPreview(bestNames);
        } catch (err) {
          showToast('Excel 表格读取失败，请检查格式', 'warning');
        }
      };
      reader.readAsArrayBuffer(file);
    } else {
      const reader = new FileReader();
      reader.onload = function (e) {
        const parsed = smartCleanText(e.target.result);
        showImportPreview(parsed);
      };
      reader.readAsText(file, 'UTF-8');
    }
  }

  // 借鉴开源表格识别标准：深度清洗单元格（去除中间空格、序号前缀、备注后缀）
  function normalizeCellToName(cell) {
    if (cell === null || cell === undefined) return '';
    let s = String(cell).trim();
    // 1. 去除全半角空格及不可见字符 ("张  三" -> "张三")
    s = s.replace(/[\s\u3000\u00A0]+/g, '');
    // 2. 去除开头的数字编号及分隔符 ("1.张三", "01张三", "1、张三", "(1)张三" -> "张三")
    s = s.replace(/^[\d\+\-\.\、\)\）\]\】\:\：\_]+/, '');
    // 3. 去除尾部的括号备注 ("张三(组长)" -> "张三")
    s = s.replace(/[\(\（\[\【].*?[\)\）\]\】]$/, '');
    return s.trim();
  }

  const NON_STUDENT_LABELS = new Set([
    '姓名', '学生姓名', '考生姓名', '学生', '名字', '姓名学号', '学号', '序号', '考号',
    '最高分', '最低分', '平均分', '平均总分', '最高总分', '最低总分', '总计', '合计', '小计',
    '及格率', '优秀率', '及格人数', '优秀人数', '中位数', '标准差', '方差', '满分', '赋分',
    '成绩', '总分', '总成绩', '排名', '班级排名', '年级排名', '名次', '对比', '进退步',
    '语文', '数学', '英语', '物理', '化学', '生物', '政治', '历史', '地理', '体育', '综合',
    '男', '女', '性别', '备注', '说明', '缺考', '请假', '未考'
  ]);

  function isRealStudentName(raw) {
    const s = normalizeCellToName(raw);
    if (!s || s.length < 2 || s.length > 5) return false;
    if (NON_STUDENT_LABELS.has(s)) return false;
    if (/(最高分|最低分|平均分|及格|优秀|总分|赋分|分析|报告|统计)/.test(s)) return false;
    return /^[\u4e00-\u9fa5]{2,5}(·[\u4e00-\u9fa5]{2,5})?$/.test(s);
  }

  function parseRows(rows) {
    if (!rows || rows.length === 0) return [];
    const seen = new Set();
    const names = [];

    const maxCols = rows.reduce((max, r) => Array.isArray(r) ? Math.max(max, r.length) : max, 0);
    const colScores = new Array(maxCols).fill(0);

    rows.forEach(row => {
      if (!Array.isArray(row)) return;
      row.forEach((cell, c) => {
        if (isRealStudentName(cell)) {
          colScores[c]++;
        }
      });
    });

    let bestCol = -1;
    let maxScore = 0;
    colScores.forEach((score, c) => {
      if (score > maxScore) {
        maxScore = score;
        bestCol = c;
      }
    });

    const validCols = new Set();
    colScores.forEach((score, c) => {
      if (score >= 2 || (c === bestCol && score >= 1)) {
        validCols.add(c);
      }
    });

    if (validCols.size > 0) {
      rows.forEach(row => {
        if (!Array.isArray(row)) return;
        row.forEach((cell, c) => {
          if (validCols.has(c)) {
            const clean = normalizeCellToName(cell);
            if (isRealStudentName(clean) && !seen.has(clean)) {
              seen.add(clean);
              names.push(clean);
            }
          }
        });
      });
      return names;
    }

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

  function smartCleanText(text) {
    if (!text) return [];
    const lines = text.split(/\r?\n/);
    const names = [];
    const seen = new Set();

    lines.forEach(line => {
      let cleaned = line.trim();
      if (!cleaned) return;
      cleaned.split(/[,，\t\s]+/).forEach(token => {
        const n = normalizeCellToName(token);
        if (isRealStudentName(n) && !seen.has(n)) {
          seen.add(n);
          names.push(n);
        }
      });
    });
    return names;
  }

  let previewList = [];

  function showImportPreview(names) {
    if (!names || names.length === 0) {
      showToast('未识别到有效学生姓名', 'warning');
      return;
    }
    // 去重保存为带有选中状态的列表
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
      <span class="preview-chip ${item.selected ? 'active' : 'inactive'}" data-preview-idx="${idx}" title="点击切换是否勾选导入">
        <span>${item.selected ? '✓' : '○'} ${item.name}</span>
        <span class="preview-chip-delete" data-delete-idx="${idx}" title="从识别结果中彻底剔除">×</span>
      </span>
    `).join('');
  }

  // --- 事件监听注册与硬件控制映射 ---
  function bindEvents() {
    // 提问触发
    document.getElementById('btn-start-draw').addEventListener('click', startQuantumDraw);
    document.getElementById('hero-card').addEventListener('click', startQuantumDraw);

    // 触屏专属一键撤销
    const btnUndoDraw = document.getElementById('btn-undo-draw');
    if (btnUndoDraw) {
      btnUndoDraw.addEventListener('click', (e) => {
        e.stopPropagation();
        undoLastPick();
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
        showToast('已恢复右侧排行榜与动态', 'info', 1500);
      });
    }
    if (btnHideSide) {
      btnHideSide.addEventListener('click', () => {
        hideSidebar = true;
        syncSidebarUI();
        saveState();
        showToast('已开启大字主屏模式（已隐藏侧栏）', 'info', 1500);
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
          showToast(`已恢复【${currentStudents[idx].name}】正常在席`, 'success', 1500);
        }
        renderStudentMatrix();
        updateDashboardStats();
        saveState();
      });
    }

    // 提问人数
    document.querySelectorAll('[data-count]').forEach(btn => {
      btn.addEventListener('click', () => {
        document.querySelectorAll('[data-count]').forEach(b => b.classList.remove('active'));
        btn.classList.add('active');
        drawCount = parseInt(btn.dataset.count, 10) || 1;
        showToast(`选择人数已设置为: ${drawCount}人模式`, 'info');
      });
    });

    // 速度参数
    document.querySelectorAll('[data-speed]').forEach(btn => {
      btn.addEventListener('click', () => {
        document.querySelectorAll('[data-speed]').forEach(b => b.classList.remove('active'));
        btn.classList.add('active');
        speedMode = btn.dataset.speed;
        showToast(`速度调整为: ${btn.textContent.trim()}`, 'info', 1500);
      });
    });

    // 重复开关
    document.getElementById('mode-repeat').addEventListener('click', function () {
      noRepeat = false;
      this.classList.add('active');
      document.getElementById('mode-norepeat').classList.remove('active');
      saveState();
      showToast('模式: 允许重复抽选', 'info');
    });

    document.getElementById('mode-norepeat').addEventListener('click', function () {
      noRepeat = true;
      this.classList.add('active');
      document.getElementById('mode-repeat').classList.remove('active');
      saveState();
      showToast('模式: 不重复直至全员轮空', 'info');
    });

    // 音效开关
    document.getElementById('btn-toggle-audio').addEventListener('click', () => {
      audioEnabled = !audioEnabled;
      const icon = document.getElementById('audio-icon');
      const label = document.getElementById('audio-label');
      
      if (audioEnabled) {
        icon.innerHTML = `
          <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2">
            <path d="M11 5L6 9H2v6h4l5 4V5zM15.54 8.46a5 5 0 0 1 0 7.07M19.07 4.93a10 10 0 0 1 0 14.14"/>
          </svg>
        `;
        if (label) label.textContent = '声效开启';
        showToast('音效已开启', 'info');
      } else {
        icon.innerHTML = `
          <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2">
            <path d="M11 5L6 9H2v6h4l5 4V5zM23 9l-6 6M17 9l6 6"/>
          </svg>
        `;
        if (label) label.textContent = '静音';
        showToast('音效已静音', 'info');
      }
    });

    // 全屏切换
    const btnFullscreen = document.getElementById('btn-toggle-fullscreen');
    if (btnFullscreen) {
      btnFullscreen.addEventListener('click', () => {
        if (!document.fullscreenElement) {
          document.documentElement.requestFullscreen().catch(err => {
            showToast('建议按 F11 开启全屏沉浸模式', 'info');
          });
        } else {
          if (document.exitFullscreen) document.exitFullscreen();
        }
      });
    }

    // 隐式防篡改锁定按钮
    const btnLock = document.getElementById('btn-lock-roster');
    if (btnLock) {
      btnLock.addEventListener('click', () => {
        isRosterLocked = true;
        syncLockStateUI();
        saveState();
        showToast('已开启纯净授课模式', 'info', 2000);
      });
    }

    // 一键导入弹出 (走防锁判断)
    document.getElementById('btn-open-import').addEventListener('click', () => {
      tryOpenImportModal();
    });

    const secretZone = document.getElementById('secret-unlock-zone');
    let stealthHoldTimer = null;

    function doUnlockStealth() {
      if (!isRosterLocked) return;
      isRosterLocked = false;
      syncLockStateUI();
      saveState();
      showToast('已解开保护模式', 'success', 2000);
    }

    if (secretZone) {
      secretZone.addEventListener('dblclick', (e) => {
        e.preventDefault();
        doUnlockStealth();
      });

      secretZone.addEventListener('touchstart', () => {
        if (!isRosterLocked) return;
        clearTimeout(stealthHoldTimer);
        stealthHoldTimer = setTimeout(() => {
          doUnlockStealth();
        }, 1500);
      }, { passive: true });

      secretZone.addEventListener('touchend', () => {
        clearTimeout(stealthHoldTimer);
      });

      secretZone.addEventListener('mousedown', () => {
        if (!isRosterLocked) return;
        clearTimeout(stealthHoldTimer);
        stealthHoldTimer = setTimeout(() => {
          doUnlockStealth();
        }, 1500);
      });

      window.addEventListener('mouseup', () => {
        clearTimeout(stealthHoldTimer);
      });
    }

    const elStatusPill = document.getElementById('stage-status-pill');
    if (elStatusPill) {
      elStatusPill.addEventListener('click', (e) => {
        if (e.detail === 3) {
          showToast('Interactive Core Engine · Designed & Created by shen', 'info', 4000);
        }
      });
    }

    // 左上角徽标：锁定时无响应，非锁定时打开导入面板
    const elSwitchClass = document.getElementById('btn-switch-class');
    elSwitchClass.addEventListener('click', (e) => {
      if (isRosterLocked) {
        e.preventDefault();
        e.stopPropagation();
        return;
      }
      tryOpenImportModal();
    });

    // 备用键盘热键 Ctrl+L 或 F2 隐形加锁 / 解锁
    document.addEventListener('keydown', (e) => {
      if ((e.ctrlKey && (e.key === 'l' || e.key === 'L')) || e.key === 'F2') {
        e.preventDefault();
        isRosterLocked = !isRosterLocked;
        syncLockStateUI();
        saveState();
        if (isRosterLocked) {
          showToast('已开启纯净授课模式', 'info', 1500);
        } else {
          showToast('已恢复管理入口', 'success', 1500);
        }
      }
    });

    document.getElementById('btn-open-settings').addEventListener('click', () => {
      document.getElementById('modal-settings').classList.add('active');
    });

    document.querySelectorAll('[data-close]').forEach(btn => {
      btn.addEventListener('click', () => {
        document.getElementById(btn.dataset.close).classList.remove('active');
      });
    });

    // 点击模态框背景空白区域自动关闭
    document.querySelectorAll('.modal-backdrop').forEach(modal => {
      modal.addEventListener('click', (e) => {
        if (e.target === modal) {
          modal.classList.remove('active');
        }
      });
    });

    // 支持 ESC 快捷键关闭弹窗
    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') {
        document.querySelectorAll('.modal-backdrop.active').forEach(m => m.classList.remove('active'));
      }
    });

    // 页签切换
    document.querySelectorAll('[data-import-tab]').forEach(tab => {
      tab.addEventListener('click', () => {
        const mode = tab.dataset.importTab;
        document.getElementById('import-panel-file').classList.toggle('hidden', mode !== 'file');
        document.getElementById('import-panel-paste').classList.toggle('hidden', mode !== 'paste');
      });
    });

    const btnClearRoster = document.getElementById('btn-clear-roster');
    if (btnClearRoster) {
      btnClearRoster.addEventListener('click', (e) => {
        e.preventDefault();
        e.stopPropagation();
        initEmptyState();
        document.getElementById('modal-import').classList.remove('active');
        showToast('已清空当前名单，返回初始未导入状态！', 'info');
      });
    }

    // 拖拽与文件载入
    const dropzone = document.getElementById('dropzone-area');
    const fileInput = document.getElementById('file-input');
    dropzone.addEventListener('click', () => fileInput.click());
    fileInput.addEventListener('change', (e) => {
      if (e.target.files[0]) handleFileImport(e.target.files[0]);
    });

    // 粘贴正则解析
    document.getElementById('btn-parse-paste').addEventListener('click', () => {
      const parsed = smartCleanText(document.getElementById('paste-textarea').value);
      showImportPreview(parsed);
    });

    // --- 智能编辑台事件委托与交互控制 ---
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
        showToast('请输入合法的中文或常规姓名', 'warning');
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
      showToast(`已添加同学「${n}」`, 'success', 1500);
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

    // --- 核心功能：导出当前班级专属独立 HTML 网页 ---
    function exportCurrentClassAsHtml(overrideStudents, overrideClassName) {
      const studentsToExport = overrideStudents || currentStudents;
      const className = overrideClassName || (document.getElementById('current-class-name').textContent.trim() || '班级');

      if (!studentsToExport || studentsToExport.length === 0) {
        showToast('⚠️ 当前尚无名单，请先录入学生姓名后再导出！', 'warning');
        return;
      }

      const studentData = studentsToExport.map(s => ({
        name: s.name,
        pickCount: 0,
        isLeave: false
      }));

      // 构建自注入种子数据脚本，让导出的 HTML 拷到任何无网、新电脑上开箱自带本班名单
      const seedScript = `
<script id="embedded-class-data">
  (function() {
    try {
      const defaultData = {
        students: ${JSON.stringify(studentData)},
        history: [],
        noRepeat: false,
        isRosterLocked: false,
        hideSidebar: false,
        className: ${JSON.stringify(className)}
      };
      localStorage.setItem('CLASS_RANDOM_PICKER_DASHBOARD_V2', JSON.stringify(defaultData));
    } catch(e) {}
  })();
<\/script>`;

      let htmlDoc = '<!DOCTYPE html>\n' + document.documentElement.outerHTML;

      // 清除旧的注入种子（若有）
      htmlDoc = htmlDoc.replace(/<script id="embedded-class-data">[\s\S]*?<\/script>/g, '');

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

      showToast(`🎉 已成功导出专属文件：【${className}-点名.html】！拷到任何电脑直接打开即用！`, 'success', 4000);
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
      document.getElementById('hero-name-text').textContent = '准备就绪 · 点击抽选';
      renderStudentMatrix();
      updateDashboardStats();
      syncLockStateUI();
      saveState();
      document.getElementById('modal-import').classList.remove('active');
      showToast(`成功录入《${className}》共 ${currentStudents.length} 名同学！`, 'success', 3500);
    });

    // 统计重置 (清零记录)
    document.getElementById('btn-reset-pool').addEventListener('click', () => {
      if (!confirm('确定要清零全班本次的所有点名记录吗？（学生名单与请假状态将保持保留）')) return;
      currentStudents.forEach(s => s.pickCount = 0);
      pickHistory = [];
      lastPickedNames = [];
      syncUndoButtonUI();
      renderStudentMatrix();
      updateDashboardStats();
      saveState();
      showToast('已清零本次点名记录，开始新的一课！', 'success');
    });

    // ========================================================================
    // PPT 翻页笔及键盘核心映射层
    // ========================================================================
    window.addEventListener('keydown', (e) => {
      if (['INPUT', 'TEXTAREA'].includes(document.activeElement.tagName)) return;
      
      // 专属隐蔽彩蛋：Ctrl + Shift + S 显示作者 shen
      if (e.ctrlKey && e.shiftKey && (e.key === 'S' || e.key === 's')) {
        e.preventDefault();
        showToast('Created & Designed with ♥ by shen · All Rights Reserved', 'info', 4000);
        return;
      }

      const code = e.keyCode || e.which;

      // 翻页笔下翻页 / 空格 / Enter -> 开始随机选择
      if (code === 32 || code === 34 || code === 40 || code === 13) {
        e.preventDefault();
        startQuantumDraw();
      }
      // 翻页笔上翻页 / 上箭头 -> 撤销上一次选择
      if (code === 33 || code === 38) {
        e.preventDefault();
        undoLastPick();
      }
    });

    // 进场特效
    if (typeof gsap !== 'undefined') {
      gsap.from('.header-bar', { y: -25, opacity: 0, duration: 0.5, ease: 'power2.out' });
      gsap.from('.hero-stage-card', { scale: 0.96, opacity: 0, duration: 0.6, delay: 0.1, ease: 'power2.out' });
      gsap.from('.sidebar-panel-group', { x: 25, opacity: 0, duration: 0.5, delay: 0.2, ease: 'power2.out' });
      gsap.from('.roster-matrix-container', { y: 25, opacity: 0, duration: 0.5, delay: 0.3, ease: 'power2.out' });
      gsap.from('.bottom-control-deck', { y: 20, opacity: 0, duration: 0.5, delay: 0.4, ease: 'power2.out' });
    }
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
