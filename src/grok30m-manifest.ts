/**
 * Re-apply Grok30m identity + session-tab contributes onto a community
 * package.json. Run after every upstream merge so a clean merge cannot
 * silently become PawelHuryn.grok-vscode-phuryn again (2.0.1).
 */

export const GROK30M_DESCRIPTION =
  "Grok30m — fork of the community Grok Build VS Code client with Claude-style editor tabs, dedicated Sessions sidebar, and auto-hide for automated sessions. Requires the Grok Build CLI plus SuperGrok, X Premium+, or an xAI API key. Based on Pawel Huryn's grok-build-vscode. Not affiliated with or endorsed by xAI.";

const AUTO_UPDATE_TEXT =
  "Keep Grok30m current from the public GitHub Releases feed ([thirtym/grok30m](https://github.com/thirtym/grok30m/releases/latest)). Checks on this computer *and* on SSH remotes (each host has its own install). Turn off to only update when you run **Grok30m: Check for Updates**.";
const PREFERRED_PANEL_TEXT = "Editor tab — chat stays open while you edit files (Claude Code style)";
const PREFERRED_SIDEBAR_TEXT = "Sidebar — original Grok layout with chat in the side panel";
const PREFERRED_LOCATION_TEXT = "Where Grok chat opens by default.";
const SESSIONS_SIDEBAR_TEXT =
  "Show session history in a dedicated Sessions sidebar view instead of the in-chat history dropdown.";
const HIDE_AUTO_TEXT =
  "Hide automated sessions tagged [Auto:review], [Auto:deploy], or [Auto:robot] from session history. Toggle live in the Sessions sidebar.";

const EXTRA_ACTIVATION = [
  "onStartupFinished",
  "onView:grok.sessions",
  "onWebviewPanel:grok.panel",
  "onCommand:grok.panel.open",
  "onCommand:grok.sidebar.open",
  "onCommand:grok.checkForUpdates",
];

const EXTRA_COMMANDS = [
  { command: "grok.panel.open", title: "Grok30m: Open in Editor Tab" },
  { command: "grok.sidebar.open", title: "Grok30m: Open in Sidebar" },
  { command: "grok.checkForUpdates", title: "Grok30m: Check for Updates" },
];

type JsonObject = Record<string, unknown>;

function asObject(value: unknown): JsonObject {
  return value && typeof value === "object" && !Array.isArray(value) ? value as JsonObject : {};
}

function asArray<T>(value: unknown): T[] {
  return Array.isArray(value) ? value as T[] : [];
}

export function grok30mCommandTitle(title: string): string {
  if (title.startsWith("AFK Pilot:")) return title;
  if (title.includes("Grok30m")) return title;
  return title.replace(/\bGrok\b/g, "Grok30m");
}

const PLACEHOLDER = /^%([A-Za-z0-9._-]+)%$/;

export type Grok30mNls = {
  english: Record<string, string>;
  chinese?: Record<string, string>;
};

function placeholderKey(value: unknown): string | undefined {
  if (typeof value !== "string") return undefined;
  return PLACEHOLDER.exec(value)?.[1];
}

function usesNls(pkg: JsonObject): boolean {
  const contributes = asObject(pkg.contributes);
  if (placeholderKey(asObject(contributes.configuration).title)) return true;
  if (asArray<JsonObject>(contributes.commands).some((command) => placeholderKey(command.title))) return true;
  const containers = asObject(contributes.viewsContainers);
  return Object.values(containers).some((group) =>
    asArray<JsonObject>(group).some((item) => placeholderKey(item.title)),
  );
}

