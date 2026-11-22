export const SUPPORTED_CURRENCIES = ["NGN"] as const;

export type SupportedCurrency = (typeof SUPPORTED_CURRENCIES)[number];

export const DEFAULT_CURRENCY: SupportedCurrency = "NGN";

export const EVENT_CATEGORIES = [
  "Concerts",
  "Rave Party",
  "Festivals",
  "Private Events",
  "Comedy",
  "Corporate Events",
] as const;

export type EventCategory = (typeof EVENT_CATEGORIES)[number];

export const APP_CONFIG = {
  name: "JMBTicket",
  description: "Modern, Secure Event Ticketing Platform",
  version: "1.0.0-foundation",
  defaultCurrency: DEFAULT_CURRENCY,
  supportedCurrencies: SUPPORTED_CURRENCIES,
  maxTicketsPerBooking: 20,
  bookingHoldMinutes: 15,
} as const;

export const HTTP_STATUS = {
  OK: 200,
  CREATED: 201,
  BAD_REQUEST: 400,
  UNAUTHORIZED: 401,
  FORBIDDEN: 403,
  NOT_FOUND: 404,
  CONFLICT: 409,
  UNPROCESSABLE_ENTITY: 422,
  INTERNAL_SERVER_ERROR: 500,
} as const;
