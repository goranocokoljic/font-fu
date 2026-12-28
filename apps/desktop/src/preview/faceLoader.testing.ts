// A loader for component tests (jsdom has no CSS Font Loading API): every file loads, but the
// faces in `refused`, whose load fails as the webview's does. Tests only.
import type { FaceId } from '../api/types';
import { FaceLoader } from './faceLoader';

export function testFaceLoader(refused: readonly FaceId[] = [], maxIdle?: number): FaceLoader {
  return new FaceLoader({
    fonts: { add: () => undefined, delete: () => true },
    create: (_family, source) => ({
      load: () =>
        refused.some((id) => source === `url("/f/${id}")`)
          ? Promise.reject(new Error('NetworkError'))
          : Promise.resolve(),
    }),
    url: (face) => `/f/${face}`,
    maxIdle,
  });
}
