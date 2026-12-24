import { inspect } from 'node:util';

import { describe, expect, it } from 'vitest';

import { ConfigError, loadConfig, loadDatabaseTarget, loadDatabaseUrl, Secret } from '@/server/config';

const SESSION_SECRET = 'unit-test-session-secret-that-is-long-enough-1234';
const API_KEY = 'unit-test-llm-key-not-real';

function baseEnv(overrides: Record<string, string | undefined> = {}): Record<string, string | undefined> {
  return {
    BLOG0_DATABASE_URL: 'postgres://sai@localhost:5432/blog0_dev',
    BLOG0_SESSION_SECRET: SESSION_SECRET,
    BLOG0_LLM_API_KEY: API_KEY,
    ...overrides,
  };
}

function problemsOf(env: Record<string, string | undefined>): string[] {
  try {
    loadConfig(env);
  } catch (error) {
    if (error instanceof ConfigError) return error.problems;
    throw error;
  }
  throw new Error('expected loadConfig to throw');
}

describe('loadConfig', () => {
  it('applies every documented default when only the required values are set', () => {
    const env = baseEnv();

    const config = loadConfig(env);

    expect(config.databaseUrl).toBe('postgres://sai@localhost:5432/blog0_dev');
    expect(config.dbEngine).toBe('postgres');
    expect(config.database).toEqual({ engine: 'postgres', url: 'postgres://sai@localhost:5432/blog0_dev' });
    expect(config.port).toBe(3410);
    expect(config.publicBaseUrl).toBe('http://localhost:3410');
    expect(config.siteSlug).toBe('blog0');
    // SMA-44: no AI settings in env — the provider lives in the database (Admin → Site → AI provider).
    expect(Object.keys(config).filter((k) => /openrouter|jev/i.test(k))).toEqual([]); // only the router0 `llm` block
    expect(config.logLevel).toBe('info');
    expect(config.logFile).toBeNull();
    expect(config.adminName).toBe('Vennamaneni Sai Krishna');
    expect(config.storageDir).toBe('./var/storage');
    expect([config.maxAudioMb, config.maxAudioMinutes, config.maxImageMb]).toEqual([50, 30, 8]);
    expect(config.testDatabaseUrl).toBeNull();
    expect(config.e2eBaseUrl).toBeNull();
  });

  it('throws one error listing every missing required value and pointing at .env (postgres engine)', () => {
    const env = { BLOG0_DATABASE_URL: 'postgres://sai@localhost:5432/blog0_dev' };

    const run = () => loadConfig(env);

    expect(run).toThrow(ConfigError);
    expect(run).toThrow(/\.env/);
    const problems = problemsOf(env);
    expect(problems).toHaveLength(1);
    expect(problems.join('\n')).toMatch(/BLOG0_SESSION_SECRET/);
  });

  it('rejects invalid values with a precise message per variable', () => {
    const env = baseEnv({
      BLOG0_DATABASE_URL: 'mysql://localhost/blog0',
      BLOG0_PORT: '99999',
      BLOG0_SESSION_SECRET: 'too-short',
      BLOG0_LOG_LEVEL: 'verbose',
      BLOG0_PUBLIC_BASE_URL: 'not a url',
      BLOG0_SITE_SLUG: 'Not A Slug',
      BLOG0_ADMIN_PASSWORD: 'short',
    });

    const problems = problemsOf(env);

    expect(problems).toEqual(
      expect.arrayContaining([
        expect.stringMatching(/^BLOG0_DATABASE_URL must be a postgres:\/\/ URL with a database name/),
        expect.stringMatching(/^BLOG0_PORT must be an integer/),
        expect.stringMatching(/^BLOG0_SESSION_SECRET must be at least 32/),
        expect.stringMatching(/^BLOG0_LOG_LEVEL must be one of/),
        expect.stringMatching(/^BLOG0_PUBLIC_BASE_URL must be an absolute/),
        expect.stringMatching(/^BLOG0_SITE_SLUG must be lowercase/),
        expect.stringMatching(/^BLOG0_ADMIN_PASSWORD must be at least 12/),
      ]),
    );
    expect(problems).toHaveLength(7);
  });

  it('trims values and strips a trailing comment from non-secret fields', () => {
    const env = baseEnv({
      BLOG0_PORT: ' 4000   # local override',
      BLOG0_PUBLIC_BASE_URL: 'https://blog.example.com/  ',
      BLOG0_LOG_FILE: '   ',
      BLOG0_SESSION_SECRET: `  ${SESSION_SECRET}#keep  `,
    });

    const config = loadConfig(env);

    expect(config.port).toBe(4000);
    expect(config.publicBaseUrl).toBe('https://blog.example.com');
    expect(config.logFile).toBeNull();
    expect(config.sessionSecret.reveal()).toBe(`${SESSION_SECRET}#keep`);
  });

  it('never prints a secret through JSON.stringify, String() or util.inspect', () => {
    const config = loadConfig(baseEnv({ BLOG0_ADMIN_PASSWORD: 'admin-password-long-enough' }));

    const outputs = [JSON.stringify(config), `${config.sessionSecret}`, inspect(config, { depth: 5 })];

    for (const output of outputs) {
      expect(output).not.toContain(API_KEY);
      expect(output).not.toContain(SESSION_SECRET);
      expect(output).not.toContain('admin-password-long-enough');
    }
    expect(JSON.stringify(config)).toContain('[redacted]');
    expect(config.sessionSecret).toBeInstanceOf(Secret);
  });

  it('rejects the .env.example placeholder secrets with a message pointing at .env, never echoing the value', () => {
    const env = baseEnv({
      BLOG0_SESSION_SECRET: 'replace-with-output-of-openssl-rand-base64-48',
      BLOG0_ADMIN_PASSWORD: 'replace-with-a-12-plus-char-password',
      BLOG0_NEW_ADMIN_PASSWORD: '  replace-with-anything-long-enough  ',
    });

    const problems = problemsOf(env);
    const message = (() => {
      try {
        loadConfig(env);
      } catch (error) {
        return (error as Error).message;
      }
      return '';
    })();

    expect(problems).toEqual([
      expect.stringMatching(/^BLOG0_SESSION_SECRET still holds the \.env\.example placeholder .*\.env/),
      expect.stringMatching(/^BLOG0_ADMIN_PASSWORD still holds the \.env\.example placeholder .*\.env/),
      expect.stringMatching(/^BLOG0_NEW_ADMIN_PASSWORD still holds the \.env\.example placeholder .*\.env/),
    ]);
    expect(message).toMatch(/\.env/);
    expect(message).not.toMatch(/replace-with-/);
  });

  it('accepts a real-looking secret, and a placeholder BLOG0_LLM_API_KEY only turns AI off', () => {
    const env = baseEnv({
      BLOG0_LLM_API_KEY: 'replace-with-your-router0-key',
      BLOG0_SESSION_SECRET: 'a-secret-that-merely-contains-replace-with-inside-it',
    });

    const config = loadConfig(env);

    expect(config.sessionSecret.reveal()).toBe('a-secret-that-merely-contains-replace-with-inside-it');
    expect(config.llm.apiKey).toBeNull();
  });

  it('routes the LLM through router0: defaults, overrides, and no key = AI off', () => {
    const off = loadConfig(baseEnv({ BLOG0_LLM_API_KEY: '' }));
    expect(off.llm).toMatchObject({ baseUrl: 'https://api.router0.smalltech.in/v1', model: 'claude-haiku-4-5', apiKey: null, siteProvider: false });

    const on = loadConfig(baseEnv({ BLOG0_LLM_API_KEY: 'r0-real-looking-key', BLOG0_LLM_MODEL: 'claude-sonnet-5-5', BLOG0_LLM_BASE_URL: 'http://127.0.0.1:8080/v1/' }));
    expect(on.llm.apiKey?.reveal()).toBe('r0-real-looking-key');
    expect(on.llm).toMatchObject({ baseUrl: 'http://127.0.0.1:8080/v1', model: 'claude-sonnet-5-5' });
    expect(JSON.stringify(on)).not.toContain('r0-real-looking-key');

    expect(loadConfig(baseEnv({ BLOG0_AI_SITE_PROVIDER: '1' })).llm.siteProvider).toBe(true);
    expect(() => loadConfig(baseEnv({ BLOG0_LLM_BASE_URL: 'not a url' }))).toThrow(/BLOG0_LLM_BASE_URL/);
  });

  it('lower-cases the admin email and accepts an absent admin block', () => {
    const withAdmin = loadConfig(baseEnv({ BLOG0_ADMIN_EMAIL: 'Sai@SmallTech.in' }));
    const withoutAdmin = loadConfig(baseEnv());

    expect(withAdmin.adminEmail).toBe('sai@smalltech.in');
    expect(withoutAdmin.adminEmail).toBeNull();
    expect(withoutAdmin.adminPassword).toBeNull();
  });
});

