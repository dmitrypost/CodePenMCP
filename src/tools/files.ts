import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import { execute } from "../bridge.js";
import { textContent } from "../types.js";

const SidebarPanels = [
  "files",
  "blocks",
  "deployment",
  "privacy",
  "details",
  "assets",
  "settings",
] as const;

export function registerFileTools(server: McpServer): void {
  server.registerTool(
    "list_files",
    {
      description: "List files visible in the current CodePen editor file tree.",
      inputSchema: {},
    },
    async () => {
      const result = await execute("list_files");
      return textContent(JSON.stringify(result, null, 2));
    },
  );

  server.registerTool(
    "list_open_tabs",
    {
      description: "List open editor tabs inside the selected CodePen tab.",
      inputSchema: {},
    },
    async () => {
      const result = await execute("list_open_tabs");
      return textContent(JSON.stringify(result, null, 2));
    },
  );

  server.registerTool(
    "get_active_file",
    {
      description: "Get the file that is currently active in the CodePen editor.",
      inputSchema: {},
    },
    async () => {
      const result = await execute("get_active_file");
      return textContent(JSON.stringify(result, null, 2));
    },
  );

  server.registerTool(
    "set_active_file",
    {
      description: "Focus a specific file in the CodePen editor by file name.",
      inputSchema: {
        file: z.string().describe("File name to focus, for example index.html or style.css"),
      },
    },
    async ({ file }) => {
      const result = await execute("set_active_file", { file });

      if (result.error) {
        return textContent(`Failed to focus file: ${result.error}`);
      }

      return textContent(`Active file: ${result.file}`);
    },
  );

  server.registerTool(
    "open_file_tab",
    {
      description: "Open a file into the editor tab strip if it is not already open.",
      inputSchema: {
        file: z.string().describe("File name to open, for example index.html or script.js"),
      },
    },
    async ({ file }) => {
      const result = await execute("open_file_tab", { file });

      if (result.error) {
        return textContent(`Failed to open file tab: ${result.error}`);
      }

      return textContent(`Opened file tab: ${result.file}`);
    },
  );

  server.registerTool(
    "read_file",
    {
      description: "Read a specific file from the current CodePen editor by file name.",
      inputSchema: {
        file: z.string().describe("File name to read, for example index.html or style.css"),
      },
    },
    async ({ file }) => {
      const result = await execute("read_file", { file });
      return textContent(JSON.stringify(result, null, 2));
    },
  );

  server.registerTool(
    "update_file",
    {
      description: "Replace the contents of a specific file in the current CodePen editor.",
      inputSchema: {
        file: z.string().describe("File name to update, for example index.html or script.js"),
        content: z.string().describe("Full replacement content for the file"),
        run_preview: z.boolean().optional().default(false).describe("Refresh the preview after updating the file"),
      },
    },
    async ({ file, content, run_preview }) => {
      const result = await execute("update_file", { file, content });

      if (result.error) {
        return textContent(`Failed to update file: ${result.error}`);
      }

      if (run_preview) {
        await execute("run_preview");
      }

      return textContent(`Updated file: ${result.file}`);
    },
  );

  server.registerTool(
    "toggle_panel",
    {
      description: "Open or close a major CodePen sidebar panel such as Files, Assets, or Settings.",
      inputSchema: {
        panel: z.enum(SidebarPanels).describe("Sidebar panel to toggle"),
        open: z.boolean().optional().describe("If provided, force the panel open or closed"),
      },
    },
    async ({ panel, open }) => {
      const result = await execute("toggle_panel", { panel, open });
      return textContent(JSON.stringify(result, null, 2));
    },
  );

  server.registerTool(
    "get_preview_url",
    {
      description: "Get the best available preview URL for the current CodePen item.",
      inputSchema: {},
    },
    async () => {
      const result = await execute("get_preview_url");
      return textContent(JSON.stringify(result, null, 2));
    },
  );

  server.registerTool(
    "copy_share_links",
    {
      description: "Return editor, details, full-page, debug, and preview links for the current item.",
      inputSchema: {},
    },
    async () => {
      const result = await execute("copy_share_links");
      return textContent(JSON.stringify(result, null, 2));
    },
  );
}