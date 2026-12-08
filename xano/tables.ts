import { table, f, seedFile } from "@xano/sdk";

const MIN = 60_000;
const now = Date.now();

/** Drivers who pay to park, and attendants who check plates. */
export const users = table({
  name: "users",
  auth: true,
  schema: {
    name: f.text({ required: true, methods: ["trim"] }),
    email: f.email({ required: true, methods: ["trim", "lower"] }),
    password: f.password(),
    role: f.enum(["driver", "attendant"], { default: "driver" }),
  },
  index: [{ type: "unique", fields: [{ name: "email" }] }],
  seed: seedFile("./seed/users.json", import.meta.url),
});

/** A car park and what it costs to stay there. */
export const carParks = table({
  name: "car_parks",
  schema: {
    name: f.text({ required: true }),
    address: f.text(),
    zone_code: f.text({ required: true }),
    hourly_rate_cents: f.int({ required: true }),
    max_hours: f.int({ required: true }),
    spaces: f.int(),
  },
  seed: seedFile("./seed/car_parks.json", import.meta.url),
});

/** One paid stay: a plate parked in a car park until `ends_at`. */
export const parkingSessions = table({
  name: "parking_sessions",
  schema: {
    user: f.tableRef(users, { required: true }),
    car_park: f.tableRef(carParks, { required: true }),
    plate: f.text({ required: true }),
    starts_at: f.timestamp({ required: true }),
    ends_at: f.timestamp({ required: true }),
    total_paid_cents: f.int({ required: true }),
    status: f.enum(["active", "ended"], { default: "active" }),
  },
  index: [{ type: "btree", fields: [{ name: "plate" }] }, { type: "btree", fields: [{ name: "user" }] }],
  // Times are relative to the build, so the sample tickets are always current.
  seed: [
    { id: 1, user: 1, car_park: 1, plate: "AB12CDE", starts_at: now - 40 * MIN, ends_at: now + 80 * MIN, total_paid_cents: 500, status: "active" },
    { id: 2, user: 1, car_park: 2, plate: "AB12CDE", starts_at: now - 3 * 24 * 60 * MIN, ends_at: now - 3 * 24 * 60 * MIN + 60 * MIN, total_paid_cents: 320, status: "active" },
    { id: 3, user: 1, car_park: 3, plate: "LK70XYZ", starts_at: now - 7 * 24 * 60 * MIN, ends_at: now - 7 * 24 * 60 * MIN + 6 * 60 * MIN, total_paid_cents: 900, status: "ended" },
    { id: 4, user: 2, car_park: 5, plate: "PS19HAH", starts_at: now - 15 * MIN, ends_at: now + 45 * MIN, total_paid_cents: 400, status: "active" },
    { id: 5, user: 2, car_park: 4, plate: "PS19HAH", starts_at: now - 2 * 24 * 60 * MIN, ends_at: now - 2 * 24 * 60 * MIN + 120 * MIN, total_paid_cents: 360, status: "active" },
  ],
});

/** Every card payment: the first payment for a stay, and each extension. */
export const payments = table({
  name: "payments",
  schema: {
    user: f.tableRef(users, { required: true }),
    session: f.tableRef(parkingSessions, { required: true }),
    kind: f.enum(["start", "extend"], { default: "start" }),
    minutes: f.int({ required: true }),
    amount_cents: f.int({ required: true }),
    card_last4: f.text(),
  },
  seed: [
    { id: 1, user: 1, session: 1, kind: "start", minutes: 120, amount_cents: 500, card_last4: "4242" },
    { id: 2, user: 1, session: 2, kind: "start", minutes: 60, amount_cents: 320, card_last4: "4242" },
    { id: 3, user: 1, session: 3, kind: "start", minutes: 360, amount_cents: 900, card_last4: "4242" },
    { id: 4, user: 2, session: 4, kind: "start", minutes: 60, amount_cents: 400, card_last4: "1881" },
    { id: 5, user: 2, session: 5, kind: "start", minutes: 120, amount_cents: 360, card_last4: "1881" },
  ],
});
