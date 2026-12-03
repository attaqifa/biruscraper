import { handleSchedule } from '@vercel/schedules';
import { supabaseStore } from '../src/m3/supabase.ts';
import { sendTelegramReminders } from '../src/telegram.ts';
import { runClaim, type Claim, type SyncOutcome } from './sync-worker.ts';

type Attempt = SyncOutcome | 'worker_error';
type ScheduledSyncResult = { enabled: boolean; outcomes: Attempt[]; claimFailed: boolean };

export async function runScheduledSync(env: NodeJS.ProcessEnv, database: typeof fetch = fetch,
  campus: typeof fetch = fetch): Promise<ScheduledSyncResult> {
  if (env.BIRUS_M5_ENABLED !== '1' || env.BIRUS_M3_ENABLED !== '1') return { enabled: false, outcomes: [], claimFailed: false };

  const store = supabaseStore(env, database);
  const running: Promise<Attempt>[] = [];
  let claimFailed = false;
  try {
    // Claim serially under PostgreSQL's shared limit. Run claimed jobs concurrently within the function deadline.
    for (let slot = 0; slot < 2; slot++) {
      const job = await store.rpc<Claim | null>('claim');
      if (!job) break;
      running.push(runClaim(env, store, job, campus).catch(() => 'worker_error'));
    }
  } catch {
    claimFailed = true;
  }

  return { enabled: true, outcomes: await Promise.all(running), claimFailed };
}

export const POST = handleSchedule(async ({ name }) => {
  if (name !== 'birus-member-sync') throw new Error('Unexpected Biruscraper schedule');

  // Reminders read the last saved agenda, so they run beside the sync instead of waiting for it.
  const [result, reminders] = await Promise.all([runScheduledSync(process.env),
    sendTelegramReminders(process.env).catch(() => null)]);
  console.info('Biruscraper scheduled sync', result);
  console.info('Biruscraper Telegram reminders', reminders ?? 'failed');
  if (result.claimFailed || result.outcomes.includes('worker_error')) throw new Error('Scheduled sync could not finish');
  if (!reminders) throw new Error('Telegram reminders could not run');
});
