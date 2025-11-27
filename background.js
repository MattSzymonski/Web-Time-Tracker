// Domain Time Tracker — background.js (MV3 service worker)
// Tracks time spent on the active tab's domain, pausing on window blur or system idle/lock.
// Stores totals per-UTC-day in chrome.storage.local under:
// { statsByDay: { [YYYY-MM-DD]: { [domain]: seconds } } }

// ============================================================================
// CONSTANTS & STATE
// ============================================================================

/**
 * Storage keys used in chrome.storage.local
 */
const STORAGE_KEYS = { 
  STATS: 'statsByDay',
  LAST_UPLOAD_TIME: 'lastUploadTime',
  SERVER_UPLOAD_URL: 'serverUploadUrl',
  SERVER_UPLOAD_PASSWORD: 'serverUploadPassword',
  DEVICE_NAME: 'deviceName',
  USE_EXTERNAL_SERVER: 'useExternalServer'
};

/**
 * Global state object tracking current timing session and activity status
 */
const STATE = {
  current: {
    isTiming: false,
    tabId: null,
    windowId: null,
    domain: null,
    startMs: null,
    isFocused: true,
    isIdle: false,
    lastUserActivity: null,
    hasMediaPlaying: false,
  },
  _recomputePending: false,
  _activityTimeoutId: null,
};

// ============================================================================
// UTILITY FUNCTIONS
// ============================================================================

/**
 * Returns current timestamp in ISO format
 */
function nowIso() { return new Date().toISOString(); }

/**
 * Returns today's date key in YYYY-MM-DD format (UTC)
 */
function todayKeyUTC() { return new Date().toISOString().slice(0, 10); }

/**
 * Converts timestamp to date key in YYYY-MM-DD format (UTC)
 */
function dayKeyFromMs(ms) { return new Date(ms).toISOString().slice(0, 10); }

/**
 * Returns the last millisecond of a given UTC day
 */
function endOfDayMsUTC(dayKey) { return Date.parse(`${dayKey}T23:59:59.999Z`); }

/**
 * Returns the next day's date key in YYYY-MM-DD format
 */
function nextDayKey(dayKey) {
  const d = new Date(`${dayKey}T00:00:00.000Z`);
  d.setUTCDate(d.getUTCDate() + 1);
  return d.toISOString().slice(0, 10);
}

/**
 * Extracts domain from URL, returns null for non-http(s) pages
 * Removes 'www.' prefix for consistency
 */
function domainFromUrl(url) {
  try {
    const u = new URL(url);
    if (u.protocol !== 'http:' && u.protocol !== 'https:') return null;
    return u.hostname.replace(/^www\./, '');
  } catch (_) {
    return null;
  }
}

/**
 * Adds seconds to a domain's total for a specific day
 * Creates day/domain entries if they don't exist
 */
async function addSeconds(domain, seconds, dayKey = todayKeyUTC()) {
  if (!domain || seconds <= 0) return;
  const { [STORAGE_KEYS.STATS]: stats = {} } = await chrome.storage.local.get(STORAGE_KEYS.STATS);
  if (!stats[dayKey]) stats[dayKey] = {};
  stats[dayKey][domain] = (stats[dayKey][domain] || 0) + Math.round(seconds);
  await chrome.storage.local.set({ [STORAGE_KEYS.STATS]: stats });
}


// ============================================================================
// UPLOAD MANAGEMENT
// ============================================================================

import { buildRecords, uploadData } from './utils.js';

/**
 * Safely extracts response text, returns placeholder on error
 */
async function safeText(res) {
  try { return await res.text(); } catch { return '<no-body>'; }
}

/**
 * Checks if upload is due (>12 hours since last upload) and triggers if needed
 * Only uploads if external server upload is enabled in settings
 */
async function maybeUploadIfDue(trigger = 'alarm') {
  const { 
    [STORAGE_KEYS.LAST_UPLOAD_TIME]: lastUploadTime,
    [STORAGE_KEYS.USE_EXTERNAL_SERVER]: useExternalServer 
  } = await chrome.storage.local.get([STORAGE_KEYS.LAST_UPLOAD_TIME, STORAGE_KEYS.USE_EXTERNAL_SERVER]);
  
  // Skip if external server upload is not enabled
  if (!useExternalServer) {
    return;
  }
  
  const now = Date.now();
  const last = lastUploadTime ? Date.parse(lastUploadTime) : 0;
  const hours = (now - last) / (1000 * 60 * 60);
  
  if (!lastUploadTime || hours > 12) {
    console.log(`[TimeTracker] maybeUploadIfDue (${trigger}): due (last=${lastUploadTime || 'never'}, ${hours.toFixed(2)}h)`);
    await uploadData(STORAGE_KEYS, nowIso, safeText);
  }
}

