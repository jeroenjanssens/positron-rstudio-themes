import { describe, expect, it } from "vitest";
import catalog from "../src/generated/catalog.json" with { type: "json" };
import { pickOfTheDay } from "../src/site/shared.ts";

const days = (n: number) => Array.from({ length: n }, (_, i) => new Date(Date.UTC(2027, 0, 1 + i)).toISOString().slice(0, 10));

describe("theme of the day", () => {
  it("is the same for the same day", () => {
    expect(pickOfTheDay(catalog, "2027-01-01")).toBe(pickOfTheDay(catalog, "2027-01-01"));
  });

  it("spreads over the themes", () => {
    const picked = new Set(days(3 * catalog.length).map((d) => pickOfTheDay(catalog, d).label));
    // A uniform random pick reaches about 95% of the themes in three rounds
    expect(picked.size).toBeGreaterThan(0.85 * catalog.length);
  });

  it("only changes on days a new theme wins", () => {
    const more = [...catalog, ...["A", "B", "C", "D"].map((x) => ({ ...catalog[0], label: `New theme ${x}` }))];
    for (const day of days(365)) {
      const after = pickOfTheDay(more, day);
      if (!after.label.startsWith("New theme")) expect(after.label).toBe(pickOfTheDay(catalog, day).label);
    }
  });
});
