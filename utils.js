// Upload helpers

/**
 * Builds flat records array from storage: one row per (date, domain)
 * Sorted by date, then domain name
 */
async function buildRecords(STORAGE_KEYS) {
	const { [STORAGE_KEYS.STATS]: stats = {} } = await chrome.storage.local.get(STORAGE_KEYS.STATS);
	const days = Object.keys(stats).sort();
	const records = [];
	for (const day of days) {
		const byDomain = stats[day] || {};
		for (const [domain, seconds] of Object.entries(byDomain)) {
			records.push({ date: day, domain, seconds });
		}
	}
	records.sort((a, b) => a.date === b.date ? a.domain.localeCompare(b.domain) : a.date.localeCompare(b.date));
	return records;
}

/**
 * Uploads tracking data to configured server
 * Returns [success, message] tuple
 */
async function uploadData(STORAGE_KEYS, nowIso, safeText) {
    const conf = await chrome.storage.local.get([STORAGE_KEYS.SERVER_UPLOAD_URL, STORAGE_KEYS.SERVER_UPLOAD_PASSWORD, STORAGE_KEYS.DEVICE_NAME]);
    const serverUploadUrl = conf[STORAGE_KEYS.SERVER_UPLOAD_URL];
    const serverUploadPassword = conf[STORAGE_KEYS.SERVER_UPLOAD_PASSWORD];
    const deviceName = conf[STORAGE_KEYS.DEVICE_NAME];
    
    if (!serverUploadUrl) {
        return [false, 'No server upload url configured'];
    }

    if (!serverUploadPassword) {
        return [false, 'No server upload password configured'];
    }

    if (!deviceName) {
        return [false, 'No device name configured'];
    }

    const records = await buildRecords(STORAGE_KEYS);
    
    if (records.length === 0) {
        return [false, 'No data to upload yet. Start browsing to track time!'];
    }
    
    const data = records.map(record => ({
        date: record.date,
        domain: record.domain,
        duration: record.seconds
    }));

    const payload = {
        deviceName,
        data
    };

    try {
        const res = await fetch(serverUploadUrl, {
            method: 'POST',
            headers: { 
                'Content-Type': 'application/json',
                'password': serverUploadPassword
            },
            body: JSON.stringify(payload),
        });
        if (!res.ok) {
            return [false, `Server returned non-OK ${res.status} ${await safeText(res)}`];
        }
        
        // Clear all tracking data after successful upload
        await chrome.storage.local.set({ 
            [STORAGE_KEYS.STATS]: {},
            [STORAGE_KEYS.LAST_UPLOAD_TIME]: nowIso() 
        });
        
        return [true, `Success, sent ${data.length} records. Local data cleared.`];
    } catch (e) {
        return [false, `Error: ${e}`];
    }
}

export { buildRecords, uploadData };
