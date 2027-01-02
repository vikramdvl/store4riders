/**
 * @file rateLimit.config.ts
 * @description Centralized Rate Limiting Configuration for Store4Riders Backend.
 * 
 * 💡 For Future Developers:
 * To adjust limits or add new rate limit tiers, simply modify or add to this configuration object.
 * No need to modify route or middleware boilerplate code!
 */

export interface RateLimitRule {
  /** Unique key prefix in Redis */
  keyPrefix: string;
  /** Number of requests allowed within duration */
  points: number;
  /** Time window in seconds */
  duration: number;
  /** Optional cooldown duration if limit is exceeded (in seconds) */
  blockDuration?: number;
  /** In-memory DDoS circuit-breaker: blocks abusive keys in process RAM once exceeded without hitting Redis */
  inMemoryBlockOnConsumed?: number;
  /** Duration in seconds for in-memory DDoS circuit-breaker */
  inMemoryBlockDuration?: number;
  /** User-friendly error message returned with HTTP 429 */
  errorMessage: string;
}

const isDev = process.env.NODE_ENV === "development";

export const RATE_LIMIT_CONFIG = {
  /**
   * 1. Customer Authentication IP Safety Ceiling (Failed Attempts Only)
   * Protects: /api/v1/auth/login against distributed credential stuffing from a single IP.
   * Valid logins do NOT consume this bucket, preventing false blocks on CGNAT/office Wi-Fi.
   */
  AUTH: {
    keyPrefix: isDev ? "rl_auth_v2_dev" : "rl_auth_v2",
    points: isDev ? 60 : 25,
    duration: 15 * 60,
    blockDuration: 5 * 60,
    inMemoryBlockOnConsumed: isDev ? 120 : 50,
    inMemoryBlockDuration: 5 * 60,
    errorMessage: "Too many failed sign-in attempts from your network. Please wait a few minutes or reset your password.",
  },

  /**
   * 1.0b Per-(IP + Email) Failed Customer Login Limiter
   * Protects individual accounts from brute-force without affecting other users on the same IP.
   * Cleared automatically on successful sign-in.
   */
  LOGIN_FAILURE: {
    keyPrefix: isDev ? "rl_login_fail_v2_dev" : "rl_login_fail_v2",
    points: isDev ? 20 : 8,
    duration: 15 * 60,
    blockDuration: 5 * 60,
    inMemoryBlockOnConsumed: isDev ? 40 : 16,
    inMemoryBlockDuration: 5 * 60,
    errorMessage: "Too many incorrect password attempts for this account. Please wait a few minutes or use Forgot Password.",
  },

  /**
   * 1.1 Dedicated Admin Authentication IP Safety Ceiling (Failed Attempts Only)
   * Protects: /api/v1/auth/login?scope=admin
   */
  ADMIN_AUTH: {
    keyPrefix: isDev ? "rl_admin_auth_v2_dev" : "rl_admin_auth_v2",
    points: isDev ? 40 : 20,
    duration: 15 * 60,
    blockDuration: 15 * 60,
    inMemoryBlockOnConsumed: isDev ? 80 : 40,
    inMemoryBlockDuration: 15 * 60,
    errorMessage: "Too many failed admin sign-in attempts from this network. Please wait a few minutes and try again.",
  },

  /**
   * 1.1b Per-(IP + Email) Failed Admin Login Limiter
   */
  ADMIN_LOGIN_FAILURE: {
    keyPrefix: isDev ? "rl_admin_login_fail_v2_dev" : "rl_admin_login_fail_v2",
    points: isDev ? 15 : 8,
    duration: 15 * 60,
    blockDuration: 15 * 60,
    inMemoryBlockOnConsumed: isDev ? 30 : 16,
    inMemoryBlockDuration: 15 * 60,
    errorMessage: "Too many incorrect admin password attempts for this account. Please wait a few minutes and try again.",
  },

  /**
   * 1.1c Registration Limiter (Isolated from Login)
   * Protects: /api/v1/auth/register (OTP verification already enforces 5 attempts per email)
   */
  REGISTER: {
    keyPrefix: isDev ? "rl_register_v2_dev" : "rl_register_v2",
    points: isDev ? 60 : 25,
    duration: 15 * 60,
    inMemoryBlockOnConsumed: isDev ? 120 : 50,
    inMemoryBlockDuration: 60,
    errorMessage: "Too many registration attempts right now. Please wait a moment and try again.",
  },

  /**
   * 1.1d Password Reset Submission Limiter (Isolated from Login)
   * Protects: /api/v1/auth/reset-password
   */
  RESET_PASSWORD: {
    keyPrefix: isDev ? "rl_reset_pwd_v2_dev" : "rl_reset_pwd_v2",
    points: isDev ? 40 : 15,
    duration: 15 * 60,
    inMemoryBlockOnConsumed: isDev ? 80 : 30,
    inMemoryBlockDuration: 60,
    errorMessage: "Too many password reset attempts right now. Please wait a moment and try again.",
  },

  /**
   * 1.2 Registration Email OTP Limiter
   * Protects: /api/v1/auth/send-register-otp (per-email 60s cooldown + 5/15m cap is also enforced)
   */
  REGISTER_OTP: {
    keyPrefix: isDev ? "rl_reg_otp_v2_dev" : "rl_reg_otp_v2",
    points: isDev ? 60 : 30,
    duration: 15 * 60,
    inMemoryBlockOnConsumed: isDev ? 120 : 60,
    inMemoryBlockDuration: 60,
    errorMessage: "Too many verification code requests right now. Please wait a moment and try again.",
  },

  /**
   * 1.3 Checkout Email Lookup Limiter
   * Protects: /api/v1/auth/check-email
   */
  CHECK_EMAIL: {
    keyPrefix: isDev ? "rl_check_email_v2_dev" : "rl_check_email_v2",
    points: isDev ? 60 : 20,
    duration: 15 * 60,
    inMemoryBlockOnConsumed: isDev ? 120 : 40,
    inMemoryBlockDuration: 60,
    errorMessage: "Too many email checks right now. Please wait a moment before trying again.",
  },

  /**
   * 1.4 Forgot Password / Password Reset Link Limiter
   * Protects: /api/v1/auth/forgot-password
   */
  FORGOT_PASSWORD: {
    keyPrefix: isDev ? "rl_forgot_pwd_v2_dev" : "rl_forgot_pwd_v2",
    points: isDev ? 30 : 10,
    duration: 15 * 60,
    inMemoryBlockOnConsumed: isDev ? 60 : 20,
    inMemoryBlockDuration: 60,
    errorMessage: "Too many password reset requests right now. Please wait a moment before trying again.",
  },

  /**
   * 2. Checkout & Order Creation Limiter
   * Protects: /api/v1/orders (POST) — keyed by userId when signed in, else IP
   */
  ORDER: {
    keyPrefix: isDev ? "rl_order_v2_dev" : "rl_order_v2",
    points: isDev ? 60 : 20,
    duration: 60,
    inMemoryBlockOnConsumed: isDev ? 120 : 40,
    inMemoryBlockDuration: 30,
    errorMessage: "Too many checkout attempts. Please wait a moment before trying again.",
  },

  /**
   * 3. S3 Media Upload Limiter
   * Protects: /api/v1/upload/* (Admin bulk uploads) — keyed by admin userId
   */
  UPLOAD: {
    keyPrefix: isDev ? "rl_upload_v2_dev" : "rl_upload_v2",
    points: isDev ? 2000 : 1000,
    duration: 60,
    errorMessage: "Upload rate limit exceeded. Please wait a moment before uploading more images.",
  },

  /**
   * 4a. Global Baseline API Read Limiter (GET / HEAD)
   * Generous budget so shared family Wi-Fi, CGNAT, and multi-tab browsing never hit limits,
   * with an in-memory DDoS circuit breaker protecting Redis under bot floods.
   */
  GENERAL_API: {
    keyPrefix: isDev ? "rl_general_v2_dev" : "rl_general_v2",
    points: isDev ? 1500 : 600,
    duration: 60,
    inMemoryBlockOnConsumed: isDev ? 2500 : 900,
    inMemoryBlockDuration: 30,
    errorMessage: "Too many requests in a short time. Please wait a few seconds and try again.",
  },

  /**
   * 4b. Global Baseline API Write Limiter (POST / PUT / PATCH / DELETE)
   * Tighter mutation cap stops automated write/spam floods much earlier than read browsing.
   */
  GENERAL_API_WRITE: {
    keyPrefix: isDev ? "rl_general_write_v2_dev" : "rl_general_write_v2",
    points: isDev ? 400 : 120,
    duration: 60,
    inMemoryBlockOnConsumed: isDev ? 600 : 180,
    inMemoryBlockDuration: 30,
    errorMessage: "Too many actions submitted in a short time. Please wait a few seconds and try again.",
  },

  /**
   * 5. Shipping Serviceability Limiter
   */
  SHIPPING_SERVICEABILITY: {
    keyPrefix: isDev ? "rl_ship_svc_v2_dev" : "rl_ship_svc_v2",
    points: isDev ? 60 : 30,
    duration: 60,
    inMemoryBlockOnConsumed: isDev ? 120 : 60,
    inMemoryBlockDuration: 30,
    errorMessage: "Too many serviceability checks. Please wait a moment before trying again.",
  },

  /**
   * 6. Shipping Rates Limiter
   */
  SHIPPING_RATES: {
    keyPrefix: isDev ? "rl_ship_rates_v2_dev" : "rl_ship_rates_v2",
    points: isDev ? 40 : 20,
    duration: 60,
    inMemoryBlockOnConsumed: isDev ? 80 : 40,
    inMemoryBlockDuration: 30,
    errorMessage: "Too many rate comparison requests. Please wait a moment before trying again.",
  },

  /**
   * 7. Product Review Limiter
   * Protects: POST /api/v1/reviews — keyed by userId when signed in, else IP
   */
  REVIEW: {
    keyPrefix: isDev ? "rl_review_v2_dev" : "rl_review_v2",
    points: isDev ? 60 : 20,
    duration: 15 * 60,
    errorMessage: "Too many review submissions right now. Please wait a moment before submitting another review.",
  },

  /**
   * 8. Payment Verification / S2S Sync Limiter
   * Protects: POST /api/v1/orders/sync-payment & POST /api/v1/orders/verify
   */
  PAYMENT_SYNC: {
    keyPrefix: isDev ? "rl_pay_sync_v2_dev" : "rl_pay_sync_v2",
    points: isDev ? 120 : 60,
    duration: 60,
    errorMessage: "Too many payment status checks. Please wait a few seconds before trying again.",
  },

  /**
   * 9. Contact CAPTCHA Refresh Limiter (Isolated from Contact Form Submissions)
   * Protects: GET /api/v1/contact/captcha
   */
  CONTACT_CAPTCHA: {
    keyPrefix: isDev ? "rl_contact_captcha_v2_dev" : "rl_contact_captcha_v2",
    points: isDev ? 120 : 60,
    duration: 15 * 60,
    errorMessage: "Too many verification puzzle refreshes. Please wait a moment and try again.",
  },

  /**
   * 10. Contact Form & Customer Care Inquiry Limiter
   * Protects: POST /api/v1/contact
   */
  CONTACT: {
    keyPrefix: isDev ? "rl_contact_v2_dev" : "rl_contact_v2",
    points: isDev ? 30 : 15,
    duration: 15 * 60,
    errorMessage: "Too many support inquiries submitted right now. Please wait a moment before submitting another.",
  },

  /**
   * 11. Search & Autocomplete Scraper Protection
   * Allows 3 requests/sec sustained for fast typing while protecting Meilisearch/MongoDB from scrapers.
   */
  SEARCH: {
    keyPrefix: isDev ? "rl_search_v2_dev" : "rl_search_v2",
    points: isDev ? 400 : 180,
    duration: 60,
    inMemoryBlockOnConsumed: isDev ? 800 : 300,
    inMemoryBlockDuration: 30,
    errorMessage: "Too many search requests right now. Please wait a few seconds and try again.",
  },

  /**
   * 12. Newsletter Subscription Anti-Spam Limiter
   */
  NEWSLETTER: {
    keyPrefix: isDev ? "rl_newsletter_v2_dev" : "rl_newsletter_v2",
    points: isDev ? 40 : 15,
    duration: 15 * 60,
    inMemoryBlockOnConsumed: isDev ? 80 : 30,
    inMemoryBlockDuration: 60,
    errorMessage: "Too many newsletter requests right now. Please wait a moment before trying again.",
  },

  /**
   * 12b. RFC 8058 One-Click Unsubscribe Limiter
   * Higher threshold because Gmail/Yahoo/Apple Mail proxy one-click POSTs from shared IP ranges.
   */
  NEWSLETTER_UNSUBSCRIBE: {
    keyPrefix: isDev ? "rl_newsletter_unsub_dev" : "rl_newsletter_unsub",
    points: isDev ? 200 : 120,
    duration: 15 * 60,
    inMemoryBlockOnConsumed: isDev ? 400 : 240,
    inMemoryBlockDuration: 30,
    errorMessage: "Too many unsubscribe requests right now. Please retry shortly.",
  },

  /**
   * 13. Coupon Validation Brute-Force Protection
   * Prevents automated coupon code guessing while allowing plenty of retries at checkout.
   */
  COUPON_VALIDATE: {
    keyPrefix: isDev ? "rl_coupon_val_v2_dev" : "rl_coupon_val_v2",
    points: isDev ? 60 : 30,
    duration: 15 * 60,
    errorMessage: "Too many coupon code attempts. Please wait a moment before trying another code.",
  },
} as const;

export type RateLimitTier = keyof typeof RATE_LIMIT_CONFIG;
