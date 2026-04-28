import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import path from "path";
import fs from "fs";
import { execute } from "../bridge.js";
import { textContent, errorContent } from "../types.js";
import { loadConfig, saveConfig, initConfig, computeContentHash, type MirrorConfig } from "../mirror/config.js";
import { mapLocalFiles, detectPreprocessor, wrapHtmlBoilerplate } from "../mirror/mapper.js";
import { startWatching, stopWatching, isWatching } from "../mirror/watcher.js";
import { concatenateFiles, splitConcatenated, isArrayMapping } from "../mirror/concatenator.js";
import { getConsoleOutput, formatConsoleOutput } from "../mirror/console.js";
import { acquireLock, releaseLock, isLocked } from "../mirror/lockfile.js";

// Push current local files to the bound pen. Used by mirror_push and mirror_start
// (so a fresh start syncs disk → pen before watching). Mutates config.lastSync
// and persists it on success.
async function pushFolderOnce(
  dir: string,
  config: MirrorConfig,
): Promise<{ pushed: string[]; reason?: string }> {
  if (config.penUrl) {
    const editorUrl = config.penUrl
      .replace(/\/full\//, "/pen/")
      .replace(/\/live\//, "/pen/");
    await execute("navigate", { url: editorUrl });
  }

  const files = mapLocalFiles(dir, config);
  const args: Record<string, string> = {};
  const hashes: Record<string, string> = {};

  for (const panel of ["html", "css", "js"] as const) {
    const mapping = config.mapping[panel];
    if (!mapping) continue;

    if (isArrayMapping(mapping)) {
      const mf = concatenateFiles(dir, mapping);
      args[panel] = mf.content;
      hashes[panel] = mf.hash;
    } else if (files[panel]) {
      args[panel] = files[panel]!.content;
      hashes[panel] = files[panel]!.hash;
    }
  }

  if (Object.keys(args).length === 0) {
    return { pushed: [], reason: "No mapped files found on disk." };
  }

  await execute("update_pen", args);
  if (config.autoRun) await execute("run_preview");

  config.lastSync = {
    timestamp: new Date().toISOString(),
    hashes,
  };
  saveConfig(dir, config);

  return { pushed: Object.keys(args) };
}

export function registerMirrorTools(server: McpServer): void {
  // ─── mirror_init ─────────────────────────────────────────────────────────────

  server.registerTool(
    "mirror_init",
    {
      description:
        "Initialize local folder mirroring for a CodePen pen. " +
        "If penUrl is provided, pulls code from the pen into local files. " +
        "Otherwise creates a new pen from local files (or just writes the config if no files exist yet). " +
        "If templateId is provided, the new pen is created from that template.",
      inputSchema: {
        folder: z.string().describe("Absolute path to the local folder to mirror"),
        penUrl: z
          .string()
          .optional()
          .describe("Existing CodePen pen URL to pull from (omit to create new pen from local files)"),
        htmlFile: z.string().optional().default("index.html").describe("Local filename for HTML panel"),
        cssFile: z.string().optional().default("style.css").describe("Local filename for CSS panel"),
        jsFile: z.string().optional().default("script.js").describe("Local filename for JS panel"),
        templateId: z
          .string()
          .optional()
          .describe("CodePen template ID to base the new pen on (omit to start blank)"),
      },
    },
    async ({ folder, penUrl, htmlFile, cssFile, jsFile, templateId }) => {
      const dir = path.resolve(folder);

      if (!fs.existsSync(dir)) {
        fs.mkdirSync(dir, { recursive: true });
      }

      let penId: string | undefined;
      if (penUrl) {
        const match = penUrl.match(/\/pen\/([^/?#]+)/i);
        penId = match?.[1];
      }

      const config = initConfig(dir, {
        penUrl,
        penId,
        htmlFile: htmlFile ?? "index.html",
        cssFile: cssFile ?? "style.css",
        jsFile: jsFile ?? "script.js",
      });

      // Auto-detect preprocessors from file extensions (string mappings only)
      for (const panel of ["html", "css", "js"] as const) {
        const m = config.mapping[panel];
        if (typeof m === "string") {
          config.preprocessors![panel] = detectPreprocessor(m);
        }
      }

      let summary: string;

      if (penUrl) {
        // Pull from existing pen into local files
        const editorUrl = penUrl
          .replace(/\/full\//, "/pen/")
          .replace(/\/live\//, "/pen/")
          .replace(/\/details\//, "/pen/");

        await execute("navigate", { url: editorUrl });
        const penData = (await execute("read_pen")) as Record<string, string>;

        if (config.mapping.html && penData.html !== undefined) {
          const target = isArrayMapping(config.mapping.html) ? config.mapping.html[0] : config.mapping.html;
          fs.writeFileSync(path.join(dir, target), wrapHtmlBoilerplate(penData.html ?? ""), "utf8");
        }
        if (config.mapping.css && penData.css !== undefined) {
          const target = isArrayMapping(config.mapping.css) ? config.mapping.css[0] : config.mapping.css;
          fs.writeFileSync(path.join(dir, target), penData.css ?? "", "utf8");
        }
        if (config.mapping.js && penData.js !== undefined) {
          const target = isArrayMapping(config.mapping.js) ? config.mapping.js[0] : config.mapping.js;
          fs.writeFileSync(path.join(dir, target), penData.js ?? "", "utf8");
        }

        config.lastSync = {
          timestamp: new Date().toISOString(),
          hashes: {
            html: computeContentHash(penData.html ?? ""),
            css: computeContentHash(penData.css ?? ""),
            js: computeContentHash(penData.js ?? ""),
          },
        };
        saveConfig(dir, config);

        summary =
          `Initialized from ${penUrl}\n` +
          `Pulled HTML, CSS, JS into local files.\n` +
          `Config: ${path.join(dir, ".codepenmcp.json")}`;
      } else {
        // Optionally create from template
        if (templateId) {
          await execute("navigate", { url: "https://codepen.io/editor/pen" });
          await execute("use_template", { id: templateId });
        }

        // Push local files to a new pen (if any exist)
        const files = mapLocalFiles(dir, config);
        const args: Record<string, string> = {};

        for (const panel of ["html", "css", "js"] as const) {
          const mapping = config.mapping[panel];
          if (mapping && isArrayMapping(mapping)) {
            const mf = concatenateFiles(dir, mapping);
            args[panel] = mf.content;
          } else if (files[panel]) {
            args[panel] = files[panel]!.content;
          }
        }

        const hasSomeContent = Object.keys(args).length > 0;

        if (hasSomeContent || templateId) {
          if (!templateId) {
            await execute("navigate", { url: "https://codepen.io/editor/pen" });
          }

          if (Object.keys(args).length > 0) {
            await execute("update_pen", args);
          }

          await execute("save_pen");
          const urlResult = (await execute("get_url")) as { url: string };

          config.penUrl = urlResult.url;
          const m = urlResult.url?.match(/\/pen\/([^/?#]+)/i);
          config.penId = m?.[1];
          config.lastSync = {
            timestamp: new Date().toISOString(),
            hashes: Object.fromEntries(
              Object.entries(files).map(([panel, f]) => [panel, f!.hash]),
            ),
          };
          saveConfig(dir, config);

          summary =
            `Created new pen${templateId ? ` from template ${templateId}` : ""}: ${urlResult.url}\n` +
            `Local files pushed to CodePen.\n` +
            `Config: ${path.join(dir, ".codepenmcp.json")}`;
        } else {
          saveConfig(dir, config);
          summary =
            `Config written: ${path.join(dir, ".codepenmcp.json")}\n` +
            `No local files found yet — add your files then run mirror_push.`;
        }
      }

      return textContent(summary);
    },
  );

  // ─── mirror_push ─────────────────────────────────────────────────────────────

  server.registerTool(
    "mirror_push",
    {
      description: "One-shot push local files to the CodePen pen.",
      inputSchema: {
        folder: z.string().describe("Path to the mirrored folder"),
      },
    },
    async ({ folder }) => {
      const dir = path.resolve(folder);
      const config = loadConfig(dir);
      if (!config) return errorContent(`No .codepenmcp.json in ${dir} — run mirror_init first.`);

      const { pushed, reason } = await pushFolderOnce(dir, config);
      if (pushed.length === 0) {
        return errorContent(reason ?? "Nothing was pushed.");
      }

      let result = `Pushed ${pushed.join(", ")} to CodePen.`;

      if (config.captureConsole && config.autoRun) {
        // Brief pause to let the preview run
        await new Promise((r) => setTimeout(r, 1500));
        const consoleOut = await getConsoleOutput();
        result += formatConsoleOutput(consoleOut);
      }

      return textContent(result);
    },
  );

  // ─── mirror_pull ─────────────────────────────────────────────────────────────

  server.registerTool(
    "mirror_pull",
    {
      description: "One-shot pull CodePen code into local files.",
      inputSchema: {
        folder: z.string().describe("Path to the mirrored folder"),
      },
    },
    async ({ folder }) => {
      const dir = path.resolve(folder);
      const config = loadConfig(dir);
      if (!config) return errorContent(`No .codepenmcp.json in ${dir} — run mirror_init first.`);

      if (config.penUrl) {
        const editorUrl = config.penUrl
          .replace(/\/full\//, "/pen/")
          .replace(/\/live\//, "/pen/");
        await execute("navigate", { url: editorUrl });
      }

      const penData = (await execute("read_pen")) as Record<string, string>;
      const written: string[] = [];

      // html
      if (penData.html !== undefined) {
        const mapping = config.mapping.html;
        if (mapping) {
          const content = wrapHtmlBoilerplate(penData.html ?? "");
          if (isArrayMapping(mapping)) {
            const parts = splitConcatenated(content, mapping);
            for (const [filename, body] of Object.entries(parts)) {
              fs.writeFileSync(path.join(dir, filename), body, "utf8");
            }
          } else {
            fs.writeFileSync(path.join(dir, mapping), content, "utf8");
          }
          written.push("html");
        }
      }

      // css
      if (penData.css !== undefined) {
        const mapping = config.mapping.css;
        if (mapping) {
          if (isArrayMapping(mapping)) {
            const parts = splitConcatenated(penData.css ?? "", mapping);
            for (const [filename, body] of Object.entries(parts)) {
              fs.writeFileSync(path.join(dir, filename), body, "utf8");
            }
          } else {
            fs.writeFileSync(path.join(dir, mapping), penData.css ?? "", "utf8");
          }
          written.push("css");
        }
      }

      // js
      if (penData.js !== undefined) {
        const mapping = config.mapping.js;
        if (mapping) {
          if (isArrayMapping(mapping)) {
            const parts = splitConcatenated(penData.js ?? "", mapping);
            for (const [filename, body] of Object.entries(parts)) {
              fs.writeFileSync(path.join(dir, filename), body, "utf8");
            }
          } else {
            fs.writeFileSync(path.join(dir, mapping), penData.js ?? "", "utf8");
          }
          written.push("js");
        }
      }

      config.lastSync = {
        timestamp: new Date().toISOString(),
        hashes: {
          html: computeContentHash(penData.html ?? ""),
          css: computeContentHash(penData.css ?? ""),
          js: computeContentHash(penData.js ?? ""),
        },
      };
      saveConfig(dir, config);

      return textContent(`Pulled ${written.join(", ")} from CodePen into local files.`);
    },
  );

  // ─── mirror_start ────────────────────────────────────────────────────────────

  server.registerTool(
    "mirror_start",
    {
      description: "Start file watcher for continuous sync — local files auto-push to CodePen on save.",
      inputSchema: {
        folder: z.string().describe("Path to the mirrored folder"),
      },
    },
    async ({ folder }) => {
      const dir = path.resolve(folder);
      const config = loadConfig(dir);
      if (!config) return errorContent(`No .codepenmcp.json in ${dir} — run mirror_init first.`);

      if (isWatching(dir)) {
        return textContent(`Already watching ${dir}`);
      }

      try {
        acquireLock(dir);
      } catch (err: unknown) {
        return errorContent((err as Error).message);
      }

      // Push current local state once so the pen reflects disk before we
      // start watching. Best-effort — if the push fails (e.g. no pen yet,
      // bridge offline), still proceed to watching so subsequent saves can
      // recover.
      let pushSummary: string;
      try {
        const { pushed, reason } = await pushFolderOnce(dir, config);
        pushSummary = pushed.length > 0
          ? `Initial push: ${pushed.join(", ")}.`
          : `Initial push skipped: ${reason ?? "nothing to push"}.`;
      } catch (err) {
        pushSummary = `Initial push failed: ${err instanceof Error ? err.message : String(err)}.`;
      }

      startWatching(dir, config);

      const fileList = Object.entries(config.mapping)
        .filter(([, v]) => v)
        .map(([k, v]) => `  ${k}: ${Array.isArray(v) ? v.join(", ") : v}`)
        .join("\n");

      return textContent(
        `${pushSummary}\nWatching ${dir}\nFile mapping:\n${fileList}\nChanges auto-push to: ${config.penUrl ?? "(current open pen)"}`,
      );
    },
  );

  // ─── mirror_stop ─────────────────────────────────────────────────────────────

  server.registerTool(
    "mirror_stop",
    {
      description: "Stop the file watcher for a folder.",
      inputSchema: {
        folder: z.string().describe("Path to the mirrored folder"),
      },
    },
    async ({ folder }) => {
      const dir = path.resolve(folder);
      if (!isWatching(dir)) {
        return textContent(`Not currently watching ${dir}`);
      }
      stopWatching(dir);
      releaseLock(dir);
      return textContent(`Stopped watching ${dir}`);
    },
  );

  // ─── mirror_status ───────────────────────────────────────────────────────────

  server.registerTool(
    "mirror_status",
    {
      description: "Show current sync state: connection status, last sync time, pending local changes, and file mapping.",
      inputSchema: {
        folder: z.string().describe("Path to the mirrored folder"),
      },
    },
    async ({ folder }) => {
      const dir = path.resolve(folder);
      const config = loadConfig(dir);
      if (!config) return errorContent(`No .codepenmcp.json in ${dir} — run mirror_init first.`);

      const watching = isWatching(dir);
      const locked = isLocked(dir);
      const files = mapLocalFiles(dir, config);

      // Detect which panels have local changes since last sync
      const changes: string[] = [];
      if (config.lastSync?.hashes) {
        for (const panel of ["html", "css", "js"] as const) {
          const f = files[panel];
          const lastHash = config.lastSync.hashes[panel];
          if (f && lastHash && f.hash !== lastHash) {
            changes.push(panel);
          } else if (f && !lastHash) {
            changes.push(`${panel} (new)`);
          }
        }
      }

      const lines = [
        `Folder:          ${dir}`,
        `Pen:             ${config.penUrl ?? "(not set)"}`,
        `Watching:        ${watching ? "YES (active)" : "no"}`,
        `Lock:            ${locked ? "held" : "free"}`,
        `Last sync:       ${config.lastSync?.timestamp ?? "never"}`,
        `Pending changes: ${changes.length > 0 ? changes.join(", ") : "none"}`,
        "",
        "File mapping:",
        ...Object.entries(config.mapping).map(([panel, file]) => {
          if (!file) return `  ${panel}: (not mapped)`;
          if (Array.isArray(file)) return `  ${panel}: [${file.join(", ")}] (concatenated)`;
          const f = files[panel as keyof typeof files];
          return `  ${panel}: ${file}  ${f ? `[hash: ${f.hash}]` : "(file not found)"}`;
        }),
        "",
        "Preprocessors:",
        ...Object.entries(config.preprocessors ?? {}).map(([panel, pre]) => `  ${panel}: ${pre ?? "none"}`),
      ];

      return textContent(lines.join("\n"));
    },
  );

  // ─── mirror_config ───────────────────────────────────────────────────────────

  server.registerTool(
    "mirror_config",
    {
      description: "Read or update the .codepenmcp.json config for a folder.",
      inputSchema: {
        folder: z.string().describe("Path to the mirrored folder"),
        update: z
          .string()
          .optional()
          .describe("JSON object (as string) to shallow-merge into the config — omit to just read"),
      },
    },
    async ({ folder, update }) => {
      const dir = path.resolve(folder);

      if (update !== undefined) {
        const config = loadConfig(dir);
        if (!config) return errorContent(`No .codepenmcp.json in ${dir} — run mirror_init first.`);

        let patch: Record<string, unknown>;
        try {
          patch = JSON.parse(update);
        } catch {
          return errorContent("Invalid JSON in update parameter.");
        }

        const updated = { ...config, ...patch };
        saveConfig(dir, updated as typeof config);
        return textContent(`Config updated:\n${JSON.stringify(updated, null, 2)}`);
      }

      const config = loadConfig(dir);
      if (!config) return errorContent(`No .codepenmcp.json found in ${dir}.`);
      return textContent(JSON.stringify(config, null, 2));
    },
  );
}
