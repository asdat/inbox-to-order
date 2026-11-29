import { $ } from 'bun';
import { seedSql } from '../src/seed/gen-sql';

const target = process.argv.includes('--remote') ? '--remote' : '--local';
const env = process.argv.includes('--staging')
  ? ['--env', 'staging']
  : process.argv.includes('--production')
    ? ['--env', 'production']
    : [];
await Bun.write('.wrangler/seed.sql', await seedSql());
await $`bunx wrangler d1 migrations apply DB ${target} ${env}`;
await $`bunx wrangler d1 execute DB ${target} ${env} --file .wrangler/seed.sql`;
