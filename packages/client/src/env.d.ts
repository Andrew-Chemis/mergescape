/// <reference types="vite/client" />

interface ImportMetaEnv {
  /** Origin of the api service (the CDK stack's `ApiUrl` output). Unset: the client runs on fixtures. */
  readonly VITE_API_ORIGIN?: string;
  /** Slug of the GitHub App, for the install link. Default `mergescape`. */
  readonly VITE_GITHUB_APP_SLUG?: string;
  /** Origin the README badge is served from (the stack's `BadgeDomain`, with https://). Unset: no badge preview. */
  readonly VITE_BADGE_ORIGIN?: string;
}

interface ImportMeta {
  readonly env: ImportMetaEnv;
}
