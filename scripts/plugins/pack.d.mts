// Types of the parts of pack.mjs the plugin builds and tests use (E62.7).

/** The CEP manifest with the bundle's and every extension's version set to `version`. */
export function stampCepManifest(text: string, version: string): string;