describe('loadConfig — database URL (Postgres only; SMA-157 removed designer mode)', () => {
  it('requires BLOG0_DATABASE_URL in every environment: absent, empty and blank are refused', () => {
    for (const NODE_ENV of [undefined, 'development', 'test', 'production']) {
      for (const value of [undefined, '', '   ']) {
        const problems = problemsOf({ ...baseEnv({ BLOG0_DATABASE_URL: value }), NODE_ENV });
        expect(problems).toEqual(['BLOG0_DATABASE_URL is required (e.g. postgres://sai@localhost:5432/blog0_dev)']);
      }
    }
  });

  it('refuses a pglite:// URL like any other non-Postgres scheme', () => {
    expect(problemsOf(baseEnv({ BLOG0_DATABASE_URL: 'pglite://./var/pglite' }))).toEqual([
      'BLOG0_DATABASE_URL must be a postgres:// URL with a database name',
    ]);
  });

  it('never echoes a postgres URL (it may carry a password) in the error', () => {
    const bad = problemsOf({ ...baseEnv(), BLOG0_DATABASE_URL: 'postgres://user:hunter2-secret@localhost:5432/' });

    expect(bad).toEqual([expect.stringMatching(/^BLOG0_DATABASE_URL must be a postgres:\/\/ URL with a database name/)]);
    expect(bad.join('\n')).not.toContain('hunter2');
  });

  it('requires the session secret and validates it (too short, placeholder)', () => {
    const missing = problemsOf({ BLOG0_DATABASE_URL: 'postgres://sai@localhost:5432/blog0_dev', BLOG0_LLM_API_KEY: '' });
    const short = problemsOf({ BLOG0_DATABASE_URL: 'postgres://sai@localhost:5432/blog0_dev', BLOG0_SESSION_SECRET: 'short' });
    const placeholder = problemsOf({ BLOG0_DATABASE_URL: 'postgres://sai@localhost:5432/blog0_dev', BLOG0_SESSION_SECRET: 'replace-with-output-of-openssl' });

    expect(missing).toEqual([expect.stringMatching(/^BLOG0_SESSION_SECRET is required/)]);
    expect(short).toEqual([expect.stringMatching(/^BLOG0_SESSION_SECRET must be at least 32/)]);
    expect(placeholder).toEqual([expect.stringMatching(/^BLOG0_SESSION_SECRET still holds the \.env\.example placeholder/)]);
  });

  it('boots on postgres in production', () => {
    const config = loadConfig({ ...baseEnv(), NODE_ENV: 'production' });
    expect(config.isProduction).toBe(true);
    expect(config.dbEngine).toBe('postgres');
  });
});

