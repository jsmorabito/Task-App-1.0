import { purgeDeletedIssues, TRASH_RETENTION_DAYS } from './issues';
import { purgeDeletedProjects } from './projects';

// Retention is counted in days, so an hourly check is plenty (and it runs once at boot, so a
// server that was off for weeks catches up immediately).
const INTERVAL_MS = 60 * 60_000;

let timer: ReturnType<typeof setInterval> | undefined;

function run() {
  purgeDeletedIssues()
    .then((n) => {
      if (n)
        console.log(`Deleted ${n} issue(s) in the trash for over ${TRASH_RETENTION_DAYS} days`);
    })
    .catch((err) => console.error('purgeDeletedIssues failed', err));
  purgeDeletedProjects()
    .then((n) => {
      if (n)
        console.log(`Deleted ${n} project(s) in the trash for over ${TRASH_RETENTION_DAYS} days`);
    })
    .catch((err) => console.error('purgeDeletedProjects failed', err));
}

export function startTrashRuntime() {
  run();
  timer = setInterval(run, INTERVAL_MS);
}

export function stopTrashRuntime() {
  clearInterval(timer);
  timer = undefined;
}
