import { createCloudSettings } from './cloud-settings.js';

const API_PATH = '/api/v1/tle/amateur';
const EARTH_RADIUS_KM = 6378.137;
const SPEED_OF_LIGHT_KM_S = 299792.458;
const DOPPLER_REFERENCE_HZ = 100_000_000;
const DEFAULT_TRACKED = ['25544', '27607'];
const DEFAULT_MIN_ELEVATION = 35;
const PASS_WINDOW_HOURS = 24;
const PASS_SCAN_STEP_MS = 20_000;
const PASS_LIMIT = 24;
const $ = (id) => document.getElementById(id);

const ui = {
	lat: $('obs-lat'),
	lon: $('obs-lon'),
	alt: $('obs-alt'),
	minEl: $('min-elevation'),
	locate: $('locate'),
	tleStatus: $('tle-status'),
	tleRefresh: $('tle-refresh'),
	grid: $('obs-grid'),
	gridApply: $('grid-apply'),
	tleInput: $('tle-input'),
	tleApply: $('tle-apply'),
	tleError: $('tle-error'),
	syncNote: $('settings-sync-note'),
	syncUpgrade: $('settings-sync-upgrade'),
	utc: $('utc-clock'),
	local: $('local-clock'),
	mapState: $('map-state'),
	mapSelected: $('map-selected'),
	mapNext: $('map-next'),
	listCount: $('list-count'),
	search: $('sat-search'),
	list: $('sat-list'),
	sky: $('sky'),
	skyName: $('sky-name'),
	skyDot: $('sky-dot'),
	skyBelow: $('sky-below'),
	availableSearch: $('available-search'),
	availableList: $('available-list'),
	resetSats: $('reset-sats'),
	trackingTab: $('tracking-tab'),
	passesTab: $('passes-tab'),
	detailId: $('detail-id'),
	details: $('details')
};

let apiBase = '';
let userId = 'anonymous';
let cloudEnabled = false;
let map = null;
let mapReady = false;
let observer = { lat: 55.6761, lon: 12.5683, altM: 0 };
let allRecords = [];
let records = [];
let trackedKeys = [...DEFAULT_TRACKED];
let minElevation = DEFAULT_MIN_ELEVATION;
let snapshots = [];
let selectedKey = '';
let tleLoaded = false;
let tleRevision = 0;
let availableQuery = '';
let nextPassCache = { key: '', at: 0, result: null };
let passCache = { key: '', at: 0, result: null };
let detailView = 'tracking';
let listQuery = '';
const passStates = new Map();
let lastListRender = 0;
const mapLayers = new Map();
let trackLayer = null;
let trackSegments = [];
let observerMarker = null;

function toRadians(value) {
	return (value * Math.PI) / 180;
}

function toDegrees(value) {
	return (value * 180) / Math.PI;
}

function normalizeAzimuth(value) {
	return ((value % 360) + 360) % 360;
}

function formatCall(value) {
	return value;
}

function formatTime(date) {
	if (!date || !Number.isFinite(date.getTime())) return '--';
	return date.toLocaleTimeString(undefined, { hour12: false });
}

function formatDate(date) {
	if (!date || !Number.isFinite(date.getTime())) return '--';
	return date.toLocaleString(undefined, { month: 'short', day: '2-digit', hour: '2-digit', minute: '2-digit', hour12: false });
}

function formatKm(value, digits = 0) {
	return Number.isFinite(value) ? `${value.toFixed(digits)} km` : '--';
}

function formatDuration(seconds) {
	if (!Number.isFinite(seconds)) return '--';
	const mins = Math.floor(seconds / 60);
	const secs = Math.round(seconds % 60);
	return `${mins}m ${String(secs).padStart(2, '0')}s`;
}

function formatElevation(value) {
	return Number.isInteger(value) ? `${value}°` : `${value.toFixed(1)}°`;
}

function formatPassTime(date) {
	if (!date || !Number.isFinite(date.getTime())) return '--';
	return date.toLocaleString(undefined, {
		month: 'short',
		day: '2-digit',
		hour: '2-digit',
		minute: '2-digit',
		hour12: false
	});
}

function setStatus(text, error = false) {
	ui.tleStatus.textContent = text;
	ui.tleStatus.style.color = error ? 'var(--red)' : '';
}

function latLonToGrid(lat, lon) {
	const safeLat = Math.max(-90, Math.min(89.9999, lat));
	const safeLon = ((lon + 180) % 360 + 360) % 360 - 180;
	const lonField = Math.floor((safeLon + 180) / 20);
	const latField = Math.floor((safeLat + 90) / 10);
	const lonWithinField = safeLon + 180 - lonField * 20;
	const latWithinField = safeLat + 90 - latField * 10;
	const lonSquare = Math.floor(lonWithinField / 2);
	const latSquare = Math.floor(latWithinField);
	const lonSub = Math.floor(((lonWithinField - lonSquare * 2) * 60) / 5);
	const latSub = Math.floor(((latWithinField - latSquare) * 60) / 2.5);
	return `${String.fromCharCode(65 + lonField)}${String.fromCharCode(65 + latField)}${lonSquare}${latSquare}${String.fromCharCode(65 + lonSub)}${String.fromCharCode(65 + latSub)}`;
}

