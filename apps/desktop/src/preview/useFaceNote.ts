// What to say about a face the webview did not load (E65.5, E65.7): that the core drew the
// sample, or that it cannot be drawn, with the core's reason. Nothing for any other face.
// A row says it in its `title`, which is its tooltip and its accessible description.
import type { FaceId } from '../api/types';
import { errorMessage, t } from '../i18n';
import { useCoreImagesStore } from '../stores/coreImages';
import { useFaceLoader } from './faceLoader';

export function useFaceNote(): (face: FaceId | null | undefined) => string | undefined {
  const loader = useFaceLoader();
  const images = useCoreImagesStore();
  return (face) => {
    if (face == null || loader.stateOf(face) !== 'failed') return undefined;
    const error = images.undrawable.get(face);
    return error === undefined
      ? t('duplicatesModule.specimen.drawn')
      : `${t('duplicatesModule.specimen.cannotDraw')} ${errorMessage(error)}`;
  };
}
