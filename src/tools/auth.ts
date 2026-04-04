import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import { execute, getBridgeHealth, getBridgeMode, isExtensionConnected } from "../bridge.js";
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

  server.registerTool(
    "get_log",
    {
      description: "Get timestamped extension and bridge connection logs for debugging startup and reconnect delays.",
      inputSchema: {},
    },
    async () => {
      const bridge = await getBridgeHealth().catch((error) => ({
        ok: false,
        error: error instanceof Error ? error.message : String(error),
      }));

      const connected = await isExtensionConnected().catch(() => false);
      const extension = connected
        ? await execute("get_log").catch((error) => ({
          error: error instanceof Error ? error.message : String(error),
        }))
        : {
          error: "Extension not connected to the current bridge instance.",
        };

      return textContent(
        JSON.stringify(
          {
            bridgeMode: getBridgeMode(),
            bridge,
            extension,
          },
          null,
          2,
        ),
      );
    },
  );
}
