import { DelayedError, Job, Worker } from 'bullmq';
import { env } from '../config/env';
import { createRedisConnection } from '../config/redis';
import { EmailJob } from '../models/EmailJob';
import { Sender } from '../models/Sender';
import { indexEmailJob } from '../services/elasticsearchSync';
import { acquireSendSlot } from '../services/rateLimiter';
import { notifySenderRateLimit } from '../services/slackService';
import { sendEmailViaSender } from '../services/smtpService';
import { EMAIL_QUEUE_NAME, EmailQueueJobData } from './emailQueue';

export function createEmailWorker(): Worker<EmailQueueJobData> {
  const workerConnection = createRedisConnection('bullmq-worker');

  const worker = new Worker<EmailQueueJobData>(
    EMAIL_QUEUE_NAME,
    async (job: Job<EmailQueueJobData>, token?: string) => {
      const { emailJobId } = job.data;
      const emailJob = await EmailJob.findById(emailJobId);

      if (!emailJob) {
        console.warn(`⚠️ EmailJob ${emailJobId} not found in MongoDB; skipping.`);
        return { skipped: true, reason: 'not_found' };
      }

      // Strict idempotency guard #1: never re-send already-sent emails
      if (emailJob.status === 'sent' || Boolean(emailJob.smtpMessageId)) {
        return { skipped: true, reason: 'already_sent' };
      }

      const sender = await Sender.findById(emailJob.senderId);
      if (!sender) {
        emailJob.status = 'failed';
        emailJob.errorMessage = 'Associated SMTP sender account no longer exists.';
        await emailJob.save();
        await indexEmailJob(emailJob);
        throw new Error(emailJob.errorMessage);
      }

      const effectiveHourlyLimit =
        emailJob.hourlyLimitOverride ?? sender.hourlyLimit ?? env.MAX_EMAILS_PER_HOUR_PER_SENDER;
      const effectiveDelayMs = Math.max(
        emailJob.delayMs ?? env.MIN_DELAY_BETWEEN_EMAILS_MS,
        env.MIN_DELAY_BETWEEN_EMAILS_MS
      );

      // Atomic Redis rate limit + per-sender min-delay slot check
      const slot = await acquireSendSlot({
        senderId: sender._id.toString(),
        hourlyLimit: effectiveHourlyLimit,
        minDelayMs: effectiveDelayMs,
      });

      if (!slot.allowed) {
        const updatedScheduledAt = new Date(slot.retryAtMs);
        await EmailJob.findByIdAndUpdate(emailJob._id, {
          $set: { scheduledAt: updatedScheduledAt },
          $inc: { rateLimitedCount: 1 },
        });

        const refreshedForEs = await EmailJob.findById(emailJob._id);
        if (refreshedForEs) {
          await indexEmailJob(refreshedForEs);
        }

        if (slot.reason === 'HOURLY_LIMIT') {
          await notifySenderRateLimit({
            userId: emailJob.userId.toString(),
            senderId: sender._id.toString(),
            senderName: sender.name,
            senderEmail: sender.email,
            currentCount: slot.currentCount,
            hourlyLimit: slot.hourlyLimit,
            retryAtMs: slot.retryAtMs,
          });
        }

        await job.moveToDelayed(slot.retryAtMs, token);
        throw new DelayedError();
      }

      // Strict idempotency guard #2: atomic MongoDB claim before SMTP dispatch
      const claimed = await EmailJob.findOneAndUpdate(
        {
          _id: emailJob._id,
          status: 'scheduled',
          smtpMessageId: { $exists: false },
        },
        {
          $set: {
            status: 'processing',
            lastAttemptAt: new Date(),
          },
          $inc: {
            attempts: 1,
          },
        },
        { new: true }
      );

      if (!claimed) {
        return { skipped: true, reason: 'already_claimed_or_sent' };
      }

      try {
        const result = await sendEmailViaSender(sender, {
          to: claimed.recipientEmail,
          subject: claimed.subject,
          body: claimed.body,
        });

        claimed.status = 'sent';
        claimed.sentAt = new Date();
        claimed.smtpMessageId = result.messageId;
        claimed.previewUrl = result.previewUrl;
        claimed.errorMessage = undefined;
        await claimed.save();
        await indexEmailJob(claimed);

        return {
          sent: true,
          recipientEmail: claimed.recipientEmail,
          messageId: result.messageId,
          previewUrl: result.previewUrl,
        };
      } catch (err) {
        const message = err instanceof Error ? err.message : 'Unknown SMTP error';
        // SMTP may accept a message before a connection error reaches us. Do not
        // return the Mongo record to `scheduled`, since retrying could send twice.
        claimed.status = 'failed';
        claimed.errorMessage = message;
        await claimed.save();
        await indexEmailJob(claimed);
        console.error(`SMTP dispatch failed for ${claimed._id.toString()}:`, message);
        return { sent: false, failed: true, reason: message };
      }
    },
    {
      connection: workerConnection,
      concurrency: env.WORKER_CONCURRENCY,
      lockDuration: 60_000,
    }
  );

  worker.on('completed', (job, result) => {
    if (result && typeof result === 'object' && 'sent' in result && result.sent) {
      console.log(`✉️  Sent email job ${job.id} -> ${String(result.recipientEmail)}`);
    }
  });

  worker.on('failed', (job, err) => {
    console.error(`❌ Email job ${job?.id ?? 'unknown'} failed:`, err.message);
  });

  worker.on('error', (err) => {
    console.error('❌ BullMQ Worker error:', err);
  });

  return worker;
}
