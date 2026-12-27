import { execFileSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import * as path from "node:path";
import { describe, it, expect } from "vitest";
import { applyGrok30mManifest, grok30mCommandTitle, type Grok30mNls } from "../src/grok30m-manifest";

const root = path.resolve(__dirname, "..");

describe("applyGrok30mManifest", () => {
  const community = {
    name: "grok-vscode-phuryn",
    displayName: "Grok Build (Community)",
    publisher: "PawelHuryn",
    version: "4.6.0",
    description: "community",
    activationEvents: ["onStartupFinished"],
    contributes: {
      viewsContainers: {
        activitybar: [{ id: "grokPrimary", title: "Grok", icon: "resources/grok-icon.svg" }],
        secondarySidebar: [{ id: "grokSidebar", title: "Grok", icon: "resources/grok-icon.svg" }],
      },
      views: {
        grokSidebar: [{ type: "webview", id: "grok.chat", name: "Grok" }],
        grokProjects: [{ type: "webview", id: "grok.projects", name: "Projects" }],
      },
      commands: [{ command: "grok.open", title: "Grok: Open" }],
      configuration: {
        title: "Grok",
        properties: { "grok.foo": { type: "boolean", default: true } },
      },
    },
  };

  it("turns a community manifest into editor-tab Grok30m without dropping community settings", () => {
    const next = applyGrok30mManifest(community, { version: "2.1.1" });
    expect(next.name).toBe("grok30m");
    expect(next.publisher).toBe("grok30m");
    expect(next.version).toBe("2.1.1");
    const contributes = next.contributes as {
      viewsContainers: Record<string, { title: string }[]>;
      views: Record<string, { id: string; when?: string }[]>;
      commands: { command: string; title: string }[];
      configuration: { title: string; properties: Record<string, { default?: unknown }> };
    };
    expect(contributes.viewsContainers.activitybar[0].title).toBe("Grok30m");
    expect(contributes.views.grokSidebar[0].when).toContain("preferredLocation");
    expect(contributes.views.grokPrimary.some((v) => v.id === "grok.sessions")).toBe(true);
    expect(contributes.commands.some((c) => c.command === "grok.panel.open")).toBe(true);
    expect(contributes.commands.find((c) => c.command === "grok.open")?.title).toBe("Grok30m: Open");
    expect(contributes.configuration.properties["grok.foo"]).toEqual({ type: "boolean", default: true });
    expect(contributes.configuration.properties["grok.preferredLocation"].default).toBe("panel");
    expect(next.activationEvents).toContain("onWebviewPanel:grok.panel");
  });

  it("is safe to re-apply to the current Grok30m package.json", () => {
    const pkg = JSON.parse(readFileSync(path.join(root, "package.json"), "utf8")) as Record<string, unknown>;
    const nlsPath = path.join(root, "package.nls.json");
    const zhPath = path.join(root, "package.nls.zh-cn.json");
    const nls = existsSync(nlsPath)
      ? {
          english: JSON.parse(readFileSync(nlsPath, "utf8")) as Record<string, string>,
          chinese: existsSync(zhPath)
            ? JSON.parse(readFileSync(zhPath, "utf8")) as Record<string, string>
            : undefined,
        }
      : undefined;
    const next = applyGrok30mManifest(pkg, { version: "2.1.0", nls });
    const contributes = next.contributes as {
      configuration: { properties: Record<string, { default?: unknown }> };
      commands: { command: string }[];
    };
    expect(next.publisher).toBe("grok30m");
    expect(contributes.configuration.properties["grok.preferredLocation"].default).toBe("panel");
    expect(contributes.commands.filter((c) => c.command === "grok.panel.open")).toHaveLength(1);
  });
});

describe("applyGrok30mManifest with community translation keys", () => {
  it("keeps placeholders and writes the fork wording into both bundles", () => {
    const community = {
      name: "grok-vscode-phuryn",
      displayName: "AFK Pilot",
      publisher: "PawelHuryn",
      version: "4.17.12",
      description: "community",
      activationEvents: ["onStartupFinished"],
      contributes: {
        viewsContainers: {
          activitybar: [{ id: "grokPrimary", title: "%viewsContainers.afkPilot.title%" }],
        },
        views: {
          grokSidebar: [{ type: "webview", id: "grok.chat", name: "%views.grok.chat.name%" }],
        },
        commands: [{ command: "grok.open", title: "%commands.grok.open.title%", category: "%commands.afkPilot.category%" }],
        configuration: {
          title: "%configuration.afkPilot.title%",
          properties: {
            "grok.foo": { type: "boolean", default: true, description: "%configuration.grok.foo.description%" },
          },
        },
      },
    };
    const nls: Grok30mNls = {
      english: {
        "viewsContainers.afkPilot.title": "AFK Pilot",
        "views.grok.chat.name": "AFK Pilot",
        "commands.grok.open.title": "Open",
        "commands.afkPilot.category": "AFK Pilot",
        "configuration.afkPilot.title": "AFK Pilot",
        "configuration.grok.foo.description": "Foo",
      },
      chinese: {
        "viewsContainers.afkPilot.title": "飞行员",
        "views.grok.chat.name": "飞行员",
        "commands.grok.open.title": "打开",
        "commands.afkPilot.category": "飞行员",
        "configuration.afkPilot.title": "飞行员",
        "configuration.grok.foo.description": "Foo",
      },
    };
    const next = applyGrok30mManifest(community, { version: "2.1.44", nls });
    const again = applyGrok30mManifest(next, { version: "2.1.44", nls });
    expect(JSON.stringify(again)).toBe(JSON.stringify(next));
    const contributes = next.contributes as {
      viewsContainers: Record<string, { title: string }[]>;
      views: Record<string, { id: string; name: string }[]>;
      commands: { command: string; title: string }[];
      configuration: { title: string; properties: Record<string, { description?: string; markdownDescription?: string }> };
    };
    expect(contributes.viewsContainers.activitybar[0].title).toBe("%viewsContainers.afkPilot.title%");
    expect(nls.english["viewsContainers.afkPilot.title"]).toBe("Grok30m");
    expect(nls.chinese?.["viewsContainers.afkPilot.title"]).toBe("Grok30m");
    expect(contributes.views.grokPrimary.some((view) => view.id === "grok.sessions" && view.name === "%views.grok.sessions.name%")).toBe(true);
    expect(nls.english["views.grok.sessions.name"]).toBe("Sessions");
    expect(contributes.commands.find((command) => command.command === "grok.open")?.title).toBe("%commands.grok.open.title%");
    expect(nls.english["commands.grok.open.title"]).toBe("Open");
    expect(contributes.commands.find((command) => command.command === "grok.panel.open")?.title).toBe("%commands.grok.panel.open.title%");
    expect(contributes.configuration.properties["grok.autoUpdate"].markdownDescription).toMatch(/^%configuration\.grok\.autoUpdate\.markdownDescription%$/);
    expect(nls.english["configuration.grok.autoUpdate.markdownDescription"]).toContain("https://github.com/thirtym/grok30m/releases/latest");
    expect(nls.chinese?.["configuration.grok.autoUpdate.markdownDescription"]).toContain("https://github.com/thirtym/grok30m/releases/latest");
    expect(Object.keys(nls.chinese ?? {}).sort()).toEqual(Object.keys(nls.english).sort());
  });

  it("satisfies community 4.17.12's manifest translation check", () => {
    const show = (file: string) => {
      try {
        return execFileSync("git", ["show", `v4.17.12:${file}`], { cwd: root, encoding: "utf8", maxBuffer: 8 * 1024 * 1024 });
      } catch {
        return undefined;
      }
    };
    const pkgRaw = show("package.json");
    const englishRaw = show("package.nls.json");
    const chineseRaw = show("package.nls.zh-cn.json");
    if (!pkgRaw || !englishRaw || !chineseRaw) return;
    const pkg = JSON.parse(pkgRaw) as Record<string, unknown>;
    const nls: Grok30mNls = { english: JSON.parse(englishRaw), chinese: JSON.parse(chineseRaw) };
    const next = applyGrok30mManifest(pkg, { version: "2.1.44", nls });
    const raw = JSON.stringify(next);
    const placeholder = /^%([A-Za-z0-9._-]+)%$/;
    const contributes = next.contributes as {
      viewsContainers: Record<string, Array<{ title: string }>>;
      views: Record<string, Array<{ name: string }>>;
      commands: Array<{ title: string; category?: string }>;
      configuration: {
        title: string;
        properties: Record<string, { description?: string; markdownDescription?: string; enumDescriptions?: string[] }>;
      };
    };
    const values = [
      ...Object.values(contributes.viewsContainers).flatMap((group) => group.map((item) => item.title)),
      ...Object.values(contributes.views).flatMap((group) => group.map((item) => item.name)),
      ...contributes.commands.flatMap((command) => [command.title, command.category].filter((value): value is string => !!value)),
      contributes.configuration.title,
      ...Object.values(contributes.configuration.properties).flatMap((spec) => [
        spec.description,
        spec.markdownDescription,
        ...(spec.enumDescriptions ?? []),
      ].filter((value): value is string => typeof value === "string")),
    ];
    expect(values.filter((value) => !placeholder.test(value))).toEqual([]);
    const keys = [...new Set([...raw.matchAll(/%([A-Za-z0-9._-]+)%/g)].map((match) => match[1]))];
    expect(keys.filter((key) => !(key in nls.english))).toEqual([]);
    expect(keys.length).toBe(Object.keys(nls.english).length);
    expect(Object.keys(nls.chinese ?? {}).sort()).toEqual(Object.keys(nls.english).sort());
    const urls = (value: string) => (value.match(/https?:\/\/[^\s)]+/g) || []).sort().join("|");
    const lost = Object.keys(nls.english).filter((key) => urls(nls.english[key]) !== urls(nls.chinese?.[key] ?? ""));
    expect(lost).toEqual([]);
  });
});

describe("grok30mCommandTitle", () => {
  it("retitles community Grok commands and leaves AFK Pilot / Grok30m alone", () => {
    expect(grok30mCommandTitle("Grok: Open")).toBe("Grok30m: Open");
    expect(grok30mCommandTitle("Add Selection to Grok")).toBe("Add Selection to Grok30m");
    expect(grok30mCommandTitle("Grok30m: Open")).toBe("Grok30m: Open");
    expect(grok30mCommandTitle("AFK Pilot: Link this device")).toBe("AFK Pilot: Link this device");
  });
});
