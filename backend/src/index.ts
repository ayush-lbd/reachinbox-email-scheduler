import cors from 'cors';
import express, { NextFunction, Request, Response } from 'express';
import helmet from 'helmet';
import http from 'http';
import { Worker } from 'bullmq';
import { connectDatabase, disconnectDatabase } from './config/db';
import { initializeElasticsearchIndex } from './config/elasticsearch';
import { env } from './config/env';
import { bullQueueRedis, redisClient } from './config/redis';
import { createEmailWorker } from './queues/emailProcessor';
import { bullBoardAdapter, emailQueue, EmailQueueJobData } from './queues/emailQueue';
import authRoutes from './routes/authRoutes';
import emailRoutes from './routes/emailRoutes';
import senderRoutes from './routes/senderRoutes';
import slackRoutes from './routes/slackRoutes';
import { reconcilePendingEmailJobs } from './services/emailRecovery';
import { closeAllTransporters, ensureDefaultSender } from './services/smtpService';

async function bootstrap(): Promise<void> {
  await connectDatabase();
  await initializeElasticsearchIndex();
  await ensureDefaultSender();
  await reconcilePendingEmailJobs();

  const app = express();

  app.use(
    helmet({
      contentSecurityPolicy: false,
      crossOriginOpenerPolicy: { policy: 'same-origin-allow-popups' },
    })
  );

  app.use(
    cors({
      origin: env.FRONTEND_URL,
      credentials: true,
    })
  );

  app.use(express.json({ limit: '5mb' }));
  app.use(express.urlencoded({ extended: true }));

  app.get('/health', (_req: Request, res: Response) => {
    res.json({
      status: 'ok',
      service: 'reachinbox-backend',
      timestamp: new Date().toISOString(),
    });
  });

  // Bull Board Queue Dashboard
  app.use('/admin/queues', bullBoardAdapter.getRouter());

  // API Routes
  app.use('/api/auth', authRoutes);
  app.use('/api/slack', slackRoutes);
  app.use('/api/senders', senderRoutes);
  app.use('/api/emails', emailRoutes);

  app.use((err: Error, _req: Request, res: Response, _next: NextFunction) => {
    console.error('❌ Unhandled Express error:', err);
    res.status(500).json({ error: 'Internal server error' });
  });

  const server: http.Server = app.listen(env.PORT, () => {
    console.log(`🚀 ReachInbox API running on http://localhost:${env.PORT}`);
    console.log(`📊 Bull Board UI available at http://localhost:${env.PORT}/admin/queues`);
  });

  let embeddedWorker: Worker<EmailQueueJobData> | null = null;
  if (env.RUN_EMBEDDED_WORKER) {
    embeddedWorker = createEmailWorker();
    console.log(
      `⚙️  Embedded BullMQ worker started (concurrency: ${env.WORKER_CONCURRENCY})`
    );
  }

  const shutdown = async (signal: string) => {
    console.log(`\n🛑 Received ${signal}, shutting down gracefully...`);

    await new Promise<void>((resolve) => {
      server.close(() => resolve());
    });

    if (embeddedWorker) {
      await embeddedWorker.close();
    }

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

bootstrap().catch((err) => {
  console.error('❌ Fatal startup error:', err);
  process.exit(1);
});
