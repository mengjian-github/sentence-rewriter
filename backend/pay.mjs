// Stripe fulfillment shared by /api/pay/webhook (signature verified here) and
// /api/pay/relay (verified by handleShipsiteRelay in lib/shipsite-relay.mjs).
// fulfillStripeEvent takes an ALREADY VERIFIED event: it never checks
// Stripe-Signature or OWNER_RELAY_SECRET itself. It returns {received:true}
// only after D1 writes commit, and throws (or returns false) on failure.

import { verifyStripeSignature, stripeSecretKey } from "./checkout.mjs";
import { findSessionByCookie, paidPlanForSubject } from "./auth-fallback.mjs";

function json(data, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" },
  });
}

function refId(value) {
  if (typeof value === "string") return value;
  if (value && typeof value.id === "string") return value.id;
  return null;
}

function isoWholeSecond(ms) {
  return new Date(Math.floor(ms / 1000) * 1000).toISOString();
}

function periodEndIso(session, tier) {
  const subObj = session.subscription && typeof session.subscription === "object" ? session.subscription : null;
  const subEnd = subObj?.current_period_end || session.metadata?.current_period_end || session.metadata?.period_end ||
    session.metadata?.current_period_end_unix;
  if (subEnd) {
    const n = Number(subEnd);
    if (Number.isFinite(n) && n > 0) return isoWholeSecond(n < 1e12 ? n * 1000 : n);
  }
  const interval = String(session.metadata?.interval || session.metadata?.period || "").toLowerCase();
  const yearLike = interval.includes("year") || interval.includes("annual") || /year|annual/i.test(String(tier || ""));
  const days = yearLike ? 366 : 31;
  return isoWholeSecond(Date.now() + days * 86400000);
}

async function alreadyProcessed(env, eventId) {
  try {
    return await env.DB.prepare("SELECT event_id FROM shipsite_stripe_events WHERE event_id = ? LIMIT 1").bind(eventId).first();
  } catch {
    return null;
  }
}

function eventInsertStatement(env, eventId, mode, type, businessKey) {
  return env.DB.prepare("INSERT INTO shipsite_stripe_events (event_id, mode, type, business_key, created_at) VALUES (?,?,?,?,?)")
    .bind(eventId, mode, type, businessKey, new Date().toISOString());
}

async function commitBatch(env, eventId, statements) {
  try {
    await env.DB.batch(statements);
    return { received: true };
  } catch (error) {
    if (await alreadyProcessed(env, eventId)) return { received: true, duplicate: true };
    throw error;
  }
}

async function findOrderBySession(db, sessionId, mode) {
  if (!sessionId) return null;
  return db.prepare("SELECT * FROM shipsite_pay_orders WHERE session_id = ? AND mode = ? LIMIT 1").bind(sessionId, mode).first().catch(() => null);
}

async function findOrderForRefund(db, obj, meta, mode) {
  const paymentIntent = refId(obj.payment_intent);
  const chargeId = refId(obj.charge) || (obj.object === "charge" ? obj.id : null);
  const orderId = meta.order_id || meta.shipsite_order_id || obj.order_id || null;
  const sessionId = meta.checkout_session_id || meta.session_id || null;
  const clauses = [];
  const binds = [mode];
  if (paymentIntent) { clauses.push("payment_id = ?"); binds.push(paymentIntent); }
  if (chargeId) { clauses.push("payment_id = ?"); binds.push(chargeId); }
  if (orderId) { clauses.push("id = ?"); binds.push(orderId); }
  if (sessionId) { clauses.push("session_id = ?"); binds.push(sessionId); }
  if (!clauses.length) return null;
  return db.prepare(`SELECT * FROM shipsite_pay_orders WHERE mode = ? AND (${clauses.join(" OR ")}) LIMIT 1`).bind(...binds).first();
}

