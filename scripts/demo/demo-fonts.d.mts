// Types of demo-fonts.mjs for apps/desktop/vite.config.ts (vue-tsc checks the config).
import type { Plugin } from 'vite';

/** A face of the demo library and what the demo says it holds. */
export interface DemoFontClaim {
  id: number;
  family: string;
  /** Under fixtures/fonts/. */
  file: string;
  /** The letters the demo says the face maps. */
  chars?: string;
  /** Its variation axes; absent: not checked. */
  axes?: { tag: string; min: number | null; default: number | null; max: number | null }[];
}

/** The Vite plugin that copies the demo fonts and their licences into the build (E64.5). */
export function demoFonts(fonts: DemoFontClaim[]): Plugin;
