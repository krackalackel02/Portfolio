import { describe, expect, it } from 'vitest';
import { isDevBuild, versionLabel } from '../../src/lib/version';

const sha = 'abcdef1234567890abcdef1234567890abcdef12';

describe('versionLabel', () => {
  it('plain version with no environment hints (local production build)', () => {
    expect(versionLabel({ version: '0.1.0', sha })).toBe('0.1.0');
  });

  it('plain version for a Vercel production build from main', () => {
    expect(versionLabel({ version: '1.2.3', vercelEnv: 'production', gitRef: 'main', sha })).toBe('1.2.3');
  });

  it('dev label with short SHA when APP_ENV=dev', () => {
    expect(versionLabel({ version: '0.1.0', appEnv: 'dev', sha })).toBe('0.1.0-dev.abcdef1');
  });

  it('dev label for Vercel preview and development builds', () => {
    expect(versionLabel({ version: '0.1.0', vercelEnv: 'preview', sha })).toBe('0.1.0-dev.abcdef1');
    expect(versionLabel({ version: '0.1.0', vercelEnv: 'development', sha })).toBe('0.1.0-dev.abcdef1');
  });

  it('dev label when the branch is not main', () => {
    expect(versionLabel({ version: '0.1.0', gitRef: 'dev', sha })).toBe('0.1.0-dev.abcdef1');
    expect(versionLabel({ version: '0.1.0', gitRef: 'feat/example', sha })).toBe('0.1.0-dev.abcdef1');
  });

  it('APP_ENV=production overrides other hints', () => {
    expect(versionLabel({ version: '0.1.0', appEnv: 'production', vercelEnv: 'preview', gitRef: 'dev', sha })).toBe(
      '0.1.0',
    );
  });

  it('accepts an already-short SHA and trims whitespace', () => {
    expect(versionLabel({ version: '0.1.0', appEnv: 'dev', sha: ' 1a2b3c4\n' })).toBe('0.1.0-dev.1a2b3c4');
  });

  it('falls back to X.Y.Z-dev when no SHA is known', () => {
    expect(versionLabel({ version: '0.1.0', appEnv: 'dev' })).toBe('0.1.0-dev');
    expect(versionLabel({ version: '0.1.0', appEnv: 'dev', sha: '' })).toBe('0.1.0-dev');
  });
});

describe('isDevBuild', () => {
  it('is false with no inputs', () => {
    expect(isDevBuild({})).toBe(false);
  });
});
