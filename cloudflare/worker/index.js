// Aveline Rose booking API — Cloudflare Worker + D1 + Stripe
//
// Env bindings expected (set in wrangler.toml / dashboard):
//   DB                  - D1 database binding
//   STRIPE_SECRET_KEY    - secret, `wrangler secret put STRIPE_SECRET_KEY`
//   STRIPE_WEBHOOK_SECRET - secret, `wrangler secret put STRIPE_WEBHOOK_SECRET`
//   ADMIN_PASSWORD        - secret, `wrangler secret put ADMIN_PASSWORD`
//   SITE_ORIGIN           - var, e.g. "https://yourusername.github.io"
//   RESEND_API_KEY        - secret, `wrangler secret put RESEND_API_KEY` (free at resend.com)
//   FROM_EMAIL             - var, e.g. "Aveline Rose <hello@yourdomain.com>" (needs a verified domain in Resend)
//   NOTIFY_EMAIL           - var, your own inbox — receives contact form + new booking notifications

function corsHeaders(env) {
  return {
    "Access-Control-Allow-Origin": env.SITE_ORIGIN || "*",
    "Access-Control-Allow-Methods": "GET,POST,PUT,OPTIONS",
    "Access-Control-Allow-Headers": "Content-Type,Authorization",
  };
}

function json(data, env, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { "Content-Type": "application/json", ...corsHeaders(env) },
  });
}

async function handleOptions(env) {
  return new Response(null, { headers: corsHeaders(env) });
}

// ---------- Stripe helpers (raw REST calls, no SDK needed on Workers) ----------

async function createCheckoutSession(env, { booking, service, successUrl, cancelUrl }) {
  const body = new URLSearchParams();
  body.set("mode", "payment");
  body.set("payment_method_types[0]", "card");
  body.set("success_url", successUrl);
  body.set("cancel_url", cancelUrl);
  body.set("customer_email", booking.email);
  body.set("line_items[0][quantity]", "1");
  body.set("line_items[0][price_data][currency]", "aud");
  body.set(
    "line_items[0][price_data][product_data][name]",
    `${service.name} — deposit`
  );
  body.set("line_items[0][price_data][unit_amount]", String(service.deposit_cents));
  body.set("metadata[booking_id]", String(booking.id));

  const res = await fetch("https://api.stripe.com/v1/checkout/sessions", {
    method: "POST",
    headers: {
      Authorization: `Bearer ${env.STRIPE_SECRET_KEY}`,
      "Content-Type": "application/x-www-form-urlencoded",
    },
    body: body.toString(),
  });

  if (!res.ok) {
    const errText = await res.text();
    throw new Error(`Stripe error: ${errText}`);
  }
  return res.json();
}

function hexToBytes(hex) {
  const bytes = new Uint8Array(hex.length / 2);
  for (let i = 0; i < bytes.length; i++) {
    bytes[i] = parseInt(hex.substr(i * 2, 2), 16);
  }
  return bytes;
}

async function verifyStripeSignature(payload, sigHeader, secret) {
  // sigHeader looks like: t=1699999999,v1=abcdef...
  const parts = Object.fromEntries(
    sigHeader.split(",").map((p) => p.split("="))
  );
  const signedPayload = `${parts.t}.${payload}`;

  const key = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"]
  );
  const sigBuffer = await crypto.subtle.sign(
    "HMAC",
    key,
    new TextEncoder().encode(signedPayload)
  );
  const expectedHex = [...new Uint8Array(sigBuffer)]
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");

  return expectedHex === parts.v1;
}

// ---------- Resend email helper (free tier: 3,000/mo, 100/day) ----------