async function fulfillCheckoutSession(event, env) {
  const session = event.data.object;
  const projectId = env.SHIPSITE_PROJECT_ID;
  const mode = event.livemode ? "live" : "test";
  const sessionId = typeof session.id === "string" ? session.id : "";
  if (!sessionId) return { received: true, ignored: true };
  const eventId = typeof event.id === "string" && event.id ? event.id : `checkout:${mode}:${sessionId}:${session.payment_status}`;
  if (await alreadyProcessed(env, eventId)) return { received: true, duplicate: true };

  const meta = session.metadata && typeof session.metadata === "object" ? session.metadata : {};
  const metaProject = typeof meta.shipsite_project_id === "string" ? meta.shipsite_project_id.trim() : "";
  const saved = await findOrderBySession(env.DB, sessionId, mode);
  if (!projectId) throw new Error("shipsite_project_id_missing");
  // Reject conflicting project metadata and unrelated sessions without side effects.
  if (metaProject && metaProject !== projectId) return { received: true, ignored: true };
  if (!metaProject && !(saved && (!saved.project_id || saved.project_id === projectId))) {
    return { received: true, ignored: true };
  }
  // Order/business dedupe across different event ids (completed + async_payment_succeeded
  // or webhook + relay): once paid, never downgrade an order or re-grant.
  if (saved?.status === "paid" && session.payment_status !== "paid") {
    await commitBatch(env, eventId, [eventInsertStatement(env, eventId, mode, event.type, `order:${mode}:${saved.id}`)]);
    return { received: true, duplicate: true };
  }

  const paid = session.payment_status === "paid";
  const orderId = meta.order_id || meta.shipsite_order_id || session.client_reference_id || saved?.id || sessionId;
  const tier = meta.shipsite_tier_id || meta.plan || meta.tier || saved?.tier_id || saved?.plan || null;
  const plan = tier || saved?.plan || null;
  const userSub = meta.user_sub || meta.shipsite_user_sub || saved?.user_sub || null;
  const userEmail = session.customer_details?.email || session.customer_email || saved?.user_email || null;
  const amountMinor = typeof session.amount_total === "number" && Number.isInteger(session.amount_total)
    ? session.amount_total : (typeof saved?.amount_minor === "number" ? saved.amount_minor : null);
  const currency = String(session.currency || saved?.currency || "usd").toLowerCase();
  const paymentId = refId(session.payment_intent) || saved?.payment_id || null;
  const subscriptionId = refId(session.subscription) || saved?.subscription_id || null;
  const priceId = meta.price_id || session.line_items?.data?.[0]?.price?.id || saved?.price_id || null;
  const status = paid ? "paid" : "pending";
  const nowIso = new Date().toISOString();
  const paidAt = paid ? (saved?.paid_at || nowIso) : (saved?.paid_at || null);
  const periodEnd = paid ? periodEndIso(session, tier) : (saved?.current_period_end || null);

  const orderStmt = env.DB.prepare(
    `INSERT INTO shipsite_pay_orders
      (id, provider, mode, project_id, user_sub, user_email, plan, tier_id, price_id, currency, amount_minor, status, payment_status,
       session_id, client_reference_id, payment_id, subscription_id, livemode, created_at, updated_at, paid_at)
     VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)
     ON CONFLICT(id) DO UPDATE SET
       user_sub=COALESCE(excluded.user_sub, user_sub),
       user_email=COALESCE(excluded.user_email, user_email),
       plan=COALESCE(excluded.plan, plan),
       tier_id=COALESCE(excluded.tier_id, tier_id),
       price_id=COALESCE(excluded.price_id, price_id),
       amount_minor=COALESCE(excluded.amount_minor, amount_minor),
       status=excluded.status, payment_status=excluded.payment_status,
       payment_id=COALESCE(excluded.payment_id, payment_id),
       subscription_id=COALESCE(excluded.subscription_id, subscription_id),
       updated_at=excluded.updated_at,
       paid_at=COALESCE(paid_at, excluded.paid_at)`,
  ).bind(
    orderId, "stripe", mode, projectId, userSub, userEmail, plan, tier, priceId, currency, amountMinor, status, session.payment_status || null,
    sessionId, session.client_reference_id || orderId, paymentId, subscriptionId, event.livemode ? 1 : 0,
    saved?.created_at || nowIso, nowIso, paidAt,
  );

  const statements = [orderStmt];
  // Grant entitlement only on settled payment for a known user and a paid period.
  if (paid && userSub && plan && typeof amountMinor === "number" && amountMinor > 0 && currency === "usd") {
    statements.push(env.DB.prepare(
      `INSERT INTO shipsite_entitlements
        (id, subject, user_sub, order_id, provider, mode, plan_key, status, subscription_id, current_period_end, updated_at)
       VALUES (?,?,?,?,?,?,?,?,?,?,?)
       ON CONFLICT(subject, mode, plan_key) DO UPDATE SET
         order_id=excluded.order_id, status='active',
         subscription_id=excluded.subscription_id,
         current_period_end=excluded.current_period_end,
         updated_at=excluded.updated_at`,
    ).bind(
      `ent_${mode}_${orderId}`.slice(0, 180), `user:${userSub}`, userSub, orderId, "stripe", mode, plan, "active",
      subscriptionId, periodEnd, nowIso,
    ));
  }
  statements.push(eventInsertStatement(env, eventId, mode, event.type, `order:${mode}:${orderId}:${status}`));
  return commitBatch(env, eventId, statements);
}

