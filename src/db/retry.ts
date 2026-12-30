const TRANSIENT_ERROR_CODES = new Set([
  "UND_ERR_CONNECT_TIMEOUT",
  "UND_ERR_SOCKET",
  "UND_ERR_HEADERS_TIMEOUT",
  "UND_ERR_BODY_TIMEOUT",
  "ECONNRESET",
  "ETIMEDOUT",
  "EAI_AGAIN",
  "ENOTFOUND",
  "EPIPE",
]);

const TRANSIENT_MESSAGE_PATTERNS = [
  "fetch failed",
  "socket hang up",
  "network error",
  "econnreset",
  "etimedout",
  "connect timeout",
];

/**
 * Returns true if an error (or its nested `cause`) represents a transient network/socket failure.
 */
export function isTransientNetworkError(error: unknown): boolean {
  if (!error || typeof error !== "object") return false;

  const err = error as { message?: unknown; code?: unknown; cause?: unknown };
  const code = typeof err.code === "string" ? err.code : "";
  if (TRANSIENT_ERROR_CODES.has(code)) return true;

  const message = typeof err.message === "string" ? err.message.toLowerCase() : "";
  if (TRANSIENT_MESSAGE_PATTERNS.some((pattern) => message.includes(pattern))) {
    return true;
  }

  if (err.cause && typeof err.cause === "object") {
    return isTransientNetworkError(err.cause);
  }

  return false;
}

/**
 * Checks whether a SQL statement is read-only and therefore safe to retry automatically.
 */
export function isReadOnlySql(sqlStr: string): boolean {
  const normalized = sqlStr.trim().toLowerCase();
  return (
    normalized.startsWith("select ") ||
    normalized.startsWith("with ") ||
    normalized.startsWith("pragma ") ||
    normalized.startsWith("explain ")
  );
}

/**
 * Retries an async operation on transient network errors using exponential backoff.
 */
export async function withTransientRetry<T>(
  fn: () => Promise<T>,
  options: { maxRetries?: number; baseDelayMs?: number } = {}
): Promise<T> {
  const maxRetries = options.maxRetries ?? 2;
  const baseDelayMs = options.baseDelayMs ?? 300;

  let lastError: unknown;
  for (let attempt = 0; attempt <= maxRetries; attempt++) {
    try {
      return await fn();
    } catch (error) {
      lastError = error;
      if (!isTransientNetworkError(error) || attempt === maxRetries) {
        throw error;
      }
      const delayMs = baseDelayMs * Math.pow(2, attempt);
      await new Promise((resolve) => setTimeout(resolve, delayMs));
    }
  }

  throw lastError;
}
