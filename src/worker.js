
import { handleMediaRoutes, cleanupExpiredStories } from "./media.js";
import { handleUserRoutes } from "./users.js";

let firebaseCertsCache = { keys: null, expiresAt: 0 };
const schemaPromises = new WeakMap();

const FOUNDER_NAME = "2friend founder";
const DB_BATCH_CHUNK = 25;
const ONESIGNAL_CHUNK = 500;
const IST_OFFSET_MS = 330 * 60 * 1000;
const DAY_MS = 86400000;

export default {
  async scheduled(controller, env, ctx) {
    ctx.waitUntil(
      cleanupExpiredStories(env, ensureSchema).catch(err => console.error("Story cleanup:", err))
    );
  },

  async fetch(request, env, ctx) {
    const url = new URL(request.url);
    const path = url.pathname;
    const method = request.method;

    const cors = {
      "Access-Control-Allow-Origin": "*",
      "Access-Control-Allow-Methods": "GET, POST, PUT, DELETE, OPTIONS, HEAD",
      "Access-Control-Allow-Headers": "Content-Type, Authorization, Range, X-Cache-Control",
      "Access-Control-Expose-Headers": "Content-Length, Content-Range, Accept-Ranges, ETag, X-Cache"
    };

    if (method === "OPTIONS") {
      return new Response(null, { status: 204, headers: cors });
    }

    try {
      if (!env.DB) {
        return json({ ok: false, error: "D1 binding DB missing" }, 500, cors);
      }

      const auth = await verifyFirebaseAuthOptional(request, env);
      if (auth.error) {
        return json({ ok: false, error: auth.error }, auth.status || 401, cors);
      }

      const uid = auth.user?.uid || "";
      const hasFirebaseLogin = Boolean(uid);
      const actorName = normalizeDisplayName(
        auth.user?.name || auth.user?.email || FOUNDER_NAME
      ) || FOUNDER_NAME;

      await ensureSchema(env.DB);

      const requireUser = () => hasFirebaseLogin
        ? null
        : json({ ok: false, error: "Firebase login required" }, 401, cors);

      const getAdminList = () => String(env.ADMIN_UIDS || "")
        .split(",")
        .map(x => x.trim())
        .filter(Boolean);

      const isAdmin = () => hasFirebaseLogin && getAdminList().includes(uid);
      const requireAdmin = () => isAdmin()
        ? null
        : json({ ok: false, error: "Admin permission required" }, 403, cors);

      const body = async () => request.json().catch(() => ({}));

      if (path === "/" && method === "GET") {
        return json({
          ok: true,
          service: "2friend",
          version: "6.5-crashproof-schema-fix",
          max_video_duration_sec: 60,
          max_video_size_mb: 50,
          story_prefix: "stories/",
          story_ttl_hours: 24,
          unlimited_chat: true
        }, 200, cors);
      }

      if (path === "/api/config" && method === "GET") {
        return json({
          ok: true,
          service: "2friend",
          max_video_duration_sec: 60,
          max_video_size_mb: 50,
          supported_qualities: ["480p", "720p", "1080p", "auto"],
          story_ttl_hours: 24,
          ads_enabled_from_day_1: true,
          rewarded_ads_enabled: false,
          unlimited_chat: true
        }, 200, cors);
      }

      if (path === "/api/health" && method === "GET") {
        return json({
          ok: true,
          service: "2friend",
          database: "connected",
          r2_configured: Boolean(env.VIDEOS_BUCKET),
          firebase_auth_configured: Boolean(String(env.FIREBASE_PROJECT_ID || "").trim()),
          onesignal_configured: Boolean(String(env.ONESIGNAL_REST_API_KEY || "").trim()),
          admin_uids_configured: getAdminList().length > 0
        }, 200, cors);
      }

      const ctxData = {
        request, env, ctx, url, path, method, cors,
        uid, hasFirebaseLogin, actorName,
        requireUser, isAdmin, requireAdmin, body,
        helpers: {
          json, addCors, cleanText, clamp, normalizeDisplayName,
          resolveVerifiedUserName, encodeMediaPath, guessMediaExtension,
          splitUsageAcrossIstDays, getIndiaDayKey, formatChatMessage,
          parseReactionsMap, findUserReactionEmoji, summarizeReactions,
          createNotification, notifyAllUsersBroadcast, notifyAllUsersNewVideo,
          FOUNDER_NAME
        }
      };

      const mediaRes = await handleMediaRoutes(ctxData);
      if (mediaRes) return mediaRes;

      const userRes = await handleUserRoutes(ctxData);
      if (userRes) return userRes;

      return json({ ok: false, error: "Route not found", path }, 404, cors);
    } catch (e) {
      console.error("Worker request error:", e);
      return json({ ok: false, error: String(e && e.message ? e.message : e) }, 500, cors);
    }
  }
};

