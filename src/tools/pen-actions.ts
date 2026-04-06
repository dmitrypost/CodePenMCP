import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import { execute } from "../bridge.js";
import { textContent } from "../types.js";

export function registerPenActionTools(server: McpServer): void {
  // ─── Run ─────────────────────────────────────────────────────────────────

  server.registerTool(
    "run",
    {
      description: "Set HTML/CSS/JS on a new pen and immediately run/preview it.",
      inputSchema: {
        html: z.string().optional().describe("HTML"),
        css: z.string().optional().describe("CSS"),
        js: z.string().optional().describe("JavaScript"),
      },
    },
    async ({ html, css, js }) => {
      await execute("navigate", { url: "https://codepen.io/editor/pen" });

      const args: Record<string, string> = {};
      if (html) args.html = html;
      if (css) args.css = css;
      if (js) args.js = js;
      if (Object.keys(args).length > 0) {
        await execute("update_pen", args);
      }

      await execute("run_preview");
      const result = await execute("get_url");
      return textContent(`Running pen at: ${result.url}`);
    },
  );

  // ─── Fork ────────────────────────────────────────────────────────────────

  server.registerTool(
    "fork_pen",
    {
      description: "Fork the currently open pen, creating a copy under your account.",
      inputSchema: {},
    },
    async () => {
      const result = await execute("fork_pen");
      if (result.error) {
        return textContent(`Fork failed: ${result.error}`);
      }
      // Wait for navigation, then get new URL
      await new Promise((r) => setTimeout(r, 2000));
      const urlResult = await execute("get_url");
      return textContent(`Forked pen. New URL: ${urlResult.url}`);
    },
  );

  // ─── Export ──────────────────────────────────────────────────────────────

  server.registerTool(
    "export_pen",
    {
      description: "Export the currently open pen as a .zip file.",
      inputSchema: {},
    },
    async () => {
      const result = await execute("export_pen");
      if (result.error) {
        return textContent(`Export failed: ${result.error}`);
      }
      return textContent("Export triggered. The .zip download should start in the browser.");
    },
  );

  // ─── Screenshot ──────────────────────────────────────────────────────────

  server.registerTool(
    "screenshot",
    {
      description:
        "Take a screenshot of the CodePen tab or just its preview area. Returns the image as base64 PNG.",
      inputSchema: {
        area: z
          .enum(["tab", "preview"])
          .optional()
          .default("tab")
          .describe("Capture the full CodePen tab or crop to the preview area"),
      },
    },
    async ({ area }) => {
      const result = await execute("screenshot", { area });
      if (result.error) {
        return textContent(`Screenshot failed: ${result.error}`);
      }
      if (result.image) {
        // result.image is a data:image/png;base64,... URL
        const base64 = result.image.replace(/^data:image\/png;base64,/, "");
        return {
          content: [
            {
              type: "image" as const,
              data: base64,
              mimeType: "image/png" as const,
            },
          ],
        };
      }
      return textContent("Screenshot captured but no image data returned.");
    },
  );

  // ─── Console Output ──────────────────────────────────────────────────────

  server.registerTool(
    "console_output",
    {
      description: "Read console output (logs, errors, warnings) from the pen's preview.",
      inputSchema: {
        clear: z
          .boolean()
          .optional()
          .default(false)
          .describe("Clear the console after reading"),
      },
    },
    async ({ clear }) => {
      const result = await execute("console_output", { clear });
      return textContent(result.output || result.error || "(no output)");
    },
  );
}
