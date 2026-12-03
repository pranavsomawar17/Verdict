import "dotenv/config";
import http from "node:http";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { signSessionToken, verifySessionToken } from "./src/crypto-auth.mjs";
import { VerdictGameEngine } from "./src/game-engine.mjs";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const PUBLIC_DIR = path.join(__dirname, "public");
const SESSION_COOKIE_NAME = "verdict_session";

const MIME_TYPES = {
  ".html": "text/html; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".js": "application/javascript; charset=utf-8",
  ".mjs": "application/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".webmanifest": "application/manifest+json; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
};

function applySecurityHeaders(res, isHttps = false) {
  res.setHeader("X-Content-Type-Options", "nosniff");
  res.setHeader("X-Frame-Options", "DENY");
  res.setHeader("Referrer-Policy", "no-referrer");
  res.setHeader(
    "Content-Security-Policy",
    "default-src 'self'; style-src 'self' 'unsafe-inline'; script-src 'self'; img-src 'self' data:; connect-src 'self'"
  );
  if (isHttps) {
    res.setHeader("Strict-Transport-Security", "max-age=31536000; includeSubDomains");
  }
}

function sendJson(res, status, payload, extraHeaders = {}) {
  const body = JSON.stringify(payload);
  res.writeHead(status, {
    "Content-Type": "application/json; charset=utf-8",
    "Cache-Control": "no-store",
    ...extraHeaders,
  });
  res.end(body);
}

function parseCookies(cookieHeader) {
  const map = {};
  if (!cookieHeader) return map;
  for (const part of String(cookieHeader).split(";")) {
    const eq = part.indexOf("=");
    if (eq > 0) {
      const k = part.slice(0, eq).trim();
      const v = part.slice(eq + 1).trim();
      map[k] = decodeURIComponent(v);
    }
  }
  return map;
}

