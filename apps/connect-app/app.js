const $ = (id) => document.getElementById(id);
const ui = {
	connection: $('connection-status'),
	identityName: $('identity-name'),
	identityCallsign: $('identity-callsign'),
	refresh: $('refresh'),
	railGroups: $('rail-groups'),
	myGroups: $('my-groups'),
	myGroupsEmpty: $('my-groups-empty'),
	discover: $('discover-groups'),
	groupSearch: $('group-search'),
	inviteForm: $('invite-form'),
	inviteCode: $('invite-code'),
	community: $('community-activity'),
	conversationGroups: $('conversation-groups'),
	conversationCount: $('conversation-count'),
	conversationTitle: $('conversation-title'),
	conversationSubtitle: $('conversation-subtitle'),
	conversationMembers: $('conversation-members'),
	conversationSettings: $('conversation-settings'),
	messageList: $('message-list'),
	messageForm: $('message-form'),
	messageBody: $('message-body'),
	messageSend: $('message-send'),
	messageState: $('message-state'),
	activityGroup: $('activity-group'),
	groupActivity: $('group-activity'),
	profileForm: $('profile-form'),
	profileAvatar: $('profile-avatar'),
	avatarInput: $('avatar-input'),
	avatarRemove: $('avatar-remove'),
	avatarState: $('avatar-state'),
	callsign: $('profile-callsign'),
	grid: $('profile-grid'),
	bio: $('profile-bio'),
	shareApp: $('share-app'),
	shareSatellite: $('share-satellite'),
	shareProfile: $('share-profile'),
	shareGroup: $('share-group'),
	profileState: $('profile-state'),
	myActivity: $('my-activity'),
	clearActivity: $('clear-activity'),
	newGroup: $('new-group'),
	modal: $('modal'),
	modalTitle: $('modal-title'),
	modalBody: $('modal-body')
};

let apiBase = '';
let session = null;
let profile = null;
let groups = [];
let discoverGroups = [];
let communityActivity = [];
let myActivity = [];
let groupActivity = [];
let messages = [];
let activeGroupId = '';
let activeGroup = null;
let activeView = 'groups';
let eventCursor = 0;
let stream = null;
let streamFailures = 0;
let pollTimer = null;
let refreshTimer = null;
let searchTimer = null;

function el(tag, className = '', text = '') {
	const node = document.createElement(tag);
	if (className) node.className = className;
	if (text) node.textContent = text;
	return node;
}

function button(text, handler, className = 'mini', type = 'button') {
	const node = el('button', className, text);
	node.type = type;
	node.addEventListener('click', handler);
	return node;
}

function initials(name) {
	return (name || '?').trim().slice(0, 1).toUpperCase();
}

function formatTime(value) {
	const date = new Date(value);
	if (!Number.isFinite(date.getTime())) return '--';
	return date.toLocaleString(undefined, { month: 'short', day: '2-digit', hour: '2-digit', minute: '2-digit', hour12: false });
}

function setConnection(text, tone = '') {
	ui.connection.textContent = text;
	ui.connection.className = `connection mono ${tone}`;
}

function setProfileState(text, tone = '') {
	ui.profileState.textContent = text;
	ui.profileState.style.color = tone === 'error' ? 'var(--red)' : tone === 'ok' ? 'var(--green)' : '';
}

async function api(path, options = {}) {
	const headers = new Headers(options.headers || {});
	if (options.body && !(options.body instanceof FormData) && !headers.has('Content-Type')) headers.set('Content-Type', 'application/json');
	const response = await fetch(apiBase + path, { ...options, headers, credentials: 'include' });
	const body = await response.json().catch(() => ({}));
	if (!response.ok) throw new Error(body.error || `request failed (${response.status})`);
	return body;
}

function avatarUrl(userId, mediaId) {
	if (!mediaId || !userId) return '';
	return `${apiBase}/api/v1/connect/users/${encodeURIComponent(userId)}/avatar?v=${encodeURIComponent(mediaId)}`;
}

function avatarNode(name, userId, mediaId, className = 'activity-avatar') {
	const node = el('span', className);
	const url = avatarUrl(userId, mediaId);
	if (url) {
		const img = el('img');
		img.alt = '';
		img.src = url;
		node.append(img);
	} else {
		node.textContent = initials(name);
	}
	return node;
}