describe('loadDatabaseTarget', () => {
  it('parses the database URL for db:* scripts and refuses a missing or non-Postgres one', () => {
    expect(loadDatabaseTarget({ BLOG0_DATABASE_URL: 'postgres://sai@localhost:5432/blog0_dev' })).toEqual({
      engine: 'postgres',
      url: 'postgres://sai@localhost:5432/blog0_dev',
    });
    expect(() => loadDatabaseTarget({})).toThrow(ConfigError);
    expect(() => loadDatabaseTarget({ BLOG0_DATABASE_URL: 'pglite://./var/pglite' })).toThrow(ConfigError);
    expect(() => loadDatabaseTarget({ BLOG0_DATABASE_URL: 'mysql://x/y' })).toThrow(ConfigError);
  });
});

describe('loadDatabaseUrl', () => {
  it('validates only the database URL so db scripts do not need the LLM key', () => {
    const env = { BLOG0_DATABASE_URL: 'postgres://sai@localhost:5432/blog0_dev' };

    expect(loadDatabaseUrl(env)).toBe('postgres://sai@localhost:5432/blog0_dev');
    expect(() => loadDatabaseUrl({})).toThrow(/BLOG0_DATABASE_URL is required/);
    expect(() => loadDatabaseUrl({ BLOG0_DATABASE_URL: 'postgres://localhost:5432/' })).toThrow(/database name/);
  });
});

