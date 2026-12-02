import { flushPromises, mount } from '@vue/test-utils';
import { createPinia, setActivePinia } from 'pinia';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { setClient, type FmClient } from '../../api/client';
import { createMockClient, type MockOptions } from '../../api/mock';
import { MOCK_ADOBE_PACKAGE_FOLDER, mockAdobeMachine } from '../../api/mockAdobe';
import { setLocale } from '../../i18n';
import AdobePluginsSettings from './AdobePluginsSettings.vue';

vi.mock('@tauri-apps/api/core', () => ({ invoke: vi.fn(), isTauri: () => false }));

let client: FmClient;

beforeEach(() => {
  setLocale('en');
  setActivePinia(createPinia());
});

afterEach(() => {
  setClient(undefined);
  delete (globalThis as { __fmMockShownFolders?: string[] }).__fmMockShownFolders;
});

async function mountIt(options: MockOptions = {}) {
  client = createMockClient(options);
  setClient(client);
  const wrapper = mount(AdobePluginsSettings, { attachTo: document.body });
  await flushPromises();
  return wrapper;
}

type Wrapper = Awaited<ReturnType<typeof mountIt>>;

const row = (w: Wrapper, host: string) => w.get(`[data-testid="adobe-${host}"]`);
const title = (w: Wrapper, host: string) => row(w, host).get('.title').text();
const line = (w: Wrapper, host: string) => row(w, host).get('.line').text();
const buttons = (w: Wrapper, host: string) =>
  row(w, host)
    .findAll('button')
    .map((b) => [b.text(), b.attributes('aria-label')]);

