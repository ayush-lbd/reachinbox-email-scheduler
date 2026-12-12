import { EmailJob } from '../models/EmailJob';
import { emailQueue } from '../queues/emailQueue';
import { bulkIndexEmailJobs } from './elasticsearchSync';

export async function reconcilePendingEmailJobs(): Promise<void> {
  const interrupted = await EmailJob.updateMany(
    { status: 'processing', smtpMessageId: { $exists: false } },
    { $set: { status: 'scheduled' } }
  );

  if (interrupted.modifiedCount > 0) {
    console.log(`Reset ${interrupted.modifiedCount} interrupted processing job(s) to scheduled`);
  }

  const pendingJobs = await EmailJob.find({ status: 'scheduled' }).sort({ scheduledAt: 1 });
  let rehydratedCount = 0;

  for (const jobDoc of pendingJobs) {
    const emailJobId = jobDoc._id.toString();
    const jobId = `email_${emailJobId}`;
    const existingBullJob = await emailQueue.getJob(jobId);

    if (!existingBullJob) {
      await emailQueue.add(
        'send-email',
        { emailJobId },
        {
          jobId,
          delay: Math.max(0, jobDoc.scheduledAt.getTime() - Date.now()),
        }
      );
      rehydratedCount += 1;
    }
  }

  if (rehydratedCount > 0) {
    console.log(`Re-hydrated ${rehydratedCount} scheduled email job(s) into BullMQ`);
  }

  if (pendingJobs.length > 0) {
    await bulkIndexEmailJobs(pendingJobs);
  }
}
