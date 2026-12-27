#!/usr/bin/env node
/**
 * Merge the next community release into grok30m, re-apply the Grok30m
 * overlay (session tabs, Sessions sidebar) and manifest, bump the fork version.
 * A conflict in a file the overlay knows is resolved by taking community's
 * copy and running the overlay. Anything else aborts with nothing published.
 *
 *   node scripts/sync-community.mjs --plan     # gh + git files only, no compile
 *   node scripts/sync-community.mjs --apply [--tag v4.6.0]  # needs `npm run compile`
 *
 * Git + gh.
 */
import { createRequire } from "node:module";
import { existsSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { execFileSync } from "node:child_process";
import path from "node:path";
import { fileURLToPath } from "node:url";

const require = createRequire(import.meta.url);
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const COMMUNITY_GITHUB_REPO = "phuryn/grok-build-vscode";
const UPSTREAM_URL = `https://github.com/${COMMUNITY_GITHUB_REPO}.git`;
// Not "upstream": gh treats that remote name as the repo to publish to,
// which made `gh release create` 403 against community instead of this fork.
const COMMUNITY_REMOTE = "community";

const argv = process.argv.slice(2);
const args = new Set(argv);
const tagArg = argv.find((a) => a.startsWith("--tag="))?.slice("--tag=".length)
  ?? (argv.includes("--tag") ? argv[argv.indexOf("--tag") + 1] : undefined);
const planOnly = args.has("--plan");
const apply = args.has("--apply");

function parseVer(s) {
  const m = /(\d+)\.(\d+)\.(\d+)/.exec(s || "");
  return m ? [Number(m[1]), Number(m[2]), Number(m[3])] : undefined;
}

function cmpVer(a, b) {
  return a[0] - b[0] || a[1] - b[1] || a[2] - b[2];
}

function bumpPatchVersion(version) {
  const tuple = parseVer(version);
  if (!tuple) throw new Error(`unparseable version ${version}`);
  return `${tuple[0]}.${tuple[1]}.${tuple[2] + 1}`;
}

export function nextCommunityRelease(baseVersion, releases) {
  const base = parseVer(baseVersion);
  if (!base) return undefined;
  const newer = [];
  for (const release of releases) {
    if (release.draft || release.prerelease) continue;
    const version = String(release.tag_name || release.name || "").replace(/^v/i, "");
    const tuple = parseVer(version);
    if (!tuple || cmpVer(tuple, base) <= 0) continue;
    const raw = release.tag_name || `v${version}`;
    newer.push({
      tag: raw.startsWith("v") ? raw : `v${version}`,
      version,
      tuple,
    });
  }
  newer.sort((a, b) => cmpVer(a.tuple, b.tuple));
  return newer[0] ? { tag: newer[0].tag, version: newer[0].version } : undefined;
}

function readBaseVersion() {
  const src = readFileSync(path.join(root, "src", "community-sync.ts"), "utf8");
  const m = /export const COMMUNITY_BASE_VERSION = "([^"]+)";/.exec(src);
  if (!m) throw new Error("COMMUNITY_BASE_VERSION not found");
  return m[1];
}

function loadApplyModules() {
  const syncJs = path.join(root, "out", "community-sync.js");
  const manifestJs = path.join(root, "out", "grok30m-manifest.js");
  const overlayJs = path.join(root, "out", "grok30m-overlay.js");
  if (!existsSync(syncJs) || !existsSync(manifestJs) || !existsSync(overlayJs)) {
    console.error("Run `npm run compile` first (need out/community-sync.js and out/grok30m-overlay.js).");
    process.exit(1);
  }
  return {
    ...require(syncJs),
    ...require(manifestJs),
    ...require(overlayJs),
  };
}

function git(gitArgs, opts = {}) {
  return execFileSync("git", gitArgs, { cwd: root, encoding: "utf8", ...opts }).trim();
}

function gh(ghArgs) {
  // A pipe is not a terminal, but a wrapped runner can still turn color on.
  // Colored JSON is not JSON.
  return execFileSync("gh", ghArgs, {
    cwd: root,
    encoding: "utf8",
    maxBuffer: 8 * 1024 * 1024,
    env: { ...process.env, NO_COLOR: "1", GH_FORCE_TTY: "0" },
  }).trim();
}

function readJson(file) {
  return JSON.parse(readFileSync(path.join(root, file), "utf8"));
}

/**
 * `gh api --paginate --slurp` returns one array per page. Some gh versions
 * concatenate those pages into a single array of releases instead. Accept both.
 */
export function flattenReleasePages(pages) {
  if (!Array.isArray(pages)) throw new Error("community releases: expected a list of pages");
  if (pages.length === 0 || !Array.isArray(pages[0])) return pages;
  const flat = [];
  for (const page of pages) {
    if (!Array.isArray(page)) throw new Error("community releases: a page was not a list");
    flat.push(...page);
  }
  return flat;
}

/**
 * `gh api --paginate --jq` prints one JSON value after another. Compact
 * `tojson` output is one object per line. Pretty output is the same objects
 * with newlines inside them. Both are a list of releases, not one JSON document.
 */
