import crypto from 'crypto';
import { Router, Request, Response } from 'express';
import { Types } from 'mongoose';
import { z } from 'zod';
import { env } from '../config/env';
import { authMiddleware } from '../middleware/authMiddleware';
import { EmailJob, EmailJobStatus, IEmailJob } from '../models/EmailJob';
import { Sender } from '../models/Sender';
import { emailQueue } from '../queues/emailQueue';
import { bulkIndexEmailJobs, searchEmails } from '../services/elasticsearchSync';

const router = Router();

const scheduleEmailsSchema = z.object({
  senderId: z.string().optional(),
  subject: z.string().trim().min(1, 'Subject is required').max(300),
  body: z.string().trim().min(1, 'Email body is required').max(50000),
  recipients: z
    .array(z.string().trim().email('Invalid recipient email address'))
    .min(1, 'At least one valid recipient is required')
    .max(5000, 'Maximum 5000 recipients per batch'),
  startTime: z.string().datetime({ offset: true }).optional().or(z.string().datetime().optional()),
  delayBetweenEmailsMs: z.coerce
    .number()
    .int()
    .min(env.MIN_DELAY_BETWEEN_EMAILS_MS)
    .max(86_400_000)
    .optional()
    .default(env.MIN_DELAY_BETWEEN_EMAILS_MS),
  hourlyLimit: z.coerce.number().int().min(1).max(10000).optional(),
  batchId: z.string().trim().min(1).max(120).optional(),
});

const paginationSchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
});

const searchSchema = z.object({
  q: z.string().optional().default(''),
  status: z.enum(['all', 'scheduled', 'processing', 'sent', 'failed']).optional().default('all'),
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
});

function serializeEmailJob(job: IEmailJob) {
  return {
    id: job._id.toString(),
    batchId: job.batchId,
    senderId: job.senderId.toString(),
    senderName: job.senderName,
    senderEmail: job.senderEmail,
    recipientEmail: job.recipientEmail,
    subject: job.subject,
    body: job.body,
    status: job.status,
    scheduledAt: job.scheduledAt,
    sentAt: job.sentAt,
    delayMs: job.delayMs,
    hourlyLimitOverride: job.hourlyLimitOverride,
    attempts: job.attempts,
    rateLimitedCount: job.rateLimitedCount,
    previewUrl: job.previewUrl,
    errorMessage: job.errorMessage,
    createdAt: job.createdAt,
    updatedAt: job.updatedAt,
  };
}

async function getUserEmailStats(userId: Types.ObjectId) {
  const agg = await EmailJob.aggregate<{ _id: EmailJobStatus; count: number }>([
    { $match: { userId } },
    { $group: { _id: '$status', count: { $sum: 1 } } },
  ]);

  const counts = {
    scheduled: 0,
    processing: 0,
    sent: 0,
    failed: 0,
    total: 0,
  };

  for (const row of agg) {
    counts[row._id] = row.count;
    counts.total += row.count;
  }

  return counts;
}

router.post('/schedule', authMiddleware, async (req: Request, res: Response): Promise<void> => {
  try {
    if (!req.user) {
      res.status(401).json({ error: 'Unauthorized' });
      return;
    }

    const parsed = scheduleEmailsSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({
        error: 'Validation failed',
        details: parsed.error.flatten().fieldErrors,
      });
      return;
    }

    const {
      senderId,
      subject,
      body,
      recipients,
      startTime,
      delayBetweenEmailsMs,
      hourlyLimit,
    } = parsed.data;

    // Deduplicate recipients case-insensitively while preserving order
    const uniqueRecipients = Array.from(
      new Set(recipients.map((email) => email.trim().toLowerCase()))
    );

    const sender = senderId
      ? await Sender.findOne({
          _id: senderId,
          $or: [{ userId: req.user._id }, { userId: null }],
        })
      : await Sender.findOne({
          $or: [{ userId: req.user._id }, { userId: null }],
        }).sort({ isDefault: -1, createdAt: 1 });

    if (!sender) {
      res.status(404).json({ error: 'Selected SMTP sender account not found' });
      return;
    }

    const nowMs = Date.now();
    const requestedStartMs = startTime ? new Date(startTime).getTime() : nowMs;
    if (Number.isNaN(requestedStartMs)) {
      res.status(400).json({ error: 'Invalid startTime format' });
      return;
    }

    const baseStartMs = Math.max(nowMs, requestedStartMs);
    const batchId = parsed.data.batchId || crypto.randomUUID();

    const scheduledRows = uniqueRecipients.map((recipientEmail, index) => {
      const id = new Types.ObjectId();
      const idempotencyKey = `${batchId}:${recipientEmail}`;
      return {
        id,
        idempotencyKey,
        scheduledAt: new Date(baseStartMs + index * delayBetweenEmailsMs),
        recipientEmail,
      };
    });

    const bulkResult = await EmailJob.bulkWrite(
      scheduledRows.map((row) => ({
        updateOne: {
          filter: { idempotencyKey: row.idempotencyKey },
          update: {
            $setOnInsert: {
              _id: row.id,
              idempotencyKey: row.idempotencyKey,
              batchId,
              userId: req.user!._id,
              senderId: sender._id,
              senderName: sender.name,
              senderEmail: sender.email,
              recipientEmail: row.recipientEmail,
              subject,
              body,
              status: 'scheduled',
              scheduledAt: row.scheduledAt,
              delayMs: delayBetweenEmailsMs,
              hourlyLimitOverride: hourlyLimit,
              bullmqJobId: `email_${row.id.toString()}`,
            },
          },
          upsert: true,
        },
      })),
      { ordered: false }
    );

    const idempotencyKeys = scheduledRows.map((row) => row.idempotencyKey);
    const persistedJobs = await EmailJob.find({ idempotencyKey: { $in: idempotencyKeys } }).sort({
      scheduledAt: 1,
    });
    const pendingJobs = persistedJobs.filter((job) => job.status === 'scheduled');

    await emailQueue.addBulk(
      pendingJobs.map((job) => ({
        name: 'send-email',
        data: { emailJobId: job._id.toString() },
        opts: {
          jobId: `email_${job._id.toString()}`,
          delay: Math.max(0, job.scheduledAt.getTime() - Date.now()),
        },
      }))
    );

    await bulkIndexEmailJobs(persistedJobs);
    const skippedDuplicates = uniqueRecipients.length - bulkResult.upsertedCount;

    res.status(201).json({
      batchId,
      scheduledCount: bulkResult.upsertedCount,
      skippedDuplicates,
      totalRecipients: uniqueRecipients.length,
      startTime: new Date(baseStartMs).toISOString(),
      jobs: persistedJobs.slice(0, 20).map(serializeEmailJob),
    });
  } catch (err) {
    console.error('❌ Failed to schedule email batch:', err);
    res.status(500).json({
      error: 'Failed to schedule email batch',
      message: err instanceof Error ? err.message : undefined,
    });
  }
});

