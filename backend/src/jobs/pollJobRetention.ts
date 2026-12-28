/**
 * Retention for the repeating poll jobs. Without it BullMQ keeps every finished run forever.
 *
 * Use age with a small limit, never count: a count limit removes the whole backlog in a single
 * Redis script, which blocks Redis for as long as that takes. With age + limit each run removes
 * at most 20 old records, so a large backlog drains over a few days.
 */
export const POLL_JOB_RETENTION = {
  removeOnComplete: { age: 60 * 60, limit: 20 },
  removeOnFail: { age: 7 * 24 * 60 * 60, limit: 20 }
};
