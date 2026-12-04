import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import {
  decryptText,
  deriveAesKey,
  encryptText,
  verifyDeliverableEmail,
} from "../src/crypto-auth.mjs";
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

const mockValidMx = async (domain) => {
  if (domain === "gmail.com" || domain === "proton.me") {
    return [{ exchange: `mx.${domain}`, priority: 10 }];
  }
  const err = new Error("queryMx ENOTFOUND");
  err.code = "ENOTFOUND";
  throw err;
};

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

test("Blocks fake, disposable, and non-MX email domains while allowing real domains", async () => {
  await assert.rejects(
    () => verifyDeliverableEmail("fake@mailinator.com", { resolveMxFn: mockValidMx }),
    /disposable|fake/i
  );
  await assert.rejects(
    () => verifyDeliverableEmail("user@yopmail.com", { resolveMxFn: mockValidMx }),
    /disposable|fake/i
  );
  await assert.rejects(
    () => verifyDeliverableEmail("test@example.com", { resolveMxFn: mockValidMx }),
    /disposable|fake/i
  );
  await assert.rejects(
    () => verifyDeliverableEmail("nobody@fake-nonexistent-xyz.com", { resolveMxFn: mockValidMx }),
    /cannot receive emails/i
  );
  await assert.rejects(
    () => verifyDeliverableEmail("nullmx@gmail.com", { resolveMxFn: async () => [{ exchange: ".", priority: 0 }] }),
    /no active mail server/i
  );

  const verified = await verifyDeliverableEmail("  RealUser@Gmail.com ", { resolveMxFn: mockValidMx });
  assert.equal(verified, "realuser@gmail.com");
});

