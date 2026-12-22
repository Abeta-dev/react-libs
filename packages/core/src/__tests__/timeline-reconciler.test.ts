import { describe, it, expect } from "vitest";
import { reconcileTimeline, type TimelineEntry } from "../index";
import { reconcileTimeline as reconcileFromUtils } from "../utils";

interface EventItem extends TimelineEntry {
  body: string;
  tags?: string[] | undefined;
}

describe("reconcileTimeline", () => {
  it("is exported identically from root and ./utils", () => {
    expect(reconcileFromUtils).toBe(reconcileTimeline);
  });

  it("merges and orders entries strictly by monotonic seq ascending or descending", () => {
    const existing: EventItem[] = [
      { id: "m3", seq: 3, body: "third" },
      { id: "m1", seq: 1, body: "first" },
    ];
    const incoming: EventItem[] = [{ id: "m2", seq: 2, body: "second" }];

    const asc = reconcileTimeline(existing, incoming);
    expect(asc.map((e) => e.id)).toEqual(["m1", "m2", "m3"]);

    const desc = reconcileTimeline(existing, incoming, { order: "desc" });
    expect(desc.map((e) => e.id)).toEqual(["m3", "m2", "m1"]);
  });

  it("reconciles optimistic clientId entries into server-confirmed IDs without duplicates", () => {
    const existing: EventItem[] = [
      { id: "srv-1", seq: 1, body: "hello" },
      { id: "tmp-1", seq: 999, clientId: "cli-42", body: "sending..." },
    ];
    const incoming: EventItem[] = [
      { id: "srv-2", seq: 2, clientId: "cli-42", body: "sent" },
    ];

    const reconciled = reconcileTimeline(existing, incoming);
    expect(reconciled).toEqual([
      { id: "srv-1", seq: 1, body: "hello" },
      { id: "srv-2", seq: 2, clientId: "cli-42", body: "sent" },
    ]);

    // Subsequent server frame omitting clientId still preserves clientId for later replays
    const followUp = reconcileTimeline(reconciled, [{ id: "srv-2", seq: 2, body: "edited" }]);
    expect(followUp[1]).toEqual({
      id: "srv-2",
      seq: 2,
      clientId: "cli-42",
      body: "edited",
    });
  });

  it("avoids redundant array churn by returning the exact existing reference when unchanged", () => {
    const existing: EventItem[] = [
      { id: "m1", seq: 1, body: "a" },
      { id: "m2", seq: 2, body: "b" },
    ];

    // Empty incoming on already-sorted deduplicated list
    expect(reconcileTimeline(existing, [])).toBe(existing);

    // Idempotent redelivery with identical field values
    const replay: EventItem[] = [
      { id: "m1", seq: 1, body: "a" },
      { id: "m2", seq: 2, body: "b" },
    ];
    expect(reconcileTimeline(existing, replay)).toBe(existing);
  });

  it("supports custom merge, custom isEqual, and tie-breaking for equal seq values", () => {
    const existing: EventItem[] = [
      { id: "m1", seq: 1, body: "hello", tags: ["important"] },
      { id: "m2", seq: 2, body: "tie-b" },
    ];
    const incoming: EventItem[] = [
      { id: "m1", seq: 1, body: "hello" },
      { id: "m0", seq: 2, body: "tie-a" },
    ];

    const merged = reconcileTimeline(existing, incoming, {
      merge: (prev, next) => ({
        ...next,
        tags: next.tags ?? prev.tags,
      }),
      compareTie: (a, b) => a.id.localeCompare(b.id),
    });

    expect(merged.map((m) => m.id)).toEqual(["m1", "m0", "m2"]);
    expect(merged[0]?.tags).toEqual(["important"]);
    // Existing m1 kept its reference because merged output was shallow-equal to prev
    expect(merged[0]).toBe(existing[0]);
  });

  it("reconciles simultaneous id and clientId collisions and non-finite seqs deterministically", () => {
    const existing: EventItem[] = [
      { id: "tmp-1", seq: Number.POSITIVE_INFINITY, clientId: "c1", body: "pending" },
      { id: "srv-1", seq: 5, body: "server" },
    ];
    const incoming: EventItem[] = [
      { id: "srv-1", seq: 5, clientId: "c1", body: "server" },
      { id: "bad", seq: Number.NaN, body: "nan-seq" },
    ];

    const result = reconcileTimeline(existing, incoming);
    expect(result.map((r) => r.id)).toEqual(["srv-1", "bad"]);

    // Custom merge rewriting id / clientId leaves zero stale duplicates
    const rewritten = reconcileTimeline(
      [{ id: "old-id", seq: 1, clientId: "old-cid", body: "a" }],
      [{ id: "old-id", seq: 1, body: "b" }],
      { merge: (_prev, next) => ({ ...next, id: "new-id", clientId: "new-cid" }) }
    );
    expect(rewritten).toEqual([{ id: "new-id", seq: 1, clientId: "new-cid", body: "b" }]);
  });
});