export function parseReleaseLines(raw) {
  const text = String(raw).trim();
  if (!text) return [];
  let parsed;
  try {
    parsed = JSON.parse(`[${text.replace(/}\s*\{/g, "},{")}]`);
  } catch {
    throw new Error("community releases: response was not a list of releases");
  }
  if (!Array.isArray(parsed)) throw new Error("community releases: response was not a list of releases");
  for (const release of parsed) {
    if (!release || typeof release !== "object" || Array.isArray(release)) {
      throw new Error("community releases: a line was not a release");
    }
  }
  return parsed;
}

function communityReleases() {
  // One page of 50 dropped every release older than that page, so a long gap
  // made the job skip ahead and then die on a version it was not standing on.
  // The full release objects (asset lists included) also exceed the default
  // exec buffer, so the planner died before it could choose a tag. Ask only
  // for the fields the choice uses.
  const raw = gh([
    "api",
    "--paginate",
    "--jq",
    ".[] | {tag_name,draft,prerelease,published_at} | tojson",
    `repos/${COMMUNITY_GITHUB_REPO}/releases?per_page=100`,
  ]);
  const releases = parseReleaseLines(raw);
  if (!releases.some((release) => release.tag_name || release.name)) {
    throw new Error("community releases: none had a tag");
  }
  return releases;
}

function plan(forcedTag) {
  const pkg = readJson("package.json");
  const base = readBaseVersion();
  if (forcedTag) {
    const version = String(forcedTag).replace(/^v/i, "");
    return {
      action: "sync",
      communityTag: forcedTag.startsWith("v") ? forcedTag : `v${version}`,
      communityVersion: version,
      grokVersion: bumpPatchVersion(pkg.version),
      base,
    };
  }
  const next = nextCommunityRelease(base, communityReleases());
  if (!next) {
    return {
      action: "current",
      base,
      grokVersion: pkg.version,
    };
  }
  return {
    action: "sync",
    communityTag: next.tag,
    communityVersion: next.version,
    grokVersion: bumpPatchVersion(pkg.version),
    base,
  };
}

function ensureUpstream() {
  const remotes = git(["remote"]).split("\n");
  if (!remotes.includes(COMMUNITY_REMOTE)) {
    git(["remote", "add", COMMUNITY_REMOTE, UPSTREAM_URL]);
  }
}

function conflictedFiles() {
  const out = git(["diff", "--name-only", "--diff-filter=U"], { stdio: ["ignore", "pipe", "pipe"] });
  return out ? out.split("\n").filter(Boolean) : [];
}

function isWorkflow(file) {
  return file === ".github/workflows" || file.startsWith(".github/workflows/");
}

/** Files whose merge conflict is settled by taking community's copy. */
export function takesCommunityCopy(file, overlayPaths = []) {
  if (
    file === "package.json"
    || file === "package-lock.json"
    || file === "package.nls.json"
    || file === "package.nls.zh-cn.json"
  ) return true;
  // The sync rewrites these after the merge so the pages and the bundles match.
  if (/^l10n\/bundle\.l10n(\.[A-Za-z-]+)?\.json$/.test(file)) return true;
  return overlayPaths.includes(file);
}

function keepOurWorkflows() {
  // GITHUB_TOKEN can push the merge, and GitHub rejects that push if it
  // creates or edits a workflow. There is no workflows: scope to grant it.
  // Community's workflow updates stay upstream; this fork keeps its own.
  const added = git([
    "diff", "--name-only", "--cached", "--diff-filter=A", "--", ".github/workflows",
  ]).split("\n").filter(Boolean);
  for (const file of added) {
    git(["rm", "-f", "--cached", "--", file]);
    rmSync(path.join(root, file), { force: true });
  }
  git(["checkout", "HEAD", "--", ".github/workflows"]);
}

function readNls(file) {
  const abs = path.join(root, file);
  if (!existsSync(abs)) return undefined;
  return JSON.parse(readFileSync(abs, "utf8"));
}

function writeManifest(version, applyGrok30mManifest) {
  const pkg = readJson("package.json");
  const english = readNls("package.nls.json");
  const chinese = readNls("package.nls.zh-cn.json");
  const nls = english
    ? { english, chinese: chinese ?? { ...english } }
    : undefined;
  const next = applyGrok30mManifest(pkg, { version, nls });
  writeFileSync(path.join(root, "package.json"), `${JSON.stringify(next, null, 2)}\n`);
  if (!nls) return;
  writeFileSync(path.join(root, "package.nls.json"), `${JSON.stringify(nls.english, null, 2)}\n`);
  writeFileSync(path.join(root, "package.nls.zh-cn.json"), `${JSON.stringify(nls.chinese, null, 2)}\n`);
}