/**
 * Schedules hourly alarm for checking upload status
 */
function scheduleHourlyUploadCheck() {
  chrome.alarms.create('hourlyUploadCheck', { periodInMinutes: 60 });
}

// ============================================================================
// UI UPDATES
// ============================================================================

/**
 * Updates extension icon to show active/inactive tracking state
 */
function updateIcon(active) {
  const path = active
    ? { 128: "icons/icon128-active.png" }
    : { 128: "icons/icon128-inactive.png" };
  chrome.action.setIcon({ path }).catch(err => console.warn('setIcon failed:', err));
}

// ============================================================================
// TIME TRACKING LOGIC
// ============================================================================

/**
 * Stops current timing session and saves elapsed time to storage
 * Handles splitting time across UTC day boundaries
 */
function stopTiming(reason = 'unknown') {
  if (!STATE.current.isTiming) return;

  const now = Date.now();
  const { domain, startMs } = STATE.current;

  // Sanity guard: if state is inconsistent, bail safely
  if (!domain || !startMs) {
    console.warn('[TimeTracker] stopTiming: inconsistent state', { domain, startMs, reason });
    STATE.current.isTiming = false;
    STATE.current.startMs = null;
    updateIcon(false);
    return;
  }

  let cursorMs = startMs;
  let cursorDay = dayKeyFromMs(cursorMs);
  const nowDay = dayKeyFromMs(now);

  if (cursorDay === nowDay) {
    const deltaSec = (now - cursorMs) / 1000;
    addSeconds(domain, deltaSec, cursorDay).catch(console.error);
  } else {
    while (cursorDay !== nowDay) {
      const endMs = endOfDayMsUTC(cursorDay);
      const deltaSec = (endMs - cursorMs + 1) / 1000;
      addSeconds(domain, deltaSec, cursorDay).catch(console.error);

      cursorDay = nextDayKey(cursorDay);
      const startNextMs = endMs + 1;
      if (cursorDay === nowDay) {
        const tailSec = (now - startNextMs) / 1000;
        addSeconds(domain, tailSec, cursorDay).catch(console.error);
      } else {
        cursorMs = startNextMs;
      }
    }
  }

  STATE.current.startMs = null;
  STATE.current.isTiming = false;
  updateIcon(false);
}

/**
 * Central decision-maker for tracking state
 * Determines if tracking should be active based on:
 * - Window focus
 * - User activity (within 10 seconds)
 * - Media playback
 * - System idle state
 * Debounced to handle event bursts
 */
async function recomputeTracking(reason = 'event') {
  if (STATE._recomputePending) return;
  STATE._recomputePending = true;
  setTimeout(async () => {
    STATE._recomputePending = false;

    const hasRecentUserActivity = STATE.current.lastUserActivity && 
      (Date.now() - STATE.current.lastUserActivity) < 10000;    const canTrack = (STATE.current.isFocused || hasRecentUserActivity || STATE.current.hasMediaPlaying) && !STATE.current.isIdle;

    let activeTab = null;
    if (canTrack) {
      try {
        const arr = await chrome.tabs.query({ active: true, lastFocusedWindow: true });
        activeTab = arr && arr[0];
      } catch (e) {
        console.warn('[TimeTracker] tabs.query failed:', e);
      }
    }
    let newDomain = null, newTabId = null, newWindowId = null;
    if (activeTab?.url) {
      newDomain = domainFromUrl(activeTab.url);
      newTabId = activeTab.id;
      newWindowId = activeTab.windowId;
    }
    const currentlyTiming = STATE.current.isTiming && !!STATE.current.startMs && !!STATE.current.domain;

    if (!canTrack || !newDomain) {
      if (currentlyTiming) stopTiming(`pause:${reason}`);
      STATE.current.isTiming = false;
      updateIcon(false);
      return;
    }
    
    const sameTab = STATE.current.tabId === newTabId;
    const sameDomain = STATE.current.domain === newDomain;

    if (currentlyTiming && sameTab && sameDomain) {
      return;
    }
    STATE.current.tabId = newTabId;
    STATE.current.windowId = newWindowId;
    STATE.current.domain = newDomain;
    STATE.current.startMs = Date.now();
    STATE.current.isTiming = true;
    updateIcon(true);
  }, 0);
}

// ============================================================================
// EXTENSION LIFECYCLE
// ============================================================================

/**
 * Initialize extension on install
 */
chrome.runtime.onInstalled.addListener(() => {
  updateIcon(false);
  chrome.idle.setDetectionInterval(60);
  scheduleHourlyUploadCheck();
  recomputeTracking('installed');
});