export function applyGrok30mManifest(
  pkg: JsonObject,
  opts: { version: string; nls?: Grok30mNls },
): JsonObject {
  const nlsMode = usesNls(pkg);
  if (nlsMode && !opts.nls) {
    throw new Error("Grok30m manifest needs package.nls.json: community strings are translation keys");
  }
  const bundles = opts.nls;
  const text = (current: unknown, english: string, fallbackKey: string): string => {
    if (!nlsMode || !bundles) return english;
    const key = placeholderKey(current) ?? fallbackKey;
    bundles.english[key] = english;
    if (bundles.chinese) bundles.chinese[key] = english;
    return `%${key}%`;
  };
  const next: JsonObject = { ...pkg };
  next.name = "grok30m";
  next.displayName = "Grok30m";
  next.publisher = "grok30m";
  next.version = opts.version;
  next.description = GROK30M_DESCRIPTION;
  next.author = { name: "Grok30m contributors", url: "https://github.com/thirtym/grok30m" };
  next.homepage = "https://github.com/thirtym/grok30m";
  next.bugs = { url: "https://github.com/thirtym/grok30m/issues" };
  next.repository = { type: "git", url: "https://github.com/thirtym/grok30m.git" };
  next.extensionKind = ["workspace"];

  const activation = asArray<string>(pkg.activationEvents);
  next.activationEvents = [...new Set([...activation, ...EXTRA_ACTIVATION])];

  const contributes = { ...asObject(pkg.contributes) };
  const containers = { ...asObject(contributes.viewsContainers) };
  for (const key of Object.keys(containers)) {
    const group = asArray<JsonObject>(containers[key]).map((c) => ({
      ...c,
      title: text(c.title, "Grok30m", `viewsContainers.${String(c.id)}.title`),
    }));
    containers[key] = group;
  }
  contributes.viewsContainers = containers;

  const views = { ...asObject(contributes.views) };
  const sidebarViews = asArray<JsonObject>(views.grokSidebar).map((v) => {
    if (v.id !== "grok.chat") return { ...v };
    return {
      ...v,
      name: text(v.name, "Chat", "views.grok.chat.name"),
      when: "config.grok.preferredLocation == 'sidebar' || !config.grok.sessionsSidebar",
    };
  });
  views.grokSidebar = sidebarViews;
  views.grokProjects = asArray<JsonObject>(views.grokProjects).map((v) => {
    if (v.id !== "grok.projects") return { ...v };
    return { ...v, when: "!config.grok.sessionsSidebar" };
  });
  const primaryViews = asArray<JsonObject>(views.grokPrimary).filter((v) => v.id !== "grok.sessions");
  primaryViews.push({
    type: "webview",
    id: "grok.sessions",
    name: text(undefined, "Sessions", "views.grok.sessions.name"),
    when: "config.grok.sessionsSidebar",
  });
  views.grokPrimary = primaryViews;
  contributes.views = views;

  const commands: JsonObject[] = asArray<JsonObject>(contributes.commands).map((c) => {
    const title = typeof c.title === "string" ? c.title : "";
    const key = placeholderKey(title);
    if (nlsMode && bundles && key) {
      const current = bundles.english[key];
      if (typeof current === "string") {
        const renamed = grok30mCommandTitle(current);
        if (renamed !== current) {
          bundles.english[key] = renamed;
          if (bundles.chinese) bundles.chinese[key] = renamed;
        }
      }
      return { ...c, title };
    }
    const renamed = grok30mCommandTitle(title);
    return {
      ...c,
      title: text(title, renamed, `commands.${String(c.command)}.title`),
    };
  });
  for (const extra of EXTRA_COMMANDS) {
    if (!commands.some((c) => c.command === extra.command)) {
      commands.push({
        ...extra,
        title: text(undefined, extra.title, `commands.${extra.command}.title`),
      });
    }
  }
  contributes.commands = commands;

  const configuration = { ...asObject(contributes.configuration) };
  configuration.title = text(configuration.title, "Grok30m", "configuration.title");
  const previousProps = asObject(configuration.properties);
  const previousAuto = asObject(previousProps["grok.autoUpdate"]);
  const previousLocation = asObject(previousProps["grok.preferredLocation"]);
  const previousEnum = asArray<string>(previousLocation.enumDescriptions);
  const previousSessions = asObject(previousProps["grok.sessionsSidebar"]);
  const previousHide = asObject(previousProps["grok.hideAutoSessions"]);
  const properties = {
    ...previousProps,
    "grok.autoUpdate": {
      type: "boolean",
      default: true,
      markdownDescription: text(
        previousAuto.markdownDescription,
        AUTO_UPDATE_TEXT,
        "configuration.grok.autoUpdate.markdownDescription",
      ),
    },
    "grok.preferredLocation": {
      type: "string",
      enum: ["panel", "sidebar"],
      enumDescriptions: [
        text(previousEnum[0], PREFERRED_PANEL_TEXT, "configuration.grok.preferredLocation.enumDescriptions.0"),
        text(previousEnum[1], PREFERRED_SIDEBAR_TEXT, "configuration.grok.preferredLocation.enumDescriptions.1"),
      ],
      default: "panel",
      description: text(
        previousLocation.description,
        PREFERRED_LOCATION_TEXT,
        "configuration.grok.preferredLocation.description",
      ),
    },
    "grok.sessionsSidebar": {
      type: "boolean",
      default: true,
      description: text(
        previousSessions.description,
        SESSIONS_SIDEBAR_TEXT,
        "configuration.grok.sessionsSidebar.description",
      ),
    },
    "grok.hideAutoSessions": {
      type: "boolean",
      default: true,
      description: text(previousHide.description, HIDE_AUTO_TEXT, "configuration.grok.hideAutoSessions.description"),
    },
  };
  configuration.properties = properties;
  contributes.configuration = configuration;

  next.contributes = contributes;
  return next;
}
