import crypto from "node:crypto";
import dns from "node:dns/promises";

const EMAIL_REGEX = /^[a-z0-9.!#$%&'*+/=?^_`{|}~-]+@[a-z0-9-]+(?:\.[a-z0-9-]+)+$/i;

const DISPOSABLE_OR_FAKE_DOMAINS = new Set([
  "example.com",
  "example.org",
  "example.net",
  "test.com",
  "fake.com",
  "invalid.com",
  "noemail.com",
  "asdf.com",
  "localhost",
  "mailinator.com",
  "yopmail.com",
  "yopmail.fr",
  "yopmail.net",
  "guerrillamail.com",
  "guerrillamail.info",
  "guerrillamail.net",
  "guerrillamail.org",
  "sharklasers.com",
  "tempmail.com",
  "temp-mail.org",
  "temp-mail.io",
  "10minutemail.com",
  "10minutemail.net",
  "throwawaymail.com",
  "fakeinbox.com",
  "trashmail.com",
  "getnada.com",
  "dispostable.com",
  "maildrop.cc",
  "mintemail.com",
  "mohmal.com",
  "emailondeck.com",
  "burnermail.io",
  "mailnesia.com",
  "spamgourmet.com",
  "mytemp.email",
  "tempr.email",
  "dropmail.me",
  "inboxbear.com",
]);

export function deriveAesKey(secret) {
  if (!secret || typeof secret !== "string" || secret.length < 16) {
    throw new Error("APP_ENCRYPTION_KEY must be at least 16 characters.");
  }
  return crypto.createHash("sha256").update(secret, "utf8").digest();
}

export function normalizeAndValidateEmail(rawEmail) {
  if (typeof rawEmail !== "string") {
    throw Object.assign(new Error("A valid email address is required."), { status: 400 });
  }
  const email = rawEmail.trim().toLowerCase();
  if (!email || email.length > 254 || !EMAIL_REGEX.test(email)) {
    throw Object.assign(
      new Error("Please enter a valid email address (no phone number required)."),
      { status: 400 }
    );
  }

  const [local, domain] = email.split("@");
  if (
    !local ||
    !domain ||
    local.length > 64 ||
    local.startsWith(".") ||
    local.endsWith(".") ||
    local.includes("..") ||
    domain.includes("..")
  ) {
    throw Object.assign(new Error("Please enter a valid email address."), { status: 400 });
  }

  const domainParts = domain.split(".");
  const tld = domainParts[domainParts.length - 1];
  if (!tld || tld.length < 2 || /^\d+$/.test(tld)) {
    throw Object.assign(new Error("Please use a real email domain."), { status: 400 });
  }

  if (DISPOSABLE_OR_FAKE_DOMAINS.has(domain)) {
    throw Object.assign(
      new Error("Fake or disposable temporary emails are not allowed. Use a real email address."),
      { status: 400 }
    );
  }

  return email;
}

/**
 * Verifies that the email passes syntax/disposable checks AND its domain has valid DNS MX records.
 */
export async function verifyDeliverableEmail(rawEmail, { resolveMxFn = dns.resolveMx } = {}) {
  const email = normalizeAndValidateEmail(rawEmail);
  const domain = email.split("@")[1];

  let mxRecords;
  try {
    mxRecords = await Promise.race([
      resolveMxFn(domain),
      new Promise((_, reject) =>
        setTimeout(() => reject(new Error("DNS_TIMEOUT")), 4000)
      ),
    ]);
  } catch {
    throw Object.assign(
      new Error("This email domain cannot receive emails. Please use a real email address."),
      { status: 400 }
    );
  }

  const hasValidExchange =
    Array.isArray(mxRecords) &&
    mxRecords.some((r) => r && typeof r.exchange === "string" && r.exchange.trim() !== "" && r.exchange.trim() !== ".");

  if (!hasValidExchange) {
    throw Object.assign(
      new Error("This email domain has no active mail server. Please use a real email address."),
      { status: 400 }
    );
  }

  return email;
}

export function maskEmail(email) {
  const [local, domain] = String(email).split("@");
  if (!local || !domain) return "***";
  const prefix = local.slice(0, Math.min(2, local.length));
  return `${prefix}***@${domain}`;
}

export function computeEmailBlindIndex(normalizedEmail, aesKey) {
  return crypto.createHmac("sha256", aesKey).update(normalizedEmail, "utf8").digest("hex");
}

export function encryptText(plaintext, aesKey) {
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv("aes-256-gcm", aesKey, iv);
  const encrypted = Buffer.concat([
    cipher.update(String(plaintext), "utf8"),
    cipher.final(),
  ]);
  const tag = cipher.getAuthTag();
  return `v1:${iv.toString("base64url")}:${tag.toString("base64url")}:${encrypted.toString("base64url")}`;
}

export function decryptText(payload, aesKey) {
  if (typeof payload !== "string" || !payload.startsWith("v1:")) {
    throw new Error("Unsupported encrypted payload format.");
  }
  const parts = payload.split(":");
  if (parts.length !== 4) {
    throw new Error("Malformed encrypted payload.");
  }
  const [, ivB64, tagB64, dataB64] = parts;
  const iv = Buffer.from(ivB64, "base64url");
  const tag = Buffer.from(tagB64, "base64url");
  const data = Buffer.from(dataB64, "base64url");

  const decipher = crypto.createDecipheriv("aes-256-gcm", aesKey, iv);
  decipher.setAuthTag(tag);
  const decrypted = Buffer.concat([decipher.update(data), decipher.final()]);
  return decrypted.toString("utf8");
}

export function hashPassword(password) {
  if (typeof password !== "string" || password.length < 8 || password.length > 128) {
    throw Object.assign(new Error("Password must be between 8 and 128 characters."), {
      status: 400,
    });
  }
  const salt = crypto.randomBytes(16);
  const N = 16384;
  const r = 8;
  const p = 1;
  const derived = crypto.scryptSync(password, salt, 64, { N, r, p });
  return `scrypt$${N}$${r}$${p}$${salt.toString("hex")}$${derived.toString("hex")}`;
}

export function verifyPassword(password, storedHash) {
  if (typeof password !== "string" || typeof storedHash !== "string") return false;
  const parts = storedHash.split("$");
  if (parts.length !== 6 || parts[0] !== "scrypt") return false;
  const N = Number(parts[1]);
  const r = Number(parts[2]);
  const p = Number(parts[3]);
  const salt = Buffer.from(parts[4], "hex");
  const expected = Buffer.from(parts[5], "hex");
  if (!N || !r || !p || salt.length === 0 || expected.length === 0) return false;

  const actual = crypto.scryptSync(password, salt, expected.length, { N, r, p });
  if (actual.length !== expected.length) return false;
  return crypto.timingSafeEqual(actual, expected);
}

export function signSessionToken(userId, sessionSecret, ttlSeconds = 7 * 24 * 3600) {
  if (!sessionSecret || sessionSecret.length < 16) {
    throw new Error("APP_SESSION_SECRET must be at least 16 characters.");
  }
  const nowSec = Math.floor(Date.now() / 1000);
  const payload = {
    sub: userId,
    iat: nowSec,
    exp: nowSec + ttlSeconds,
  };
  const payloadB64 = Buffer.from(JSON.stringify(payload), "utf8").toString("base64url");
  const sig = crypto
    .createHmac("sha256", sessionSecret)
    .update(payloadB64)
    .digest("base64url");
  return `${payloadB64}.${sig}`;
}

export function verifySessionToken(token, sessionSecret) {
  const decoded = verifySignedPayload(token, sessionSecret);
  if (!decoded || !decoded.sub) return null;
  return decoded;
}

export function signPayload(payloadObject, secret, ttlSeconds = 600) {
  if (!secret || secret.length < 16) {
    throw new Error("Signing secret must be at least 16 characters.");
  }
  const nowSec = Math.floor(Date.now() / 1000);
  const payload = {
    ...payloadObject,
    iat: nowSec,
    exp: nowSec + ttlSeconds,
  };
  const payloadB64 = Buffer.from(JSON.stringify(payload), "utf8").toString("base64url");
  const sig = crypto
    .createHmac("sha256", secret)
    .update(payloadB64)
    .digest("base64url");
  return `${payloadB64}.${sig}`;
}

export function verifySignedPayload(token, secret) {
  if (!token || typeof token !== "string" || !secret) return null;
  const dotIdx = token.indexOf(".");
  if (dotIdx <= 0) return null;
  const payloadB64 = token.slice(0, dotIdx);
  const sigB64 = token.slice(dotIdx + 1);
  if (!payloadB64 || !sigB64) return null;

  const expectedSig = crypto
    .createHmac("sha256", secret)
    .update(payloadB64)
    .digest();
  let providedSig;
  try {
    providedSig = Buffer.from(sigB64, "base64url");
  } catch {
    return null;
  }
  if (providedSig.length !== expectedSig.length) return null;
  if (!crypto.timingSafeEqual(providedSig, expectedSig)) return null;

  try {
    const decoded = JSON.parse(Buffer.from(payloadB64, "base64url").toString("utf8"));
    const nowSec = Math.floor(Date.now() / 1000);
    if (typeof decoded.exp !== "number" || decoded.exp <= nowSec) {
      return null;
    }
    return decoded;
  } catch {
    return null;
  }
}

export function generatePkcePair() {
  const codeVerifier = crypto.randomBytes(32).toString("base64url");
  const codeChallenge = crypto
    .createHash("sha256")
    .update(codeVerifier)
    .digest("base64url");
  const state = crypto.randomBytes(24).toString("base64url");
  return { codeVerifier, codeChallenge, state };
}

