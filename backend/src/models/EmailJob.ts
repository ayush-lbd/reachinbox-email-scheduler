import mongoose, { Document, Schema, Types } from 'mongoose';

export type EmailJobStatus = 'scheduled' | 'processing' | 'sent' | 'failed';

export interface IEmailJob extends Document {
  idempotencyKey: string;
  batchId: string;
  userId: Types.ObjectId;
  senderId: Types.ObjectId;
  senderName: string;
  senderEmail: string;
  recipientEmail: string;
  subject: string;
  body: string;
  status: EmailJobStatus;
  scheduledAt: Date;
  sentAt?: Date;
  delayMs: number;
  hourlyLimitOverride?: number;
  attempts: number;
  rateLimitedCount: number;
  bullmqJobId?: string;
  smtpMessageId?: string;
  previewUrl?: string;
  errorMessage?: string;
  lastAttemptAt?: Date;
  createdAt: Date;
  updatedAt: Date;
}

const emailJobSchema = new Schema<IEmailJob>(
  {
    idempotencyKey: { type: String, required: true, unique: true, index: true },
    batchId: { type: String, required: true, index: true },
    userId: { type: Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    senderId: { type: Schema.Types.ObjectId, ref: 'Sender', required: true, index: true },
    senderName: { type: String, required: true },
    senderEmail: { type: String, required: true, lowercase: true, trim: true },
    recipientEmail: { type: String, required: true, lowercase: true, trim: true, index: true },
    subject: { type: String, required: true },
    body: { type: String, required: true },
    status: {
      type: String,
      enum: ['scheduled', 'processing', 'sent', 'failed'],
      default: 'scheduled',
      index: true,
    },
    scheduledAt: { type: Date, required: true, index: true },
    sentAt: { type: Date, index: true },
    delayMs: { type: Number, required: true, default: 2000, min: 0 },
    hourlyLimitOverride: { type: Number, min: 1 },
    attempts: { type: Number, default: 0 },
    rateLimitedCount: { type: Number, default: 0 },
    bullmqJobId: { type: String },
    smtpMessageId: { type: String },
    previewUrl: { type: String },
    errorMessage: { type: String },
    lastAttemptAt: { type: Date },
  },
  {
    timestamps: true,
  }
);

emailJobSchema.index({ userId: 1, status: 1, scheduledAt: 1 });
emailJobSchema.index({ userId: 1, status: 1, sentAt: -1 });
emailJobSchema.index({ status: 1, scheduledAt: 1 });

export const EmailJob = mongoose.model<IEmailJob>('EmailJob', emailJobSchema);
