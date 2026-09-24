import nodemailer from 'nodemailer';
import crypto from 'node:crypto';

// In-memory store for active OTP verification requests
// Key: email (lowercased) -> { otp, expiresAt, purpose, metadata, attempts, lastSentAt }
const otpStore = new Map();

// Helper to generate a cryptographically secure 6-digit numeric OTP
export function generateOtp() {
  return crypto.randomInt(100000, 1000000).toString();
}

/**
 * Dispatches an email with the verification OTP.
 * If SMTP credentials are configured (via ENV or runtime config), delivers directly to Gmail inbox.
 * Otherwise, logs to console and returns simulated preview mode for instant development testing.
 */
export async function sendOtpEmail({ to, otp, purpose, doctorName, clinicName, smtpConfig }) {
  const recipient = to.toLowerCase().trim();
  const docName = doctorName?.trim() || 'Doctor';
  const clinic = clinicName?.trim() || 'Sanjeevani Clinic';

  const userEmail = smtpConfig?.user || process.env.GMAIL_USER || process.env.SMTP_USER;
  const pass = smtpConfig?.pass || process.env.GMAIL_APP_PASSWORD || process.env.SMTP_PASS;

  const subject = purpose === 'signup' 
    ? `Welcome to Sanjeevani EMR - Your Verification Code: ${otp}`
    : `Sanjeevani EMR Login Code: ${otp}`;

  const htmlContent = `
    <!DOCTYPE html>
    <html>
    <head>
      <meta charset="utf-8">
      <style>
        body { font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif; background-color: #f8fafc; margin: 0; padding: 24px; color: #1e293b; }
        .card { max-width: 500px; margin: 0 auto; background: #ffffff; border-radius: 16px; border: 1px solid #e2e8f0; overflow: hidden; box-shadow: 0 4px 6px -1px rgba(0,0,0,0.05); }
        .header { background: linear-gradient(135deg, #042f2e, #065f46); padding: 28px 24px; text-align: center; color: #ffffff; }
        .logo { font-size: 28px; margin-bottom: 6px; }
        .title { font-size: 18px; font-weight: 800; margin: 0; letter-spacing: -0.02em; }
        .subtitle { font-size: 12px; color: #99f6e4; margin-top: 4px; font-weight: 500; }
        .body { padding: 32px 24px; text-align: center; }
        .greeting { font-size: 15px; font-weight: 700; color: #0f172a; margin-bottom: 12px; }
        .desc { font-size: 13px; color: #64748b; line-height: 1.6; margin-bottom: 24px; }
        .otp-box { background: #f0fdfa; border: 2px dashed #0d9488; border-radius: 12px; padding: 18px 24px; display: inline-block; margin-bottom: 24px; }
        .otp-code { font-size: 34px; font-weight: 900; letter-spacing: 8px; color: #0f766e; font-family: ui-monospace, Menlo, Monaco, Consolas, monospace; }
        .expiry { font-size: 12px; color: #0d9488; font-weight: 600; margin-top: 6px; }
        .alert { background: #fffbeb; border: 1px solid #fef3c7; border-radius: 8px; padding: 12px; font-size: 11px; color: #92400e; text-align: left; margin-bottom: 24px; line-height: 1.5; }
        .footer { background: #f1f5f9; padding: 16px 24px; text-align: center; font-size: 11px; color: #94a3b8; border-top: 1px solid #e2e8f0; }
      </style>
    </head>
    <body>
      <div class="card">
        <div class="header">
          <div class="logo">🌿</div>
          <h1 class="title">SANJEEVANI CLINICAL EMR</h1>
          <div class="subtitle">Next-Gen Homeopathy Practice Suite</div>
        </div>
        <div class="body">
          <div class="greeting">Hello ${docName},</div>
          <div class="desc">
            ${purpose === 'signup' 
              ? `Thank you for signing up with <strong>${clinic}</strong>. Use the 6-digit security code below to verify your Gmail address and complete clinic registration:`
              : `A sign-in request was received for your doctor account. Use this one-time security code to authenticate:`
            }
          </div>
          
          <div class="otp-box">
            <div class="otp-code">${otp}</div>
            <div class="expiry">Valid for 10 minutes</div>
          </div>

          <div class="alert">
            🔒 <strong>Security Warning:</strong> Never share this code with anyone. Clinic administrators will never ask for your verification code. If you did not request this, you can safely ignore this email.
          </div>
        </div>
        <div class="footer">
          Peace Clinical Homeopathy & Research Center • ATS EMR Enterprise v4.5<br>
          Automated Healthcare Security System
        </div>
      </div>
    </body>
    </html>
  `;

  // Attempt real delivery if SMTP is configured
  if (userEmail && pass) {
    try {
      const transporter = nodemailer.createTransport({
        service: 'gmail',
        auth: {
          user: userEmail,
          pass: pass,
        },
      });

      const info = await transporter.sendMail({
        from: `"Sanjeevani Clinic EMR" <${userEmail}>`,
        to: recipient,
        subject,
        html: htmlContent,
      });

      console.log(`[Gmail SMTP Success] OTP email delivered to ${recipient}. MessageId: ${info.messageId}`);
      return {
        delivered: true,
        simulated: false,
        message: `Verification code successfully sent to ${recipient}`,
      };
    } catch (err) {
      console.error('[Gmail SMTP Error] Failed to send email via SMTP, falling back to simulated mode:', err);
    }
  }

  // Graceful fallback / Local development simulated mode:
  console.log('================================================================');
  console.log(`📬 [GMAIL OTP DISPATCH] (Development Preview Mode)`);
  console.log(`Recipient : ${recipient}`);
  console.log(`Doctor    : ${docName}`);
  console.log(`Clinic    : ${clinic}`);
  console.log(`Purpose   : ${purpose.toUpperCase()}`);
  console.log(`CODE      : >> [ ${otp} ] <<`);
  console.log(`Expires   : 10 minutes from now`);
  console.log('================================================================');

  const isProd = process.env.NODE_ENV === 'production';
  return {
    delivered: false,
    simulated: true,
    previewCode: isProd ? undefined : otp,
    message: `Verification code generated for ${recipient}`,
  };
}

