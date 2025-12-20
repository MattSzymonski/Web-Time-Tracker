// Options page for TimeTracker Chrome Extension
// Handles settings, data visualization, and exports

import { uploadData as uploadDataUtil } from './utils.js';
import { buildRecords } from './utils.js';

const STORAGE_KEYS = {
    STATS: 'statsByDay',
    LAST_UPLOAD_TIME: 'lastUploadTime',
    SERVER_UPLOAD_URL: 'serverUploadUrl',
    SERVER_UPLOAD_PASSWORD: 'serverUploadPassword',
    DEVICE_NAME: 'deviceName',
    USE_EXTERNAL_SERVER: 'useExternalServer',
};

// ============================================================================
// DATA LOADING
// ============================================================================

/**
 * Loads all tracking statistics from storage
 * Returns object with structure: { "YYYY-MM-DD": { "domain.com": seconds } }
 */
async function loadStats() {
    const { [STORAGE_KEYS.STATS]: stats = {} } = await chrome.storage.local.get(STORAGE_KEYS.STATS);
    return stats; // { day: { domain: seconds } }
}

/**
 * Formats seconds into human-readable time string (e.g., "2h 30min 15sec")
 */
function formatTime(seconds) {
    const hours = Math.floor(seconds / 3600);
    const minutes = Math.floor((seconds % 3600) / 60);
    const secs = seconds % 60;

    const parts = [];
    if (hours > 0) parts.push(`${hours}h`);
    if (minutes > 0) parts.push(`${minutes}min`);
    if (secs > 0 || parts.length === 0) parts.push(`${secs}sec`);

    return parts.join(' ');
}

// ============================================================================
// UI RENDERING
// ============================================================================

/**
 * Renders the main data table showing all tracking entries
 * Shows entry count and all stored data
 */
async function render() {
    const stats = await loadStats();
    const days = Object.keys(stats).sort();
    const tbody = document.getElementById('rows');
    tbody.innerHTML = '';

    const allRows = [];
    for (const day of days) {
        const byDomain = stats[day] || {};
        for (const [domain, seconds] of Object.entries(byDomain)) {
            allRows.push({ date: day, domain, seconds });
        }
    }

    // Update entry count
    const entryCount = document.getElementById('entryCount');
    if (entryCount) {
        entryCount.textContent = `${allRows.length} ${allRows.length === 1 ? 'entry' : 'entries'}`;
    }

    // Show only first 10 entries
    const rowsToShow = allRows.slice(0, 10);
    for (const row of rowsToShow) {
        const tr = document.createElement('tr');
        tr.innerHTML = `<td>${row.date}</td><td>${row.domain}</td><td>${formatTime(row.seconds)}</td>`;
        tbody.appendChild(tr);
    }

    if (allRows.length > 10) {
        const tr = document.createElement('tr');
        tr.innerHTML = `<td colspan="3" style="text-align: center; font-style: italic; color: #999;">... and ${allRows.length - 10} more entries (scroll to see all)</td>`;
        tbody.appendChild(tr);

        tbody.innerHTML = '';
        for (const row of allRows) {
            const tr = document.createElement('tr');
            tr.innerHTML = `<td>${row.date}</td><td>${row.domain}</td><td>${formatTime(row.seconds)}</td>`;
            tbody.appendChild(tr);
        }
    }
}

/**
 * Updates the last upload timestamp display
 */
async function renderLastUploadTime() {
    const { [STORAGE_KEYS.LAST_UPLOAD_TIME]: lastUploadTime } = await chrome.storage.local.get(STORAGE_KEYS.LAST_UPLOAD_TIME);
    const target =
        document.getElementById('lastUploadTime') ||
        // fallback: the second .info-text inside the "Data Upload Info" line
        document.querySelector('.section h3 + div .info-text:nth-of-type(2)');

    if (!target) return;

    if (!lastUploadTime) {
        target.textContent = '—';
        target.title = 'No uploads yet';
        return;
    }

    const d = new Date(lastUploadTime);
    target.textContent = d.toLocaleString();
    target.title = lastUploadTime;
}

// ---------- Import JSON ----------
// ============================================================================
// DATA IMPORT
// ============================================================================

/**
 * Imports tracking data from JSON file
 * Expected format: [{ "date": "YYYY-MM-DD", "domain": "example.com", "seconds": 123 }, ...]
 */
async function importJson() {
    const fileInput = document.getElementById('importJsonFile');
    if (fileInput) {
        fileInput.click();
    }
}