function showView(view) {
	activeView = view;
	for (const item of document.querySelectorAll('.primary-nav button')) item.classList.toggle('active', item.dataset.view === view);
	for (const item of document.querySelectorAll('.view')) item.classList.toggle('active', item.id === `view-${view}`);
	if (view === 'discover') void loadDiscover();
	if (view === 'conversations') {
		if (!activeGroupId && groups[0]) void openGroup(groups[0].id);
		renderConversationGroups();
	}
	if (view === 'activity') void loadGroupActivity();
	if (view === 'profile') void loadProfileActivity();
}

function renderIdentity() {
	ui.identityName.textContent = session?.name || profile?.name || '--';
	ui.identityCallsign.textContent = profile?.callsign ? `· ${profile.callsign}` : '';
	ui.railGroups.textContent = `${groups.length} group${groups.length === 1 ? '' : 's'}`;
}

function renderProfile() {
	if (!profile) return;
	renderIdentity();
	ui.callsign.value = profile.callsign || '';
	ui.grid.value = profile.grid || '';
	ui.bio.value = profile.bio || '';
	ui.shareApp.checked = Boolean(profile.shareAppActivity);
	ui.shareSatellite.checked = Boolean(profile.shareSatelliteActivity);
	ui.shareProfile.checked = Boolean(profile.shareProfileActivity);
	ui.shareGroup.checked = Boolean(profile.shareGroupActivity);
	const url = avatarUrl(profile.userId, profile.avatarMediaId);
	ui.profileAvatar.replaceChildren();
	if (url) {
		const img = el('img');
		img.src = url;
		img.alt = 'profile avatar';
		ui.profileAvatar.append(img);
	} else {
		ui.profileAvatar.append(el('span', 'mono', initials(profile.name)));
	}
}

function groupCard(group, mode = 'mine') {
	const card = el('article', 'group-card');
	const head = el('div', 'group-card-head');
	const title = el('div');
	title.append(el('h3', '', group.name));
	const badges = el('div', 'group-meta');
	badges.append(el('span', `pill ${group.visibility === 'private' ? 'violet' : 'green'}`, group.visibility));
	if (group.role) badges.append(el('span', 'pill amber', group.role));
	title.append(badges);
	head.append(title, el('span', 'mono', `${group.memberCount} member${group.memberCount === 1 ? '' : 's'}`));
	card.append(head);
	card.append(el('p', '', group.description || 'No description yet.'));
	const meta = el('div', 'group-meta');
	if (group.unreadCount > 0) meta.append(el('span', 'pill amber', `${group.unreadCount} unread`));
	if (group.lastMessageAt) meta.append(el('span', 'mono', `last ${formatTime(group.lastMessageAt)}`));
	card.append(meta);
	const actions = el('div', 'group-actions');
	if (mode === 'discover' && !group.role) {
		actions.append(button('[ details ]', () => void openGroupDetails(group), 'mini'));
		actions.append(button('[ join ]', async () => {
			try { await api(`/api/v1/connect/groups/${group.id}/join`, { method: 'POST' }); await refreshAll(); showView('groups'); }
			catch (error) { alert(error.message); }
		}, 'mini'));
	} else {
		actions.append(button('[ open ]', () => openGroup(group.id), 'mini'));
	}
	if (group.role) actions.append(button('[ members ]', () => openMembers(group), 'mini'));
	if (group.role === 'owner') actions.append(button('[ settings ]', () => openSettings(group), 'mini'));
	card.append(actions);
	return card;
}

function renderGroups() {
	ui.myGroups.replaceChildren(...groups.map((group) => groupCard(group, 'mine')));
	ui.myGroupsEmpty.hidden = groups.length > 0;
	ui.conversationCount.textContent = String(groups.length);
	const options = [new Option('all groups', '')];
	for (const group of groups) options.push(new Option(group.name, group.id));
	ui.activityGroup.replaceChildren(...options);
	if (activeGroupId) ui.activityGroup.value = activeGroupId;
	renderConversationGroups();
}

function renderConversationGroups() {
	ui.conversationGroups.replaceChildren(...groups.map((group) => {
		const row = el('button', `conversation-group${group.id === activeGroupId ? ' active' : ''}`);
		row.type = 'button';
		const name = el('span', '', group.name);
		const extra = group.unreadCount ? el('small', '', String(group.unreadCount)) : el('small', '', '');
		row.append(name, extra);
		row.addEventListener('click', () => void openGroup(group.id));
		return row;
	}));
	if (!groups.length) ui.conversationGroups.append(el('div', 'empty-card mono', 'Join a group to start a conversation.'));
}

