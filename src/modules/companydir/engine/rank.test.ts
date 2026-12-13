import {
  longestWords,
  matchTier,
  MIN_WORD_SIMILARITY,
  rankNameCandidates,
  statusRank,
} from "./rank";

const c = (id: string, nameNorm: string, status = "active", similarity = 1) => ({
  id,
  name: nameNorm.toUpperCase(),
  nameNorm,
  status,
  similarity,
});

describe("company name ranking", () => {
  it("orders by match: same name, prefix, word prefix, similar", () => {
    const ranked = rankNameCandidates(
      "lift",
      [
        c("4", "augustelift", "active", 0.6),
        c("3", "alfa lift grup"),
        c("2", "lift service"),
        c("1", "lift"),
      ],
      10,
    );
    expect(ranked.map((r) => r.id)).toEqual(["1", "2", "3", "4"]);
  });

  it("ranks a liquidated namesake below an active one", () => {
    const ranked = rankNameCandidates(
      "augustelift",
      [c("old", "augustelift", "liquidated"), c("new", "augustelift", "active")],
      10,
    );
    expect(ranked.map((r) => r.id)).toEqual(["new", "old"]);
  });

  it("prefers closer and shorter names within a tier, then name", () => {
    const ranked = rankNameCandidates(
      "lift",
      [c("b", "lift service grup"), c("a", "lift service"), c("c", "lifta", "active")],
      10,
    );
    expect(ranked.map((r) => r.id)).toEqual(["c", "a", "b"]);
  });

  it("drops weak similar names and duplicates, and keeps the limit", () => {
    const ranked = rankNameCandidates(
      "lift",
      [
        c("x", "zebra", "active", MIN_WORD_SIMILARITY - 0.01),
        c("1", "lift"),
        c("1", "lift"),
        c("2", "lift a"),
        c("3", "lift b"),
      ],
      2,
    );
    expect(ranked.map((r) => r.id)).toEqual(["1", "2"]);
  });

  it("names the tiers and status ranks", () => {
    expect(matchTier("ab", c("1", "zz", "active", 0.1))).toBeNull();
    expect(matchTier("ab", c("1", "zz ab"))).toBe(2);
    expect(statusRank("insolvent")).toBe(statusRank("in_liquidation"));
    expect(statusRank("removed")).toBeGreaterThan(statusRank("liquidated"));
  });

  it("picks the longest distinct query words of 3 or more characters", () => {
    expect(longestWords("alfa lift grup", 2)).toEqual(["alfa", "lift"]);
    expect(longestWords("vin augustelift sa vin", 2)).toEqual(["augustelift", "vin"]);
    expect(longestWords("ab", 2)).toEqual([]);
  });
});
