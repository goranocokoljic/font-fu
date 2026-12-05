// Types of licenses.mjs for apps/desktop/vite.config.ts (vue-tsc checks the config).
import type { Plugin } from 'vite';

/** The vite plugin that records the npm packages of the bundle and their licences (E62.7). */
export function npmLicenses(options?: { out?: string }): Plugin;