function renderConversation() {
	ui.conversationTitle.textContent = activeGroup?.name || 'Select a group';
	ui.conversationSubtitle.textContent = activeGroup
		? `${activeGroup.visibility} group · ${activeGroup.memberCount} members · ${activeGroup.role || 'not a member'}`
		: 'Choose one of your groups to start talking.';
	ui.conversationMembers.disabled = !activeGroup;
	ui.conversationSettings.disabled = !activeGroup;
	ui.conversationSettings.textContent = activeGroup?.role === 'owner' ? '[ settings ]' : '[ leave ]';
	ui.messageBody.disabled = !activeGroup;
	ui.messageSend.disabled = !activeGroup;
	ui.messageState.textContent = activeGroup ? 'plain text · 2000 characters' : '[ read-only until a group is selected ]';
	renderMessages();
}

function messageRow(message) {
	const row = el('div', 'message-row');
	row.dataset.messageId = message.id;
	row.append(avatarNode(message.authorName, message.authorId, message.authorAvatarMediaId, 'message-avatar'));
	const main = el('div', 'message-main');
	const head = el('div', 'message-head');
	head.append(el('strong', '', message.authorName));
	if (message.authorCallsign) head.append(el('span', 'callsign', message.authorCallsign));
	head.append(el('span', '', formatTime(message.createdAt)));
	if (message.editedAt) head.append(el('span', '', 'edited'));
	main.append(head);
	main.append(el('div', 'message-body', message.deleted ? 'message deleted' : message.body));
	if (!message.deleted) {
		const actions = el('div', 'message-actions');
		if (message.authorId === session?.id) {
			actions.append(button('[ edit ]', () => editMessage(message), 'message-action'));
			actions.append(button('[ delete ]', () => deleteMessage(message), 'message-action'));
		} else if (activeGroup?.role === 'owner' || activeGroup?.role === 'moderator') {
			actions.append(button('[ delete ]', () => deleteMessage(message), 'message-action'));
		}
		actions.append(button('[ report ]', () => reportMessage(message), 'message-action'));
		if (message.authorId !== session?.id) actions.append(button('[ block ]', () => blockUser(message.authorId), 'message-action'));
		main.append(actions);
	}
	row.append(main);
	return row;
}

function renderMessages() {
	if (!activeGroup) {
		ui.messageList.replaceChildren(el('div', 'empty-card mono', 'No conversation selected.'));
		return;
	}
	if (!messages.length) {
		ui.messageList.replaceChildren(el('div', 'empty-card mono', 'No messages yet. Say hello.'));
		return;
	}
	ui.messageList.replaceChildren(...messages.map(messageRow));
	ui.messageList.scrollTop = ui.messageList.scrollHeight;
}

async function openGroup(groupID) {
	const group = groups.find((item) => item.id === groupID) || discoverGroups.find((item) => item.id === groupID);
	if (!group) return;
	if (!group.role) {
		try {
			const result = await api(`/api/v1/connect/groups/${groupID}/join`, { method: 'POST' });
			activeGroup = result.group;
			await refreshAll();
		} catch (error) {
			alert(error.message);
			return;
		}
	} else {
		activeGroup = group;
	}
	activeGroupId = groupID;
	showView('conversations');
	renderConversation();
	renderConversationGroups();
	try {
		const result = await api(`/api/v1/connect/groups/${groupID}/messages?limit=50`);
		messages = result.messages || [];
		renderMessages();
		await api(`/api/v1/connect/groups/${groupID}/read`, { method: 'POST', body: JSON.stringify({ eventId: eventCursor }) });
		await loadMyGroups(false);
	} catch (error) {
		ui.messageList.replaceChildren(el('div', 'empty-card mono', error.message));
	}
}

async function refreshAll() {
	try {
		const data = await api('/api/v1/connect/bootstrap');
		profile = data.profile;
		groups = data.groups || [];
		eventCursor = Number(data.eventCursor || 0);
		renderProfile();
		renderGroups();
		setConnection('[ live ]', 'ok');
		if (!stream && !pollTimer) startStream();
		if (activeGroupId) {
			activeGroup = groups.find((group) => group.id === activeGroupId) || activeGroup;
			renderConversation();
		}
	} catch (error) {
		setConnection(`[ offline ] ${error.message}`, 'error');
	}
}