function bumpSources(communityVersion, grokVersion, mods) {
  const {
    replaceCommunityBaseVersion,
    replaceCommunityBaseVersionTest,
    prependGrok30mChangelog,
    applyGrok30mManifest,
  } = mods;
  const syncPath = path.join(root, "src", "community-sync.ts");
  writeFileSync(
    syncPath,
    replaceCommunityBaseVersion(readFileSync(syncPath, "utf8"), communityVersion),
  );
  const testPath = path.join(root, "test", "community-sync.test.ts");
  writeFileSync(
    testPath,
    replaceCommunityBaseVersionTest(readFileSync(testPath, "utf8"), communityVersion),
  );
  const logPath = path.join(root, "CHANGELOG-Grok30m.md");
  writeFileSync(
    logPath,
    prependGrok30mChangelog(readFileSync(logPath, "utf8"), grokVersion, communityVersion),
  );
  writeManifest(grokVersion, applyGrok30mManifest);
}

function reapplyOverlay(applyGrok30mFile, overlayPaths) {
  const changed = [];
  for (const rel of overlayPaths) {
    const abs = path.join(root, rel);
    if (!existsSync(abs)) continue;
    const before = readFileSync(abs, "utf8");
    const after = applyGrok30mFile(rel, before);
    if (after !== before) {
      writeFileSync(abs, after);
      changed.push(rel);
    }
  }
  if (changed.length) console.log(`Reapplied Grok30m overlay:\n${changed.join("\n")}`);
}

function alignPanelBundles(alignL10nBundles) {
  const extractPath = path.join(root, "scripts", "l10n-extract.cjs");
  const dir = path.join(root, "l10n");
  if (!existsSync(extractPath) || !existsSync(dir)) return;
  const { collect } = require(extractPath);
  const { keys, problems } = collect();
  if (problems.length) {
    throw new Error(`Grok30m l10n keys are not string literals:\n${problems.join("\n")}`);
  }
  const bundles = {};
  for (const name of readdirSync(dir)) {
    if (!/^bundle\.l10n(\.[a-z-]+)?\.json$/.test(name)) continue;
    bundles[name] = JSON.parse(readFileSync(path.join(dir, name), "utf8"));
  }
  if (!bundles["bundle.l10n.json"]) return;
  const aligned = alignL10nBundles(keys, bundles);
  const changed = [];
  for (const [name, value] of Object.entries(aligned)) {
    const abs = path.join(dir, name);
    if (JSON.stringify(JSON.parse(readFileSync(abs, "utf8"))) === JSON.stringify(value)) continue;
    writeFileSync(abs, `${JSON.stringify(value, null, 2)}\n`);
    changed.push(`l10n/${name}`);
  }
  if (changed.length) console.log(`Aligned panel translations:\n${changed.join("\n")}`);
}

function applySync(decision) {
  if (decision.action !== "sync") {
    console.log(`Already on community ${decision.base}.`);
    return;
  }
  const mods = loadApplyModules();
  const branch = git(["rev-parse", "--abbrev-ref", "HEAD"]);
  if (branch !== "grok30m") {
    console.error(`Switch to branch grok30m first (currently ${branch}).`);
    process.exit(1);
  }
  ensureUpstream();
  git(["fetch", COMMUNITY_REMOTE, "--no-tags", `+refs/tags/${decision.communityTag}:refs/tags/${decision.communityTag}`]);
  const overlayPaths = mods.GROK30M_OVERLAY_PATHS;
  try {
    git(["merge", "--no-commit", "--no-edit", decision.communityTag]);
  } catch {
    const files = conflictedFiles();
    const leftover = files.filter((f) => !takesCommunityCopy(f, overlayPaths) && !isWorkflow(f));
    if (leftover.length) {
      try { git(["merge", "--abort"]); } catch { /* still merging */ }
      console.error(`Merge conflicts (not auto-resolved):\n${leftover.join("\n")}`);
      process.exit(2);
    }
    for (const file of files) {
      if (isWorkflow(file)) {
        git(["checkout", "--ours", "--", file]);
        git(["add", "--", file]);
        continue;
      }
      if (!takesCommunityCopy(file, overlayPaths)) continue;
      git(["checkout", "--theirs", "--", file]);
      git(["add", "--", file]);
    }
  }
  keepOurWorkflows();
  git(["commit", "--no-edit"]);
  reapplyOverlay(mods.applyGrok30mFile, overlayPaths);
  if (typeof mods.alignL10nBundles === "function") alignPanelBundles(mods.alignL10nBundles);
  bumpSources(decision.communityVersion, decision.grokVersion, mods);
  execFileSync("npm", ["version", decision.grokVersion, "--no-git-tag-version", "--allow-same-version"], {
    cwd: root,
    stdio: "inherit",
  });
  writeManifest(decision.grokVersion, mods.applyGrok30mManifest);
  console.log(`Merged ${decision.communityTag}; Grok30m → ${decision.grokVersion}.`);
}

function invokedDirectly() {
  const entry = process.argv[1];
  if (!entry) return false;
  return path.resolve(entry) === fileURLToPath(import.meta.url);
}

if (invokedDirectly()) {
  if (!planOnly && !apply) {
    console.error("Usage: node scripts/sync-community.mjs --plan|--apply [--tag vX.Y.Z]");
    process.exit(1);
  }
  const decision = plan(tagArg);
  if (planOnly) {
    process.stdout.write(`${JSON.stringify(decision, null, 2)}\n`);
    process.exit(0);
  }
  applySync(decision);
}
