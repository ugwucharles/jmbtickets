import { NextResponse } from "next/server";
import { ZodError } from "zod";
import { Prisma } from "@prisma/client";
import { AppError } from "./api-error";
import { apiError } from "./api-response";

export function handleApiError(error: unknown): NextResponse {
  // 1. Domain / Application Custom Errors
  if (error instanceof AppError) {
    const res = apiError(error.message, error.statusCode, error.code, error.details);
    if (
      error.statusCode === 429 &&
      error.details &&
      typeof error.details === "object" &&
      "retryAfter" in error.details &&
      typeof (error.details as { retryAfter?: unknown }).retryAfter === "number"
    ) {
      res.headers.set(
        "Retry-After",
        String((error.details as { retryAfter: number }).retryAfter)
      );
    }
    return res;
  }

  // 2. Malformed JSON Body SyntaxError
  if (error instanceof SyntaxError) {
    return apiError(
      "Malformed JSON payload in request body.",
      400,
      "INVALID_JSON"
    );
  }

  // 3. Zod Validation Errors
  if (error instanceof ZodError) {
    const formattedErrors = error.errors.map((err) => ({
      field: err.path.join("."),
      message: err.message,
      rule: err.code,
    }));
    return apiError(
      "Request validation failed",
      422,
      "VALIDATION_ERROR",
      formattedErrors
    );
  }

  // 3. Prisma Database Errors
  if (error instanceof Prisma.PrismaClientKnownRequestError) {
    switch (error.code) {
      case "P2002": {
        return apiError(
          "A record with these details already exists.",
          409,
          "RECORD_ALREADY_EXISTS"
        );
      }
      case "P2025": {
        return apiError(
          "Requested record was not found.",
          404,
          "RECORD_NOT_FOUND"
        );
      }
      default:
        return apiError(
          "Database operation failed.",
          500,
          `DATABASE_ERROR_${error.code}`
        );
    }
  }

  // 4. Fallback unknown error
  const message =
    process.env.NODE_ENV === "production"
      ? "An unexpected internal server error occurred."
      : error instanceof Error
      ? error.message
      : "Unknown error occurred";

  console.error("Unhandled API error:", error);

  return apiError(message, 500, "INTERNAL_SERVER_ERROR");
}

export function withErrorHandler<T extends (...args: never[]) => Promise<NextResponse>>(
  handler: T
): T {
  return (async (...args: Parameters<T>) => {
    try {
      return await handler(...args);
    } catch (error) {
      return handleApiError(error);
    }
  }) as T;
}