describe('loadConfig — newsletter (Phase 7, spec/architecture.md §10)', () => {
  const SMTP = {
    BLOG0_SMTP_HOST: 'smtp-relay.gmail.com',
    BLOG0_SMTP_USER: 'mailer@example.com',
    BLOG0_SMTP_PASS: 'smtp-app-password-not-real',
    BLOG0_SMTP_FROM: 'blog0 <newsletter@example.com>',
  };
  const LISTMONK = {
    BLOG0_NEWSLETTER_SENDER: 'listmonk',
    BLOG0_LISTMONK_URL: 'http://localhost:9000',
    BLOG0_LISTMONK_API_USER: 'blog0-api',
    BLOG0_LISTMONK_API_TOKEN: 'listmonk-api-token-not-real',
    BLOG0_LISTMONK_LIST_ID: '3',
  };

  it('defaults to the stub transport and stub sender with nothing set (local runs need no SMTP)', () => {
    expect(loadConfig(baseEnv()).newsletter).toEqual({ smtp: null, sender: 'stub', listmonk: null, webhookSecret: null, unsubscribeSecret: null });
  });

  it('treats an empty BLOG0_SMTP_HOST as unset and ignores the other SMTP values then', () => {
    const config = loadConfig(baseEnv({ ...SMTP, BLOG0_SMTP_HOST: '   ', BLOG0_SMTP_PORT: '465' }));

    expect(config.newsletter.smtp).toBeNull();
  });

  it('builds the SMTP block with port 587 by default and the password wrapped as a Secret', () => {
    const config = loadConfig(baseEnv(SMTP));

    expect(config.newsletter.smtp).toMatchObject({
      host: 'smtp-relay.gmail.com',
      port: 587,
      user: 'mailer@example.com',
      from: 'blog0 <newsletter@example.com>',
    });
    expect(config.newsletter.smtp?.pass).toBeInstanceOf(Secret);
    expect(config.newsletter.smtp?.pass?.reveal()).toBe(SMTP.BLOG0_SMTP_PASS);
  });

  it('allows an unauthenticated relay (user and pass both empty) and a bare From address', () => {
    const config = loadConfig(
      baseEnv({ BLOG0_SMTP_HOST: 'relay.internal', BLOG0_SMTP_PORT: '465 # implicit TLS', BLOG0_SMTP_USER: '', BLOG0_SMTP_PASS: '', BLOG0_SMTP_FROM: 'newsletter@example.com' }),
    );

    expect(config.newsletter.smtp).toEqual({ host: 'relay.internal', port: 465, user: null, pass: null, from: 'newsletter@example.com', replyTo: null });
  });

  it('requires From with a host, rejects a lone user or pass, a bad port and a malformed From', () => {
    const missingFrom = problemsOf(baseEnv({ BLOG0_SMTP_HOST: 'relay.internal' }));
    const loneUser = problemsOf(baseEnv({ BLOG0_SMTP_HOST: 'relay.internal', BLOG0_SMTP_FROM: 'a@b.co', BLOG0_SMTP_USER: 'u' }));
    const lonePass = problemsOf(baseEnv({ BLOG0_SMTP_HOST: 'relay.internal', BLOG0_SMTP_FROM: 'a@b.co', BLOG0_SMTP_PASS: 'p' }));
    const badPortAndFrom = problemsOf(baseEnv({ ...SMTP, BLOG0_SMTP_PORT: '70000', BLOG0_SMTP_FROM: 'blog0 <not-an-address>' }));

    expect(missingFrom).toEqual([expect.stringMatching(/^BLOG0_SMTP_FROM is required when BLOG0_SMTP_HOST is set/)]);
    expect(loneUser).toEqual([expect.stringMatching(/^BLOG0_SMTP_USER and BLOG0_SMTP_PASS must be set together/)]);
    expect(lonePass).toEqual([expect.stringMatching(/^BLOG0_SMTP_USER and BLOG0_SMTP_PASS must be set together/)]);
    expect(badPortAndFrom).toEqual([
      expect.stringMatching(/^BLOG0_SMTP_PORT must be an integer between 1 and 65535/),
      expect.stringMatching(/^BLOG0_SMTP_FROM must be an email address or `Name <address>`/),
    ]);
  });

  it('SMA-154: BLOG0_MAIL_REPLY_TO is optional, validated, and reaches both the SMTP transport and the Listmonk sender', () => {
    expect(loadConfig(baseEnv({ ...SMTP, ...LISTMONK })).newsletter.smtp?.replyTo).toBeNull();
    const config = loadConfig(baseEnv({ ...SMTP, ...LISTMONK, BLOG0_MAIL_REPLY_TO: 'blog0 <contact@example.com>' }));
    expect(config.newsletter.smtp?.replyTo).toBe('blog0 <contact@example.com>');
    expect(config.newsletter.listmonk?.replyTo).toBe('blog0 <contact@example.com>');
    expect(problemsOf(baseEnv({ ...SMTP, BLOG0_MAIL_REPLY_TO: 'not an address' }))).toEqual([
      expect.stringMatching(/^BLOG0_MAIL_REPLY_TO must be an email address or `Name <address>`/),
    ]);
  });

  it('builds the Listmonk block for sender=listmonk, stripping a trailing slash and wrapping the token', () => {
    const config = loadConfig(baseEnv({ ...LISTMONK, BLOG0_LISTMONK_URL: 'http://listmonk:9000/' }));

    expect(config.newsletter.sender).toBe('listmonk');
    expect(config.newsletter.listmonk).toMatchObject({ url: 'http://listmonk:9000', apiUser: 'blog0-api', listId: 3 });
    expect(config.newsletter.listmonk?.apiToken).toBeInstanceOf(Secret);
    expect(config.newsletter.listmonk?.apiToken.reveal()).toBe(LISTMONK.BLOG0_LISTMONK_API_TOKEN);
  });

  it('BLOG0_LISTMONK_MESSENGER is optional (empty = none) and must be a Listmonk messenger name', () => {
    expect(loadConfig(baseEnv(LISTMONK)).newsletter.listmonk?.messenger).toBeNull();
    expect(loadConfig(baseEnv({ ...LISTMONK, BLOG0_LISTMONK_MESSENGER: '' })).newsletter.listmonk?.messenger).toBeNull();
    expect(loadConfig(baseEnv({ ...LISTMONK, BLOG0_LISTMONK_MESSENGER: 'mail0' })).newsletter.listmonk?.messenger).toBe('mail0');
    expect(problemsOf(baseEnv({ ...LISTMONK, BLOG0_LISTMONK_MESSENGER: 'Mail 0' }))).toEqual([
      expect.stringMatching(/^BLOG0_LISTMONK_MESSENGER must be a Listmonk messenger name/),
    ]);
  });

  it('reports every missing BLOG0_LISTMONK_* value in one error when sender=listmonk', () => {
    const problems = problemsOf(baseEnv({ BLOG0_NEWSLETTER_SENDER: 'listmonk' }));

    expect(problems).toEqual([
      expect.stringMatching(/^BLOG0_LISTMONK_URL is required when BLOG0_NEWSLETTER_SENDER=listmonk/),
      expect.stringMatching(/^BLOG0_LISTMONK_API_USER is required when BLOG0_NEWSLETTER_SENDER=listmonk/),
      expect.stringMatching(/^BLOG0_LISTMONK_API_TOKEN is required when BLOG0_NEWSLETTER_SENDER=listmonk/),
      expect.stringMatching(/^BLOG0_LISTMONK_LIST_ID is required when BLOG0_NEWSLETTER_SENDER=listmonk/),
    ]);
  });

  it('rejects an unknown sender, a non-http Listmonk URL and a non-integer list id', () => {
    const sender = problemsOf(baseEnv({ BLOG0_NEWSLETTER_SENDER: 'mailchimp' }));
    const values = problemsOf(baseEnv({ ...LISTMONK, BLOG0_LISTMONK_URL: 'listmonk:9000', BLOG0_LISTMONK_LIST_ID: 'three' }));

    expect(sender).toEqual([expect.stringMatching(/^BLOG0_NEWSLETTER_SENDER must be one of listmonk\|stub/)]);
    expect(values).toEqual([
      expect.stringMatching(/^BLOG0_LISTMONK_URL must be an absolute http\(s\) URL/),
      expect.stringMatching(/^BLOG0_LISTMONK_LIST_ID must be an integer between 1/),
    ]);
  });

  it('ignores stray BLOG0_LISTMONK_* values when the sender is stub', () => {
    const config = loadConfig(baseEnv({ ...LISTMONK, BLOG0_NEWSLETTER_SENDER: 'stub', BLOG0_LISTMONK_LIST_ID: 'garbage' }));

    expect(config.newsletter.sender).toBe('stub');
    expect(config.newsletter.listmonk).toBeNull();
  });

  it('wraps the webhook secret and requires at least 24 characters', () => {
    const ok = loadConfig(baseEnv({ BLOG0_NEWSLETTER_WEBHOOK_SECRET: 'webhook-secret-that-is-long-enough' }));
    const short = problemsOf(baseEnv({ BLOG0_NEWSLETTER_WEBHOOK_SECRET: 'too-short' }));

    expect(ok.newsletter.webhookSecret).toBeInstanceOf(Secret);
    expect(ok.newsletter.webhookSecret?.reveal()).toBe('webhook-secret-that-is-long-enough');
    expect(short).toEqual([expect.stringMatching(/^BLOG0_NEWSLETTER_WEBHOOK_SECRET must be at least 24 characters/)]);
  });

  it('rejects the .env.example placeholders for the three newsletter secrets without echoing them', () => {
    const env = baseEnv({
      ...SMTP,
      ...LISTMONK,
      BLOG0_SMTP_PASS: 'replace-with-smtp-password',
      BLOG0_LISTMONK_API_TOKEN: 'replace-with-listmonk-api-token',
      BLOG0_NEWSLETTER_WEBHOOK_SECRET: 'replace-with-output-of-openssl-rand-base64-32',
    });

    const problems = problemsOf(env);

    expect(problems).toEqual([
      expect.stringMatching(/^BLOG0_SMTP_PASS still holds the \.env\.example placeholder/),
      expect.stringMatching(/^BLOG0_LISTMONK_API_TOKEN still holds the \.env\.example placeholder/),
      expect.stringMatching(/^BLOG0_NEWSLETTER_WEBHOOK_SECRET still holds the \.env\.example placeholder/),
    ]);
    expect(problems.join('\n')).not.toMatch(/replace-with-/);
  });

  it('never prints a newsletter secret through JSON.stringify or util.inspect', () => {
    const config = loadConfig(baseEnv({ ...SMTP, ...LISTMONK, BLOG0_NEWSLETTER_WEBHOOK_SECRET: 'webhook-secret-that-is-long-enough' }));

    for (const output of [JSON.stringify(config), inspect(config, { depth: 6 })]) {
      expect(output).not.toContain(SMTP.BLOG0_SMTP_PASS);
      expect(output).not.toContain(LISTMONK.BLOG0_LISTMONK_API_TOKEN);
      expect(output).not.toContain('webhook-secret-that-is-long-enough');
      expect(output).toContain('smtp-relay.gmail.com');
    }
  });
});

describe('BLOG0_DB_POOL_MAX (GCP deploy: Cloud SQL is shared, so the app pool is kept tiny)', () => {
  it('defaults to 10 connections', () => {
    expect(loadConfig(baseEnv()).dbPoolMax).toBe(10);
  });

  it('accepts an integer between 1 and 50', () => {
    expect(loadConfig(baseEnv({ BLOG0_DB_POOL_MAX: '4' })).dbPoolMax).toBe(4);
    expect(loadConfig(baseEnv({ BLOG0_DB_POOL_MAX: '1' })).dbPoolMax).toBe(1);
    expect(loadConfig(baseEnv({ BLOG0_DB_POOL_MAX: '50' })).dbPoolMax).toBe(50);
  });

  it('rejects 0, > 50 and non-integers with one problem naming the variable', () => {
    for (const bad of ['0', '51', 'four', '2.5']) {
      expect(problemsOf(baseEnv({ BLOG0_DB_POOL_MAX: bad }))).toEqual(['BLOG0_DB_POOL_MAX must be an integer between 1 and 50']);
    }
  });
});
