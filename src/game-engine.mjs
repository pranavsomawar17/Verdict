import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import {
  computeEmailBlindIndex,
  decryptText,
  deriveAesKey,
  encryptText,
  hashPassword,
  maskEmail,
  normalizeAndValidateEmail,
  verifyDeliverableEmail,
  verifyPassword,
} from "./crypto-auth.mjs";

export const WINDOW_START_HOUR = 17; // 5:00 PM
export const WINDOW_END_HOUR = 19;   // 7:00 PM

const ADJECTIVES = [
  "Neon", "Shadow", "Spicy", "Rogue", "Volt", "Blaze", "Echo", "Swift",
  "Frost", "Pixel", "Cosmic", "Turbo", "Wild", "Silent", "Crimson", "Solar",
];

const NOUNS = [
  "Falcon", "Tiger", "Panda", "Viper", "Wolf", "Lynx", "Owl", "Fox",
  "Hawk", "Cobra", "Raven", "Phoenix", "Badger", "Spark", "Maverick", "Nomad",
];

const AVATAR_COLORS = [
  "#ff5e3a", "#ff9f1c", "#2ec4b6", "#3a86ff", "#8338ec",
  "#ff006e", "#06d6a0", "#f77f00", "#4cc9f0", "#e63946",
];

export const DEFAULT_TOPICS = [
  {
    id: "topic-girls-vs-boys",
    title: "Girls vs Boys: Who actually has it harder in modern society?",
    category: "Gender & Society",
    description: "Career pressure, expectations, dating, mental health — bring your sharpest arguments.",
  },
  {
    id: "topic-india-vs-foreign",
    title: "India vs Foreign: Build at home or move abroad for a better life?",
    category: "Culture & Lifestyle",
    description: "Cost of living, tech opportunities, family ties, quality of life — where do you stand?",
  },
  {
    id: "topic-politics",
    title: "Politics: Should voting be mandatory and social media banned in elections?",
    category: "Politics",
    description: "Democracy, propaganda, youth engagement, accountability — keep it civil, keep it spicy.",
  },
  {
    id: "topic-ai-vs-humans",
    title: "AI vs Humans: Will AI elevate workers or replace most white-collar jobs?",
    category: "Tech & Future",
    description: "Productivity boom vs mass displacement — is regulation too slow or too strict?",
  },
  {
    id: "topic-love-vs-arranged",
    title: "Love vs Arranged Marriage: Which model actually works better long term?",
    category: "Relationships",
    description: "Compatibility, family values, independence, expectations in 2026.",
  },
  {
    id: "topic-wfh-vs-office",
    title: "WFH vs Office: Is remote work saving sanity or destroying mentorship?",
    category: "Work & Culture",
    description: "Freedom and focus vs spontaneous collaboration and career growth.",
  },
];

export function generateAnonymousNickname() {
  const adj = ADJECTIVES[crypto.randomInt(0, ADJECTIVES.length)];
  const noun = NOUNS[crypto.randomInt(0, NOUNS.length)];
  const num = crypto.randomInt(10, 99);
  return `${adj}${noun}${num}`;
}

export function pickAvatarColor(seed) {
  let hash = 0;
  for (let i = 0; i < seed.length; i += 1) {
    hash = (hash * 31 + seed.charCodeAt(i)) >>> 0;
  }
  return AVATAR_COLORS[hash % AVATAR_COLORS.length];
}

function getZonedDateParts(date, timeZone) {
  if (!timeZone) {
    return {
      dateKey: `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`,
      hour: date.getHours(),
      minute: date.getMinutes(),
      second: date.getSeconds(),
    };
  }

  const fmt = new Intl.DateTimeFormat("en-CA", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hour12: false,
  });
  const map = {};
  for (const part of fmt.formatToParts(date)) {
    if (part.type !== "literal") {
      map[part.type] = part.value;
    }
  }
  const hour = Number(map.hour) === 24 ? 0 : Number(map.hour);
  return {
    dateKey: `${map.year}-${map.month}-${map.day}`,
    hour,
    minute: Number(map.minute),
    second: Number(map.second),
  };
}

