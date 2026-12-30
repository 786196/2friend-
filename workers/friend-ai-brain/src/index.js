
// ================================================
// FRIEND AI — AI BRAIN WORKER
// Version 1.0 — Secure Chat Backend
// ================================================
//
// Cloudflare Bindings:
// 1. Workers AI  -> Variable name: AI
//
// Cloudflare Secret:
// 1. FOUNDER_PIN -> Your private 6-digit PIN
//
// Firebase Project: friend-4d3de
//
// This version provides AI chat only.
// It does not modify the 2friend app or its database.

const CONFIG = {
  PROJECT_ID: "friend-4d3de",
  FOUNDER_EMAIL: "sanchirawat786@gmail.com",
  ALLOWED_ORIGIN: "https://2friend.app",

  MODEL: "@cf/meta/llama-3.3-70b-instruct-fp8-fast",

  MAX_MESSAGE_CHARS: 2000,
  MAX_HISTORY_MESSAGES: 8,
  MAX_HISTORY_CHARS: 1200,
  MAX_OUTPUT_TOKENS: 600,

  TOKEN_ISSUER:
    "https://securetoken.google.com/friend-4d3de",

  JWKS_URL:
    "https://www.googleapis.com/service_accounts/v1/jwk/securetoken@system.gserviceaccount.com"
};

let jwksCache = null;
let jwksCacheUntil = 0;

// ================================================
// JSON RESPONSE
// ================================================

function responseJson(data, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "Cache-Control": "no-store",
      "Access-Control-Allow-Origin": CONFIG.ALLOWED_ORIGIN,
      "Vary": "Origin",
      "X-Content-Type-Options": "nosniff"
    }
  });
}

// ================================================
// CORS
// ================================================

function corsPreflight() {
  return new Response(null, {
    status: 204,
    headers: {
      "Access-Control-Allow-Origin": CONFIG.ALLOWED_ORIGIN,
      "Access-Control-Allow-Methods": "POST, OPTIONS, GET",
      "Access-Control-Allow-Headers": "Content-Type, Authorization",
      "Access-Control-Max-Age": "86400",
      "Vary": "Origin"
    }
  });
}

// ================================================
// BASE64 URL DECODER
// ================================================

function decodeBase64Url(value) {
  const base64 = value
    .replace(/-/g, "+")
    .replace(/_/g, "/");

  const padded =
    base64 + "=".repeat((4 - base64.length % 4) % 4);

  const binary = atob(padded);
  const bytes = new Uint8Array(binary.length);

  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }

  return bytes;
}

function decodeJwtPart(part) {
  return JSON.parse(
    new TextDecoder().decode(decodeBase64Url(part))
  );
}

// ================================================
// FIREBASE PUBLIC SIGNING KEYS
// ================================================

async function getJwks(forceRefresh = false) {
  if (
    !forceRefresh &&
    jwksCache &&
    Date.now() < jwksCacheUntil
  ) {
    return jwksCache;
  }

  const res = await fetch(CONFIG.JWKS_URL, {
    headers: {
      Accept: "application/json"
    },
    cf: {
      cacheTtl: 300,
      cacheEverything: true
    }
  });

  if (!res.ok) {
    throw new Error("AUTH_KEYS_UNAVAILABLE");
  }

  const data = await res.json();

  if (!Array.isArray(data.keys)) {
    throw new Error("AUTH_KEYS_INVALID");
  }

  jwksCache = data.keys;
  jwksCacheUntil = Date.now() + 5 * 60 * 1000;

  return jwksCache;
}

// ================================================
// FIREBASE ID TOKEN VERIFICATION
// ================================================