function encodeMediaPath(key = "") {
  return String(key).split("/").map(part => encodeURIComponent(part)).join("/");
}

async function resolveVerifiedUserName(db, uid, fallbackName) {
  const row = await db.prepare("SELECT display_name, username FROM users WHERE id=?1").bind(uid).first().catch(() => null);
  return normalizeDisplayName(row?.display_name || row?.username || fallbackName) || FOUNDER_NAME;
}

function splitUsageAcrossIstDays(startMs, endMs) {
  if (!Number.isFinite(startMs) || !Number.isFinite(endMs) || endMs <= startMs) return [];
  const out = [];
  let cursor = startMs;
  while (cursor < endMs) {
    const istCursor = cursor + IST_OFFSET_MS;
    const dayStartIst = Math.floor(istCursor / DAY_MS) * DAY_MS;
    const nextMidnightUtc = dayStartIst + DAY_MS - IST_OFFSET_MS;
    const sliceEnd = Math.min(endMs, nextMidnightUtc);
    const seconds = Math.max(0, Math.floor((sliceEnd - cursor) / 1000));
    if (seconds > 0) out.push({ dayKey: getIndiaDayKey(cursor), seconds });
    cursor = nextMidnightUtc;
  }
  return out;
}

function getIndiaDayKey(ms) {
  return new Date(ms + IST_OFFSET_MS).toISOString().slice(0, 10);
}

function formatChatMessage(m, currentUid) {
  const sName = normalizeDisplayName(m.sender_name);
  const rName = normalizeDisplayName(m.receiver_name);
  const isDeleted = Boolean(m.is_deleted);
  const map = isDeleted ? {} : parseReactionsMap(m.reactions_json);
  const summary = summarizeReactions(map, currentUid);
  return {
    id: m.id, sender_id: m.sender_id, sender_name: sName,
    receiver_id: m.receiver_id, receiver_name: rName,
    sender: sName, receiver: rName,
    text: isDeleted ? "" : String(m.text || ""),
    is_deleted: isDeleted, deleted_at: Number(m.deleted_at || 0) || null,
    reply_to: m.reply_to_id ? {
      id: m.reply_to_id, text: String(m.reply_to_text || ""),
      sender: normalizeDisplayName(m.reply_to_sender) || FOUNDER_NAME
    } : null,
    reactions: summary.reactions, userReaction: summary.userReaction,
    created_at: m.created_at, timestamp: m.created_at
  };
}

function parseReactionsMap(raw) {
  if (!raw) return {};
  try {
    const parsed = typeof raw === "string" ? JSON.parse(raw) : raw;
    if (!parsed || typeof parsed !== "object") return {};
    const out = {};
    for (const [emoji, users] of Object.entries(parsed)) {
      const k = cleanText(emoji, 16);
      if (!k || !Array.isArray(users)) continue;
      const cleanUsers = [...new Set(users.map(u => String(u || "").trim()).filter(Boolean))];
      if (cleanUsers.length > 0) out[k] = cleanUsers;
    }
    return out;
  } catch { return {}; }
}

function findUserReactionEmoji(map, uid) {
  for (const [emoji, users] of Object.entries(map)) {
    if (Array.isArray(users) && users.includes(uid)) return emoji;
  }
  return null;
}

function summarizeReactions(map, currentUid) {
  const reactions = [];
  let userReaction = null;
  for (const [emoji, users] of Object.entries(map)) {
    if (!Array.isArray(users) || users.length === 0) continue;
    const reactedByMe = users.includes(currentUid);
    if (reactedByMe) userReaction = emoji;
    reactions.push({ emoji, count: users.length, reactedByMe });
  }
  return { reactions, userReaction };
}