/**
 * Computes the current game phase and countdown target for Verdict.
 * Live chat runs strictly from 17:00:00 (5:00 PM) up to 19:00:00 (7:00 PM) in `timeZone`.
 * Remaining 22 hours are Topic Voting.
 */
export function getClockPhase(now = new Date(), overrideMode = null, timeZone = null) {
  const parts = getZonedDateParts(now, timeZone);
  const secOfDay = parts.hour * 3600 + parts.minute * 60 + parts.second;
  const startSec = WINDOW_START_HOUR * 3600;
  const endSec = WINDOW_END_HOUR * 3600;

  if (overrideMode === "live") {
    const remaining =
      secOfDay >= startSec && secOfDay < endSec ? endSec - secOfDay : 90 * 60;
    return {
      phase: "LIVE_CHAT",
      isChatOpen: true,
      isVotingOpen: false,
      mode: "preview-live",
      timeZone: timeZone || "local",
      sessionDate: parts.dateKey,
      nextTransitionAt: new Date(now.getTime() + remaining * 1000).toISOString(),
      secondsRemaining: remaining,
      windowLabel: "5:00 PM – 7:00 PM",
    };
  }

  if (overrideMode === "voting" || overrideMode === "post-mvp") {
    const remaining =
      secOfDay < startSec ? startSec - secOfDay : 24 * 3600 - secOfDay + startSec;
    return {
      phase: "VOTING",
      isChatOpen: false,
      isVotingOpen: true,
      mode: overrideMode === "post-mvp" ? "preview-post-mvp" : "preview-voting",
      timeZone: timeZone || "local",
      sessionDate: parts.dateKey,
      nextTransitionAt: new Date(now.getTime() + remaining * 1000).toISOString(),
      secondsRemaining: remaining,
      windowLabel: "5:00 PM – 7:00 PM",
    };
  }

  if (secOfDay >= startSec && secOfDay < endSec) {
    const remaining = endSec - secOfDay;
    return {
      phase: "LIVE_CHAT",
      isChatOpen: true,
      isVotingOpen: false,
      mode: "live-clock",
      timeZone: timeZone || "local",
      sessionDate: parts.dateKey,
      nextTransitionAt: new Date(now.getTime() + remaining * 1000).toISOString(),
      secondsRemaining: remaining,
      windowLabel: "5:00 PM – 7:00 PM",
    };
  }

  const remaining =
    secOfDay < startSec ? startSec - secOfDay : 24 * 3600 - secOfDay + startSec;
  return {
    phase: "VOTING",
    isChatOpen: false,
    isVotingOpen: true,
    mode: "live-clock",
    timeZone: timeZone || "local",
    sessionDate: parts.dateKey,
    nextTransitionAt: new Date(now.getTime() + remaining * 1000).toISOString(),
    secondsRemaining: remaining,
    windowLabel: "5:00 PM – 7:00 PM",
  };
}

export function sanitizeNickname(raw) {
  if (typeof raw !== "string") return "";
  return raw.replace(/[^a-zA-Z0-9_\- ]/g, "").trim().slice(0, 20);
}

export function createInitialStore() {
  return {
    users: {},
    emailIndex: {}, // emailHash -> userId
    oauthIndex: {}, // provider:providerId -> userId (for OAuth linking)
    topics: DEFAULT_TOPICS.map((t, index) => ({
      id: t.id,
      title: t.title,
      category: t.category,
      description: t.description,
      voterIds: [],
      createdAt: new Date(Date.now() - (DEFAULT_TOPICS.length - index) * 60_000).toISOString(),
      proposedByNickname: "VerdictHost",
    })),
    activeSession: null,
    hallOfFame: [],
  };
}

export class VerdictGameEngine {
  constructor({
    storagePath = null,
    nowFn = () => new Date(),
    allowPreview = process.env.ALLOW_TIME_PREVIEW === "true",
    encryptionSecret = process.env.APP_ENCRYPTION_KEY || "verdict-dev-only-key-32-chars-min",
    timeZone = process.env.ARENA_TIMEZONE || null,
    resolveMxFn = null,
  } = {}) {
    this.storagePath = storagePath;
    this.nowFn = nowFn;
    this.allowPreview = allowPreview;
    this.timeZone = timeZone || null;
    this.resolveMxFn = resolveMxFn;
    this.aesKey = deriveAesKey(encryptionSecret);
    this.previewMode = null;
    this.store = this.#loadStore();
    this.reconcilePhase();
  }