function gridToLatLon(grid) {
	const value = grid.trim().toUpperCase();
	if (!/^(?:[A-R]{2})(?:[0-9]{2})?(?:[A-X]{2})?(?:[0-9]{2})?$/.test(value)) {
		throw new Error('grid must look like JO65, JO65AA, or JO65AA12');
	}
	let lon = -180;
	let lat = -90;
	let lonSize = 20;
	let latSize = 10;
	lon += (value.charCodeAt(0) - 65) * lonSize;
	lat += (value.charCodeAt(1) - 65) * latSize;
	if (value.length >= 4) {
		lonSize = 2;
		latSize = 1;
		lon += Number(value[2]) * lonSize;
		lat += Number(value[3]) * latSize;
	}
	if (value.length >= 6) {
		lonSize = 2 / 24;
		latSize = 1 / 24;
		lon += (value.charCodeAt(4) - 65) * lonSize;
		lat += (value.charCodeAt(5) - 65) * latSize;
	}
	if (value.length >= 8) {
		lonSize /= 10;
		latSize /= 10;
		lon += Number(value[6]) * lonSize;
		lat += Number(value[7]) * latSize;
	}
	return { lat: lat + latSize / 2, lon: lon + lonSize / 2 };
}

function storageKey() {
	return `predict.tracked.v1:${userId}`;
}

function observerStorageKey() {
	return `predict.observer.v1:${userId}`;
}

function minElevationStorageKey() {
	return `predict.minElevation.v1:${userId}`;
}

function applyObserverFields() {
	ui.lat.value = observer.lat.toFixed(4);
	ui.lon.value = observer.lon.toFixed(4);
	ui.alt.value = String(Math.round(observer.altM));
	ui.grid.value = latLonToGrid(observer.lat, observer.lon);
}

function loadObserverConfig() {
	try {
		const raw = localStorage.getItem(observerStorageKey());
		if (raw !== null) {
			const parsed = JSON.parse(raw);
			const lat = Number(parsed?.lat);
			const lon = Number(parsed?.lon);
			const altM = Number(parsed?.altM);
			if (Number.isFinite(lat) && lat >= -90 && lat <= 90 && Number.isFinite(lon) && lon >= -180 && lon <= 180) {
				observer = { lat, lon, altM: Number.isFinite(altM) ? altM : 0 };
			}
		}
	} catch {
		// Keep the current observer when local storage is unavailable.
	}
	applyObserverFields();
}

function saveObserverConfig() {
	cloudSettings.scheduleSave();
}

function applyMinElevationField() {
	ui.minEl.value = String(minElevation);
}

function loadMinElevationConfig() {
	minElevation = DEFAULT_MIN_ELEVATION;
	try {
		const raw = localStorage.getItem(minElevationStorageKey());
		const parsed = Number(raw);
		if (raw !== null && Number.isFinite(parsed) && parsed >= 0 && parsed <= 90) {
			minElevation = parsed;
		}
	} catch {
		// Keep the default when local storage is unavailable.
	}
	applyMinElevationField();
}

function saveMinElevationConfig() {
	cloudSettings.scheduleSave();
}

function loadTrackedConfig() {
	try {
		const raw = localStorage.getItem(storageKey());
		if (raw === null) {
			trackedKeys = [...DEFAULT_TRACKED];
			return;
		}
		const parsed = JSON.parse(raw);
		if (Array.isArray(parsed)) {
			trackedKeys = parsed.filter((value) => typeof value === 'string' && /^\d+$/.test(value));
			return;
		}
	} catch {
		// Fall through to defaults.
	}
	trackedKeys = [...DEFAULT_TRACKED];
}

function saveTrackedConfig() {
	cloudSettings.scheduleSave();
}

function saveLocalConfig() {
	try {
		localStorage.setItem(storageKey(), JSON.stringify(trackedKeys));
		localStorage.setItem(observerStorageKey(), JSON.stringify(observer));
		localStorage.setItem(minElevationStorageKey(), String(minElevation));
	} catch {
		// Keep the working copy in memory when storage is unavailable.
	}
}

function applyCloudConfig(data) {
	if (Array.isArray(data.tracked)) {
		trackedKeys = data.tracked.filter((value) => typeof value === 'string' && /^\d+$/.test(value));
	}
	if (data.observer && typeof data.observer === 'object') {
		const lat = Number(data.observer.lat);
		const lon = Number(data.observer.lon);
		const altM = Number(data.observer.altM);
		if (Number.isFinite(lat) && lat >= -90 && lat <= 90 && Number.isFinite(lon) && lon >= -180 && lon <= 180) {
			observer = { lat, lon, altM: Number.isFinite(altM) ? altM : 0 };
		}
	}
	const nextMinElevation = Number(data.minElevation);
	if (Number.isFinite(nextMinElevation) && nextMinElevation >= 0 && nextMinElevation <= 90) {
		minElevation = nextMinElevation;
	}
	applyObserverFields();
	applyMinElevationField();
	resetPassCaches();
	if (allRecords.length) applyTracked();
	renderAvailable();
	tick();
}

const cloudSettings = createCloudSettings({
	schemaVersion: 1,
	snapshot: () => ({
		tracked: [...trackedKeys],
		observer: { ...observer },
		minElevation
	}),
	saveLocal: saveLocalConfig,
	applyRemote: applyCloudConfig,
	onStatus: (enabled) => {
		if (ui.syncNote) ui.syncNote.hidden = enabled;
	}
});
if (ui.syncUpgrade) ui.syncUpgrade.addEventListener('click', () => cloudSettings.openPremium());

function resetPassCaches() {
	nextPassCache = { key: '', at: 0, result: null };
	passCache = { key: '', at: 0, result: null };
}

