// Serves the two Playwright builds side by side: the site as shipped (dist/, music off) and the
// music test build (dist-music/, built with TEST_MUSIC_ON=true). Usage: node serve.mjs <port> <musicPort> [host]
import { spawn } from 'node:child_process';

const [port, musicPort, host = 'localhost'] = process.argv.slice(2);
const preview = (args) =>
  spawn('npx', ['astro', 'preview', '--host', host, '--ignore-lock', ...args], { stdio: 'inherit' });
const servers = [preview(['--port', port]), preview(['--port', musicPort, '--outDir', 'dist-music'])];
const stop = () => {
  for (const server of servers) server.kill();
  process.exit(0);
};
process.on('SIGTERM', stop);
process.on('SIGINT', stop);
for (const server of servers) server.on('exit', stop);