router.get('/scheduled', authMiddleware, async (req: Request, res: Response): Promise<void> => {
  try {
    if (!req.user) {
      res.status(401).json({ error: 'Unauthorized' });
      return;
    }

    const { page, limit } = paginationSchema.parse(req.query);
    const skip = (page - 1) * limit;

    const filter = {
      userId: req.user._id,
      status: { $in: ['scheduled', 'processing'] as EmailJobStatus[] },
    };

    const [items, total, stats] = await Promise.all([
      EmailJob.find(filter).sort({ scheduledAt: 1 }).skip(skip).limit(limit),
      EmailJob.countDocuments(filter),
      getUserEmailStats(req.user._id),
    ]);

    res.json({
      items: items.map(serializeEmailJob),
      total,
      page,
      limit,
      totalPages: Math.max(1, Math.ceil(total / limit)),
      stats,
    });
  } catch (err) {
    console.error('❌ Failed to fetch scheduled emails:', err);
    res.status(500).json({ error: 'Failed to fetch scheduled emails' });
  }
});

router.get('/sent', authMiddleware, async (req: Request, res: Response): Promise<void> => {
  try {
    if (!req.user) {
      res.status(401).json({ error: 'Unauthorized' });
      return;
    }

    const { page, limit } = paginationSchema.parse(req.query);
    const skip = (page - 1) * limit;

    const filter = {
      userId: req.user._id,
      status: { $in: ['sent', 'failed'] as EmailJobStatus[] },
    };

    const [items, total, stats] = await Promise.all([
      EmailJob.find(filter).sort({ sentAt: -1, updatedAt: -1 }).skip(skip).limit(limit),
      EmailJob.countDocuments(filter),
      getUserEmailStats(req.user._id),
    ]);

    res.json({
      items: items.map(serializeEmailJob),
      total,
      page,
      limit,
      totalPages: Math.max(1, Math.ceil(total / limit)),
      stats,
    });
  } catch (err) {
    console.error('❌ Failed to fetch sent emails:', err);
    res.status(500).json({ error: 'Failed to fetch sent emails' });
  }
});

router.get('/search', authMiddleware, async (req: Request, res: Response): Promise<void> => {
  try {
    if (!req.user) {
      res.status(401).json({ error: 'Unauthorized' });
      return;
    }

    const parsed = searchSchema.safeParse(req.query);
    if (!parsed.success) {
      res.status(400).json({
        error: 'Invalid search query parameters',
        details: parsed.error.flatten().fieldErrors,
      });
      return;
    }

    const [result, stats] = await Promise.all([
      searchEmails({
        userId: req.user._id.toString(),
        query: parsed.data.q,
        status: parsed.data.status,
        page: parsed.data.page,
        limit: parsed.data.limit,
      }),
      getUserEmailStats(req.user._id),
    ]);

    res.json({
      items: result.items.map(serializeEmailJob),
      total: result.total,
      page: result.page,
      limit: result.limit,
      totalPages: Math.max(1, Math.ceil(result.total / result.limit)),
      engine: result.engine,
      stats,
    });
  } catch (err) {
    console.error('❌ Email search failed:', err);
    res.status(500).json({ error: 'Email search failed' });
  }
});

export default router;
