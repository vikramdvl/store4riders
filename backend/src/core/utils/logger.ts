import pino from "pino";

const isDev = process.env.NODE_ENV !== "production";

/**
 * Singleton pino logger instance.
 * Uses pino-pretty in development for better readability.
 */
export const logger = pino({
  level: process.env.LOG_LEVEL || "info",
  redact: {
    paths: [
      "password",
      "currentPassword",
      "newPassword",
      "token",
      "accessToken",
      "refreshToken",
      "secret",
      "apiKey",
      "otp",
      "authorization",
      "cookie",
      "*.password",
      "*.currentPassword",
      "*.newPassword",
      "*.token",
      "*.accessToken",
      "*.refreshToken",
      "*.secret",
      "*.apiKey",
      "*.otp",
      "*.authorization",
      "*.cookie",
      "req.headers.authorization",
      "req.headers.cookie",
      "headers.authorization",
      "headers.cookie",
    ],
    censor: "[REDACTED]",
  },
  transport: isDev
    ? {
        target: "pino-pretty",
        options: {
          colorize: true,
          ignore: "pid,hostname",
        },
      }
    : undefined,
});