function applyTracked() {
	records = allRecords.filter((record) => trackedKeys.includes(record.noradId));
	const activeKeys = new Set(records.map((record) => record.key));
	for (const key of passStates.keys()) {
		if (!activeKeys.has(key)) passStates.delete(key);
	}
	if (!records.some((record) => record.key === selectedKey)) {
		const preferred = records.find((record) => /ISS|ZARYA/i.test(record.name)) ??
			records.find((record) => /SO-50|SAUDISAT/i.test(record.name)) ??
			records[0];
		selectedKey = preferred?.key ?? '';
	}
	snapshots = [];
	resetPassCaches();
	if (records.length) tick();
	else renderEmptyState();
}

function renderEmptyState() {
	ui.mapState.textContent = '0 tracked';
	ui.mapSelected.textContent = 'no tracked satellite';
	ui.mapNext.textContent = 'next pass --';
	ui.listCount.textContent = '0';
	ui.list.replaceChildren(
		Object.assign(document.createElement('p'), {
			className: 'empty',
			textContent: 'add a satellite from the configuration panel'
		})
	);
	renderDetails(null, null);
	renderSky(null);
	renderAvailable();
}

function renderAvailable() {
	const query = availableQuery.trim().toLowerCase();
	const available = allRecords
		.filter((record) => !trackedKeys.includes(record.noradId))
		.filter((record) => !query || record.name.toLowerCase().includes(query) || record.noradId.includes(query))
		.slice(0, 80);
	if (!available.length) {
		ui.availableList.replaceChildren(
			Object.assign(document.createElement('div'), {
				className: 'available-empty',
				textContent: allRecords.length ? 'no matching satellites' : 'TLEs not loaded'
			})
		);
		return;
	}
	const fragment = document.createDocumentFragment();
	for (const record of available) {
		const row = document.createElement('button');
		row.type = 'button';
		row.className = 'available-row';
		const name = document.createElement('span');
		name.textContent = `${record.name} · ${record.noradId}`;
		const add = document.createElement('span');
		add.className = 'add';
		add.textContent = '[ + ]';
		row.append(name, add);
		row.addEventListener('click', () => {
			trackedKeys = [...trackedKeys, record.noradId];
			saveTrackedConfig();
			applyTracked();
			renderAvailable();
			void publishSatelliteActivity('satellite.tracked', record);
		});
		fragment.append(row);
	}
	ui.availableList.replaceChildren(fragment);
}

function parseObserver() {
	const lat = Number(ui.lat.value);
	const lon = Number(ui.lon.value);
	const altM = Number(ui.alt.value);
	if (!Number.isFinite(lat) || lat < -90 || lat > 90) {
		ui.tleError.textContent = 'observer latitude must be between -90 and 90';
		return false;
	}
	if (!Number.isFinite(lon) || lon < -180 || lon > 180) {
		ui.tleError.textContent = 'observer longitude must be between -180 and 180';
		return false;
	}
	observer = { lat, lon, altM: Number.isFinite(altM) ? altM : 0 };
	ui.grid.value = latLonToGrid(observer.lat, observer.lon);
	ui.tleError.textContent = '';
	saveObserverConfig();
	resetPassCaches();
	return true;
}

function publishSatelliteActivity(kind, record) {
	if (!apiBase) return;
	const body = {
		kind,
		subjectKey: record.noradId,
		payload: {
			noradId: record.noradId,
			satelliteName: record.name
		}
	};
	void fetch(`${apiBase}/api/v1/connect/activity`, {
		method: 'POST',
		credentials: 'include',
		headers: { 'Content-Type': 'application/json' },
		body: JSON.stringify(body)
	}).catch(() => undefined);
}

function parseMinElevation() {
	const value = Number(ui.minEl.value);
	if (!Number.isFinite(value) || value < 0 || value > 90) {
		ui.tleError.textContent = 'minimum elevation must be between 0 and 90';
		ui.minEl.value = String(minElevation);
		return false;
	}
	minElevation = value;
	applyMinElevationField();
	ui.tleError.textContent = '';
	saveMinElevationConfig();
	resetPassCaches();
	return true;
}

function observerGeodetic() {
	return {
		longitude: toRadians(observer.lon),
		latitude: toRadians(observer.lat),
		height: observer.altM / 1000
	};
}

function parseTles(text) {
	const lines = text.split(/\r?\n/).map((line) => line.trimEnd());
	const parsed = [];
	for (let index = 0; index < lines.length; index += 1) {
		if (!lines[index].startsWith('1 ') || !lines[index + 1]?.startsWith('2 ')) continue;
		const line1 = lines[index];
		const line2 = lines[index + 1];
		if (line1.length < 69 || line2.length < 69) continue;
		const name = lines[index - 1]?.trim() || `NORAD ${line1.slice(2, 7).trim()}`;
		try {
			const satrec = satellite.twoline2satrec(line1, line2);
			if (satrec.error) continue;
			parsed.push({
				key: `${name}:${line1.slice(2, 7).trim()}`,
				name,
				noradId: line1.slice(2, 7).trim(),
				line1,
				line2,
				satrec,
				meanMotion: Number(line2.slice(52, 63)),
				meanAnomaly: Number(line2.slice(43, 51)),
				epoch: tleEpoch(line1)
			});
			index += 1;
		} catch {
			// Ignore malformed TLE pairs and keep loading the rest.
		}
	}
	return parsed;
}

function tleEpoch(line1) {
	const year = Number(line1.slice(18, 20));
	const day = Number(line1.slice(20, 32));
	if (!Number.isFinite(year) || !Number.isFinite(day)) return null;
	const fullYear = year < 57 ? 2000 + year : 1900 + year;
	return new Date(Date.UTC(fullYear, 0, 1) + (day - 1) * 86400000);
}

