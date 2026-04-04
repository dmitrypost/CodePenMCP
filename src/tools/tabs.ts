import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import { execute } from "../bridge.js";
import { textContent } from "../types.js";

export function registerTabTools(server: McpServer): void {
  server.registerTool(
    "list_tabs",
    {
      description: "List all open CodePen tabs and show which one MCP will target.",
      inputSchema: {},
    },
    async () => {
      const result = await execute("list_tabs");
      return textContent(JSON.stringify(result, null, 2));
    },
  );

  server.registerTool(
    "switch_tab",
    {
      description: "Select which open CodePen tab MCP commands should target.",
      inputSchema: {
        tab_id: z.number().int().positive().describe("The Chrome tab ID returned by list_tabs"),
        activate: z.boolean().optional().default(true).describe("Bring the selected tab to the foreground"),
      },
    },
    async ({ tab_id, activate }) => {
      const result = await execute("switch_tab", {
        tabId: tab_id,
        activate,
      });

      if (result.error) {
        return textContent(`Tab switch failed: ${result.error}`);
      }

      return textContent(
        `Switched to tab ${result.tab?.id}: ${result.tab?.title || result.tab?.url || "CodePen tab"}`,
      );
    },
  );
}