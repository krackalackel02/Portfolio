/** Inputs that decide the version label. Passed in, so the logic stays pure and testable. */
export interface VersionInputs {
  /** `version` from package.json, e.g. `0.1.0`. */
  version: string;
  /** `APP_ENV`: `dev` forces a dev label, `production` forces a release label. */
  appEnv?: string;
  /** `VERCEL_ENV`: `production`, `preview` or `development`. */
  vercelEnv?: string;
  /** `VERCEL_GIT_COMMIT_REF`: the branch or tag being built. */
  gitRef?: string;
  /** Full or short commit SHA. */
  sha?: string;
}

export const PRODUCTION_BRANCH = 'main';

/** Matches every label versionLabel can produce: `X.Y.Z`, `X.Y.Z-dev` or `X.Y.Z-dev.<7 hex>`. */
export const VERSION_LABEL_RE = /^\d+\.\d+\.\d+(-dev(\.[0-9a-f]{7})?)?$/;

/**
 * Whether this build is a dev build. Order matters: an explicit APP_ENV wins, then Vercel's
 * environment (a production deploy from a vX.Y.Z tag is never dev, whatever the ref), then the ref.
 */
export function isDevBuild({ appEnv, vercelEnv, gitRef }: Omit<VersionInputs, 'version'>): boolean {
  if (appEnv === 'dev') return true;
  if (appEnv === 'production') return false;
  if (vercelEnv === 'production') return false;
  if (vercelEnv) return true;
  if (gitRef && gitRef !== PRODUCTION_BRANCH) return true;
  return false;
}

/** `X.Y.Z` for production builds, `X.Y.Z-dev.<shortsha>` for dev builds (`X.Y.Z-dev` with no SHA). */
export function versionLabel(inputs: VersionInputs): string {
  const { version, sha } = inputs;
  if (!isDevBuild(inputs)) return version;
  const short = sha?.trim().slice(0, 7);
  return short ? `${version}-dev.${short}` : `${version}-dev`;
}
