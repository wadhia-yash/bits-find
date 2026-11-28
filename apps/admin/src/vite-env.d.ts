/// <reference types="vite/client" />

interface ImportMetaEnv {
  /** Base URL of the real API, e.g. https://lnf-api.example.workers.dev. Leave empty to use the mock API. */
  readonly VITE_API_BASE_URL?: string;
}

interface ImportMeta {
  readonly env: ImportMetaEnv;
}
