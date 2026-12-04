import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { decryptText, deriveAesKey, encryptText } from "../src/crypto-auth.mjs";
import { VerdictGameEngine, getClockPhase } from "../src/game-engine.mjs";
import { createAppServer } from "../server.mjs";

function makeTempStorePath() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "verdict-test-"));
  return path.join(dir, "store.json");
}

function extractCookieByName(res, name) {
  const setCookie = res.headers.getSetCookie
    ? res.headers.getSetCookie()
    : [res.headers.get("set-cookie")].filter(Boolean);
  for (const raw of setCookie) {
    if (raw.startsWith(`${name}=`)) {
      return raw.split(";")[0];
    }
  }
  return null;
}

test("5 PM to 7 PM window enforces exact boundaries in local and explicit timezones", () => {
  const before = getClockPhase(new Date(2026, 11, 3, 16, 59, 59));
  assert.equal(before.isChatOpen, false);
  assert.equal(before.isVotingOpen, true);
  assert.equal(before.phase, "VOTING");

  const start = getClockPhase(new Date(2026, 11, 3, 17, 0, 0));
  assert.equal(start.isChatOpen, true);
  assert.equal(start.isVotingOpen, false);
  assert.equal(start.phase, "LIVE_CHAT");

  const end = getClockPhase(new Date(2026, 11, 3, 19, 0, 0));
  assert.equal(end.isChatOpen, false);
  assert.equal(end.isVotingOpen, true);

  const utcAtNoon = new Date("2026-12-03T12:00:00Z");
  const istPhase = getClockPhase(utcAtNoon, null, "Asia/Kolkata");
  assert.equal(istPhase.isChatOpen, true);
  assert.equal(istPhase.phase, "LIVE_CHAT");
});

