import { NextResponse } from "next/server";
import { ZodError } from "zod";
import { logEvent, withCorrelationHeader } from "@/lib/observability/logger";

export interface ApiErrorContext {
  correlationId?: string;
  orgId?: string;
  route?: string;
}

function finalizeErrorResponse(
  res: NextResponse,
  context?: ApiErrorContext
): NextResponse {
  return context?.correlationId
    ? withCorrelationHeader(res, context.correlationId)
    : res;
}

export function handleApiError(
  err: unknown,
  context?: ApiErrorContext
): NextResponse {
  if (err instanceof ZodError) {
    return finalizeErrorResponse(
      NextResponse.json(
        {
          error: "Validation failed",
          details: err.issues.map((i) => ({
            path: i.path.join("."),
            message: i.message,
          })),
        },
        { status: 400 }
      ),
      context
    );
  }

  if (err instanceof Error) {
    if (err.message.startsWith("UNAUTHORIZED:")) {
      return finalizeErrorResponse(
        NextResponse.json(
          { error: err.message.replace("UNAUTHORIZED:", "").trim() },
          { status: 401 }
        ),
        context
      );
    }
    if (err.message.startsWith("FORBIDDEN:")) {
      logEvent("warn", "api.forbidden", {
        correlationId: context?.correlationId,
        orgId: context?.orgId,
        route: context?.route,
        status: 403,
      });
      return finalizeErrorResponse(
        NextResponse.json(
          { error: err.message.replace("FORBIDDEN:", "").trim() },
          { status: 403 }
        ),
        context
      );
    }
    if (err.message.startsWith("NOT_FOUND:")) {
      return finalizeErrorResponse(
        NextResponse.json(
          { error: err.message.replace("NOT_FOUND:", "").trim() },
          { status: 404 }
        ),
        context
      );
    }
    if (err.message.startsWith("INVALID_INPUT:")) {
      return finalizeErrorResponse(
        NextResponse.json(
          { error: err.message.replace("INVALID_INPUT:", "").trim() },
          { status: 400 }
        ),
        context
      );
    }
    if (err.message.startsWith("CONFLICT:")) {
      return finalizeErrorResponse(
        NextResponse.json(
          { error: err.message.replace("CONFLICT:", "").trim() },
          { status: 409 }
        ),
        context
      );
    }
    if (err.message.startsWith("SERVICE_UNAVAILABLE:")) {
      logEvent("error", "api.service_unavailable", {
        correlationId: context?.correlationId,
        orgId: context?.orgId,
        route: context?.route,
        status: 503,
      });
      return finalizeErrorResponse(
        NextResponse.json(
          { error: err.message.replace("SERVICE_UNAVAILABLE:", "").trim() },
          {
            status: 503,
            headers: { "Retry-After": "5", "Cache-Control": "no-store" },
          }
        ),
        context
      );
    }
    // Log only structured safe error classification; never log raw message, credentials, or tokens
    logEvent("error", "api.error", {
      correlationId: context?.correlationId,
      orgId: context?.orgId,
      route: context?.route,
      status: 500,
      errorName: err.name || "Error",
    });
  } else {
    logEvent("error", "api.error", {
      correlationId: context?.correlationId,
      orgId: context?.orgId,
      route: context?.route,
      status: 500,
      errorName: "UnknownError",
    });
  }

  return finalizeErrorResponse(
    NextResponse.json(
      { error: "Unable to complete request." },
      { status: 500 }
    ),
    context
  );
}
