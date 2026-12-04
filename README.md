# Verdict

**Verdict** is a mobile-first Progressive Web App (PWA) and browser debate game where the chat room opens **strictly for 2 hours daily (5:00 PM – 7:00 PM)**.

## Phase-Separated Experience
- **5:00 PM – 7:00 PM (Live Arena):** Users see **only** the winning topic of the day and the real-time anonymous chat page with 👍 thumbs-up voting. Topic voting is hidden.
- **Remaining 22 Hours (7:00 PM – 5:00 PM):** Live chat is hidden and locked. Users see **only** the voting & topic suggestion page to decide the next 5:00 PM – 7:00 PM debate.
- **MVP Page:** Shows the **MVP of the Day**, statement leaderboard, and Hall of Fame.
- **Settings Page:** Customize anonymous nickname, avatar color swatch, chat density, audio chime, view encrypted login status, sign out, or delete account.

## Real Google Sign-In & Email Encryption
- **Google OAuth 2.0 + PKCE (`S256`):** Server-side authorization code exchange (`GET /api/auth/google` → `GET /api/auth/google/callback`). Google real names are never exposed to other users—only an anonymous nickname is shown.
- **Encrypted Email-Only Auth:** Email + Password option (zero phone numbers), AES-256-GCM encryption at rest (`APP_ENCRYPTION_KEY`), HMAC-SHA256 blind indexing, `scrypt` salted password hashes, and `HttpOnly; SameSite=Lax` signed session cookies.

### Google Sign-In Setup (2 minutes)
1. Open [Google Cloud Console](https://console.cloud.google.com/apis/credentials) → **Create Credentials** → **OAuth client ID** → **Web application**.
2. Add **Authorized redirect URIs**:
   - `http://localhost:3000/api/auth/google/callback` (local dev)
   - `https://verdict-app-twilight-starlight-2994.fly.dev/api/auth/google/callback` (Fly.io)
   - `https://<your-render-service>.onrender.com/api/auth/google/callback` (Render)
3. Set `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, and `PUBLIC_BASE_URL` on Render / Fly.io (or in `.env` locally).

## Updating Existing Deployments (Render & Fly.io)
### 1. Update Fly.io (`verdict-app-twilight-starlight-2994`)
```bash
# Set required secrets once (if not already set):
flyctl secrets set \
  APP_ENCRYPTION_KEY="$(openssl rand -hex 32)" \
  APP_SESSION_SECRET="$(openssl rand -hex 32)" \
  GOOGLE_CLIENT_ID="your-client-id" \
  GOOGLE_CLIENT_SECRET="your-client-secret" \
  PUBLIC_BASE_URL="https://verdict-app-twilight-starlight-2994.fly.dev"

# Deploy latest main branch:
flyctl deploy --remote-only
```

### 2. Update Render
- If **Auto-Deploy** is enabled on Render for `pranavsomawar17/Verdict` (`main`), pushing to GitHub automatically triggers a new build & deploy.
- Otherwise click **Manual Deploy → Deploy latest commit** in your Render dashboard, and add `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, and `PUBLIC_BASE_URL` under **Environment**.

### 3. Automatic CI/CD via GitHub Actions
`.github/workflows/ci.yml` runs tests, type-checks, syntax checks, and Docker build validation on every push/PR, and automatically deploys on push to `main` when you add these GitHub repository secrets (**Settings → Secrets and variables → Actions**):
- `FLY_API_TOKEN` (generate with `flyctl tokens create deploy -x 999999h`)
- `RENDER_DEPLOY_HOOK_URL` (optional: copy from Render **Settings → Deploy Hook**)

## Local Development
```bash
cp .env.example .env
npm install
npm test
npm start
```
