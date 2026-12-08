import { workspace } from "@xano/sdk";
import { users, carParks, parkingSessions, payments } from "./tables.js";
import { quotePrice, chargeCard, payForParking, extendParking, endParking, checkPlate } from "./functions.js";
import {
  parkingApi,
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
} from "./api.js";
import { payExtendAndLeave, paymentProblems, attendantCheck, signUpAndSignIn } from "./tests.js";

/**
 * Pay & Park: drivers pick a car park, pay by card for a stay, add time or leave
 * early; attendants check whether a number plate is paid for.
 */
export default workspace("new-app-17")
  .registerTables([users, carParks, parkingSessions, payments])
  .registerFunctions([quotePrice, chargeCard, payForParking, extendParking, endParking, checkPlate])
  .registerApiGroups([parkingApi])
  .registerQueries([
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
  ])
  .registerWorkflowTests([payExtendAndLeave, paymentProblems, attendantCheck, signUpAndSignIn]);
