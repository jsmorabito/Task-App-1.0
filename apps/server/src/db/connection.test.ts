import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { pgConnection, withoutSslMode } from './connection';

const PEM = '-----BEGIN CERTIFICATE-----\nMIIBxx\n-----END CERTIFICATE-----';

describe('withoutSslMode', () => {
  it('removes the parameter wherever it sits', () => {
    assert.equal(
      withoutSslMode('postgres://u:p@h:5432/db?sslmode=require'),
      'postgres://u:p@h:5432/db',
    );
    assert.equal(withoutSslMode('postgres://h/db?sslmode=require&x=1'), 'postgres://h/db?x=1');
    assert.equal(withoutSslMode('postgres://h/db?x=1&sslmode=require'), 'postgres://h/db?x=1');
    assert.equal(
      withoutSslMode('postgres://h/db?x=1&sslmode=require&y=2'),
      'postgres://h/db?x=1&y=2',
    );
  });

  it('leaves everything else alone', () => {
    const url =
      'postgres://postgres.abcdef:p%40ss@aws-0-us-east-2.pooler.supabase.com:5432/postgres';
    assert.equal(withoutSslMode(url), url);
  });
});

describe('pgConnection', () => {
  it('passes the URL through untouched when nothing is configured', () => {
    assert.deepEqual(pgConnection('postgres://h/db?sslmode=require'), {
      connectionString: 'postgres://h/db?sslmode=require',
    });
  });

  it('no-verify: encrypts without checking the certificate, and the URL cannot override it', () => {
    assert.deepEqual(pgConnection('postgres://h/db?sslmode=require', { ssl: 'no-verify' }), {
      connectionString: 'postgres://h/db',
      ssl: { rejectUnauthorized: false },
    });
  });

  it('disable turns TLS off', () => {
    assert.deepEqual(
      pgConnection('postgres://h/db?sslmode=require', { ssl: 'disable' }).ssl,
      false,
    );
  });

  it('a CA means verified TLS, in every accepted encoding', () => {
    for (const ca of [PEM, PEM.replace(/\n/g, '\\n'), Buffer.from(PEM).toString('base64')]) {
      const { ssl } = pgConnection('postgres://h/db', { ca });
      assert.deepEqual(ssl, { rejectUnauthorized: true, ca: PEM });
    }
  });

  it('a CA wins over no-verify (never silently weaken verification)', () => {
    const { ssl } = pgConnection('postgres://h/db', { ssl: 'no-verify', ca: PEM });
    assert.deepEqual(ssl, { rejectUnauthorized: true, ca: PEM });
  });

  it('rejects a typo instead of quietly connecting insecurely', () => {
    assert.throws(() => pgConnection('postgres://h/db', { ssl: 'noverify' }), /DATABASE_SSL/);
  });
});
