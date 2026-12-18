import { NextResponse } from "next/server";
import { ZodError } from "zod";

export function handleApiError(err: unknown): NextResponse {
  if (err instanceof ZodError) {
    return NextResponse.json(
      {
        error: "Validation failed",
        details: err.issues.map((i) => ({
          path: i.path.join("."),
          message: i.message,
        })),
      },
      { status: 400 }
    );
  }

  if (err instanceof Error) {
    if (err.message.startsWith("UNAUTHORIZED:")) {
      return NextResponse.json(
        { error: err.message.replace("UNAUTHORIZED:", "").trim() },
        { status: 401 }
      );
    }
    if (err.message.startsWith("FORBIDDEN:")) {
      return NextResponse.json(
        { error: err.message.replace("FORBIDDEN:", "").trim() },
        { status: 403 }
      );
    }
    if (err.message.startsWith("NOT_FOUND:")) {
      return NextResponse.json(
        { error: err.message.replace("NOT_FOUND:", "").trim() },
        { status: 404 }
      );
    }
    if (err.message.startsWith("INVALID_INPUT:")) {
      return NextResponse.json(
        { error: err.message.replace("INVALID_INPUT:", "").trim() },
        { status: 400 }
      );
    }
    if (err.message.startsWith("CONFLICT:")) {
      return NextResponse.json(
        { error: err.message.replace("CONFLICT:", "").trim() },
        { status: 409 }
      );
    }
    // Log only error name/message server-side; never log credentials or tokens
    console.error(`[API Error] ${err.name}: ${err.message}`);
  } else {
    console.error("[API Error] Unknown error");
  }

  return NextResponse.json(
    { error: "Unable to complete request." },
    { status: 500 }
  );
}
