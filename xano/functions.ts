import { defineFunction, input, s, c, ref, inp, expr, cmp, col, withFilters, fl, obj, guard, statements } from "@xano/sdk";
import { carParks, parkingSessions, payments } from "./tables.js";

const MINUTE_MS = 60_000;

/** Number plates are stored upper-case with no spaces or dashes: "ab12 cde" → "AB12CDE". */
const normalisePlate = (from: ReturnType<typeof inp>) =>
  statements(
    s.set_var("plate", withFilters(c.regex(/[^A-Z0-9]/), fl.regex_replace("", withFilters(from, fl.upper())))),
    s.precondition({
      expr: expr(withFilters(c.regex(/^[A-Z0-9]{2,8}$/), fl.regex_test(ref("plate"))), "=", c.bool(true)),
      error_type: "badrequest",
      error: c.text("Enter a number plate of 2 to 8 letters and numbers."),
    }),
  );

/** Price a stay: at least 15 minutes, at most the car park's limit, rounded up to the cent. */
export const quotePrice = defineFunction({
  name: "quote_price",
  description: "Works out what a stay of `minutes` costs at a car park.",
  input: {
    car_park_id: input.int({ required: true }),
    minutes: input.int({ required: true }),
  },
  stack: [
    s.db.get({ table: carParks, fieldValue: inp("car_park_id"), as: "park" }),
    guard.found("park", { message: "That car park doesn't exist." }),
    s.precondition({
      expr: expr(inp("minutes"), ">=", c.int(15)),
      error_type: "badrequest",
      error: c.text("The shortest stay you can pay for is 15 minutes."),
    }),
    s.precondition({
      expr: expr(inp("minutes"), "<=", withFilters(ref("park.max_hours"), fl.mul(60))),
      error_type: "badrequest",
      error: withFilters(c.text("You can stay at most "), fl.concat(ref("park.max_hours")), fl.concat(" hours at this car park.")),
    }),
    s.set_var(
      "amount_cents",
      withFilters(ref("park.hourly_rate_cents"), fl.mul(inp("minutes")), fl.div(60), fl.ceil(), fl.to_int()),
    ),
  ],
  response: { car_park: ref("park"), minutes: inp("minutes"), amount_cents: ref("amount_cents") },
});

/**
 * Takes a card payment. This is a stand-in for a real card processor: any 16-digit
 * number is accepted, except 4000 0000 0000 0002, which is always declined.
 */
export const chargeCard = defineFunction({
  name: "charge_card",
  description: "Simulated card payment: validates the number and keeps only its last 4 digits.",
  input: {
    card_number: input.text({ required: true, sensitive: true }),
    amount_cents: input.int({ required: true }),
  },
  stack: [
    s.set_var("digits", withFilters(c.regex(/[^0-9]/), fl.regex_replace("", inp("card_number")))),
    s.precondition({
      expr: expr(withFilters(c.regex(/^[0-9]{16}$/), fl.regex_test(ref("digits"))), "=", c.bool(true)),
      error_type: "badrequest",
      error: c.text("Enter a 16-digit card number."),
    }),
    s.precondition({
      expr: expr(ref("digits"), "!=", c.text("4000000000000002")),
      error_type: "badrequest",
      error: c.text("Your card was declined. Try another card."),
    }),
    s.precondition({
      expr: expr(inp("amount_cents"), ">", c.int(0)),
      error_type: "badrequest",
      error: c.text("Nothing to pay."),
    }),
  ],
  response: { card_last4: withFilters(ref("digits"), fl.substr(12, 4)), amount_cents: inp("amount_cents") },
});

/** Pay for a new stay and start the clock. */
export const payForParking = defineFunction({
  name: "pay_for_parking",
  description: "Prices the stay, takes the card payment, and starts a parking session for the plate.",
  input: {
    user_id: input.int({ required: true }),
    car_park_id: input.int({ required: true }),
    plate: input.text({ required: true, methods: ["trim"] }),
    minutes: input.int({ required: true }),
    card_number: input.text({ required: true, sensitive: true }),
  },
  stack: [
    ...normalisePlate(inp("plate")),
    s.function.run({
      fn: quotePrice,
      input: { car_park_id: inp("car_park_id"), minutes: inp("minutes") },
      as: "quote",
    }),
    s.set_var("now", c.now()),
    s.db.query({
      table: parkingSessions,
      where: [
        expr(col("plate"), "=", ref("plate")),
        expr(col("car_park"), "=", inp("car_park_id")),
        expr(col("status"), "=", c.text("active")),
        expr(col("ends_at"), ">", ref("now")),
      ],
      returnType: "exists",
      as: "already_parked",
    }),
    s.precondition({
      expr: expr(ref("already_parked"), "=", c.bool(false)),
      error_type: "badrequest",
      error: c.text("This car already has paid time here. Add time to that ticket instead."),
    }),
    s.function.run({
      fn: chargeCard,
      input: { card_number: inp("card_number"), amount_cents: ref("quote.amount_cents") },
      as: "charge",
    }),
    s.db.add({
      table: parkingSessions,
      row: {
        user: inp("user_id"),
        car_park: inp("car_park_id"),
        plate: ref("plate"),
        starts_at: ref("now"),
        ends_at: withFilters(inp("minutes"), fl.mul(MINUTE_MS), fl.add(ref("now"))),
        total_paid_cents: ref("quote.amount_cents"),
        status: "active",
      },
      as: "session",
    }),
    s.db.add({
      table: payments,
      row: {
        user: inp("user_id"),
        session: ref("session.id"),
        kind: "start",
        minutes: inp("minutes"),
        amount_cents: ref("quote.amount_cents"),
        card_last4: ref("charge.card_last4"),
      },
      as: "payment",
    }),
  ],
  response: {
    session: ref("session"),
    car_park_name: ref("quote.car_park.name"),
    amount_cents: ref("quote.amount_cents"),
    card_last4: ref("charge.card_last4"),
  },
});

