// Font Fu's plugins in the Adobe apps for the TypeScript mock (E30.3): a copy of the rule
// of `fm_core::adobe_plugins` (which state each app is in and what the user can do) over
// an in-memory machine. The sample machine has Photoshop 2025 with the plugin Font Fu
// installed, no InDesign, and Illustrator 2025 without the plugin.
import { coded } from './errorKeys';
import type {
  AdobeHost,
  AdobePlugin,
  AdobePluginAction,
  AdobePluginState,
  AdobePluginsStatus,
} from './types';

/**
 * The machine the mock answers for: `sample` (the default), `linux` (no Adobe app exists
 * for the system) or `noInstaller` (the Creative Cloud installer is not here, so the
 * plugin file is shown instead of installed).
 */
export type MockAdobeScenario = 'sample' | 'linux' | 'noInstaller';

/** The apps in `AdobeHost::ALL` order. */
export const ADOBE_HOSTS: readonly AdobeHost[] = ['photoshop', 'indesign', 'illustrator'];

/** The version of the plugins the mock app carries. */
export const MOCK_ADOBE_BUNDLED = '0.1.0';

/** Where the mock app keeps its plugin files. */
export const MOCK_ADOBE_PACKAGE_FOLDER = '/Applications/Font Fu.app/Contents/Resources/plugins';

/** `AdobeHost::app_name`. */
export const ADOBE_APP_NAMES: Record<AdobeHost, string> = {
  photoshop: 'Photoshop',
  indesign: 'InDesign',
  illustrator: 'Illustrator',
};

/** `fm_core::adobe_plugins::package_name`. */
export const mockAdobePackage = (host: AdobeHost, version = MOCK_ADOBE_BUNDLED): string =>
  `${MOCK_ADOBE_PACKAGE_FOLDER}/font-fu-${host}_${version}.${host === 'illustrator' ? 'zxp' : 'ccx'}`;

/** One app on the mock machine. */
export interface MockAdobeApp {
  /** The app's version; `null` when it is not on the machine. */
  appVersion: string | null;
  /** The plugin the installer lists; `null` when it lists none. */
  listed: string | null;
  /** The plugin loaded from the developer folder; `null` when none is. */
  developer: string | null;
  /** Whether Font Fu's list of installed plugins has this app (the ledger). */
  ours: boolean;
}

/** The whole mock machine. */
export interface MockAdobeMachine {
  supported: boolean;
  installerFound: boolean;
  /** The version of the plugin files this build carries; `null` for none. */
  bundled: string | null;
  apps: Record<AdobeHost, MockAdobeApp>;
}

/** The machine of a scenario. */
export function mockAdobeMachine(scenario: MockAdobeScenario = 'sample'): MockAdobeMachine {
  return {
    supported: scenario !== 'linux',
    installerFound: scenario === 'sample',
    bundled: MOCK_ADOBE_BUNDLED,
    apps: {
      photoshop: {
        appVersion: '2025',
        listed: scenario === 'noInstaller' ? null : MOCK_ADOBE_BUNDLED,
        developer: null,
        ours: scenario !== 'noInstaller',
      },
      indesign: { appVersion: null, listed: null, developer: null, ours: false },
      illustrator: { appVersion: '2025', listed: null, developer: null, ours: false },
    },
  };
}

/** Dotted versions compared number by number, as `version_order` does. */
function older(a: string, b: string): boolean {
  const x = a.split('.').map((n) => Number.parseInt(n, 10) || 0);
  const y = b.split('.').map((n) => Number.parseInt(n, 10) || 0);
  for (let i = 0; i < Math.max(x.length, y.length); i++) {
    const d = (x[i] ?? 0) - (y[i] ?? 0);
    if (d !== 0) return d < 0;
  }
  return false;
}

