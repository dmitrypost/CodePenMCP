#!/usr/bin/env node
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { getBridgeMode, startBridge } from "./bridge.js";
import { registerAllTools } from "./tools/index.js";

const server = new McpServer({
  name: "codepen-mcp",
  version: "2.0.0",
});

registerAllTools(server);

async function main() {
  // Start the SignalR bridge (HTTP server for the Chrome extension)
  const bridgeMode = await startBridge();

  // Connect MCP stdio transport
  const transport = new StdioServerTransport();
  await server.connect(transport);
  console.error(`CodePen MCP server started (${bridgeMode === "local" ? "owning" : getBridgeMode()} bridge mode)`);
}

main().catch((err) => {
  console.error("Fatal:", err);
  process.exit(1);
});