function setTleSource(text, source) {
	allRecords = parseTles(text);
	if (!allRecords.length) {
		setStatus('no valid TLEs found', true);
		ui.tleError.textContent = 'No valid 2-line or 3-line TLE elements were found.';
		return;
	}
	tleLoaded = true;
	tleRevision += 1;
	ui.tleError.textContent = '';
	resetPassCaches();
	applyTracked();
	setStatus(`${records.length} tracked of ${allRecords.length} · ${source}`);
	renderAvailable();
}

async function loadAmateurTles() {
	if (!apiBase) {
		setStatus('waiting for shell bridge');
		return;
	}
	setStatus('loading amateur TLEs...');
	ui.tleError.textContent = '';
	try {
		const response = await fetch(`${apiBase}${API_PATH}`, { cache: 'no-store' });
		if (!response.ok) throw new Error(`TLE source returned ${response.status}`);
		const text = await response.text();
		setTleSource(text, 'Celestrak amateur');
	} catch (error) {
		setStatus('TLE refresh failed', true);
		ui.tleError.textContent = `${error instanceof Error ? error.message : String(error)}. Paste current TLEs below.`;
	}
}

function selectedRecord() {
	return records.find((record) => record.key === selectedKey) ?? records[0] ?? null;
}

function snapshotFor(record, now, observerEcf, sun) {
	const pv = satellite.propagate(record.satrec, now);
	if (!pv?.position || !pv?.velocity) return null;
	if (record.satrec.error) return null;
	const gmst = satellite.gstime(now);
	const geo = satellite.eciToGeodetic(pv.position, gmst);
	const positionEcf = satellite.eciToEcf(pv.position, gmst);
	const velocityEcf = satellite.eciToEcf(pv.velocity, gmst);
	const look = satellite.ecfToLookAngles(observerGeodetic(), positionEcf);
	const factor = satellite.dopplerFactor(observerEcf, positionEcf, velocityEcf);
	const velocity = Math.sqrt(pv.velocity.x ** 2 + pv.velocity.y ** 2 + pv.velocity.z ** 2);
	const shadow = satellite.shadowFraction(sun.rsun, pv.position);
	return {
		record,
		now,
		positionEci: pv.position,
		velocityEci: pv.velocity,
		geo: {
			lat: satellite.degreesLat(geo.latitude),
			lon: satellite.degreesLong(geo.longitude),
			alt: geo.height
		},
		look: {
			az: normalizeAzimuth(toDegrees(look.azimuth)),
			el: toDegrees(look.elevation),
			range: look.rangeSat
		},
		factor,
		velocity,
		shadow
	};
}

function updateSnapshots(now) {
	if (!records.length) return;
	const observerEcf = satellite.geodeticToEcf(observerGeodetic());
	const sun = satellite.sunPos(satellite.jday(now));
	const next = [];
	for (const record of records) {
		const snapshot = snapshotFor(record, now, observerEcf, sun);
		if (snapshot) {
			next.push(snapshot);
			const wasUp = passStates.get(record.key);
			const isUp = snapshot.look.el > 0;
			if (wasUp === true && !isUp) {
				void publishSatelliteActivity('satellite.pass_completed', record);
			}
			passStates.set(record.key, isUp);
		}
	}
	snapshots = next;
	if (!records.some((record) => record.key === selectedKey) && records[0]) selectedKey = records[0].key;
}

function updateClock(now) {
	ui.utc.textContent = `${now.toISOString().slice(11, 19)} UTC`;
	ui.local.textContent = formatTime(now);
}

function lookAt(record, date) {
	const pv = satellite.propagate(record.satrec, date);
	if (!pv?.position || record.satrec.error) return null;
	const gmst = satellite.gstime(date);
	const positionEcf = satellite.eciToEcf(pv.position, gmst);
	const look = satellite.ecfToLookAngles(observerGeodetic(), positionEcf);
	return {
		az: normalizeAzimuth(toDegrees(look.azimuth)),
		el: toDegrees(look.elevation),
		range: look.rangeSat
	};
}

function findPasses(record, now) {
	const step = PASS_SCAN_STEP_MS;
	const start = now.getTime();
	const end = start + PASS_WINDOW_HOURS * 60 * 60 * 1000;
	const passes = [];
	let active = null;
	for (let time = start; time <= end; time += step) {
		const date = new Date(time);
		const look = lookAt(record, date);
		if (!look) break;
		const up = look.el > 0;
		if (up) {
			if (!active) {
				active = { aos: date, aosAz: look.az, maxEl: look.el, maxAt: date, maxAz: look.az };
			} else if (look.el > active.maxEl) {
				active.maxEl = look.el;
				active.maxAt = date;
				active.maxAz = look.az;
			}
		} else if (active) {
			active.los = date;
			active.losAz = look.az;
			active.duration = (date.getTime() - active.aos.getTime()) / 1000;
			passes.push(active);
			active = null;
		}
	}
	if (active) {
		active.los = new Date(end);
		active.losAz = active.maxAz;
		active.duration = (end - active.aos.getTime()) / 1000;
		passes.push(active);
	}
	return passes;
}

