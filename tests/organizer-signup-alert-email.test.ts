import assert from "node:assert/strict";
import {
  buildNewOrganizerSignupAlertEmailContent,
  DEFAULT_ORGANIZER_SIGNUP_ALERT_EMAILS,
  MockEmailProvider,
  resolveOrganizerSignupAlertRecipients,
  sendNewOrganizerSignupAlertEmails,
  type EmailMessage,
  type EmailProvider,
} from "../src/lib/email/email-service";

async function runTests() {
  console.log("Running organizer signup admin alert email tests...");

  // 1. Content builder renders all organizer details and escapes HTML
  {
    const built = buildNewOrganizerSignupAlertEmailContent(
      {
        organizerId: "org_123",
        organizationName: 'Vibe & Co <script>alert("x")</script>',
        organizerSlug: "vibe-co",
        fullName: "Ada Lovelace",
        email: "ada@example.com",
        phone: "+234 801 234 5678",
        signedUpAt: "2026-12-21T21:00:00.000Z",
      },
      "https://www.jmbticket.com"
    );

    assert.ok(built.subject.includes("New Organizer Signup:"));
    assert.equal(
      built.reviewUrl,
      "https://www.jmbticket.com/admin/organizers/org_123"
    );
    assert.ok(built.body.includes("Ada Lovelace"));
    assert.ok(built.body.includes("ada@example.com"));
    assert.ok(built.body.includes("+234 801 234 5678"));
    assert.ok(built.body.includes(built.reviewUrl));
    assert.ok(!built.htmlBody.includes("<script>"));
    assert.ok(built.htmlBody.includes("&lt;script&gt;"));
    assert.ok(built.htmlBody.includes("Review &amp; Verify Organizer"));
  }

  // 2. Default recipients include info@jmbticket.com and support@jmbticket.com, deduplicated
  {
    const recipients = await resolveOrganizerSignupAlertRecipients({
      includeAdminUsers: false,
      extraEnvValue: "INFO@JMBTICKET.COM, alerts@jmbticket.com, not-an-email",
    });

    assert.deepEqual(recipients, [
      ...DEFAULT_ORGANIZER_SIGNUP_ALERT_EMAILS,
      "alerts@jmbticket.com",
    ]);
  }

  // 3. Dispatches to all recipients cleanly via provider
  {
    const mock = new MockEmailProvider();
    const res = await sendNewOrganizerSignupAlertEmails(
      {
        organizerId: "org_456",
        organizationName: "Lagos Nights Live",
        fullName: "Chidi Okafor",
        email: "chidi@lagosnights.ng",
        phone: null,
        signedUpAt: "2026-12-21T22:00:00.000Z",
      },
      {
        recipients: ["info@jmbticket.com", "support@jmbticket.com"],
        provider: mock,
        appUrl: "https://www.jmbticket.com",
      }
    );

    assert.equal(res.sent.length, 2);
    assert.equal(res.failed.length, 0);
    assert.equal(mock.outbox.length, 2);
    assert.deepEqual(
      mock.outbox.map((m) => m.to).sort(),
      ["info@jmbticket.com", "support@jmbticket.com"]
    );
    assert.ok(mock.outbox[0].body.includes("Not provided"));
  }

  // 4. Partial transport failure never blocks remaining recipients or throws
  {
    const delivered: string[] = [];
    const flakyProvider: EmailProvider = {
      providerName: "mock",
      async sendEmail(message: EmailMessage) {
        if (message.to === "info@jmbticket.com") {
          throw new Error("Simulated transient error");
        }
        delivered.push(message.to);
      },
      async sendVerificationEmail() {},
      async sendPasswordResetEmail() {},
      async sendTicketConfirmationEmail() {},
    };

    const res = await sendNewOrganizerSignupAlertEmails(
      {
        organizerId: "org_789",
        organizationName: "Abuja Afrofest",
        fullName: "Tunde Bakare",
        email: "tunde@afrofest.ng",
      },
      {
        recipients: ["info@jmbticket.com", "support@jmbticket.com"],
        provider: flakyProvider,
        appUrl: "https://www.jmbticket.com",
      }
    );

    assert.deepEqual(delivered, ["support@jmbticket.com"]);
    assert.deepEqual(res.sent, ["support@jmbticket.com"]);
    assert.equal(res.failed.length, 1);
    assert.equal(res.failed[0].email, "info@jmbticket.com");
  }

  console.log("✅ All organizer signup admin alert email tests passed!");
}

runTests().catch((err) => {
  console.error("❌ Test failed:", err);
  process.exit(1);
});