async function fulfillSubscriptionChange(event, env) {
  const sub = event.data.object;
  const mode = event.livemode ? "live" : "test";
  const eventId = event.id || `sub:${mode}:${sub.id}:${sub.status}`;
  if (await alreadyProcessed(env, eventId)) return { received: true, duplicate: true };
  const subId = typeof sub.id === "string" ? sub.id : null;
  if (!subId) return { received: true, ignored: true };
  const meta = sub.metadata && typeof sub.metadata === "object" ? sub.metadata : {};
  const projectId = env.SHIPSITE_PROJECT_ID;
  if (meta.shipsite_project_id && meta.shipsite_project_id !== projectId) return { received: true, ignored: true };
  const active = sub.status === "active" || sub.status === "trialing";
  const canceled = event.type === "customer.subscription.deleted" || sub.status === "canceled" || sub.status === "unpaid";
  const statements = [];
  const nowIso = new Date().toISOString();
  if (canceled) {
    statements.push(env.DB.prepare(
      "UPDATE shipsite_entitlements SET status='canceled', updated_at=? WHERE subscription_id=? AND mode=? AND provider='stripe'",
    ).bind(nowIso, subId, mode));
    statements.push(env.DB.prepare(
      "UPDATE shipsite_pay_orders SET status='canceled', updated_at=? WHERE subscription_id=? AND mode=? AND provider='stripe' AND status='paid'",
    ).bind(nowIso, subId, mode));
  } else if (active && (sub.current_period_end || meta.current_period_end)) {
    const raw = Number(sub.current_period_end || meta.current_period_end);
    if (Number.isFinite(raw) && raw > 0) {
      const end = isoWholeSecond(raw < 1e12 ? raw * 1000 : raw);
      statements.push(env.DB.prepare(
        "UPDATE shipsite_entitlements SET current_period_end=?, updated_at=? WHERE subscription_id=? AND mode=? AND status='active'",
      ).bind(end, nowIso, subId, mode));
    }
  }
  statements.push(eventInsertStatement(env, eventId, mode, event.type, `sub:${mode}:${subId}:${sub.status || "deleted"}`));
  return commitBatch(env, eventId, statements);
}

async function fulfillInvoicePaid(event, env) {
  const inv = event.data.object;
  const mode = event.livemode ? "live" : "test";
  const eventId = event.id || `inv:${mode}:${inv.id}`;
  if (await alreadyProcessed(env, eventId)) return { received: true, duplicate: true };
  const subId = refId(inv.subscription) || refId(inv.parent?.subscription_details?.subscription);
  // Only subscription renewals extend an existing grant; never first invoices.
  if (!subId || inv.billing_reason !== "subscription_cycle") return { received: true, ignored: true };
  const lineEnd = inv.lines?.data?.[0]?.period?.end || inv.period_end;
  if (!lineEnd || !Number.isFinite(Number(lineEnd))) return { received: true, ignored: true };
  const end = isoWholeSecond(Number(lineEnd) * 1000);
  const nowIso = new Date().toISOString();
  const statements = [
    env.DB.prepare("UPDATE shipsite_entitlements SET current_period_end=?, updated_at=? WHERE subscription_id=? AND mode=? AND status='active'")
      .bind(end, nowIso, subId, mode),
    eventInsertStatement(env, eventId, mode, event.type, `sub:${mode}:${subId}:renewal`),
  ];
  return commitBatch(env, eventId, statements);
}