async function loadMyGroups(render = true) {
	try {
		const data = await api('/api/v1/connect/groups?view=mine&limit=50');
		groups = data.groups || [];
		if (render) renderGroups();
		renderIdentity();
	} catch (error) {
		setConnection(`[ groups error ] ${error.message}`, 'error');
	}
}

async function loadDiscover() {
	try {
		const query = ui.groupSearch.value.trim();
		const data = await api(`/api/v1/connect/groups?view=discover&query=${encodeURIComponent(query)}&limit=50`);
		discoverGroups = data.groups || [];
		ui.discover.replaceChildren(...discoverGroups.map((group) => groupCard(group, 'discover')));
		if (!discoverGroups.length) ui.discover.append(el('div', 'empty-card mono', 'No public groups match.'));
		const activity = await api('/api/v1/connect/activity?scope=community&limit=20');
		communityActivity = activity.activity || [];
		renderActivity(ui.community, communityActivity);
	} catch (error) {
		setConnection(`[ discover error ] ${error.message}`, 'error');
	}
}

async function loadProfileActivity() {
	try {
		const data = await api('/api/v1/connect/activity?scope=me&limit=40');
		myActivity = data.activity || [];
		renderActivity(ui.myActivity, myActivity, true);
	} catch (error) {
		ui.myActivity.replaceChildren(el('div', 'empty-card mono', error.message));
	}
}

async function loadGroupActivity() {
	try {
		const selected = ui.activityGroup.value;
		const targets = selected ? [selected] : groups.map((group) => group.id);
		const lists = await Promise.all(targets.map(async (groupID) => {
			const data = await api(`/api/v1/connect/groups/${groupID}/activity?limit=50`);
			return data.activity || [];
		}));
		const seen = new Set();
		groupActivity = lists.flat()
			.filter((activity) => {
				if (seen.has(activity.id)) return false;
				seen.add(activity.id);
				return true;
			})
			.sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt))
			.slice(0, 80);
		renderActivity(ui.groupActivity, groupActivity);
	} catch (error) {
		ui.groupActivity.replaceChildren(el('div', 'empty-card mono', error.message));
	}
}

function renderActivity(container, activities, deletable = false) {
	if (!activities.length) {
		container.replaceChildren(el('div', 'empty-card mono', 'No activity yet.'));
		return;
	}
	container.replaceChildren(...activities.map((activity) => {
		const row = el('div', 'activity-row');
		row.append(avatarNode(activity.name, activity.userId, activity.avatarMediaId));
		const copy = el('div', 'activity-text');
		copy.append(el('div', '', activity.summary));
		const sub = el('div', 'activity-sub mono');
		sub.textContent = [activity.callsign, activity.appId, activity.kind].filter(Boolean).join(' · ');
		copy.append(sub);
		row.append(copy);
		const side = el('div', 'mono');
		side.append(el('div', 'activity-time', formatTime(activity.createdAt)));
		if (deletable) {
			side.append(button('[ remove ]', async () => {
				try { await api(`/api/v1/connect/activity/${activity.id}`, { method: 'DELETE' }); await loadProfileActivity(); }
				catch (error) { alert(error.message); }
			}, 'message-action'));
		}
		row.append(side);
		return row;
	}));
}

function openModal(title) {
	ui.modalTitle.textContent = `[ ${title} ]`;
	ui.modalBody.replaceChildren();
	ui.modal.hidden = false;
	return ui.modalBody;
}

function closeModal() {
	ui.modal.hidden = true;
	ui.modalBody.replaceChildren();
}

function modalForm(labelText, fields, submitText, onSubmit) {
	const form = el('form');
	for (const field of fields) {
		const label = el('label', '', field.label);
		const input = field.options ? el('select') : field.multiline ? el('textarea') : el('input');
		if (field.options) {
			for (const option of field.options) input.append(new Option(option.label, option.value));
		} else if (field.multiline) input.rows = 3;
		else input.type = field.type || 'text';
		if (field.maxlength) input.maxLength = field.maxlength;
		if (field.placeholder) input.placeholder = field.placeholder;
		if (field.value) input.value = field.value;
		input.name = field.name;
		label.append(input);
		form.append(label);
	}
	const actions = el('div', 'modal-actions');
	const error = el('span', 'modal-note');
	const submit = el('button', 'primary', submitText);
	submit.type = 'submit';
	actions.append(error, submit);
	form.append(actions);
	form.addEventListener('submit', async (event) => {
		event.preventDefault();
		error.textContent = '';
		submit.disabled = true;
		try {
			await onSubmit(Object.fromEntries(new FormData(form).entries()));
			closeModal();
		} catch (err) {
			error.textContent = err.message;
		} finally {
			submit.disabled = false;
		}
	});
	ui.modalBody.append(form);
	return form;
}

