// bun scripts/cf-ci-token.ts [--repo asdat/inbox-to-order] [--zone asdat.dev] [--name inbox-to-order-github-actions]
//
// Creates a scoped Cloudflare API token for GitHub Actions deploys and stores it straight in the
// repo secret CLOUDFLARE_API_TOKEN. The token value is never printed or written to disk.
// Older tokens with the same name are deleted afterwards, so running it again rotates the token.
//
// It needs a one-time "token admin" token (permission: User > API Tokens > Edit). On the first run
// the script opens the Cloudflare page with that token pre-filled: click "Continue to summary",
// "Create Token", copy it and paste it here. It is kept in the macOS Keychain for later runs.
// Account and zone ids are looked up with the existing `wrangler login`.
import { $ } from 'bun';
import { readFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { parseArgs } from 'node:util';

const { values: opt } = parseArgs({
  options: {
    repo: { type: 'string', default: 'asdat/inbox-to-order' },
    zone: { type: 'string', default: 'asdat.dev' },
    name: { type: 'string', default: 'inbox-to-order-github-actions' },
    'account-id': { type: 'string', default: '6f45a47717bd2226c0f04e1a927012c2' },
  },
});

const ACCOUNT_PERMISSIONS = [
  'Workers Scripts Write',
  'Workers KV Storage Write',
  'Workers R2 Storage Write',
  'Workers Tail Read',
  'Account Settings Read',
  'D1 Write',
  'Vectorize Write',
  'Workers AI Read',
];
const ZONE_PERMISSIONS = ['Workers Routes Write', 'DNS Write', 'Zone Read'];
const KEYCHAIN = { account: 'cloudflare', service: 'cloudflare-token-admin' };
const API = 'https://api.cloudflare.com/client/v4';
const ADMIN_URL =
  'https://dash.cloudflare.com/profile/api-tokens?name=asdat-token-admin&permissionGroupKeys=' +
  encodeURIComponent(JSON.stringify([{ key: 'api_tokens', type: 'edit' }]));

const die = (msg: string): never => {
  console.error('✗ ' + msg);
  process.exit(1);
};

async function cf<T>(token: string, path: string, init: RequestInit = {}): Promise<T> {
  const res = await fetch(API + path, {
    ...init,
    headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' },
  });
  const body = (await res.json()) as { success: boolean; result: T; errors: { message: string }[] };
  if (!body.success) throw new Error(`${path}: ${body.errors.map((e) => e.message).join('; ')}`);
  return body.result;
}

async function askHidden(prompt: string): Promise<string> {
  const proc = Bun.spawn(['bash', '-c', `read -rs -p "${prompt}" v; echo >&2; printf '%s' "$v"`], {
    stdin: 'inherit',
    stderr: 'inherit',
    stdout: 'pipe',
  });
  return (await new Response(proc.stdout).text()).trim();
}

async function adminToken(): Promise<string> {
  const saved = await $`security find-generic-password -a ${KEYCHAIN.account} -s ${KEYCHAIN.service} -w`
    .quiet()
    .nothrow();
  if (saved.exitCode === 0) {
    const token = saved.stdout.toString().trim();
    const ok = await cf(token, '/user/tokens/verify').then(
      () => true,
      () => false,
    );
    if (ok) return token;
    console.log('The saved token admin token no longer works; making a new one.');
  }
  console.log('One-time step: a Cloudflare page opens with an "API Tokens: Edit" token pre-filled.');
  console.log('Click "Continue to summary", then "Create Token", copy the token and paste it here.');
  await $`open ${ADMIN_URL}`.quiet().nothrow();
  const token = await askHidden('Token admin token: ');
  await cf(token, '/user/tokens/verify').catch(() => die('Cloudflare rejected that token'));
  await $`security add-generic-password -U -a ${KEYCHAIN.account} -s ${KEYCHAIN.service} -w ${token}`.quiet();
  console.log('✓ saved in the Keychain for next time');
  return token;
}

function wranglerToken(): string {
  const file = join(homedir(), '.wrangler', 'config', 'default.toml');
  const m = /^oauth_token\s*=\s*"([^"]+)"/m.exec(readFileSync(file, 'utf8'));
  return m?.[1] ?? die('Run `bunx wrangler login` first');
}

// 1. Ids, via the wrangler login (refreshed by any wrangler call).
await $`bunx wrangler whoami`.quiet().nothrow();
const zones = await cf<{ id: string }[]>(wranglerToken(), `/zones?name=${opt.zone}`);
const zoneId = zones[0]?.id ?? die(`Zone ${opt.zone} not found in the wrangler account`);

// 2. Permission group ids, by name.
const admin = await adminToken();
const groups = await cf<{ id: string; name: string; scopes: string[] }[]>(
  admin,
  '/user/tokens/permission_groups',
);
const pick = (names: string[], scope: string) =>
  names.map((n) => {
    const g = groups.find((x) => x.name.toLowerCase() === n.toLowerCase() && x.scopes.includes(scope));
    if (!g) {
      const near = groups.filter((x) => x.name.toLowerCase().includes(n.split(' ')[0]!.toLowerCase()));
      die(`No permission group "${n}". Close matches: ${near.map((x) => x.name).join(', ')}`);
    }
    return { id: g!.id };
  });

// 3. Create the token.
const expires = new Date(Date.now() + 365 * 24 * 3600 * 1000).toISOString().slice(0, 19) + 'Z';
const created = await cf<{ id: string; value: string }>(admin, '/user/tokens', {
  method: 'POST',
  body: JSON.stringify({
    name: opt.name,
    expires_on: expires,
    policies: [
      {
        effect: 'allow',
        resources: { [`com.cloudflare.api.account.${opt['account-id']}`]: '*' },
        permission_groups: pick(ACCOUNT_PERMISSIONS, 'com.cloudflare.api.account'),
      },
      {
        effect: 'allow',
        resources: { [`com.cloudflare.api.account.zone.${zoneId}`]: '*' },
        permission_groups: pick(ZONE_PERMISSIONS, 'com.cloudflare.api.account.zone'),
      },
    ],
  }),
});
console.log(`✓ created ${opt.name} (expires ${expires.slice(0, 10)})`);

// 4. Store it in the repo secret, piped so it never appears in argv or output.
const secret = Bun.spawn(['gha', 'secret', 'set', 'CLOUDFLARE_API_TOKEN', '-R', opt.repo], {
  stdin: new TextEncoder().encode(created.value),
  stdout: 'inherit',
  stderr: 'inherit',
});
if ((await secret.exited) !== 0) {
  await cf(admin, `/user/tokens/${created.id}`, { method: 'DELETE' }).catch(() => {});
  die('Could not set the repo secret; the new token was deleted again');
}
console.log(`✓ CLOUDFLARE_API_TOKEN set on ${opt.repo}`);

// 5. Remove older tokens with the same name.
const all = await cf<{ id: string; name: string }[]>(admin, '/user/tokens?per_page=50');
for (const t of all.filter((t) => t.name === opt.name && t.id !== created.id)) {
  await cf(admin, `/user/tokens/${t.id}`, { method: 'DELETE' });
  console.log(`✓ deleted the older ${opt.name} token`);
}
