import { workflowTest, s, c, ref, withFilters, fl, guard } from "@xano/sdk";
import { users, carParks, parkingSessions } from "./tables.js";
import { payForParking, extendParking, endParking, checkPlate } from "./functions.js";
import { signup, login } from "./api.js";

const GOOD_CARD = c.text("4242 4242 4242 4242");
const DECLINED_CARD = c.text("4000 0000 0000 0002");

/** A driver and a £3/hr car park with a 2-hour limit. Test runs start with empty tables. */
const fixtures = [
  s.db.add({
    table: users,
    row: { name: "Test Driver", email: "driver@test.example", password: "testpass123", role: "driver" },
    as: "driver",
  }),
  s.db.add({
    table: carParks,
    row: { name: "Test Car Park", address: "1 Test Road", zone_code: "T1", hourly_rate_cents: 300, max_hours: 2, spaces: 10 },
    as: "park",
  }),
] as const;

/** Inside an expect-to-throw body the earlier variables are not visible, so look them up again. */
const lookUpFixtures = [
  s.db.query({ table: users, returnType: "single", as: "d" }),
  guard.found("d"),
  s.db.query({ table: carParks, returnType: "single", as: "p" }),
  guard.found("p"),
] as const;

const lookUpTicket = [
  ...lookUpFixtures,
  s.db.query({ table: parkingSessions, returnType: "single", as: "t" }),
  guard.found("t"),
] as const;

export const payExtendAndLeave = workflowTest({
  name: "driver pays, adds time, hits the limit and leaves",
  stack: [
    ...fixtures,
    // Pay for an hour: £3.00, plate tidied up.
    s.function.call({
      fn: payForParking,
      input: {
        user_id: ref("driver.id"),
        car_park_id: ref("park.id"),
        plate: c.text(" ab12 cde "),
        minutes: c.int(60),
        card_number: GOOD_CARD,
      },
      as: "paid",
    }),
    s.expect.to_equal({ expr: ref("paid.amount_cents"), value: c.int(300) }),
    s.expect.to_equal({ expr: ref("paid.session.plate"), value: c.text("AB12CDE") }),
    s.expect.to_equal({ expr: ref("paid.card_last4"), value: c.text("4242") }),
    s.expect.to_be_greater_than({ expr: ref("paid.session.ends_at"), value: c.now() }),

    // Add 30 minutes: £1.50 more, £4.50 in total.
    s.function.call({
      fn: extendParking,
      input: { user_id: ref("driver.id"), session_id: ref("paid.session.id"), minutes: c.int(30), card_number: GOOD_CARD },
      as: "extended",
    }),
    s.expect.to_equal({ expr: ref("extended.amount_cents"), value: c.int(150) }),
    s.expect.to_equal({ expr: ref("extended.session.total_paid_cents"), value: c.int(450) }),

    // Another hour would pass the 2-hour maximum.
    s.expect.to_throw({
      body: [
        ...lookUpTicket,
        s.function.call({
          fn: extendParking,
          input: { user_id: ref("d.id"), session_id: ref("t.id"), minutes: c.int(60), card_number: GOOD_CARD },
          as: "too_long",
        }),
      ],
      exception: c.text("maximum stay"),
    }),

    // Leaving ends the ticket, and it can't be extended afterwards.
    s.function.call({
      fn: endParking,
      input: { user_id: ref("driver.id"), session_id: ref("paid.session.id") },
      as: "ended",
    }),
    s.expect.to_equal({ expr: ref("ended.status"), value: c.text("ended") }),
    s.expect.to_throw({
      body: [
        ...lookUpTicket,
        s.function.call({
          fn: extendParking,
          input: { user_id: ref("d.id"), session_id: ref("t.id"), minutes: c.int(30), card_number: GOOD_CARD },
          as: "after_end",
        }),
      ],
      exception: c.text("has ended"),
    }),
  ],
});

