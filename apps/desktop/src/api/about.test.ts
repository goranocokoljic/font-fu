import { describe, expect, it } from 'vitest';
import { aboutDetails, apiShort, platformName } from './about';
import { mockAppInfo } from './mock';

describe('about', () => {
  it('names the system as its maker writes it', () => {
    expect(platformName('windows')).toBe('Windows');
    expect(platformName('macos')).toBe('macOS');
    expect(platformName('linux')).toBe('Linux');
  });

  it('shows the API as major.minor', () => {
    expect(apiShort({ major: 1, minor: 0, patch: 3 })).toBe('1.0');
  });

  it('lays out the details: name, version, commit, date, API and system with its architecture', () => {
    const info = { ...mockAppInfo, apiVersion: { major: 1, minor: 0, patch: 0 } };
    expect(aboutDetails(info)).toBe(
      [
        'Font Fu (mock) 0.1.0',
        'Commit: 1a2b3c4',
        'Built: 2026-12-05T12:00:00Z',
        'API: 1.0.0',
        'System: Linux x86_64',
      ].join('\n'),
    );
  });

  it('leaves out what a local build does not know', () => {
    const info = {
      ...mockAppInfo,
      commit: null,
      buildDate: null,
      arch: null,
      platform: 'macos' as const,
    };
    expect(aboutDetails(info)).not.toMatch(/Commit|Built/);
    expect(aboutDetails(info)).toMatch(/System: macOS$/);
  });
});
