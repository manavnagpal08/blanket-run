import { randomUUID } from "node:crypto";
import { NextResponse } from "next/server";

export type LogLevel = "info" | "warn" | "error";

export interface LogContext {
  correlationId?: string;
  orgId?: string;
  [key: string]: unknown;
}

const CORRELATION_ID_PATTERN = /^[a-zA-Z0-9_-]{8,64}$/;

const REDACTED_KEY_PATTERN =
  /pass(word)?|token|secret|auth(orization)?|cookie|csrf|session|email|phone|mobile|address|volunteerlabel|actor|note|discrepancy|idempotency|key|payloadhash|hash|credential/i;

const MAX_STRING_LENGTH = 256;
const MAX_DEPTH = 4;

export function resolveCorrelationId(request?: Request): string {
  if (request) {
    const incoming =
      request.headers.get("x-correlation-id") ??
      request.headers.get("x-request-id");
    if (incoming && CORRELATION_ID_PATTERN.test(incoming.trim())) {
      return incoming.trim();
    }
  }
  return randomUUID();
}

export function withCorrelationHeader<T extends NextResponse>(
  response: T,
  correlationId: string
): T {
  try {
    response.headers.set("X-Correlation-Id", correlationId);
  } catch {
    // Ignore immutable header errors; never disrupt primary response.
  }
  return response;
}

function sanitizeValue(value: unknown, depth: number): unknown {
  if (value === null || value === undefined) return value;
  if (typeof value === "boolean" || typeof value === "number") {
    return Number.isFinite(value) || typeof value === "boolean" ? value : String(value);
  }
  if (typeof value === "string") {
    const cleaned = value.replace(/[\r\n\t]+/g, " ").trim();
    return cleaned.length > MAX_STRING_LENGTH
      ? `${cleaned.slice(0, MAX_STRING_LENGTH)}...[truncated]`
      : cleaned;
  }
  if (depth >= MAX_DEPTH) return "[truncated]";
  if (Array.isArray(value)) {
    return value.slice(0, 20).map((entry) => sanitizeValue(entry, depth + 1));
  }
  if (typeof value === "object") {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      if (REDACTED_KEY_PATTERN.test(k)) {
        out[k] = "[REDACTED]";
      } else {
        out[k] = sanitizeValue(v, depth + 1);
      }
    }
    return out;
  }
  return String(value);
}

/**
 * Emit a single-line structured JSON log safe for CloudWatch Logs Insights.
 * Never throws and never emits credentials, tokens, or personal information.
 */
export function logEvent(
  level: LogLevel,
  event: string,
  context: LogContext = {}
): void {
  try {
    const sanitized = sanitizeValue(context, 0) as Record<string, unknown>;
    const payload = JSON.stringify({
      timestamp: new Date().toISOString(),
      level,
      service: "blanket-run",
      event,
      ...sanitized,
    });
    if (level === "error") {
      console.error(payload);
    } else if (level === "warn") {
      console.warn(payload);
    } else {
      console.info(payload);
    }
  } catch {
    // Monitoring/logging failures must never interrupt inventory workflows.
  }
}

export function extractTransactionCancellationCodes(err: unknown): string[] {
  if (!err || typeof err !== "object" || !("CancellationReasons" in err)) {
    return [];
  }
  const reasons = (err as { CancellationReasons?: unknown }).CancellationReasons;
  if (!Array.isArray(reasons)) return [];
  return reasons
    .map((r) =>
      r && typeof r === "object" && "Code" in r && typeof r.Code === "string"
        ? r.Code
        : "None"
    )
    .filter((code) => code !== "None");
}
