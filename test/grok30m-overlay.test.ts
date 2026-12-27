import { execFileSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import * as path from "node:path";
import { describe, expect, it } from "vitest";
import {
  GROK30M_OVERLAY_PATHS,
  SIDEBAR_TAB_METHODS,
  alignL10nBundles,
  applyGrok30mFile,
} from "../src/grok30m-overlay";

const root = path.resolve(__dirname, "..");

function read(rel: string): string {
  return readFileSync(path.join(root, rel), "utf8");
}

function show(tag: string, rel: string): string | undefined {
  try {
    return execFileSync("git", ["show", `${tag}:${rel}`], {
      cwd: root,
      encoding: "utf8",
      maxBuffer: 64 * 1024 * 1024,
    });
  } catch {
    return undefined;
  }
}

describe("Grok30m overlay", () => {
  it("is idempotent on the current tree", () => {
    for (const rel of GROK30M_OVERLAY_PATHS) {
      if (!existsSync(path.join(root, rel))) continue;
      const src = read(rel);
      expect(applyGrok30mFile(rel, src), rel).toBe(src);
    }
  });

  it("sidebar method block matches the live tab implementation", () => {
    const sidebar = read("src/sidebar.ts");
    const start = sidebar.indexOf("  attachSessionsView(");
    const end = sidebar.indexOf("  private chatLocalResourceRoots(");
    expect(sidebar.slice(start, end)).toBe(SIDEBAR_TAB_METHODS);
  });

  it("restamps a community README even when the title changes", () => {
    const src = "# GUI for Grok Build & Muse Code\n\nTwo ways to use the same agent UI.\n";
    const stamped = applyGrok30mFile("README.md", src);
    expect(stamped.startsWith("# Grok30m\n")).toBe(true);
    expect(stamped).toContain("Two ways to use");
    expect(applyGrok30mFile("README.md", stamped)).toBe(stamped);
  });

  it("puts session-tab tokens back onto community 4.11.1", () => {
    const tag = "v4.11.1";
    const sidebar = show(tag, "src/sidebar.ts");
    if (sidebar === undefined) return;
    const stamped = applyGrok30mFile("src/sidebar.ts", sidebar);
    expect(stamped).toContain("private webviewFor(");
    expect(stamped).toContain("claimPanelSession");
    expect(stamped).toContain('m.type === "composerFocus" && m.focused === false');
    expect(stamped).toContain("useSessionsSidebar()");
    expect(stamped).toContain("setRepoIcon");
    expect(applyGrok30mFile("src/sidebar.ts", stamped)).toBe(stamped);

    for (const rel of GROK30M_OVERLAY_PATHS) {
      const theirs = show(tag, rel);
      if (theirs === undefined) continue;
      const once = applyGrok30mFile(rel, theirs);
      expect(applyGrok30mFile(rel, once), rel).toBe(once);
    }

    const protocol = applyGrok30mFile("src/protocol.ts", show(tag, "src/protocol.ts")!);
    expect(protocol).toContain('{ type: "sessionsReady" }');
    expect(protocol).toContain("setHideAutoSessions: true");
    expect(protocol).toContain("hideAutoSessions?: boolean");
    expect(protocol).toContain("setRepoIcon");

    const helpers = applyGrok30mFile("media/webview-helpers.js", show(tag, "media/webview-helpers.js")!);
    expect(helpers).toContain('"sessionsReady", "setHideAutoSessions"');
    expect(helpers).toContain('"setRepoIcon"');

    const chat = applyGrok30mFile("media/chat.js", show(tag, "media/chat.js")!);
    expect(chat).toContain("if (historyBtn) historyBtn.innerHTML");
    expect(chat).toContain("if (historyBtn) historyBtn.onclick");
  });

  it("puts the sessions view and the update check back onto community extension.ts", () => {
    for (const tag of ["v4.14.2", "v4.15.6"] as const) {
      const src = show(tag, "src/extension.ts");
      if (src === undefined) continue;
      const stamped = applyGrok30mFile("src/extension.ts", src);
      expect(stamped, tag).toContain('createOutputChannel("Grok30m")');
      expect(stamped, tag).toContain("new GrokSessionsView(sidebar)");
      expect(stamped, tag).toContain("sidebar.openPreferred()");
      expect(stamped, tag).toContain("grok.checkForUpdates");
      expect(stamped, tag).not.toContain("revealCommandFor");
      expect(applyGrok30mFile("src/extension.ts", stamped), tag).toBe(stamped);
    }
  });

  it("checks the host resume handler for the openedAt stamp", () => {
    const sidebar = show("v4.15.0", "src/sidebar.ts");
    const testSrc = show("v4.15.0", "test/recent-strict.test.ts");
    if (sidebar === undefined || testSrc === undefined) return;
    const stampedSidebar = applyGrok30mFile("src/sidebar.ts", sidebar);
    const start = stampedSidebar.lastIndexOf('      case "resumeSession":');
    const body = stampedSidebar.slice(start, stampedSidebar.indexOf("        break;", start));
    expect(body).toContain("msg.claim === true");
    const stamped = applyGrok30mFile("test/recent-strict.test.ts", testSrc);
    expect(stamped).toContain("source.lastIndexOf('      case \"resumeSession\":')");
    expect(applyGrok30mFile("test/recent-strict.test.ts", stamped)).toBe(stamped);
  });

  it("expects the renamed command titles community still writes as Grok", () => {
    const src = show("v4.14.0", "test/protocol.test.ts");
    if (src === undefined) return;
    const stamped = applyGrok30mFile("test/protocol.test.ts", src);
    expect(stamped).toContain('title: "Grok30m: Continue on Phone"');
    expect(stamped).not.toContain('title: "Grok:');
    expect(applyGrok30mFile("test/protocol.test.ts", stamped)).toBe(stamped);
    const later = show("v4.15.6", "test/protocol.test.ts");
    if (later === undefined) return;
    expect(applyGrok30mFile("test/protocol.test.ts", later)).toBe(later);
  });

  it("keeps one editor-tab callback when a merge leaves both signatures", () => {
    const src = `export interface HostEditorWebview extends HostDisposable {
  readonly webview: HostWebview;
  readonly visible: boolean;
  title?: string;
  reveal(): void;
  onDidChangeViewState?(listener: () => void): HostDisposable;
  onDidDispose(listener: () => void): HostDisposable;
  onDidChangeViewState?(listener: (active: boolean) => void): HostDisposable;
  setTitle?(title: string): void;
}
`;
    const stamped = applyGrok30mFile("src/host.ts", src);
    expect(stamped.match(/onDidChangeViewState/g)).toHaveLength(1);
    expect(stamped).toContain("listener: (active: boolean) => void");
    expect(stamped).toContain("readonly visible: boolean");
    expect(applyGrok30mFile("src/host.ts", stamped)).toBe(stamped);
  });

  it("passes a boolean from community's editor webview helper", () => {
    const src = `    onDidChangeViewState(listener) {
      return panel.onDidChangeViewState(listener);
    },
`;
    const stamped = applyGrok30mFile("src/vscode-host.ts", src);
    expect(stamped).toContain("listener(e.webviewPanel.active)");
    expect(stamped).toContain("setTitle(title: string)");
    expect(applyGrok30mFile("src/vscode-host.ts", stamped)).toBe(stamped);
  });

  it("stamps the community tags the sync still has to cross", () => {
    for (const tag of ["v4.17.2", "v4.17.13", "v4.18.0", "v5.0.0", "v5.2.2"]) {
      for (const rel of GROK30M_OVERLAY_PATHS) {
        const src = show(tag, rel);
        if (src === undefined) continue;
        const once = applyGrok30mFile(rel, src);
        expect(applyGrok30mFile(rel, once), `${tag} ${rel}`).toBe(once);
      }
      const sidebar = show(tag, "src/sidebar.ts");
      if (sidebar === undefined) continue;
      const stamped = applyGrok30mFile("src/sidebar.ts", sidebar);
      expect(stamped, tag).toContain("thirtym/grok30m");
      expect(stamped, tag).toContain('sessionsViewId = "grok.sessions"');
      expect(stamped, tag).toContain('useSessionsSidebar() ? "" :');
      if (tag !== "v4.17.2") expect(stamped, tag).toContain('l10n("Session history")');
    }
  });

  it("names the settings page Grok30m once community wraps titles in l10n", () => {
    const src = show("v4.17.13", "media/settings.js");
    if (src === undefined) return;
    const stamped = applyGrok30mFile("media/settings.js", src);
    expect(stamped).toContain('title: l10n("Grok30m")');
    expect(stamped).toContain('title: l10n("Community releases")');
    expect(stamped).toContain('description: l10n("phuryn/grok-build-vscode — the build this fork tracks.")');
    expect(stamped).toContain('actionLabel: l10n("Open")');
    expect(stamped).not.toContain('l10n("This extension")');
    expect(stamped).not.toContain('l10n("AFK Pilot extension")');
    expect(applyGrok30mFile("media/settings.js", stamped)).toBe(stamped);
  });

  it("puts fork sentences into every language bundle and drops unused ones", () => {
    const aligned = alignL10nBundles(
      ["Open", "Grok30m", "Based on community"],
      {
        "bundle.l10n.json": { "This extension": "This extension", Open: "Open" },
        "bundle.l10n.zh-cn.json": { "This extension": "此扩展", Open: "打开" },
      },
    );
    expect(aligned["bundle.l10n.json"]).toEqual({
      "Based on community": "Based on community",
      Grok30m: "Grok30m",
      Open: "Open",
    });
    expect(aligned["bundle.l10n.zh-cn.json"]).toEqual({
      "Based on community": "Based on community",
      Grok30m: "Grok30m",
      Open: "打开",
    });
  });

  it("keeps community's mode payload and still posts it to the session tab", () => {
    const cases = [
      ["v4.13.0", "modes: sessionModes(session.provider)"],
      ["v4.15.6", "sessionModeMessage(session, this.displayMode(session))"],
    ] as const;
    for (const [tag, marker] of cases) {
      const sidebar = show(tag, "src/sidebar.ts");
      if (sidebar === undefined) continue;
      const stamped = applyGrok30mFile("src/sidebar.ts", sidebar);
      const start = stamped.indexOf("private postMode(");
      const body = stamped.slice(start, stamped.indexOf("\n  }", start));
      expect(body, tag).toContain(marker);
      expect(body, tag).toContain("const webview = this.webviewFor(session);");
      expect(body, tag).not.toContain("this.view?.webview");
      if (tag === "v4.15.6") {
        expect(stamped).toContain(
          '<h2>${isCloudEnvironment() ? "AFK Pilot Cloud" : "Grok30m"}</h2>',
        );
        expect(stamped).toContain("thirtym/grok30m");
      }
      expect(applyGrok30mFile("src/sidebar.ts", stamped), tag).toBe(stamped);
    }
  });
});