  #loadStore() {
    if (this.storagePath && fs.existsSync(this.storagePath)) {
      try {
        const raw = fs.readFileSync(this.storagePath, "utf8");
        const parsed = JSON.parse(raw);
        if (parsed && Array.isArray(parsed.topics) && typeof parsed.users === "object") {
          return {
            users: parsed.users || {},
            emailIndex: parsed.emailIndex || {},
            oauthIndex: parsed.oauthIndex || {},
            topics: (parsed.topics || []).map((t) => ({
              id: t.id,
              title: t.title,
              category: t.category,
              description: t.description,
              voterIds: Array.isArray(t.voterIds) ? t.voterIds : [],
              createdAt: t.createdAt,
              proposedByNickname: t.proposedByNickname || "VerdictHost",
            })),
            activeSession: parsed.activeSession || null,
            hallOfFame: parsed.hallOfFame || [],
          };
        }
      } catch {
        // Fall back to fresh store if unreadable
      }
    }
    return createInitialStore();
  }

  #saveStore() {
    if (!this.storagePath) return;
    fs.mkdirSync(path.dirname(this.storagePath), { recursive: true });
    const tmpPath = `${this.storagePath}.tmp`;
    fs.writeFileSync(tmpPath, JSON.stringify(this.store, null, 2), "utf8");
    fs.renameSync(tmpPath, this.storagePath);
  }

  #readMessageText(msg) {
    if (msg.encryptedText) {
      return decryptText(msg.encryptedText, this.aesKey);
    }
    return msg.text || "";
  }

  setPreviewMode(mode) {
    if (!this.allowPreview) {
      throw Object.assign(new Error("Phase preview is disabled on this server."), { status: 403 });
    }
    const valid = [null, "live", "voting", "post-mvp"];
    if (!valid.includes(mode)) {
      throw Object.assign(new Error("Invalid preview mode."), { status: 400 });
    }
    this.previewMode = mode;
    if (mode === "post-mvp" || mode === "voting") {
      this.#finalizeCurrentSessionIfHasMessages();
      this.store.activeSession = null;
      this.#saveStore();
    }
    this.reconcilePhase();
    return this.getClockInfo();
  }

  getClockInfo() {
    return getClockPhase(this.nowFn(), this.previewMode, this.timeZone);
  }

  getTopicVoteCount(topic) {
    return Array.isArray(topic.voterIds) ? topic.voterIds.length : 0;
  }

  getRankedTopics() {
    return [...this.store.topics].sort((a, b) => {
      const diff = this.getTopicVoteCount(b) - this.getTopicVoteCount(a);
      if (diff !== 0) return diff;
      return new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime();
    });
  }

  reconcilePhase() {
    const clock = this.getClockInfo();
    const nowIso = this.nowFn().toISOString();

    if (clock.isChatOpen) {
      if (!this.store.activeSession || this.store.activeSession.dateKey !== clock.sessionDate) {
        if (this.store.activeSession) {
          this.#archiveSession(this.store.activeSession, nowIso);
        }
        const topTopic = this.getRankedTopics()[0] || DEFAULT_TOPICS[0];
        this.store.activeSession = {
          dateKey: clock.sessionDate,
          topicId: topTopic.id,
          topicTitle: topTopic.title,
          topicCategory: topTopic.category,
          topicDescription: topTopic.description,
          startedAt: nowIso,
          messages: [],
        };
        this.#saveStore();
      }
      return;
    }

    if (this.store.activeSession) {
      this.#archiveSession(this.store.activeSession, nowIso);
      this.store.activeSession = null;
      for (const topic of this.store.topics) {
        topic.voterIds = [];
      }
      this.#saveStore();
    }
  }

  #finalizeCurrentSessionIfHasMessages() {
    if (this.store.activeSession && this.store.activeSession.messages.length > 0) {
      this.#archiveSession(this.store.activeSession, this.nowFn().toISOString());
      this.store.activeSession = null;
      this.#saveStore();
    }
  }

  #archiveSession(session, closedAt) {
    if (!session || session.messages.length === 0) return;
    const mvp = this.#computeMvpInternal(session.messages);
    if (!mvp) return;

    if (!session.mvpAwarded && mvp.authorId && this.store.users[mvp.authorId]) {
      const winnerUser = this.store.users[mvp.authorId];
      winnerUser.mvpCount = (winnerUser.mvpCount || 0) + 1;
      session.mvpAwarded = true;
    }

    const existingIdx = this.store.hallOfFame.findIndex(
      (entry) => entry.dateKey === session.dateKey && entry.topicTitle === session.topicTitle
    );

    const record = {
      dateKey: session.dateKey,
      topicTitle: session.topicTitle,
      topicCategory: session.topicCategory,
      mvpNickname: mvp.nickname,
      mvpAvatarColor: mvp.avatarColor,
      winningStatement: mvp.statement,
      thumbsUp: mvp.thumbsUp,
      totalStatements: session.messages.length,
      closedAt,
    };

    if (existingIdx >= 0) {
      this.store.hallOfFame[existingIdx] = record;
    } else {
      this.store.hallOfFame.unshift(record);
      this.store.hallOfFame = this.store.hallOfFame.slice(0, 30);
    }
  }

  /**
   * Email-only registration (no phone number required).
   * Verifies real domain & DNS MX records before encrypting email at rest.
   */
  async registerWithEmail({ email, password, nickname = null }) {
    const normalizedEmail = await verifyDeliverableEmail(
      email,
      this.resolveMxFn ? { resolveMxFn: this.resolveMxFn } : {}
    );
    const emailHash = computeEmailBlindIndex(normalizedEmail, this.aesKey);

    if (this.store.emailIndex[emailHash]) {
      throw Object.assign(new Error("An account with this email already exists. Please log in."), {
        status: 409,
      });
    }

    const passwordHash = hashPassword(password);
    const id = crypto.randomUUID();
    const cleaned = sanitizeNickname(nickname);
    const finalNick = cleaned.length >= 2 ? cleaned : generateAnonymousNickname();

    const avatarColor = pickAvatarColor(id);
    this.store.users[id] = {
      id,
      emailHash,
      encryptedEmail: encryptText(normalizedEmail, this.aesKey),
      passwordHash,
      nickname: finalNick,
      avatarColor,
      mvpCount: 0,
      settings: {
        density: "comfortable",
        soundEnabled: false,
        showMvpCountInChat: true,
      },
      createdAt: this.nowFn().toISOString(),
    };
    this.store.emailIndex[emailHash] = id;
    this.#saveStore();

    return this.getPrivateViewer(id);
  }

  loginWithEmail({ email, password }) {
    const normalizedEmail = normalizeAndValidateEmail(email);
    const emailHash = computeEmailBlindIndex(normalizedEmail, this.aesKey);
    const userId = this.store.emailIndex[emailHash];
    const user = userId ? this.store.users[userId] : null;

    if (!user || !verifyPassword(password, user.passwordHash)) {
      throw Object.assign(new Error("Invalid email or password."), { status: 401 });
    }

    return this.getPrivateViewer(user.id);
  }

  /**
   * Real Google OAuth Sign-In / Registration.
   * Uses Google's verified `sub` + `email` strictly on the backend, encrypts email at rest,
   * and assigns an anonymous nickname so real Google names are never shown to others.
   */
  loginWithGoogle({ googleSub, email }) {
    if (!googleSub || typeof googleSub !== "string") {
      throw Object.assign(new Error("Missing verified Google account ID."), { status: 400 });
    }
    const normalizedEmail = normalizeAndValidateEmail(email);
    const emailHash = computeEmailBlindIndex(normalizedEmail, this.aesKey);
    const googleSubHash = computeEmailBlindIndex(`google:${googleSub}`, this.aesKey);

    if (this.store.oauthIndex[googleSubHash]) {
      const existingId = this.store.oauthIndex[googleSubHash];
      if (this.store.users[existingId]) {
        return this.getPrivateViewer(existingId);
      }
    }

    const existingEmailUserId = this.store.emailIndex[emailHash];
    if (existingEmailUserId && this.store.users[existingEmailUserId]) {
      const existingUser = this.store.users[existingEmailUserId];
      existingUser.googleLinked = true;
      this.store.oauthIndex[googleSubHash] = existingUser.id;
      this.#saveStore();
      return this.getPrivateViewer(existingUser.id);
    }

    const id = crypto.randomUUID();
    const avatarColor = pickAvatarColor(id);
    this.store.users[id] = {
      id,
      emailHash,
      encryptedEmail: encryptText(normalizedEmail, this.aesKey),
      passwordHash: null,
      googleLinked: true,
      authProvider: "google",
      nickname: generateAnonymousNickname(),
      avatarColor,
      mvpCount: 0,
      settings: {
        density: "comfortable",
        soundEnabled: false,
        showMvpCountInChat: true,
      },
      createdAt: this.nowFn().toISOString(),
    };
    this.store.emailIndex[emailHash] = id;
    this.store.oauthIndex[googleSubHash] = id;
    this.#saveStore();

    return this.getPrivateViewer(id);
  }

  getUserSettings(userId) {
    const user = this.getUserById(userId);
    if (!user) {
      throw Object.assign(new Error("Please sign in first."), { status: 401 });
    }

    let maskedEmail = "***";
    try {
      maskedEmail = maskEmail(decryptText(user.encryptedEmail, this.aesKey));
    } catch {
      maskedEmail = "***";
    }

    return {
      nickname: user.nickname,
      avatarColor: user.avatarColor,
      avatarColors: AVATAR_COLORS,
      maskedEmail,
      authProvider: user.googleLinked ? "google" : "email",
      googleLinked: Boolean(user.googleLinked),
      hasPassword: Boolean(user.passwordHash),
      mvpCount: user.mvpCount || 0,
      settings: {
        density: user.settings?.density === "compact" ? "compact" : "comfortable",
        soundEnabled: Boolean(user.settings?.soundEnabled),
        showMvpCountInChat: user.settings?.showMvpCountInChat !== false,
      },
      timeZone: this.timeZone || "local",
      createdAt: user.createdAt,
    };
  }

  updateSettings(userId, updates = {}) {
    const user = this.getUserById(userId);
    if (!user) {
      throw Object.assign(new Error("Please sign in first."), { status: 401 });
    }

    if (updates.nickname !== undefined) {
      const cleaned = sanitizeNickname(updates.nickname);
      if (cleaned.length < 2) {
        throw Object.assign(new Error("Nickname must be 2–20 letters, numbers, spaces, - or _."), {
          status: 400,
        });
      }
      user.nickname = cleaned;
    }

    if (updates.avatarColor !== undefined) {
      if (!AVATAR_COLORS.includes(updates.avatarColor)) {
        throw Object.assign(new Error("Invalid avatar color."), { status: 400 });
      }
      user.avatarColor = updates.avatarColor;
    }

    if (updates.settings && typeof updates.settings === "object") {
      user.settings = {
        density: updates.settings.density === "compact" ? "compact" : "comfortable",
        soundEnabled: Boolean(updates.settings.soundEnabled),
        showMvpCountInChat: updates.settings.showMvpCountInChat !== false,
      };
    }

    this.#saveStore();
    return this.getUserSettings(userId);
  }

  deleteAccount(userId) {
    const user = this.getUserById(userId);
    if (!user) {
      throw Object.assign(new Error("Please sign in first."), { status: 401 });
    }

    if (user.emailHash && this.store.emailIndex[user.emailHash] === userId) {
      delete this.store.emailIndex[user.emailHash];
    }
    for (const [k, v] of Object.entries(this.store.oauthIndex || {})) {
      if (v === userId) {
        delete this.store.oauthIndex[k];
      }
    }
    for (const topic of this.store.topics) {
      topic.voterIds = (topic.voterIds || []).filter((uid) => uid !== userId);
    }
    if (this.store.activeSession) {
      this.store.activeSession.messages = this.store.activeSession.messages.filter(
        (m) => m.authorId !== userId
      );
      for (const m of this.store.activeSession.messages) {
        m.upvoterIds = (m.upvoterIds || []).filter((uid) => uid !== userId);
      }
    }
    delete this.store.users[userId];
    this.#saveStore();
    return { deleted: true };
  }

  getUserById(userId) {
    if (!userId || !this.store.users[userId]) return null;
    return this.store.users[userId];
  }

  getPrivateViewer(userId) {
    const user = this.getUserById(userId);
    if (!user) return null;
    let maskedEmail = null;
    try {
      maskedEmail = maskEmail(decryptText(user.encryptedEmail, this.aesKey));
    } catch {
      maskedEmail = "***";
    }
    return {
      id: user.id,
      nickname: user.nickname,
      avatarColor: user.avatarColor,
      maskedEmail,
      authProvider: user.googleLinked ? "google" : "email",
      mvpCount: user.mvpCount || 0,
      settings: {
        density: user.settings?.density === "compact" ? "compact" : "comfortable",
        soundEnabled: Boolean(user.settings?.soundEnabled),
        showMvpCountInChat: user.settings?.showMvpCountInChat !== false,
      },
    };
  }

  updateNickname(userId, requestedNickname) {
    const user = this.getUserById(userId);
    if (!user) {
      throw Object.assign(new Error("Please sign in with your email first."), { status: 401 });
    }
    const cleaned = sanitizeNickname(requestedNickname);
    if (cleaned.length < 2) {
      throw Object.assign(new Error("Nickname must be 2–20 letters, numbers, spaces, - or _."), {
        status: 400,
      });
    }
    user.nickname = cleaned;
    this.#saveStore();
    return this.getPrivateViewer(user.id);
  }

  rerollNickname(userId) {
    const user = this.getUserById(userId);
    if (!user) {
      throw Object.assign(new Error("Please sign in with your email first."), { status: 401 });
    }
    user.nickname = generateAnonymousNickname();
    this.#saveStore();
    return this.getPrivateViewer(user.id);
  }

  #requireUser(userId) {
    const user = this.getUserById(userId);
    if (!user) {
      throw Object.assign(new Error("Please sign in with your email to participate."), {
        status: 401,
      });
    }
    return user;
  }

  voteForTopic(userId, topicId) {
    this.reconcilePhase();
    const clock = this.getClockInfo();
    if (!clock.isVotingOpen) {
      throw Object.assign(
        new Error("Topic voting is closed during the 5:00 PM – 7:00 PM live debate."),
        { status: 403 }
      );
    }

    const user = this.#requireUser(userId);
    const target = this.store.topics.find((t) => t.id === topicId);
    if (!target) {
      throw Object.assign(new Error("Topic not found."), { status: 404 });
    }

    const alreadyVoted = (target.voterIds || []).includes(user.id);
    for (const topic of this.store.topics) {
      topic.voterIds = (topic.voterIds || []).filter((uid) => uid !== user.id);
    }
    if (!alreadyVoted) {
      target.voterIds.push(user.id);
    }
    this.#saveStore();

    return {
      votedTopicId: alreadyVoted ? null : target.id,
      votes: this.getTopicVoteCount(target),
      voted: !alreadyVoted,
    };
  }

  proposeTopic(userId, { title, category = "Open Debate", description = "" }) {
    this.reconcilePhase();
    const clock = this.getClockInfo();
    if (!clock.isVotingOpen) {
      throw Object.assign(
        new Error("New topics can only be proposed during the topic voting window."),
        { status: 403 }
      );
    }

    const user = this.#requireUser(userId);
    const cleanTitle = String(title || "").trim().slice(0, 140);
    if (cleanTitle.length < 6) {
      throw Object.assign(new Error("Topic title must be at least 6 characters."), { status: 400 });
    }

    const cleanCategory = String(category || "Open Debate").trim().slice(0, 32) || "Open Debate";
    const cleanDesc = String(description || "").trim().slice(0, 200);

    const newTopic = {
      id: `topic-${crypto.randomUUID().slice(0, 8)}`,
      title: cleanTitle,
      category: cleanCategory,
      description: cleanDesc || "Community-submitted controversial debate topic.",
      voterIds: [],
      createdAt: this.nowFn().toISOString(),
      proposedByNickname: user.nickname,
    };

    for (const topic of this.store.topics) {
      topic.voterIds = (topic.voterIds || []).filter((uid) => uid !== user.id);
    }
    newTopic.voterIds.push(user.id);

    this.store.topics.push(newTopic);
    this.#saveStore();
    return newTopic;
  }

  postMessage(userId, text) {
    this.reconcilePhase();
    const clock = this.getClockInfo();
    if (!clock.isChatOpen || !this.store.activeSession) {
      throw Object.assign(
        new Error("Chat is locked! Live chat only opens from 5:00 PM to 7:00 PM."),
        { status: 403 }
      );
    }

    const user = this.#requireUser(userId);
    const cleanText = String(text || "").trim().slice(0, 500);
    if (!cleanText) {
      throw Object.assign(new Error("Statement cannot be empty."), { status: 400 });
    }

    const message = {
      id: `msg-${crypto.randomUUID().slice(0, 10)}`,
      authorId: user.id,
      nickname: user.nickname,
      avatarColor: user.avatarColor,
      encryptedText: encryptText(cleanText, this.aesKey),
      upvoterIds: [],
      createdAt: this.nowFn().toISOString(),
    };

    this.store.activeSession.messages.push(message);
    this.#saveStore();

    return {
      id: message.id,
      nickname: message.nickname,
      avatarColor: message.avatarColor,
      text: cleanText,
      thumbsUp: 0,
      isMine: true,
      createdAt: message.createdAt,
    };
  }

  toggleThumbsUp(userId, messageId) {
    this.reconcilePhase();
    const clock = this.getClockInfo();
    if (!clock.isChatOpen || !this.store.activeSession) {
      throw Object.assign(
        new Error("Thumbs-up voting is only active during the 5:00 PM – 7:00 PM chat window."),
        { status: 403 }
      );
    }

    const user = this.#requireUser(userId);
    const msg = this.store.activeSession.messages.find((m) => m.id === messageId);
    if (!msg) {
      throw Object.assign(new Error("Statement not found."), { status: 404 });
    }

    if (msg.authorId === user.id) {
      throw Object.assign(new Error("You cannot give a thumbs up to your own statement."), {
        status: 400,
      });
    }

    const alreadyVoted = msg.upvoterIds.includes(user.id);
    if (alreadyVoted) {
      msg.upvoterIds = msg.upvoterIds.filter((uid) => uid !== user.id);
    } else {
      msg.upvoterIds.push(user.id);
    }

    this.#saveStore();
    return {
      messageId: msg.id,
      thumbsUp: msg.upvoterIds.length,
      upvoted: !alreadyVoted,
    };
  }

  #computeMvpInternal(messages) {
    if (!messages || messages.length === 0) return null;

    const totalByUser = new Map();
    for (const m of messages) {
      totalByUser.set(m.authorId, (totalByUser.get(m.authorId) || 0) + m.upvoterIds.length);
    }

    const sorted = [...messages].sort((a, b) => {
      const voteDiff = b.upvoterIds.length - a.upvoterIds.length;
      if (voteDiff !== 0) return voteDiff;
      const totalDiff = (totalByUser.get(b.authorId) || 0) - (totalByUser.get(a.authorId) || 0);
      if (totalDiff !== 0) return totalDiff;
      return new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime();
    });

    const winner = sorted[0];
    return {
      authorId: winner.authorId,
      nickname: winner.nickname,
      avatarColor: winner.avatarColor,
      statement: this.#readMessageText(winner),
      messageId: winner.id,
      thumbsUp: winner.upvoterIds.length,
      totalAuthorThumbsUp: totalByUser.get(winner.authorId) || 0,
      createdAt: winner.createdAt,
    };
  }

  computeMvpForMessages(messages) {
    const internal = this.#computeMvpInternal(messages);
    if (!internal) return null;
    const { authorId: _omit, ...publicMvp } = internal;
    return publicMvp;
  }

  getPublicLeaderboard(messages) {
    const byNick = new Map();
    for (const msg of messages) {
      const text = this.#readMessageText(msg);
      const existing = byNick.get(msg.authorId) || {
        nickname: msg.nickname,
        avatarColor: msg.avatarColor,
        totalThumbsUp: 0,
        bestStatementThumbsUp: 0,
        bestStatement: text,
        statementsCount: 0,
      };
      existing.statementsCount += 1;
      existing.totalThumbsUp += msg.upvoterIds.length;
      if (msg.upvoterIds.length > existing.bestStatementThumbsUp) {
        existing.bestStatementThumbsUp = msg.upvoterIds.length;
        existing.bestStatement = text;
      }
      byNick.set(msg.authorId, existing);
    }

    return [...byNick.values()]
      .sort((a, b) => {
        if (b.bestStatementThumbsUp !== a.bestStatementThumbsUp) {
          return b.bestStatementThumbsUp - a.bestStatementThumbsUp;
        }
        return b.totalThumbsUp - a.totalThumbsUp;
      })
      .slice(0, 10);
  }

  /**
   * Returns a strictly sanitized public snapshot for a specific viewer.
   * Never exposes emails, password hashes, or other users' internal IDs—only nicknames.
   */
  getStateForViewer(viewerUserId = null) {
    this.reconcilePhase();
    const clock = this.getClockInfo();
    const rankedTopics = this.getRankedTopics();

    const viewerInfo = this.getPrivateViewer(viewerUserId);
    const viewer = viewerInfo
      ? {
          nickname: viewerInfo.nickname,
          avatarColor: viewerInfo.avatarColor,
          maskedEmail: viewerInfo.maskedEmail,
          authProvider: viewerInfo.authProvider,
          mvpCount: viewerInfo.mvpCount,
          settings: viewerInfo.settings,
          avatarColors: AVATAR_COLORS,
        }
      : null;

    const userVotedTopicId = viewerUserId && clock.isVotingOpen
      ? rankedTopics.find((t) => (t.voterIds || []).includes(viewerUserId))?.id || null
      : null;

    const topics = clock.isVotingOpen
      ? rankedTopics.map((t) => ({
          id: t.id,
          title: t.title,
          category: t.category,
          description: t.description,
          votes: this.getTopicVoteCount(t),
          proposedByNickname: t.proposedByNickname,
          hasVoted: viewerUserId ? (t.voterIds || []).includes(viewerUserId) : false,
        }))
      : [];

    const session = this.store.activeSession;
    const messages = session
      ? session.messages.map((m) => {
          const author = this.store.users[m.authorId];
          const showMvp = author && author.settings?.showMvpCountInChat !== false;
          const mvpTotal = author?.mvpCount || 0;
          return {
            id: m.id,
            nickname: m.nickname,
            avatarColor: m.avatarColor,
            authorMvpCount: showMvp && mvpTotal > 0 ? mvpTotal : null,
            text: this.#readMessageText(m),
            thumbsUp: m.upvoterIds.length,
            hasUpvoted: viewerUserId ? m.upvoterIds.includes(viewerUserId) : false,
            isMine: viewerUserId ? m.authorId === viewerUserId : false,
            createdAt: m.createdAt,
          };
        })
      : [];

    const liveMvp = session ? this.computeMvpForMessages(session.messages) : null;
    const leaderboard = session ? this.getPublicLeaderboard(session.messages) : [];

    return {
      appName: "Verdict",
      clock,
      allowPreview: this.allowPreview,
      previewMode: this.previewMode,
      authenticated: Boolean(viewer),
      viewer,
      userVotedTopicId,
      totalTopicVotes: topics.reduce((sum, t) => sum + t.votes, 0),
      leadingTopic: topics[0] || null,
      topics,
      activeSession: session
        ? {
            dateKey: session.dateKey,
            topicId: session.topicId,
            topicTitle: session.topicTitle,
            topicCategory: session.topicCategory,
            topicDescription: session.topicDescription,
            startedAt: session.startedAt,
            messageCount: messages.length,
          }
        : null,
      messages,
      liveMvp,
      leaderboard,
      latestMvpOfTheDay: this.store.hallOfFame[0] || null,
      hallOfFame: this.store.hallOfFame,
    };
  }
}