/** Loads a driver's own session, answering 404 for a missing one or someone else's. */
const loadOwnSession = statements(
  s.db.get({ table: parkingSessions, fieldValue: inp("session_id"), as: "session" }),
  guard.found("session", { message: "Ticket not found." }),
  s.precondition({
    expr: expr(ref("session.user"), "=", inp("user_id")),
    error_type: "notfound",
    error: c.text("Ticket not found."),
  }),
);

/** Pay for more time on a stay that is still running. */
export const extendParking = defineFunction({
  name: "extend_parking",
  description: "Adds paid time to a running stay, within the car park's maximum stay.",
  input: {
    user_id: input.int({ required: true }),
    session_id: input.int({ required: true }),
    minutes: input.int({ required: true }),
    card_number: input.text({ required: true, sensitive: true }),
  },
  stack: [
    ...loadOwnSession,
    s.set_var("now", c.now()),
    s.precondition({
      expr: expr(ref("session.status"), "=", c.text("active")),
      error_type: "badrequest",
      error: c.text("This ticket has ended. Start a new one instead."),
    }),
    s.precondition({
      expr: expr(ref("session.ends_at"), ">", ref("now")),
      error_type: "badrequest",
      error: c.text("This ticket has run out. Start a new one instead."),
    }),
    s.function.run({
      fn: quotePrice,
      input: { car_park_id: ref("session.car_park"), minutes: inp("minutes") },
      as: "quote",
    }),
    s.set_var("new_ends_at", withFilters(inp("minutes"), fl.mul(MINUTE_MS), fl.add(ref("session.ends_at")))),
    s.precondition({
      expr: expr(
        withFilters(ref("new_ends_at"), fl.sub(ref("session.starts_at"))),
        "<=",
        withFilters(ref("quote.car_park.max_hours"), fl.mul(60 * MINUTE_MS)),
      ),
      error_type: "badrequest",
      error: withFilters(
        c.text("That would take you past the "),
        fl.concat(ref("quote.car_park.max_hours")),
        fl.concat("-hour maximum stay here."),
      ),
    }),
    s.function.run({
      fn: chargeCard,
      input: { card_number: inp("card_number"), amount_cents: ref("quote.amount_cents") },
      as: "charge",
    }),
    s.db.edit({
      table: parkingSessions,
      fieldValue: inp("session_id"),
      row: {
        ends_at: ref("new_ends_at"),
        total_paid_cents: withFilters(ref("session.total_paid_cents"), fl.add(ref("quote.amount_cents"))),
      },
      as: "updated",
    }),
    s.db.add({
      table: payments,
      row: {
        user: inp("user_id"),
        session: inp("session_id"),
        kind: "extend",
        minutes: inp("minutes"),
        amount_cents: ref("quote.amount_cents"),
        card_last4: ref("charge.card_last4"),
      },
      as: "payment",
    }),
  ],
  response: {
    session: ref("updated"),
    car_park_name: ref("quote.car_park.name"),
    amount_cents: ref("quote.amount_cents"),
    card_last4: ref("charge.card_last4"),
  },
});

/** Leave early: the ticket stops now. Paid time is not refunded. */
export const endParking = defineFunction({
  name: "end_parking",
  description: "Ends a driver's stay now.",
  input: {
    user_id: input.int({ required: true }),
    session_id: input.int({ required: true }),
  },
  stack: [
    ...loadOwnSession,
    s.precondition({
      expr: expr(ref("session.status"), "=", c.text("active")),
      error_type: "badrequest",
      error: c.text("This ticket has already ended."),
    }),
    s.set_var("ends_at", ref("session.ends_at")),
    s.conditional({
      when: expr(ref("session.ends_at"), ">", c.now()),
      then: [s.update_var("ends_at", c.now())],
    }),
    s.db.edit({
      table: parkingSessions,
      fieldValue: inp("session_id"),
      row: { status: "ended", ends_at: ref("ends_at") },
      as: "updated",
    }),
  ],
  response: ref("updated"),
});

/** What an attendant sees when they look up a plate: is it paid for right now, and where. */
export const checkPlate = defineFunction({
  name: "check_plate",
  description: "Finds the paid, unexpired stays for a number plate, optionally in one car park.",
  input: {
    plate: input.text({ required: true, methods: ["trim"] }),
    car_park_id: input.int(),
  },
  stack: [
    ...normalisePlate(inp("plate")),
    s.db.query({
      table: parkingSessions,
      where: [
        expr(col("plate"), "=", ref("plate")),
        expr(col("status"), "=", c.text("active")),
        expr(col("ends_at"), ">", c.now()),
        // An omitted car park binds 0, which drops this filter: every car park is searched.
        cmp(col("car_park"), "=", inp("car_park_id"), { ignoreEmpty: true }),
      ],
      bind: [{ table: carParks, as: "cp", where: expr(col("car_park"), "=", col("cp.id")) }],
      eval: [{ name: "cp.name", as: "car_park_name" }],
      sort: [{ sortBy: "ends_at", dir: "desc" }],
      as: "sessions",
    }),
  ],
  response: obj({
    plate: ref("plate"),
    paid: withFilters(ref("sessions"), fl.count(), fl.to_bool()),
    sessions: ref("sessions"),
  }),
});

export const functions = [quotePrice, chargeCard, payForParking, extendParking, endParking, checkPlate] as const;
