import crypto from 'crypto';
import { Router, Request, Response } from 'express';
import jwt from 'jsonwebtoken';
import { env } from '../config/env';
import { authMiddleware } from '../middleware/authMiddleware';
import { User } from '../models/User';
import {
  buildSlackOAuthUrl,
  exchangeSlackCode,
  isSlackConfigured,
} from '../services/slackService';

const router = Router();

interface SlackStatePayload {
  userId: string;
  nonce: string;
  purpose: 'slack-oauth';
}

router.get('/connect', authMiddleware, (req: Request, res: Response): void => {
  if (!req.user) {
    res.status(401).json({ error: 'Unauthorized' });
    return;
  }

  if (!isSlackConfigured()) {
    res.status(503).json({
      error:
        'Slack OAuth is not configured on the server. Set SLACK_CLIENT_ID and SLACK_CLIENT_SECRET in backend .env.',
    });
    return;
  }

  const statePayload: SlackStatePayload = {
    userId: req.user._id.toString(),
    nonce: crypto.randomBytes(16).toString('hex'),
    purpose: 'slack-oauth',
  };

  const stateToken = jwt.sign(statePayload, env.JWT_SECRET, { expiresIn: '10m' });
  const authUrl = buildSlackOAuthUrl(stateToken);

  res.json({ authUrl });
});

router.get('/callback', async (req: Request, res: Response): Promise<void> => {
  const redirectBase = env.FRONTEND_URL.replace(/\/+$/, '');
  const errorParam = typeof req.query.error === 'string' ? req.query.error : undefined;

  if (errorParam) {
    res.redirect(`${redirectBase}/?slack=error&reason=${encodeURIComponent(errorParam)}`);
    return;
  }

  const code = typeof req.query.code === 'string' ? req.query.code : '';
  const state = typeof req.query.state === 'string' ? req.query.state : '';

  if (!code || !state) {
    res.redirect(`${redirectBase}/?slack=error&reason=missing_code_or_state`);
    return;
  }

  try {
    const decoded = jwt.verify(state, env.JWT_SECRET) as SlackStatePayload;
    if (decoded.purpose !== 'slack-oauth' || !decoded.userId) {
      res.redirect(`${redirectBase}/?slack=error&reason=invalid_state`);
      return;
    }

    const slackIntegration = await exchangeSlackCode(code);

    const updated = await User.findByIdAndUpdate(
      decoded.userId,
      {
        $set: {
          slack: {
            webhookUrl: slackIntegration.webhookUrl,
            channel: slackIntegration.channel,
            channelId: slackIntegration.channelId,
            teamName: slackIntegration.teamName,
            teamId: slackIntegration.teamId,
            botUserId: slackIntegration.botUserId,
            connectedAt: new Date(),
          },
        },
      },
      { new: true }
    );

    if (!updated) {
      res.redirect(`${redirectBase}/?slack=error&reason=user_not_found`);
      return;
    }

    res.redirect(`${redirectBase}/?slack=connected`);
  } catch (err) {
    console.error('❌ Slack OAuth callback error:', err);
    const reason = err instanceof Error ? err.message : 'oauth_exchange_failed';
    res.redirect(`${redirectBase}/?slack=error&reason=${encodeURIComponent(reason)}`);
  }
});

router.delete(
  '/disconnect',
  authMiddleware,
  async (req: Request, res: Response): Promise<void> => {
    try {
      if (!req.user) {
        res.status(401).json({ error: 'Unauthorized' });
        return;
      }

      await User.findByIdAndUpdate(req.user._id, {
        $unset: { slack: 1 },
      });

      res.json({ success: true });
    } catch (err) {
      console.error('❌ Failed to disconnect Slack:', err);
      res.status(500).json({ error: 'Failed to disconnect Slack integration' });
    }
  }
);

export default router;
