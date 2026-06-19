// Shared domain types for the FIFA ticket monitor.

export type Round =
  | "group"
  | "round_of_32"
  | "round_of_16"
  | "quarter_final"
  | "semi_final"
  | "third_place"
  | "final"
  | "unknown";

export type Tier = "A" | "B" | "ignore";

/** A normalized view of one match's ticket availability. */
export interface Match {
  /** Stable identifier from FIFA when available, otherwise a hash of name+date. */
  id: string;
  /** Human label, e.g. "Match 75 — Round of 16". */
  name: string;
  round: Round;
  /** Known team names, e.g. ["England", "TBD"]. May be empty before the bracket fills. */
  teams: string[];
  dateIso?: string;
  venue?: string;
  /** True when there is at least `wantQty` inventory we could buy. */
  available: boolean;
  /** Seats currently purchasable, if the source exposes a count. */
  availableQty?: number;
  minPrice?: number;
  currency?: string;
  /** Deep link straight to this match's page in the portal. */
  url?: string;
}

export interface Snapshot {
  takenAt: string;
  matches: Match[];
}

/** A captured request we can replay to read inventory without reloading the SPA. */
export interface LearnedEndpoint {
  url: string;
  method: string;
  /** Headers worth re-sending (auth tokens, content-type). Cookies ride along via context. */
  headers: Record<string, string>;
  /** Request body for POST/GraphQL style endpoints. */
  postData?: string;
  /** When this endpoint was learned, for staleness checks. */
  learnedAt: string;
  /** Why the learner picked this endpoint — for debugging. */
  reason: string;
}

/** An availability change worth telling the user about. */
export interface AlertEvent {
  match: Match;
  tier: Tier;
  kind: "new_availability" | "qty_increase";
  previousQty?: number;
}