async function verifyFirebaseToken(token) {
  if (!token || token.length > 10000) {
    throw new Error("AUTH_TOKEN_INVALID");
  }

  const parts = token.split(".");

  if (parts.length !== 3) {
    throw new Error("AUTH_TOKEN_INVALID");
  }

  const header = decodeJwtPart(parts[0]);
  const claims = decodeJwtPart(parts[1]);

  if (header.alg !== "RS256" || !header.kid) {
    throw new Error("AUTH_TOKEN_INVALID");
  }

  const now = Math.floor(Date.now() / 1000);

  if (claims.aud !== CONFIG.PROJECT_ID) {
    throw new Error("AUTH_TOKEN_INVALID");
  }

  if (claims.iss !== CONFIG.TOKEN_ISSUER) {
    throw new Error("AUTH_TOKEN_INVALID");
  }

  if (
    typeof claims.sub !== "string" ||
    !claims.sub ||
    claims.sub.length > 128
  ) {
    throw new Error("AUTH_TOKEN_INVALID");
  }

  if (
    !Number.isFinite(claims.exp) ||
    claims.exp <= now
  ) {
    throw new Error("AUTH_TOKEN_EXPIRED");
  }

  if (
    !Number.isFinite(claims.iat) ||
    claims.iat > now + 60
  ) {
    throw new Error("AUTH_TOKEN_INVALID");
  }

  if (
    !Number.isFinite(claims.auth_time) ||
    claims.auth_time > now + 60
  ) {
    throw new Error("AUTH_TOKEN_INVALID");
  }

  let keys = await getJwks();

  let jwk = keys.find(
    k => k.kid === header.kid && k.kty === "RSA"
  );

  if (!jwk) {
    keys = await getJwks(true);

    jwk = keys.find(
      k => k.kid === header.kid && k.kty === "RSA"
    );
  }

  if (!jwk) {
    throw new Error("AUTH_TOKEN_INVALID");
  }

  const publicKey = await crypto.subtle.importKey(
    "jwk",
    jwk,
    {
      name: "RSASSA-PKCS1-v1_5",
      hash: "SHA-256"
    },
    false,
    ["verify"]
  );

  const valid = await crypto.subtle.verify(
    "RSASSA-PKCS1-v1_5",
    publicKey,
    decodeBase64Url(parts[2]),
    new TextEncoder().encode(
      parts[0] + "." + parts[1]
    )
  );

  if (!valid) {
    throw new Error("AUTH_TOKEN_INVALID");
  }

  return claims;
}

// ================================================
// CHAT HISTORY
// ================================================

function getHistory(input) {
  if (!Array.isArray(input)) {
    return [];
  }

  return input
    .slice(-CONFIG.MAX_HISTORY_MESSAGES)
    .map(item => {
      const role =
        item && item.role === "assistant"
          ? "assistant"
          : "user";

      const content = String(
        item && item.content || ""
      )
        .trim()
        .slice(0, CONFIG.MAX_HISTORY_CHARS);

      return {
        role,
        content
      };
    })
    .filter(item => item.content);
}

// ================================================
// NORMAL USER AND FOUNDER INSTRUCTIONS
// ================================================

function makeSystemPrompt(role) {
  if (role === "founder") {
    return [
      "You are FRIEND AI, the private assistant for the verified 2friend Founder.",
      "Respond naturally in Hindi or English, matching the user's language.",
      "Founder mode currently provides privileged conversation only, not live access to app systems.",
      "You cannot inspect or modify users, videos, reports, Firebase, Cloudflare, GitHub, settings, or databases.",
      "Never claim you performed an action or checked live data unless a future authorized integration actually provides it.",
      "Never ask the user to disclose passwords, PINs, API keys, login codes, or recovery codes.",
      "For production or destructive changes, explain risks and require explicit confirmation in a future approved workflow."
    ].join(" ");
  }

  return [
    "You are FRIEND AI, the helpful assistant for ordinary users of the 2friend app.",
    "Respond naturally in Hindi or English, matching the user's language.",
    "Help users understand app features and provide general guidance and content ideas.",
    "You have no admin permissions and cannot access private data, other users, reports, or app settings.",
    "Never claim to access account data or perform actions.",
    "Never request passwords, PINs, API keys, login codes, or recovery codes."
  ].join(" ");
}

// ================================================
// MAIN WORKER
// ================================================