function readJsonBody(req, maxBytes = 64 * 1024) {
  return new Promise((resolve, reject) => {
    let total = 0;
    const chunks = [];
    req.on("data", (chunk) => {
      total += chunk.length;
      if (total > maxBytes) {
        reject(Object.assign(new Error("Request body too large."), { status: 413 }));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on("end", () => {
      const raw = Buffer.concat(chunks).toString("utf8").trim();
      if (!raw) {
        resolve({});
        return;
      }
      try {
        resolve(JSON.parse(raw));
      } catch {
        reject(Object.assign(new Error("Invalid JSON body."), { status: 400 }));
      }
    });
    req.on("error", reject);
  });
}

function serveStaticFile(reqPath, res) {
  const safePath = reqPath === "/" ? "/index.html" : reqPath;
  const resolved = path.resolve(PUBLIC_DIR, `.${safePath}`);
  if (!resolved.startsWith(PUBLIC_DIR + path.sep) && resolved !== PUBLIC_DIR) {
    sendJson(res, 403, { error: "Forbidden" });
    return;
  }

  fs.readFile(resolved, (err, content) => {
    if (err) {
      if (err.code === "ENOENT") {
        sendJson(res, 404, { error: "Not found" });
      } else {
        sendJson(res, 500, { error: "Failed to read asset" });
      }
      return;
    }
    const ext = path.extname(resolved).toLowerCase();
    res.writeHead(200, {
      "Content-Type": MIME_TYPES[ext] || "application/octet-stream",
      "Cache-Control": "no-store",
    });
    res.end(content);
  });
}

function createAuthRateLimiter({ maxAttempts = 25, windowMs = 10 * 60 * 1000 } = {}) {
  const buckets = new Map();
  return function checkLimit(ip) {
    const now = Date.now();
    const record = buckets.get(ip);
    if (!record || record.resetAt <= now) {
      buckets.set(ip, { count: 1, resetAt: now + windowMs });
      return;
    }
    record.count += 1;
    if (record.count > maxAttempts) {
      throw Object.assign(
        new Error("Too many login attempts. Please wait a few minutes and try again."),
        { status: 429 }
      );
    }
  };
}

export function createAppServer({
  storagePath = path.join(__dirname, "data", "verdict-store.json"),
  nowFn = () => new Date(),
  allowPreview = process.env.ALLOW_TIME_PREVIEW !== "false",
  encryptionSecret = process.env.APP_ENCRYPTION_KEY || "verdict-dev-only-key-32-chars-min",
  sessionSecret = process.env.APP_SESSION_SECRET || "verdict-dev-session-secret-32-min",
  timeZone = process.env.ARENA_TIMEZONE || null,
} = {}) {
  if (process.env.NODE_ENV === "production") {
    if (!process.env.APP_ENCRYPTION_KEY || !process.env.APP_SESSION_SECRET) {
      throw new Error("APP_ENCRYPTION_KEY and APP_SESSION_SECRET must be set in production.");
    }
  }

  const engine = new VerdictGameEngine({
    storagePath,
    nowFn,
    allowPreview,
    encryptionSecret,
    timeZone,
  });
  const sseClients = new Set(); // { res, userId }
  const checkAuthLimit = createAuthRateLimiter();

  function getAuthenticatedUserId(req) {
    const authHeader = req.headers.authorization;
    let token = null;
    if (authHeader && authHeader.startsWith("Bearer ")) {
      token = authHeader.slice(7).trim();
    } else {
      const cookies = parseCookies(req.headers.cookie);
      token = cookies[SESSION_COOKIE_NAME] || null;
    }
    const decoded = verifySessionToken(token, sessionSecret);
    if (!decoded) return null;
    return engine.getUserById(decoded.sub) ? decoded.sub : null;
  }

  function makeSessionCookieHeader(token, isHttps, maxAgeSeconds = 7 * 24 * 3600) {
    const parts = [
      `${SESSION_COOKIE_NAME}=${encodeURIComponent(token)}`,
      "Path=/",
      "HttpOnly",
      "SameSite=Lax",
      `Max-Age=${maxAgeSeconds}`,
    ];
    if (isHttps) {
      parts.push("Secure");
    }
    return parts.join("; ");
  }

  function broadcastState() {
    for (const client of sseClients) {
      try {
        const snapshot = engine.getStateForViewer(client.userId);
        client.res.write(`event: state\ndata: ${JSON.stringify(snapshot)}\n\n`);
      } catch {
        sseClients.delete(client);
      }
    }
  }

  let lastKnownPhase = engine.getClockInfo().phase;
  const phaseWatcher = setInterval(() => {
    const prev = lastKnownPhase;
    engine.reconcilePhase();
    const current = engine.getClockInfo().phase;
    if (current !== prev) {
      lastKnownPhase = current;
      broadcastState();
    }
  }, 1000);
  phaseWatcher.unref();

  const server = http.createServer(async (req, res) => {
    const isHttps = req.headers["x-forwarded-proto"] === "https";
    applySecurityHeaders(res, isHttps);

    const url = new URL(req.url || "/", `http://${req.headers.host || "localhost"}`);
    const pathname = url.pathname;
    const userId = getAuthenticatedUserId(req);
    const clientIp = String(req.headers["x-forwarded-for"] || req.socket.remoteAddress || "unknown")
      .split(",")[0]
      .trim();

    try {
      if (req.method === "GET" && pathname === "/api/health") {
        sendJson(res, 200, {
          ok: true,
          app: "Verdict",
          phase: engine.getClockInfo().phase,
          window: "17:00-19:00",
        });
        return;
      }

      if (req.method === "GET" && pathname === "/api/ai/status") {
        sendJson(res, 200, {
          configured: Boolean(process.env.EXPLABS_API_KEY),
          provider: "Experiential Labs",
          model: process.env.EXPLABS_MODEL || "ergo-1.0",
          paidRequestsEnabled: false,
        });
        return;
      }

      if (req.method === "GET" && pathname === "/api/state") {
        sendJson(res, 200, engine.getStateForViewer(userId));
        return;
      }

      if (req.method === "GET" && pathname === "/api/stream") {
        res.writeHead(200, {
          "Content-Type": "text/event-stream",
          "Cache-Control": "no-cache, no-transform",
          Connection: "keep-alive",
        });

        const clientEntry = { res, userId };
        sseClients.add(clientEntry);

        const initial = engine.getStateForViewer(clientEntry.userId);
        res.write(`event: state\ndata: ${JSON.stringify(initial)}\n\n`);

        const heartbeat = setInterval(() => {
          res.write(": ping\n\n");
        }, 20_000);
        heartbeat.unref();

        req.on("close", () => {
          clearInterval(heartbeat);
          sseClients.delete(clientEntry);
        });
        return;
      }

      if (req.method === "POST" && pathname === "/api/auth/register") {
        checkAuthLimit(clientIp);
        const body = await readJsonBody(req);
        if (body.phone || body.phoneNumber) {
          sendJson(res, 400, { error: "Phone numbers are not accepted. Use email ID only." });
          return;
        }
        const viewer = engine.registerWithEmail({
          email: body.email,
          password: body.password,
          nickname: body.nickname ?? null,
        });
        const token = signSessionToken(viewer.id, sessionSecret);
        broadcastState();
        sendJson(
          res,
          201,
          {
            viewer: {
              nickname: viewer.nickname,
              avatarColor: viewer.avatarColor,
              maskedEmail: viewer.maskedEmail,
            },
          },
          { "Set-Cookie": makeSessionCookieHeader(token, isHttps) }
        );
        return;
      }

      if (req.method === "POST" && pathname === "/api/auth/login") {
        checkAuthLimit(clientIp);
        const body = await readJsonBody(req);
        const viewer = engine.loginWithEmail({
          email: body.email,
          password: body.password,
        });
        const token = signSessionToken(viewer.id, sessionSecret);
        broadcastState();
        sendJson(
          res,
          200,
          {
            viewer: {
              nickname: viewer.nickname,
              avatarColor: viewer.avatarColor,
              maskedEmail: viewer.maskedEmail,
            },
          },
          { "Set-Cookie": makeSessionCookieHeader(token, isHttps) }
        );
        return;
      }

      if (req.method === "POST" && pathname === "/api/auth/logout") {
        sendJson(
          res,
          200,
          { ok: true },
          { "Set-Cookie": makeSessionCookieHeader("", isHttps, 0) }
        );
        return;
      }

      if (req.method === "POST" && pathname === "/api/session/nickname") {
        const body = await readJsonBody(req);
        const viewer = engine.updateNickname(userId, body.nickname);
        broadcastState();
        sendJson(res, 200, {
          viewer: {
            nickname: viewer.nickname,
            avatarColor: viewer.avatarColor,
            maskedEmail: viewer.maskedEmail,
          },
        });
        return;
      }

      if (req.method === "POST" && pathname === "/api/session/reroll") {
        const viewer = engine.rerollNickname(userId);
        broadcastState();
        sendJson(res, 200, {
          viewer: {
            nickname: viewer.nickname,
            avatarColor: viewer.avatarColor,
            maskedEmail: viewer.maskedEmail,
          },
        });
        return;
      }

      if (req.method === "POST" && pathname === "/api/topics/vote") {
        const body = await readJsonBody(req);
        const result = engine.voteForTopic(userId, body.topicId);
        broadcastState();
        sendJson(res, 200, result);
        return;
      }

      if (req.method === "POST" && pathname === "/api/topics/propose") {
        const body = await readJsonBody(req);
        const topic = engine.proposeTopic(userId, {
          title: body.title,
          category: body.category,
          description: body.description,
        });
        broadcastState();
        sendJson(res, 201, {
          id: topic.id,
          title: topic.title,
          category: topic.category,
          description: topic.description,
          votes: engine.getTopicVoteCount(topic),
          proposedByNickname: topic.proposedByNickname,
        });
        return;
      }

      if (req.method === "POST" && pathname === "/api/messages") {
        const body = await readJsonBody(req);
        const msg = engine.postMessage(userId, body.text);
        broadcastState();
        sendJson(res, 201, msg);
        return;
      }

      const thumbsMatch = pathname.match(/^\/api\/messages\/([^/]+)\/thumbs-up$/);
      if (req.method === "POST" && thumbsMatch) {
        const result = engine.toggleThumbsUp(userId, decodeURIComponent(thumbsMatch[1]));
        broadcastState();
        sendJson(res, 200, result);
        return;
      }

      if (req.method === "POST" && pathname === "/api/preview") {
        const body = await readJsonBody(req);
        const clock = engine.setPreviewMode(body.mode ?? null);
        lastKnownPhase = clock.phase;
        broadcastState();
        sendJson(res, 200, { clock });
        return;
      }

      if (req.method === "GET") {
        serveStaticFile(pathname, res);
        return;
      }

      sendJson(res, 404, { error: "Endpoint not found." });
    } catch (err) {
      const status = err.status || 500;
      sendJson(res, status, { error: err.message || "Internal server error" });
    }
  });

  server.on("close", () => {
    clearInterval(phaseWatcher);
    for (const client of sseClients) {
      client.res.end();
    }
    sseClients.clear();
  });

  return { server, engine };
}

if (process.argv[1] && path.resolve(process.argv[1]) === __filename) {
  const port = Number(process.env.PORT || 3000);
  const { server } = createAppServer();
  server.listen(port, () => {
    console.log(`Verdict server running on http://localhost:${port}`);
  });
}
