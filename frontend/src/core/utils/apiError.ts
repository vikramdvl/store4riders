import { formatRateLimitMessage } from "@store4riders/shared-utils";

export interface ApiErrorInfo {
  message: string;
  statusCode: number | null;
  retryAfterSeconds: number | null;
  isRateLimited: boolean;
}

const TECHNICAL_ERROR_PATTERN =
  /(?:AxiosError|Request failed with status code|timeout of \d+ms|Network Error|ECONNREFUSED|ENOTFOUND|ETIMEDOUT|ERR_[A-Z_]+|TypeError:|ReferenceError:|SyntaxError:|CastError|MongoServerError|MongooseError|stack|at\s+\S+\s*\()/i;

function sanitizeUserErrorMessage(raw: unknown, fallbackMessage: string): string {
  if (typeof raw !== "string") return fallbackMessage;
  const trimmed = raw.trim();
  if (!trimmed || TECHNICAL_ERROR_PATTERN.test(trimmed)) {
    return fallbackMessage;
  }
  return trimmed;
}

/**
 * Extracts a clean, user-facing error message (never raw console/technical errors)
 * and any Retry-After countdown from Axios/API errors across the entire site.
 */
export function extractApiErrorInfo(
  error: any,
  fallbackMessage = "Something went wrong. Please try again."
): ApiErrorInfo {
  const statusCode =
    typeof error?.response?.status === "number" ? error.response.status : null;

  const isNetworkFailure =
    !error?.response &&
    (error?.code === "ERR_NETWORK" ||
      error?.code === "ECONNABORTED" ||
      error?.message === "Network Error");

  const effectiveFallback = isNetworkFailure
    ? "Connection failed. Please check your internet and try again."
    : statusCode !== null && statusCode >= 500
    ? "Something went wrong on our end. Please try again shortly."
    : fallbackMessage;

  const serverMessage =
    error?.response?.data?.error || error?.response?.data?.message;
  const cleanMessage = sanitizeUserErrorMessage(serverMessage, effectiveFallback);

  const rawBodyRetry = error?.response?.data?.retryAfterSeconds;
  const rawHeaderRetry = error?.response?.headers?.["retry-after"];
  const parsedRetry =
    typeof rawBodyRetry === "number" && Number.isFinite(rawBodyRetry) && rawBodyRetry > 0
      ? Math.ceil(rawBodyRetry)
      : typeof rawHeaderRetry === "string" && /^\d+$/.test(rawHeaderRetry.trim())
      ? Math.max(1, parseInt(rawHeaderRetry.trim(), 10))
      : null;

  const isRateLimited = statusCode === 429 || (parsedRetry !== null && parsedRetry > 0);
  const message = isRateLimited
    ? formatRateLimitMessage(cleanMessage, parsedRetry)
    : cleanMessage;

  return {
    message,
    statusCode,
    retryAfterSeconds: parsedRetry,
    isRateLimited,
  };
}
