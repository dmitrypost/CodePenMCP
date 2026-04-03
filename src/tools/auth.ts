import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import { execute, getBridgeMode, isExtensionConnected } from "../bridge.js";
import { textContent } from "../types.js";

export function registerAuthTools(server: McpServer): void {
  server.registerTool(
    "status",
    {
      description:
        "Check if the CodePen MCP Bridge extension is connected.",
      inputSchema: {},
    },
    async () => {
      const connected = await isExtensionConnected();
      if (!connected) {
        return textContent(
          `Extension NOT connected to the current bridge instance (${getBridgeMode()} mode). ` +
          "If the popup says connected, toggle the extension OFF and ON so it reconnects to this bridge.",
        );
      }
      const result = await execute("ping");
      return textContent(
        `Connected. Extension reports: ${JSON.stringify(result)}`,
      );
    },
  );

  server.registerTool(
    "close",
    {
      description: "Close the current CodePen session (navigates away).",
      inputSchema: {},
    },
    async () => {
      await execute("navigate", { url: "about:blank" });
      return textContent("Session closed.");
    },
  );
}
