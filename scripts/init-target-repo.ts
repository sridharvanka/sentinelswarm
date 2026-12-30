import { resetLiveRepo } from '../src/lib/repo/git';
resetLiveRepo().then(({ liveDir, headCommit }) => {
  console.log(`Target repository ready at ${liveDir} (${headCommit}).`);
}).catch((error) => { console.error(error); process.exitCode = 1; });
