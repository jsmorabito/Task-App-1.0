import { drizzle, type NodePgQueryResultHKT } from 'drizzle-orm/node-postgres';
import type { PgDatabase } from 'drizzle-orm/pg-core';
import { Pool } from 'pg';
import { env } from '../env';
import * as schema from './schema';

export const pool = new Pool({ connectionString: env.DATABASE_URL });
export const db = drizzle(pool, { schema });

export type Db = typeof db;
// Both `db` and a transaction extend PgDatabase, so service helpers taking an Executor
// work inside or outside a transaction.
export type Executor = PgDatabase<NodePgQueryResultHKT, typeof schema>;

export { schema };
