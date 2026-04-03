import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { registerAuthTools } from "./auth.js";
import { registerPenCrudTools } from "./pen-crud.js";
import { registerPenActionTools } from "./pen-actions.js";
import { registerSettingsTools } from "./settings.js";
import { registerApiTools } from "./api.js";

export function registerAllTools(server: McpServer): void {
  registerAuthTools(server);
  registerPenCrudTools(server);
  registerPenActionTools(server);
  registerSettingsTools(server);
  registerApiTools(server);
}
