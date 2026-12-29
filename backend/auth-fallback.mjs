// Fallback auth handlers. worker.mjs runs handleShipsiteAuth first and calls
// handleAuthFallback only when that module returned null (broker unbound or a
// non-auth route). Never run these on a broker callback or broker error.

const SESSION_COOKIE = "shipsite_session";
const HINT_COOKIE = "shipsite_session_hint";
const STATE_COOKIE = "shipsite_oauth_state";
const SESSION_TTL_SEC = 30 * 86400;
const OAUTH_STATE_TTL_MS = 10 * 60 * 1000;

function json(data, status = 200, extraHeaders = {}) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store", ...extraHeaders },
  });
}

export function wantsJson(request) {
  const mode = (request.headers.get("sec-fetch-mode") || "").toLowerCase();
  if (mode === "navigate" || mode === "nested-navigate") return false;
  const accept = request.headers.get("accept") || "";
  return accept.includes("application/json") || (request.headers.get("sec-fetch-site") || "") !== "" || !accept.includes("text/html");
}

export function readCookie(request, name) {
  const raw = request.headers.get("cookie") || "";
  for (const part of raw.split(";")) {
    const eq = part.indexOf("=");
    if (eq < 0) continue;
    if (part.slice(0, eq).trim() === name) {
      try { return decodeURIComponent(part.slice(eq + 1).trim()); } catch { return part.slice(eq + 1).trim(); }
    }
  }
  return null;
}

function cookieSecure(request) {
  return new URL(request.url).protocol === "https:";
}

export function sessionCookieHeaders(request, token, maxAgeSec = SESSION_TTL_SEC) {
  const secure = cookieSecure(request);
  const attrs = `Path=/; SameSite=Lax; Max-Age=${maxAgeSec}${secure ? "; Secure" : ""}`;
  return [
    `${SESSION_COOKIE}=${token}; HttpOnly; ${attrs}`,
    `${HINT_COOKIE}=1; ${attrs}`,
  ];
}

export function clearSessionCookieHeaders(request) {
  const secure = cookieSecure(request);
  const attrs = `Path=/; SameSite=Lax; Max-Age=0${secure ? "; Secure" : ""}`;
  return [
    `${SESSION_COOKIE}=; HttpOnly; ${attrs}`,
    `${HINT_COOKIE}=; ${attrs}`,
  ];
}

function stateCookieHeader(request, state, maxAgeSec) {
  const secure = cookieSecure(request);
  return `${STATE_COOKIE}=${encodeURIComponent(state)}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${maxAgeSec}${secure ? "; Secure" : ""}`;
}

export function safeDestination(raw, origin) {
  if (!raw || typeof raw !== "string") return "/";
  try {
    const u = new URL(raw, origin);
    if (u.origin !== origin) return "/";
    return u.pathname + u.search + u.hash;
  } catch { return "/"; }
}

