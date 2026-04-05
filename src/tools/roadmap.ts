import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import { execute } from "../bridge.js";
import { textContent } from "../types.js";

function asJson(result: unknown) {
  return textContent(JSON.stringify(result, null, 2));
}

export function registerRoadmapTools(server: McpServer): void {
  server.registerTool(
    "close_file_tab",
    {
      description: "Close an open editor tab inside the selected CodePen tab.",
      inputSchema: {
        file: z.string().describe("File name to close, for example style.css"),
      },
    },
    async ({ file }) => asJson(await execute("close_file_tab", { file })),
  );

  server.registerTool(
    "create_file",
    {
      description: "Create a file in the current CodePen file tree and optionally write initial content.",
      inputSchema: {
        path: z.string().describe("File path to create, for example utils.js or src/app.js"),
        content: z.string().optional().describe("Optional initial content for the new file"),
      },
    },
    async ({ path, content }) => asJson(await execute("create_file", { path, content })),
  );

  server.registerTool(
    "delete_file",
    {
      description: "Delete a file from the current CodePen file tree when the UI exposes a delete action.",
      inputSchema: {
        file: z.string().describe("File name or path to delete"),
      },
    },
    async ({ file }) => asJson(await execute("delete_file", { file })),
  );

  server.registerTool(
    "rename_file",
    {
      description: "Rename a file in the current CodePen file tree when the UI exposes a rename action.",
      inputSchema: {
        file: z.string().describe("Existing file name or path"),
        nextName: z.string().describe("New file name or path"),
      },
    },
    async ({ file, nextName }) => asJson(await execute("rename_file", { file, nextName })),
  );

  server.registerTool(
    "create_folder",
    {
      description: "Create a folder in the current CodePen file tree.",
      inputSchema: {
        path: z.string().describe("Folder path to create"),
      },
    },
    async ({ path }) => asJson(await execute("create_folder", { path })),
  );

  server.registerTool(
    "move_file",
    {
      description: "Move a file in the current CodePen file tree when the UI exposes a move action.",
      inputSchema: {
        file: z.string().describe("Existing file name or path"),
        destination: z.string().describe("Destination path"),
      },
    },
    async ({ file, destination }) => asJson(await execute("move_file", { file, destination })),
  );

  server.registerTool(
    "search_files",
    {
      description: "Search the visible file tree in the current CodePen editor.",
      inputSchema: {
        query: z.string().describe("Search text for file names"),
      },
    },
    async ({ query }) => asJson(await execute("search_files", { query })),
  );

  server.registerTool(
    "list_assets",
    {
      description: "List visible assets and asset panel tabs in the current CodePen editor.",
      inputSchema: {},
    },
    async () => asJson(await execute("list_assets")),
  );

  server.registerTool(
    "upload_asset",
    {
      description: "Attempt to upload an asset through the current CodePen asset panel.",
      inputSchema: {
        path: z.string().describe("Local asset path requested for upload"),
      },
    },
    async ({ path }) => asJson(await execute("upload_asset", { path })),
  );

  server.registerTool(
    "delete_asset",
    {
      description: "Delete an asset through the current CodePen asset panel when the UI exposes a delete action.",
      inputSchema: {
        asset: z.string().describe("Asset name or URL fragment"),
      },
    },
    async ({ asset }) => asJson(await execute("delete_asset", { asset })),
  );

  server.registerTool(
    "copy_asset_url",
    {
      description: "Return a visible asset URL from the current CodePen asset panel.",
      inputSchema: {
        asset: z.string().optional().describe("Optional asset name or URL fragment to match"),
      },
    },
    async ({ asset }) => asJson(await execute("copy_asset_url", { asset })),
  );

  server.registerTool(
    "list_blocks",
    {
      description: "List visible blocks in the current CodePen Blocks sidebar.",
      inputSchema: {},
    },
    async () => asJson(await execute("list_blocks")),
  );

  server.registerTool(
    "search_blocks",
    {
      description: "Search visible blocks by name in the current CodePen Blocks sidebar.",
      inputSchema: {
        query: z.string().describe("Search text for block names"),
      },
    },
    async ({ query }) => asJson(await execute("search_blocks", { query })),
  );

  server.registerTool(
    "insert_block",
    {
      description: "Insert or activate a visible block by name from the current CodePen Blocks sidebar.",
      inputSchema: {
        block: z.string().describe("Block name to insert"),
      },
    },
    async ({ block }) => asJson(await execute("insert_block", { block })),
  );

  server.registerTool(
    "list_templates",
    {
      description: "List visible templates in the current CodePen Files sidebar.",
      inputSchema: {},
    },
    async () => asJson(await execute("list_templates")),
  );

  server.registerTool(
    "use_template",
    {
      description: "Open a visible CodePen template by name or template id.",
      inputSchema: {
        template: z.string().describe("Template name or template id"),
      },
    },
    async ({ template }) => asJson(await execute("use_template", { template })),
  );

  server.registerTool(
    "get_privacy_settings",
    {
      description: "Read the current privacy and collaboration settings visible in CodePen.",
      inputSchema: {},
    },
    async () => asJson(await execute("get_privacy_settings")),
  );

  server.registerTool(
    "set_privacy_settings",
    {
      description: "Set the current privacy setting when the chosen option is enabled in CodePen.",
      inputSchema: {
        privacy: z.string().describe("Target privacy option, for example public or private"),
      },
    },
    async ({ privacy }) => asJson(await execute("set_privacy_settings", { privacy })),
  );

  server.registerTool(
    "list_collaborators",
    {
      description: "List visible collaborators in the current CodePen privacy and collaboration panel.",
      inputSchema: {},
    },
    async () => asJson(await execute("list_collaborators")),
  );

  server.registerTool(
    "invite_collaborator",
    {
      description: "Attempt to invite a collaborator through the current CodePen collaboration panel.",
      inputSchema: {
        collaborator: z.string().describe("CodePen user or team to invite"),
      },
    },
    async ({ collaborator }) => asJson(await execute("invite_collaborator", { collaborator })),
  );

  server.registerTool(
    "remove_collaborator",
    {
      description: "Attempt to remove a collaborator through the current CodePen collaboration panel.",
      inputSchema: {
        collaborator: z.string().describe("Collaborator to remove"),
      },
    },
    async ({ collaborator }) => asJson(await execute("remove_collaborator", { collaborator })),
  );

  server.registerTool(
    "get_pen_details",
    {
      description: "Read visible pen metadata and comments from CodePen.",
      inputSchema: {},
    },
    async () => asJson(await execute("get_pen_details")),
  );

  server.registerTool(
    "set_pen_details",
    {
      description: "Update pen metadata through CodePen's editable details/settings UI when fields are available.",
      inputSchema: {
        title: z.string().optional().describe("Optional new pen title"),
        description: z.string().optional().describe("Optional new pen description"),
        tags: z.array(z.string()).optional().describe("Optional new tag list"),
      },
    },
    async ({ title, description, tags }) => asJson(await execute("set_pen_details", { title, description, tags })),
  );

  server.registerTool(
    "list_comments",
    {
      description: "List visible comments in the current CodePen details/comments panel.",
      inputSchema: {},
    },
    async () => asJson(await execute("list_comments")),
  );

  server.registerTool(
    "add_comment",
    {
      description: "Add a comment in the current CodePen details/comments panel when a composer is visible.",
      inputSchema: {
        text: z.string().describe("Comment text to submit"),
      },
    },
    async ({ text }) => asJson(await execute("add_comment", { text })),
  );

  server.registerTool(
    "reply_to_comment",
    {
      description: "Reply to a visible comment thread when reply controls are available.",
      inputSchema: {
        text: z.string().describe("Reply text to submit"),
      },
    },
    async ({ text }) => asJson(await execute("reply_to_comment", { text })),
  );

  server.registerTool(
    "get_deployment_status",
    {
      description: "Read the current deployment panel state from CodePen.",
      inputSchema: {},
    },
    async () => asJson(await execute("get_deployment_status")),
  );

  server.registerTool(
    "deploy_project",
    {
      description: "Trigger deployment in CodePen when the deployment button is available.",
      inputSchema: {},
    },
    async () => asJson(await execute("deploy_project")),
  );

  server.registerTool(
    "search_workspace",
    {
      description: "Search CodePen's omnibar for commands, files, and settings.",
      inputSchema: {
        query: z.string().describe("Search query to send to the omnibar"),
      },
    },
    async ({ query }) => asJson(await execute("search_workspace", { query })),
  );

  server.registerTool(
    "run_editor_command",
    {
      description: "Run a visible CodePen editor command through the omnibar.",
      inputSchema: {
        command: z.string().describe("Visible command label to run"),
      },
    },
    async ({ command }) => asJson(await execute("run_editor_command", { command })),
  );
}