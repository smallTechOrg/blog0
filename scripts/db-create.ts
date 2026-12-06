// pnpm db:create — creates the dev and test databases if missing; prints "exists"/"created" per DB.
import { runCli } from './lib/cli';

import { loadDatabaseTarget, loadDatabaseUrl } from '../src/server/config';
import { ensurePostgresDatabase } from '../src/server/db/postgres';
import { describeDatabase } from '../src/server/db/url';

runCli('db:create', async () => {
  const dev = loadDatabaseTarget(process.env, 'BLOG0_DATABASE_URL');
  const urls = [dev.url];
  if ((process.env.BLOG0_TEST_DATABASE_URL ?? '').trim() !== '') {
    const testUrl = loadDatabaseUrl(process.env, 'BLOG0_TEST_DATABASE_URL');
    const dbId = (url: string) => `${new URL(url).host}/${describeDatabase({ engine: 'postgres', url })}`;
    if (dbId(testUrl) === dbId(dev.url)) {
      throw new Error('BLOG0_TEST_DATABASE_URL must point at a different database than BLOG0_DATABASE_URL — fix it in .env');
    }
    urls.push(testUrl);
  } else {
    console.log('BLOG0_TEST_DATABASE_URL not set — skipping the test database (set it in .env to run tests)');
  }
  for (const url of urls) {
    console.log(`${describeDatabase({ engine: 'postgres', url })}: ${await ensurePostgresDatabase(url)}`);
  }
});
