import { env } from '../config/env';
import { redisClient } from '../config/redis';
import { User } from '../models/User';
import { getHourBucket } from './rateLimiter';

export function isSlackConfigured(): boolean {
  return Boolean(env.SLACK_CLIENT_ID && env.SLACK_CLIENT_SECRET);
}

export function buildSlackOAuthUrl(stateToken: string): string {
  const url = new URL('https://slack.com/oauth/v2/authorize');
  url.searchParams.set('client_id', env.SLACK_CLIENT_ID);
  url.searchParams.set('scope', 'incoming-webhook');
  url.searchParams.set('redirect_uri', env.SLACK_REDIRECT_URI);
  url.searchParams.set('state', stateToken);
  return url.toString();
}

export interface SlackOAuthTokenResponse {
  ok: boolean;
  error?: string;
  bot_user_id?: string;
  team?: {
    id: string;
    name: string;
  };
  incoming_webhook?: {
    channel: string;
    channel_id: string;
    configuration_url: string;
    url: string;
  };
}

export async function exchangeSlackCode(code: string): Promise<{
  webhookUrl: string;
  channel: string;
  channelId?: string;
  teamName: string;
  teamId?: string;
  botUserId?: string;
}> {
  const body = new URLSearchParams({
    client_id: env.SLACK_CLIENT_ID,
    client_secret: env.SLACK_CLIENT_SECRET,
    code,
    redirect_uri: env.SLACK_REDIRECT_URI,
  });

  const response = await fetch('https://slack.com/api/oauth.v2.access', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/x-www-form-urlencoded',
    },
    body: body.toString(),
  });

  const data = (await response.json()) as SlackOAuthTokenResponse;

  if (!data.ok || !data.incoming_webhook?.url) {
    throw new Error(data.error || 'Slack OAuth exchange failed without incoming webhook URL');
  }

  return {
    webhookUrl: data.incoming_webhook.url,
    channel: data.incoming_webhook.channel || '#general',
    channelId: data.incoming_webhook.channel_id,
    teamName: data.team?.name || 'Slack Workspace',
    teamId: data.team?.id,
    botUserId: data.bot_user_id,
  };
}

export async function notifySenderRateLimit(params: {
  userId: string;
  senderId: string;
  senderName: string;
  senderEmail: string;
  currentCount: number;
  hourlyLimit: number;
  retryAtMs: number;
}): Promise<void> {
  try {
    const user = await User.findById(params.userId).select('slack email name');
    if (!user?.slack?.webhookUrl) {
      return;
    }

    const { hourBucket } = getHourBucket(Date.now());
    const dedupKey = `slack:ratelimit_alert:${params.userId}:${params.senderId}:${hourBucket}`;

    // Only alert once per sender per hour window
    const acquired = await redisClient.set(dedupKey, '1', 'EX', 3700, 'NX');
    if (acquired !== 'OK') {
      return;
    }

    const retryAtIso = new Date(params.retryAtMs).toISOString();

    const payload = {
      text: `⚠️ Rate limit reached for sender ${params.senderEmail} (${params.currentCount}/${params.hourlyLimit} emails/hr)`,
      blocks: [
        {
          type: 'header',
          text: {
            type: 'plain_text',
            text: '⚠️ ReachInbox Sender Hourly Rate Limit Reached',
            emoji: true,
          },
        },
        {
          type: 'section',
          fields: [
            {
              type: 'mrkdwn',
              text: `*Sender:*\n${params.senderName} (${params.senderEmail})`,
            },
            {
              type: 'mrkdwn',
              text: `*Hourly Usage:*\n${params.currentCount} / ${params.hourlyLimit} emails`,
            },
            {
              type: 'mrkdwn',
              text: `*Action:*\nRemaining jobs automatically deferred via BullMQ`,
            },
            {
              type: 'mrkdwn',
              text: `*Next Window Resumes:*\n${retryAtIso}`,
            },
          ],
        },
      ],
    };

    const res = await fetch(user.slack.webhookUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });

    if (!res.ok) {
      console.error(`⚠️ Slack webhook returned HTTP ${res.status}`);
    } else {
      console.log(
        `📨 Sent Slack rate-limit alert for sender ${params.senderEmail} to ${user.slack.teamName} (${user.slack.channel})`
      );
    }
  } catch (err) {
    console.error(
      '⚠️ Failed to send Slack rate-limit notification:',
      err instanceof Error ? err.message : err
    );
  }
}