export const paymentProblems = workflowTest({
  name: "declined cards, bad plates and double parking are refused",
  stack: [
    ...fixtures,
    s.expect.to_throw({
      body: [
        ...lookUpFixtures,
        s.function.call({
          fn: payForParking,
          input: { user_id: ref("d.id"), car_park_id: ref("p.id"), plate: c.text("AB12CDE"), minutes: c.int(60), card_number: DECLINED_CARD },
          as: "declined",
        }),
      ],
      exception: c.text("declined"),
    }),
    s.expect.to_throw({
      body: [
        ...lookUpFixtures,
        s.function.call({
          fn: payForParking,
          input: { user_id: ref("d.id"), car_park_id: ref("p.id"), plate: c.text("!"), minutes: c.int(60), card_number: GOOD_CARD },
          as: "bad_plate",
        }),
      ],
      exception: c.text("number plate"),
    }),
    s.expect.to_throw({
      body: [
        ...lookUpFixtures,
        s.function.call({
          fn: payForParking,
          input: { user_id: ref("d.id"), car_park_id: ref("p.id"), plate: c.text("AB12CDE"), minutes: c.int(5), card_number: GOOD_CARD },
          as: "too_short",
        }),
      ],
      exception: c.text("15 minutes"),
    }),
    // Nothing was charged or started by the refused attempts.
    s.db.query({ table: parkingSessions, returnType: "count", as: "after_refusals" }),
    s.expect.to_equal({ expr: ref("after_refusals"), value: c.int(0) }),

    // A good payment works, but paying twice for the same car in the same car park does not.
    s.function.call({
      fn: payForParking,
      input: { user_id: ref("driver.id"), car_park_id: ref("park.id"), plate: c.text("AB12CDE"), minutes: c.int(30), card_number: GOOD_CARD },
      as: "first",
    }),
    s.expect.to_equal({ expr: ref("first.amount_cents"), value: c.int(150) }),
    s.expect.to_throw({
      body: [
        ...lookUpFixtures,
        s.function.call({
          fn: payForParking,
          input: { user_id: ref("d.id"), car_park_id: ref("p.id"), plate: c.text("ab12cde"), minutes: c.int(30), card_number: GOOD_CARD },
          as: "second",
        }),
      ],
      exception: c.text("already has paid time"),
    }),
  ],
});

export const attendantCheck = workflowTest({
  name: "attendant sees a car as paid only while its ticket runs",
  stack: [
    ...fixtures,
    s.function.call({ fn: checkPlate, input: { plate: c.text("XY99ZZZ"), car_park_id: c.int(0) }, as: "before" }),
    s.expect.to_be_false({ expr: ref("before.paid") }),

    s.function.call({
      fn: payForParking,
      input: { user_id: ref("driver.id"), car_park_id: ref("park.id"), plate: c.text("xy99 zzz"), minutes: c.int(60), card_number: GOOD_CARD },
      as: "paid",
    }),
    s.function.call({ fn: checkPlate, input: { plate: c.text("XY99 ZZZ"), car_park_id: c.int(0) }, as: "during" }),
    s.expect.to_be_true({ expr: ref("during.paid") }),
    s.expect.to_equal({ expr: ref("during.sessions.0.car_park_name"), value: c.text("Test Car Park") }),

    // Checking a different car park finds nothing.
    s.function.call({
      fn: checkPlate,
      input: { plate: c.text("XY99ZZZ"), car_park_id: withFilters(ref("park.id"), fl.add(1)) },
      as: "elsewhere",
    }),
    s.expect.to_be_false({ expr: ref("elsewhere.paid") }),

    s.function.call({ fn: endParking, input: { user_id: ref("driver.id"), session_id: ref("paid.session.id") }, as: "ended" }),
    s.function.call({ fn: checkPlate, input: { plate: c.text("XY99ZZZ"), car_park_id: c.int(0) }, as: "after" }),
    s.expect.to_be_false({ expr: ref("after.paid") }),
  ],
});

export const signUpAndSignIn = workflowTest({
  name: "a new driver signs up and signs back in",
  stack: [
    s.api.call({
      api: signup,
      input: { name: c.text("New Driver"), email: c.text("New.Driver@Test.example"), password: c.text("longenough1") },
      as: "created",
    }),
    s.expect.to_be_defined({ expr: ref("created.token") }),
    s.expect.to_equal({ expr: ref("created.user.email"), value: c.text("new.driver@test.example") }),
    s.expect.to_equal({ expr: ref("created.user.role"), value: c.text("driver") }),

    s.api.call({
      api: login,
      input: { email: c.text("new.driver@test.example"), password: c.text("longenough1") },
      as: "signed_in",
    }),
    s.expect.to_be_defined({ expr: ref("signed_in.token") }),
    s.expect.to_equal({ expr: ref("signed_in.user.id"), value: ref("created.user.id") }),

    // Same email again, and a wrong password, are both refused.
    s.api.call({
      api: signup,
      input: { name: c.text("Copy"), email: c.text("new.driver@test.example"), password: c.text("longenough1") },
      as: "duplicate",
    }),
    s.expect.to_contain({ expr: ref("duplicate.code"), value: c.text("ERROR_CODE_BAD_REQUEST") }),
    s.api.call({
      api: login,
      input: { email: c.text("new.driver@test.example"), password: c.text("wrongpassword") },
      as: "wrong",
    }),
    s.expect.to_contain({ expr: ref("wrong.code"), value: c.text("ERROR_CODE_UNAUTHORIZED") }),
  ],
});

export const workflowTests = [payExtendAndLeave, paymentProblems, attendantCheck, signUpAndSignIn] as const;
