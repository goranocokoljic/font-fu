// An error, shown (E59.4): the message in the UI's language with its values in <bdi>, the
// core's own sentence under a general line, and the code after it (quiet, monospace, named
// for a screen reader, never translated). A toast for an error has Copy for both.
import { flushPromises, mount } from '@vue/test-utils';
import { createPinia, setActivePinia } from 'pinia';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { nextTick } from 'vue';
import { coded } from '../api/errorKeys';
import { setLocale, t } from '../i18n';
import { useToastStore } from '../stores/toast';
import ErrorCode from './ErrorCode.vue';
import ErrorText from './ErrorText.vue';
import ToastMessage from './ToastMessage.vue';
import THEME from '../styles/theme.css?raw';

vi.mock('../api/clipboard', () => ({ copyText: vi.fn(() => Promise.resolve()) }));

afterEach(() => setLocale('en'));

describe('ErrorText (E59.4)', () => {
  it('says the message in German with the path in <bdi> and the code after it', () => {
    setLocale('de');
    const w = mount(ErrorText, {
      props: { error: coded('folder.notFound', { path: '/Volumes/Gone/Fonts' }) },
    });
    expect(w.find('.fm-error-message').text()).toBe(
      'Der Ordner /Volumes/Gone/Fonts wurde nicht gefunden.',
    );
    expect(w.find('bdi').text()).toBe('/Volumes/Gone/Fonts');
    const code = w.find('.fm-error-code');
    expect(code.find('code').text()).toBe('folder.notFound');
    expect(code.find('code').attributes('translate')).toBe('no');
    expect(code.find('.sr-only').text()).toBe(t('common.errorCode'));
    // The code comes after the message, so a screen reader reads it after.
    expect(w.text().indexOf('folder.notFound')).toBeGreaterThan(w.text().indexOf('gefunden'));
  });

  it('puts the message inside a sentence of its own', () => {
    setLocale('de');
    const w = mount(ErrorText, {
      props: {
        error: coded('collection.nameTaken', { name: 'Display' }),
        around: (m: string) => `Vorne: ${m} Hinten.`,
      },
    });
    expect(w.find('.fm-error-message').text()).toBe(
      'Vorne: Eine Sammlung namens „Display“ gibt es hier schon. Hinten.',
    );
    expect(w.find('bdi').text()).toBe('Display');
  });

  it("shows the general line and the core's sentence under it for an error without a code", () => {
    setLocale('de');
    const w = mount(ErrorText, {
      props: { error: { code: 'io', message: 'The disk said no.', detail: null } },
    });
    expect(w.find('.fm-error-message').text()).toBe(t('errors.io'));
    expect(w.find('.fm-error-detail').text()).toBe('The disk said no.');
    expect(w.find('.fm-error-code').exists()).toBe(false);
  });

  it('shows nothing for an error without a code', () => {
    const w = mount(ErrorCode, { props: { error: { code: 'io', message: 'x' } } });
    expect(w.find('.fm-error-code').exists()).toBe(false);
    expect(w.text()).toBe('');
  });

  it('styles the code small, quiet, monospace and selectable', () => {
    const rule = THEME.match(/\n\.fm-error-code \{([^}]*)\}/)?.[1] ?? '';
    expect(rule).toContain('color: var(--fm-muted)');
    expect(rule).toContain('font-family: var(--fm-font-mono)');
    expect(rule).toContain('font-size: var(--fm-text-xs)');
    expect(rule).toContain('user-select: text');
  });
});

describe('a toast for an error (E59.4)', () => {
  it('shows the code and copies the message with its code', async () => {
    const { copyText } = await import('../api/clipboard');
    setLocale('de');
    const pinia = createPinia();
    setActivePinia(pinia);
    const w = mount(ToastMessage, { global: { plugins: [pinia] }, attachTo: document.body });
    useToastStore().showError(coded('collection.nameTaken', { name: 'Display' }));
    await nextTick();
    const toast = w.find('[data-testid="toast"]');
    expect(toast.find('.fm-error-code code').text()).toBe('collection.nameTaken');
    await toast.find('[data-testid="toast-copy"]').trigger('click');
    await flushPromises();
    expect(copyText).toHaveBeenCalledWith(
      'Eine Sammlung namens „Display“ gibt es hier schon. (collection.nameTaken)',
    );
    expect(toast.find('[data-testid="toast-copy"]').text()).toBe(t('common.copiedError'));
    w.unmount();
  });

  it('puts the message in a sentence and has no Copy for an error without a code', async () => {
    const pinia = createPinia();
    setActivePinia(pinia);
    const toasts = useToastStore();
    toasts.showError(coded('folder.notFound', { path: 'D:\\x' }), undefined, (m) => `Oops: ${m}`);
    expect(toasts.toast).toMatchObject({
      message: 'Oops: The folder D:\\x was not found.',
      code: 'folder.notFound',
      copy: 'Oops: The folder D:\\x was not found. (folder.notFound)',
    });
    toasts.showError(new Error(''), 'Fallback.');
    expect(toasts.toast).toMatchObject({ message: 'Fallback.' });
    expect(toasts.toast?.copy).toBeUndefined();
  });
});