export default {
  async fetch(request, env) {

    const origin =
      request.headers.get("Origin") || "";

    // Only the 2friend website is allowed.
    if (origin !== CONFIG.ALLOWED_ORIGIN) {
      return new Response("Forbidden origin", {
        status: 403
      });
    }

    if (request.method === "OPTIONS") {
      return corsPreflight();
    }

    const url = new URL(request.url);

    // HEALTH CHECK
    if (
      request.method === "GET" &&
      url.pathname === "/health"
    ) {
      return responseJson({
        ok: true,
        service: "FRIEND AI",
        status: "online",
        mode: "chat-only"
      });
    }

    // ONLY CHAT ENDPOINT
    if (
      request.method !== "POST" ||
      url.pathname !== "/api/chat"
    ) {
      return responseJson({
        ok: false,
        error: "Not found"
      }, 404);
    }

    // CHECK AI BINDING
    if (
      !env.AI ||
      typeof env.AI.run !== "function"
    ) {
      return responseJson({
        ok: false,
        error: "Workers AI binding AI is missing"
      }, 503);
    }

    // CHECK FIREBASE LOGIN TOKEN
    const auth =
      request.headers.get("Authorization") || "";

    if (!auth.startsWith("Bearer ")) {
      return responseJson({
        ok: false,
        error: "Please sign in first"
      }, 401);
    }

    let claims;

    try {
      claims = await verifyFirebaseToken(
        auth.slice(7)
      );
    } catch {
      return responseJson({
        ok: false,
        error: "Login verification failed. Please sign in again."
      }, 401);
    }

    // READ REQUEST
    let body;

    try {
      body = await request.json();
    } catch {
      return responseJson({
        ok: false,
        error: "Invalid JSON request"
      }, 400);
    }

    const message =
      typeof body.message === "string"
        ? body.message.trim()
        : "";

    if (!message) {
      return responseJson({
        ok: false,
        error: "Message is required"
      }, 400);
    }

    if (message.length > CONFIG.MAX_MESSAGE_CHARS) {
      return responseJson({
        ok: false,
        error: "Message is too long (maximum 2000 characters)"
      }, 413);
    }

    // VERIFY FOUNDER IDENTITY
    const email =
      String(claims.email || "").toLowerCase();

    const founderIdentity =
      email === CONFIG.FOUNDER_EMAIL &&
      claims.email_verified === true;

    const wantsFounderMode =
      body.founderMode === true;

    let role = "user";

    // FOUNDER MODE
    if (wantsFounderMode) {

      if (!founderIdentity) {
        return responseJson({
          ok: false,
          error: "Founder access denied"
        }, 403);
      }

      const pin =
        typeof body.founderPin === "string"
          ? body.founderPin
          : "";

      if (
        !env.FOUNDER_PIN ||
        !/^\d{6}$/.test(env.FOUNDER_PIN)
      ) {
        return responseJson({
          ok: false,
          error: "Founder PIN secret is not configured"
        }, 503);
      }

      if (
        !/^\d{6}$/.test(pin) ||
        pin !== env.FOUNDER_PIN
      ) {
        return responseJson({
          ok: false,
          error: "Incorrect Founder PIN"
        }, 403);
      }

      role = "founder";
    }

    // CALL REAL AI
    try {

      const messages = [
        {
          role: "system",
          content: makeSystemPrompt(role)
        },

        ...getHistory(body.history),

        {
          role: "user",
          content: message
        }
      ];

      const result = await env.AI.run(
        CONFIG.MODEL,
        {
          messages,
          max_tokens: CONFIG.MAX_OUTPUT_TOKENS,
          temperature: 0.6
        }
      );

      const reply =
        result && result.response
          ? String(result.response).trim()
          : result &&
            result.choices &&
            result.choices[0] &&
            result.choices[0].message
              ? String(
                  result.choices[0].message.content || ""
                ).trim()
              : "";

      if (!reply) {
        return responseJson({
          ok: false,
          error: "AI did not return a reply"
        }, 502);
      }

      return responseJson({
        ok: true,
        reply,
        role,
        mode: "chat-only"
      });

    } catch {
      return responseJson({
        ok: false,
        error: "FRIEND AI is temporarily unavailable. Please try again."
      }, 503);
    }
  }
};

