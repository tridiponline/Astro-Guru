import { afterEach, describe, expect, it, vi } from 'vitest';
import { loadEnv } from '../src/env';

describe('loadEnv', () => {
  afterEach(() => vi.restoreAllMocks());

  it('treats an empty value (`KEY=` in a .env file, as in .env.example) as unset', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const env = loadEnv({ BETTER_AUTH_SECRET: '', DATABASE_URL: '', PORT: '', CORS_ORIGINS: 'http://localhost:3000' });
    expect(env.BETTER_AUTH_SECRET).toMatch(/^[0-9a-f]{64}$/);
    expect(env.PORT).toBe(8787);
    expect(env.DATABASE_URL).toBeUndefined();
    expect(warn).toHaveBeenCalledWith(expect.stringContaining('BETTER_AUTH_SECRET not set'));
  });

  it('still rejects a short secret, and an empty value does not satisfy a production requirement', () => {
    expect(() => loadEnv({ BETTER_AUTH_SECRET: 'short' })).toThrow(/at least 32 characters/);
    const prod = { NODE_ENV: 'production', BETTER_AUTH_SECRET: 'x'.repeat(32), DATABASE_URL: 'postgres://u:p@db:5432/a', BETTER_AUTH_URL: 'https://api.example.org', MAIL_TRANSPORT: 'smtp', SMTP_URL: 'smtps://u:p@mail.example.org', MAIL_FROM: 'Astro Guru <a@example.org>' };
    expect(() => loadEnv({ ...prod, CORS_ORIGINS: '' })).toThrow(/CORS_ORIGINS must list/);
    expect(() => loadEnv({ ...prod, CORS_ORIGINS: 'https://app.example.org', BETTER_AUTH_SECRET: '' })).toThrow(/BETTER_AUTH_SECRET is required/);
  });
});
