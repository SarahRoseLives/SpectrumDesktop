const key = 'forge.notes.v1';
const note = document.getElementById('note');
const status = document.getElementById('status');
const sessionLabel = document.getElementById('session');
let sessionName = 'operator';
let role = 'member';

note.value = localStorage.getItem(key) || '';
note.addEventListener('input', () => {
	localStorage.setItem(key, note.value);
	status.textContent = 'saved locally';
});

document.getElementById('save').addEventListener('click', () => {
	localStorage.setItem(key, note.value);
	status.textContent = 'saved locally';
});

document.getElementById('clear').addEventListener('click', () => {
	note.value = '';
	localStorage.removeItem(key);
	status.textContent = 'cleared';
});

document.getElementById('download').addEventListener('click', () => {
	const payload = {
		app: 'forge.notes',
		version: '1.0.0',
		session: sessionName,
		role,
		savedAt: new Date().toISOString(),
		note: note.value
	};
	const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
	const link = document.createElement('a');
	link.href = URL.createObjectURL(blob);
	link.download = 'spectrum-notes.json';
	link.click();
	URL.revokeObjectURL(link.href);
});

window.addEventListener('message', (event) => {
	const data = event.data;
	if (!data || data.type !== 'forge:init') return;
	sessionName = data.session?.name || 'operator';
	role = data.session?.role || 'member';
	sessionLabel.textContent = `${sessionName} / ${role}`;
});

window.parent.postMessage({ type: 'forge:ready' }, '*');