async function fulfillRefund(event, env) {
  const obj = event.data.object || {};
  const mode = event.livemode ? "live" : "test";
  const eventId = event.id || `refund:${mode}:${obj.id || "unknown"}`;
  if (await alreadyProcessed(env, eventId)) return { received: true, duplicate: true };
  const projectId = env.SHIPSITE_PROJECT_ID;
  const meta = obj.metadata && typeof obj.metadata === "object" ? obj.metadata : {};
  if (meta.shipsite_project_id && meta.shipsite_project_id !== projectId) return { received: true, ignored: true };
  // Only settled refunds change state; failed/pending/canceled refunds do not.
  const status = obj.status || (event.type === "charge.refunded" ? "succeeded" : "pending");
  if (status !== "succeeded") return { received: true, ignored: true };

  const saved = await findOrderForRefund(env.DB, obj, meta, mode);
  if (!saved || (saved.project_id && saved.project_id !== projectId)) return { received: true, ignored: true };

  const isCharge = obj.object === "charge" || event.type === "charge.refunded";
  const refundId = isCharge
    ? (obj.refunds?.data?.find((r) => r.status === "succeeded")?.id || obj.id)
    : (obj.id || refId(obj.charge) || "unknown");
  const chargeTotal = Number(obj.amount_refunded || 0);
  const refundMinor = isCharge ? chargeTotal : (Number(obj.amount) || 0);
  if (!(refundMinor > 0)) return { received: true, ignored: true };

  // Dedupe cumulative refunded amount by refund ID inside one atomic batch.
  const otherRow = await env.DB.prepare(
    "SELECT COALESCE(SUM(amount_minor), 0) AS s FROM shipsite_stripe_refunds WHERE order_id = ? AND mode = ? AND status = 'succeeded' AND refund_id != ?",
  ).bind(saved.id, mode, refundId).first().catch(() => ({ s: Number(saved.refund_id && saved.refund_id !== refundId ? saved.refunded_amount_minor : 0) }));
  const otherSum = Number(otherRow?.s || 0);
  const refundedTotal = isCharge && chargeTotal > 0 ? Math.max(chargeTotal, otherSum + (saved.refund_id === refundId ? 0 : 0)) : otherSum + refundMinor;
  const orderAmount = Number(saved.amount_minor || 0);
  const fullRefund = Boolean(obj.refunded === true) || (orderAmount > 0 && refundedTotal >= orderAmount) ||
    (orderAmount <= 0 && isCharge && chargeTotal > 0);
  const nowIso = new Date().toISOString();

  const statements = [
    env.DB.prepare(
      `INSERT INTO shipsite_stripe_refunds (refund_id, mode, order_id, amount_minor, status, created_at)
       VALUES (?,?,?,?,?,?)
       ON CONFLICT(refund_id) DO UPDATE SET amount_minor=excluded.amount_minor, status=excluded.status`,
    ).bind(refundId, mode, saved.id, refundMinor, "succeeded", nowIso),
    env.DB.prepare(
      `UPDATE shipsite_pay_orders SET
         status = ?,
         payment_status = ?,
         refund_id = ?,
         refunded_amount_minor = ?,
         refunded_at = CASE WHEN ? THEN ? ELSE refunded_at END,
         updated_at = ?
       WHERE id = ? AND mode = ?`,
    ).bind(
      fullRefund ? "refunded" : saved.status, fullRefund ? "refunded" : saved.payment_status,
      refundId, refundedTotal, fullRefund ? 1 : 0, nowIso, nowIso, saved.id, mode,
    ),
  ];
  if (fullRefund) {
    statements.push(env.DB.prepare(
      "UPDATE shipsite_entitlements SET status='refunded', updated_at=? WHERE mode=? AND (order_id=? OR (subscription_id IS NOT NULL AND subscription_id = ?))",
    ).bind(nowIso, mode, saved.id, saved.subscription_id || ""));
  }
  statements.push(eventInsertStatement(env, eventId, mode, event.type, `refund:${mode}:${saved.id}:${refundedTotal}`));
  return commitBatch(env, eventId, statements);
}