function normalizeDisplayName(v) {
  const s = String(v || "").replace(/\u0000/g, "").trim();
  if (!s) return "";
  if (["to friend founder", "2friend founder", "2friend", "2friend_founder", "@2friend_founder", "टू फ्रेंड फाउंडर"].includes(s.toLowerCase())) {
    return FOUNDER_NAME;
  }
  return s;
}

function cleanText(v, n = 1000) {
  return String(v ?? "").replace(/\u0000/g, "").trim().slice(0, n);
}

function clamp(v, min, max, def) {
  const n = Number(v);
  return Number.isFinite(n) ? Math.min(max, Math.max(min, Math.floor(n))) : def;
}

function guessMediaExtension(filename = "", mime = "") {
  const m = String(filename).toLowerCase().match(/\.(mp4|webm|mov|m4v|3gp|mkv|avi|jpg|jpeg|png|webp)$/);
  if (m) return m[1];
  if (mime.includes("jpeg")) return "jpg";
  if (mime.includes("png")) return "png";
  if (mime.includes("webp")) return "webp";
  if (mime.includes("webm")) return "webm";
  if (mime.includes("quicktime")) return "mov";
  if (mime.includes("3gpp")) return "3gp";
  return "mp4";
}

function addCors(headers, cors) {
  for (const [k, v] of Object.entries(cors)) headers.set(k, v);
}

function json(data, status = 200, cors = {}) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store", ...cors }
  });
}

async function ensureColumn(db, table, column, definition) {
  const info = await db.prepare(`PRAGMA table_info(${table})`).all();
  const exists = (info.results || []).some(col => String(col.name || "").toLowerCase() === column.toLowerCase());
  if (!exists) await db.prepare(`ALTER TABLE ${table} ADD COLUMN ${column} ${definition}`).run();
}

