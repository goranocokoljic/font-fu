// A failure on cue for the browser specs (E59.4): `window.__fmMockFailNext` names a client
// method and the error its next call throws, by its own code and values, as the core
// would send it. It stands in for refusals the browser mock does not model (a web export a
// font's license forbids). Each queued failure is used once; nothing queued, nothing changes.
import type { FmClient } from './client';
import { coded } from './errorKeys';
import type { ErrorKey } from './types';

/** One failure: the next call of `method` throws the error `key` with `params`. */
export interface MockFailure {
  method: keyof FmClient;
  key: ErrorKey;
  params?: Record<string, string | number>;
}

type FailHost = { __fmMockFailNext?: MockFailure[] };

/** `client` with every method first checking the queue of failures on cue. */
export function withFailNext(client: FmClient): FmClient {
  return new Proxy(client, {
    get(target, prop, receiver) {
      const value: unknown = Reflect.get(target, prop, receiver);
      if (typeof value !== 'function') return value;
      return (...args: unknown[]) => {
        const queue = (globalThis as FailHost).__fmMockFailNext;
        const at = queue?.findIndex((f) => f.method === prop) ?? -1;
        if (queue && at >= 0) {
          const [failure] = queue.splice(at, 1);
          return Promise.reject(coded(failure!.key, failure!.params));
        }
        return (value as (...a: unknown[]) => unknown).apply(target, args);
      };
    },
  });
}
