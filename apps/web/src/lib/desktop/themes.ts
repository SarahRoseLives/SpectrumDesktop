export interface DesktopTheme {
	id: string;
	label: string;
	accent: string;
	wallpaper: string;
	glow: string;
	word: string;
}

export const DESKTOP_THEMES: DesktopTheme[] = [
	{
		id: 'spectrum',
		label: 'Spectrum',
		accent: '#22d3ee',
		wallpaper:
			'radial-gradient(circle at 18% 12%, rgba(34, 211, 238, 0.08), transparent 29%), radial-gradient(circle at 82% 80%, rgba(52, 211, 153, 0.055), transparent 33%), linear-gradient(145deg, #060c11, #070b10 48%, #071018)',
		glow: 'rgba(34, 211, 238, 0.05)',
		word: 'rgba(103, 232, 249, 0.03)'
	},
	{
		id: 'amber',
		label: 'Amber Bench',
		accent: '#fbbf24',
		wallpaper:
			'radial-gradient(circle at 18% 15%, rgba(251, 191, 36, 0.12), transparent 31%), radial-gradient(circle at 86% 82%, rgba(249, 115, 22, 0.05), transparent 34%), linear-gradient(145deg, #0d0a06, #0a0805 52%, #120d06)',
		glow: 'rgba(251, 191, 36, 0.06)',
		word: 'rgba(251, 191, 36, 0.035)'
	},
	{
		id: 'violet',
		label: 'Ion Violet',
		accent: '#818cf8',
		wallpaper:
			'radial-gradient(circle at 22% 8%, rgba(129, 140, 248, 0.14), transparent 33%), radial-gradient(circle at 82% 85%, rgba(192, 132, 252, 0.06), transparent 34%), linear-gradient(145deg, #080812, #080a10 52%, #100b18)',
		glow: 'rgba(129, 140, 248, 0.08)',
		word: 'rgba(199, 210, 254, 0.04)'
	},
	{
		id: 'green',
		label: 'Field Green',
		accent: '#34d399',
		wallpaper:
			'radial-gradient(circle at 15% 18%, rgba(52, 211, 153, 0.1), transparent 32%), radial-gradient(circle at 88% 82%, rgba(34, 211, 238, 0.04), transparent 32%), linear-gradient(145deg, #050d0b, #070d0b 48%, #08120f)',
		glow: 'rgba(52, 211, 153, 0.06)',
		word: 'rgba(110, 231, 183, 0.035)'
	},
	{
		id: 'mono',
		label: 'Cold Mono',
		accent: '#94a3b8',
		wallpaper:
			'radial-gradient(circle at 50% 0%, rgba(148, 163, 184, 0.09), transparent 42%), linear-gradient(145deg, #090b0e, #07090c 52%, #0d1015)',
		glow: 'rgba(148, 163, 184, 0.04)',
		word: 'rgba(226, 232, 240, 0.03)'
	},
	{
		id: 'red',
		label: 'Signal Red',
		accent: '#f87171',
		wallpaper:
			'radial-gradient(circle at 16% 8%, rgba(248, 113, 113, 0.11), transparent 31%), radial-gradient(circle at 86% 86%, rgba(251, 191, 36, 0.04), transparent 32%), linear-gradient(145deg, #0d0708, #0b0709 52%, #130b0c)',
		glow: 'rgba(248, 113, 113, 0.05)',
		word: 'rgba(252, 165, 165, 0.035)'
	}
];

export const TRIAL_THEMES = ['spectrum', 'amber', 'violet'] as const;

export function themeById(id: string | undefined): DesktopTheme {
	return DESKTOP_THEMES.find((theme) => theme.id === id) ?? DESKTOP_THEMES[0];
}

export function applyThemeVars(theme: DesktopTheme) {
	document.documentElement.style.setProperty('--forge-theme-wallpaper', theme.wallpaper);
	document.documentElement.style.setProperty('--forge-theme-glow', theme.glow);
	document.documentElement.style.setProperty('--forge-theme-word', theme.word);
}