function openCreateGroup() {
	openModal('create group');
	modalForm('group', [
		{ name: 'name', label: 'name', maxlength: 64, placeholder: 'APRS and packet radio' },
		{ name: 'description', label: 'description', multiline: true, maxlength: 500, placeholder: 'What is this group for?' },
		{ name: 'visibility', label: 'visibility', value: 'public', options: [{ value: 'public', label: 'public — listed and joinable' }, { value: 'private', label: 'private — invite-only' }] }
	], '[ create ]', async (values) => {
		const result = await api('/api/v1/connect/groups', { method: 'POST', body: JSON.stringify(values) });
		groups.unshift(result.group);
		renderGroups();
		await loadMyGroups();
		showView('groups');
	});
}

async function openGroupDetails(group) {
	openModal('group details');
	const body = ui.modalBody;
	try {
		const detailResult = await api(`/api/v1/connect/groups/${group.id}`);
		const memberResult = await api(`/api/v1/connect/groups/${group.id}/members`);
		body.append(el('h3', '', detailResult.group.name));
		body.append(el('p', 'modal-note', detailResult.group.description || 'No description yet.'));
		body.append(el('p', 'modal-note mono', `${detailResult.group.memberCount} members · ${detailResult.group.visibility}`));
		const list = el('div');
		for (const member of memberResult.members || []) {
			const row = el('div', 'member-row');
			row.append(avatarNode(member.name, member.userId, member.avatarMediaId, 'member-avatar'));
			row.append(el('span', 'member-name', `${member.name}${member.callsign ? ` · ${member.callsign}` : ''}`), el('span', 'member-role', member.role));
			list.append(row);
		}
		body.append(list);
		const actions = el('div', 'modal-actions');
		actions.append(button('[ report group ]', () => void submitReport('group', group.id), 'mini'));
		if (!detailResult.group.role) {
			actions.append(button('[ join group ]', async () => {
				try {
					await api(`/api/v1/connect/groups/${group.id}/join`, { method: 'POST' });
					closeModal();
					await refreshAll();
					showView('groups');
				} catch (error) { alert(error.message); }
			}, 'primary'));
		}
		body.append(actions);
	} catch (error) {
		body.append(el('p', 'modal-note', error.message));
	}
}

function openSettings(group) {
	openModal('group settings');
	const body = ui.modalBody;
	const form = el('form');
	const name = el('input'); name.value = group.name; name.maxLength = 64;
	const description = el('textarea'); description.rows = 3; description.value = group.description; description.maxLength = 500;
	const nameLabel = el('label', '', 'name'); nameLabel.append(name);
	const descLabel = el('label', '', 'description'); descLabel.append(description);
	const actions = el('div', 'modal-actions');
	const message = el('span', 'modal-note');
	actions.append(message, el('button', 'primary', '[ save ]', 'submit'));
	form.append(nameLabel, descLabel, actions);
	form.addEventListener('submit', async (event) => {
		event.preventDefault();
		try {
			const result = await api(`/api/v1/connect/groups/${group.id}`, { method: 'PATCH', body: JSON.stringify({ name: name.value, description: description.value }) });
			activeGroup = result.group;
			await loadMyGroups();
			renderConversation();
			closeModal();
		} catch (error) { message.textContent = error.message; }
	});
	body.append(form);
	const archiveRow = el('div', 'modal-actions');
	archiveRow.append(button('[ archive group ]', async () => {
		if (!confirm(`Archive ${group.name}? Members will no longer be able to use the group.`)) return;
		try {
			await api(`/api/v1/connect/groups/${group.id}/archive`, { method: 'POST' });
			closeModal();
			activeGroup = null;
			activeGroupId = '';
			await refreshAll();
			renderConversation();
			showView('groups');
		} catch (error) { alert(error.message); }
	}, 'mini danger'));
	body.append(archiveRow);
	if (group.visibility === 'private') {
		const invites = el('div');
		invites.append(el('p', 'panel-label mono', '[ invitations ]'));
		const list = el('div');
		const create = button('[ create invite ]', async () => {
			try {
				const result = await api(`/api/v1/connect/groups/${group.id}/invites`, { method: 'POST' });
				const token = el('code', 'invite-token mono', result.invite.token);
				invites.append(token);
				await loadInvites();
			} catch (error) { alert(error.message); }
		});
		invites.append(list, create);
		body.append(invites);
		const loadInvites = async () => {
			try {
				const result = await api(`/api/v1/connect/groups/${group.id}/invites`);
				list.replaceChildren(...(result.invites || []).map((invite) => {
					const row = el('div', 'member-row');
					row.append(el('span', 'member-name', `${invite.id.slice(0, 8)} · ${formatTime(invite.expiresAt)}`));
					if (!invite.usedAt && !invite.revokedAt) {
						row.append(button('[ revoke ]', async () => {
							await api(`/api/v1/connect/groups/${group.id}/invites/${invite.id}`, { method: 'DELETE' });
							await loadInvites();
						}, 'message-action'));
					} else {
						row.append(el('span', 'member-role', invite.usedAt ? 'used' : 'revoked'));
					}
					return row;
				}));
			} catch (error) { list.textContent = error.message; }
		};
		void loadInvites();
	}
}

