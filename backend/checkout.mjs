// Stripe Checkout parameter mapping and webhook signature verification.
// Sales are paused on this site (pricing contract public_sales=false), so the
// live Worker never starts checkout: createCheckoutSession only runs with an
// explicitly injected provider (used by offline test fixtures).

const STRIPE_TOLERANCE_SEC = 300;

export function buildCheckoutParams({ planEntry, period, priceId, projectId, orderId, userSub, returnOrigin, tierId }) {
  if (!planEntry) throw new Error("unknown_plan");
  const norm = (p) => String(p || "").toLowerCase().replace("annual", "yearly");
  const requested = norm(period);
  const periods = planEntry.periods || {};
  const declared = planEntry.period || planEntry.interval || null;
  const allowed = Object.keys(periods).map(norm);
  if (declared) allowed.push(norm(declared));
  if (planEntry.monthly_price_id) allowed.push("monthly");
  if (planEntry.yearly_price_id) allowed.push("yearly");
  if (requested && allowed.length && !allowed.includes(requested)) throw new Error("wrong_period");
  if (requested && declared && norm(declared) !== requested && !periods[requested]) throw new Error("wrong_period");

  const resolvedPrice = periods[requested]?.price_id ||
    (requested === "monthly" ? planEntry.monthly_price_id : requested === "yearly" ? planEntry.yearly_price_id : null) ||
    priceId || planEntry.price_id || null;
  if (!resolvedPrice) throw new Error("missing_price");
  if (!projectId || !orderId || !tierId) throw new Error("checkout_metadata_missing");

  const kind = planEntry.mode || planEntry.kind ||
    (planEntry.recurring || planEntry.interval || requested === "monthly" || requested === "yearly" ? "subscription" : "payment");
  const metadata = { shipsite_project_id: projectId, order_id: orderId, shipsite_tier_id: tierId };
  if (userSub) metadata.user_sub = userSub;

  const params = {
    mode: kind === "subscription" ? "subscription" : "payment",
    line_items: [{ price: resolvedPrice, quantity: 1 }],
    client_reference_id: orderId,
    metadata,
    success_url: returnOrigin + "/?checkout=return",
    cancel_url: returnOrigin + "/?checkout=cancelled",
  };
  if (params.mode === "subscription") params.subscription_data = { metadata: { ...metadata } };
  else params.payment_intent_data = { metadata: { ...metadata } };
  return params;
}

// Offline-only checkout helper with an injected mock provider. Never called
// from the live Worker while sales are paused.
export async function createCheckoutSession({ planId, period, orderId, userSub, returnOrigin, amountMinor, currency }, deps = {}) {
  const env = deps.env || {};
  const catalog = deps.catalog;
  const entries = Array.isArray(catalog) ? catalog : Object.values(catalog || {});
  const planEntry = entries.find((p) => (p.id || p.plan || p.tier_id || p.plan_id) === planId);
  if (!planEntry) throw new Error("unknown_plan");
  const priceId = (() => {
    const norm = String(period || "").toLowerCase().replace("annual", "yearly");
    return planEntry.periods?.[norm]?.price_id ||
      (norm === "monthly" ? planEntry.monthly_price_id : norm === "yearly" ? planEntry.yearly_price_id : null) ||
      planEntry.price_id || null;
  })();
  const built = buildCheckoutParams({
    planEntry, period, priceId,
    projectId: env.SHIPSITE_PROJECT_ID,
    orderId, userSub,
    returnOrigin: returnOrigin || "",
    tierId: planEntry.tier_id || planEntry.id || planId,
  });
  if (!deps.provider || typeof deps.provider.createCheckoutSession !== "function") {
    throw new Error("provider_required");
  }
  return deps.provider.createCheckoutSession(built, { amountMinor, currency: currency || "usd" });
}

function timingSafeEqual(a, b) {
  if (typeof a !== "string" || typeof b !== "string" || a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

async function hmacSha256Hex(secret, text) {
  const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const sig = await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(text));
  return [...new Uint8Array(sig)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

export async function verifyStripeSignature(rawBody, signatureHeader, secret) {
  if (!secret || typeof signatureHeader !== "string" || !signatureHeader) return false;
  let timestamp = null;
  const signatures = [];
  for (const part of signatureHeader.split(",")) {
    const eq = part.indexOf("=");
    if (eq < 0) continue;
    const key = part.slice(0, eq).trim();
    const value = part.slice(eq + 1).trim();
    if (key === "t") timestamp = value;
    if (key === "v1") signatures.push(value);
  }
  if (!timestamp || !signatures.length) return false;
  const ts = Number(timestamp);
  if (!Number.isFinite(ts) || Math.abs(Math.floor(Date.now() / 1000) - ts) > STRIPE_TOLERANCE_SEC) return false;
  const expected = await hmacSha256Hex(secret, `${timestamp}.${rawBody}`);
  return signatures.some((sig) => timingSafeEqual(sig.toLowerCase(), expected));
}

export function stripeSecretKey(env) {
  const isProd = env.SHIPSITE_ENVIRONMENT === "production";
  const key = isProd ? env.PAYMENT_SECRET_KEY : (env.PAYMENT_TEST_SECRET_KEY || "");
  return typeof key === "string" && key.trim() ? key.trim() : "";
}
