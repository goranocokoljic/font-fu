import { afterEach, describe, expect, it } from 'vitest';
import { familyKey } from '../list/rows';
import { LIVE_TEXT_WAIT_MS, liveTextSettled, shareOnArrival } from './useFamilyNavigation';

/** A Grid card's live text (CardLiveText) with the specimen line in it. */
function card(state: 'loading' | 'ready'): { live: HTMLElement; line: HTMLElement } {
  const live = document.createElement('div');
  live.dataset.testid = 'card-live-text';
  live.dataset.state = state;
  live.style.fontSize = '40px';
  const line = document.createElement('span');
  live.append(line);
  document.body.append(live);
  return { live, line };
}

afterEach(() => document.body.replaceChildren());

describe("Back waits for a card's live text", () => {
  it('waits while the text is still in the fallback font, and until its size holds', async () => {
    const { live, line } = card('loading');
    let settled = false;
    const wait = liveTextSettled(line).then(() => (settled = true));
    await new Promise((done) => setTimeout(done, 40));
    expect(settled).toBe(false);
    // The face is in; the fit measures a new size once more.
    live.dataset.state = 'ready';
    live.style.fontSize = '31px';
    await wait;
    expect(settled).toBe(true);
    expect(live.style.fontSize).toBe('31px');
  });

  it('does not wait for a specimen that is no live text, nor for one that is ready', async () => {
    const plain = document.createElement('span');
    document.body.append(plain);
    const started = performance.now();
    await liveTextSettled(plain);
    await liveTextSettled(null);
    expect(performance.now() - started).toBeLessThan(LIVE_TEXT_WAIT_MS / 2);
    const { line } = card('ready');
    await liveTextSettled(line);
    expect(performance.now() - started).toBeLessThan(LIVE_TEXT_WAIT_MS);
  });

  it('gives up after a moment: Back never hangs on a face that does not load', async () => {
    const { line } = card('loading');
    const started = performance.now();
    await liveTextSettled(line);
    const took = performance.now() - started;
    expect(took).toBeGreaterThanOrEqual(LIVE_TEXT_WAIT_MS - 20);
    expect(took).toBeLessThan(LIVE_TEXT_WAIT_MS * 4);
  });

  it('names the text of the card as the moving specimen only once it is drawn as it stays', async () => {
    const family = 7;
    const row = document.createElement('div');
    row.dataset.key = familyKey(family);
    row.tabIndex = 0;
    // On screen: jsdom lays nothing out.
    row.getBoundingClientRect = () => ({ top: 10, bottom: 200 }) as DOMRect;
    const live = document.createElement('div');
    live.className = 'live';
    live.dataset.testid = 'card-live-text';
    live.dataset.state = 'loading';
    const line = document.createElement('span');
    line.className = 'line';
    live.append(line);
    row.append(live);
    document.body.append(row);
    const name = () => line.style.getPropertyValue('view-transition-name');

    const arrived = shareOnArrival(family);
    await new Promise((done) => setTimeout(done, 40));
    // Still in the fallback font: the hero's text is not sent to this drawing.
    expect(name()).toBe('');
    live.dataset.state = 'ready';
    await arrived;
    expect(name()).not.toBe('');
    expect(document.activeElement).toBe(row);
  });
});