async function ensureSchema(db) {
  let pending = schemaPromises.get(db);
  if (!pending) {
    pending = (async () => {
      const tables = [
        `CREATE TABLE IF NOT EXISTS users(id TEXT PRIMARY KEY,username TEXT NOT NULL DEFAULT '',display_name TEXT NOT NULL DEFAULT '',bio TEXT DEFAULT '',avatar_url TEXT DEFAULT '',cover_url TEXT DEFAULT '',updated_at INTEGER NOT NULL DEFAULT 0)`,
        `CREATE TABLE IF NOT EXISTS videos(id TEXT PRIMARY KEY,user_id TEXT NOT NULL DEFAULT '',username TEXT NOT NULL DEFAULT '',display_name TEXT NOT NULL DEFAULT '',title TEXT DEFAULT '',caption TEXT DEFAULT '',r2_key TEXT DEFAULT '',video_url TEXT DEFAULT '',duration_sec INTEGER DEFAULT 0,resolution TEXT DEFAULT 'auto',likes_count INTEGER DEFAULT 0,views_count INTEGER DEFAULT 0,comments_count INTEGER DEFAULT 0,created_at INTEGER NOT NULL DEFAULT 0)`,
        `CREATE TABLE IF NOT EXISTS stories(id TEXT PRIMARY KEY,user_id TEXT NOT NULL DEFAULT '',username TEXT NOT NULL DEFAULT '',display_name TEXT NOT NULL DEFAULT '',caption TEXT DEFAULT '',r2_key TEXT NOT NULL DEFAULT '',media_url TEXT NOT NULL DEFAULT '',duration_sec INTEGER DEFAULT 0,resolution TEXT DEFAULT 'auto',created_at INTEGER NOT NULL DEFAULT 0,expires_at INTEGER NOT NULL DEFAULT 0)`,
        `CREATE TABLE IF NOT EXISTS comments(id TEXT PRIMARY KEY,video_id TEXT NOT NULL DEFAULT '',user_id TEXT NOT NULL DEFAULT '',display_name TEXT NOT NULL DEFAULT '',text TEXT NOT NULL DEFAULT '',created_at INTEGER NOT NULL DEFAULT 0)`,
        `CREATE TABLE IF NOT EXISTS presence(user_id TEXT PRIMARY KEY,display_name TEXT NOT NULL DEFAULT '',username TEXT NOT NULL DEFAULT '',avatar_url TEXT DEFAULT '',last_seen INTEGER NOT NULL DEFAULT 0)`,
        `CREATE TABLE IF NOT EXISTS messages(id TEXT PRIMARY KEY,sender_id TEXT NOT NULL DEFAULT '',sender_name TEXT NOT NULL DEFAULT '',receiver_id TEXT NOT NULL DEFAULT '',receiver_name TEXT NOT NULL DEFAULT '',text TEXT NOT NULL DEFAULT '',reply_to_id TEXT NOT NULL DEFAULT '',reply_to_text TEXT NOT NULL DEFAULT '',reply_to_sender TEXT NOT NULL DEFAULT '',reactions_json TEXT NOT NULL DEFAULT '{}',is_deleted INTEGER NOT NULL DEFAULT 0,deleted_at INTEGER NOT NULL DEFAULT 0,created_at INTEGER NOT NULL DEFAULT 0)`,
        `CREATE TABLE IF NOT EXISTS video_likes(video_id TEXT NOT NULL,user_id TEXT NOT NULL,created_at INTEGER NOT NULL DEFAULT 0,PRIMARY KEY(video_id,user_id))`,
        `CREATE TABLE IF NOT EXISTS notification_tokens(user_id TEXT PRIMARY KEY,subscription_id TEXT NOT NULL,updated_at INTEGER NOT NULL DEFAULT 0)`,
        `CREATE TABLE IF NOT EXISTS notifications(id TEXT PRIMARY KEY,recipient_id TEXT NOT NULL,type TEXT NOT NULL,video_id TEXT NOT NULL DEFAULT '',actor_id TEXT NOT NULL DEFAULT '',actor_name TEXT NOT NULL DEFAULT '',message TEXT NOT NULL DEFAULT '',created_at INTEGER NOT NULL DEFAULT 0,is_read INTEGER NOT NULL DEFAULT 0)`,
        `CREATE TABLE IF NOT EXISTS rewards(user_key TEXT PRIMARY KEY,id TEXT NOT NULL,user_name TEXT NOT NULL,amount INTEGER NOT NULL DEFAULT 20,approved INTEGER NOT NULL DEFAULT 0,paytm TEXT NOT NULL DEFAULT '',paid INTEGER NOT NULL DEFAULT 0,reward_count INTEGER NOT NULL DEFAULT 0,is_deleted INTEGER NOT NULL DEFAULT 0,updated_at INTEGER NOT NULL DEFAULT 0)`,
        `CREATE TABLE IF NOT EXISTS reward_events(id TEXT PRIMARY KEY,user_key TEXT NOT NULL,user_name TEXT NOT NULL,day_key TEXT NOT NULL,amount INTEGER NOT NULL DEFAULT 0,paid INTEGER NOT NULL DEFAULT 0,created_at INTEGER NOT NULL DEFAULT 0)`,
        `CREATE TABLE IF NOT EXISTS bookmarks(user_id TEXT NOT NULL,reel_id TEXT NOT NULL,created_at INTEGER NOT NULL DEFAULT 0,PRIMARY KEY(user_id,reel_id))`,
        `CREATE TABLE IF NOT EXISTS followers(follower_id TEXT NOT NULL,following_id TEXT NOT NULL,created_at INTEGER NOT NULL DEFAULT 0,PRIMARY KEY(follower_id,following_id))`,
        `CREATE TABLE IF NOT EXISTS reports(id TEXT PRIMARY KEY,reporter_id TEXT NOT NULL,target_type TEXT NOT NULL DEFAULT 'video',target_id TEXT NOT NULL,reason TEXT NOT NULL,created_at INTEGER NOT NULL DEFAULT 0)`,
        `CREATE TABLE IF NOT EXISTS daily_usage(user_id TEXT NOT NULL,day_key TEXT NOT NULL,display_name TEXT NOT NULL DEFAULT '',active_seconds INTEGER NOT NULL DEFAULT 0,updated_at INTEGER NOT NULL DEFAULT 0,PRIMARY KEY(user_id,day_key))`
      ];
      for (const query of tables) await db.prepare(query).run();

      const migrations = [
        ["rewards", "user_key", "TEXT NOT NULL DEFAULT ''"], ["rewards", "id", "TEXT NOT NULL DEFAULT ''"],
        ["rewards", "user_name", "TEXT NOT NULL DEFAULT ''"], ["rewards", "amount", "INTEGER NOT NULL DEFAULT 20"],
        ["rewards", "approved", "INTEGER NOT NULL DEFAULT 0"], ["rewards", "paytm", "TEXT NOT NULL DEFAULT ''"],
        ["rewards", "paid", "INTEGER NOT NULL DEFAULT 0"], ["rewards", "reward_count", "INTEGER NOT NULL DEFAULT 0"],
        ["rewards", "is_deleted", "INTEGER NOT NULL DEFAULT 0"], ["rewards", "updated_at", "INTEGER NOT NULL DEFAULT 0"],
        ["videos", "username", "TEXT NOT NULL DEFAULT ''"], ["videos", "display_name", "TEXT NOT NULL DEFAULT ''"],
        ["videos", "title", "TEXT DEFAULT ''"], ["videos", "caption", "TEXT DEFAULT ''"],
        ["videos", "r2_key", "TEXT DEFAULT ''"], ["videos", "video_url", "TEXT DEFAULT ''"],
        ["videos", "duration_sec", "INTEGER DEFAULT 0"], ["videos", "resolution", "TEXT DEFAULT 'auto'"],
        ["videos", "likes_count", "INTEGER DEFAULT 0"], ["videos", "views_count", "INTEGER DEFAULT 0"],
        ["videos", "comments_count", "INTEGER DEFAULT 0"], ["videos", "created_at", "INTEGER NOT NULL DEFAULT 0"],
        ["stories", "username", "TEXT NOT NULL DEFAULT ''"], ["stories", "display_name", "TEXT NOT NULL DEFAULT ''"],
        ["stories", "caption", "TEXT DEFAULT ''"], ["stories", "r2_key", "TEXT NOT NULL DEFAULT ''"],
        ["stories", "media_url", "TEXT NOT NULL DEFAULT ''"], ["stories", "duration_sec", "INTEGER DEFAULT 0"],
        ["stories", "resolution", "TEXT DEFAULT 'auto'"], ["stories", "created_at", "INTEGER NOT NULL DEFAULT 0"],
        ["stories", "expires_at", "INTEGER NOT NULL DEFAULT 0"]
      ];
      for (const [table, column, definition] of migrations) await ensureColumn(db, table, column, definition);

      const indexes = [
        "CREATE INDEX IF NOT EXISTS idx_videos_created ON videos(created_at)",
        "CREATE INDEX IF NOT EXISTS idx_videos_user_created ON videos(user_id,created_at)",
        "CREATE INDEX IF NOT EXISTS idx_stories_expires ON stories(expires_at,created_at)",
        "CREATE INDEX IF NOT EXISTS idx_notifications_recipient ON notifications(recipient_id,created_at)",
        "CREATE INDEX IF NOT EXISTS idx_comments_video ON comments(video_id,created_at)",
        "CREATE INDEX IF NOT EXISTS idx_messages_pair ON messages(sender_id,receiver_id,created_at)",
        "CREATE INDEX IF NOT EXISTS idx_daily_usage_day ON daily_usage(day_key,active_seconds)",
        "CREATE INDEX IF NOT EXISTS idx_reward_events_user ON reward_events(user_key,created_at)",
        "CREATE INDEX IF NOT EXISTS idx_reports_target ON reports(target_type,target_id,created_at)"
      ];
      for (const query of indexes) await db.prepare(query).run();
    })();
    schemaPromises.set(db, pending);
    pending.catch(() => schemaPromises.delete(db));
  }
  await pending;
}