/**
 * Handles the file selection and imports the data
 */
async function handleImportFile(event) {
    const file = event.target.files[0];
    if (!file) return;

    try {
        const text = await file.text();
        const records = JSON.parse(text);

        if (!Array.isArray(records)) {
            throw new Error('JSON must be an array of records');
        }

        // Validate records
        for (const record of records) {
            if (!record.date || !record.domain || typeof record.seconds !== 'number') {
                throw new Error('Each record must have date, domain, and seconds fields');
            }
        }

        // Load existing stats
        const stats = await loadStats();

        // Merge imported data with existing data
        for (const record of records) {
            const { date, domain, seconds } = record;
            if (!stats[date]) {
                stats[date] = {};
            }
            // Add to existing time (or set if domain doesn't exist)
            stats[date][domain] = (stats[date][domain] || 0) + seconds;
        }

        // Save merged data
        await chrome.storage.local.set({ [STORAGE_KEYS.STATS]: stats });

        // Clear the file input so the same file can be imported again
        event.target.value = '';

        // Refresh the display
        await render();

        showNotification(`Successfully imported ${records.length} records!`);
    } catch (error) {
        console.error('Import error:', error);
        alert(`Error importing JSON: ${error.message}`);
        event.target.value = '';
    }
}

/**
 * Shows a notification popup
 */
function showNotification(message) {
    const popup = document.createElement("div");
    popup.textContent = message;
    Object.assign(popup.style, {
        position: "fixed",
        bottom: "30px",
        left: "50%",
        transform: "translateX(-50%)",
        background: "#202020ff",
        color: "white",
        padding: "10px 20px",
        borderRadius: "8px",
        fontSize: "14px",
        boxShadow: "0 4px 8px rgba(0,0,0,0.3)",
        opacity: "0",
        transition: "opacity 0.3s ease",
        zIndex: "9999",
    });
    document.body.appendChild(popup);
    requestAnimationFrame(() => (popup.style.opacity = "1"));
    setTimeout(() => {
        popup.style.opacity = "0";
        setTimeout(() => popup.remove(), 500);
    }, 1500);
}

// ---------- Export JSON ----------
// ============================================================================
// DATA EXPORT
// ============================================================================

/**
 * Exports all tracking data as JSON file
 */
async function exportJson() {
    console.log("Exporting all JSON");
    const stats = await loadStats();
    const days = Object.keys(stats).sort();

    const rows = [];
    for (const day of days) {
        const byDomain = stats[day] || {};
        for (const [domain, seconds] of Object.entries(byDomain)) {
            rows.push({ date: day, domain, seconds });
        }
    }

    rows.sort((a, b) =>
        a.date === b.date ? a.domain.localeCompare(b.domain) : a.date.localeCompare(b.date)
    );

    download(`domain-time.json`, JSON.stringify(rows, null, 2));
}

/**
 * Triggers browser download of a text file
 */