function nextPass(record, now) {
	const cacheKey = `${record.key}:${observer.lat.toFixed(4)}:${observer.lon.toFixed(4)}:${Math.round(observer.altM)}:${minElevation}:${tleRevision}:${Math.floor(now.getTime() / 15000)}`;
	if (nextPassCache.key === cacheKey) return nextPassCache.result;
	const step = PASS_SCAN_STEP_MS;
	const start = now.getTime();
	const end = start + PASS_WINDOW_HOURS * 60 * 60 * 1000;
	let wasUp = false;
	let aos = null;
	let maxEl = -90;
	let maxAt = 0;
	let result = null;
	for (let time = start; time <= end; time += step) {
		const date = new Date(time);
		const look = lookAt(record, date);
		if (!look) break;
		const up = look.el > 0;
		if (!wasUp && up) {
			aos = date;
			maxEl = look.el;
			maxAt = time;
		} else if (aos && up && look.el > maxEl) {
			maxEl = look.el;
			maxAt = time;
		} else if (aos && !up) {
			if (maxEl >= minElevation) {
				result = { aos, los: date, maxEl, maxAt: new Date(maxAt), duration: (time - aos.getTime()) / 1000 };
				break;
			}
			aos = null;
			maxEl = -90;
			maxAt = 0;
		}
		wasUp = up;
	}
	if (!result && aos && maxEl >= minElevation) {
		result = {
			aos,
			los: new Date(end),
			maxEl,
			maxAt: new Date(maxAt),
			duration: (end - aos.getTime()) / 1000
		};
	}
	nextPassCache = { key: cacheKey, at: now.getTime(), result };
	return result;
}

function upcomingPasses(now) {
	const bucket = Math.floor(now.getTime() / 30000);
	const cacheKey = `${trackedKeys.join(',')}:${observer.lat.toFixed(4)}:${observer.lon.toFixed(4)}:${Math.round(observer.altM)}:${minElevation}:${tleRevision}:${bucket}`;
	if (passCache.key === cacheKey) return passCache.result;
	const passes = [];
	for (const record of records) {
		for (const pass of findPasses(record, now)) {
			if (pass.maxEl >= minElevation) passes.push({ ...pass, record });
		}
	}
	passes.sort((a, b) => a.aos - b.aos);
	const result = { total: passes.length, passes: passes.slice(0, PASS_LIMIT) };
	passCache = { key: cacheKey, at: now.getTime(), result };
	return result;
}

function renderSky(snapshot) {
	if (!snapshot) {
		ui.skyName.textContent = '--';
		ui.skyDot.style.display = 'none';
		ui.skyBelow.style.display = 'block';
		return;
	}
	ui.skyName.textContent = snapshot.record.name;
	ui.skyBelow.style.display = snapshot.look.el < 0 ? 'block' : 'none';
	if (snapshot.look.el < 0) {
		ui.skyDot.style.display = 'none';
		return;
	}
	const radius = (90 - Math.max(0, snapshot.look.el)) / 90 * 110;
	const az = toRadians(snapshot.look.az);
	const x = 160 + radius * Math.sin(az);
	const y = 132 - radius * Math.cos(az);
	ui.skyDot.style.display = 'inline';
	ui.skyDot.setAttribute('transform', `translate(${x.toFixed(1)} ${y.toFixed(1)})`);
	const label = ui.skyDot.querySelector('text');
	if (label) label.textContent = snapshot.record.name.slice(0, 10);
}

function detailLine(label, value, tone = '') {
	const line = document.createElement('div');
	line.className = 'detail-line';
	const key = document.createElement('span');
	key.textContent = label;
	const val = document.createElement('strong');
	val.className = tone;
	val.textContent = value;
	line.append(key, val);
	return line;
}

function renderPassTable(now) {
	if (!records.length) {
		ui.detailId.textContent = '--';
		ui.details.replaceChildren(
			Object.assign(document.createElement('div'), {
				className: 'empty',
				textContent: 'add a satellite from the configuration panel'
			})
		);
		return;
	}
	const result = upcomingPasses(now);
	const threshold = formatElevation(minElevation);
	ui.detailId.textContent = result.total ? `${result.total} ≥ ${threshold}` : `none ≥ ${threshold}`;
	if (!result.passes.length) {
		ui.details.replaceChildren(
			Object.assign(document.createElement('div'), {
				className: 'pass-empty',
				textContent: `no tracked-satellite passes reach ${threshold} in the next ${PASS_WINDOW_HOURS} hours`
			})
		);
		return;
	}
	const table = document.createElement('table');
	table.className = 'pass-table';
	const head = document.createElement('thead');
	const headRow = document.createElement('tr');
	for (const label of ['satellite', 'AOS', 'LOS', 'max el', 'duration']) {
		const cell = document.createElement('th');
		cell.textContent = label;
		headRow.append(cell);
	}
	head.append(headRow);
	const body = document.createElement('tbody');
	for (const pass of result.passes) {
		const row = document.createElement('tr');
		row.className = 'pass-row';
		const name = document.createElement('td');
		name.className = 'pass-name';
		name.textContent = pass.record.name;
		const aos = document.createElement('td');
		aos.className = 'pass-time';
		aos.textContent = formatPassTime(pass.aos);
		aos.title = pass.aos.toLocaleString();
		const los = document.createElement('td');
		los.className = 'pass-time';
		los.textContent = formatPassTime(pass.los);
		los.title = pass.los.toLocaleString();
		const max = document.createElement('td');
		max.className = 'pass-max';
		max.textContent = `${pass.maxEl.toFixed(1)}°`;
		const duration = document.createElement('td');
		duration.className = 'pass-duration';
		duration.textContent = formatDuration(pass.duration);
		row.append(name, aos, los, max, duration);
		body.append(row);
	}
	table.append(head, body);
	const note = document.createElement('p');
	note.className = 'detail-note pass-note';
	const suffix = result.total > result.passes.length ? ` · showing the first ${result.passes.length}` : '';
	note.textContent = `local times · horizon 0° · max elevation ≥ ${threshold}${suffix}`;
	ui.details.replaceChildren(table, note);
}

