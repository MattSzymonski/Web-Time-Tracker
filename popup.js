const STORAGE_KEY = 'statsByDay';

/**
 * Returns today's date key in YYYY-MM-DD format
 */
function todayKey() {
  return new Date().toISOString().slice(0, 10);
}

/**
 * Formats seconds into human-readable time (hours, minutes)
 * Shows seconds only if time is less than 1 minute
 */
function fmt(sec) {
  const h = Math.floor(sec / 3600);
  const m = Math.floor((sec % 3600) / 60);
  const s = Math.floor(sec % 60);
  const parts = [];
  if (h) parts.push(`${h} h`);
  if (m) parts.push(`${m} min`);
  if (!h && !m) parts.push(`${s} sec`);
  return parts.join(' ');
}

/**
 * Formats seconds into compact time string always showing seconds
 */
function fmtWithSeconds(sec) {
  const h = Math.floor(sec / 3600);
  const m = Math.floor((sec % 3600) / 60);
  const s = Math.floor(sec % 60);
  const parts = [];
  if (h) parts.push(`${h}h`);
  if (m) parts.push(`${m}min`);
  parts.push(`${s}sec`);
  return parts.join(' ');
}

/**
 * Renders the popup with current tracking status and today's statistics
 */
async function render() {
  const day = todayKey();
  const { [STORAGE_KEY]: stats = {} } = await chrome.storage.local.get(STORAGE_KEY);
  const map = stats[day] || {};

  const current = await chrome.runtime.sendMessage({ type: 'getCurrentTracking' }).catch(() => null);
  if (current?.domain && current?.elapsedSeconds && current?.elapsedSeconds > 0) {
    map[current.domain] = (map[current.domain] || 0) + current.elapsedSeconds;
  }

  const tbody = document.getElementById('rows');
  tbody.innerHTML = '';

  let total = 0;
  const entries = Object.entries(map).sort((a, b) => b[1] - a[1]);
  for (const [domain, seconds] of entries) {
    total += seconds;
    const tr = document.createElement('tr');
    tr.innerHTML = `<td class="domain-cell">${domain}</td><td>${fmt(seconds)}</td>`;
    tbody.appendChild(tr);
  }

  document.getElementById('total').textContent = `${fmtWithSeconds(total)}`;

  const currentEl = document.getElementById('current');
  if (current?.domain) {
    let duration = '';
    if (current?.elapsedSeconds && current.elapsedSeconds > 0) {
      duration = ` (${fmtWithSeconds(current.elapsedSeconds)})`;
    }
    const domainTotal = map[current.domain] || 0;
    currentEl.innerHTML = `<span style="display: flex; justify-content: space-between; align-items: center; width: 100%;"><span>Time-tracking: <b>${current.domain}</b></span><span style="margin-left: 16px; color: #9b9b9bff; white-space: nowrap;">${fmtWithSeconds(domainTotal)}</span></span>`;
  } else {
    currentEl.textContent = 'Not tracking right now.';
  }
}

render();
setInterval(render, 1000);