test("AES-256-GCM encryption at rest hides emails and chat statements on disk", () => {
  const key = deriveAesKey("test-encryption-secret-at-least-32-chars");
  const cipher = encryptText("secret@example.com", key);
  assert.equal(cipher.includes("secret@example.com"), false);
  assert.equal(decryptText(cipher, key), "secret@example.com");

  const storePath = makeTempStorePath();
  const currentNow = new Date(2026, 11, 3, 17, 15, 0);
  const engine = new VerdictGameEngine({
    storagePath: storePath,
    nowFn: () => currentNow,
    encryptionSecret: "test-encryption-secret-at-least-32-chars",
  });

  const user = engine.registerWithEmail({
    email: "Alice.Private@example.com",
    password: "StrongPassword123!",
    nickname: "NeonFalcon",
  });

  engine.postMessage(user.id, "Sensitive debate statement stored encrypted.");

  const rawDisk = fs.readFileSync(storePath, "utf8");
  assert.equal(rawDisk.toLowerCase().includes("alice.private@example.com"), false);
  assert.equal(rawDisk.includes("StrongPassword123!"), false);
  assert.equal(rawDisk.includes("Sensitive debate statement stored encrypted."), false);
  assert.match(rawDisk, /"encryptedEmail":\s*"v1:/);
  assert.match(rawDisk, /"encryptedText":\s*"v1:/);
});

test("Phase separation hides voting during 5-7 PM and hides chat outside 5-7 PM", () => {
  let currentNow = new Date(2026, 11, 3, 14, 0, 0); // 2:00 PM (Voting window)
  const engine = new VerdictGameEngine({
    storagePath: makeTempStorePath(),
    nowFn: () => currentNow,
    allowPreview: false,
  });

  const alice = engine.registerWithEmail({
    email: "alice@example.com",
    password: "Password123!",
    nickname: "NeonFalcon",
  });
  const bob = engine.registerWithEmail({
    email: "bob@example.com",
    password: "Password123!",
    nickname: "SpicyTiger",
  });
  const carol = engine.registerWithEmail({
    email: "carol@example.com",
    password: "Password123!",
    nickname: "ShadowOwl",
  });
  const dave = engine.registerWithEmail({
    email: "dave@example.com",
    password: "Password123!",
    nickname: "VoltViper",
  });

  const votingSnapshot = engine.getStateForViewer(alice.id);
  assert.equal(votingSnapshot.clock.isVotingOpen, true);
  assert.ok(votingSnapshot.topics.length > 0);
  assert.equal(votingSnapshot.activeSession, null);
  assert.equal(votingSnapshot.messages.length, 0);

  engine.voteForTopic(alice.id, "topic-india-vs-foreign");
  engine.voteForTopic(bob.id, "topic-india-vs-foreign");
  engine.voteForTopic(carol.id, "topic-india-vs-foreign");
  engine.voteForTopic(dave.id, "topic-india-vs-foreign");

  // Advance to 5:05 PM -> only active topic + chat shown; topic voting list cleared
  currentNow = new Date(2026, 11, 3, 17, 5, 0);
  const chatSnapshot = engine.getStateForViewer(alice.id);
  assert.equal(chatSnapshot.clock.isChatOpen, true);
  assert.equal(chatSnapshot.topics.length, 0);
  assert.equal(chatSnapshot.activeSession.topicId, "topic-india-vs-foreign");

  const msg1 = engine.postMessage(alice.id, "India has unmatched energy.");
  const msg2 = engine.postMessage(bob.id, "Moving abroad forces independence.");

  assert.throws(() => engine.toggleThumbsUp(alice.id, msg1.id), /own statement/);
  engine.toggleThumbsUp(alice.id, msg2.id);
  engine.toggleThumbsUp(carol.id, msg2.id);

  // Advance to 7:01 PM -> MVP crowned
  currentNow = new Date(2026, 11, 3, 19, 1, 0);
  const postClose = engine.getStateForViewer(alice.id);
  assert.equal(postClose.clock.isChatOpen, false);
  assert.equal(postClose.latestMvpOfTheDay.mvpNickname, "SpicyTiger");
  assert.equal(postClose.latestMvpOfTheDay.thumbsUp, 2);
});

test("Real Google OAuth PKCE flow, Settings API, and Account deletion work securely", async () => {
  const now = new Date(2026, 11, 3, 17, 30, 0);
  const mockFetch = async (url, opts) => {
    if (String(url).startsWith("https://oauth2.googleapis.com/token")) {
      const body = opts.body;
      assert.equal(body.get("client_id"), "test-google-client-id");
      assert.equal(body.get("client_secret"), "test-google-client-secret");
      assert.ok(body.get("code_verifier"));
      return new Response(JSON.stringify({ access_token: "mock_google_access_token" }), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      });
    }
    if (String(url).startsWith("https://openidconnect.googleapis.com/v1/userinfo")) {
      return new Response(
        JSON.stringify({
          sub: "google-sub-12345",
          email: "googleuser@gmail.com",
          email_verified: true,
          name: "Real Name Hidden",
        }),
        { status: 200, headers: { "Content-Type": "application/json" } }
      );
    }
    throw new Error(`Unexpected fetch URL: ${url}`);
  };

  const { server } = createAppServer({
    storagePath: makeTempStorePath(),
    nowFn: () => now,
    allowPreview: true,
    encryptionSecret: "http-test-encryption-key-32-chars",
    sessionSecret: "http-test-session-secret-32-chars",
    googleClientId: "test-google-client-id",
    googleClientSecret: "test-google-client-secret",
    publicBaseUrl: "https://verdict.example.com",
    fetchImpl: mockFetch,
  });

  await new Promise((resolve) => server.listen(0, resolve));
  const { port } = server.address();
  const baseUrl = `http://127.0.0.1:${port}`;

  try {
    // 1. Start Google OAuth PKCE redirect
    const authInit = await fetch(`${baseUrl}/api/auth/google`, { redirect: "manual" });
    assert.equal(authInit.status, 302);
    const location = authInit.headers.get("location");
    const googleUrl = new URL(location);
    assert.equal(googleUrl.origin, "https://accounts.google.com");
    assert.equal(googleUrl.searchParams.get("code_challenge_method"), "S256");
    assert.equal(googleUrl.searchParams.get("redirect_uri"), "https://verdict.example.com/api/auth/google/callback");
    const oauthCookie = extractCookieByName(authInit, "verdict_google_oauth");
    assert.ok(oauthCookie);

    // 2. Reject mismatched CSRF state
    const badCallback = await fetch(
      `${baseUrl}/api/auth/google/callback?code=abc&state=wrong_state`,
      { redirect: "manual", headers: { Cookie: oauthCookie } }
    );
    assert.equal(badCallback.status, 302);
    assert.match(badCallback.headers.get("location"), /authError=invalid_oauth_state/);

    // 3. Complete valid Google OAuth callback
    const stateParam = googleUrl.searchParams.get("state");
    const goodCallback = await fetch(
      `${baseUrl}/api/auth/google/callback?code=valid_code&state=${encodeURIComponent(stateParam)}`,
      { redirect: "manual", headers: { Cookie: oauthCookie } }
    );
    assert.equal(goodCallback.status, 302);
    assert.equal(goodCallback.headers.get("location"), "/");
    const sessionCookie = extractCookieByName(goodCallback, "verdict_session");
    assert.ok(sessionCookie);

    // 4. Real Google name & email must never leak publicly; user gets anonymous nickname
    const state = await fetch(`${baseUrl}/api/state`, {
      headers: { Cookie: sessionCookie },
    }).then((r) => r.json());
    assert.equal(state.authenticated, true);
    assert.equal(state.googleSignInEnabled, true);
    assert.equal(state.viewer.authProvider, "google");
    assert.equal(JSON.stringify(state).includes("Real Name Hidden"), false);
    assert.equal(JSON.stringify(state).includes("googleuser@gmail.com"), false);

    // 5. Settings GET + POST
    const settings = await fetch(`${baseUrl}/api/settings`, {
      headers: { Cookie: sessionCookie },
    }).then((r) => r.json());
    assert.equal(settings.authProvider, "google");
    assert.equal(settings.maskedEmail, "go***@gmail.com");

    const updated = await fetch(`${baseUrl}/api/settings`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Cookie: sessionCookie },
      body: JSON.stringify({
        nickname: "MinimalV",
        avatarColor: "#2ec4b6",
        settings: { density: "compact", soundEnabled: true },
      }),
    }).then((r) => r.json());
    assert.equal(updated.nickname, "MinimalV");
    assert.equal(updated.avatarColor, "#2ec4b6");
    assert.equal(updated.settings.density, "compact");
    assert.equal(updated.settings.soundEnabled, true);

    // 6. Account deletion works & revokes session
    const delRes = await fetch(`${baseUrl}/api/account`, {
      method: "DELETE",
      headers: { Cookie: sessionCookie },
    });
    assert.equal(delRes.status, 200);

    const postDelState = await fetch(`${baseUrl}/api/state`, {
      headers: { Cookie: sessionCookie },
    }).then((r) => r.json());
    assert.equal(postDelState.authenticated, false);

    // 7. Minimal logo SVG serves cleanly
    const iconRes = await fetch(`${baseUrl}/icon.svg`);
    assert.equal(iconRes.status, 200);
    const svg = await iconRes.text();
    assert.match(svg, /<svg/);
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
});
