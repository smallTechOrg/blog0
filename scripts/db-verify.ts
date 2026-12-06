// pnpm db:verify — prints "<db> @ PostgreSQL <v> — N applied (latest <tag>), M pending: OK"; exit 1 if pending.
import { runCli } from './lib/cli';

import { loadDatabaseTarget } from '../src/server/config';
import { getMigrationStatus } from '../src/server/db/migrate';

runCli('db:verify', async () => {
  const target = loadDatabaseTarget(process.env);
  const s = await getMigrationStatus(target);
  const ok = s.pending.length === 0;
  console.log(
    `${s.database} @ PostgreSQL ${s.serverVersion} — ${s.applied.length} applied ` +
      `(latest ${s.latestApplied ?? 'none'}), ${s.pending.length} pending: ${ok ? 'OK' : 'PENDING'}`,
  );
  if (!ok) {
    console.error(`pending: ${s.pending.join(', ')} — run: pnpm db:migrate`);
    process.exit(1);
  }
});
