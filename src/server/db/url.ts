// Database URL → target (spec/architecture.md §11). Pure: no I/O, no `server-only` (scripts and unit
// tests import it directly). Postgres is the only engine:
//
//   postgres:// | postgresql://   → server Postgres
//   absent / empty / anything else → DatabaseUrlError

export type DbEngine = 'postgres';

export type ParsedDatabaseUrl = { engine: 'postgres'; url: string };

export class DatabaseUrlError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'DatabaseUrlError';
  }
}

/** Trims and strips a trailing ` # comment` (dirty .env tolerance); empty → undefined. */
function clean(raw: string | undefined): string | undefined {
  if (raw === undefined) return undefined;
  const value = raw.replace(/\s+#.*$/, '').trim();
  return value === '' ? undefined : value;
}

/** A postgres:// (or postgresql://) URL that names a database. */
export function isPostgresUrl(value: string): boolean {
  try {
    const url = new URL(value);
    return (url.protocol === 'postgres:' || url.protocol === 'postgresql:') && url.pathname.length > 1;
  } catch {
    return false;
  }
}

/**
 * Parses BLOG0_DATABASE_URL (or another variable named by `name`, used only in messages).
 * Throws DatabaseUrlError with a message that never echoes the URL (it may carry a password).
 */
export function parseDatabaseUrl(raw: string | undefined, name = 'BLOG0_DATABASE_URL'): ParsedDatabaseUrl {
  const value = clean(raw);
  if (value === undefined) throw new DatabaseUrlError(`${name} is required (e.g. postgres://sai@localhost:5432/blog0_dev)`);
  if (!isPostgresUrl(value)) throw new DatabaseUrlError(`${name} must be a postgres:// URL with a database name`);
  return { engine: 'postgres', url: value };
}

/** A stable identity for caching (never logged — it may carry a password). */
export function databaseKey(target: ParsedDatabaseUrl): string {
  return `postgres:${target.url}`;
}

/** Human-readable, password-free label: the database name. */
export function describeDatabase(target: ParsedDatabaseUrl): string {
  try {
    return decodeURIComponent(new URL(target.url).pathname.replace(/^\//, ''));
  } catch {
    return 'postgres';
  }
}
