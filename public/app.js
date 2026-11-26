(() => {
  'use strict';

  // ---------- Constants ----------
  const SETTINGS_KEY = 'visual-timer:settings';
  const STATE_KEY = 'visual-timer:state';
  const CX = 200, CY = 200, WEDGE_R = 140;
  const MAX_ENTRY_MS = 60 * 60 * 1000; // the timer tops out at 60 minutes

  // Dial ranges: label every `label` minutes, a tick every `tick` minutes,
  // drag snaps to `snap` seconds.
  const RANGES = {
    5:   { label: 1,  tick: 0.25, snap: 5 },
    15:  { label: 1,  tick: 0.25, snap: 15 },
    30:  { label: 5,  tick: 1,    snap: 30 },
    60:  { label: 5,  tick: 1,    snap: 60 },
  };

  const SWATCHES = [
    '#e5322d', '#f2711c', '#f2b01e', '#2fa84f', '#14a39a',
    '#2f80ed', '#5b5bd6', '#9b51e0', '#e0459b', '#5f6b7a',
  ];

  const DEFAULTS = {
    color: '#e5322d',
    range: 60,
    direction: 'ccw',
    theme: 'system',
    sound: true,
    vibrate: true,
    wake: true,
    notify: false,
  };

  // ---------- Elements ----------
  const $ = (id) => document.getElementById(id);
  const dial = $('dial');
  const wedge = $('wedge');
  const ticksG = $('ticks');
  const labelsG = $('labels');
  const readout = $('readout');
  const readoutText = $('readoutText');
  const statusEl = $('status');
  const startBtn = $('startBtn');
  const resetBtn = $('resetBtn');
  const pickerDlg = $('picker');
  const settingsDlg = $('settings');

  // ---------- Persistence (localStorage) ----------
  function load(key, fallback) {
    try {
      const raw = localStorage.getItem(key);
      return raw ? { ...fallback, ...JSON.parse(raw) } : { ...fallback };
    } catch {
      return { ...fallback };
    }
  }
  function save(key, value) {
    try { localStorage.setItem(key, JSON.stringify(value)); } catch { /* storage full or blocked */ }
  }

  const settings = load(SETTINGS_KEY, DEFAULTS);
  if (!RANGES[settings.range]) { settings.range = DEFAULTS.range; save(SETTINGS_KEY, settings); }

  // Timer state. While running, `endAt` (epoch ms) is the source of truth so the
  // timer stays accurate across tab throttling, sleep, and page reloads.
  const state = load(STATE_KEY, { durationMs: 0, remainingMs: 0, running: false, endAt: 0 });
  // Older saved timers could be longer than the 60-minute maximum.
  state.durationMs = Math.min(state.durationMs, MAX_ENTRY_MS);
  state.remainingMs = Math.min(state.remainingMs, MAX_ENTRY_MS);
  if (state.running) state.endAt = Math.min(state.endAt, Date.now() + MAX_ENTRY_MS);

  const saveSettings = () => save(SETTINGS_KEY, settings);
  const saveState = () => save(STATE_KEY, {
    durationMs: state.durationMs,
    remainingMs: state.remainingMs,
    running: state.running,
    endAt: state.endAt,
  });

  // ---------- Helpers ----------
  const rangeMs = () => settings.range * 60000;

  function currentRemaining() {
    return state.running ? Math.max(0, state.endAt - Date.now()) : state.remainingMs;
  }

  function polar(r, angle) {
    // angle in radians, clockwise from 12 o'clock
    return [CX + r * Math.sin(angle), CY - r * Math.cos(angle)];
  }

  const dirSign = () => (settings.direction === 'ccw' ? -1 : 1);

  function formatTime(ms, forTitle = false) {
    const total = Math.ceil(ms / 1000);
    const m = Math.floor(total / 60);
    const s = total % 60;
    const pad = (n) => String(n).padStart(2, '0');
    return forTitle ? `${m}:${pad(s)}` : `${pad(m)}:${pad(s)}`;
  }

  function spokenTime(ms) {
    const total = Math.ceil(ms / 1000);
    const h = Math.floor(total / 3600);
    const m = Math.floor((total % 3600) / 60);
    const s = total % 60;
    const parts = [];
    if (h) parts.push(`${h} hour${h === 1 ? '' : 's'}`);
    if (m) parts.push(`${m} minute${m === 1 ? '' : 's'}`);
    if (s) parts.push(`${s} second${s === 1 ? '' : 's'}`);
    return parts.join(' ') || '0 minutes';
  }

  function relativeLuminance(hex) {
    const n = parseInt(hex.slice(1), 16);
    const ch = [(n >> 16) & 255, (n >> 8) & 255, n & 255].map((v) => {
      v /= 255;
      return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
    });
    return 0.2126 * ch[0] + 0.7152 * ch[1] + 0.0722 * ch[2];
  }

  // ---------- Rendering ----------
  function buildFace() {
    const cfg = RANGES[settings.range];
    const sign = dirSign();
    let ticks = '';
    const tickCount = Math.round(settings.range / cfg.tick);
    for (let i = 0; i < tickCount; i++) {
      const minutes = i * cfg.tick;
      const major = Math.abs(minutes / cfg.label - Math.round(minutes / cfg.label)) < 1e-6;
      const a = sign * (minutes / settings.range) * Math.PI * 2;
      const [x1, y1] = polar(major ? 143 : 147, a);
      const [x2, y2] = polar(major ? 160 : 156, a);
      ticks += `<line class="tick ${major ? 'major' : 'minor'}" x1="${x1.toFixed(2)}" y1="${y1.toFixed(2)}" x2="${x2.toFixed(2)}" y2="${y2.toFixed(2)}"/>`;
    }
    ticksG.innerHTML = ticks;

    let labels = '';
    for (let v = 0; v < settings.range; v += cfg.label) {
      const a = sign * (v / settings.range) * Math.PI * 2;
      const [x, y] = polar(176, a);
      labels += `<text class="label" x="${x.toFixed(2)}" y="${y.toFixed(2)}">${v}</text>`;
    }
    labelsG.innerHTML = labels;
  }

  function wedgePath(fraction) {
    if (fraction <= 0) return '';
    if (fraction >= 0.9999) {
      return `M ${CX} ${CY - WEDGE_R} A ${WEDGE_R} ${WEDGE_R} 0 1 1 ${CX - 0.01} ${CY - WEDGE_R} Z`;
    }
    const a = dirSign() * fraction * Math.PI * 2;
    const [x, y] = polar(WEDGE_R, a);
    const large = fraction > 0.5 ? 1 : 0;
    const sweep = settings.direction === 'ccw' ? 0 : 1;
    return `M ${CX} ${CY} L ${CX} ${CY - WEDGE_R} A ${WEDGE_R} ${WEDGE_R} 0 ${large} ${sweep} ${x.toFixed(3)} ${y.toFixed(3)} Z`;
  }

  let lastTitle = '';
  function render() {
    const rem = currentRemaining();
    wedge.setAttribute('d', wedgePath(rem / rangeMs()));
    readoutText.textContent = formatTime(rem);

    dial.setAttribute('aria-valuemax', String(settings.range * 60));
    dial.setAttribute('aria-valuenow', String(Math.ceil(rem / 1000)));
    dial.setAttribute('aria-valuetext', spokenTime(rem));

    const title = state.running ? `${formatTime(rem, true)} · Visual Timer` : 'Visual Timer';
    if (title !== lastTitle) { document.title = title; lastTitle = title; }

    startBtn.textContent = ringing ? 'Stop' : state.running ? 'Pause' : (rem > 0 && rem < state.durationMs ? 'Resume' : 'Start');
    startBtn.disabled = !ringing && !state.running && rem <= 0;
    resetBtn.disabled = !ringing && !state.running && rem === state.durationMs;
  }

  // ---------- Timer control ----------
  let rafId = 0;
  let finishTimer = 0;

  function tick() {
    render();
    if (state.running) {
      if (currentRemaining() <= 0) finish();
      else rafId = requestAnimationFrame(tick);
    }
  }

  function scheduleFinish() {
    clearTimeout(finishTimer);
    // Backstop for when rAF is paused (background tab).
    if (state.running) finishTimer = setTimeout(() => { if (state.running && currentRemaining() <= 0) finish(); }, currentRemaining() + 50);
  }

  function setRemaining(ms, { asDuration = true } = {}) {
    ms = Math.max(0, Math.min(MAX_ENTRY_MS, Math.round(ms)));
    stopRinging();
    if (asDuration) state.durationMs = ms;
    if (state.running) {
      state.endAt = Date.now() + ms;
      if (ms === 0) { pause(); }
    }
    state.remainingMs = ms;
    scheduleFinish();
    saveState();
    setStatus('');
    render();
  }

  function start() {
    const rem = currentRemaining();
    if (rem <= 0) return;
    unlockAudio();
    if (state.durationMs < rem) state.durationMs = rem;
    state.running = true;
    state.endAt = Date.now() + rem;
    saveState();
    scheduleFinish();
    acquireWakeLock();
    setStatus('');
    cancelAnimationFrame(rafId);
    rafId = requestAnimationFrame(tick);
  }

  function pause() {
    state.remainingMs = currentRemaining();
    state.running = false;
    state.endAt = 0;
    clearTimeout(finishTimer);
    cancelAnimationFrame(rafId);
    releaseWakeLock();
    saveState();
    setStatus(state.remainingMs > 0 ? 'Paused' : '');
    render();
  }

  function reset() {
    stopRinging();
    const wasRunning = state.running;
    if (wasRunning) pause();
    state.remainingMs = state.durationMs;
    saveState();
    setStatus('');
    render();
  }

  function finish() {
    state.running = false;
    state.remainingMs = 0;
    state.endAt = 0;
    clearTimeout(finishTimer);
    cancelAnimationFrame(rafId);
    releaseWakeLock();
    saveState();
    setStatus("Time's up!");
    startRinging();
    notifyDone();
    render();
  }

  function setStatus(text) { statusEl.textContent = text; }

  // ---------- Alarm (Web Audio, works offline) ----------
  let audioCtx = null;
  let ringing = false;
  let ringTimer = 0;
  let ringStop = 0;

  function unlockAudio() {
    if (!settings.sound) return;
    try {
      audioCtx = audioCtx || new (window.AudioContext || window.webkitAudioContext)();
      if (audioCtx.state === 'suspended') audioCtx.resume();
    } catch { audioCtx = null; }
  }

  function chime() {
    unlockAudio();
    if (!audioCtx) return;
    const t0 = audioCtx.currentTime + 0.02;
    const notes = [880, 1108.73, 1318.51]; // A5, C#6, E6
    notes.forEach((freq, i) => {
      const start = t0 + i * 0.18;
      const osc = audioCtx.createOscillator();
      const gain = audioCtx.createGain();
      osc.type = 'sine';
      osc.frequency.value = freq;
      gain.gain.setValueAtTime(0.0001, start);
      gain.gain.exponentialRampToValueAtTime(0.35, start + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.0001, start + 1.1);
      osc.connect(gain).connect(audioCtx.destination);
      osc.start(start);
      osc.stop(start + 1.2);
    });
  }

  function startRinging() {
    ringing = true;
    dial.classList.add('ringing');
    const ring = () => {
      if (!ringing) return;
      if (settings.sound) chime();
      if (settings.vibrate && navigator.vibrate) navigator.vibrate([250, 120, 250]);
    };
    ring();
    ringTimer = setInterval(ring, 2600);
    ringStop = setTimeout(stopRinging, 30000); // give up after 30s
  }

  function stopRinging() {
    if (!ringing) return;
    ringing = false;
    clearInterval(ringTimer);
    clearTimeout(ringStop);
    dial.classList.remove('ringing');
    if (navigator.vibrate) navigator.vibrate(0);
    render();
  }

  // ---------- Notifications ----------
  async function notifyDone() {
    if (!settings.notify || !('Notification' in window) || Notification.permission !== 'granted') return;
    if (document.visibilityState === 'visible') return;
    const opts = { body: 'Your timer has finished.', icon: 'icons/icon-192.png', badge: 'icons/icon-192.png', tag: 'visual-timer', renotify: true };
    try {
      const reg = await navigator.serviceWorker?.getRegistration();
      if (reg) reg.showNotification("Time's up!", opts);
      else new Notification("Time's up!", opts);
    } catch { /* ignore */ }
  }

  // ---------- Screen Wake Lock ----------
  let wakeLock = null;
  async function acquireWakeLock() {
    if (!settings.wake || !('wakeLock' in navigator) || wakeLock) return;
    try {
      wakeLock = await navigator.wakeLock.request('screen');
      wakeLock.addEventListener('release', () => { wakeLock = null; });
    } catch { wakeLock = null; }
  }
  function releaseWakeLock() {
    if (wakeLock) { wakeLock.release().catch(() => {}); wakeLock = null; }
  }

  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') {
      if (state.running) {
        if (currentRemaining() <= 0) finish();
        else { acquireWakeLock(); cancelAnimationFrame(rafId); rafId = requestAnimationFrame(tick); }
      }
    }
  });

  // ---------- Dragging the dial ----------
  let dragging = false;
  let lastFraction = 0;

  function fractionFromEvent(e) {
    const rect = dial.getBoundingClientRect();
    const x = e.clientX - (rect.left + rect.width / 2);
    const y = e.clientY - (rect.top + rect.height / 2);
    let a = Math.atan2(x, -y); // clockwise from 12, -PI..PI
    if (settings.direction === 'ccw') a = -a;
    if (a < 0) a += Math.PI * 2;
    return a / (Math.PI * 2);
  }

  function applyDrag(e) {
    let f = fractionFromEvent(e);
    // Prevent wrapping across 12 o'clock: clamp to empty or full.
    if (lastFraction > 0.75 && f < 0.25) f = 1;
    else if (lastFraction < 0.25 && f > 0.75) f = 0;
    lastFraction = f;
    const snapMs = RANGES[settings.range].snap * 1000;
    const ms = Math.round((f * rangeMs()) / snapMs) * snapMs;
    setRemaining(ms);
  }

  dial.addEventListener('pointerdown', (e) => {
    if (e.button !== 0) return;
    dragging = true;
    dial.setPointerCapture(e.pointerId);
    dial.classList.add('dragging');
    lastFraction = fractionFromEvent(e);
    applyDrag(e);
    e.preventDefault();
  });
  dial.addEventListener('pointermove', (e) => { if (dragging) applyDrag(e); });
  const endDrag = (e) => {
    if (!dragging) return;
    dragging = false;
    dial.classList.remove('dragging');
    try { dial.releasePointerCapture(e.pointerId); } catch { /* already released */ }
  };
  dial.addEventListener('pointerup', endDrag);
  dial.addEventListener('pointercancel', endDrag);

  // Keyboard support for the slider.
  dial.addEventListener('keydown', (e) => {
    const step = RANGES[settings.range].snap * 1000;
    const rem = currentRemaining();
    let next = null;
    switch (e.key) {
      case 'ArrowUp': case 'ArrowRight': next = rem + step; break;
      case 'ArrowDown': case 'ArrowLeft': next = rem - step; break;
      case 'PageUp': next = rem + 5 * 60000; break;
      case 'PageDown': next = rem - 5 * 60000; break;
      case 'Home': next = 0; break;
      case 'End': next = rangeMs(); break;
      default: return;
    }
    e.preventDefault();
    // Snap to the step grid.
    next = Math.round(next / step) * step;
    setRemaining(Math.min(Math.max(next, 0), Math.max(rangeMs(), rem)));
  });

  // ---------- Controls ----------
  startBtn.addEventListener('click', () => {
    if (ringing) { stopRinging(); return; }
    state.running ? pause() : start();
  });
  resetBtn.addEventListener('click', reset);

  // Grow the dial range so a picked time fits on the face.
  function fitRange(ms) {
    const minutes = ms / 60000;
    if (minutes <= settings.range) return;
    const fit = Object.keys(RANGES).map(Number).find((r) => r >= minutes) ?? 60;
    if (fit !== settings.range) setRange(fit);
  }

  document.addEventListener('keydown', (e) => {
    if (e.target.closest('input, textarea, dialog, [role="slider"]')) return;
    if (e.key === ' ' || e.code === 'Space') {
      if (e.target.closest('button')) return; // let buttons handle Space natively
      e.preventDefault();
      startBtn.click();
    } else if (e.key === 'r' || e.key === 'R') {
      reset();
    }
  });

  // Any tap dismisses the alarm.
  document.addEventListener('pointerdown', () => { if (ringing) stopRinging(); }, true);

  // ---------- Time picker (scroll wheels) ----------
  const wheels = ['wheelM', 'wheelS'].map((id) => $(id));
  const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
  const itemHeight = () => wheels[0].querySelector('.wheel-item').offsetHeight || 48;
  const wheelMax = (w) => Number(w.dataset.max);
  const wheelValue = (w) => Math.min(wheelMax(w), Math.max(0, Math.round(w.scrollTop / itemHeight())));
  const UNIT_NAMES = { wheelM: 'minute', wheelS: 'second' };

  function syncWheel(w) {
    if (!pickerDlg.open) return; // hidden wheels report scrollTop 0
    const v = wheelValue(w);
    if (w.dataset.value === String(v)) return;
    w.dataset.value = String(v);
    w.querySelector('.wheel-item.selected')?.classList.remove('selected');
    w.children[v + 1]?.classList.add('selected'); // +1 skips the top spacer
    w.setAttribute('aria-valuenow', String(v));
    w.setAttribute('aria-valuetext', `${v} ${UNIT_NAMES[w.id]}${v === 1 ? '' : 's'}`);
    updatePickerState();
  }

  function setWheel(w, v, smooth) {
    v = Math.min(wheelMax(w), Math.max(0, v));
    w.scrollTo({ top: v * itemHeight(), behavior: smooth && !reduceMotion.matches ? 'smooth' : 'auto' });
    if (!smooth) syncWheel(w);
  }

  // Read the last synced values, which stay valid after the dialog closes.
  // At 60 minutes the seconds are ignored, so the total never exceeds 60:00.
  const pickedMs = () => {
    const [m, s] = wheels.map((w) => Number(w.dataset.value || 0));
    return Math.min(MAX_ENTRY_MS, (m * 60 + (m >= 60 ? 0 : s)) * 1000);
  };

  function updatePickerState() {
    const capped = Number(wheels[0].dataset.value || 0) >= 60;
    wheels[1].closest('.wheel-col').classList.toggle('capped', capped);
    wheels[1].setAttribute('aria-disabled', String(capped));
    $('pickerSet').disabled = pickedMs() === 0;
  }

  wheels.forEach((w) => {
    const max = wheelMax(w);
    let html = '<div class="wheel-pad"></div>';
    for (let i = 0; i <= max; i++) html += `<div class="wheel-item" data-v="${i}">${String(i).padStart(2, '0')}</div>`;
    w.innerHTML = html + '<div class="wheel-pad"></div>';
    w.setAttribute('aria-valuemin', '0');
    w.setAttribute('aria-valuemax', String(max));

    w.addEventListener('scroll', () => syncWheel(w), { passive: true });
    w.addEventListener('click', (e) => {
      const item = e.target.closest('.wheel-item');
      if (item) setWheel(w, Number(item.dataset.v), true);
    });

    // Keyboard: arrows/PageUp/PageDown/Home/End, or type digits (e.g. "2" then "5" = 25).
    let typed = '', typedTimer = 0;
    w.addEventListener('resetTyping', () => { typed = ''; clearTimeout(typedTimer); });
    w.addEventListener('keydown', (e) => {
      const v = wheelValue(w);
      let next = null;
      if (/^\d$/.test(e.key)) {
        clearTimeout(typedTimer);
        typed = (typed + e.key).slice(-2);
        if (Number(typed) > max) typed = e.key;
        next = Number(typed);
        typedTimer = setTimeout(() => { typed = ''; }, 1000);
      } else {
        switch (e.key) {
          case 'ArrowUp': next = v + 1; break;
          case 'ArrowDown': next = v - 1; break;
          case 'PageUp': next = v + 10; break;
          case 'PageDown': next = v - 10; break;
          case 'Home': next = 0; break;
          case 'End': next = max; break;
          default: return;
        }
      }
      e.preventDefault();
      setWheel(w, next, false);
    });
  });

  function openPicker() {
    stopRinging();
    const total = Math.ceil(currentRemaining() / 1000);
    pickerDlg.returnValue = '';
    wheels.forEach((w) => w.dispatchEvent(new Event('resetTyping')));
    pickerDlg.showModal();
    // Wheels must be laid out (dialog open) before they can be scrolled.
    setWheel(wheels[0], Math.floor(total / 60), false);
    setWheel(wheels[1], total % 60, false);
    updatePickerState();
    wheels[0].focus({ preventScroll: true });
  }

  readout.addEventListener('click', openPicker);
  pickerDlg.addEventListener('click', (e) => { if (e.target === pickerDlg) pickerDlg.close(); });
  pickerDlg.addEventListener('close', () => {
    if (pickerDlg.returnValue !== 'set') return;
    const ms = pickedMs();
    if (ms <= 0) return;
    fitRange(ms);
    setRemaining(ms);
  });

  // ---------- Settings ----------
  function applyColor(color) {
    settings.color = color;
    document.documentElement.style.setProperty('--accent', color);
    document.documentElement.style.setProperty('--on-accent', relativeLuminance(color) > 0.4 ? '#1d1f24' : '#ffffff');
    document.querySelectorAll('.swatch').forEach((s) => s.setAttribute('aria-pressed', String(s.dataset.color === color)));
    $('customColor').value = color;
  }

  function applyTheme(theme) {
    settings.theme = theme;
    if (theme === 'system') delete document.documentElement.dataset.theme;
    else document.documentElement.dataset.theme = theme;
    // Keep the browser UI color in sync with a forced theme.
    document.querySelectorAll('meta[name="theme-color"]').forEach((m) => {
      if (theme === 'system') {
        m.media = m.dataset.media || m.media;
        m.content = m.dataset.content || m.content;
      } else {
        m.dataset.media = m.dataset.media || m.media;
        m.dataset.content = m.dataset.content || m.content;
        m.media = 'all';
        m.content = theme === 'dark' ? '#15171c' : '#f4f1ec';
      }
    });
  }

  function setRange(range) {
    settings.range = range;
    saveSettings();
    const radio = document.querySelector(`input[name="range"][value="${range}"]`);
    if (radio) radio.checked = true;
    buildFace();
    render();
  }

  SWATCHES.forEach((color) => {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'swatch';
    b.style.background = color;
    b.dataset.color = color;
    b.setAttribute('aria-label', `Color ${color}`);
    b.addEventListener('click', () => { applyColor(color); saveSettings(); });
    $('swatches').appendChild(b);
  });
  $('customColor').addEventListener('input', (e) => { applyColor(e.target.value); saveSettings(); });

  Object.keys(RANGES).forEach((r) => {
    const label = document.createElement('label');
    label.innerHTML = `<input type="radio" name="range" value="${r}"><span>${r < 60 ? r + 'm' : r / 60 + 'h'}</span>`;
    $('rangeGroup').appendChild(label);
  });

  settingsDlg.addEventListener('change', async (e) => {
    const t = e.target;
    if (t.name === 'range') setRange(Number(t.value));
    else if (t.name === 'direction') { settings.direction = t.value; buildFace(); render(); }
    else if (t.name === 'theme') applyTheme(t.value);
    else if (t.id === 'optSound') settings.sound = t.checked;
    else if (t.id === 'optVibrate') settings.vibrate = t.checked;
    else if (t.id === 'optWake') {
      settings.wake = t.checked;
      if (t.checked && state.running) acquireWakeLock(); else releaseWakeLock();
    } else if (t.id === 'optNotify') {
      if (t.checked) {
        if (!('Notification' in window)) { t.checked = false; alert('Notifications are not supported in this browser.'); }
        else {
          const perm = await Notification.requestPermission();
          if (perm !== 'granted') { t.checked = false; alert('Notification permission was not granted.'); }
        }
      }
      settings.notify = t.checked;
    }
    saveSettings();
  });

  $('testSound').addEventListener('click', () => { unlockAudio(); chime(); });

  $('settingsBtn').addEventListener('click', () => {
    document.querySelector(`input[name="range"][value="${settings.range}"]`).checked = true;
    document.querySelector(`input[name="direction"][value="${settings.direction}"]`).checked = true;
    document.querySelector(`input[name="theme"][value="${settings.theme}"]`).checked = true;
    $('optSound').checked = settings.sound;
    $('optVibrate').checked = settings.vibrate;
    $('optWake').checked = settings.wake;
    $('optNotify').checked = settings.notify && 'Notification' in window && Notification.permission === 'granted';
    if (!('vibrate' in navigator)) $('optVibrate').closest('label').hidden = true;
    if (!('wakeLock' in navigator)) $('optWake').closest('label').hidden = true;
    settingsDlg.showModal();
  });
  // Close when clicking the backdrop.
  settingsDlg.addEventListener('click', (e) => { if (e.target === settingsDlg) settingsDlg.close(); });

  // ---------- Init ----------
  applyColor(settings.color);
  applyTheme(settings.theme);
  buildFace();

  if (state.running) {
    if (currentRemaining() <= 0) {
      // Finished while the app was closed.
      state.running = false; state.remainingMs = 0; state.endAt = 0; saveState();
      setStatus("Time's up!");
      render();
    } else {
      scheduleFinish();
      acquireWakeLock();
      rafId = requestAnimationFrame(tick);
    }
  } else {
    if (state.durationMs === 0 && state.remainingMs === 0) {
      state.durationMs = state.remainingMs = 10 * 60000; // friendly default
    }
    if (state.remainingMs > 0 && state.remainingMs < state.durationMs) setStatus('Paused');
    render();
  }

  // ---------- Service worker (offline support) ----------
  if ('serviceWorker' in navigator && location.protocol !== 'file:') {
    window.addEventListener('load', () => {
      navigator.serviceWorker.register('sw.js').catch(() => {});
    });
  }
})();