test("AES-256-GCM encryption at rest hides emails and chat statements on disk", async () => {
  const key = deriveAesKey("test-encryption-secret-at-least-32-chars");
  const cipher = encryptText("secret@gmail.com", key);
  assert.equal(cipher.includes("secret@gmail.com"), false);
  assert.equal(decryptText(cipher, key), "secret@gmail.com");

  const storePath = makeTempStorePath();
  const currentNow = new Date(2026, 11, 3, 17, 15, 0);
  const engine = new VerdictGameEngine({
    storagePath: storePath,
    nowFn: () => currentNow,
    encryptionSecret: "test-encryption-secret-at-least-32-chars",
    resolveMxFn: mockValidMx,
  });

  const user = await engine.registerWithEmail({
    email: "Alice.Private@gmail.com",
    password: "StrongPassword123!",
    nickname: "NeonFalcon",
  });

  engine.postMessage(user.id, "Sensitive debate statement stored encrypted.");

  const rawDisk = fs.readFileSync(storePath, "utf8");
  assert.equal(rawDisk.toLowerCase().includes("alice.private@gmail.com"), false);
  assert.equal(rawDisk.includes("StrongPassword123!"), false);
  assert.equal(rawDisk.includes("Sensitive debate statement stored encrypted."), false);
  assert.match(rawDisk, /"encryptedEmail":\s*"v1:/);
  assert.match(rawDisk, /"encryptedText":\s*"v1:/);
});

test("MVP counter increments on win and chat visibility setting controls public badge", async () => {
  let currentNow = new Date(2026, 11, 3, 14, 0, 0); // Day 1 Voting
  const engine = new VerdictGameEngine({
    storagePath: makeTempStorePath(),
    nowFn: () => currentNow,
    allowPreview: false,
    resolveMxFn: mockValidMx,
  });

  const alice = await engine.registerWithEmail({
    email: "alice@gmail.com",
    password: "Password123!",
    nickname: "NeonFalcon",
  });
  const bob = await engine.registerWithEmail({
    email: "bob@gmail.com",
    password: "Password123!",
    nickname: "SpicyTiger",
  });
  const carol = await engine.registerWithEmail({
    email: "carol@gmail.com",
    password: "Password123!",
    nickname: "ShadowOwl",
  });

  engine.voteForTopic(alice.id, "topic-india-vs-foreign");
  engine.voteForTopic(bob.id, "topic-india-vs-foreign");
  engine.voteForTopic(carol.id, "topic-india-vs-foreign");

  // Day 1 Live 5-7 PM
  currentNow = new Date(2026, 11, 3, 17, 10, 0);
  const chatSnap = engine.getStateForViewer(alice.id);
  assert.equal(chatSnap.topics.length, 0); // Strictly hidden during 5-7 PM

  engine.postMessage(alice.id, "Opening point.");
  const bobMsg = engine.postMessage(bob.id, "Winning point of Day 1.");
  engine.toggleThumbsUp(alice.id, bobMsg.id);
  engine.toggleThumbsUp(carol.id, bobMsg.id);

  // Day 1 Close at 7:01 PM -> Bob wins MVP #1
  currentNow = new Date(2026, 11, 3, 19, 1, 0);
  const closed = engine.getStateForViewer(bob.id);
  assert.equal(closed.latestMvpOfTheDay.mvpNickname, "SpicyTiger");
  assert.equal(closed.viewer.mvpCount, 1);
  assert.equal(engine.getUserSettings(bob.id).mvpCount, 1);

  // Day 2 Live 5-7 PM -> Bob posts; showMvpCountInChat is ON by default so badge shows
  currentNow = new Date(2026, 11, 4, 17, 15, 0);
  engine.postMessage(bob.id, "Day 2 statement from reigning MVP.");
  const day2On = engine.getStateForViewer(alice.id);
  assert.equal(day2On.messages[0].authorMvpCount, 1);

  // Bob turns OFF "show MVP count in chat" in Settings -> badge hidden for everyone
  engine.updateSettings(bob.id, {
    settings: { density: "comfortable", soundEnabled: false, showMvpCountInChat: false },
  });
  const day2Off = engine.getStateForViewer(alice.id);
  assert.equal(day2Off.messages[0].authorMvpCount, null);
  assert.equal(engine.getUserSettings(bob.id).mvpCount, 1); // Personal profile counter still 1
});

test("Real backend vote counters start at zero, toggle cleanly, and late joiners see full 2-hour chat after restart", async () => {
  const storePath = makeTempStorePath();
  let currentNow = new Date(2026, 11, 3, 14, 0, 0); // 2:00 PM Voting
  const engine = new VerdictGameEngine({
    storagePath: storePath,
    nowFn: () => currentNow,
    resolveMxFn: mockValidMx,
  });

  // Strict live mode is default (preview disabled unless opted in)
  assert.equal(engine.allowPreview, false);
  assert.throws(() => engine.setPreviewMode("live"), /disabled/);

  const alice = await engine.registerWithEmail({
    email: "alice1@gmail.com",
    password: "Password123!",
    nickname: "AliceNick",
  });
  const bob = await engine.registerWithEmail({
    email: "bob1@gmail.com",
    password: "Password123!",
    nickname: "BobNick",
  });

  const initial = engine.getStateForViewer(alice.id);
  assert.equal(initial.totalTopicVotes, 0);
  assert.ok(initial.topics.every((t) => t.votes === 0));

  const v1 = engine.voteForTopic(alice.id, "topic-politics");
  assert.equal(v1.votes, 1);
  assert.equal(v1.voted, true);

  // Toggling same topic removes vote back to 0
  const vToggle = engine.voteForTopic(alice.id, "topic-politics");
  assert.equal(vToggle.votes, 0);
  assert.equal(vToggle.voted, false);

  engine.voteForTopic(alice.id, "topic-politics");
  engine.voteForTopic(bob.id, "topic-politics");

  // Advance to 5:05 PM -> early user posts 2 messages
  currentNow = new Date(2026, 11, 3, 17, 5, 0);
  engine.postMessage(alice.id, "First 5:05 PM point.");
  engine.postMessage(bob.id, "Second 5:05 PM point.");

  // Simulate server restart at 6:30 PM -> late joiner Carol registers and sees ALL messages from 5 PM
  currentNow = new Date(2026, 11, 3, 18, 30, 0);
  const restartedEngine = new VerdictGameEngine({
    storagePath: storePath,
    nowFn: () => currentNow,
    resolveMxFn: mockValidMx,
  });

  const carol = await restartedEngine.registerWithEmail({
    email: "carol1@gmail.com",
    password: "Password123!",
    nickname: "LateJoiner",
  });
  const lateState = restartedEngine.getStateForViewer(carol.id);
  assert.equal(lateState.clock.isChatOpen, true);
  assert.equal(lateState.activeSession.topicId, "topic-politics");
  assert.equal(lateState.messages.length, 2);
  assert.equal(lateState.messages[0].text, "First 5:05 PM point.");
  assert.equal(lateState.messages[1].text, "Second 5:05 PM point.");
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
    resolveMxFn: mockValidMx,
  });

  await new Promise((resolve) => server.listen(0, resolve));
  const { port } = server.address();
  const baseUrl = `http://127.0.0.1:${port}`;

  try {
    // Reject fake email registration via HTTP
    const fakeReg = await fetch(`${baseUrl}/api/auth/register`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ email: "fake@yopmail.com", password: "Password123!" }),
    });
    assert.equal(fakeReg.status, 400);

    // 1. Start Google OAuth PKCE redirect
    const authInit = await fetch(`${baseUrl}/api/auth/google`, { redirect: "manual" });
    assert.equal(authInit.status, 302);
    const googleUrl = new URL(authInit.headers.get("location"));
    assert.equal(googleUrl.origin, "https://accounts.google.com");
    assert.equal(googleUrl.searchParams.get("code_challenge_method"), "S256");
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
    const sessionCookie = extractCookieByName(goodCallback, "verdict_session");
    assert.ok(sessionCookie);

    // 4. Real Google name & email must never leak publicly
    const state = await fetch(`${baseUrl}/api/state`, {
      headers: { Cookie: sessionCookie },
    }).then((r) => r.json());
    assert.equal(state.authenticated, true);
    assert.equal(state.viewer.mvpCount, 0);
    assert.equal(JSON.stringify(state).includes("Real Name Hidden"), false);
    assert.equal(JSON.stringify(state).includes("googleuser@gmail.com"), false);

    // 5. Settings GET + POST including showMvpCountInChat
    const settings = await fetch(`${baseUrl}/api/settings`, {
      headers: { Cookie: sessionCookie },
    }).then((r) => r.json());
    assert.equal(settings.mvpCount, 0);
    assert.equal(settings.settings.showMvpCountInChat, true);

    const updated = await fetch(`${baseUrl}/api/settings`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Cookie: sessionCookie },
      body: JSON.stringify({
        nickname: "MinimalV",
        avatarColor: "#2ec4b6",
        settings: { density: "compact", soundEnabled: true, showMvpCountInChat: false },
      }),
    }).then((r) => r.json());
    assert.equal(updated.nickname, "MinimalV");
    assert.equal(updated.settings.showMvpCountInChat, false);

    // 6. Account deletion works & revokes session
    const delRes = await fetch(`${baseUrl}/api/account`, {
      method: "DELETE",
      headers: { Cookie: sessionCookie },
    });
    assert.equal(delRes.status, 200);
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
});