async function openMembers(group) {
	openModal('members');
	const list = el('div');
	ui.modalBody.append(list);
	try {
		const result = await api(`/api/v1/connect/groups/${group.id}/members`);
		for (const member of result.members || []) {
			const row = el('div', 'member-row');
			row.append(avatarNode(member.name, member.userId, member.avatarMediaId, 'member-avatar'));
			const name = el('span', 'member-name', `${member.name}${member.callsign ? ` · ${member.callsign}` : ''}`);
			row.append(name, el('span', 'member-role', member.role));
			if (member.userId !== session?.id) {
				row.append(button('[ report ]', () => void submitReport('profile', member.userId), 'message-action'));
			}
			if (group.role === 'owner' && member.role !== 'owner') {
				row.append(button(member.role === 'moderator' ? '[ demote ]' : '[ promote ]', async () => {
					try {
						await api(`/api/v1/connect/groups/${group.id}/members/${member.userId}`, { method: 'PATCH', body: JSON.stringify({ role: member.role === 'moderator' ? 'member' : 'moderator' }) });
						await openMembers(group);
					} catch (error) { alert(error.message); }
				}, 'message-action'));
				row.append(button('[ transfer ]', async () => {
					if (!confirm(`Transfer ownership to ${member.name}?`)) return;
					try {
						await api(`/api/v1/connect/groups/${group.id}/transfer`, { method: 'POST', body: JSON.stringify({ userId: member.userId }) });
						await refreshAll();
						closeModal();
					} catch (error) { alert(error.message); }
				}, 'message-action'));
			}
			if ((group.role === 'owner' || group.role === 'moderator') && member.role === 'member') {
				row.append(button('[ remove ]', async () => {
					try {
						await api(`/api/v1/connect/groups/${group.id}/members/${member.userId}`, { method: 'DELETE' });
						await openMembers(group);
					} catch (error) { alert(error.message); }
				}, 'message-action'));
			}
			list.append(row);
		}
	} catch (error) {
		list.textContent = error.message;
	}
}

async function sendMessage(event) {
	event.preventDefault();
	if (!activeGroupId || !ui.messageBody.value.trim()) return;
	const body = ui.messageBody.value.trim();
	ui.messageSend.disabled = true;
	try {
		const result = await api(`/api/v1/connect/groups/${activeGroupId}/messages`, { method: 'POST', body: JSON.stringify({ body }) });
		ui.messageBody.value = '';
		if (!messages.some((message) => message.id === result.message.id)) messages.push(result.message);
		renderMessages();
	} catch (error) {
		ui.messageState.textContent = error.message;
	} finally {
		ui.messageSend.disabled = false;
		ui.messageBody.focus();
	}
}

async function editMessage(message) {
	const body = prompt('Edit message', message.body);
	if (body === null || !body.trim()) return;
	try {
		const result = await api(`/api/v1/connect/messages/${message.id}`, { method: 'PATCH', body: JSON.stringify({ body: body.trim() }) });
		const index = messages.findIndex((item) => item.id === message.id);
		if (index >= 0) messages[index] = result.message;
		renderMessages();
	} catch (error) { alert(error.message); }
}

