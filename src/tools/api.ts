import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import { execute } from "../bridge.js";
import {
  HtmlPreProcessorSchema,
  CssPreProcessorSchema,
  JsPreProcessorSchema,
  CssStarterSchema,
  CssPrefixSchema,
  LayoutSchema,
  textContent,
  type OEmbedResponse,
  type PrefillData,
} from "../types.js";

export function registerApiTools(server: McpServer): void {
  // ─── oEmbed ──────────────────────────────────────────────────────────────

  server.registerTool(
    "oembed",
    {
      description:
        "Get oEmbed embed information for a CodePen pen URL. Returns title, author, thumbnail, and embed HTML. No browser required.",
      inputSchema: {
        url: z.string().describe("Full CodePen pen URL"),
        height: z
          .number()
          .int()
          .positive()
          .optional()
          .describe("Custom embed height in pixels"),
      },
    },
    async ({ url, height }) => {
      const apiUrl = new URL("https://codepen.io/api/oembed");
      apiUrl.searchParams.set("format", "json");
      apiUrl.searchParams.set("url", url);
      if (height) apiUrl.searchParams.set("height", String(height));

      const response = await fetch(apiUrl.toString());
      if (!response.ok) {
        throw new Error(`oEmbed API returned ${response.status}: ${response.statusText}`);
      }

      const data = (await response.json()) as OEmbedResponse;
      return textContent(JSON.stringify(data, null, 2));
    },
  );

  // ─── Prefill ─────────────────────────────────────────────────────────────

  server.registerTool(
    "prefill",
    {
      description:
        "Create a new pen using CodePen's Prefill API. Navigates the extension tab to the resulting pen.",
      inputSchema: {
        title: z.string().optional().describe("Pen title"),
        description: z.string().optional().describe("Pen description"),
        private: z.boolean().optional().describe("Make pen private"),
        tags: z.array(z.string()).optional().describe("Tags"),
        editors: z
          .string()
          .optional()
          .describe('Which editors are open, e.g. "111" = all open, "100" = HTML only'),
        layout: LayoutSchema.optional().describe("Editor layout: top, left, right"),
        html: z.string().optional().describe("HTML content"),
        css: z.string().optional().describe("CSS content"),
        js: z.string().optional().describe("JavaScript content"),
        html_pre_processor: HtmlPreProcessorSchema.optional().describe("HTML preprocessor"),
        css_pre_processor: CssPreProcessorSchema.optional().describe("CSS preprocessor"),
        js_pre_processor: JsPreProcessorSchema.optional().describe("JS preprocessor"),
        css_starter: CssStarterSchema.optional().describe("CSS starter: normalize, reset, neither"),
        css_prefix: CssPrefixSchema.optional().describe("CSS prefix: autoprefixer, prefixfree, neither"),
        css_external: z.string().optional().describe("Semicolon-separated external CSS URLs"),
        js_external: z.string().optional().describe("Semicolon-separated external JS URLs"),
        head: z.string().optional().describe("Content for <head> tag"),
        html_classes: z.string().optional().describe("Classes for the <html> tag"),
      },
    },
    async (args) => {
      // Build the prefill data, omitting undefined values
      const data: PrefillData = {};
      for (const [key, value] of Object.entries(args)) {
        if (value !== undefined) {
          (data as any)[key] = value;
        }
      }

      const jsonStr = JSON.stringify(data);

      // Use the Prefill API via a form-post URL
      // We navigate the extension to a data URI that auto-submits the form
      const formHtml = `<html><body>
        <form id="f" action="https://codepen.io/pen/define" method="POST">
          <input type="hidden" name="data" value='${jsonStr.replace(/'/g, "&#39;")}' />
        </form>
        <script>document.getElementById('f').submit();<\/script>
      </body></html>`;

      const dataUri = `data:text/html;charset=utf-8,${encodeURIComponent(formHtml)}`;
      await execute("navigate", { url: dataUri });

      // Wait for redirect to pen editor
      await new Promise((r) => setTimeout(r, 4000));
      const result = await execute("get_url");

      return textContent(`Prefilled pen created at: ${result.url || "pending..."}`);
    },
  );

  // ─── Search ──────────────────────────────────────────────────────────────

  server.registerTool(
    "search_pens",
    {
      description: "Search CodePen for pens by keyword. Navigates to search results.",
      inputSchema: {
        query: z.string().describe("Search query"),
        page: z
          .number()
          .int()
          .positive()
          .optional()
          .default(1)
          .describe("Page number (default 1)"),
      },
    },
    async ({ query, page: pageNum }) => {
      const searchUrl = `https://codepen.io/search/pens?q=${encodeURIComponent(query)}&page=${pageNum}`;
      await execute("navigate", { url: searchUrl });

      // Wait for page load
      await new Promise((r) => setTimeout(r, 3000));
      const result = await execute("get_url");

      return textContent(
        `Search results for "${query}" opened at: ${result.url || searchUrl}`,
      );
    },
  );
}
