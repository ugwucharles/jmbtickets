export interface EmailMessage {
  to: string;
  subject: string;
  body: string;
  htmlBody?: string;
}

export interface EmailProvider {
  sendEmail(message: EmailMessage): Promise<void>;
  sendVerificationEmail(to: string, token: string, name: string): Promise<void>;
  sendPasswordResetEmail(to: string, token: string, name: string): Promise<void>;
}

export class MockEmailProvider implements EmailProvider {
  public outbox: EmailMessage[] = [];

  async sendEmail(message: EmailMessage): Promise<void> {
    this.outbox.push(message);
    if (process.env.NODE_ENV !== "test") {
      console.log(`[Email Dispatch Mock] To: ${message.to} | Subject: ${message.subject}`);
    }
  }

  async sendVerificationEmail(to: string, token: string, name: string): Promise<void> {
    const appUrl = process.env.NEXT_PUBLIC_APP_URL || "http://localhost:3000";
    const verificationUrl = `${appUrl}/verify-email?token=${token}`;

    await this.sendEmail({
      to,
      subject: "Verify your JMBTicket account",
      body: `Hello ${name},\n\nPlease verify your email address by clicking the link below:\n${verificationUrl}\n\nThis link will expire in 24 hours.`,
      htmlBody: `<p>Hello ${name},</p><p>Please verify your email address by clicking the link below:</p><p><a href="${verificationUrl}">${verificationUrl}</a></p><p>This link expires in 24 hours.</p>`,
    });
  }

  async sendPasswordResetEmail(to: string, token: string, name: string): Promise<void> {
    const appUrl = process.env.NEXT_PUBLIC_APP_URL || "http://localhost:3000";
    const resetUrl = `${appUrl}/reset-password?token=${token}`;

    await this.sendEmail({
      to,
      subject: "Reset your JMBTicket password",
      body: `Hello ${name},\n\nYou requested a password reset. Please click the link below to set a new password:\n${resetUrl}\n\nThis link will expire in 1 hour. If you did not request this, please ignore this email.`,
      htmlBody: `<p>Hello ${name},</p><p>You requested a password reset. Click below to set a new password:</p><p><a href="${resetUrl}">${resetUrl}</a></p><p>This link expires in 1 hour.</p>`,
    });
  }
}

// Singleton email service instance
export const emailService: EmailProvider = new MockEmailProvider();
