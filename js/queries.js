// Firestore queries that more than one page needs. Pages and alerts.js import them from here.
import { db, collection, collectionGroup, query, where, orderBy, getCountFromServer, getAggregateFromServer, sum } from "./fb.js";

export const countOf = async (q) => (await getCountFromServer(q)).data().count;

export const sumOf = async (q, field) => (await getAggregateFromServer(q, { t: sum(field) })).data().t;

export const usersQuery = (...constraints) => query(collection(db, "users"), ...constraints);

export const withdrawRequests = (...constraints) => query(collectionGroup(db, "withdraw_requests"), ...constraints);

export const supportMessages = (...constraints) => query(collection(db, "support_messages"), ...constraints);

/** Users the app flagged (riskLevel above 0), highest risk first. Add limit() or startAfter() after it. */
export const RISKY_USERS = [where("riskLevel", ">", 0), orderBy("riskLevel", "desc")];

export const pendingWithdrawCount = () => countOf(withdrawRequests(where("status", "==", "pending")));

export const openSupportCount = () => countOf(supportMessages(where("status", "==", "open")));

/** Total taka of the requests marked paid from [start] up to (not including) [end]. decidedAt of a paid request is the time it was paid. */
export const paidTaka = (start, end) =>
  sumOf(withdrawRequests(where("status", "==", "paid"), where("decidedAt", ">=", start), where("decidedAt", "<", end)), "taka");
