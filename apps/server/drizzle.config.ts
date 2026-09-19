import { defineConfig } from 'drizzle-kit';

// drizzle-kit runs with cwd = apps/server (via pnpm --filter).
try {
  process.loadEnvFile('../../.env');
} catch {
  // no .env file — default below applies
}

export default defineConfig({
  dialect: 'postgresql',
  schema: './src/db/schema.ts',
  out: './src/db/migrations',
  dbCredentials: {
    url: process.env.DATABASE_URL || 'postgres://postgres:postgres@localhost:5434/taskapp',
  },
});