async function sendEmail(env, { to, subject, html, replyTo }) {
  if (!env.RESEND_API_KEY) {
    console.log("RESEND_API_KEY not set — skipping email:", subject);
    return;
  }
  const payload = {
    from: env.FROM_EMAIL || "Aveline Rose <onboarding@resend.dev>",
    to: [to],
    subject,
    html,
  };
  if (replyTo) payload.reply_to = replyTo;

  const res = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: {
      Authorization: `Bearer ${env.RESEND_API_KEY}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify(payload),
  });

  if (!res.ok) {
    const errText = await res.text();
    console.log("Resend error:", errText);
  }
}

// ---------- Route handlers ----------

async function getServices(env) {
  const { results } = await env.DB.prepare(
    "SELECT * FROM services WHERE active = 1 ORDER BY id"
  ).all();
  return json(results, env);
}

async function getAvailability(request, env) {
  const url = new URL(request.url);
  const serviceId = url.searchParams.get("service_id");
  const month = url.searchParams.get("month"); // 'YYYY-MM'

  if (!serviceId || !month) {
    return json({ error: "service_id and month are required" }, env, 400);
  }

  const { results } = await env.DB.prepare(
    `SELECT id, date, start_time FROM time_slots
     WHERE service_id = ? AND date LIKE ? AND status = 'open'
     ORDER BY date, start_time`
  )
    .bind(serviceId, `${month}%`)
    .all();

  return json(results, env);
}

async function createBooking(request, env) {
  const body = await request.json();
  const { slot_id, service_id, name, email, phone, notes } = body;

  if (!slot_id || !service_id || !name || !email) {
    return json({ error: "Missing required fields" }, env, 400);
  }

  const slot = await env.DB.prepare(
    "SELECT * FROM time_slots WHERE id = ? AND status = 'open'"
  )
    .bind(slot_id)
    .first();

  if (!slot) {
    return json({ error: "That slot is no longer available" }, env, 409);
  }

  const service = await env.DB.prepare("SELECT * FROM services WHERE id = ?")
    .bind(service_id)
    .first();

  if (!service) {
    return json({ error: "Unknown service" }, env, 400);
  }

  // Hold the slot immediately so nobody else can grab it during checkout
  await env.DB.prepare(
    "UPDATE time_slots SET status = 'held', held_at = datetime('now') WHERE id = ?"
  )
    .bind(slot_id)
    .run();

  const insert = await env.DB.prepare(
    `INSERT INTO bookings (slot_id, service_id, client_name, email, phone, notes, status)
     VALUES (?, ?, ?, ?, ?, ?, 'pending')`
  )
    .bind(slot_id, service_id, name, email, phone || "", notes || "")
    .run();

  const bookingId = insert.meta.last_row_id;
  const origin = env.SITE_ORIGIN || "https://example.com";

  let session;
  try {
    session = await createCheckoutSession(env, {
      booking: { id: bookingId, email },
      service,
      successUrl: `${origin}/booking.html?status=success&booking=${bookingId}`,
      cancelUrl: `${origin}/booking.html?status=cancelled&booking=${bookingId}`,
    });
  } catch (err) {
    // Roll back the hold if Stripe fails
    await env.DB.prepare("UPDATE time_slots SET status = 'open', held_at = NULL WHERE id = ?")
      .bind(slot_id)
      .run();
    return json({ error: "Payment setup failed", detail: String(err) }, env, 500);
  }

  await env.DB.prepare("UPDATE bookings SET stripe_session_id = ? WHERE id = ?")
    .bind(session.id, bookingId)
    .run();

  return json({ checkout_url: session.url }, env);
}

async function stripeWebhook(request, env) {
  const payload = await request.text();
  const sig = request.headers.get("Stripe-Signature");

  if (!sig || !(await verifyStripeSignature(payload, sig, env.STRIPE_WEBHOOK_SECRET))) {
    return json({ error: "Invalid signature" }, env, 400);
  }

  const event = JSON.parse(payload);

  if (event.type === "checkout.session.completed") {
    const session = event.data.object;
    const bookingId = session.metadata?.booking_id;

    if (bookingId) {
      const booking = await env.DB.prepare("SELECT * FROM bookings WHERE id = ?")
        .bind(bookingId)
        .first();

      if (booking) {
        await env.DB.prepare(
          "UPDATE bookings SET status = 'confirmed', deposit_paid = 1 WHERE id = ?"
        )
          .bind(bookingId)
          .run();
        await env.DB.prepare("UPDATE time_slots SET status = 'booked' WHERE id = ?")
          .bind(booking.slot_id)
          .run();

        const slot = await env.DB.prepare("SELECT * FROM time_slots WHERE id = ?")
          .bind(booking.slot_id)
          .first();
        const service = await env.DB.prepare("SELECT * FROM services WHERE id = ?")
          .bind(booking.service_id)
          .first();

        if (slot && service) {
          await sendEmail(env, {
            to: booking.email,
            subject: `Booking confirmed — ${service.name} on ${slot.date}`,
            html: `
              <p>Hi ${booking.client_name},</p>
              <p>Your deposit has been received and your booking is confirmed:</p>
              <ul>
                <li><strong>Service:</strong> ${service.name}</li>
                <li><strong>Date:</strong> ${slot.date}</li>
                <li><strong>Time:</strong> ${slot.start_time}</li>
              </ul>
              <p>The remaining balance is due closer to your appointment. If you have any
              questions, just reply to this email.</p>
              <p>Looking forward to it!<br>Aveline Rose</p>
            `,
          });

          if (env.NOTIFY_EMAIL) {
            await sendEmail(env, {
              to: env.NOTIFY_EMAIL,
              subject: `New booking: ${service.name} — ${slot.date} ${slot.start_time}`,
              html: `
                <p>New confirmed booking:</p>
                <ul>
                  <li><strong>Client:</strong> ${booking.client_name} (${booking.email}, ${booking.phone || "no phone"})</li>
                  <li><strong>Service:</strong> ${service.name}</li>
                  <li><strong>Date:</strong> ${slot.date} at ${slot.start_time}</li>
                  <li><strong>Notes:</strong> ${booking.notes || "—"}</li>
                </ul>
              `,
              replyTo: booking.email,
            });
          }
        }
      }
    }
  }

  return json({ received: true }, env);
}

async function handleContact(request, env) {
  const body = await request.json().catch(() => ({}));
  const { first_name, last_name, email, occasion, date, message, website } = body;

  // Honeypot: real users never fill this hidden field, bots often do
  if (website) {
    return json({ ok: true }, env); // silently pretend success to the bot
  }

  if (!first_name || !last_name || !email || !message) {
    return json({ error: "Please fill in all required fields" }, env, 400);
  }

  if (!env.NOTIFY_EMAIL) {
    return json({ error: "Contact form isn't configured yet" }, env, 500);
  }

  await sendEmail(env, {
    to: env.NOTIFY_EMAIL,
    subject: `Website enquiry from ${first_name} ${last_name}`,
    html: `
      <p>New enquiry from the website contact form:</p>
      <ul>
        <li><strong>Name:</strong> ${first_name} ${last_name}</li>
        <li><strong>Email:</strong> ${email}</li>
        <li><strong>Occasion:</strong> ${occasion || "—"}</li>
        <li><strong>Date enquiring about:</strong> ${date || "—"}</li>
      </ul>
      <p><strong>Message:</strong><br>${String(message).replace(/\n/g, "<br>")}</p>
    `,
    replyTo: email,
  });

  return json({ ok: true }, env);
}

function checkAdminAuth(request, env) {
  const auth = request.headers.get("Authorization") || "";
  const token = auth.replace("Bearer ", "");
  return token && token === env.ADMIN_PASSWORD;
}

async function adminListServices(request, env) {
  if (!checkAdminAuth(request, env)) {
    return json({ error: "Unauthorized" }, env, 401);
  }
  const { results } = await env.DB.prepare(
    "SELECT * FROM services ORDER BY id"
  ).all();
  return json(results, env);
}

function validateServicePayload(body) {
  const { name, description, duration_minutes, price, deposit } = body;
  if (!name || !String(name).trim()) return "Service name is required";
  if (!duration_minutes || duration_minutes <= 0) return "Duration must be a positive number of minutes";
  if (price === undefined || price === null || Number(price) <= 0) return "Price must be a positive amount";
  if (deposit === undefined || deposit === null || Number(deposit) <= 0) return "Deposit must be a positive amount";
  if (Number(deposit) > Number(price)) return "Deposit can't be more than the full price";
  return null;
}

async function adminCreateService(request, env) {
  if (!checkAdminAuth(request, env)) {
    return json({ error: "Unauthorized" }, env, 401);
  }
  const body = await request.json().catch(() => ({}));
  const error = validateServicePayload(body);
  if (error) return json({ error }, env, 400);

  const priceCents = Math.round(Number(body.price) * 100);
  const depositCents = Math.round(Number(body.deposit) * 100);

  const insert = await env.DB.prepare(
    `INSERT INTO services (name, description, duration_minutes, price_cents, deposit_cents, active)
     VALUES (?, ?, ?, ?, ?, 1)`
  )
    .bind(body.name.trim(), body.description || "", body.duration_minutes, priceCents, depositCents)
    .run();

  return json({ ok: true, id: insert.meta.last_row_id }, env);
}

async function adminUpdateService(request, env) {
  if (!checkAdminAuth(request, env)) {
    return json({ error: "Unauthorized" }, env, 401);
  }
  const body = await request.json().catch(() => ({}));
  if (!body.id) return json({ error: "Missing service id" }, env, 400);

  const error = validateServicePayload(body);
  if (error) return json({ error }, env, 400);

  const priceCents = Math.round(Number(body.price) * 100);
  const depositCents = Math.round(Number(body.deposit) * 100);

  await env.DB.prepare(
    `UPDATE services SET name = ?, description = ?, duration_minutes = ?, price_cents = ?, deposit_cents = ?
     WHERE id = ?`
  )
    .bind(body.name.trim(), body.description || "", body.duration_minutes, priceCents, depositCents, body.id)
    .run();

  return json({ ok: true }, env);
}

async function adminToggleService(request, env) {
  if (!checkAdminAuth(request, env)) {
    return json({ error: "Unauthorized" }, env, 401);
  }
  const body = await request.json().catch(() => ({}));
  if (!body.id) return json({ error: "Missing service id" }, env, 400);

  await env.DB.prepare("UPDATE services SET active = ? WHERE id = ?")
    .bind(body.active ? 1 : 0, body.id)
    .run();

  return json({ ok: true }, env);
}

async function adminBookings(request, env) {
  if (!checkAdminAuth(request, env)) {
    return json({ error: "Unauthorized" }, env, 401);
  }

  const { results } = await env.DB.prepare(
    `SELECT b.id, b.client_name, b.email, b.phone, b.notes, b.status, b.deposit_paid,
            b.created_at, s.date, s.start_time, sv.name AS service_name
     FROM bookings b
     JOIN time_slots s ON b.slot_id = s.id
     JOIN services sv ON b.service_id = sv.id
     ORDER BY s.date, s.start_time`
  ).all();

  return json(results, env);
}

// Generates open slots for the next N days for every service.
// Defaults: 9am–4pm, one appointment slot per service per day, skips Mondays.
async function adminGenerateSlots(request, env) {
  if (!checkAdminAuth(request, env)) {
    return json({ error: "Unauthorized" }, env, 401);
  }

  const body = await request.json().catch(() => ({}));
  const days = body.days || 60;
  const startHour = body.start_hour ?? 9;
  const endHour = body.end_hour ?? 16;

  const { results: services } = await env.DB.prepare("SELECT * FROM services").all();

  let created = 0;
  const today = new Date();

  for (let d = 1; d <= days; d++) {
    const date = new Date(today);
    date.setDate(date.getDate() + d);
    if (date.getDay() === 1) continue; // skip Mondays — adjust to your real days off

    const dateStr = date.toISOString().slice(0, 10);

    for (const service of services) {
      const slotMinutes = service.duration_minutes;
      for (let hour = startHour; hour + slotMinutes / 60 <= endHour; hour += slotMinutes / 60) {
        const h = Math.floor(hour);
        const m = Math.round((hour - h) * 60);
        const startTime = `${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}`;

        await env.DB.prepare(
          `INSERT OR IGNORE INTO time_slots (service_id, date, start_time, status)
           VALUES (?, ?, ?, 'open')`
        )
          .bind(service.id, dateStr, startTime)
          .run();
        created++;
      }
    }
  }

  return json({ message: `Generated up to ${created} slots (duplicates skipped)` }, env);
}

// ---------- Router ----------

export default {
  async fetch(request, env) {
    const url = new URL(request.url);

    if (request.method === "OPTIONS") return handleOptions(env);

    try {
      if (url.pathname === "/api/services" && request.method === "GET") {
        return getServices(env);
      }
      if (url.pathname === "/api/availability" && request.method === "GET") {
        return getAvailability(request, env);
      }
      if (url.pathname === "/api/book" && request.method === "POST") {
        return createBooking(request, env);
      }
      if (url.pathname === "/api/stripe-webhook" && request.method === "POST") {
        return stripeWebhook(request, env);
      }
      if (url.pathname === "/api/contact" && request.method === "POST") {
        return handleContact(request, env);
      }
      if (url.pathname === "/api/admin/bookings" && request.method === "GET") {
        return adminBookings(request, env);
      }
      if (url.pathname === "/api/admin/services" && request.method === "GET") {
        return adminListServices(request, env);
      }
      if (url.pathname === "/api/admin/services" && request.method === "POST") {
        return adminCreateService(request, env);
      }
      if (url.pathname === "/api/admin/services" && request.method === "PUT") {
        return adminUpdateService(request, env);
      }
      if (url.pathname === "/api/admin/services/toggle" && request.method === "POST") {
        return adminToggleService(request, env);
      }
      if (url.pathname === "/api/admin/generate-slots" && request.method === "POST") {
        return adminGenerateSlots(request, env);
      }

      return json({ error: "Not found" }, env, 404);
    } catch (err) {
      return json({ error: "Server error", detail: String(err) }, env, 500);
    }
  },

  // Cron trigger: release held slots that timed out (payment abandoned) and expire their bookings
  async scheduled(event, env) {
    const expired = await env.DB.prepare(
      `SELECT id FROM time_slots WHERE status = 'held' AND held_at < datetime('now', '-15 minutes')`
    ).all();

    for (const row of expired.results) {
      await env.DB.prepare(
        "UPDATE time_slots SET status = 'open', held_at = NULL WHERE id = ?"
      )
        .bind(row.id)
        .run();
      await env.DB.prepare(
        "UPDATE bookings SET status = 'expired' WHERE slot_id = ? AND status = 'pending'"
      )
        .bind(row.id)
        .run();
    }
  },
};
