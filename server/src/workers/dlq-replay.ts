import { replayDlqBatch } from './dlq-monitor.js';

async function main(): Promise<void> {
  const replayed = await replayDlqBatch(500);
  console.log({ replayed }, 'DLQ replay completed');
}

main()
  .then(() => {
    process.exit(0);
  })
  .catch((error) => {
    console.error('DLQ replay failed', error);
    process.exit(1);
  });