// Takes an ALREADY VERIFIED Stripe event (no signature / relay-secret checks).
export async function fulfillStripeEvent(event, env) {
  if (!event || typeof event !== "object" || !event.data || !env?.DB) {
    throw new Error("invalid_stripe_event");
  }
  switch (event.type) {
    case "checkout.session.completed":
    case "checkout.session.async_payment_succeeded":
      return fulfillCheckoutSession(event, env);
    case "checkout.session.async_payment_failed": {
      const session = event.data.object || {};
      if (session.payment_status === "paid") return fulfillCheckoutSession(event, env);
      const mode = event.livemode ? "live" : "test";
      if (session.id) {
        await env.DB.prepare("UPDATE shipsite_pay_orders SET payment_status='failed', updated_at=? WHERE session_id=? AND mode=? AND status='pending'")
          .bind(new Date().toISOString(), session.id, mode).run();
      }
      return { received: true };
    }
    case "customer.subscription.created":
    case "customer.subscription.updated":
    case "customer.subscription.deleted":
      return fulfillSubscriptionChange(event, env);
    case "invoice.paid":
      return fulfillInvoicePaid(event, env);
    case "charge.refunded":
    case "refund.created":
    case "refund.updated":
      return fulfillRefund(event, env);
    default:
      return { received: true, ignored: true };
  }
}

async function handlePayWebhook(request, env) {
  if (request.method !== "POST") return json({ error: "method_not_allowed" }, 405);
  const secret = env.STRIPE_WEBHOOK_SECRET || "";
  if (!secret) return json({ error: "webhook_secret_missing" }, 503);
  const rawBody = await request.text();
  const ok = await verifyStripeSignature(rawBody, request.headers.get("Stripe-Signature") || "", secret);
  if (!ok) return json({ error: "invalid_signature" }, 400);
  let event;
  try { event = JSON.parse(rawBody); } catch { return json({ error: "invalid_json" }, 400); }
  try {
    const result = await fulfillStripeEvent(event, env);
    return json(result && result.received !== false ? result : { received: true }, 200);
  } catch (error) {
    return json({ error: "fulfillment_failed" }, 500);
  }
}

function mapOrderStatus(order, entitlementStatus) {
  if (order.status === "refunded") return "refunded";
  if (order.status === "canceled" || entitlementStatus === "canceled") return "canceled";
  if (order.status === "paid" && entitlementStatus !== "refunded") return "active";
  return "pending";
}

async function handlePayPlan(request, env) {
  if (request.method !== "GET" && request.method !== "POST") return json({ error: "method_not_allowed" }, 405);
  const url = new URL(request.url);
  const sessionId = url.searchParams.get("session_id") || url.searchParams.get("checkout_session_id");
  if (sessionId && env?.DB) {
    const row = await env.DB.prepare(
      "SELECT o.status AS order_status, o.plan, o.tier_id, e.status AS entitlement_status " +
      "FROM shipsite_pay_orders o LEFT JOIN shipsite_entitlements e ON e.order_id = o.id " +
      "WHERE o.session_id = ? ORDER BY o.updated_at DESC LIMIT 1",
    ).bind(sessionId).first().catch(() => null);
    if (!row) return json({ status: "pending", plan: null, paid: false }, 200);
    const status = mapOrderStatus({ status: row.order_status }, row.entitlement_status);
    return json({ status, plan: row.plan || row.tier_id || null, paid: status === "active" }, 200);
  }
  const sessionRow = await findSessionByCookie(request, env);
  if (sessionRow && env?.DB) {
    const paid = await paidPlanForSubject(env.DB, env, sessionRow);
    if (paid) return json({ paid: true, plan: paid.plan, limits: {}, used: {} }, 200);
  }
  // Bare anonymous GET answers the free plan (never 401).
  return json({ paid: false, plan: "free", limits: {}, used: {} }, 200);
}

function handlePayStatus(env) {
  const key = stripeSecretKey(env);
  const live = key ? /^(?:sk|rk)_live_/.test(key) : env.SHIPSITE_ENVIRONMENT === "production";
  return json({
    keysBound: Boolean(key),
    mode: live ? "live" : "test",
    project: env.SHIPSITE_PROJECT_ID || null,
    products: {},
    publicSalesAllowed: false,
  });
}

export async function handlePayApi(request, env) {
  const path = new URL(request.url).pathname.replace(/\/+$/, "");
  if (path === "/api/pay/webhook") return handlePayWebhook(request, env);
  if (path === "/api/pay/plan") return handlePayPlan(request, env);
  if (path === "/api/pay/status") return handlePayStatus(env);
  // Sales are paused by the pricing contract (public_sales=false): never start checkout.
  if (path === "/api/pay/checkout") return json({ error: "sales_paused" }, 403);
  if (path === "/api/pay/portal") {
    const sessionRow = await findSessionByCookie(request, env);
    if (!sessionRow) return json({ error: "unauthorized" }, 401);
    return json({ error: "billing_portal_unavailable" }, 503);
  }
  return null;
}
