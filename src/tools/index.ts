import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { registerAuthTools } from "./auth.js";
import { registerFileTools } from "./files.js";
import { registerPenCrudTools } from "./pen-crud.js";
import { registerPenActionTools } from "./pen-actions.js";
import { registerSettingsTools } from "./settings.js";
import { registerApiTools } from "./api.js";
import { registerTabTools } from "./tabs.js";
import { registerRoadmapTools } from "./roadmap.js";
import { registerMirrorTools } from "./mirror.js";

export function registerAllTools(server: McpServer): void {
  registerAuthTools(server);
  registerTabTools(server);
  registerFileTools(server);
  registerRoadmapTools(server);
  registerPenCrudTools(server);
  registerPenActionTools(server);
  registerSettingsTools(server);
  registerApiTools(server);
  registerMirrorTools(server);
}
