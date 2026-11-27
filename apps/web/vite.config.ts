import adapter from '@sveltejs/adapter-node';
import { sveltekit } from '@sveltejs/kit/vite';
import { defineConfig } from 'vite';

export default defineConfig({
	plugins: [
		sveltekit({
			compilerOptions: {
				// Force runes mode for the project, except for libraries. Can be removed in svelte 6.
				runes: ({ filename }) =>
					filename.split(/[/\\]/).includes('node_modules') ? undefined : true
			},
			adapter: adapter()
		})
	],
	server: {
		host: '127.0.0.1',
		port: 5173,
		strictPort: true,
		headers: {
			'Cross-Origin-Opener-Policy': 'same-origin',
			'Cross-Origin-Embedder-Policy': 'require-corp'
		},
		proxy: {
			'/api': {
				target: process.env.FORGE_API_ORIGIN ?? 'http://127.0.0.1:8080',
				changeOrigin: false
			},
			'/app-assets': {
				target: process.env.FORGE_API_ORIGIN ?? 'http://127.0.0.1:8080',
				changeOrigin: false
			}
		}
	}
});
