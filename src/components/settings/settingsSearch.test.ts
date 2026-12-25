import { describe, expect, it } from "vitest";
import { flattenHits, searchNav, type NavGroup, type SearchableNavItem } from "./settingsSearch";

const GROUPS: NavGroup<SearchableNavItem>[] = [
  {
    label: "General",
    items: [
      { id: "general", label: "General", terms: ["Your name", "Confirm before deleting", "Search engine"] },
      { id: "appearance", label: "Appearance", terms: ["Theme", "Dark", "Light", "Accent colour", "Interface scale", "Zoom"] },
    ],
  },
  {
    label: "AI",
    items: [{ id: "usage", label: "Usage", terms: ["Spend budget", "Warn me at 80%"] }],
  },
];

const ids = (q: string) => flattenHits(searchNav(GROUPS, q)).map((i) => i.id);

describe("searchNav", () => {
  it("returns every page for an empty query with no hints", () => {
    const all = flattenHits(searchNav(GROUPS, "  "));
    expect(all.map((i) => i.id)).toEqual(["general", "appearance", "usage"]);
    expect(all.every((i) => i.hints.length === 0)).toBe(true);
  });

  it("finds the page by a control label", () => {
    expect(ids("zoom")).toEqual(["appearance"]);
    expect(ids("budget")).toEqual(["usage"]);
    expect(ids("deleting")).toEqual(["general"]);
  });

  it("matches case-insensitively and by page name", () => {
    expect(ids("APPEARANCE")).toEqual(["appearance"]);
  });

  it("requires every word (AND) across label and terms", () => {
    expect(ids("dark theme")).toEqual(["appearance"]);
    expect(ids("dark budget")).toEqual([]);
  });

  it("returns hints for matched terms", () => {
    const hits = flattenHits(searchNav(GROUPS, "zoom"));
    expect(hits[0].hints).toEqual(["Zoom"]);
  });

  it("drops empty groups and reports no matches", () => {
    expect(searchNav(GROUPS, "nothing-like-this")).toEqual([]);
  });
});
