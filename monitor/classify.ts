import { CANT_MISS_ROUNDS, type Config } from "./config";
import type { Match, Round, Tier } from "./types";

/** Best-effort mapping of a raw round/label string onto our Round enum. */
export function parseRound(raw: string | undefined): Round {
  if (!raw) return "unknown";
  const s = raw.toLowerCase();
  if (/(^|\b)final\b/.test(s) && !s.includes("semi") && !s.includes("quarter") && !s.includes("1/")) {
    return "final";
  }
  if (s.includes("third") || s.includes("3rd")) return "third_place";
  if (s.includes("semi") || s.includes("1/2")) return "semi_final";
  if (s.includes("quarter") || s.includes("1/4")) return "quarter_final";
  if (s.includes("round of 16") || s.includes("1/8") || /\br16\b/.test(s)) return "round_of_16";
  if (s.includes("round of 32") || s.includes("1/16") || /\br32\b/.test(s)) return "round_of_32";
  if (s.includes("group") || /\bgroup [a-l]\b/.test(s)) return "group";
  return "unknown";
}

/**
 * Assign a priority tier to a match.
 * Tier A ("can't-miss"): any configured team is playing, or it's a knockout round.
 * Tier B: any other match that has availability.
 * ignore: no availability.
 */
export function classify(match: Match, config: Config): Tier {
  if (!match.available) return "ignore";

  const haystack = [match.name, ...match.teams].join(" ").toLowerCase();
  const hasCantMissTeam = config.teamsCantMiss.some((team) => haystack.includes(team));
  if (hasCantMissTeam) return "A";

  if (CANT_MISS_ROUNDS.has(match.round)) return "A";

  return "B";
}
