export const EXPECTED_TITLE: string;
export const BADGE_LOGIN: string;
export const ATTEMPTS: number;
export const BACKOFF_SECONDS: number[];
export const REQUEST_TIMEOUT_MS: number;

export interface DeployEnv {
  SITE_URL: string;
  API_ORIGIN: string;
  INGEST_URL: string;
  BADGE_ORIGIN: string;
  PAGES_ORIGIN: string;
}

export interface Outcome {
  name: string;
  ok: boolean;
  detail: string;
}

type FetchLike = (url: string, init?: RequestInit) => Promise<Response>;

export function readEnv(source: Record<string, string | undefined>): {
  env: Partial<DeployEnv>;
  problems: string[];
};

export function verifyDeploy(
  env: DeployEnv,
  options?: {
    fetch?: FetchLike;
    sleep?: (ms: number) => Promise<void>;
    attempts?: number;
    log?: (line: string) => void;
  },
): Promise<Outcome[]>;