export async function sha256Hex(text) {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

async function hmacSha256Hex(secret, text) {
  const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const sig = await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(text));
  return [...new Uint8Array(sig)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

function randomToken(bytes = 32) {
  const arr = new Uint8Array(bytes);
  crypto.getRandomValues(arr);
  return [...arr].map((b) => b.toString(16).padStart(2, "0")).join("");
}

// Original credential lookup for the direct Google handlers. Only runs when
// handleShipsiteAuth returned null (no broker pair bound).
export function directGoogleConfig(env) {
  const clientId = env.GOOGLE_CLIENT_ID || env.GOOGLE_SIGN_IN_CLIENT_ID || env.SHIPSITE_GOOGLE_CLIENT_ID || "";
  const clientSecret = env.GOOGLE_CLIENT_SECRET || env.GOOGLE_SIGN_IN_CLIENT_SECRET || env.SHIPSITE_GOOGLE_CLIENT_SECRET || "";
  if (!clientId || !clientSecret) return null;
  return { clientId, clientSecret };
}

async function ensureAuthTables(db) {
  await db.prepare(`CREATE TABLE IF NOT EXISTS shipsite_auth_attempts (
    state_hash TEXT PRIMARY KEY,
    proof_hash TEXT NOT NULL,
    return_to TEXT NOT NULL,
    expires_at_ms INTEGER NOT NULL,
    used_at_ms INTEGER
  )`).run();
  await db.prepare(`CREATE TABLE IF NOT EXISTS shipsite_auth_identities (
    sub TEXT PRIMARY KEY,
    email TEXT NOT NULL,
    user_sub TEXT NOT NULL,
    name TEXT,
    picture TEXT,
    created_at_ms INTEGER NOT NULL,
    updated_at_ms INTEGER NOT NULL
  )`).run();
  await db.prepare(`CREATE TABLE IF NOT EXISTS shipsite_sessions (
    id TEXT PRIMARY KEY,
    token_hash TEXT NOT NULL,
    user_sub TEXT NOT NULL,
    user_email TEXT,
    expires_at TEXT NOT NULL
  )`).run();
}

// Matches lib/shipsite-auth.mjs stableUserSub so a visitor keeps one user_sub
// whether signed in directly or through the broker.
async function stableUserSubFor(db, identity) {
  try {
    const row = await db.prepare("SELECT user_sub FROM shipsite_auth_identities WHERE sub = ?").bind(identity.sub).first();
    if (row?.user_sub) return row.user_sub;
  } catch { /* fall through */ }
  for (const table of ["shipsite_users", "site_end_users", "users"]) {
    try {
      const cols = (await db.prepare(`PRAGMA table_info(${table})`).all()).results.map((r) => String(r.name));
      if (!cols.length) continue;
      const emailCol = ["email", "user_email", "primary_email"].find((c) => cols.includes(c));
      const keyCol = ["user_sub", "sub", "google_sub"].find((c) => cols.includes(c));
      if (!emailCol || !keyCol) continue;
      const found = await db.prepare(`SELECT ${keyCol} AS k FROM ${table} WHERE LOWER(${emailCol})=LOWER(?) LIMIT 1`).bind(identity.email).first();
      if (found?.k) return String(found.k);
    } catch { /* try next */ }
  }
  return identity.sub;
}

async function recordIdentity(db, identity) {
  const now = Date.now();
  let userSub = null;
  try {
    const bySub = await db.prepare("SELECT user_sub FROM shipsite_auth_identities WHERE sub = ?").bind(identity.sub).first();
    if (bySub?.user_sub) userSub = bySub.user_sub;
  } catch { /* table may not exist yet */ }
  if (!userSub) {
    try {
      const byEmail = await db.prepare("SELECT user_sub FROM shipsite_auth_identities WHERE LOWER(email)=LOWER(?) ORDER BY updated_at_ms DESC LIMIT 1").bind(identity.email).first();
      if (byEmail?.user_sub) userSub = byEmail.user_sub;
    } catch { /* ignore */ }
  }
  if (!userSub) userSub = await stableUserSubFor(db, identity);
  try {
    await db.prepare(
      "INSERT INTO shipsite_auth_identities (sub,email,user_sub,name,picture,created_at_ms,updated_at_ms) VALUES (?,?,?,?,?,?,?) " +
      "ON CONFLICT(sub) DO UPDATE SET email=excluded.email, name=excluded.name, picture=excluded.picture, updated_at_ms=excluded.updated_at_ms",
    ).bind(identity.sub, identity.email, userSub, identity.name, identity.picture, now, now).run();
  } catch { /* identity table optional */ }
  return userSub;
}

export function unexpired(value) {
  const ms = typeof value === "number" ? (value < 1e12 ? value * 1000 : value) : Date.parse(value || "");
  return Number.isFinite(ms) && ms > Date.now();
}

export async function findSessionByCookie(request, env) {
  if (!env?.DB) return null;
  const token = readCookie(request, SESSION_COOKIE);
  if (!token) return null;
  try {
    const tokenHash = await sha256Hex(token);
    const row = await env.DB.prepare("SELECT * FROM shipsite_sessions WHERE token_hash = ? LIMIT 1").bind(tokenHash).first();
    if (!row || !unexpired(row.expires_at)) return null;
    return row;
  } catch {
    return null;
  }
}

function isoFromExpires(value) {
  if (typeof value === "number") return new Date(value < 1e12 ? value * 1000 : value).toISOString();
  const ms = Date.parse(value || "");
  return Number.isFinite(ms) ? new Date(ms).toISOString() : null;
}

// Same paid-grant rule lib/shipsite-auth.mjs applies (paidSubject): a settled
// Stripe order in this database for this subject inside its paid period, in
// this environment's mode.
export async function paidPlanForSubject(db, env, row) {
  const mode = env.SHIPSITE_ENVIRONMENT === "production" ? "live" : env.SHIPSITE_ENVIRONMENT === "preview" ? "test" : null;
  if (!mode || !row?.user_sub) return null;
  try {
    const { results } = await db.prepare(
      "SELECT e.plan_key, e.subscription_id, e.current_period_end, o.payment_id " +
      "FROM shipsite_entitlements e JOIN shipsite_pay_orders o ON o.id = e.order_id " +
      "WHERE e.subject = ? AND e.user_sub = ? AND o.user_sub = ? AND e.mode = ? AND o.mode = ? " +
      "AND e.provider = 'stripe' AND o.provider IN ('stripe','owner') AND e.status = 'active' AND o.status = 'paid' " +
      "AND length(trim(e.order_id)) > 0 AND e.plan_key = o.plan AND e.subscription_id IS o.subscription_id " +
      "AND typeof(o.amount_minor) = 'integer' AND o.amount_minor > 0 AND lower(o.currency) = 'usd' LIMIT 2",
    ).bind("user:" + row.user_sub, row.user_sub, row.user_sub, mode, mode).all();
    if (results?.length !== 1) return null;
    const { plan_key: plan, current_period_end: end, subscription_id: subscription, payment_id: payment } = results[0];
    if (typeof plan !== "string" || !/^[A-Za-z0-9][A-Za-z0-9_-]{0,79}$/.test(plan) || plan === "free") return null;
    const iso = isoFromExpires(end);
    const until = iso ? Date.parse(iso) : NaN;
    if (!Number.isFinite(until) || until <= Date.now()) return null;
    if (typeof end !== "string" || end.replace(/(\d\d:\d\d:\d\d)Z$/, "$1.000Z") !== new Date(until).toISOString()) return null;
    if (subscription === null || subscription === undefined) {
      return typeof payment === "string" && /^pi_[A-Za-z0-9]+$/.test(payment) ? { plan, subscription: false } : null;
    }
    return typeof subscription === "string" && /^sub_[A-Za-z0-9]+$/.test(subscription) ? { plan, subscription: true } : null;
  } catch {
    return null;
  }
}

async function handleMeFallback(request, env) {
  const row = await findSessionByCookie(request, env);
  if (!row) {
    return json({ signedIn: false }, 401, { "Set-Cookie": clearSessionCookieHeaders(request)[0] });
  }
  let name = row.user_name ?? row.name ?? null;
  let picture = row.user_picture ?? row.picture ?? null;
  if ((!name || !picture) && row.user_sub) {
    try {
      const identity = await env.DB.prepare("SELECT name, picture FROM shipsite_auth_identities WHERE user_sub = ? LIMIT 1").bind(row.user_sub).first();
      if (identity) {
        name = name || identity.name || null;
        picture = picture || identity.picture || null;
      }
    } catch { /* identity table optional */ }
  }
  let plan = "free", subscription = false;
  const paid = await paidPlanForSubject(env.DB, env, row);
  if (paid) ({ plan, subscription } = paid);
  return json({ signedIn: true, user: { email: row.user_email, name, picture }, plan, subscription }, 200);
}

async function handleLogoutFallback(request, env) {
  const token = readCookie(request, SESSION_COOKIE);
  if (token && env?.DB) {
    try {
      await env.DB.prepare("DELETE FROM shipsite_sessions WHERE token_hash = ?").bind(await sha256Hex(token)).run();
    } catch { /* missing table still clears cookies */ }
  }
  const headers = new Headers();
  for (const cookie of clearSessionCookieHeaders(request)) headers.append("Set-Cookie", cookie);
  headers.set("Cache-Control", "no-store");
  if (wantsJson(request)) {
    headers.set("Content-Type", "application/json; charset=utf-8");
    return new Response(JSON.stringify({ ok: true, signedIn: false }), { status: 200, headers });
  }
  headers.set("Location", new URL("/", new URL(request.url).origin).toString());
  return new Response(null, { status: 303, headers });
}

function unavailableResponse(request, code = "google_auth_not_configured") {
  const origin = new URL(request.url).origin;
  if (wantsJson(request)) return json({ error: code }, 409);
  return new Response(null, {
    status: 302,
    headers: { Location: origin + "/?sign_in=" + code, "Cache-Control": "no-store" },
  });
}

async function handleDirectGoogleStart(request, env) {
  const url = new URL(request.url);
  const origin = url.origin;
  const returnTo = safeDestination(
    url.searchParams.get("returnTo") || url.searchParams.get("return_to") || url.searchParams.get("return"),
    origin,
  );
  const config = directGoogleConfig(env);
  if (!config || !env.DB) return unavailableResponse(request);
  await ensureAuthTables(env.DB);
  const state = randomToken(32);
  const now = Date.now();
  const proof = randomToken(32);
  await env.DB.prepare("INSERT INTO shipsite_auth_attempts (state_hash, proof_hash, return_to, expires_at_ms) VALUES (?,?,?,?)")
    .bind(await sha256Hex(state), await sha256Hex(proof), returnTo, now + OAUTH_STATE_TTL_MS).run();
  const callback = origin + "/api/auth/google/callback";
  const authUrl = new URL("https://accounts.google.com/o/oauth2/v2/auth");
  authUrl.searchParams.set("client_id", config.clientId);
  authUrl.searchParams.set("redirect_uri", callback);
  authUrl.searchParams.set("response_type", "code");
  authUrl.searchParams.set("scope", "openid email profile");
  authUrl.searchParams.set("state", state);
  authUrl.searchParams.set("prompt", "select_account");
  const cookie = stateCookieHeader(request, state, OAUTH_STATE_TTL_MS / 1000);
  if (wantsJson(request)) return json({ url: authUrl.toString() }, 200, { "Set-Cookie": cookie });
  return new Response(null, { status: 302, headers: { Location: authUrl.toString(), "Cache-Control": "no-store", "Set-Cookie": cookie } });
}

async function handleDirectGoogleCallback(request, env) {
  const url = new URL(request.url);
  const origin = url.origin;
  // Never fall back to direct OAuth on a broker callback or broker error.
  if (url.searchParams.get("broker_state") || url.searchParams.get("shipsite_assertion") || url.searchParams.get("shipsite_broker_error")) {
    const headers = { Location: origin + "/?sign_in_error=google_login_failed", "Cache-Control": "no-store", "Set-Cookie": stateCookieHeader(request, "", 0) };
    if (wantsJson(request)) {
      delete headers.Location;
      return json({ error: "broker_callback_not_handled" }, 400, { "Set-Cookie": headers["Set-Cookie"] });
    }
    return new Response(null, { status: 302, headers });
  }
  if (url.searchParams.get("error")) {
    return new Response(null, {
      status: 302,
      headers: { Location: origin + "/?sign_in_error=google_login_cancelled", "Cache-Control": "no-store", "Set-Cookie": stateCookieHeader(request, "", 0) },
    });
  }
  const config = directGoogleConfig(env);
  if (!config || !env.DB) return unavailableResponse(request);
  const state = url.searchParams.get("state") || "";
  const cookieState = readCookie(request, STATE_COOKIE);
  if (!state || !cookieState || state !== cookieState) {
    return json({ error: "state_invalid_expired_or_used" }, 400, { "Set-Cookie": stateCookieHeader(request, "", 0) });
  }
  await ensureAuthTables(env.DB);
  const stateHash = await sha256Hex(state);
  const consumed = await env.DB.prepare(
    "UPDATE shipsite_auth_attempts SET used_at_ms = ? WHERE state_hash = ? AND used_at_ms IS NULL AND expires_at_ms > ?",
  ).bind(Date.now(), stateHash, Date.now()).run();
  if (Number(consumed?.meta?.changes ?? 0) !== 1) {
    return json({ error: "state_invalid_expired_or_used" }, 400, { "Set-Cookie": stateCookieHeader(request, "", 0) });
  }
  const attempt = await env.DB.prepare("SELECT return_to FROM shipsite_auth_attempts WHERE state_hash = ?").bind(stateHash).first();
  const failRedirect = () => new Response(null, {
    status: 302,
    headers: { Location: origin + "/?sign_in_error=google_login_failed", "Cache-Control": "no-store", "Set-Cookie": stateCookieHeader(request, "", 0) },
  });
  const code = url.searchParams.get("code") || "";
  if (!code) return failRedirect();
  const tokenRes = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      code, client_id: config.clientId, client_secret: config.clientSecret,
      redirect_uri: origin + "/api/auth/google/callback", grant_type: "authorization_code",
    }),
  });
  if (!tokenRes.ok) return failRedirect();
  const tokens = await tokenRes.json();
  const infoRes = await fetch("https://openidconnect.googleapis.com/v1/userinfo", {
    headers: { Authorization: `Bearer ${tokens.access_token || ""}` },
  });
  if (!infoRes.ok) return failRedirect();
  const info = await infoRes.json();
  if (!info?.sub || !info?.email || info.email_verified === false) {
    return json({ error: "google_identity_unverified" }, 400, { "Set-Cookie": stateCookieHeader(request, "", 0) });
  }
  const email = String(info.email).toLowerCase();
  const name = typeof info.name === "string" ? info.name : null;
  const picture = typeof info.picture === "string" ? info.picture : null;
  const userSub = await recordIdentity(env.DB, { sub: String(info.sub), email, name, picture });
  const token = randomToken(32);
  const tokenHash = await sha256Hex(token);
  const expiresAt = new Date(Date.now() + SESSION_TTL_SEC * 1000).toISOString();
  await env.DB.prepare(
    "INSERT INTO shipsite_sessions (id, token_hash, user_sub, user_email, expires_at) VALUES (?,?,?,?,?)",
  ).bind(crypto.randomUUID(), tokenHash, userSub, email, expiresAt).run();
  const destination = safeDestination(attempt?.return_to || "/", origin);
  const headers = new Headers({ Location: destination, "Cache-Control": "no-store" });
  for (const cookie of sessionCookieHeaders(request, token)) headers.append("Set-Cookie", cookie);
  headers.append("Set-Cookie", stateCookieHeader(request, "", 0));
  return new Response(null, { status: 302, headers });
}

// Called by worker.mjs only after handleShipsiteAuth returned null.
export async function handleAuthFallback(request, env) {
  const url = new URL(request.url);
  const path = url.pathname.length > 1 ? url.pathname.replace(/\/+$/, "") : url.pathname;
  if (!path.startsWith("/api/auth/")) return null;
  if (path === "/api/auth/config" && request.method === "GET") {
    const ready = Boolean(directGoogleConfig(env) && env.DB);
    return json({ sign_in_ready: ready, unified_broker: false }, 200);
  }
  if (path === "/api/auth/me" && (request.method === "GET" || request.method === "HEAD")) {
    return handleMeFallback(request, env);
  }
  if (path === "/api/auth/logout" && (request.method === "POST" || request.method === "GET")) {
    return handleLogoutFallback(request, env);
  }
  if (path === "/api/auth/google/start" && (request.method === "GET" || request.method === "POST")) {
    return handleDirectGoogleStart(request, env);
  }
  if (path === "/api/auth/google/callback" && (request.method === "GET" || request.method === "POST")) {
    return handleDirectGoogleCallback(request, env);
  }
  return null;
}
