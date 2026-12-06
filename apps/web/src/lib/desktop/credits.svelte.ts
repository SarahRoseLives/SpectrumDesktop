import { writable } from 'svelte/store';

export const creditsTarget = writable<string | null>(null);