function renderDetails(snapshot, pass) {
	if (detailView === 'passes') {
		renderPassTable(snapshot?.now ?? new Date());
		return;
	}
	const record = snapshot?.record;
	if (!record) {
		ui.detailId.textContent = '--';
		ui.details.replaceChildren(Object.assign(document.createElement('div'), { className: 'empty', textContent: 'select a satellite' }));
		return;
	}
	ui.detailId.textContent = `NORAD ${record.noradId}`;
	const title = document.createElement('div');
	title.className = 'detail-title';
	title.textContent = record.name;
	const id = document.createElement('div');
	id.className = 'detail-id';
	id.textContent = record.epoch ? `TLE epoch ${formatDate(record.epoch)}` : 'TLE epoch unknown';
	const grid = document.createElement('div');
	grid.className = 'detail-grid';
	const rangeRate = (1 - snapshot.factor) * SPEED_OF_LIGHT_KM_S;
	const footprint = EARTH_RADIUS_KM * Math.acos(EARTH_RADIUS_KM / (EARTH_RADIUS_KM + Math.max(0, snapshot.geo.alt)));
	const elapsedDays = record.epoch ? (snapshot.now.getTime() - record.epoch.getTime()) / 86400000 : 0;
	const orbitNumber = record.meanMotion ? Math.floor(elapsedDays * record.meanMotion) : 0;
	const phase = record.meanMotion ? ((elapsedDays * record.meanMotion) % 1) * 360 : 0;
	const meanAnomaly = Number.isFinite(record.meanAnomaly)
		? (record.meanAnomaly + phase) % 360
		: 0;
	const doppler = (snapshot.factor - 1) * DOPPLER_REFERENCE_HZ;
	const delay = (snapshot.look.range / SPEED_OF_LIGHT_KM_S) * 1000;
	const loss = snapshot.look.range > 0 ? 20 * Math.log10(snapshot.look.range) + 20 * Math.log10(100) + 32.44 : NaN;
	const visibility = snapshot.shadow >= 0.98 ? 'Eclipse' : snapshot.shadow > 0.05 ? 'Penumbra' : 'Sunlit';
	const passText = pass ? `${formatTime(pass.aos)} / ${formatTime(pass.los)}` : `none ≥ ${formatElevation(minElevation)}`;

	grid.append(
		detailLine('Azimuth', `${snapshot.look.az.toFixed(2)}°`),
		detailLine('Elevation', `${snapshot.look.el.toFixed(2)}°`, snapshot.look.el > 0 ? 'good' : 'warn'),
		detailLine('Slant range', formatKm(snapshot.look.range)),
		detailLine('Range rate', `${rangeRate.toFixed(3)} km/sec`),
		detailLine('Next AOS / LOS', passText),
		detailLine('Footprint', formatKm(footprint)),
		detailLine('Altitude', formatKm(snapshot.geo.alt)),
		detailLine('Velocity', `${snapshot.velocity.toFixed(3)} km/sec`),
		detailLine('Doppler @100M', `${doppler >= 0 ? '+' : ''}${doppler.toFixed(0)} Hz`),
		detailLine('Sig. delay', `${delay.toFixed(2)} msec`),
		detailLine('Sig. loss', `${loss.toFixed(2)} dB`),
		detailLine('Visibility', visibility, visibility === 'Sunlit' ? 'good' : 'warn'),
		detailLine('Mean anom.', `${meanAnomaly.toFixed(2)}°`),
		detailLine('Orbit phase', `${phase.toFixed(2)}°`),
		detailLine('Orbit num.', String(orbitNumber))
	);
	const note = document.createElement('p');
	note.className = 'detail-note';
	note.textContent = pass
		? `Max elevation ${pass.maxEl.toFixed(1)}° at ${formatTime(pass.maxAt)} · pass ${formatDuration(pass.duration)} · minimum ${formatElevation(minElevation)}`
		: `No pass at or above ${formatElevation(minElevation)} within the next ${PASS_WINDOW_HOURS} hours.`;
	ui.details.replaceChildren(title, id, grid, note);
}

function renderList() {
	if (!snapshots.length) {
		ui.listCount.textContent = '0';
		ui.list.replaceChildren(
			Object.assign(document.createElement('p'), {
				className: 'empty',
				textContent: records.length ? 'waiting for propagation' : 'add a satellite from the configuration panel'
			})
		);
		return;
	}
	const query = listQuery.trim().toLowerCase();
	const sorted = [...snapshots]
		.filter((snapshot) => !query || snapshot.record.name.toLowerCase().includes(query) || snapshot.record.noradId.includes(query))
		.sort((a, b) => b.look.el - a.look.el);
	ui.listCount.textContent = `${sorted.length} tracked`;
	const fragment = document.createDocumentFragment();
	for (const snapshot of sorted) {
		const row = document.createElement('button');
		row.type = 'button';
		row.className = `sat-row${snapshot.record.key === selectedKey ? ' selected' : ''}${snapshot.look.el < 0 ? ' below' : ''}`;
		const name = document.createElement('span');
		name.className = 'name';
		name.textContent = snapshot.record.name;
		const el = document.createElement('span');
		el.className = 'el';
		el.textContent = `${snapshot.look.el.toFixed(1)}°`;
		const az = document.createElement('span');
		az.className = 'az';
		az.textContent = `${snapshot.look.az.toFixed(0)}°`;
		const remove = document.createElement('button');
		remove.type = 'button';
		remove.className = 'remove';
		remove.textContent = '×';
		remove.title = `stop tracking ${snapshot.record.name}`;
		remove.addEventListener('click', (event) => {
			event.stopPropagation();
			trackedKeys = trackedKeys.filter((norad) => norad !== snapshot.record.noradId);
			saveTrackedConfig();
			applyTracked();
			renderAvailable();
		});
		row.append(name, el, az, remove);
		row.addEventListener('click', () => {
			selectedKey = snapshot.record.key;
			resetPassCaches();
			renderSelected();
		});
		fragment.append(row);
	}
	ui.list.replaceChildren(fragment);
}

