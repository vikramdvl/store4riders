import { NextResponse } from "next/server";
import { AppError } from "../errors/AppError";
import { ApiResponse } from "../response/ApiResponse";
import { logger } from "../utils/logger";
import { formatRateLimitMessage } from "@store4riders/shared-utils";

export const errorHandler = (error: unknown): NextResponse => {
  if (error instanceof AppError) {
    if (error.statusCode === 500) {
      logger.error("AppError (500):", error.message);
    }
    const retryAfterSeconds = (error as { retryAfterSeconds?: number }).retryAfterSeconds;
    if (error.statusCode === 429 && typeof retryAfterSeconds === "number" && retryAfterSeconds > 0) {
      const roundedRetry = Math.ceil(retryAfterSeconds);
      const formattedMessage = formatRateLimitMessage(error.message, roundedRetry);
      const res = NextResponse.json(
        {
          success: false,
          error: formattedMessage,
          retryAfterSeconds: roundedRetry,
          statusCode: 429,
          timestamp: new Date().toISOString(),
        },
        { status: 429 }
      );
      res.headers.set("Retry-After", String(roundedRetry));
      res.headers.set("Access-Control-Expose-Headers", "Retry-After");
      return res;
    }
    return ApiResponse.error(error.message, error.statusCode);
  }

  // Mongoose CastError (e.g. invalid ObjectId)
  if (error instanceof Error && error.name === "CastError") {
    return ApiResponse.error("Invalid ID format", 400);
  }

  // Mongoose Schema ValidationError
  if (error instanceof Error && error.name === "ValidationError") {
    return ApiResponse.error(error.message, 400);
  }

  // MongoDB Duplicate Key Error (E11000)
  if (typeof error === "object" && error !== null && (error as any).code === 11000) {
    const dupFields = Object.keys((error as any).keyPattern || {});
    const fieldLabel = dupFields[0] || "value";
    return ApiResponse.error(
      `Duplicate ${fieldLabel} already exists. Please use a unique value.`,
      409
    );
  }

  // JWT errors
  if (error instanceof Error && (error.name === "JsonWebTokenError" || error.name === "TokenExpiredError")) {
    return ApiResponse.error("Invalid or expired authentication token", 401);
  }

  // Zod validation errors, if thrown manually or via interceptor
  if (error instanceof Error && error.name === "ZodError") {
    try {
      const parsed = JSON.parse(error.message);
      if (Array.isArray(parsed)) {
        const errorMsg = parsed
          .map((issue: any) => issue.message || `${issue.path?.join(".") || "field"}: invalid`)
          .join(", ");
        return ApiResponse.error(errorMsg, 400);
      }
      return ApiResponse.error(typeof parsed === "string" ? parsed : error.message, 400);
    } catch {
      return ApiResponse.error(error.message, 400);
    }
  }

  logger.error("Unhandled Exception:", error);
  // Production safe: Do not leak internal stack traces or connection errors to clients
  const isProduction = process.env.NODE_ENV === "production";
  const msg = isProduction 
    ? "Internal Server Error" 
    : (error instanceof Error ? error.message : "Internal Server Error");

  return ApiResponse.error(msg, 500);
};
