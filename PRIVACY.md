# Privacy Policy — ReachInbox Email Job Scheduler

**Effective Date:** December 13, 2026  
**Project:** ReachInbox — Distributed Email Job Scheduler & Dashboard  

---

## 1. Overview
ReachInbox is an open-source, self-hosted email scheduling and campaign management application. This Privacy Policy describes what data the application processes when you authenticate via Google OAuth 2.0, optionally connect Slack, and schedule email campaigns.

---

## 2. Information We Collect & Process

### A. Google Account Information (Authentication)
When you sign in with Google OAuth 2.0, ReachInbox receives a signed Google ID Token and stores only the basic profile fields required to identify your account:
- Google Account Unique Identifier (`sub`)
- Email address
- Display name
- Profile picture URL

We **do not** request access to your Gmail inbox, contacts, Google Drive, or any Google Workspace scopes beyond basic OpenID Connect identity (`email`, `profile`, `openid`).

### B. Slack Integration Data (Optional)
If you choose to connect Slack via OAuth 2.0 (`incoming-webhook` scope), ReachInbox stores:
- Incoming Webhook URL
- Workspace (`teamName`, `teamId`) and target channel (`channel`, `channelId`)

This webhook is used solely to send automated notifications when one of your configured senders reaches its hourly email rate limit. You may disconnect Slack and delete these credentials at any time from the dashboard header.

### C. Campaign & Email Job Data
When you schedule campaigns in the dashboard, the application stores:
- Configured SMTP sender details (e.g., Ethereal test SMTP accounts)
- Recipient email addresses, email subjects, message bodies, scheduled timestamps, and delivery metadata

---

## 3. How Data Is Stored & Used
- **Primary Database (MongoDB):** Stores user profiles, sender accounts, and email job status records.
- **Queue & Rate Limiting (Redis / BullMQ):** Temporarily stores job IDs, scheduled execution delays, and hourly rate-limit counters.
- **Search Index (Elasticsearch):** Indexes email job metadata and content to provide fast full-text search scoped strictly to your user account.
- **Sessions:** Authentication uses a signed JSON Web Token (JWT) stored in your browser's `localStorage`.

ReachInbox **does not** sell, rent, or share your personal data or recipient lists with third-party advertisers or data brokers.

---

## 4. Data Retention & Deletion
- You may revoke Google OAuth access at any time from your [Google Account Permissions](https://myaccount.google.com/permissions).
- You may disconnect your Slack webhook at any time using the **Disconnect** button in the ReachInbox dashboard header.
- Because ReachInbox is self-hosted, database records remain under the control of the instance operator and can be deleted directly from MongoDB, Redis, and Elasticsearch at any time.

---

## 5. Security
- Google ID tokens are verified server-side using `google-auth-library`.
- Protected API routes require a valid signed JWT (`Authorization: Bearer <token>`).
- Passwords and secrets are kept strictly in server-side environment variables (`.env`) and are never exposed to the client bundle.

---

## 6. Contact
For questions or data deletion requests regarding a hosted deployment, please contact the repository maintainer via the project's GitHub repository Issues page.
