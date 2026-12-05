// One manifest per host from the source `manifest.json`. Photoshop 2025
// refuses a third-party manifest whose `host` is an array ("Expected the
// host attribute to be an object for the 3P Plugin", E30.0 spike), so the
// build emits `dist/<folder>/` per host, each with `host` as that one
// object and its own id and name, next to the same `index.html` and `index.js`.

/** The UXP host code → the dist folder and the id suffix. */
export const HOST_FOLDERS: Readonly<Record<string, string>> = { PS: 'photoshop', ID: 'indesign' };

/**
 * The plugin id per UXP host code, from Adobe's Developer Distribution portal
 * (E30.3, ADR 0018 "Distribution"). A `.ccx` must carry the id the portal gave;
 * the core's installer (`fm_core::adobe_plugins::plugin_facts`) knows the same ids.
 */
export const HOST_IDS: Readonly<Record<string, string>> = { PS: '8d1a4073', ID: '50f93fdc' };

/**
 * The plugin name per UXP host code. Adobe's installer agent removes a plugin by
 * its name, so each host's plugin has its own (`fm_core::adobe_plugins::plugin_facts`).
 */
export const HOST_NAMES: Readonly<Record<string, string>> = {
  PS: 'Font Fu for Photoshop',
  ID: 'Font Fu for InDesign',
};

export interface HostEntry {
  app: string;
  minVersion: string;
}

export interface SourceManifest {
  $schema?: string;
  id: string;
  host: HostEntry[];
  [key: string]: unknown;
}

export type HostManifest = Omit<SourceManifest, '$schema' | 'host'> & {
  host: HostEntry;
  version: string;
};

/**
 * The manifest for one host: `host` as an object, the id and the name for that
 * host, no `$schema`, and `version` the app's (E62.7: the workspace version of
 * Cargo.toml is the only place that says it; the source manifest has none). The
 * panel's label stays the source's ("Font Fu").
 */
export function hostManifest(
  source: SourceManifest,
  host: HostEntry,
  version: string,
): HostManifest {
  const id = HOST_IDS[host.app];
  const name = HOST_NAMES[host.app];
  if (!HOST_FOLDERS[host.app] || !id || !name) {
    throw new Error(`no dist folder for the UXP host ${host.app}`);
  }
  const rest: Record<string, unknown> = { ...source };
  delete rest.$schema;
  return { ...rest, id, name, version, host } as HostManifest;
}

/** Every host's manifest at the app's `version`, by its dist folder. */
export function hostManifests(source: SourceManifest, version: string): Map<string, HostManifest> {
  return new Map(
    source.host.map((h) => [HOST_FOLDERS[h.app] ?? h.app, hostManifest(source, h, version)]),
  );
}
