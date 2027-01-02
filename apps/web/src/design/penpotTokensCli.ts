import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { compareColors, penpotColors } from './penpotTokens';

/**
 * `pnpm penpot:tokens` prints the colors index.css gives, as JSON. With a file of Penpot's tokens
 * (its own export, or `{ set: { token: value } }`), it prints what to change there instead, and
 * fails if there is anything. It never writes to Penpot itself.
 */
const colors = penpotColors(readFileSync(new URL('../index.css', import.meta.url), 'utf8'));
const file = process.argv.slice(2).find((argument) => argument !== '--');

if (!file) {
  console.log(JSON.stringify(colors, null, 2));
} else {
  // pnpm runs this in apps/web; the path is relative to where the person typed it.
  const path = resolve(process.env.INIT_CWD ?? process.cwd(), file);
  const differences = compareColors(JSON.parse(readFileSync(path, 'utf8')), colors);
  for (const { set, token, penpot, css } of differences) {
    console.log(`${set}  ${token}  ${penpot ?? '(missing)'} -> ${css ?? '(remove)'}`);
  }
  console.log(
    differences.length ? `${differences.length} to change in Penpot` : 'Penpot matches index.css',
  );
  process.exitCode = differences.length ? 1 : 0;
}
