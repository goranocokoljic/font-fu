import vue from '@vitejs/plugin-vue';
import { defineConfig } from 'vitest/config';
import { demoFonts } from '../../scripts/demo/demo-fonts.mjs';
import { npmLicenses } from '../../scripts/licenses/licenses.mjs';
import { demoLibrary } from './src/api/mockDemo.ts';

/**
 * The demo library's faces, what each claims to map, and its axes: the demo build copies
 * their files and fails when a claim is not true of the file (E64.5).
 */
function demoClaims() {
  const lib = demoLibrary();
  return lib.faces.map((d) => ({
    id: d.face.id,
    family: d.face.familyName,
    file: lib.fixtures.get(d.face.id)!,
    chars: [...(lib.chars.get(d.face.family) ?? [])].join(''),
    axes: d.axes,
  }));
}

// Tauri expects a fixed port and must see Rust errors in the terminal.
// npmLicenses: the npm packages of the bundle and their licences, for Settings → About →
// Licenses (E62.7, scripts/licenses/licenses.mjs).
// `--mode demo` (E64.5) builds the browser demo into dist-demo/: relative paths, so it
// works from any sub-path (`/demo/`), and the demo fonts copied in.
export default defineConfig(({ mode }) => ({
  // The demo leaves npm.json alone: it is the app's list, and the demo is no release of it.
  plugins: [vue(), mode === 'demo' ? demoFonts(demoClaims()) : npmLicenses()],
  base: mode === 'demo' ? './' : '/',
  build: mode === 'demo' ? { outDir: 'dist-demo', emptyOutDir: true } : {},
  clearScreen: false,
  server: { port: 1420, strictPort: true, watch: { ignored: ['**/src-tauri/**'] } },
  test: {
    environment: 'jsdom',
    include: ['src/**/*.test.ts'],
    // The contrast test reads the theme's and the print palette's colors, and the motion test
    // every stylesheet of src/styles (`?raw`); a stylesheet left out reads as empty.
    css: { include: [/src[\\/]styles[\\/][\w-]+\.css/] },
    // A CI runner can stall for about 10 s under the parallel load. No test here asserts its time.
    testTimeout: 30_000,
  },
}));
