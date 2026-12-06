import type { AppCategory } from './app-catalog';

export type AppId =
	| 'welcome'
	| 'admin'
	| 'stripe'
	| 'email'
	| 'settings'
	| 'credits'
	| 'taskmanager'
	| 'rtltest'
	| 'hackrftest'
	| 'premium'
	| 'patreon';

export type IconName =
	| 'hammer'
	| 'card'
	| 'mail'
	| 'radio'
	| 'terminal'
	| 'folder'
	| 'sliders'
	| 'wave'
	| 'satellite'
	| 'cpu'
	| 'shield';

export interface AppDefinition {
	id: string;
	name: string;
	shortName: string;
	icon: IconName;
	accent: string;
	defaultWidth: number;
	defaultHeight: number;
	minWidth: number;
	minHeight: number;
	singleInstance: boolean;
	preferredMode: 'tile' | 'float';
	category: AppCategory;
	capabilities: string[];
	adminOnly?: boolean;
	description?: string;
	premium?: boolean;
	dev?: boolean;
}

export const APPS: Record<AppId, AppDefinition> = {
	welcome: {
		id: 'welcome',
		name: 'Welcome to SpectrumDesktop',
		shortName: 'Welcome',
		icon: 'wave',
		accent: 'var(--forge-cyan)',
		defaultWidth: 820,
		defaultHeight: 560,
		minWidth: 520,
		minHeight: 360,
		singleInstance: true,
		preferredMode: 'tile',
		category: 'utilities',
		capabilities: []
	},
	admin: {
		id: 'admin',
		name: 'Admin',
		shortName: 'Admin',
		icon: 'shield',
		accent: 'var(--forge-violet)',
		defaultWidth: 1040,
		defaultHeight: 720,
		minWidth: 760,
		minHeight: 480,
		singleInstance: true,
		preferredMode: 'tile',
		category: 'system',
		capabilities: [],
		adminOnly: true
	},
	stripe: {
		id: 'stripe',
		name: 'Stripe',
		shortName: 'Stripe',
		icon: 'card',
		accent: 'var(--forge-green)',
		defaultWidth: 860,
		defaultHeight: 680,
		minWidth: 640,
		minHeight: 480,
		singleInstance: true,
		preferredMode: 'tile',
		category: 'system',
		capabilities: [],
		adminOnly: true
	},
	email: {
		id: 'email',
		name: 'Resend Email',
		shortName: 'Email',
		icon: 'mail',
		accent: 'var(--forge-amber)',
		defaultWidth: 760,
		defaultHeight: 640,
		minWidth: 560,
		minHeight: 440,
		singleInstance: true,
		preferredMode: 'tile',
		category: 'system',
		capabilities: [],
		adminOnly: true
	},
	taskmanager: {
		id: 'taskmanager',
		name: 'Task Manager',
		shortName: 'Task Manager',
		icon: 'cpu',
		accent: 'var(--forge-violet)',
		defaultWidth: 980,
		defaultHeight: 700,
		minWidth: 700,
		minHeight: 500,
		singleInstance: true,
		preferredMode: 'tile',
		category: 'utilities',
		capabilities: []
	},
	settings: {
		id: 'settings',
		name: 'Settings',
		shortName: 'Settings',
		icon: 'sliders',
		accent: 'var(--forge-cyan)',
		defaultWidth: 760,
		defaultHeight: 540,
		minWidth: 480,
		minHeight: 340,
		singleInstance: true,
		preferredMode: 'float',
		category: 'utilities',
		capabilities: []
	},
	credits: {
		id: 'credits',
		name: 'Credits & licenses',
		shortName: 'Credits',
		icon: 'shield',
		accent: 'var(--forge-amber)',
		defaultWidth: 980,
		defaultHeight: 680,
		minWidth: 680,
		minHeight: 460,
		singleInstance: true,
		preferredMode: 'tile',
		category: 'system',
		capabilities: []
	},
	rtltest: {
		id: 'rtltest',
		name: 'RTL Test',
		shortName: 'RTL Test',
		icon: 'radio',
		accent: 'var(--forge-amber)',
		defaultWidth: 920,
		defaultHeight: 660,
		minWidth: 640,
		minHeight: 460,
		singleInstance: true,
		preferredMode: 'tile',
		category: 'diagnostics',
		capabilities: ['sdr.rtl']
	},
	hackrftest: {
		id: 'hackrftest',
		name: 'HackRF Test',
		shortName: 'HackRF Test',
		icon: 'radio',
		accent: 'var(--forge-pink)',
		defaultWidth: 920,
		defaultHeight: 660,
		minWidth: 640,
		minHeight: 460,
		singleInstance: true,
		preferredMode: 'tile',
		category: 'diagnostics',
		capabilities: ['sdr.hackrf']
	},
	patreon: {
		id: 'patreon',
		name: 'Patreon',
		shortName: 'Patreon',
		icon: 'shield',
		accent: 'var(--forge-violet)',
		defaultWidth: 760,
		defaultHeight: 680,
		minWidth: 520,
		minHeight: 420,
		singleInstance: true,
		preferredMode: 'tile',
		category: 'utilities',
		capabilities: [],
		description: 'connect Patreon for supporter access'
	},
	premium: {
		id: 'premium',
		name: 'Spectrum Premium',
		shortName: 'Premium',
		icon: 'shield',
		accent: 'var(--forge-violet)',
		defaultWidth: 640,
		defaultHeight: 620,
		minWidth: 460,
		minHeight: 420,
		singleInstance: true,
		preferredMode: 'float',
		category: 'utilities',
		capabilities: [],
		adminOnly: true
	}
};

export const APP_LIST = Object.values(APPS);