describe('Settings → Adobe apps (E30.3)', () => {
  it('shows the three apps with their state, and one button per action the core lists', async () => {
    const w = await mountIt();
    expect(w.get('h2').text()).toBe('Adobe apps');
    expect(w.text()).toContain('This copy of Font Fu carries version 0.1.0 of the plugins.');
    expect(title(w, 'photoshop')).toBe('Photoshop 2025');
    expect(line(w, 'photoshop')).toBe('Font Fu plugin 0.1.0 is installed.');
    expect(buttons(w, 'photoshop')).toEqual([['Remove', 'Remove from Photoshop']]);

    expect(title(w, 'indesign')).toBe('InDesign');
    expect(line(w, 'indesign')).toBe('Not on this computer.');
    expect(row(w, 'indesign').findAll('button')).toHaveLength(0);
    expect(row(w, 'indesign').find('.control').exists()).toBe(false);

    expect(title(w, 'illustrator')).toBe('Illustrator 2025');
    expect(line(w, 'illustrator')).toBe('The Font Fu plugin is not installed.');
    expect(buttons(w, 'illustrator')).toEqual([['Install', 'Install in Illustrator']]);
    expect(w.find('[data-testid="adobe-no-installer"]').exists()).toBe(false);
    w.unmount();
  });

  it('installs through the API; Install turns into Remove and takes focus', async () => {
    const w = await mountIt();
    const install = row(w, 'illustrator').get('button');
    (install.element as HTMLElement).focus();
    await install.trigger('click');
    await flushPromises();
    expect((await client.adobePlugins()).hosts[2]!.state).toBe('installed');
    expect(line(w, 'illustrator')).toBe('Font Fu plugin 0.1.0 is installed.');
    expect(buttons(w, 'illustrator')).toEqual([['Remove', 'Remove from Illustrator']]);
    expect(document.activeElement).toBe(row(w, 'illustrator').get('button').element);
    w.unmount();
  });

  it('removes through the API; Remove turns into Install and takes focus', async () => {
    const w = await mountIt();
    const remove = row(w, 'photoshop').get('button');
    (remove.element as HTMLElement).focus();
    await remove.trigger('click');
    await flushPromises();
    expect(line(w, 'photoshop')).toBe('The Font Fu plugin is not installed.');
    expect(buttons(w, 'photoshop')).toEqual([['Install', 'Install in Photoshop']]);
    expect(document.activeElement?.getAttribute('aria-label')).toBe('Install in Photoshop');
    w.unmount();
  });

  it('moves focus to the heading when the row has no button left', async () => {
    const m = mockAdobeMachine();
    // A build without plugin files: after Remove no Install can follow.
    m.bundled = null;
    m.apps.photoshop.listed = '0.0.9';
    const w2 = await mountIt({ adobe: m });
    expect(buttons(w2, 'photoshop').map(([text]) => text)).toEqual(['Remove']);
    const remove = row(w2, 'photoshop').get('button');
    (remove.element as HTMLElement).focus();
    await remove.trigger('click');
    await flushPromises();
    expect(row(w2, 'photoshop').findAll('button')).toHaveLength(0);
    expect(document.activeElement).toBe(w2.get('h2').element);
    w2.unmount();
  });

  it('leaves focus alone when it is still on a control', async () => {
    const w = await mountIt({ adobe: 'noInstaller' });
    const show = row(w, 'illustrator').get('button');
    (show.element as HTMLElement).focus();
    await show.trigger('click');
    await flushPromises();
    expect(document.activeElement).toBe(show.element);
    w.unmount();
  });

  it('without the Creative Cloud installer says what installing needs and offers Show file', async () => {
    const w = await mountIt({ adobe: 'noInstaller' });
    expect(w.get('[data-testid="adobe-no-installer"]').text()).toContain(
      'Installing needs the Creative Cloud desktop app 5.7 or later.',
    );
    expect(buttons(w, 'photoshop')).toEqual([['Show file', 'Show file for Photoshop']]);
    expect(buttons(w, 'illustrator')).toEqual([['Show file', 'Show file for Illustrator']]);
    expect(row(w, 'indesign').findAll('button')).toHaveLength(0);
    await row(w, 'illustrator').get('button').trigger('click');
    await flushPromises();
    expect((globalThis as { __fmMockShownFolders?: string[] }).__fmMockShownFolders).toEqual([
      MOCK_ADOBE_PACKAGE_FOLDER,
    ]);
    w.unmount();
  });

  it('on Linux says Adobe makes the apps only for Windows and macOS, and nothing else', async () => {
    const w = await mountIt({ adobe: 'linux' });
    expect(w.get('[data-testid="adobe-unsupported"]').text()).toBe(
      'Adobe makes Photoshop, InDesign and Illustrator only for Windows and macOS, so there is no plugin to install here.',
    );
    expect(w.findAll('button')).toHaveLength(0);
    expect(w.find('.ui-setting-group').exists()).toBe(false);
    expect(w.find('.lead').exists()).toBe(false);
    w.unmount();
  });

  it('shows a plugin Font Fu leaves alone, and an older one with Update and Remove', async () => {
    const m = mockAdobeMachine();
    m.apps.photoshop = { appVersion: '2025', listed: '0.0.9', developer: null, ours: true };
    m.apps.indesign = { appVersion: '2026', listed: '0.1.0', developer: null, ours: false };
    m.apps.illustrator = { appVersion: '2025', listed: null, developer: '0.1.0', ours: false };
    const w = await mountIt({ adobe: m });
    expect(line(w, 'photoshop')).toBe('Font Fu plugin 0.0.9 is installed. Version 0.1.0 is newer.');
    expect(buttons(w, 'photoshop').map(([text]) => text)).toEqual(['Update', 'Remove']);
    expect(line(w, 'indesign')).toBe(
      'Font Fu plugin 0.1.0 was installed another way. Font Fu leaves it alone.',
    );
    expect(row(w, 'indesign').findAll('button')).toHaveLength(0);
    expect(line(w, 'illustrator')).toBe(
      'Font Fu plugin 0.1.0 is loaded from the developer folder. Font Fu leaves it alone.',
    );
    expect(row(w, 'illustrator').findAll('button')).toHaveLength(0);

    await row(w, 'photoshop').get('button').trigger('click');
    await flushPromises();
    expect(line(w, 'photoshop')).toBe('Font Fu plugin 0.1.0 is installed.');
    expect(document.activeElement?.getAttribute('aria-label')).toBe('Remove from Photoshop');
    w.unmount();
  });

  it('says when this build carries no plugin files', async () => {
    const m = mockAdobeMachine();
    m.bundled = null;
    const w = await mountIt({ adobe: m });
    expect(w.text()).toContain(
      'This build of Font Fu carries no plugin files, so it cannot install them.',
    );
    expect(row(w, 'illustrator').findAll('button')).toHaveLength(0);
    w.unmount();
  });

  it('says a failed action on its row through the error catalog, with its code', async () => {
    const w = await mountIt();
    vi.spyOn(client, 'installAdobePlugin').mockRejectedValueOnce({
      code: 'permissionDenied',
      message: 'The Creative Cloud installer asked for an administrator.',
      detail: null,
      key: 'adobePlugin.needsAdministrator',
      params: {},
    });
    await row(w, 'illustrator').get('button').trigger('click');
    await flushPromises();
    const alert = row(w, 'illustrator').get('[role="alert"]');
    expect(alert.text()).toContain(
      'The Creative Cloud installer asked for an administrator. Font Fu installs plugins for you only, so it stopped.',
    );
    expect(alert.text()).toContain('adobePlugin.needsAdministrator');
    expect(row(w, 'illustrator').get('button').attributes('aria-describedby')).toContain(
      alert.attributes('id'),
    );
    expect(line(w, 'illustrator')).toBe('The Font Fu plugin is not installed.');
    w.unmount();
  });

  it('says in German when the state cannot be read', async () => {
    setLocale('de');
    client = createMockClient();
    client.adobePlugins = async () => {
      throw {
        code: 'unsupported',
        message: 'Plugins for Adobe apps are not available here.',
        detail: null,
        key: 'adobePlugin.unavailable',
        params: {},
      };
    };
    setClient(client);
    const w = mount(AdobePluginsSettings, { attachTo: document.body });
    await flushPromises();
    expect(w.get('[role="alert"]').text()).toContain(
      'Plug-ins für Adobe-Apps sind hier nicht verfügbar.',
    );
    w.unmount();
  });
});