/**
 * Initialize extension on browser startup
 */
chrome.runtime.onStartup.addListener(() => {
  updateIcon(false);
  chrome.idle.setDetectionInterval(60);
  scheduleHourlyUploadCheck();
  recomputeTracking('startup');
});

/**
 * Handle scheduled alarms (upload checks)
 */
chrome.alarms.onAlarm.addListener((alarm) => {
  if (alarm.name === 'hourlyUploadCheck') {
    maybeUploadIfDue('alarm').catch(console.warn);
  }
});

// ============================================================================
// EVENT LISTENERS
// ============================================================================

/**
 * Handle active tab changes
 */
chrome.tabs.onActivated.addListener(() => {
  STATE.current.isFocused = true;
  recomputeTracking('tabs.onActivated');
});

/**
 * Handle tab navigation and updates
 */
chrome.tabs.onUpdated.addListener((tabId, changeInfo, tab) => {
  if (!tab?.active) return;
  if (changeInfo.url || changeInfo.status === 'complete') {
    STATE.current.isFocused = true;
    recomputeTracking('tabs.onUpdated');
  }
});

/**
 * Periodically check Chrome window focus
 * Helps detect when user switches to other applications
 */
setInterval(() => {
    chrome.windows.getCurrent((window) => {
        if (window.focused.toString()) {
          recomputeTracking('windows.onChromeWindowFocusChanged');
        }
    });
}, 10000);

/**
 * Handle Chrome window focus changes
 */
chrome.windows.onFocusChanged.addListener(async (windowId) => {
  if (windowId !== chrome.windows.WINDOW_ID_NONE) {
    try {
      const window = await chrome.windows.get(windowId);
      if (window.type === 'popup') return;
    } catch (e) {
      console.warn('[TimeTracker] windows.get failed:', e);
    }
  }
  STATE.current.isFocused = (windowId !== chrome.windows.WINDOW_ID_NONE);
  recomputeTracking('windows.onFocusChanged');
});

/**
 * Handle system idle state changes
 */
chrome.idle.onStateChanged.addListener((newState) => {
  const idleNow = newState === 'idle' || newState === 'locked';
  STATE.current.isIdle = idleNow;
  recomputeTracking('idle.onStateChanged');
});

/**
 * Handle tab removal
 */
chrome.tabs.onRemoved.addListener((tabId) => {
  if (STATE.current.tabId === tabId) {
    stopTiming('tabs.onRemoved');
    STATE.current.tabId = null;
    STATE.current.domain = null;
    recomputeTracking('tabs.onRemoved');
  }
});

/**
 * Handle tab detachment (moved to another window)
 */
chrome.tabs.onDetached.addListener((tabId) => {
  if (STATE.current.tabId === tabId) {
    stopTiming('tabs.onDetached');
    STATE.current.tabId = null;
    STATE.current.domain = null;
    recomputeTracking('tabs.onDetached');
  }
});

// ============================================================================
// MESSAGE HANDLERS
// ============================================================================

/**
 * Handle messages from popup and content scripts
 */
chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  // Popup requests current tracking state
  if (msg?.type === 'getCurrentTracking') {
    const elapsed = (STATE.current.isTiming && STATE.current.startMs)
      ? Math.max(0, Math.floor((Date.now() - STATE.current.startMs) / 1000))
      : 0;
    sendResponse({
      isTiming: STATE.current.isTiming,
      domain: STATE.current.domain,
      elapsedSeconds: elapsed,
      isFocused: STATE.current.isFocused,
      isIdle: STATE.current.isIdle,
      tabId: STATE.current.tabId,
      windowId: STATE.current.windowId,
      startMs: STATE.current.startMs,
      nowMs: Date.now(),
    });
    return true;
  }
  
  // Content script reports user activity
  if (msg?.type === 'userActivity') {
    if (msg.isVisible) {
      STATE.current.lastUserActivity = Date.now();
      
      if (STATE._activityTimeoutId) {
        clearTimeout(STATE._activityTimeoutId);
      }
      
      STATE._activityTimeoutId = setTimeout(() => {
        STATE.current.lastUserActivity = null;
        recomputeTracking('activityTimeout');
      }, 10000);
      
      if (!STATE.current.isFocused) {
        recomputeTracking('userActivity');
      }
    }
    return true;
  }
  
  // Content script reports media playback state
  if (msg?.type === 'mediaActivity') {
    STATE.current.hasMediaPlaying = msg.isPlaying && msg.isVisible;
    
    if (!STATE.current.isFocused) {
      recomputeTracking('mediaActivity');
    }
    return true;
  }
});
