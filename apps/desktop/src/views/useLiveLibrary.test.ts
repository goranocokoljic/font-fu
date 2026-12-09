import { flushPromises, mount } from '@vue/test-utils';
import { createPinia, setActivePinia } from 'pinia';
import { afterEach, describe, expect, it } from 'vitest';
import { defineComponent, h } from 'vue';
import { createMemoryHistory, createRouter } from 'vue-router';
import { setClient } from '../api/client';
import { createMockClient } from '../api/mock';
import { useLibraryStore } from '../stores/library';
import { useLiveLibrary } from './useLiveLibrary';

afterEach(() => setClient(undefined));

describe('what a library page listens to', () => {
  it('asks for the list of fonts first; the problems wait until it is there', async () => {
    const pinia = createPinia();
    setActivePinia(pinia);
    const client = createMockClient();
    const calls: string[] = [];
    let open = (): void => undefined;
    const wait = new Promise<void>((done) => (open = done));
    const [list, problems] = [client.listFamilies.bind(client), client.listProblems.bind(client)];
    client.listFamilies = async (req) => {
      calls.push('listFamilies');
      await wait;
      return list(req);
    };
    client.listProblems = () => (calls.push('listProblems'), problems());
    setClient(client);
    const Page = defineComponent({
      setup() {
        useLiveLibrary('family');
        return () => h('div');
      },
    });
    const router = createRouter({
      history: createMemoryHistory(),
      routes: [
        { path: '/', name: 'home', component: Page },
        { path: '/family', name: 'family', component: Page },
      ],
    });
    await router.push('/');
    await router.isReady();
    const library = useLibraryStore(pinia);
    let landed = false;
    const wrapper = mount(Page, { global: { plugins: [pinia, router] } });
    // What a child asks for as it mounts waits for the page's load too.
    void library.listed().then(() => (landed = true));
    await flushPromises();
    expect(calls).toEqual(['listFamilies']);
    expect(landed).toBe(false);
    open();
    await flushPromises();
    await flushPromises();
    expect(landed).toBe(true);
    expect(calls).toContain('listProblems');
    expect(calls.indexOf('listFamilies')).toBeLessThan(calls.indexOf('listProblems'));
    wrapper.unmount();
  });
});
