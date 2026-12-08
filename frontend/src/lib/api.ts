// The one contract: endpoint paths and request types come from the generated
// route manifest (xano/routes.gen.ts), response *types* from the query defs via
// `import type`. Never hand-type a URL or a request body.

import type { InferResponse } from "@xano/sdk";
import type {
  login as loginQuery,
  me as meQuery,
  listCarParks as listCarParksQuery,
  quote as quoteQuery,
  startSession as startSessionQuery,
  mySessions as mySessionsQuery,
  extendSession as extendSessionQuery,
  endSession as endSessionQuery,
  checkPlateQuery,
} from "../../../xano/api.js";
import { ROUTES, routePath, routeQuery, routeUrl, type RouteInputs, type RouteName } from "../../../xano/routes.gen.js";

// Types the global the deploy injects. `undefined` in dev.
declare global {
  interface Window {
    XANO_HOST?: string;
  }
}

/**
 * The deployed Xano backend's base URL. Injected as `window.XANO_HOST` by a deploy,
 * or read from `VITE_XANO_HOST` in dev.
 */
export const XANO_HOST: string =
  (typeof window !== "undefined" && window.XANO_HOST) || import.meta.env.VITE_XANO_HOST || "";

export type AuthResult = InferResponse<typeof loginQuery>;
export type User = InferResponse<typeof meQuery>;
export type CarPark = InferResponse<typeof listCarParksQuery>[number];
export type Quote = InferResponse<typeof quoteQuery>;
export type PaymentResult = InferResponse<typeof startSessionQuery>;
export type Ticket = InferResponse<typeof mySessionsQuery>[number];
export type ExtendResult = InferResponse<typeof extendSessionQuery>;
export type EndedTicket = InferResponse<typeof endSessionQuery>;
export type PlateCheck = InferResponse<typeof checkPlateQuery>;

// ── Session token ───────────────────────────────────────────────────────────

const TOKEN_KEY = "payandpark.token";

export function getToken(): string | null {
  try {
    return localStorage.getItem(TOKEN_KEY);
  } catch {
    return null;
  }
}

export function setToken(token: string | null) {
  try {
    if (token) localStorage.setItem(TOKEN_KEY, token);
    else localStorage.removeItem(TOKEN_KEY);
  } catch {
    /* storage unavailable: the session lasts until the tab closes */
  }
}

/** An error the backend answered, with its human-readable message. */
export class ApiError extends Error {
  constructor(
    message: string,
    readonly status: number,
  ) {
    super(message);
  }
}

async function request<T>(name: RouteName, path: string, body?: unknown): Promise<T> {
  const headers: Record<string, string> = {};
  const token = getToken();
  if (token) headers.authorization = `Bearer ${token}`;
  if (body !== undefined) headers["content-type"] = "application/json";
  let res: Response;
  try {
    res = await fetch(routeUrl(path, XANO_HOST), {
      method: ROUTES[name].verb,
      headers,
      body: body === undefined ? undefined : JSON.stringify(body),
    });
  } catch {
    throw new ApiError("Can't reach the server. Check your connection and try again.", 0);
  }
  if (!res.ok) {
    let message = "Something went wrong. Please try again.";
    try {
      const data = await res.json();
      if (data?.message) message = data.message;
    } catch {
      /* not JSON */
    }
    throw new ApiError(message, res.status);
  }
  return res.json() as Promise<T>;
}

function withQuery(path: string, query: string) {
  if (!query) return path;
  return path + (query.startsWith("?") ? query : `?${query}`);
}

/** Plates travel upper-case with only letters and digits, as the backend stores them. */
export function normalisePlate(plate: string) {
  return plate.toUpperCase().replace(/[^A-Z0-9]/g, "");
}

// ── Endpoints ───────────────────────────────────────────────────────────────

export const api = {
  signup: (body: RouteInputs["POST auth/signup"]) =>
    request<AuthResult>("POST auth/signup", routePath("POST auth/signup"), body),

  login: (body: RouteInputs["POST auth/login"]) =>
    request<AuthResult>("POST auth/login", routePath("POST auth/login"), body),

  me: () => request<User>("GET auth/me", routePath("GET auth/me")),

  carParks: () => request<CarPark[]>("GET car_parks", routePath("GET car_parks")),

  quote: (input: RouteInputs["GET car_parks/{car_park_id}/quote"]) =>
    request<Quote>(
      "GET car_parks/{car_park_id}/quote",
      withQuery(
        routePath("GET car_parks/{car_park_id}/quote", { car_park_id: input.car_park_id }),
        routeQuery("GET car_parks/{car_park_id}/quote", input),
      ),
    ),

  pay: (body: RouteInputs["POST sessions"]) =>
    request<PaymentResult>("POST sessions", routePath("POST sessions"), body),

  tickets: () => request<Ticket[]>("GET sessions", routePath("GET sessions")),

  extend: ({ session_id, ...body }: RouteInputs["POST sessions/{session_id}/extend"]) =>
    request<ExtendResult>(
      "POST sessions/{session_id}/extend",
      routePath("POST sessions/{session_id}/extend", { session_id }),
      body,
    ),

  end: ({ session_id }: RouteInputs["POST sessions/{session_id}/end"]) =>
    request<EndedTicket>("POST sessions/{session_id}/end", routePath("POST sessions/{session_id}/end", { session_id }), {}),

  checkPlate: (input: RouteInputs["GET check/{plate}"]) => {
    const plate = normalisePlate(input.plate);
    const query = input.car_park_id ? routeQuery("GET check/{plate}", { plate, car_park_id: input.car_park_id }) : "";
    return request<PlateCheck>("GET check/{plate}", withQuery(routePath("GET check/{plate}", { plate }), query));
  },
};

// ── Formatting ──────────────────────────────────────────────────────────────

const money = new Intl.NumberFormat(undefined, { style: "currency", currency: "GBP" });
export const formatMoney = (cents: number) => money.format(cents / 100);

export function formatDuration(minutes: number) {
  const h = Math.floor(minutes / 60);
  const m = Math.round(minutes % 60);
  if (h === 0) return `${m} min`;
  if (m === 0) return `${h} hr`;
  return `${h} hr ${m} min`;
}

export const formatTime = (ms: number) =>
  new Date(ms).toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" });

export const formatDate = (ms: number) =>
  new Date(ms).toLocaleDateString(undefined, { weekday: "short", day: "numeric", month: "short" });

/** A ticket is running while it is active and its time has not run out. */
export const isRunning = (t: { status: string; ends_at: number }, now = Date.now()) =>
  t.status === "active" && t.ends_at > now;
