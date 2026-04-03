import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import { execute } from "../bridge.js";
import { textContent } from "../types.js";

export function registerPenCrudTools(server: McpServer): void {
  // ─── Create ──────────────────────────────────────────────────────────────

  server.registerTool(
    "create_pen",
    {
      description: "Create a new CodePen pen with HTML, CSS, and/or JavaScript content.",
      inputSchema: {
        html: z.string().optional().default("").describe("HTML content"),
        css: z.string().optional().default("").describe("CSS content"),
        js: z.string().optional().default("").describe("JavaScript content"),
        title: z.string().optional().describe("Pen title"),
      },
    },
    async ({ html, css, js, title }) => {
      // Navigate to new pen
      await execute("navigate", { url: "https://codepen.io/editor/pen" });

      // Set content
      const updateArgs: Record<string, string> = {};
      if (html) updateArgs.html = html;
      if (css) updateArgs.css = css;
      if (js) updateArgs.js = js;
      if (Object.keys(updateArgs).length > 0) {
        await execute("update_pen", updateArgs);
      }

      // Set title
      if (title) {
        await execute("set_title", { title });
      }

      // Save
      const saveResult = await execute("save_pen");
      const urlResult = await execute("get_url");

      return textContent(`Pen created at: ${urlResult.url || "unknown"}`);
    },
  );

  // ─── Open ────────────────────────────────────────────────────────────────

  server.registerTool(
    "open_pen",
    {
      description: "Open an existing CodePen pen by URL for viewing or editing.",
      inputSchema: {
        url: z.string().describe("Full pen URL, e.g. https://codepen.io/user/pen/abcdef"),
      },
    },
    async ({ url }) => {
      const editorUrl = url
        .replace(/\/full\//, "/pen/")
        .replace(/\/live\//, "/pen/")
        .replace(/\/details\//, "/pen/");

      await execute("navigate", { url: editorUrl });
      const result = await execute("get_url");
      return textContent(`Opened pen: ${result.url}`);
    },
  );

  // ─── Read ────────────────────────────────────────────────────────────────

  server.registerTool(
    "read_pen",
    {
      description: "Read the current HTML, CSS, and JS content from the open pen.",
      inputSchema: {},
    },
    async () => {
      const result = await execute("read_pen");
      return textContent(JSON.stringify(result, null, 2));
    },
  );

  // ─── Update ──────────────────────────────────────────────────────────────

  server.registerTool(
    "update_pen",
    {
      description: "Update the HTML, CSS, and/or JS of the currently open pen.",
      inputSchema: {
        html: z.string().optional().describe("New HTML (omit to leave unchanged)"),
        css: z.string().optional().describe("New CSS (omit to leave unchanged)"),
        js: z.string().optional().describe("New JavaScript (omit to leave unchanged)"),
      },
    },
    async ({ html, css, js }) => {
      const args: Record<string, string> = {};
      if (html !== undefined) args.html = html;
      if (css !== undefined) args.css = css;
      if (js !== undefined) args.js = js;

      await execute("update_pen", args);
      await execute("run_preview");

      return textContent("Pen updated. Preview refreshed.");
    },
  );

  // ─── Save ────────────────────────────────────────────────────────────────

  server.registerTool(
    "save_pen",
    {
      description: "Save the currently open pen (Ctrl+S).",
      inputSchema: {},
    },
    async () => {
      await execute("save_pen");
      const result = await execute("get_url");
      return textContent(`Saved. URL: ${result.url}`);
    },
  );

  // ─── Get URL ─────────────────────────────────────────────────────────────

  server.registerTool(
    "get_url",
    {
      description: "Get the URL of the currently open pen.",
      inputSchema: {},
    },
    async () => {
      const result = await execute("get_url");
      return textContent(result.url);
    },
  );
}
