import { describe, expect, it } from 'vitest';
import cargoToml from '../../../Cargo.toml?raw';
import manifestFile from '../manifest.json';
import schemaFile from '../manifest.schema.json';
import {
  HOST_FOLDERS,
  HOST_IDS,
  HOST_NAMES,
  type SourceManifest,
  hostManifest,
  hostManifests,
} from '../manifests';
import { validate } from '@fm/plugin-shared/json-schema';

const schema = schemaFile as Record<string, unknown>;
const manifest = manifestFile as Record<string, unknown>;
const source = manifestFile as unknown as SourceManifest;

/** The app's version: `[workspace.package] version` of the root Cargo.toml. */
const APP_VERSION = /\[workspace\.package\][^[]*?^version\s*=\s*"([^"]+)"/m.exec(cargoToml)?.[1];

function changed(edit: (m: Record<string, unknown>) => void): Record<string, unknown> {
  const copy = structuredClone(manifest);
  edit(copy);
  return copy;
}

describe('manifest.json', () => {
  it('fits manifest.schema.json', () => {
    expect(validate(schema, manifest)).toEqual([]);
  });

  it('is manifest v5 for InDesign and Photoshop with minimum versions', () => {
    expect(manifest.manifestVersion).toBe(5);
    const hosts = manifest.host as { app: string; minVersion: string }[];
    expect(hosts.map((h) => h.app).sort()).toEqual(['ID', 'PS']);
    for (const h of hosts) expect(h.minVersion).toMatch(/^\d+\.\d+\.\d+$/);
  });

  it('lets the plugin talk to localhost only, on any port', () => {
    // UXP drops a list entry whose host has no top-level domain (127.0.0.1)
    // and takes `localhost` as one; an entry without a port matches any port.
    const permissions = manifest.requiredPermissions as { network: { domains: string[] } };
    expect(permissions.network.domains).toEqual(['http://localhost']);
  });
});

describe('hostManifests', () => {
  it('gives one manifest per host with host as an object and its own id and name', () => {
    const all = hostManifests(source, '1.2.3');
    expect([...all.keys()].sort()).toEqual(['indesign', 'photoshop']);
    const ps = all.get('photoshop')!;
    expect(ps.host).toEqual({ app: 'PS', minVersion: '24.1.0' });
    expect(ps.id).toBe('8d1a4073');
    expect(ps.name).toBe('Font Fu for Photoshop');
    expect(ps).not.toHaveProperty('$schema');
    const id = all.get('indesign')!;
    expect(id.host).toEqual({ app: 'ID', minVersion: '18.5.0' });
    expect(id.id).toBe('50f93fdc');
    expect(id.name).toBe('Font Fu for InDesign');
  });

  it('keeps everything else of the source manifest', () => {
    const ps = hostManifest(source, { app: 'PS', minVersion: '24.1.0' }, '1.2.3');
    for (const [key, value] of Object.entries(source)) {
      if (key === '$schema' || key === 'host' || key === 'id' || key === 'name') continue;
      if (key === 'version') continue;
      expect(ps[key]).toEqual(value);
    }
  });

  it('keeps the panel label of the source', () => {
    const ps = hostManifest(source, { app: 'PS', minVersion: '24.1.0' }, '1.2.3');
    expect(ps.entrypoints).toEqual(source.entrypoints);
  });

  it('refuses a host without a dist folder', () => {
    expect(Object.keys(HOST_FOLDERS).sort()).toEqual(['ID', 'PS']);
    expect(Object.keys(HOST_IDS).sort()).toEqual(['ID', 'PS']);
    expect(Object.keys(HOST_NAMES).sort()).toEqual(['ID', 'PS']);
    expect(() => hostManifest(source, { app: 'ILST', minVersion: '29.0.0' }, '1.2.3')).toThrow(
      /ILST/,
    );
  });
});

// E62.7: the workspace version of Cargo.toml is the only place that says the version; the
// build stamps it into every host's manifest, as the Sketch plugin's build does.
describe('the version', () => {
  it('is not in the source manifest, and the schema refuses one there', () => {
    expect(manifest).not.toHaveProperty('version');
    expect(
      validate(
        schema,
        changed((m) => (m.version = '0.1.0')),
      ),
    ).not.toEqual([]);
  });

  it("is the app's in every host's manifest", () => {
    expect(APP_VERSION).toMatch(/^\d+\.\d+\.\d+$/);
    for (const m of hostManifests(source, APP_VERSION!).values()) {
      expect(m.version).toBe(APP_VERSION);
    }
  });
});

describe('manifest.schema.json', () => {
  it.each<[string, (m: Record<string, unknown>) => void]>([
    ['an older manifest version', (m) => (m.manifestVersion = 4)],
    ['a missing host', (m) => (m.host = [{ app: 'ID', minVersion: '18.5.0' }])],
    [
      'a host twice',
      (m) =>
        (m.host = [
          { app: 'ID', minVersion: '18.5.0' },
          { app: 'ID', minVersion: '19.0.0' },
        ]),
    ],
    [
      'a host without a minimum version',
      (m) => (m.host = [{ app: 'ID' }, { app: 'PS', minVersion: '24.1.0' }]),
    ],
    [
      'another network domain',
      (m) =>
        (m.requiredPermissions = {
          network: { domains: ['http://localhost', 'https://example.com'] },
        }),
    ],
    [
      'localhost with a port',
      (m) => (m.requiredPermissions = { network: { domains: ['http://localhost:27501'] } }),
    ],
    [
      '127.0.0.1, which UXP drops from the list',
      (m) => (m.requiredPermissions = { network: { domains: ['http://127.0.0.1'] } }),
    ],
    ['all domains', (m) => (m.requiredPermissions = { network: { domains: 'all' } })],
    ['no network permission', (m) => (m.requiredPermissions = {})],
    [
      'another permission',
      (m) =>
        (m.requiredPermissions = {
          network: { domains: ['http://localhost'] },
          clipboard: 'readAndWrite',
        }),
    ],
  ])('refuses %s', (_, edit) => {
    expect(validate(schema, changed(edit))).not.toEqual([]);
  });
});
