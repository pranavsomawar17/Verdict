# Verdict

**Verdict** is a mobile-first Progressive Web App (PWA) and browser debate game where the chat room opens **strictly for 2 hours daily (5:00 PM – 7:00 PM)**.

## Core Mechanics
- **2-Hour Live Arena (5:00 PM – 7:00 PM):** Everyone can join and debate live in real time. Outside this 2-hour window, chatting is locked.
- **22-Hour Topic Voting:** For the remaining 22 hours, users vote on controversial, engaging topics (*Girls vs Boys*, *India vs Foreign*, *Politics*, etc.) or propose new ones. At 5:00 PM, the highest-voted topic automatically unlocks for the live session.
- **Nickname-Only Anonymity:** Real names and email addresses are never shown to other players—only anonymous nicknames.
- **Thumbs-Up Points & MVP of the Day:** Players tap 👍 on strong statements (self-voting is blocked). At 7:00 PM, the author of the highest-thumbed statement is crowned **MVP of the Day** alongside the winning topic in the Hall of Fame.

## Security & Email-Only Encryption
- **Email-Only Auth (Zero Phone Numbers):** Accounts register and sign in using Email ID + Password only.
- **AES-256-GCM Encryption at Rest:** User emails and chat statements are encrypted with `APP_ENCRYPTION_KEY` (`v1:<iv>:<authTag>:<ciphertext>`) before persisting to disk.
- **HMAC-SHA256 Blind Indexing:** Emails are indexed via keyed HMAC for login lookup without storing plaintext emails.
- **Salted `scrypt` Passwords + Timing-Safe Verification:** Passwords use per-user 16-byte random salts and `crypto.timingSafeEqual`.
- **Signed `HttpOnly` Sessions & Security Headers:** Sessions use HMAC-SHA256 tokens in `HttpOnly; SameSite=Lax` cookies (`Secure` under HTTPS), plus CSP, `X-Frame-Options: DENY`, `X-Content-Type-Options: nosniff`, and auth rate limiting.

## Mobile & Browser Support
- **Mobile PWA:** Installable on iOS Safari and Android Chrome via `manifest.webmanifest` (*Add to Home Screen*) with a bottom tab bar (`Arena`, `MVP`, `Account`), 44px+ touch targets, and safe-area inset padding.
- **Desktop Browser:** Responsive multi-column layout with real-time Server-Sent Events (SSE) updates.

## Local Development
```bash
cp .env.example .env
# Edit .env with random 64-hex secrets for APP_ENCRYPTION_KEY and APP_SESSION_SECRET
npm install
npm start
```
Run tests and static checks:
```bash
npm test
npm run check
```

## Free Deployment Options
1. **Render (Free Web Service — Easiest via `render.yaml`):**
   - Push this repo to GitHub (`pranavsomawar17/Verdict`).
   - Go to [Render](https://render.com) → **New +** → **Blueprint** → select `Verdict`.
   - Render reads `render.yaml`, auto-generates `APP_ENCRYPTION_KEY` & `APP_SESSION_SECRET`, sets `ARENA_TIMEZONE=Asia/Kolkata`, and deploys for **\$0/month**.
   - *(Note: Free tier web services spin down after inactivity and have ephemeral local disk; attach a persistent disk or database later if you need multi-week persistence across deploys.)*
2. **Koyeb (Free Nano Service via `Dockerfile`):**
   - Connect your GitHub repo on [Koyeb](https://www.koyeb.com), choose **Docker** build, set env vars (`NODE_ENV=production`, `APP_ENCRYPTION_KEY`, `APP_SESSION_SECRET`, `ARENA_TIMEZONE=Asia/Kolkata`), and deploy on the free tier.
3. **Hugging Face Spaces / Fly.io:**
   - The included `Dockerfile` runs `node server.mjs` on `PORT` (default `3000`) with zero external build steps.

## CI Pipeline
GitHub Actions workflow in `.github/workflows/ci.yml` runs on every push and pull request to `main`:
- Verifies `.env` / `.env.local` are never committed
- Runs `npx tsc --noEmit` and `node --check` syntax checks
- Runs `npm test` (time window, encryption, auth, anonymity, voting, MVP tests)
- Validates the production `Dockerfile` build