function download(filename, content) {
    const blob = new Blob([content], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
}

// ---------- Pie Chart ----------
// ============================================================================
// DATA VISUALIZATION - PIE CHART
// ============================================================================

/**
 * Shows the pie chart modal
 */
function showPieChart() {
    const modal = document.getElementById('chartModal');
    if (modal) modal.classList.add('show');
    renderPieChart();
}

/**
 * Renders pie chart visualization of top 10 domains
 * Uses canvas 2D with DPI scaling for crisp rendering
 * Shows donut chart with gaps and pastel colors
 */
async function renderPieChart() {
    const stats = await loadStats();

    // Get date range
    const days = Object.keys(stats).sort();
    let dateRangeText = '';
    if (days.length > 0) {
        const formatDate = (dateStr) => {
            const [year, month, day] = dateStr.split('-');
            return `${day}.${month}.${year}`;
        };
        const firstDate = formatDate(days[0]);
        const lastDate = formatDate(days[days.length - 1]);
        dateRangeText = days.length === 1 ? firstDate : `${firstDate} - ${lastDate}`;
    }

    // Update date range display
    const dateRangeEl = document.getElementById('chartDateRange');
    if (dateRangeEl) {
        dateRangeEl.textContent = dateRangeText;
    }

    // Aggregate all domains across all days
    const domainTotals = {};
    for (const day of Object.keys(stats)) {
        const byDomain = stats[day] || {};
        for (const [domain, seconds] of Object.entries(byDomain)) {
            domainTotals[domain] = (domainTotals[domain] || 0) + seconds;
        }
    }

    // Sort and get top 10
    const sortedDomains = Object.entries(domainTotals)
        .sort((a, b) => b[1] - a[1])
        .slice(0, 10);

    if (sortedDomains.length === 0) {
        alert('No data to display');
        const modal = document.getElementById('chartModal');
        if (modal) modal.classList.remove('show');
        return;
    }

    const labels = sortedDomains.map(([domain]) => domain);
    const data = sortedDomains.map(([, seconds]) => seconds);

    // Generate colors with better variety
    const colors = generateColors(labels.length);

    // Draw pie chart
    const canvas = document.getElementById('pieChart');
    if (!canvas) return;

    const ctx = canvas.getContext('2d');
    const dpr = window.devicePixelRatio || 1;
    const displayWidth = 500;
    const displayHeight = 500;

    // Set actual canvas size (with DPI scaling)
    canvas.width = displayWidth * dpr;
    canvas.height = displayHeight * dpr;
    // Set display size
    canvas.style.width = displayWidth + 'px';
    canvas.style.height = displayHeight + 'px';
    // Scale context to match DPI
    ctx.scale(dpr, dpr);

    // Clear canvas
    ctx.clearRect(0, 0, displayWidth, displayHeight);

    // Calculate total
    const total = data.reduce((sum, val) => sum + val, 0);

    // Draw pie slices with shadow
    const centerX = displayWidth / 2;
    const centerY = displayHeight / 2;
    const radius = Math.min(displayWidth, displayHeight) / 2.8;

    let currentAngle = -Math.PI / 2; // Start at top

    // Draw shadow
    ctx.shadowColor = 'rgba(0, 0, 0, 0.3)';
    ctx.shadowBlur = 15;
    ctx.shadowOffsetX = 0;
    ctx.shadowOffsetY = 5;

    const gapAngle = 0.01; // Gap between slices in radians

    data.forEach((value, index) => {
        const sliceAngle = (value / total) * 2 * Math.PI - gapAngle;

        // Draw slice
        ctx.beginPath();
        ctx.moveTo(centerX, centerY);
        ctx.arc(centerX, centerY, radius, currentAngle, currentAngle + sliceAngle);
        ctx.closePath();
        ctx.fillStyle = colors[index];
        ctx.fill();

        currentAngle += sliceAngle + gapAngle;
    });

    // Reset shadow for border
    ctx.shadowColor = 'transparent';
    ctx.shadowBlur = 0;
    ctx.shadowOffsetX = 0;
    ctx.shadowOffsetY = 0;

    // Draw center circle for donut effect
    ctx.beginPath();
    ctx.arc(centerX, centerY, radius * 0.5, 0, 2 * Math.PI);
    ctx.fillStyle = '#2d2d2d';
    ctx.fill();

    // Draw total time in center
    ctx.fillStyle = '#ffffff';
    ctx.font = 'bold 18px -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('TOTAL TIME', centerX, centerY - 15);

    ctx.font = 'bold 24px -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif';
    ctx.fillText(formatTime(total), centerX, centerY + 15);

    // Render HTML legend
    renderChartLegend(labels, data, colors, total);
}

/**
 * Renders HTML legend below pie chart
 * Displays domain names, percentages, and durations in a grid layout
 */
function renderChartLegend(labels, data, colors, total) {
    const legendContainer = document.getElementById('chartLegend');
    if (!legendContainer) return;

    legendContainer.innerHTML = '';

    labels.forEach((label, index) => {
        const percentage = ((data[index] / total) * 100).toFixed(1);
        const timeText = formatTime(data[index]);

        const item = document.createElement('div');
        item.className = 'legend-item';

        const colorBox = document.createElement('div');
        colorBox.className = 'legend-color';
        colorBox.style.backgroundColor = colors[index];

        const textContainer = document.createElement('div');
        textContainer.className = 'legend-text';

        const domainSpan = document.createElement('div');
        domainSpan.className = 'legend-domain';
        domainSpan.textContent = label;

        const statsSpan = document.createElement('div');
        statsSpan.className = 'legend-stats';
        statsSpan.textContent = `${percentage}% • ${timeText}`;

        textContainer.appendChild(domainSpan);
        textContainer.appendChild(statsSpan);
        item.appendChild(colorBox);
        item.appendChild(textContainer);
        legendContainer.appendChild(item);
    });
}

/**
 * Generates pastel color palette for charts
 */
function generateColors(count) {
    const colors = [
        '#f74654ff', '#ffa56aff', '#69ecbcff', '#728becff', '#be7ff8ff',
        '#f5b66eff', '#63e6b6ff', '#69abf7ff', '#f36eb1ff', '#f3c35aff'
    ];
    return colors.slice(0, count);
}

function closeModal() {
    const modal = document.getElementById('chartModal');
    if (modal) modal.classList.remove('show');
}

function closeLineChartModal() {
    const modal = document.getElementById('lineChartModal');
    if (modal) modal.classList.remove('show');
}

// ---------- Line Chart ----------
// ============================================================================
// DATA VISUALIZATION - LINE CHART
// ============================================================================

/**
 * Shows the line chart modal
 */
function showLineChart() {
    const modal = document.getElementById('lineChartModal');
    if (modal) modal.classList.add('show');
    renderLineChart();
}

/**
 * Renders line chart showing hours per day over time
 * Features gradient colors, grid lines, and rotated x-axis labels
 */
async function renderLineChart() {
    const stats = await loadStats();

    // Get all days sorted
    const days = Object.keys(stats).sort();

    if (days.length === 0) {
        alert('No data to display');
        const modal = document.getElementById('lineChartModal');
        if (modal) modal.classList.remove('show');
        return;
    }

    // Calculate total hours per day
    const hoursPerDay = days.map(day => {
        const byDomain = stats[day] || {};
        const totalSeconds = Object.values(byDomain).reduce((sum, sec) => sum + sec, 0);
        return totalSeconds / 3600; // Convert to hours
    });

    // Format dates for display
    const labels = days.map(day => {
        const [year, month, dayNum] = day.split('-');
        return `${dayNum}.${month}`;
    });

    // Update date range display
    const formatDate = (dateStr) => {
        const [year, month, day] = dateStr.split('-');
        return `${day}.${month}.${year}`;
    };
    const dateRangeEl = document.getElementById('lineChartDateRange');
    if (dateRangeEl) {
        const firstDate = formatDate(days[0]);
        const lastDate = formatDate(days[days.length - 1]);
        dateRangeEl.textContent = days.length === 1 ? firstDate : `${firstDate} - ${lastDate}`;
    }

    // Draw line chart
    const canvas = document.getElementById('lineChart');
    if (!canvas) return;

    const ctx = canvas.getContext('2d');
    const dpr = window.devicePixelRatio || 1;
    const displayWidth = 650;
    const displayHeight = 400;

    // Set actual canvas size (with DPI scaling)
    canvas.width = displayWidth * dpr;
    canvas.height = displayHeight * dpr;
    canvas.style.width = displayWidth + 'px';
    canvas.style.height = displayHeight + 'px';
    ctx.scale(dpr, dpr);

    // Clear canvas
    ctx.clearRect(0, 0, displayWidth, displayHeight);

    // Chart dimensions
    const padding = { top: 40, right: 40, bottom: 60, left: 60 };
    const chartWidth = displayWidth - padding.left - padding.right;
    const chartHeight = displayHeight - padding.top - padding.bottom;

    // Find max value for scaling
    const maxHours = Math.max(...hoursPerDay);
    const yMax = Math.ceil(maxHours * 1.1); // Add 10% padding

    // Draw grid lines and Y axis labels
    ctx.strokeStyle = '#404040';
    ctx.lineWidth = 1;
    ctx.fillStyle = '#999';
    ctx.font = '12px -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif';
    ctx.textAlign = 'right';
    ctx.textBaseline = 'middle';

    const gridLines = 5;
    for (let i = 0; i <= gridLines; i++) {
        const y = padding.top + (chartHeight * i / gridLines);
        const value = yMax - (yMax * i / gridLines);

        // Grid line
        ctx.beginPath();
        ctx.moveTo(padding.left, y);
        ctx.lineTo(padding.left + chartWidth, y);
        ctx.stroke();

        // Y label
        ctx.fillText(value.toFixed(1) + 'h', padding.left - 10, y);
    }

    // Draw X axis labels
    ctx.textAlign = 'center';
    ctx.textBaseline = 'top';
    const maxLabels = 15;
    const labelStep = Math.ceil(labels.length / maxLabels);

    labels.forEach((label, index) => {
        if (index % labelStep === 0 || index === labels.length - 1) {
            const x = padding.left + (chartWidth * index / (labels.length - 1));
            ctx.save();
            ctx.translate(x, padding.top + chartHeight + 10);
            ctx.rotate(-Math.PI / 4);
            ctx.fillText(label, 0, 0);
            ctx.restore();
        }
    });

    // Draw the line with gradient
    const gradient = ctx.createLinearGradient(0, padding.top, 0, padding.top + chartHeight);
    gradient.addColorStop(0, '#FF9AA2');
    gradient.addColorStop(1, '#C7CEEA');

    ctx.strokeStyle = gradient;
    ctx.lineWidth = 3;
    ctx.lineJoin = 'round';
    ctx.lineCap = 'round';

    // Draw line with shadow
    ctx.shadowColor = 'rgba(0, 0, 0, 0.2)';
    ctx.shadowBlur = 10;
    ctx.shadowOffsetX = 0;
    ctx.shadowOffsetY = 3;

    ctx.beginPath();
    hoursPerDay.forEach((hours, index) => {
        const x = padding.left + (chartWidth * index / (labels.length - 1));
        const y = padding.top + chartHeight - (hours / yMax * chartHeight);

        if (index === 0) {
            ctx.moveTo(x, y);
        } else {
            ctx.lineTo(x, y);
        }
    });
    ctx.stroke();

    // Reset shadow
    ctx.shadowColor = 'transparent';
    ctx.shadowBlur = 0;

    // Draw points
    hoursPerDay.forEach((hours, index) => {
        const x = padding.left + (chartWidth * index / (labels.length - 1));
        const y = padding.top + chartHeight - (hours / yMax * chartHeight);

        ctx.beginPath();
        ctx.arc(x, y, 5, 0, 2 * Math.PI);
        ctx.fillStyle = '#FF9AA2';
        ctx.fill();
        ctx.strokeStyle = '#2d2d2d';
        ctx.lineWidth = 2;
        ctx.stroke();
    });

    // Draw chart title axes labels
    ctx.fillStyle = '#e0e0e0';
    ctx.font = 'bold 13px -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('Date', displayWidth / 2, displayHeight - 10);

    ctx.save();
    ctx.translate(15, displayHeight / 2);
    ctx.rotate(-Math.PI / 2);
    ctx.fillText('Hours', 0, 0);
    ctx.restore();
}

// ---------- Reset ----------
// ============================================================================
// DATA MANAGEMENT
// ============================================================================

/**
 * Clears all tracking data after confirmation
 */
async function resetData() {
    if (confirm('Delete all tracked time data? This cannot be undone.')) {
        await chrome.storage.local.remove(STORAGE_KEYS.STATS);
        await render();
    }
}

// ---------- Upload ----------

/**
 * Uploads tracking data to configured external server
 */
async function uploadData() {
    if (confirm('Upload data?')) {
        const [success, msg] = await uploadDataUtil(STORAGE_KEYS, () => new Date().toISOString(), async (res) => {
            try { return await res.text(); } catch { return '<no-body>'; }
        });

        if (success) {
            alert('Upload successful!\n' + msg);
        } else {
            alert('Upload failed.\n' + msg);
        }
        await render();
    }
}

// ---------- Settings: load & save ----------
// ============================================================================
// SETTINGS MANAGEMENT
// ============================================================================

/**
 * Loads settings from storage and updates UI
 */
async function loadSettings() {
    const {
        [STORAGE_KEYS.SERVER_UPLOAD_URL]: serverUploadUrl = '',
        [STORAGE_KEYS.SERVER_UPLOAD_PASSWORD]: serverUploadPassword = '',
        [STORAGE_KEYS.DEVICE_NAME]: deviceName = '',
        [STORAGE_KEYS.USE_EXTERNAL_SERVER]: useExternalServer = false } =
        await chrome.storage.local.get(
            [STORAGE_KEYS.SERVER_UPLOAD_URL, STORAGE_KEYS.SERVER_UPLOAD_PASSWORD, STORAGE_KEYS.DEVICE_NAME, STORAGE_KEYS.USE_EXTERNAL_SERVER]);

    const serverUrlInput = document.getElementById('serverUploadUrl');
    const serverPasswordInput = document.getElementById('serverUploadPassword');
    const deviceInput = document.getElementById('deviceName');
    const useExternalServerCheckbox = document.getElementById('useExternalServer');
    const serverConfig = document.getElementById('serverConfig');

    if (serverUrlInput) serverUrlInput.value = serverUploadUrl;
    if (serverPasswordInput) serverPasswordInput.value = serverUploadPassword;
    if (deviceInput) deviceInput.value = deviceName;
    if (useExternalServerCheckbox) {
        useExternalServerCheckbox.checked = useExternalServer;
        if (serverConfig) {
            serverConfig.classList.toggle('hidden', !useExternalServer);
        }
    }
}

/**
 * Saves settings to storage and shows confirmation
 */
async function saveSettings() {
    const serverUrlInput = document.getElementById('serverUploadUrl');
    const serverPasswordInput = document.getElementById('serverUploadPassword');
    const deviceNameInput = document.getElementById('deviceName');

    const serverUploadUrl = serverUrlInput?.value.trim() || '';
    const serverUploadPassword = serverPasswordInput?.value.trim() || '';
    const deviceName = deviceNameInput?.value.trim() || '';

    await chrome.storage.local.set({
        [STORAGE_KEYS.SERVER_UPLOAD_URL]: serverUploadUrl,
        [STORAGE_KEYS.SERVER_UPLOAD_PASSWORD]: serverUploadPassword,
        [STORAGE_KEYS.DEVICE_NAME]: deviceName
    });

    console.log('[Options] Saved all settings');
    showSavedPopup();
}

// --- Helper: Small popup confirmation ---
/**
 * Shows temporary "Settings saved" confirmation popup
 */
function showSavedPopup() {
    const popup = document.createElement("div");
    popup.textContent = "Settings saved!";
    Object.assign(popup.style, {
        position: "fixed",
        bottom: "30px",
        left: "50%",
        transform: "translateX(-50%)",
        background: "#202020ff",
        color: "white",
        padding: "10px 20px",
        borderRadius: "8px",
        fontSize: "14px",
        boxShadow: "0 4px 8px rgba(0,0,0,0.3)",
        opacity: "0",
        transition: "opacity 0.3s ease",
        zIndex: "9999",
    });
    document.body.appendChild(popup);
    requestAnimationFrame(() => (popup.style.opacity = "1"));
    setTimeout(() => {
        popup.style.opacity = "0";
        setTimeout(() => popup.remove(), 500);
    }, 1500);
}

// ---------- Wire up ----------
document.addEventListener('DOMContentLoaded', () => {
    // buttons
    const importBtn = document.getElementById('importJson');
    if (importBtn) importBtn.addEventListener('click', importJson);

    const importFileInput = document.getElementById('importJsonFile');
    if (importFileInput) importFileInput.addEventListener('change', handleImportFile);

    const exportBtn = document.getElementById('exportJson');
    if (exportBtn) exportBtn.addEventListener('click', exportJson);

    const resetBtn = document.getElementById('reset');
    if (resetBtn) resetBtn.addEventListener('click', resetData);

    const uploadBtn = document.getElementById('upload');
    if (uploadBtn) uploadBtn.addEventListener('click', uploadData);

    const saveSettingsBtn = document.getElementById('saveSettings');
    if (saveSettingsBtn) saveSettingsBtn.addEventListener('click', saveSettings);

    // pie chart
    const showPieChartBtn = document.getElementById('showPieChart');
    if (showPieChartBtn) showPieChartBtn.addEventListener('click', showPieChart);

    const closeModalBtn = document.getElementById('closeModal');
    if (closeModalBtn) closeModalBtn.addEventListener('click', closeModal);

    // line chart
    const showLineChartBtn = document.getElementById('showLineChart');
    if (showLineChartBtn) showLineChartBtn.addEventListener('click', showLineChart);

    const closeLineChartModalBtn = document.getElementById('closeLineChartModal');
    if (closeLineChartModalBtn) closeLineChartModalBtn.addEventListener('click', closeLineChartModal);

    // Close modals when clicking outside
    const chartModal = document.getElementById('chartModal');
    if (chartModal) {
        chartModal.addEventListener('click', (e) => {
            if (e.target === chartModal) closeModal();
        });
    }

    const lineChartModal = document.getElementById('lineChartModal');
    if (lineChartModal) {
        lineChartModal.addEventListener('click', (e) => {
            if (e.target === lineChartModal) closeLineChartModal();
        });
    }

    // checkbox toggle - save immediately on change
    const useExternalServerCheckbox = document.getElementById('useExternalServer');
    const serverConfig = document.getElementById('serverConfig');
    if (useExternalServerCheckbox && serverConfig) {
        useExternalServerCheckbox.addEventListener('change', async (e) => {
            serverConfig.classList.toggle('hidden', !e.target.checked);
            // Save the checkbox state immediately
            await chrome.storage.local.set({
                [STORAGE_KEYS.USE_EXTERNAL_SERVER]: e.target.checked
            });
        });
    }

    // initial renders
    render();
    renderLastUploadTime();
    loadSettings();
});