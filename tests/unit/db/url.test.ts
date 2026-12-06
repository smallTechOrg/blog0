import { describe, expect, it } from 'vitest';

import { DatabaseUrlError, databaseKey, describeDatabase, parseDatabaseUrl } from '@/server/db/url';

describe('parseDatabaseUrl (spec/architecture.md §11)', () => {
  it('accepts postgres:// and postgresql://', () => {
    expect(parseDatabaseUrl('postgres://sai@localhost:5432/blog0_dev')).toEqual({ engine: 'postgres', url: 'postgres://sai@localhost:5432/blog0_dev' });
    expect(parseDatabaseUrl('postgresql://sai@localhost/blog0_dev')).toEqual({ engine: 'postgres', url: 'postgresql://sai@localhost/blog0_dev' });
  });

  it('requires a value: absent, empty and comment-only are refused (no embedded default — SMA-157)', () => {
    for (const raw of [undefined, '', '   ', '  # nothing here']) {
      expect(() => parseDatabaseUrl(raw)).toThrow(DatabaseUrlError);
      expect(() => parseDatabaseUrl(raw)).toThrow(/BLOG0_DATABASE_URL is required/);
    }
  });

  it('tolerates surrounding whitespace and a trailing comment', () => {
    expect(parseDatabaseUrl('  postgres://sai@localhost/blog0_dev   # local')).toEqual({ engine: 'postgres', url: 'postgres://sai@localhost/blog0_dev' });
  });

  it('rejects other schemes (pglite:// included) and a postgres URL without a database', () => {
    for (const raw of ['mysql://localhost/blog0', 'sqlite://./x.db', 'pglite://./var/pglite', 'postgres://localhost:5432/']) {
      expect(() => parseDatabaseUrl(raw)).toThrow(DatabaseUrlError);
      expect(() => parseDatabaseUrl(raw)).toThrow(/must be a postgres:\/\/ URL with a database name/);
    }
  });

  it('names the variable in the message and never echoes the URL (it may hold a password)', () => {
    let message = '';
    try {
      parseDatabaseUrl('postgres://u:hunter2@localhost:5432/', 'BLOG0_TEST_DATABASE_URL');
    } catch (error) {
      message = (error as Error).message;
    }
    expect(message).toMatch(/^BLOG0_TEST_DATABASE_URL/);
    expect(message).not.toContain('hunter2');
  });
});

describe('describeDatabase / databaseKey', () => {
  it('labels a database by its name only (no credentials)', () => {
    expect(describeDatabase({ engine: 'postgres', url: 'postgres://u:secret@localhost:5432/blog0_dev' })).toBe('blog0_dev');
  });

  it('gives each target a distinct cache key', () => {
    expect(databaseKey({ engine: 'postgres', url: 'postgres://localhost/a' })).not.toBe(databaseKey({ engine: 'postgres', url: 'postgres://localhost/b' }));
  });
});
