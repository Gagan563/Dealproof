import { createHash } from "node:crypto";

const genesis = "0".repeat(64);

export function canonicalJSON(value) {
  if (Array.isArray(value))
    return "[" + value.map(canonicalJSON).join(",") + "]";
  if (value !== null && typeof value === "object")
    return (
      "{" +
      Object.keys(value)
        .filter((key) => value[key] !== undefined)
        .sort()
        .map((key) => JSON.stringify(key) + ":" + canonicalJSON(value[key]))
        .join(",") +
      "}"
    );
  return JSON.stringify(value) ?? "null";
}

function digest(event, payload) {
  const {
    previous_hash,
    event_hash,
    payload: storedPayload,
    ...metadata
  } = event;
  return createHash("sha256")
    .update(previous_hash + "\n" + canonicalJSON({ ...metadata, payload }))
    .digest("hex");
}

// Call only inside the same business transaction, after taking the order
// row lock (newly inserted orders are already exclusively owned).
export async function appendVoiceEvent(db, orderId, actorId, kind, payload) {
  const [head] = await db.all(
    "SELECT event_count,head_hash FROM voice_receipt_heads WHERE order_id=?",
    [orderId],
  );
  const event = {
    order_id: orderId,
    sequence_no: (head?.event_count ?? 0) + 1,
    event_kind: kind,
    actor_id: actorId,
    recorded_at: new Date().toISOString(),
    previous_hash: head?.head_hash ?? genesis,
  };
  const hash = digest(event, payload);
  await db.run("INSERT INTO voice_receipt_events VALUES (?,?,?,?,?,?,?,?)", [
    orderId,
    event.sequence_no,
    kind,
    actorId,
    event.recorded_at,
    canonicalJSON(payload),
    event.previous_hash,
    hash,
  ]);
  if (head)
    await db.run(
      "UPDATE voice_receipt_heads SET event_count=?,head_hash=? WHERE order_id=?",
      [event.sequence_no, hash, orderId],
    );
  else
    await db.run("INSERT INTO voice_receipt_heads VALUES (?,?,?)", [
      orderId,
      event.sequence_no,
      hash,
    ]);
}

export async function verifyVoiceEvents(db, orderId) {
  const [head] = await db.all(
    "SELECT event_count,head_hash FROM voice_receipt_heads WHERE order_id=?",
    [orderId],
  );
  const events = await db.all(
    "SELECT * FROM voice_receipt_events WHERE order_id=? ORDER BY sequence_no",
    [orderId],
  );
  if (!events.length && !head)
    return { status: "unrecorded", events: [], partial: true };
  let previous = genesis;
  let intact = head?.event_count === events.length;
  const timeline = events.map((event, index) => {
    let payload;
    try {
      payload = JSON.parse(event.payload);
    } catch {
      intact = false;
    }
    if (
      payload === undefined ||
      event.sequence_no !== index + 1 ||
      event.previous_hash !== previous ||
      digest(event, payload) !== event.event_hash
    )
      intact = false;
    previous = event.event_hash;
    return { ...event, payload: payload ?? null };
  });
  return {
    status: intact && head?.head_hash === previous ? "intact" : "broken",
    events: timeline,
    partial: events[0]?.event_kind !== "transcript_captured",
  };
}
