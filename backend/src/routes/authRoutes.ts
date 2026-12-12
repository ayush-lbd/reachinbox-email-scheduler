import { Router, Request, Response } from 'express';
import { OAuth2Client } from 'google-auth-library';
import { z } from 'zod';
import { env } from '../config/env';
import { authMiddleware, signUserJwt } from '../middleware/authMiddleware';
import { IUser, User } from '../models/User';
import { isSlackConfigured } from '../services/slackService';

const router = Router();
const googleClient = new OAuth2Client(env.GOOGLE_CLIENT_ID);

const googleAuthSchema = z.object({
  credential: z.string().min(1, 'Google credential token is required'),
});

export function serializeUser(user: IUser) {
  return {
    id: user._id.toString(),
    email: user.email,
    name: user.name,
    picture: user.picture,
    slack: {
      connected: Boolean(user.slack?.webhookUrl),
      teamName: user.slack?.teamName,
      channel: user.slack?.channel,
      connectedAt: user.slack?.connectedAt,
      configuredOnServer: isSlackConfigured(),
    },
    createdAt: user.createdAt,
  };
}

router.post('/google', async (req: Request, res: Response): Promise<void> => {
  try {
    const parsed = googleAuthSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({
        error: 'Validation failed',
        details: parsed.error.flatten().fieldErrors,
      });
      return;
    }

    const ticket = await googleClient.verifyIdToken({
      idToken: parsed.data.credential,
      audience: env.GOOGLE_CLIENT_ID,
    });

    const payload = ticket.getPayload();
    if (!payload || !payload.sub || !payload.email) {
      res.status(401).json({ error: 'Invalid Google ID token payload' });
      return;
    }

    if (payload.email_verified === false) {
      res.status(403).json({ error: 'Google email address must be verified' });
      return;
    }

    const user = await User.findOneAndUpdate(
      { googleId: payload.sub },
      {
        $set: {
          email: payload.email.toLowerCase(),
          name: payload.name || payload.email.split('@')[0],
          picture: payload.picture,
        },
        $setOnInsert: {
          googleId: payload.sub,
        },
      },
      { upsert: true, new: true }
    );

    const token = signUserJwt(user._id.toString(), user.email);

    res.status(200).json({
      token,
      user: serializeUser(user),
    });
  } catch (err) {
    console.error('❌ Google OAuth verification failed:', err);
    res.status(401).json({
      error: 'Google authentication failed',
      message: err instanceof Error ? err.message : 'Unable to verify Google token',
    });
  }
});

router.get('/me', authMiddleware, (req: Request, res: Response): void => {
  if (!req.user) {
    res.status(401).json({ error: 'Unauthorized' });
    return;
  }

  res.json({ user: serializeUser(req.user) });
});

export default router;