function ensureMap() {
	if (map) return;
	map = L.map('map', {
		crs: L.CRS.EPSG4326,
		zoomControl: false,
		attributionControl: true,
		minZoom: 1,
		maxZoom: 5,
		maxBounds: [
			[-90, -180],
			[90, 180]
		]
	}).setView([15, 0], 2);
	L.control.zoom({ position: 'topright' }).addTo(map);
	L.imageOverlay(
		'https://thumb.wikimedia.org/wikipedia/commons/thumb/8/8f/Whole_world_-_land_and_oceans_12000.jpg/3840px-Whole_world_-_land_and_oceans_12000.jpg',
		[
			[-90, -180],
			[90, 180]
		],
		{
			attribution:
				'Map: <a href="https://commons.wikimedia.org/wiki/File:Whole_world_-_land_and_oceans_12000.jpg">Whole world</a> / Wikimedia Commons / CC BY-SA 4.0',
			opacity: 0.72,
			interactive: false,
			crossOrigin: 'anonymous'
		}
	).addTo(map);
	mapReady = true;
	observerMarker = L.circleMarker([observerLat(), observerLon()], {
		radius: 4,
		color: '#67e8f9',
		fillColor: '#67e8f9',
		fillOpacity: 0.9,
		weight: 1
	}).addTo(map);
	observerMarker.bindTooltip('observer', { permanent: true, direction: 'top', className: 'sat-label' });
}

function observerLat() {
	return observer.lat;
}

function observerLon() {
	return observer.lon;
}

function removeMapLayer(key) {
	const layer = mapLayers.get(key);
	if (!layer) return;
	map.removeLayer(layer.marker);
	map.removeLayer(layer.footprint);
	mapLayers.delete(key);
}

function renderMap(now) {
	if (!mapReady) ensureMap();
	if (!map) return;
	const visible = snapshots
		.slice()
		.sort((a, b) => b.look.el - a.look.el)
		.slice(0, 10);
	const selected = snapshots.find((snapshot) => snapshot.record.key === selectedKey);
	if (selected && !visible.some((snapshot) => snapshot.record.key === selected.record.key)) visible.push(selected);
	const keep = new Set(visible.map((snapshot) => snapshot.record.key));
	for (const key of mapLayers.keys()) if (!keep.has(key)) removeMapLayer(key);
	for (const snapshot of visible) {
		const lat = snapshot.geo.lat;
		const lon = snapshot.geo.lon;
		const footprint = EARTH_RADIUS_KM * Math.acos(EARTH_RADIUS_KM / (EARTH_RADIUS_KM + Math.max(0, snapshot.geo.alt))) * 1000;
		let layer = mapLayers.get(snapshot.record.key);
		if (!layer) {
			const marker = L.circleMarker([lat, lon], {
				radius: 4,
				color: '#f3b45f',
				fillColor: '#f3b45f',
				fillOpacity: 0.9,
				weight: 1
			}).addTo(map);
			const footprintLayer = L.circle([lat, lon], {
				radius: footprint,
				color: '#f3b45f',
				weight: 1,
				opacity: 0.5,
				fillOpacity: 0.04,
				interactive: false
			}).addTo(map);
			const tooltip = snapshot.record.name;
			marker.bindTooltip(tooltip, { permanent: true, direction: 'right', className: 'sat-label', offset: [4, 0] });
			marker.on('click', () => {
				selectedKey = snapshot.record.key;
				resetPassCaches();
				renderSelected();
			});
			layer = { marker, footprint: footprintLayer };
			mapLayers.set(snapshot.record.key, layer);
		}
		layer.marker.setLatLng([lat, lon]);
		layer.footprint.setLatLng([lat, lon]);
		layer.footprint.setRadius(footprint);
		const isSelected = snapshot.record.key === selectedKey;
		layer.marker.setStyle({
			color: isSelected ? '#6ee7a8' : '#f3b45f',
			fillColor: isSelected ? '#6ee7a8' : '#f3b45f'
		});
		layer.footprint.setStyle({
			color: isSelected ? '#6ee7a8' : '#f3b45f',
			opacity: isSelected ? 0.8 : 0.35
		});
		if (isSelected) layer.marker.bringToFront();
	}
	if (!selected && trackLayer) {
		map.removeLayer(trackLayer);
		trackLayer = null;
		trackSegments = [];
	}
	if (selected) {
		const points = [];
		for (let offset = -45; offset <= 45; offset += 2) {
			const date = new Date(now.getTime() + offset * 60_000);
			const pv = satellite.propagate(selected.record.satrec, date);
			if (!pv?.position) continue;
			const geo = satellite.eciToGeodetic(pv.position, satellite.gstime(date));
			points.push([satellite.degreesLat(geo.latitude), satellite.degreesLong(geo.longitude)]);
		}
		// A ground track that crosses the antimeridian must be split into
		// separate polylines; joining -179 to +179 draws a false world-spanning line.
		const segments = [];
		let current = [];
		let previousLon = null;
		for (const point of points) {
			if (previousLon !== null && Math.abs(point[1] - previousLon) > 180) {
				if (current.length > 1) segments.push(current);
				current = [];
			}
			current.push(point);
			previousLon = point[1];
		}
		if (current.length > 1) segments.push(current);
		if (!trackLayer) trackLayer = L.layerGroup().addTo(map);
		trackLayer.clearLayers();
		trackSegments = segments.map((segment) =>
			L.polyline(segment, { color: '#6ee7a8', weight: 1.2, opacity: 0.75 }).addTo(trackLayer)
		);
	}
	ui.mapState.textContent = `${snapshots.length} satellites`;
	ui.mapSelected.textContent = selected ? selected.record.name : 'no satellite selected';
	const pass = selected ? nextPass(selected.record, now) : null;
	ui.mapNext.textContent = pass ? `next AOS ${formatTime(pass.aos)}` : 'next pass --';
}

