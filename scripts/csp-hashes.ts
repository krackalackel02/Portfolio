/**
 * Checks (default) or updates (--write) the inline-script and inline-style hashes in vercel.json's
 * Content Security Policy against the built HTML. Run after `npm run build`:
 *
 *   npm run csp:check            fails if any inline block has no hash, or a hash is stale
 *   npm run csp:write            rewrites the hashes in vercel.json from dist/
 *   node scripts/csp-hashes.ts --dir <folder>   checks another build folder
 *
 * See docs/SECURITY.md.
 */
import { readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import {
  adminPolicy,
  adminPolicyHeader,
  checkPolicy,
  extractInline,
  policyHeader,
  withHashes,
  type PageBlocks,
  type VercelConfig,
} from './csp.ts';

const args = process.argv.slice(2);
const write = args.includes('--write');
const dirFlag = args.indexOf('--dir');
const dir = dirFlag >= 0 ? args[dirFlag + 1] : 'dist';
if (!dir || dir.startsWith('--')) {
  console.error('Usage: node scripts/csp-hashes.ts [--write] [--dir <build folder>]');
  process.exit(1);
}
const configPath = 'vercel.json';

function htmlFiles(folder: string): string[] {
  return readdirSync(folder, { recursive: true, withFileTypes: true })
    .filter((e) => e.isFile() && e.name.endsWith('.html'))
    .map((e) => join(e.parentPath, e.name))
    .sort();
}

let files: string[];
try {
  files = htmlFiles(dir);
} catch {
  console.error(`No build found in ${dir}/. Run npm run build first.`);
  process.exit(1);
}
if (files.length === 0) {
  console.error(`No HTML files in ${dir}/. Run npm run build first.`);
  process.exit(1);
}

const pages: PageBlocks[] = files.map((f) => ({ page: relative(dir, f), ...extractInline(readFileSync(f, 'utf8')) }));
const raw = readFileSync(configPath, 'utf8');
const config = JSON.parse(raw) as VercelConfig;
const header = policyHeader(config);
const admin = adminPolicyHeader(config);

if (write) {
  const { needed } = checkPolicy(header.value, pages);
  header.value = withHashes(header.value, needed);
  admin.value = adminPolicy(header.value);
  writeFileSync(configPath, `${JSON.stringify(config, null, 2)}\n`);
  console.log(
    `Updated ${configPath}: ${needed.scripts.length} script hash(es), ${needed.styles.length} style hash(es) from ${files.length} page(s).`,
  );
}

const result = checkPolicy(header.value, pages);
if (admin.key !== header.key) result.errors.push(`The /admin/ policy is ${admin.key} but the site's is ${header.key}.`);
if (admin.value !== adminPolicy(header.value)) {
  result.errors.push('The /admin/ policy is out of date with the site policy.');
}
for (const w of result.warnings) console.warn(`warning: ${w}`);
if (result.errors.length) {
  for (const e of result.errors) console.error(`error: ${e}`);
  console.error(
    `\n${result.errors.length} CSP problem(s). If the inline code changed on purpose, run: npm run csp:write`,
  );
  process.exit(1);
}
console.log(`CSP OK: every inline script and style in ${files.length} page(s) has its hash in ${configPath}.`);
