import { flags } from '../config/feature-flags.js';
import { startPlanProfilerWorker } from './plan-profiler.js';
import { startMatchRankerWorker } from './match-ranker.js';
import { buildPlanEmbedderWorker } from './plan-embedder.js';
import { setupStreams } from './setup-streams.js';

export async function startWorkers(): Promise<void> {
  await setupStreams();

  const processes: Array<Promise<void>> = [
    startPlanProfilerWorker(),
    startMatchRankerWorker(),
  ];

  if (flags.MATCH_EMBEDDING_ENABLED) {
    const embedder = buildPlanEmbedderWorker();
    processes.push(embedder.start());
  }

  await Promise.all(processes);
}

const entrypoint = process.argv[1] ?? '';
if (entrypoint.endsWith('/workers/index.ts') || entrypoint.endsWith('/workers/index.js')) {
  startWorkers().catch((error) => {
    console.error('Worker runtime failed', error);
    process.exit(1);
  });
}
