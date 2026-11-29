export function appWindowUrl(appId: string): string {
	const url = new URL('/', window.location.origin);
	url.searchParams.set('app', appId);
	url.searchParams.set('standalone', '1');
	return url.toString();
}

export function openAppWindow(appId: string): void {
	window.open(appWindowUrl(appId), '_blank', 'noopener,noreferrer');
}
