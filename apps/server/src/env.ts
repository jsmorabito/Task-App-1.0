import { fileURLToPath } from 'node:url';
import { z } from 'zod';

// Load the repo-root .env when present. Real environment variables still win.
try {
  process.loadEnvFile(fileURLToPath(new URL('../../../.env', import.meta.url)));
} catch {
  // no .env file — defaults below apply
}

// Empty strings in .env (e.g. `API_TOKEN=`) count as unset.
const optional = z
  .string()
  .optional()
  .transform((v) => v || undefined);

const schema = z.object({
  DATABASE_URL: z.string().default('postgres://postgres:postgres@localhost:5434/taskapp'),
  PORT: z.coerce.number().default(4100),
  WEB_ORIGIN: z.string().default('http://localhost:3100'),
  API_TOKEN: optional,
  LLM_BASE_URL: z.string().default('http://localhost:11434/v1'),
  LLM_MODEL: optional,
  LLM_API_KEY: z.string().default('ollama'),
});

export const env = schema.parse(process.env);
