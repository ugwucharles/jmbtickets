/**
 * JMBTickets — Live Staging Regression Test Suite
 * Target: https://jmbtickets-iba4n3o7p-charles-projects-32d92d05.vercel.app
 */

const BASE_URL = process.env.STAGING_URL || "https://jmbtickets-iba4n3o7p-charles-projects-32d92d05.vercel.app";
const BYPASS_SECRET = process.env.VERCEL_PROTECTION_BYPASS || "cdO6nWxI1fxvb2fKsTxqlLjhQ3H1NVox";

let passedCount = 0;
let failedCount = 0;

function assert(condition: boolean, message: string) {
  if (!condition) {
    failedCount++;
    console.error(`  ❌ FAILED: ${message}`);
    throw new Error(`Assertion failed: ${message}`);
  }
  passedCount++;
  console.log(`  ✓ PASSED: ${message}`);
}

function reqHeaders(custom: Record<string, string> = {}) {
  return {
    "x-vercel-protection-bypass": BYPASS_SECRET,
    origin: BASE_URL,
    ...custom,
  };
}

async function runStagingRegression() {
  console.log("=================================================================");
  console.log(`  JMBTickets — Staging Regression Test Suite`);
  console.log(`  Target: ${BASE_URL}`);
  console.log("=================================================================\n");

  // 1. Health check
  console.log("[Test 1] Staging API Health Check");
  const healthRes = await fetch(`${BASE_URL}/api/health`, { headers: reqHeaders() });
  assert(healthRes.status === 200, "Health check endpoint returns HTTP 200");
  const healthData = await healthRes.json();
  assert(healthData.data?.status === "healthy", "App health status is healthy");
  assert(healthData.data?.app === "JMBTicket", "App identifier is JMBTicket");

  // 2. Public Event Browsing
  console.log("\n[Test 2] Public Event Browsing (No Auth Required)");
  const eventsRes = await fetch(`${BASE_URL}/api/events`, { headers: reqHeaders() });
  assert(eventsRes.status === 200, "Public /api/events returns HTTP 200");
  const eventsData = await eventsRes.json();
  assert(Array.isArray(eventsData.data), "Events payload contains array of events");
  assert(eventsData.data.length > 0, `Retrieved ${eventsData.data.length} published events`);

  // Find an event with available tickets
  const eventWithTickets = eventsData.data.find(
    (e: any) => e.ticketTypes && e.ticketTypes.some((t: any) => t.availableCapacity > 0)
  );
  assert(Boolean(eventWithTickets), "Found a published event with available capacity");

  const ticketTier = eventWithTickets.ticketTypes.find((t: any) => t.availableCapacity > 0);
  console.log(`  Target Event: "${eventWithTickets.title}" (${eventWithTickets.id})`);
  console.log(`  Target Tier: "${ticketTier.name}" - ₦${ticketTier.price} (${ticketTier.availableCapacity} available)`);

  // 3. Guest Checkout (No customer account, collect full name, email, phone)
  console.log("\n[Test 3] Guest Checkout — Creating Booking Without User Account");
  const testRunId = Date.now().toString(36);
  const guestEmail = `guest.${testRunId}@jmbticket.test`;
  const bookingPayload = {
    eventId: eventWithTickets.id,
    customerName: `Guest Customer ${testRunId}`,
    customerEmail: guestEmail,
    customerPhone: "+2348012345678",
    items: [
      {
        ticketTypeId: ticketTier.id,
        quantity: 1,
      },
    ],
  };

  const bookingRes = await fetch(`${BASE_URL}/api/bookings`, {
    method: "POST",
    headers: reqHeaders({ "Content-Type": "application/json" }),
    body: JSON.stringify(bookingPayload),
  });

  assert(bookingRes.status === 201 || bookingRes.status === 200, `Guest booking created (HTTP ${bookingRes.status})`);
  const bookingData = await bookingRes.json();
  assert(Boolean(bookingData.data?.id), "Booking returned with unique id");
  assert(Boolean(bookingData.data?.bookingReference), `Booking reference generated: ${bookingData.data?.bookingReference}`);
  assert(Boolean(bookingData.data?.guestAccessToken), "Guest access token generated securely in response");
  assert(bookingData.data?.userId === null || bookingData.data?.userId === undefined, "Booking is not linked to any User record (Pure Guest)");

  const bookingId = bookingData.data.id;
  const guestAccessToken = bookingData.data.guestAccessToken;

  // 4. Guest Booking Access Control
  console.log("\n[Test 4] Guest Booking Access Control & Token Protection");
  // 4.1 Access with valid guest token header
  const authGetRes = await fetch(`${BASE_URL}/api/bookings/${bookingId}`, {
    headers: reqHeaders({ "x-guest-token": guestAccessToken }),
  });
  assert(authGetRes.status === 200, "Guest retrieves booking with valid x-guest-token header (HTTP 200)");
  const retrievedBooking = await authGetRes.json();
  assert(retrievedBooking.data?.bookingReference === bookingData.data.bookingReference, "Retrieved booking reference matches");

  // 4.2 Access without guest token header or auth session -> must fail (401 / 403)
  const unauthGetRes = await fetch(`${BASE_URL}/api/bookings/${bookingId}`, {
    headers: reqHeaders(),
  });
  assert(
    unauthGetRes.status === 401 || unauthGetRes.status === 403,
    `Unauthenticated request without token blocked (HTTP ${unauthGetRes.status})`
  );

  // 4.3 Access with invalid guest token header -> must fail (401 / 403 / 400)
  const invalidGetRes = await fetch(`${BASE_URL}/api/bookings/${bookingId}`, {
    headers: reqHeaders({ "x-guest-token": "invalid_token_12345" }),
  });
  assert(
    invalidGetRes.status === 400 || invalidGetRes.status === 401 || invalidGetRes.status === 403 || invalidGetRes.status === 404,
    `Request with invalid token blocked (HTTP ${invalidGetRes.status})`
  );

  // 5. Booking Recovery / Lookup Security
  console.log("\n[Test 5] Booking Recovery Security (No Information Disclosure)");
  const lookupRes = await fetch(`${BASE_URL}/api/bookings/lookup`, {
    method: "POST",
    headers: reqHeaders({ "Content-Type": "application/json" }),
    body: JSON.stringify({ email: "nonexistent-user-123456@example.com" }),
  });
  // Must return 200 with generic success message to prevent user enumeration
  assert(lookupRes.status === 200, "Booking lookup returns HTTP 200 regardless of existence");
  const lookupData = await lookupRes.json();
  assert(
    !JSON.stringify(lookupData).includes(guestAccessToken),
    "Lookup response never leaks guest access token"
  );

  // 6. Retired Endpoints & Security Controls
  console.log("\n[Test 6] Verification of Retired Endpoints & Security Enforcement");

  // 6.1 Retired manual payment accounts POST -> 410 Gone
  const retiredPayAccountRes = await fetch(`${BASE_URL}/api/organizer/payment-accounts`, {
    method: "POST",
    headers: reqHeaders({ "Content-Type": "application/json" }),
    body: JSON.stringify({ provider: "PAYSTACK", subaccountCode: "ACCT_fake" }),
  });
  assert(
    retiredPayAccountRes.status === 410,
    `Manual payment accounts POST returns HTTP 410 Gone (status: ${retiredPayAccountRes.status})`
  );

  // 6.2 Admin organizer actions schema restricts to SUSPEND only (VERIFY rejected with 422)
  const adminVerifyRes = await fetch(`${BASE_URL}/api/admin/organizers/fake-id`, {
    method: "PATCH",
    headers: reqHeaders({ "Content-Type": "application/json" }),
    body: JSON.stringify({ action: "VERIFY" }),
  });
  assert(
    adminVerifyRes.status === 401 || adminVerifyRes.status === 422,
    `Admin VERIFY action rejected (HTTP ${adminVerifyRes.status})`
  );

  // 6.3 Retired refund route -> rejects
  const refundRes = await fetch(`${BASE_URL}/api/refunds`, {
    method: "POST",
    headers: reqHeaders({ "Content-Type": "application/json" }),
    body: JSON.stringify({ bookingId: "fake-booking-id" }),
  });
  assert(
    refundRes.status === 400 || refundRes.status === 401 || refundRes.status === 404 || refundRes.status === 410,
    `Refund route rejects refund requests (HTTP ${refundRes.status})`
  );

  console.log("\n=================================================================");
  console.log(`  ALL ${passedCount} LIVE STAGING REGRESSION ASSERTIONS PASSED!`);
  console.log("=================================================================\n");
}

runStagingRegression().catch((err) => {
  console.error("Live staging regression failed:", err);
  process.exit(1);
});
