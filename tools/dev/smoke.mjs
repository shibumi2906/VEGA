// Verify built applications over real loopback HTTP; always stop child processes.
import { spawn } from 'node:child_process';
import { createServer } from 'node:net';
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';

const root = new URL('../../', import.meta.url);
const freePort = () =>
  new Promise((resolve, reject) => {
    const server = createServer();
    server.on('error', reject);
    server.listen(0, '127.0.0.1', () => {
      const address = server.address();
      if (!address || typeof address === 'string')
        return reject(new Error('No TCP port allocated'));
      server.close(() => resolve(address.port));
    });
  });
const children = [];
function start(args, cwd, env = {}) {
  const child = spawn(process.execPath, args, {
    cwd: fileURLToPath(new URL(cwd, root)),
    env: { ...process.env, ...env },
    windowsHide: true,
    stdio: 'inherit',
  });
  let diagnostic = '';
  children.push(child);
  child.on('error', (error) => {
    diagnostic += error.message;
  });
  return { child, diagnostic: () => diagnostic };
}
async function request(url, running) {
  const deadline = Date.now() + 15_000;
  let lastError;
  while (Date.now() < deadline) {
    if (running.child.exitCode !== null) throw new Error(running.diagnostic());
    try {
      const response = await fetch(url, { signal: AbortSignal.timeout(1000) });
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      return response;
    } catch (error) {
      lastError = error;
      await new Promise((resolve) => setTimeout(resolve, 150));
    }
  }
  throw new Error(`Startup timed out: ${url}\n${running.diagnostic()}`, { cause: lastError });
}
try {
  const apiPort = await freePort();
  const webPort = await freePort();
  const api = start(['dist/main.js'], 'apps/api/', { HOST: '127.0.0.1', PORT: String(apiPort) });
  const health = await (await request(`http://127.0.0.1:${apiPort}/health`, api)).json();
  if (health.status !== 'ok' || health.service !== 'vega-api')
    throw new Error('Unexpected API health');
  const vite = fileURLToPath(new URL('apps/web/node_modules/vite/bin/vite.js', root));
  const web = start([vite, 'preview', '--port', String(webPort)], 'apps/web/');
  const html = await (await request(`http://127.0.0.1:${webPort}/`, web)).text();
  if (!html.includes('id="root"') || !html.includes('type="module"'))
    throw new Error('Missing web entry');
  const bundle = html.match(/src="([^"\s]+\.js)"/u)?.[1];
  if (!bundle) throw new Error('Missing built JavaScript bundle');
  await request(new URL(bundle, `http://127.0.0.1:${webPort}`).href, web);
  const env = await readFile(new URL('.env.example', root), 'utf8');
  if (/password|secret|token|api_key/iu.test(env.replace(/^#.*$/gmu, '')))
    throw new Error('Unexpected secret field');
  console.log(
    'PASS: built API health, web HTML, JavaScript asset and credential-free .env.example',
  );
} finally {
  await Promise.all(
    children.map(
      (child) =>
        new Promise((resolve) => {
          if (child.exitCode !== null) return resolve();
          child.once('exit', resolve);
          child.kill();
        }),
    ),
  );
}