async function verifyFirebaseAuthOptional(req, env) {
  const h = req.headers.get("Authorization") || "";
  const m = h.match(/^Bearer\s+(.+)$/i);
  const project = String(env.FIREBASE_PROJECT_ID || "").trim();
  if (!m) return { user: null };
  if (!project) return { error: "Firebase auth is not configured", status: 503 };
  const p = m[1].trim().split(".");
  if (p.length !== 3) return { error: "Malformed Firebase token", status: 401 };

  let head, payload;
  try {
    head = JSON.parse(base64UrlDecodeToString(p[0]));
    payload = JSON.parse(base64UrlDecodeToString(p[1]));
  } catch { return { error: "Invalid Firebase token encoding", status: 401 }; }

  const now = Math.floor(Date.now() / 1000);
  if (head.alg !== "RS256" || !head.kid || typeof payload.exp !== "number" || payload.exp <= now ||
      typeof payload.iat !== "number" || payload.iat > now + 60 || now - payload.iat > 3600 * 2 ||
      typeof payload.auth_time !== "number" || payload.auth_time > now + 60) {
    return { error: "Invalid or expired Firebase token", status: 401 };
  }

  const uid = String(payload.sub || "").trim();
  if (!uid || uid.length > 128 || payload.aud !== project ||
      payload.iss !== `https://securetoken.google.com/${project}` ||
      !await verifyRs256Jwt(p[0], p[1], p[2], head.kid)) {
    return { error: "Firebase token verification failed", status: 401 };
  }

  return { user: { uid, email: payload.email || "", name: payload.name || payload.email || uid } };
}

