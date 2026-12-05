import { readFileSync } from 'node:fs';
import { defineConfig } from 'vitest/config';
import { stampCepManifest } from '../../scripts/plugins/pack.mjs';
import { manifestVersion } from '../../scripts/release/dev-build.mjs';

/** The app's version (the workspace version of Cargo.toml): the manifest carries it (E62.7). */
const version = manifestVersion(readFileSync('../../Cargo.toml', 'utf-8'));

// CEP loads `index.html` with a classic script and `jsx/host.jsx` into the
// host's ExtendScript engine; Node's modules come from `cep_node` at run time.
export default defineConfig({
  build: {
    target: 'es2020',
    lib: {
      entry: 'src/main.ts',
      formats: ['iife'],
      name: 'FontFu',
      fileName: () => 'index.js',
    },
  },
  plugins: [
    {
      name: 'cep-files',
      generateBundle() {
        // The source manifest says 0.0.0: the build stamps the app's version into it.
        const manifest = stampCepManifest(readFileSync('CSXS/manifest.xml', 'utf-8'), version);
        this.emitFile({ type: 'asset', fileName: 'CSXS/manifest.xml', source: manifest });
        for (const fileName of ['index.html', 'jsx/host.jsx']) {
          this.emitFile({ type: 'asset', fileName, source: readFileSync(fileName, 'utf-8') });
        }
      },
    },
  ],
  test: { include: ['test/**/*.test.ts'] },
});
