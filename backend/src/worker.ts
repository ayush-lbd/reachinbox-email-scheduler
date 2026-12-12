import { connectDatabase, disconnectDatabase } from './config/db';
import { initializeElasticsearchIndex } from './config/elasticsearch';
import { env } from './config/env';
import { bullQueueRedis, redisClient } from './config/redis';
import { createEmailWorker } from './queues/emailProcessor';
import { emailQueue } from './queues/emailQueue';
import { reconcilePendingEmailJobs } from './services/emailRecovery';
import { closeAllTransporters, ensureDefaultSender } from './services/smtpService';

async function startStandaloneWorker(): Promise<void> {
  await connectDatabase();
  await initializeElasticsearchIndex();
  await ensureDefaultSender();
  await reconcilePendingEmailJobs();

  const worker = createEmailWorker();
  console.log(
    `⚙️  Standalone ReachInbox BullMQ worker started (concurrency: ${env.WORKER_CONCURRENCY})`
  );

  const shutdown = async (signal: string) => {
    console.log(`\n🛑 Worker received ${signal}, closing cleanly...`);
    await worker.close();
    await emailQueue.close();
    closeAllTransporters();
    await bullQueueRedis.quit();
    await redisClient.quit();
    await disconnectDatabase();
    process.exit(0);
  };

  process.on('SIGINT', () => void shutdown('SIGINT'));
  process.on('SIGTERM', () => void shutdown('SIGTERM'));
}

startStandaloneWorker().catch((err) => {
  console.error('❌ Fatal worker startup error:', err);
  process.exit(1);
});
