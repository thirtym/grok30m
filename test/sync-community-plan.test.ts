import { describe, expect, it } from "vitest";
import { flattenReleasePages, nextCommunityRelease, parseReleaseLines, takesCommunityCopy } from "../scripts/sync-community.mjs";

describe("community release pages", () => {
  const older = { tag_name: "v4.17.1" };
  const skipped = ["v4.17.2", "v4.17.3", "v4.17.4", "v4.17.5", "v4.17.6"].map((tag_name) => ({ tag_name }));
  const window = ["v4.17.7", "v5.2.2"].map((tag_name) => ({ tag_name }));

  it("joins slurped pages and a single concatenated list", () => {
    expect(flattenReleasePages([[window[1]], [window[0]], skipped, [older]]).map((r: { tag_name: string }) => r.tag_name))
      .toEqual(["v5.2.2", "v4.17.7", ...skipped.map((r) => r.tag_name), "v4.17.1"]);
    expect(flattenReleasePages([older, ...skipped])).toHaveLength(6);
  });

  it("picks the oldest release even when it is not on the newest page", () => {
    const newestPageOnly = nextCommunityRelease("4.17.1", window);
    expect(newestPageOnly).toEqual({ tag: "v4.17.7", version: "4.17.7" });
    const all = flattenReleasePages([window, skipped, [older]]);
    expect(nextCommunityRelease("4.17.1", all)).toEqual({ tag: "v4.17.2", version: "4.17.2" });
  });

  it("rejects a page that is not a list", () => {
    expect(() => flattenReleasePages([[{ tag_name: "v1.0.0" }], { tag_name: "v1.0.1" }])).toThrow(/page was not a list/);
  });

  it("reads compact lines and pretty-printed objects, then picks the oldest newer tag", () => {
    const compact = [
      '{"tag_name":"v5.2.2","draft":false,"prerelease":false}',
      "",
      '{"tag_name":"v4.17.7","draft":false,"prerelease":false}',
      '{"tag_name":"v4.17.2","draft":false,"prerelease":false}',
      '{"tag_name":"v4.17.1","draft":false,"prerelease":false}',
    ].join("\n");
    const pretty = `{
  "tag_name": "v4.17.7",
  "draft": false
}
{
  "tag_name": "v4.17.2",
  "draft": false
}`;
    expect(parseReleaseLines(compact).map((r: { tag_name: string }) => r.tag_name)).toEqual([
      "v5.2.2",
      "v4.17.7",
      "v4.17.2",
      "v4.17.1",
    ]);
    expect(nextCommunityRelease("4.17.1", parseReleaseLines(compact))).toEqual({
      tag: "v4.17.2",
      version: "4.17.2",
    });
    expect(parseReleaseLines(pretty).map((r: { tag_name: string }) => r.tag_name)).toEqual(["v4.17.7", "v4.17.2"]);
  });

  it("takes community's translation bundles when both sides edited them", () => {
    expect(takesCommunityCopy("l10n/bundle.l10n.json")).toBe(true);
    expect(takesCommunityCopy("l10n/bundle.l10n.zh-cn.json")).toBe(true);
    expect(takesCommunityCopy("l10n/bundle.l10n.fr.json")).toBe(true);
    expect(takesCommunityCopy("l10n/readme.md")).toBe(false);
    expect(takesCommunityCopy("media/settings.js", ["media/settings.js"])).toBe(true);
    expect(takesCommunityCopy("src/new-file.ts", ["media/settings.js"])).toBe(false);
  });

  it("rejects a release list that is not release objects", () => {
    expect(() => parseReleaseLines('[{"tag_name":"v1.0.0"}]')).toThrow(/not a release/);
    expect(() => parseReleaseLines("not-json")).toThrow(/not a list of releases/);
  });
});
