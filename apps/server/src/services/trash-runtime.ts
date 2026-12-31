import { deleteUnusedImagesEverywhere } from './images';
import { purgeDeletedIssuesEverywhere, TRASH_RETENTION_DAYS } from './issues';
import { purgeDeletedProjectsEverywhere } from './projects';

// Retention is counted in days, so an hourly check is plenty (and it runs once at boot, so a
// server that was off for weeks catches up immediately).
const INTERVAL_MS = 60 * 60_000;

let timer: ReturnType<typeof setInterval> | undefined;

function run() {
  purgeDeletedIssuesEverywhere()
    .then((n) => {
      if (n)
        console.log(`Deleted ${n} issue(s) in the trash for over ${TRASH_RETENTION_DAYS} days`);
    })
    .catch((err) => console.error('purgeDeletedIssuesEverywhere failed', err));
  purgeDeletedProjectsEverywhere()
    .then((n) => {
      if (n)
        console.log(`Deleted ${n} project(s) in the trash for over ${TRASH_RETENTION_DAYS} days`);
    })
    .catch((err) => console.error('purgeDeletedProjectsEverywhere failed', err));
  deleteUnusedImagesEverywhere()
    .then((n) => {
      if (n) console.log(`Deleted ${n} image(s) no longer used in any text`);
    })
    .catch((err) => console.error('deleteUnusedImagesEverywhere failed', err));
}

export function startTrashRuntime() {
  run();
  timer = setInterval(run, INTERVAL_MS);
}

export function stopTrashRuntime() {
  clearInterval(timer);
  timer = undefined;
}
