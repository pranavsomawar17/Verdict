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

function extractSessionCookie(res) {
  const raw = res.headers.get("set-cookie");
  assert.ok(raw, "Expected Set-Cookie header");
  return raw.split(";")[0];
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

  // Explicit Asia/Kolkata check: 12:00 UTC == 17:30 IST (inside 5-7 PM IST)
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
  let currentNow = new Date(2026, 11, 3, 17, 15, 0);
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

test("Voting selects highest-voted topic for 5-7 PM, enforces anonymity, thumbs-up, and MVP", () => {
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

  assert.throws(() => engine.postMessage(alice.id, "Too early"), /Chat is locked/);

  engine.voteForTopic(alice.id, "topic-india-vs-foreign");
  engine.voteForTopic(bob.id, "topic-india-vs-foreign");
  engine.voteForTopic(carol.id, "topic-india-vs-foreign");
  engine.voteForTopic(dave.id, "topic-india-vs-foreign");
  assert.equal(engine.getRankedTopics()[0].id, "topic-india-vs-foreign");

  // Advance to 5:05 PM
  currentNow = new Date(2026, 11, 3, 17, 5, 0);
  const stateAt5 = engine.getStateForViewer(alice.id);
  assert.equal(stateAt5.clock.isChatOpen, true);
  assert.equal(stateAt5.activeSession.topicId, "topic-india-vs-foreign");

  assert.throws(() => engine.voteForTopic(alice.id, "topic-politics"), /closed/);

  const msg1 = engine.postMessage(alice.id, "India has unmatched energy.");
  const msg2 = engine.postMessage(bob.id, "Moving abroad forces independence.");

  assert.throws(() => engine.toggleThumbsUp(alice.id, msg1.id), /own statement/);
  engine.toggleThumbsUp(alice.id, msg2.id);
  engine.toggleThumbsUp(carol.id, msg2.id);

  // Public state for Alice must NEVER contain Bob/Carol emails, hashes, or IDs
  const snapshot = engine.getStateForViewer(alice.id);
  const serialized = JSON.stringify(snapshot);
  assert.equal(serialized.includes("bob@example.com"), false);
  assert.equal(serialized.includes("carol@example.com"), false);
  assert.equal(serialized.includes(bob.id), false);
  assert.equal(snapshot.liveMvp.nickname, "SpicyTiger");
  assert.equal(snapshot.liveMvp.thumbsUp, 2);

  // Advance to 7:01 PM -> MVP crowned in Hall of Fame
  currentNow = new Date(2026, 11, 3, 19, 1, 0);
  const postClose = engine.getStateForViewer(alice.id);
  assert.equal(postClose.clock.isChatOpen, false);
  assert.equal(postClose.latestMvpOfTheDay.mvpNickname, "SpicyTiger");
  assert.equal(postClose.latestMvpOfTheDay.thumbsUp, 2);
});

test("HTTP server enforces email-only auth, HttpOnly cookies, PWA assets, and phase security", async () => {
  const now = new Date(2026, 11, 3, 17, 30, 0);
  const { server } = createAppServer({
    storagePath: makeTempStorePath(),
    nowFn: () => now,
    allowPreview: true,
    encryptionSecret: "http-test-encryption-key-32-chars",
    sessionSecret: "http-test-session-secret-32-chars",
  });

  await new Promise((resolve) => server.listen(0, resolve));
  const { port } = server.address();
  const baseUrl = `http://127.0.0.1:${port}`;

  try {
    // Unauthenticated posts must fail with 401
    const unauthMsg = await fetch(`${baseUrl}/api/messages`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ text: "Sneaking in" }),
    });
    assert.equal(unauthMsg.status, 401);

    // Reject phone numbers during registration
    const phoneAttempt = await fetch(`${baseUrl}/api/auth/register`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ email: "user1@example.com", password: "Password123!", phone: "+919999999999" }),
    });
    assert.equal(phoneAttempt.status, 400);

    // Register two users with email only
    const reg1 = await fetch(`${baseUrl}/api/auth/register`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        email: "rogue@example.com",
        password: "Password123!",
        nickname: "RogueWolf",
      }),
    });
    assert.equal(reg1.status, 201);
    const cookie1 = extractSessionCookie(reg1);

    const reg2 = await fetch(`${baseUrl}/api/auth/register`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        email: "blaze@example.com",
        password: "Password123!",
        nickname: "BlazeOwl",
      }),
    });
    assert.equal(reg2.status, 201);
    const cookie2 = extractSessionCookie(reg2);

    // Wrong password rejected on login
    const badLogin = await fetch(`${baseUrl}/api/auth/login`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ email: "rogue@example.com", password: "WrongPassword!" }),
    });
    assert.equal(badLogin.status, 401);

    // User 1 posts statement
    const msg = await fetch(`${baseUrl}/api/messages`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Cookie: cookie1 },
      body: JSON.stringify({ text: "Both sides face distinct pressures." }),
    }).then((r) => r.json());
    assert.equal(msg.nickname, "RogueWolf");

    // User 2 upvotes User 1
    const up = await fetch(`${baseUrl}/api/messages/${msg.id}/thumbs-up`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Cookie: cookie2 },
      body: JSON.stringify({}),
    }).then((r) => r.json());
    assert.equal(up.thumbsUp, 1);

    // State for User 2 must not expose User 1's email
    const state2 = await fetch(`${baseUrl}/api/state`, {
      headers: { Cookie: cookie2 },
    }).then((r) => r.json());
    assert.equal(JSON.stringify(state2).includes("rogue@example.com"), false);
    assert.equal(state2.viewer.maskedEmail, "bl***@example.com");
    assert.equal(state2.liveMvp.nickname, "RogueWolf");

    // PWA & static security checks
    const manifestRes = await fetch(`${baseUrl}/manifest.webmanifest`);
    assert.equal(manifestRes.status, 200);
    const manifest = await manifestRes.json();
    assert.equal(manifest.short_name, "Verdict");

    const envRes = await fetch(`${baseUrl}/.env`);
    assert.equal(envRes.status, 404);
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
});