/**
 * Handles requesting a new OTP with rate limiting and 10-minute expiry.
 */
export async function requestOtp({ email, purpose = 'signup', metadata = {}, smtpConfig = null }) {
  if (!email || !email.includes('@')) {
    return { success: false, message: 'Please provide a valid email address.' };
  }

  const normalizedEmail = email.toLowerCase().trim();
  const existing = otpStore.get(normalizedEmail);

  // Rate limiting: at least 20 seconds between OTP requests
  const now = Date.now();
  if (existing && (now - existing.lastSentAt) < 20000) {
    const waitSeconds = Math.ceil((20000 - (now - existing.lastSentAt)) / 1000);
    return { 
      success: false, 
      message: `Please wait ${waitSeconds}s before requesting a new code.` 
    };
  }

  const otp = generateOtp();
  const expiresAt = now + 10 * 60 * 1000; // 10 minutes

  otpStore.set(normalizedEmail, {
    otp,
    expiresAt,
    purpose,
    metadata,
    attempts: 0,
    lastSentAt: now,
  });

  const sendResult = await sendOtpEmail({
    to: normalizedEmail,
    otp,
    purpose,
    doctorName: metadata.doctorName,
    clinicName: metadata.clinicName,
    smtpConfig,
  });

  return {
    success: true,
    message: sendResult.message,
    simulated: sendResult.simulated,
    previewCode: sendResult.previewCode,
    expiresAt,
  };
}

/**
 * Verifies the 6-digit OTP code using timing-safe comparison and strict attempt limits.
 */
export function verifyOtpCode({ email, otp, purpose }) {
  if (!email || !otp) {
    return { success: false, message: 'Email and verification code are required.' };
  }

  const normalizedEmail = email.toLowerCase().trim();
  const record = otpStore.get(normalizedEmail);

  if (!record) {
    return { 
      success: false, 
      message: 'No active verification code found for this email. Please request a new one.' 
    };
  }

  if (Date.now() > record.expiresAt) {
    otpStore.delete(normalizedEmail);
    return { 
      success: false, 
      message: 'Verification code has expired. Please request a new code.' 
    };
  }

  if (record.attempts >= 5) {
    otpStore.delete(normalizedEmail);
    return { 
      success: false, 
      message: 'Too many incorrect attempts. Please request a new code.' 
    };
  }

  const cleanInput = String(otp).trim();
  const expectedOtp = String(record.otp).trim();
  const inputBuf = Buffer.from(cleanInput);
  const expectedBuf = Buffer.from(expectedOtp);

  const isMatch = inputBuf.length === expectedBuf.length && crypto.timingSafeEqual(inputBuf, expectedBuf);

  if (!isMatch) {
    record.attempts += 1;
    const remaining = 5 - record.attempts;
    return { 
      success: false, 
      message: `Incorrect code. ${remaining} attempt${remaining === 1 ? '' : 's'} remaining.` 
    };
  }

  // Verification successful! Clean up OTP
  const metadata = record.metadata || {};
  otpStore.delete(normalizedEmail);

  return {
    success: true,
    message: 'Verification successful.',
    metadata,
  };
}
