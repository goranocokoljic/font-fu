import { afterEach, describe, expect, it } from 'vitest';
import { createMockClient } from './mock';
import {
  MOCK_ADOBE_PACKAGE_FOLDER,
  mockAdobeMachine,
  mockAdobePackage,
  mockAdobeStatus,
} from './mockAdobe';

const shown = () => (globalThis as { __fmMockShownFolders?: string[] }).__fmMockShownFolders;

afterEach(() => {
  delete (globalThis as { __fmMockShownFolders?: string[] }).__fmMockShownFolders;
});

describe('MockApi Adobe plugins (E30.3)', () => {
  it('answers the sample machine: Photoshop installed, no InDesign, Illustrator without it', async () => {
    const client = createMockClient();
    const status = await client.adobePlugins();
    expect(status.supported).toBe(true);
    expect(status.installerFound).toBe(true);
    expect(status.bundledVersion).toBe('0.1.0');
    expect(
      status.hosts.map((h) => [h.host, h.appVersion, h.state, h.pluginVersion, h.actions]),
    ).toEqual([
      ['photoshop', '2025', 'installed', '0.1.0', ['remove']],
      ['indesign', null, 'appMissing', null, []],
      ['illustrator', '2025', 'notInstalled', null, ['install']],
    ]);
  });

  it('installs and removes as the core does', async () => {
    const client = createMockClient();
    const installed = await client.installAdobePlugin({ host: 'illustrator' });
    expect(installed.hosts[2]).toMatchObject({
      state: 'installed',
      pluginVersion: '0.1.0',
      actions: ['remove'],
    });
    const removed = await client.removeAdobePlugin({ host: 'photoshop' });
    expect(removed.hosts[0]).toMatchObject({
      state: 'notInstalled',
      pluginVersion: null,
      actions: ['install'],
    });
    expect((await client.adobePlugins()).hosts.map((h) => h.state)).toEqual([
      'notInstalled',
      'appMissing',
      'installed',
    ]);
  });

  it('refuses an app that is not on the machine', async () => {
    const client = createMockClient();
    await expect(client.installAdobePlugin({ host: 'indesign' })).rejects.toMatchObject({
      key: 'adobePlugin.appMissing',
      params: { app: 'InDesign' },
    });
    await expect(client.removeAdobePlugin({ host: 'indesign' })).rejects.toMatchObject({
      key: 'adobePlugin.appMissing',
    });
  });

  it('says on Linux that no Adobe app exists, and refuses every change', async () => {
    const client = createMockClient({ adobe: 'linux' });
    expect(await client.adobePlugins()).toEqual({
      supported: false,
      installerFound: false,
      bundledVersion: null,
      hosts: [],
    });
    await expect(client.installAdobePlugin({ host: 'photoshop' })).rejects.toMatchObject({
      key: 'adobePlugin.unavailable',
    });
    await expect(client.showAdobePluginPackage({ host: 'photoshop' })).rejects.toMatchObject({
      key: 'adobePlugin.noPackage',
    });
  });

  it('shows the plugin file where the Creative Cloud installer is missing', async () => {
    const client = createMockClient({ adobe: 'noInstaller' });
    const status = await client.adobePlugins();
    expect(status.installerFound).toBe(false);
    expect(status.hosts.map((h) => [h.state, h.actions])).toEqual([
      ['notInstalled', ['showPackage']],
      ['appMissing', []],
      ['notInstalled', ['showPackage']],
    ]);
    expect(status.hosts[2].package).toBe(mockAdobePackage('illustrator'));
    await expect(client.installAdobePlugin({ host: 'illustrator' })).rejects.toMatchObject({
      key: 'adobePlugin.installerMissing',
      params: { path: MOCK_ADOBE_PACKAGE_FOLDER },
    });
    await client.showAdobePluginPackage({ host: 'illustrator' });
    expect(shown()).toEqual([MOCK_ADOBE_PACKAGE_FOLDER]);
  });

  it('leaves alone a plugin it did not install, and offers Update for an older one', () => {
    const m = mockAdobeMachine();
    m.apps.photoshop = { appVersion: '2025', listed: '0.0.9', developer: null, ours: true };
    m.apps.illustrator = { appVersion: '2025', listed: '0.1.0', developer: null, ours: false };
    m.apps.indesign = { appVersion: '2025', listed: null, developer: '0.1.0', ours: false };
    const status = mockAdobeStatus(m);
    expect(status.hosts.map((h) => [h.state, h.actions])).toEqual([
      ['outdated', ['update', 'remove']],
      ['developerLoaded', []],
      ['installedElsewhere', []],
    ]);
  });

  it('takes a machine of the test’s own and keeps it apart from the options', async () => {
    const m = mockAdobeMachine();
    m.bundled = null;
    const client = createMockClient({ adobe: m });
    const status = await client.adobePlugins();
    expect(status.bundledVersion).toBeNull();
    expect(status.hosts[2].actions).toEqual([]);
    await expect(client.removeAdobePlugin({ host: 'photoshop' })).resolves.toBeDefined();
    expect(m.apps.photoshop.ours).toBe(true);
  });
});
