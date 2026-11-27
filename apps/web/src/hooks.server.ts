import type { Handle } from '@sveltejs/kit/hooks';

export const handle: Handle = async ({ event, resolve }) => {
	if (process.env.NODE_ENV !== 'production' && event.url.hostname === 'localhost') {
		const target = new URL(event.url);
		target.hostname = '127.0.0.1';
		return new Response(null, {
			status: 307,
			headers: { Location: target.toString() }
		});
	}
	const response = await resolve(event);
	response.headers.set('Cross-Origin-Opener-Policy', 'same-origin');
	response.headers.set('Cross-Origin-Embedder-Policy', 'require-corp');
	return response;
};