async function verifyRs256Jwt(h, p, s, kid) {
  const keys = await getGoogleFirebaseJwks();
  const jwk = keys.find(k => k.kid === kid && k.kty === "RSA");
  if (!jwk) return false;
  const key = await crypto.subtle.importKey("jwk", jwk, { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" }, false, ["verify"]);
  return crypto.subtle.verify("RSASSA-PKCS1-v1_5", key, base64UrlToBytes(s), new TextEncoder().encode(`${h}.${p}`));
}

async function getGoogleFirebaseJwks() {
  const now = Date.now();
  if (firebaseCertsCache.keys && firebaseCertsCache.expiresAt > now) return firebaseCertsCache.keys;
  const r = await fetch("https://www.googleapis.com/service_accounts/v1/jwk/securetoken@system.gserviceaccount.com");
  if (!r.ok) {
    if (firebaseCertsCache.keys) return firebaseCertsCache.keys;
    throw new Error("Firebase public keys unavailable");
  }
  const d = await r.json();
  const m = (r.headers.get("Cache-Control") || "").match(/max-age=(\d+)/);
  firebaseCertsCache = {
    keys: Array.isArray(d.keys) ? d.keys : [],
    expiresAt: now + Math.max((m ? Number(m[1]) : 3600) * 1000, 60000)
  };
  return firebaseCertsCache.keys;
}

function base64UrlDecodeToString(s) {
  return new TextDecoder().decode(base64UrlToBytes(s));
}

function base64UrlToBytes(s) {
  const n = s.replace(/-/g, "+").replace(/_/g, "/");
  const b = atob(n.padEnd(n.length + ((4 - n.length % 4) % 4), "="));
  const a = new Uint8Array(b.length);
  for (let i = 0; i < b.length; i++) a[i] = b.charCodeAt(i);
  return a;
}

async function createNotification(env, d, ctx) {
  const now = Date.now();
  const id = "ntf_" + crypto.randomUUID();
  await env.DB.prepare(
    "INSERT INTO notifications(id,recipient_id,type,video_id,actor_id,actor_name,message,created_at,is_read) VALUES(?1,?2,?3,?4,?5,?6,?7,?8,0)"
  ).bind(id, d.recipientId, d.type, d.videoId, d.actorId, d.actorName, d.message, now).run();

  const t = await env.DB.prepare("SELECT subscription_id FROM notification_tokens WHERE user_id=?1").bind(d.recipientId).first();
  const app = String(env.ONESIGNAL_APP_ID || "").trim();
  const key = String(env.ONESIGNAL_REST_API_KEY || "").trim();

  if (t?.subscription_id && app && key) {
    ctx.waitUntil(
      fetch("https://api.onesignal.com/notifications", {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Key ${key}` },
        body: JSON.stringify({
          app_id: app, include_subscription_ids: [t.subscription_id],
          headings: { en: "2friend" }, contents: { en: d.message },
          data: { type: d.type, video_id: d.videoId }
        })
      }).then(r => { if (!r.ok) console.error("OneSignal status", r.status); }).catch(e => console.error("OneSignal:", e))
    );
  }
  return id;
}

async function notifyAllUsersBroadcast(env, d) {
  const now = Date.now();
  const app = String(env.ONESIGNAL_APP_ID || "").trim();
  const key = String(env.ONESIGNAL_REST_API_KEY || "").trim();
  const pageSize = 500;
  let userOffset = 0;

  while (true) {
    const usersRes = await env.DB.prepare("SELECT id FROM users ORDER BY id LIMIT ?1 OFFSET ?2").bind(pageSize, userOffset).all();
    const userIds = (usersRes.results || []).map(u => u?.id).filter(Boolean);
    if (userIds.length === 0) break;
    for (let i = 0; i < userIds.length; i += DB_BATCH_CHUNK) {
      const slice = userIds.slice(i, i + DB_BATCH_CHUNK);
      const stmts = slice.map(uid =>
        env.DB.prepare(
          "INSERT INTO notifications(id,recipient_id,type,video_id,actor_id,actor_name,message,created_at,is_read) VALUES(?1,?2,'broadcast','',?3,?4,?5,?6,0)"
        ).bind("ntf_" + crypto.randomUUID(), uid, d.actorId, d.actorName, d.message, now)
      );
      await env.DB.batch(stmts);
    }
    if (userIds.length < pageSize) break;
    userOffset += pageSize;
  }

  if (!app || !key) return;
  let tokenOffset = 0;
  while (true) {
    const tokensRes = await env.DB.prepare(
      "SELECT DISTINCT subscription_id FROM notification_tokens WHERE subscription_id != '' ORDER BY subscription_id LIMIT ?1 OFFSET ?2"
    ).bind(ONESIGNAL_CHUNK, tokenOffset).all();
    const chunk = (tokensRes.results || []).map(x => String(x.subscription_id || "").trim()).filter(Boolean);
    if (chunk.length === 0) break;
    const r = await fetch("https://api.onesignal.com/notifications", {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Key ${key}` },
      body: JSON.stringify({
        app_id: app, include_subscription_ids: chunk,
        headings: { en: d.title || "2friend" }, contents: { en: d.message },
        data: { type: "broadcast" }
      })
    });
    if (!r.ok) console.error("OneSignal manual broadcast status", r.status);
    if (chunk.length < ONESIGNAL_CHUNK) break;
    tokenOffset += ONESIGNAL_CHUNK;
  }
}

async function notifyAllUsersNewVideo(env, d) {
  const now = Date.now();
  const app = String(env.ONESIGNAL_APP_ID || "").trim();
  const key = String(env.ONESIGNAL_REST_API_KEY || "").trim();
  const pageSize = 500;
  let userOffset = 0;

  while (true) {
    const usersRes = await env.DB.prepare("SELECT id FROM users WHERE id != ?1 ORDER BY id LIMIT ?2 OFFSET ?3").bind(d.actorId, pageSize, userOffset).all();
    const userIds = (usersRes.results || []).map(u => u?.id).filter(Boolean);
    if (userIds.length === 0) break;
    for (let i = 0; i < userIds.length; i += DB_BATCH_CHUNK) {
      const slice = userIds.slice(i, i + DB_BATCH_CHUNK);
      const stmts = slice.map(uid =>
        env.DB.prepare(
          "INSERT INTO notifications(id,recipient_id,type,video_id,actor_id,actor_name,message,created_at,is_read) VALUES(?1,?2,'new_video',?3,?4,?5,?6,?7,0)"
        ).bind("ntf_" + crypto.randomUUID(), uid, d.videoId, d.actorId, d.actorName, d.message, now)
      );
      await env.DB.batch(stmts);
    }
    if (userIds.length < pageSize) break;
    userOffset += pageSize;
  }

  if (!app || !key) return;
  let tokenOffset = 0;
  while (true) {
    const tokensRes = await env.DB.prepare(
      "SELECT DISTINCT subscription_id FROM notification_tokens WHERE user_id != ?1 AND subscription_id != '' ORDER BY subscription_id LIMIT ?2 OFFSET ?3"
    ).bind(d.actorId, ONESIGNAL_CHUNK, tokenOffset).all();
    const chunk = (tokensRes.results || []).map(x => String(x.subscription_id || "").trim()).filter(Boolean);
    if (chunk.length === 0) break;
    const r = await fetch("https://api.onesignal.com/notifications", {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Key ${key}` },
      body: JSON.stringify({
        app_id: app, include_subscription_ids: chunk,
        headings: { en: "2friend" }, contents: { en: d.message },
        data: { type: "new_video", video_id: d.videoId }
      })
    });
    if (!r.ok) console.error("OneSignal broadcast status", r.status);
    if (chunk.length < ONESIGNAL_CHUNK) break;
    tokenOffset += ONESIGNAL_CHUNK;
  }
}
