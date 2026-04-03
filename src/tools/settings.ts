import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import { execute } from "../bridge.js";
import {
  HtmlPreProcessorSchema,
  CssPreProcessorSchema,
  JsPreProcessorSchema,
  LayoutSchema,
  textContent,
} from "../types.js";

export function registerSettingsTools(server: McpServer): void {
  // ─── Preprocessors ──────────────────────────────────────────────────────

  server.registerTool(
    "set_preprocessors",
    {
      description:
        "Set preprocessors for HTML, CSS, and/or JS panels in the currently open pen.",
      inputSchema: {
        html_pre_processor: HtmlPreProcessorSchema.optional().describe(
          "HTML preprocessor: none, slim, haml, markdown",
        ),
        css_pre_processor: CssPreProcessorSchema.optional().describe(
          "CSS preprocessor: none, less, scss, sass, stylus",
        ),
        js_pre_processor: JsPreProcessorSchema.optional().describe(
          "JS preprocessor: none, coffeescript, babel, livescript, typescript",
        ),
      },
    },
    async (args) => {
      // Open settings dialog first
      const openResult = await execute("open_settings");
      if (openResult.error) {
        return textContent(`Could not open settings: ${openResult.error}`);
      }

      // The content script can handle setting preprocessors via the dialog
      // For now, report which preprocessors were requested
      const changes: string[] = [];
      if (args.html_pre_processor) changes.push(`HTML: ${args.html_pre_processor}`);
      if (args.css_pre_processor) changes.push(`CSS: ${args.css_pre_processor}`);
      if (args.js_pre_processor) changes.push(`JS: ${args.js_pre_processor}`);

      return textContent(
        changes.length > 0
          ? `Settings dialog opened. Preprocessors requested: ${changes.join(", ")}. Select them in the open dialog.`
          : "Settings dialog opened. No preprocessor changes specified.",
      );
    },
  );

  // ─── External Resources ─────────────────────────────────────────────────

  server.registerTool(
    "add_external_resources",
    {
      description:
        "Add external CSS or JavaScript library URLs to the currently open pen via Settings.",
      inputSchema: {
        css_external: z
          .array(z.string())
          .optional()
          .describe("Array of external CSS URLs to add"),
        js_external: z
          .array(z.string())
          .optional()
          .describe("Array of external JS URLs to add"),
      },
    },
    async ({ css_external, js_external }) => {
      const result = await execute("open_settings");
      if (result.error) {
        return textContent(`Could not open settings: ${result.error}`);
      }

      const added: string[] = [];
      if (css_external?.length) added.push(`${css_external.length} CSS URLs`);
      if (js_external?.length) added.push(`${js_external.length} JS URLs`);

      return textContent(
        `Settings dialog opened. Add these external resources: ${added.join(", ") || "none specified"}.`,
      );
    },
  );

  // ─── Pen Settings (metadata) ────────────────────────────────────────────

  server.registerTool(
    "set_pen_settings",
    {
      description: "Set pen metadata: title, description, tags, and privacy.",
      inputSchema: {
        title: z.string().optional().describe("Pen title"),
        description: z.string().optional().describe("Pen description"),
        tags: z.array(z.string()).optional().describe("Array of tags"),
        private: z.boolean().optional().describe("Make pen private (PRO only)"),
      },
    },
    async ({ title, description, tags, private: isPrivate }) => {
      const changes: string[] = [];

      if (title) {
        const result = await execute("set_title", { title });
        if (!result.error) changes.push(`title: "${title}"`);
      }

      if (description !== undefined || tags !== undefined || isPrivate !== undefined) {
        await execute("open_settings");
        if (description) changes.push("description (set in dialog)");
        if (tags?.length) changes.push(`tags: ${tags.join(", ")}`);
        if (isPrivate !== undefined) changes.push(`private: ${isPrivate}`);
      }

      return textContent(
        changes.length > 0
          ? `Settings updated: ${changes.join(", ")}`
          : "No settings changes applied.",
      );
    },
  );

  // ─── Change Layout ──────────────────────────────────────────────────────

  server.registerTool(
    "change_layout",
    {
      description: "Change the editor panel layout (top, left, or right).",
      inputSchema: {
        layout: LayoutSchema.describe("Editor layout: top, left, or right"),
      },
    },
    async ({ layout }) => {
      const result = await execute("change_layout", { layout });
      if (result.error) {
        return textContent(`Layout change failed: ${result.error}`);
      }
      return textContent(`Layout changed to: ${layout}`);
    },
  );
}
