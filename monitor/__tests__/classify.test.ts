import { describe, it, expect } from "vitest";
import { classify, parseRound } from "../classify";
import type { Config } from "../config";
import type { Match } from "../types";

const config = {
  WANT_QTY: 2,
  teamsCantMiss: ["england"],
} as unknown as Config;

function match(p: Partial<Match>): Match {
  return { id: "x", name: "m", round: "group", teams: [], available: true, ...p };
}

describe("parseRound", () => {
  it("maps common labels", () => {
    expect(parseRound("Round of 16")).toBe("round_of_16");
    expect(parseRound("Round of 32")).toBe("round_of_32");
    expect(parseRound("Quarter-final")).toBe("quarter_final");
    expect(parseRound("Semi-final")).toBe("semi_final");
    expect(parseRound("Final")).toBe("final");
    expect(parseRound("Group A")).toBe("group");
    expect(parseRound(undefined)).toBe("unknown");
  });

  it("does not mistake semi/quarter for final", () => {
    expect(parseRound("Semi-final")).not.toBe("final");
    expect(parseRound("Quarter-final")).not.toBe("final");
  });
});

describe("classify", () => {
  it("flags England matches as tier A", () => {
    expect(classify(match({ teams: ["England", "TBD"], round: "group" }), config)).toBe("A");
    expect(classify(match({ name: "England vs France" }), config)).toBe("A");
  });

  it("flags knockout rounds as tier A", () => {
    expect(classify(match({ round: "round_of_16" }), config)).toBe("A");
    expect(classify(match({ round: "final" }), config)).toBe("A");
  });

  it("flags other available matches as tier B", () => {
    expect(classify(match({ round: "group", teams: ["Brazil", "Japan"] }), config)).toBe("B");
  });

  it("ignores unavailable matches", () => {
    expect(classify(match({ round: "final", available: false }), config)).toBe("ignore");
  });
});
