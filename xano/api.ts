import { apiGroup, query, input, s, c, ref, inp, auth, expr, col, guard } from "@xano/sdk";
import { users, carParks, parkingSessions } from "./tables.js";
import { quotePrice, payForParking, extendParking, endParking, checkPlate } from "./functions.js";

export const parkingApi = apiGroup({ name: "parking", canonical: "parking" });

const publicUser = ["id", "name", "email", "role"] as const;

// ── Sign-up and sign-in ─────────────────────────────────────────────────────

export const signup = query({
  name: "auth/signup",
  verb: "POST",
  apiGroup: parkingApi,
  input: {
    name: input.text({ required: true, methods: ["trim", "min:1"] }),
    email: input.email({ required: true, methods: ["lower"] }),
    password: input.text({ required: true, sensitive: true, methods: ["min:8"] }),
  },
  stack: [
    s.db.has({ table: users, fieldName: "email", fieldValue: inp("email"), as: "taken" }),
    s.precondition({
      expr: expr(ref("taken"), "=", c.bool(false)),
      error_type: "badrequest",
      error: c.text("An account with that email already exists. Sign in instead."),
    }),
    s.db.add({
      table: users,
      row: { name: inp("name"), email: inp("email"), password: inp("password"), role: "driver" },
      output: [...publicUser],
      as: "user",
    }),
    s.security.create_auth_token({ table: users, id: ref("user.id"), as: "token" }),
  ],
  response: { token: ref("token"), user: ref("user") },
});

export const login = query({
  name: "auth/login",
  verb: "POST",
  apiGroup: parkingApi,
  input: {
    email: input.email({ required: true, methods: ["lower"] }),
    password: input.text({ required: true, sensitive: true }),
  },
  stack: [
    s.db.get({ table: users, fieldName: "email", fieldValue: inp("email"), output: [...publicUser, "password"], as: "u" }),
    s.precondition({
      expr: expr(ref("u", { safe: true }), "!=", c.null()),
      error_type: "unauthorized",
      error: c.text("Wrong email or password."),
    }),
    s.security.check_password({ text_password: inp("password"), hash_password: ref("u.password"), as: "ok" }),
    s.precondition({
      expr: expr(ref("ok"), "=", c.bool(true)),
      error_type: "unauthorized",
      error: c.text("Wrong email or password."),
    }),
    s.db.get({ table: users, fieldValue: ref("u.id"), output: [...publicUser], as: "user" }),
    s.security.create_auth_token({ table: users, id: ref("u.id"), as: "token" }),
  ],
  response: { token: ref("token"), user: ref("user") },
});

export const me = query({
  name: "auth/me",
  verb: "GET",
  apiGroup: parkingApi,
  auth: users,
  stack: [
    s.db.get({ table: users, fieldValue: auth("id"), output: [...publicUser], as: "user" }),
    guard.found("user", { errorType: "unauthorized", message: "Please sign in again." }),
  ],
  response: ref("user"),
});

// ── Car parks ───────────────────────────────────────────────────────────────

export const listCarParks = query({
  name: "car_parks",
  verb: "GET",
  apiGroup: parkingApi,
  stack: [s.db.query({ table: carParks, sort: [{ sortBy: "name", dir: "asc" }], as: "parks" })],
  response: ref("parks"),
});

export const quote = query({
  name: "car_parks/{car_park_id}/quote",
  verb: "GET",
  apiGroup: parkingApi,
  input: {
    car_park_id: input.int({ required: true }),
    minutes: input.int({ required: true }),
  },
  stack: [
    s.function.run({
      fn: quotePrice,
      input: { car_park_id: inp("car_park_id"), minutes: inp("minutes") },
      as: "quote",
    }),
  ],
  response: ref("quote"),
});

// ── A driver's tickets ──────────────────────────────────────────────────────

export const startSession = query({
  name: "sessions",
  verb: "POST",
  apiGroup: parkingApi,
  auth: users,
  input: {
    car_park_id: input.int({ required: true }),
    plate: input.text({ required: true }),
    minutes: input.int({ required: true }),
    card_number: input.text({ required: true, sensitive: true }),
  },
  stack: [
    s.function.run({
      fn: payForParking,
      input: {
        user_id: auth("id"),
        car_park_id: inp("car_park_id"),
        plate: inp("plate"),
        minutes: inp("minutes"),
        card_number: inp("card_number"),
      },
      as: "result",
    }),
  ],
  response: ref("result"),
});

export const mySessions = query({
  name: "sessions",
  verb: "GET",
  apiGroup: parkingApi,
  auth: users,
  stack: [
    s.db.query({
      table: parkingSessions,
      where: expr(col("user"), "=", auth("id")),
      bind: [{ table: carParks, as: "cp", where: expr(col("car_park"), "=", col("cp.id")) }],
      eval: [
        { name: "cp.name", as: "car_park_name" },
        { name: "cp.zone_code", as: "zone_code" },
        { name: "cp.max_hours", as: "max_hours" },
      ],
      sort: [{ sortBy: "starts_at", dir: "desc" }],
      as: "sessions",
    }),
  ],
  response: ref("sessions"),
});

export const extendSession = query({
  name: "sessions/{session_id}/extend",
  verb: "POST",
  apiGroup: parkingApi,
  auth: users,
  input: {
    session_id: input.int({ required: true }),
    minutes: input.int({ required: true }),
    card_number: input.text({ required: true, sensitive: true }),
  },
  stack: [
    s.function.run({
      fn: extendParking,
      input: {
        user_id: auth("id"),
        session_id: inp("session_id"),
        minutes: inp("minutes"),
        card_number: inp("card_number"),
      },
      as: "result",
    }),
  ],
  response: ref("result"),
});

export const endSession = query({
  name: "sessions/{session_id}/end",
  verb: "POST",
  apiGroup: parkingApi,
  auth: users,
  input: { session_id: input.int({ required: true }) },
  stack: [
    s.function.run({
      fn: endParking,
      input: { user_id: auth("id"), session_id: inp("session_id") },
      as: "session",
    }),
  ],
  response: ref("session"),
});

// ── Attendants ──────────────────────────────────────────────────────────────

export const checkPlateQuery = query({
  name: "check/{plate}",
  verb: "GET",
  apiGroup: parkingApi,
  auth: users,
  input: {
    plate: input.text({ required: true }),
    car_park_id: input.int(),
  },
  stack: [
    ...guard.role(users, "attendant", { message: "Only car park attendants can check plates." }),
    s.function.run({
      fn: checkPlate,
      input: { plate: inp("plate"), car_park_id: inp("car_park_id") },
      as: "result",
    }),
  ],
  response: ref("result"),
});

export const queries = [
  signup,
  login,
  me,
  listCarParks,
  quote,
  startSession,
  mySessions,
  extendSession,
  endSession,
  checkPlateQuery,
] as const;
