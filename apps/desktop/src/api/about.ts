// What Settings › About says about this build (E62.7): the system's name, the API version
// as `major.minor`, and the plain-text details "Copy details" puts on the clipboard. The
// facts come from `AppInfo` (fm_api::about); this only lays them out. The details stay in
// English, as a bug report quotes them.
import type { ApiVersion, AppInfo } from './types';

/** The system's name as its maker writes it. */
export function platformName(platform: AppInfo['platform']): string {
  return platform === 'windows' ? 'Windows' : platform === 'macos' ? 'macOS' : 'Linux';
}

/** The API contract as `major.minor` ("API 1.0"). */
export function apiShort(v: ApiVersion): string {
  return `${v.major}.${v.minor}`;
}

/**
 * The details of this build as plain text, one fact per line: name and version, commit,
 * build date, API version, and the system with its architecture. A fact the build does
 * not know (a local build has no commit) is left out.
 */
export function aboutDetails(info: AppInfo): string {
  const { major, minor, patch } = info.apiVersion;
  const system = [platformName(info.platform), info.arch].filter(Boolean).join(' ');
  return [
    `${info.name} ${info.version}`,
    info.commit ? `Commit: ${info.commit}` : null,
    info.buildDate ? `Built: ${info.buildDate}` : null,
    `API: ${major}.${minor}.${patch}`,
    `System: ${system}`,
  ]
    .filter((line): line is string => line !== null)
    .join('\n');
}
