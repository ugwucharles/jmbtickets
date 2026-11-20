import { NextResponse } from "next/server";

export interface ApiResponseSuccess<T> {
  success: true;
  data: T;
  meta?: {
    page?: number;
    pageSize?: number;
    total?: number;
    [key: string]: unknown;
  };
}

export interface ApiResponseError {
  success: false;
  error: {
    message: string;
    code: string;
    details?: unknown;
  };
}

export type ApiResponse<T> = ApiResponseSuccess<T> | ApiResponseError;

function jsonResponse<T>(payload: T, status: number): NextResponse<T> {
  const body = JSON.stringify(payload, (_key, val) =>
    typeof val === "bigint" ? val.toString() : val
  );
  return new NextResponse(body, {
    status,
    headers: { "content-type": "application/json" },
  }) as NextResponse<T>;
}

export function apiSuccess<T>(
  data: T,
  meta?: ApiResponseSuccess<T>["meta"],
  status = 200
): NextResponse<ApiResponseSuccess<T>> {
  return jsonResponse(
    {
      success: true,
      data,
      ...(meta ? { meta } : {}),
    },
    status
  );
}

export function apiError(
  message: string,
  statusCode = 500,
  code = "INTERNAL_SERVER_ERROR",
  details?: unknown
): NextResponse<ApiResponseError> {
  return jsonResponse(
    {
      success: false,
      error: {
        message,
        code,
        ...(details ? { details } : {}),
      },
    },
    statusCode
  );
}
