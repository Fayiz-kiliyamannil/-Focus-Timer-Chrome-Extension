// Focus Timer — Popup UI
const indicator = document.querySelector('.indicator');
const timeText = document.getElementById('timeText');
const modeBadge = document.getElementById('modeBadge');
const startPauseBtn = document.getElementById('startPauseBtn');
const resetBtn = document.getElementById('resetBtn');

const CIRCUMFERENCE = 2 * Math.PI * 54; // r = 54

function formatTime(totalSeconds) {
  const s = Math.max(0, Math.floor(totalSeconds));
  const m = Math.floor(s / 60);
  const r = s % 60;
  return `${m.toString().padStart(2,'0')}:${r.toString().padStart(2,'0')}`;
}

function setProgress(percent) {
  const offset = CIRCUMFERENCE * (1 - percent);
  indicator.style.strokeDasharray = CIRCUMFERENCE.toString();
  indicator.style.strokeDashoffset = offset.toString();
}

function updateUI(state) {
  const duration = state.mode === 'work' ? state.workDuration : state.breakDuration;
  let remaining;
  if (state.isRunning && state.endTime) {
    remaining = Math.max(0, Math.round((state.endTime - Date.now()) / 1000));
  } else {
    remaining = state.remaining ?? duration;
  }
  const percent = 1 - (remaining / duration);
  setProgress(percent);
  timeText.textContent = formatTime(remaining);
  modeBadge.textContent = state.mode === 'work' ? 'Work' : 'Break';
  startPauseBtn.textContent = state.isRunning ? 'Pause' : 'Start';
}

function sendCmd(cmd) {
  return new Promise((resolve) => {
    chrome.runtime.sendMessage({ type: 'FOCUS_TIMER_CMD', cmd }, (resp) => resolve(resp?.state));
  });
}

async function refresh() {
  const state = await sendCmd('getState');
  updateUI(state);
}

// Live tick (UI only; source of truth is background endTime)
let tickInterval = null;
function startTicking() {
  if (tickInterval) return;
  tickInterval = setInterval(refresh, 1000);
}
function stopTicking() {
  clearInterval(tickInterval);
  tickInterval = null;
}

startPauseBtn.addEventListener('click', async () => {
  const state = await sendCmd('getState');
  if (state.isRunning) {
    await sendCmd('pause');
  } else {
    await sendCmd('start');
  }
  await refresh();
});

resetBtn.addEventListener('click', async () => {
  await sendCmd('reset');
  await refresh();
});

chrome.runtime.onMessage.addListener((msg) => {
  if (msg?.type === 'FOCUS_TIMER_STATE_UPDATED') {
    refresh();
  }
});

// Initial load
refresh();
startTicking();
