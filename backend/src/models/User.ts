import mongoose, { Document, Schema } from 'mongoose';

export interface ISlackIntegration {
  webhookUrl: string;
  channel: string;
  channelId?: string;
  teamName: string;
  teamId?: string;
  botUserId?: string;
  connectedAt: Date;
}

export interface IUser extends Document {
  googleId: string;
  email: string;
  name: string;
  picture?: string;
  slack?: ISlackIntegration;
  createdAt: Date;
  updatedAt: Date;
}

const slackIntegrationSchema = new Schema<ISlackIntegration>(
  {
    webhookUrl: { type: String, required: true },
    channel: { type: String, required: true },
    channelId: { type: String },
    teamName: { type: String, required: true },
    teamId: { type: String },
    botUserId: { type: String },
    connectedAt: { type: Date, default: Date.now },
  },
  { _id: false }
);

const userSchema = new Schema<IUser>(
  {
    googleId: { type: String, required: true, unique: true, index: true },
    email: { type: String, required: true, unique: true, lowercase: true, trim: true },
    name: { type: String, required: true, trim: true },
    picture: { type: String },
    slack: { type: slackIntegrationSchema, default: undefined },
  },
  {
    timestamps: true,
  }
);

export const User = mongoose.model<IUser>('User', userSchema);
