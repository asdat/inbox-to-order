// bun run pact:verify — verifies pacts/web-api.json against a local `wrangler dev` in Pact mode.
import { Verifier } from '@pact-foundation/pact';
import { spawn } from 'node:child_process';
import { join } from 'node:path';

const PORT = 8790;
const base = `http://localhost:${PORT}`;
const root = join(import.meta.dirname, '..');
const dev = spawn(
  'bunx',
  [
    'wrangler',
    'dev',
    '--port',
    String(PORT),
    '--var',
    'PACT_MODE:1',
    '--var',
    'LLM_FAKE:1',
    '--var',
    'SESSION_SECRET:pact-only-secret',
  ],
  {
    cwd: root,
    stdio: ['ignore', 'pipe', 'pipe'],
  },
);
let devLog = '';
dev.stdout.on('data', (b: Buffer) => (devLog += b));
dev.stderr.on('data', (b: Buffer) => (devLog += b));
const stop = () => dev.kill('SIGTERM');
process.on('exit', stop);

async function ready() {
  for (let i = 0; i < 60; i++) {
    if (
      await fetch(base + '/api/health').then(
        (r) => r.ok,
        () => false,
      )
    )
      return;
    await new Promise((r) => setTimeout(r, 1000));
  }
  throw new Error('wrangler dev did not start:\n' + devLog.slice(-2000));
}

let cookie = '';
async function setState(state: string, params?: Record<string, unknown>) {
  const res = await fetch(base + '/api/__pact/state', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ state, params: params ?? {} }),
  });
  if (!res.ok) throw new Error(`state "${state}": ${res.status} ${await res.text()}`);
  const out = (await res.json()) as { cookie: string; token?: string };
  cookie = out.cookie;
  return out.token ? { token: out.token } : {};
}

let code = 0;
try {
  await ready();
  await new Verifier({
    provider: 'api',
    providerBaseUrl: base,
    pactUrls: [join(root, '..', '..', 'pacts', 'web-api.json')],
    logLevel: 'warn',
    stateHandlers: {
      'office rep with a draft awaiting approval': (params) =>
        setState('office rep with a draft awaiting approval', params as Record<string, unknown>),
      'draft already approved': () => setState('draft already approved'),
      'no messages': () => setState('no messages'),
    },
    requestFilter: (req, _res, next) => {
      if (cookie) req.headers.cookie = cookie;
      next();
    },
  }).verifyProvider();
  console.log('Pact verification passed');
} catch (e) {
  console.error(e instanceof Error ? e.message : e);
  code = 1;
} finally {
  stop();
}
process.exit(code);