async function deleteMessage(message) {
	if (!confirm('Delete this message?')) return;
	try {
		await api(`/api/v1/connect/messages/${message.id}`, { method: 'DELETE' });
		const index = messages.findIndex((item) => item.id === message.id);
		if (index >= 0) messages[index].deleted = true;
		renderMessages();
	} catch (error) { alert(error.message); }
}

async function submitReport(targetType, targetId) {
	const reason = prompt('Report reason (spam, abuse, other)');
	if (!reason || !reason.trim()) return;
	try {
		await api('/api/v1/connect/reports', { method: 'POST', body: JSON.stringify({ targetType, targetId, reason: reason.trim(), details: '' }) });
		alert('Report submitted.');
	} catch (error) { alert(error.message); }
}

async function reportMessage(message) {
	await submitReport('message', message.id);
}

async function blockUser(userId) {
	if (!confirm('Hide this user’s messages and mentions?')) return;
	try {
		await api(`/api/v1/connect/blocks/${userId}`, { method: 'POST' });
		if (activeGroupId) await openGroup(activeGroupId);
	} catch (error) { alert(error.message); }
}

async function saveProfile(event) {
	event.preventDefault();
	setProfileState('saving...');
	try {
		const result = await api('/api/v1/connect/profile', {
			method: 'PUT',
			body: JSON.stringify({
				callsign: ui.callsign.value,
				grid: ui.grid.value,
				bio: ui.bio.value,
				shareAppActivity: ui.shareApp.checked,
				shareSatelliteActivity: ui.shareSatellite.checked,
				shareProfileActivity: ui.shareProfile.checked,
				shareGroupActivity: ui.shareGroup.checked
			})
		});
		profile = result.profile;
		renderProfile();
		await loadProfileActivity();
		setProfileState('saved', 'ok');
	} catch (error) {
		setProfileState(error.message, 'error');
	}
}

async function uploadAvatar() {
	const file = ui.avatarInput.files?.[0];
	if (!file) return;
	ui.avatarState.textContent = 'uploading...';
	const form = new FormData();
	form.append('avatar', file);
	try {
		const result = await api('/api/v1/connect/profile/avatar', { method: 'POST', body: form });
		profile = result.profile;
		renderProfile();
		ui.avatarState.textContent = 'saved';
	} catch (error) {
		ui.avatarState.textContent = error.message;
	}
	ui.avatarInput.value = '';
}

async function removeAvatar() {
	try {
		const result = await api('/api/v1/connect/profile/avatar', { method: 'DELETE' });
		profile = result.profile;
		renderProfile();
		ui.avatarState.textContent = 'removed';
	} catch (error) { ui.avatarState.textContent = error.message; }
}

async function redeemInvite(event) {
	event.preventDefault();
	const token = ui.inviteCode.value.trim();
	if (!token) return;
	try {
		const result = await api('/api/v1/connect/invites/redeem', { method: 'POST', body: JSON.stringify({ token }) });
		ui.inviteCode.value = '';
		await refreshAll();
		await openGroup(result.group.id);
	} catch (error) { alert(error.message); }
}

function scheduleRefresh() {
	if (refreshTimer) return;
	refreshTimer = window.setTimeout(() => {
		refreshTimer = null;
		void loadMyGroups();
		if (activeView === 'discover') void loadDiscover();
		if (activeView === 'activity') void loadGroupActivity();
		if (activeView === 'profile') void loadProfileActivity();
	}, 800);
}

function applyMessageEvent(event) {
	const type = event.type;
	const payload = event.payload || {};
	if (type === 'message.created' && payload.message && payload.message.groupId === activeGroupId) {
		if (!messages.some((message) => message.id === payload.message.id)) messages.push(payload.message);
		renderMessages();
	} else if (type === 'message.updated' && payload.message && payload.message.groupId === activeGroupId) {
		const index = messages.findIndex((message) => message.id === payload.message.id);
		if (index >= 0) messages[index] = payload.message;
		renderMessages();
	} else if (type === 'message.deleted' && payload.messageId) {
		const index = messages.findIndex((message) => message.id === payload.messageId);
		if (index >= 0) messages[index].deleted = true;
		renderMessages();
	}
	if (type === 'activity.created' || type === 'group.updated' || type?.startsWith('group.')) scheduleRefresh();
}

