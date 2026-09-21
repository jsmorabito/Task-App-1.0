import { drizzle, type NodePgQueryResultHKT } from 'drizzle-orm/node-postgres';
import type { PgDatabase } from 'drizzle-orm/pg-core';
import { Pool } from 'pg';
import { env } from '../env';
import { pgConnection } from './connection';
import * as schema from './schema';

// One place decides how to reach Postgres, so the pool and the LISTEN connection always agree.
export const pgConfig = pgConnection(env.DATABASE_URL, {
  ssl: env.DATABASE_SSL,
  ca: env.DATABASE_SSL_CA,
});
export const pool = new Pool({ ...pgConfig, max: env.DATABASE_POOL_MAX });
export const db = drizzle(pool, { schema });

export type Db = typeof db;
// Both `db` and a transaction extend PgDatabase, so service helpers taking an Executor
// work inside or outside a transaction.
export type Executor = PgDatabase<NodePgQueryResultHKT, typeof schema>;

export { schema };
