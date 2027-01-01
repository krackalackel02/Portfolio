/** Inputs that decide the version label. Passed in, so the logic stays pure and testable. */
export interface VersionInputs {
  /** `version` from package.json, e.g. `0.1.0`. */
  version: string;
  /** `APP_ENV`: `dev` forces a dev label, `production` forces a release label. */
  appEnv?: string;
  /** `VERCEL_ENV`: `production`, `preview` or `development`. */
  vercelEnv?: string;
  /** `VERCEL_GIT_COMMIT_REF`: the branch being built. */
  gitRef?: string;
  /** Full or short commit SHA. */
  sha?: string;
}

export const PRODUCTION_BRANCH = 'main';

/** Whether this build is a dev build (anything that isn't a production build). */
export function isDevBuild({ appEnv, vercelEnv, gitRef }: Omit<VersionInputs, 'version'>): boolean {
  if (appEnv === 'dev') return true;
  if (appEnv === 'production') return false;
  if (vercelEnv && vercelEnv !== 'production') return true;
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
