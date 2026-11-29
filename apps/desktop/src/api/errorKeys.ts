// An error with its own code (E59.2) for the TypeScript mock: the same key,
// kind and English sentence as `fm_api::error_key`, from the generated
// `ERROR_KEYS`. The sentence is filled from the values the same way
// `ErrorKey::render` does: every `{name}` the values have is replaced.
import { ERROR_KEYS, type ApiError, type ErrorKey } from './types';

/** `message` with every `{name}` that `params` has replaced by its value. */
export function renderErrorMessage(
  message: string,
  params: Readonly<Record<string, string>>,
): string {
  return message.replace(/\{([^{}]*)\}/g, (whole, name: string) =>
    Object.prototype.hasOwnProperty.call(params, name) ? params[name] : whole,
  );
}

/** The error `key` with its values: its kind is the key's, its message the key's sentence. */
export function coded(
  key: ErrorKey,
  params: Readonly<Record<string, string | number>> = {},
): ApiError {
  const values: Record<string, string> = {};
  for (const [name, value] of Object.entries(params)) values[name] = String(value);
  const info = ERROR_KEYS[key];
  return {
    code: info.code,
    message: renderErrorMessage(info.message, values),
    detail: null,
    key,
    params: values,
  };
}
