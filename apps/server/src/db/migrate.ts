import { fileURLToPath } from 'node:url';
import { sql } from 'drizzle-orm';
import { migrate } from 'drizzle-orm/node-postgres/migrator';
import { db } from './index';

export async function runMigrations() {
  await migrate(db, { migrationsFolder: fileURLToPath(new URL('./migrations', import.meta.url)) });
  await lockDownDataApi();
}

/**
 * Supabase automatically exposes every table in `public` through a REST API (the "Data API") to
 * its `anon` and `authenticated` roles. This app never uses that API — it connects straight to
 * Postgres as the table owner — so turn row-level security on for every table, with no policies:
 * the owner is exempt from RLS, and anyone going through the Data API sees nothing.
 *
 * Runs on every boot (so tables added by later migrations are covered too) and only where the
 * `anon` role exists, i.e. on Supabase-like databases; elsewhere it does nothing.
 */
async function lockDownDataApi() {
  try {
    const roles = await db.execute(sql`select 1 from pg_roles where rolname = 'anon'`);
    if (roles.rows.length === 0) return;

    const open = await db.execute<{ relname: string }>(sql`
      select c.relname
      from pg_class c
      join pg_namespace n on n.oid = c.relnamespace
      where n.nspname = 'public' and c.relkind in ('r', 'p') and not c.relrowsecurity
    `);
    for (const { relname } of open.rows) {
      await db.execute(
        sql.raw(`alter table public."${relname.replaceAll('"', '""')}" enable row level security`),
      );
    }
    if (open.rows.length > 0) {
      console.log(
        `Enabled row-level security on ${open.rows.length} table(s) (Supabase Data API lockdown)`,
      );
    }
  } catch (err) {
    // Not fatal — but say so loudly, because the fallback is a manual step.
    console.warn(
      'Could not enable row-level security. Turn the Data API off in the Supabase dashboard instead.',
      err,
    );
  }
}