/** `AdobePlugins::find`: one app's state and actions. */
function find(m: MockAdobeMachine, host: AdobeHost): AdobePlugin {
  const app = m.apps[host];
  const pkg = m.bundled ? mockAdobePackage(host, m.bundled) : null;
  if (app.appVersion === null) {
    return {
      host,
      appVersion: null,
      state: 'appMissing',
      pluginVersion: null,
      package: pkg,
      actions: [],
    };
  }
  let state: AdobePluginState;
  let pluginVersion: string | null = null;
  if (app.listed !== null && app.ours) {
    // Against the app's own version, as the core does, even in a build without plugin files.
    state = older(app.listed, MOCK_ADOBE_BUNDLED) ? 'outdated' : 'installed';
    pluginVersion = app.listed;
  } else if (app.listed !== null) {
    state = 'installedElsewhere';
    pluginVersion = app.listed;
  } else if (app.developer !== null) {
    state = 'developerLoaded';
    pluginVersion = app.developer;
  } else {
    state = 'notInstalled';
  }
  const actions: AdobePluginAction[] = [];
  if (!m.installerFound) {
    if (pkg && state === 'notInstalled') actions.push('showPackage');
  } else if (state === 'notInstalled' && pkg) {
    actions.push('install');
  } else if (state === 'outdated') {
    if (pkg) actions.push('update');
    actions.push('remove');
  } else if (state === 'installed') {
    actions.push('remove');
  }
  return { host, appVersion: app.appVersion, state, pluginVersion, package: pkg, actions };
}

/** `AdobePlugins::status`. */
export function mockAdobeStatus(m: MockAdobeMachine): AdobePluginsStatus {
  if (!m.supported)
    return { supported: false, installerFound: false, bundledVersion: null, hosts: [] };
  return {
    supported: true,
    installerFound: m.installerFound,
    bundledVersion: m.bundled,
    hosts: ADOBE_HOSTS.map((h) => find(m, h)),
  };
}

/** `AdobePlugins::install`: installs or updates, then the status. */
export function mockAdobeInstall(m: MockAdobeMachine, host: AdobeHost): AdobePluginsStatus {
  if (!m.supported) throw coded('adobePlugin.unavailable');
  const app = ADOBE_APP_NAMES[host];
  const found = find(m, host);
  if (found.state === 'appMissing') throw coded('adobePlugin.appMissing', { app });
  if (!found.package || !m.bundled) throw coded('adobePlugin.noPackage', { app });
  if (!m.installerFound)
    throw coded('adobePlugin.installerMissing', { path: MOCK_ADOBE_PACKAGE_FOLDER });
  if (found.state === 'installedElsewhere' || found.state === 'developerLoaded')
    throw coded('adobePlugin.notOurs', { app });
  m.apps[host] = { ...m.apps[host], listed: m.bundled, ours: true };
  return mockAdobeStatus(m);
}

/** `AdobePlugins::remove`: removes the plugin Font Fu installed, then the status. */
export function mockAdobeRemove(m: MockAdobeMachine, host: AdobeHost): AdobePluginsStatus {
  if (!m.supported) throw coded('adobePlugin.unavailable');
  const app = ADOBE_APP_NAMES[host];
  const found = find(m, host);
  if (found.state === 'appMissing') throw coded('adobePlugin.appMissing', { app });
  if (found.state === 'notInstalled' && m.installerFound) {
    // Removed outside Font Fu: forget it, nothing to run.
    m.apps[host] = { ...m.apps[host], ours: false };
    return mockAdobeStatus(m);
  }
  if ((found.state !== 'installed' && found.state !== 'outdated') || !m.installerFound)
    throw coded('adobePlugin.notOurs', { app });
  m.apps[host] = { ...m.apps[host], listed: null, ours: false };
  return mockAdobeStatus(m);
}

/** The folder `showAdobePluginPackage` opens: the package's, refused without one. */
export function mockAdobePackageFolder(m: MockAdobeMachine, host: AdobeHost): string {
  const pkg = m.supported ? find(m, host).package : null;
  if (!pkg) throw coded('adobePlugin.noPackage', { app: ADOBE_APP_NAMES[host] });
  return pkg.slice(0, pkg.lastIndexOf('/'));
}