function renderSelected() {
	const snapshot = snapshots.find((item) => item.record.key === selectedKey) ?? null;
	const record = snapshot?.record ?? selectedRecord();
	const pass = record && snapshot ? nextPass(record, snapshot.now) : null;
	renderDetails(snapshot, pass);
	renderSky(snapshot);
	renderMap(snapshot?.now ?? new Date());
	renderList();
}

function setDetailView(view) {
	detailView = view === 'passes' ? 'passes' : 'tracking';
	const showingPasses = detailView === 'passes';
	ui.trackingTab.classList.toggle('active', !showingPasses);
	ui.trackingTab.setAttribute('aria-pressed', String(!showingPasses));
	ui.passesTab.classList.toggle('active', showingPasses);
	ui.passesTab.setAttribute('aria-pressed', String(showingPasses));
	renderSelected();
}

function tick() {
	const now = new Date();
	updateClock(now);
	observerMarker?.setLatLng([observerLat(), observerLon()]);
	updateSnapshots(now);
	renderSelected();
}

function applyGrid() {
	try {
		const point = gridToLatLon(ui.grid.value);
		ui.lat.value = point.lat.toFixed(4);
		ui.lon.value = point.lon.toFixed(4);
		if (parseObserver()) tick();
	} catch (error) {
		ui.tleError.textContent = error instanceof Error ? error.message : String(error);
	}
}

function init() {
	ensureMap();
	loadTrackedConfig();
	loadMinElevationConfig();
	ui.grid.value = latLonToGrid(observer.lat, observer.lon);
	renderAvailable();
	setStatus('waiting for TLE source');
	tick();
	setInterval(tick, 1000);
}

ui.tleRefresh.addEventListener('click', () => void loadAmateurTles());
ui.trackingTab.addEventListener('click', () => setDetailView('tracking'));
ui.passesTab.addEventListener('click', () => setDetailView('passes'));
ui.minEl.addEventListener('change', () => {
	if (parseMinElevation()) renderSelected();
});
ui.tleApply.addEventListener('click', () => setTleSource(ui.tleInput.value, 'manual import'));
ui.gridApply.addEventListener('click', applyGrid);
ui.grid.addEventListener('keydown', (event) => {
	if (event.key === 'Enter') applyGrid();
});
ui.availableSearch.addEventListener('input', () => {
	availableQuery = ui.availableSearch.value;
	renderAvailable();
});
ui.resetSats.addEventListener('click', () => {
	trackedKeys = [...DEFAULT_TRACKED];
	saveTrackedConfig();
	applyTracked();
	renderAvailable();
});
ui.search.addEventListener('input', () => {
	listQuery = ui.search.value;
	renderList();
});
ui.locate.addEventListener('click', () => {
	if (!navigator.geolocation) {
		ui.tleError.textContent = 'geolocation is not available';
		return;
	}
	navigator.geolocation.getCurrentPosition(
		(position) => {
			ui.lat.value = position.coords.latitude.toFixed(4);
			ui.lon.value = position.coords.longitude.toFixed(4);
			ui.alt.value = String(Math.round(position.coords.altitude ?? 0));
			if (parseObserver()) tick();
		},
		(error) => {
			ui.tleError.textContent = error.message;
		}
	);
});
for (const input of [ui.lat, ui.lon, ui.alt]) {
	input.addEventListener('change', () => {
		if (parseObserver()) tick();
	});
}

window.addEventListener('message', (event) => {
	const data = event.data;
	if (data?.type === 'forge:init') {
		apiBase = typeof data.apiBase === 'string' ? data.apiBase : '';
		cloudEnabled = Boolean(data.features?.appSettingsSync);
		const nextUser = data.session?.id;
		if (typeof nextUser === 'string' && nextUser) {
			userId = nextUser;
			loadTrackedConfig();
			loadObserverConfig();
			loadMinElevationConfig();
			resetPassCaches();
			if (allRecords.length) applyTracked();
			renderAvailable();
			tick();
		}
		if (apiBase && !tleLoaded) void loadAmateurTles();
	} else if (data?.type === 'forge:port') {
		const port = event.ports[0];
		if (!port) return;
		port.onmessage = (message) => cloudSettings.handle(message.data);
		cloudSettings.attach(port, cloudEnabled);
	}
});

init();
window.parent.postMessage({ type: 'forge:ready' }, '*');
