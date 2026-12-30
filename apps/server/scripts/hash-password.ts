// Turns a password into the OWNER_PASSWORD_HASH setting. The password itself is never stored.
//
//   pnpm auth:hash                              # prompts (hidden) — copy the printed line into your host's env vars
//   echo 'a long passphrase' | pnpm auth:hash   # non-interactive
//
// Prompts go to stderr, the result to stdout, so `pnpm auth:hash >> .env` works.
import { hashPassword, MIN_PASSWORD_LENGTH as MIN_LENGTH } from '../src/auth-core';

const CTRL_C = String.fromCharCode(3);
const CTRL_D = String.fromCharCode(4);
const BACKSPACE = String.fromCharCode(127);

function readHidden(prompt: string): Promise<string> {
  process.stderr.write(prompt);
  return new Promise((resolve) => {
    let value = '';
    process.stdin.setRawMode(true);
    process.stdin.resume();
    process.stdin.setEncoding('utf8');
    const onData = (chunk: string) => {
      for (const ch of chunk) {
        if (ch === CTRL_C) process.exit(130);
        if (ch === '\r' || ch === '\n' || ch === CTRL_D) {
          process.stdin.setRawMode(false);
          process.stdin.off('data', onData);
          process.stdin.pause();
          process.stderr.write('\n');
          return resolve(value);
        }
        value = ch === BACKSPACE ? value.slice(0, -1) : value + ch;
      }
    };
    process.stdin.on('data', onData);
  });
}

async function readPassword(): Promise<string> {
  if (!process.stdin.isTTY) {
    let data = '';
    for await (const chunk of process.stdin) data += chunk;
    return data.split('\n')[0] ?? '';
  }
  const first = await readHidden('New password: ');
  if (first !== (await readHidden('Repeat it:    '))) {
    console.error("Those don't match.");
    process.exit(1);
  }
  return first;
}

const password = await readPassword();
if (password.length < MIN_LENGTH) {
  console.error(`Use at least ${MIN_LENGTH} characters — a passphrase of a few words is ideal.`);
  process.exit(1);
}
console.log(`OWNER_PASSWORD_HASH=${await hashPassword(password)}`);
