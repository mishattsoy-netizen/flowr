import { describe, expect, it } from "vitest";
import {
  buildUpdateResult,
  compareVersions,
  parseVersion,
  pickLatestRelease,
  releaseMatchesChannel,
} from "./releases";

const REL = (tag: string, extra: Record<string, unknown> = {}) => ({
  tag_name: tag,
  name: tag,
  html_url: `https://github.com/mishattsoy-netizen/flowr/releases/tag/${tag}`,
  prerelease: tag.includes("-"),
  draft: false,
  published_at: "2026-12-20T10:00:00Z",
  body: "Notes",
  ...extra,
});

describe("github release updates", () => {
  it("parses semver with prerelease", () => {
    expect(parseVersion("v0.2.0-alpha.1")).toEqual({ major: 0, minor: 2, patch: 0, prerelease: ["alpha", "1"] });
    expect(parseVersion("nope")).toBeNull();
  });

  it("orders versions with prerelease lower than release", () => {
    expect(compareVersions("0.2.0", "0.1.9")).toBe(1);
    expect(compareVersions("0.1.0", "0.1.0")).toBe(0);
    expect(compareVersions("0.1.0-alpha.1", "0.1.0")).toBe(-1);
    expect(compareVersions("0.1.0-alpha.2", "0.1.0-alpha.10")).toBe(-1);
    expect(compareVersions("0.1.0-beta.1", "0.1.0-alpha.9")).toBe(1);
  });

  it("filters releases by channel", () => {
    expect(releaseMatchesChannel("0.2.0", "stable")).toBe(true);
    expect(releaseMatchesChannel("0.2.0-alpha.1", "stable")).toBe(false);
    expect(releaseMatchesChannel("0.2.0-beta.1", "beta")).toBe(true);
    expect(releaseMatchesChannel("0.2.0-rc.1", "beta")).toBe(true);
    expect(releaseMatchesChannel("0.2.0-alpha.1", "beta")).toBe(false);
    expect(releaseMatchesChannel("0.2.0-alpha.1", "alpha")).toBe(true);
  });

  it("picks the newest release for the channel and ignores drafts", () => {
    const releases = [
      REL("v0.3.0", { draft: true }),
      REL("v0.2.0-alpha.1"),
      REL("v0.2.0-alpha.2"),
      REL("v0.2.0"),
      REL("garbage"),
    ];
    expect(pickLatestRelease(releases, "alpha")?.version).toBe("0.2.0");
    expect(pickLatestRelease(releases, "stable")?.version).toBe("0.2.0");
    expect(pickLatestRelease([REL("v0.2.0-alpha.5"), REL("v0.2.0")], "alpha")?.version).toBe("0.2.0");
    expect(pickLatestRelease([REL("v0.2.0-alpha.5")], "stable")).toBeNull();
  });

  it("reports whether an update is newer than the running version", () => {
    const same = buildUpdateResult("0.2.0", "stable", [REL("v0.2.0")]);
    expect(same.hasUpdate).toBe(false);
    const newer = buildUpdateResult("0.1.0-alpha.0", "alpha", [REL("v0.2.0-alpha.1")]);
    expect(newer.hasUpdate).toBe(true);
    expect(newer.latest?.url).toContain("v0.2.0-alpha.1");
    const none = buildUpdateResult("0.1.0-alpha.0", "alpha", []);
    expect(none).toEqual({ current: "0.1.0-alpha.0", channel: "alpha", latest: null, hasUpdate: false });
  });
});