function handleEvent(event) {
	if (!event || !event.id) return;
	const id = Number(event.id);
	if (Number.isFinite(id) && id > eventCursor) eventCursor = id;
	applyMessageEvent(event);
}

function startStream() {
	if (!window.EventSource || !apiBase) {
		startPolling();
		return;
	}
	if (stream) stream.close();
	stream = new EventSource(`${apiBase}/api/v1/connect/stream?after=${eventCursor}`, { withCredentials: true });
	stream.onopen = () => {
		streamFailures = 0;
		setConnection('[ live ]', 'ok');
		if (pollTimer) {
			clearInterval(pollTimer);
			pollTimer = null;
		}
	};
	stream.addEventListener('connect', (event) => {
		try { handleEvent(JSON.parse(event.data)); } catch { /* Ignore malformed events. */ }
	});
	stream.addEventListener('stream.reset', () => {
		stream?.close();
		stream = null;
		void refreshAll();
	});
	stream.onerror = () => {
		streamFailures += 1;
		if (streamFailures === 1) setConnection('[ reconnecting ]', 'error');
		if (streamFailures >= 2) {
			stream?.close();
			stream = null;
			startPolling();
		}
	};
}

function startPolling() {
	if (pollTimer) return;
	setConnection('[ polling ]', 'error');
	pollTimer = window.setInterval(async () => {
		try {
			const result = await api(`/api/v1/connect/sync?after=${eventCursor}`);
			if (result.reset) {
				await refreshAll();
				return;
			}
			for (const event of result.events || []) handleEvent(event);
			if (!stream) {
				streamFailures = 0;
				startStream();
			}
		} catch {
			setConnection('[ polling retry ]', 'error');
		}
	}, 5000);
}

async function loadInitial() {
	if (!apiBase || !session) return;
	await refreshAll();
	showView('groups');
}

function bind() {
	for (const item of document.querySelectorAll('.primary-nav button')) item.addEventListener('click', () => showView(item.dataset.view));
	ui.refresh.addEventListener('click', () => void refreshAll());
	ui.newGroup.addEventListener('click', openCreateGroup);
	ui.inviteForm.addEventListener('submit', redeemInvite);
	ui.messageForm.addEventListener('submit', sendMessage);
	ui.profileForm.addEventListener('submit', saveProfile);
	ui.avatarInput.addEventListener('change', uploadAvatar);
	ui.avatarRemove.addEventListener('click', removeAvatar);
	ui.clearActivity.addEventListener('click', async () => {
		if (!confirm('Clear all activity history?')) return;
		try { await api('/api/v1/connect/activity', { method: 'DELETE' }); await loadProfileActivity(); }
		catch (error) { alert(error.message); }
	});
	ui.groupSearch.addEventListener('input', () => {
		if (searchTimer) clearTimeout(searchTimer);
		searchTimer = setTimeout(() => void loadDiscover(), 250);
	});
	ui.activityGroup.addEventListener('change', () => {
		if (ui.activityGroup.value) activeGroupId = ui.activityGroup.value;
		void loadGroupActivity();
	});
	ui.conversationMembers.addEventListener('click', () => activeGroup && openMembers(activeGroup));
	ui.conversationSettings.addEventListener('click', () => {
		if (!activeGroup) return;
		if (activeGroup.role === 'owner') openSettings(activeGroup);
		else leaveGroup(activeGroup);
	});
	for (const item of document.querySelectorAll('[data-close-modal]')) item.addEventListener('click', closeModal);
	document.addEventListener('keydown', (event) => {
		if (event.key === 'Escape') closeModal();
	});
}

async function leaveGroup(group) {
	if (!confirm(`Leave ${group.name}?`)) return;
	try {
		await api(`/api/v1/connect/groups/${group.id}/leave`, { method: 'POST' });
		activeGroup = null;
		activeGroupId = '';
		await refreshAll();
		renderConversation();
		showView('groups');
	} catch (error) { alert(error.message); }
}

window.addEventListener('message', (event) => {
	const data = event.data;
	if (data?.type !== 'forge:init') return;
	apiBase = typeof data.apiBase === 'string' ? data.apiBase : '';
	session = data.session;
	void loadInitial();
});

bind();
window.parent.postMessage({ type: 'forge:ready' }, '*');
