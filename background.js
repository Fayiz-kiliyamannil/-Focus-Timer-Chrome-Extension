// Focus Timer — Background Service Worker (MV3)
const DEFAULTS = {
  workDuration: 25 * 60,   // seconds
  breakDuration: 5 * 60,   // seconds
  mode: 'work',            // 'work' | 'break'
  isRunning: false,
  startTime: null,         // ms since epoch
  endTime: null,           // ms since epoch
  remaining: 25 * 60       // seconds (used when paused)
};

const ALARM_NAME = 'focus_timer_session_end';

async function getState() {
  const { focusTimerState } = await chrome.storage.local.get('focusTimerState');
  return focusTimerState || { ...DEFAULTS };
}

async function setState(patch) {
  const current = await getState();
  const next = { ...current, ...patch };
  await chrome.storage.local.set({ focusTimerState: next });
  return next;
}

async function clearAlarm() {
  try { await chrome.alarms.clear(ALARM_NAME); } catch (e) {}
}

async function scheduleAlarm(whenMs) {
  await clearAlarm();
  await chrome.alarms.create(ALARM_NAME, { when: whenMs });
}

function secondsUntil(endMs) {
  return Math.max(0, Math.round((endMs - Date.now()) / 1000));
}

async function ensureCoherentState() {
  // Called on startup to reconcile state if the service worker slept.
  const state = await getState();
  if (!state.isRunning || !state.endTime) return;

  const remaining = secondsUntil(state.endTime);
  if (remaining <= 0) {
    // The session likely ended while we were sleeping.
    await handleSessionEnd(state);
  } else {
    // Re-schedule the alarm for the current endTime.
    await scheduleAlarm(state.endTime);
  }
}

async function startTimer() {
  let state = await getState();
  const duration = state.mode === 'work' ? state.workDuration : state.breakDuration;
  const now = Date.now();
  const startTime = now;
  const endTime = now + ((state.remaining ?? duration) * 1000);

  state = await setState({
    isRunning: true,
    startTime,
    endTime
  });

  await scheduleAlarm(endTime);
  notifyPopup();
  return state;
}

async function pauseTimer() {
  const state = await getState();
  if (!state.isRunning) return state;
  const remaining = state.endTime ? secondsUntil(state.endTime) : (state.remaining ?? 0);
  await clearAlarm();
  const next = await setState({
    isRunning: false,
    startTime: null,
    endTime: null,
    remaining
  });
  notifyPopup();
  return next;
}

async function resetTimer() {
  await clearAlarm();
  const next = await setState({
    ...DEFAULTS,
    // keep defaults; reset to 'work' with full duration
    remaining: DEFAULTS.workDuration
  });
  notifyPopup();
  return next;
}

async function flipModeAndStart(state) {
  const nextMode = state.mode === 'work' ? 'break' : 'work';
  const duration = nextMode === 'work' ? state.workDuration : state.breakDuration;
  const now = Date.now();
  const startTime = now;
  const endTime = now + duration * 1000;

  const next = await setState({
    mode: nextMode,
    isRunning: true,
    startTime,
    endTime,
    remaining: duration
  });

  await scheduleAlarm(endTime);
  return next;
}

async function handleSessionEnd(state) {
  // Send a desktop notification and auto-start the next session.
  const finishedMode = state.mode;
  const next = await flipModeAndStart(state);

  const title = "Focus Timer";
  const message = finishedMode === 'work'
    ? "Work session complete. Time for a 5-minute break!"
    : "Break over. Back to a 25-minute focus session!";

  try {
    await chrome.notifications.create({
      type: 'basic',
      iconUrl: 'icons/icon128.png',
      title,
      message,
      priority: 2
    });
  } catch (e) {
    // Notifications might be blocked; ignore.
  }

  notifyPopup();
  return next;
}

function notifyPopup() {
  // Let popup know state changed.
  chrome.runtime.sendMessage({ type: 'FOCUS_TIMER_STATE_UPDATED' }).catch(() => {});
}

// Messages from popup
chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  (async () => {
    if (msg?.type === 'FOCUS_TIMER_CMD') {
      let state;
      switch (msg.cmd) {
        case 'start':
          state = await startTimer();
          break;
        case 'pause':
          state = await pauseTimer();
          break;
        case 'reset':
          state = await resetTimer();
          break;
        case 'getState':
          state = await getState();
          break;
        default:
          state = await getState();
      }
      sendResponse({ ok: true, state });
    }
  })();
  return true; // keep channel open for async sendResponse
});

// Alarm handler
chrome.alarms.onAlarm.addListener(async (alarm) => {
  if (alarm.name !== ALARM_NAME) return;
  const state = await getState();
  await handleSessionEnd(state);
});

// On install/activate: set defaults if missing
chrome.runtime.onInstalled.addListener(async () => {
  const state = await getState();
  if (!state.startTime && state.remaining == null) {
    await setState({ ...DEFAULTS });
  }
  await ensureCoherentState();
});

// On startup (browser launch)
chrome.runtime.onStartup.addListener(async () => {
  await ensureCoherentState();
});

// Ensure state is coherent when service worker spins up.
ensureCoherentState();
