# Web Time Tracker

A Chrome extension that intelligently tracks time spent on websites.

## Features

- **Smart tracking**: Tracks time only when you're actively using websites
- **Pie chart data visualization**: View top 10 domains by total duration with color-coded segments
- **Line chart data visualization**: Track daily usage patterns with hours-per-day graph
- **Local Storage**: All data stored locally in Chrome
- **External Server Upload**: Optional automatic uploads to your own server every 12 hours

## Installation

1. Download or clone this repository
2. Open Chrome and navigate to `chrome://extensions/`
3. Enable "Developer mode" (toggle in top-right corner)
4. Click "Load unpacked"
5. Select the extension directory

## Usage

### Popup View
Click the extension icon next to the URL bar (if pinned) or in extensions menu (puzzle icon) to see:
- Currently tracked domain with session time
- Today's total time for the current domain
- List of all domains visited today with durations
- Today's overall total time

### Options Page
Right-click the extension icon → Options (or click "Options" link in popup)

#### Actions
- **Show Pie Chart**: View top 10 domains by total time across all days
- **Show Line Chart**: View daily usage patterns (hours per day)
- **Import JSON**: Load tracking data from a JSON file (merges with existing data)
- **Export JSON**: Download all tracking data as JSON file
- **Reset Data**: Clear all stored tracking data

## Import/Export JSON Format

Both import and export use the same JSON format - an array of records:

```json
[
  {
    "date": "2025-08-27",
    "domain": "github.com",
    "seconds": 3600
  },
  {
    "date": "2025-08-27",
    "domain": "stackoverflow.com",
    "seconds": 1800
  },
  {
    "date": "2025-08-28",
    "domain": "example.com",
    "seconds": 900
  }
]
```

| Field     | Type   | Description                         |
| --------- | ------ | ----------------------------------- |
| `date`    | string | Date in `YYYY-MM-DD` format (UTC)   |
| `domain`  | string | Website domain (e.g., `github.com`) |
| `seconds` | number | Time spent in seconds               |

**Import behavior**: When importing, data is **merged** with existing data. If a record for the same date and domain already exists, the seconds are added together.

#### Gathered Data
- View all tracked entries (date, domain, duration)
- See total entry count
- Scrollable table with all historical data

#### External Server Upload
Enable checkbox to use external server for data backup:
- **Server Upload URL**: Your server endpoint (e.g., `https://example.com/api/web-time-tracker/data`)
- **Server Upload Password**: Authentication password sent in request headers
- **Device Name**: Identifier for this device in uploaded data
- **Automatic Upload**: Runs every 12 hours automatically
- **Manual Upload**: Click "Upload Data" button anytime

## How Tracking Works

The extension tracks time when **ALL** of these conditions are met:

1. **Valid Page**: HTTP or HTTPS websites only (not chrome://, file://, etc.)
2. **System Active**: Computer is not idle or locked
3. **At least ONE of**:
   - Chrome window is focused
   - Recent user activity (within last 10 seconds) on visible tab
   - Media playing (video/audio) AND tab is visible

### Tracking Stops When:
- Switch to different app (unless media playing or recent activity)
- System goes idle/locked
- Tab becomes hidden/minimized
- Navigate to non-HTTP(S) page
- No activity for 10+ seconds (if not focused and no media)
- Media pauses or tab becomes hidden

## Data Storage

Data is stored locally in `chrome.storage.local` with this structure:

```json
{
  "statsByDay": {
    "2025-11-27": {
      "example.com": 3600,
      "github.com": 1800
    },
    "2025-11-28": {
      "stackoverflow.com": 2400
    }
  }
}
```

Times are stored in **seconds** per domain per UTC day.

## Server Upload Format

When uploading to an external server, data is sent as POST request:

**Headers:**
- `Content-Type: application/json`
- `password: <your-password>`

**Body:**
```json
{
  "deviceName": "My Laptop",
  "data": [
    {
      "date": "2025-11-27",
      "domain": "example.com",
      "duration": 3600
    }
  ]
}
```

## Development

### Debug Service Worker
To see console logs from background.js:
1. Go to `chrome://extensions/`
2. Find "Web Time Tracker"
3. Click "service worker" link
4. Developer console will open with background script logs

### File Structure
- `background.js` - Service worker handling time tracking logic
- `content.js` - Content script for user activity detection
- `popup.html/js` - Extension popup interface
- `options.html/js` - Settings and data visualization page
- `utils.js` - Shared utilities for data processing and upload
- `manifest.json` - Extension configuration (Manifest V3)

### Key Components

**Activity Detection (`content.js`):**
- Throttled event listeners (500ms) for user interactions
- Media playback detection every 2 seconds
- Page visibility API integration

**Tracking Logic (`background.js`):**
- State management with focus, idle, and activity tracking
- UTC day boundary handling for accurate daily stats
- Automatic upload scheduling via chrome.alarms

**Data Visualization (`options.js`):**
- Canvas-based pie chart with donut design
- Line chart with gradient colors and grid
- High DPI support for crisp rendering

## Privacy

- **All data stored locally** in your browser
- **No telemetry or analytics** sent to third parties
- **Optional server upload** only if you configure it
- **You control your data** with export and reset options

## License

See LICENSE file for details.

## Contributing

Contributions are welcome! Please feel free to submit issues or pull requests.
