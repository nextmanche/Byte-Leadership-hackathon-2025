import { describe, it, expect } from "vitest";
import { detectChanges } from "../diff";
import type { Config } from "../config";
import type { Match, Snapshot } from "../types";

const config = { WANT_QTY: 2, teamsCantMiss: ["england"] } as unknown as Config;

function snap(matches: Match[]): Snapshot {
  return { takenAt: new Date().toISOString(), matches };
}
function m(p: Partial<Match>): Match {
  return { id: "m1", name: "Round of 16", round: "round_of_16", teams: [], available: true, ...p };
}

describe("detectChanges", () => {
  it("alerts when a tracked match first becomes available", () => {
    const events = detectChanges(null, snap([m({ availableQty: 4 })]), config);
    expect(events).toHaveLength(1);
    expect(events[0].kind).toBe("new_availability");
    expect(events[0].tier).toBe("A");
  });

  it("does not re-alert when availability is unchanged across polls", () => {
    const prev = snap([m({ availableQty: 4 })]);
    const cur = snap([m({ availableQty: 4 })]);
    expect(detectChanges(prev, cur, config)).toHaveLength(0);
  });

  it("alerts again when more seats open up", () => {
    const prev = snap([m({ availableQty: 2 })]);
    const cur = snap([m({ availableQty: 6 })]);
    const events = detectChanges(prev, cur, config);
    expect(events).toHaveLength(1);
    expect(events[0].kind).toBe("qty_increase");
    expect(events[0].previousQty).toBe(2);
  });

  it("ignores matches that have no availability", () => {
    const cur = snap([m({ available: false })]);
    expect(detectChanges(null, cur, config)).toHaveLength(0);
  });

  it("treats a match newly in stock after being sold out as new availability", () => {
    const prev = snap([m({ available: false, availableQty: 0 })]);
    const cur = snap([m({ available: true, availableQty: 3 })]);
    const events = detectChanges(prev, cur, config);
    expect(events).toHaveLength(1);
    expect(events[0].kind).toBe("new_availability");
  });
});
