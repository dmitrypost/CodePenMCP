import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";

// Integration test: spawns the built server (run `npm run build` first) over stdio.
// It does not need the Chrome extension; `status` just reports it as disconnected.
const SERVER = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "dist", "index.js");

let client: Client;

before(async () => {
  const transport = new StdioClientTransport({ command: process.execPath, args: [SERVER] });
  client = new Client({ name: "codepen-mcp-test", version: "0.0.0" });
  await client.connect(transport);
});

after(async () => {
  await client?.close();
});

test("server lists tools with unique names, descriptions and schemas", async () => {
  const { tools } = await client.listTools();
  assert.ok(tools.length > 50, `expected many tools, got ${tools.length}`);
  const names = tools.map((t) => t.name);
  assert.equal(new Set(names).size, names.length, "duplicate tool names");
  for (const t of tools) {
    assert.ok(t.description, `${t.name} missing description`);
    assert.equal(t.inputSchema.type, "object", `${t.name} bad schema`);
  }
});

test("core tools from AGENTS.md are registered", async () => {
  const names = new Set((await client.listTools()).tools.map((t) => t.name));
  for (const n of [
    "status", "get_log", "list_tabs", "switch_tab", "list_files", "get_active_file",
    "open_file_tab", "read_file", "update_file", "read_pen", "update_pen", "save_pen",
    "get_preview_url", "copy_share_links", "mirror_init", "mirror_push", "mirror_pull",
    "mirror_start",
  ]) {
    assert.ok(names.has(n), `missing tool ${n}`);
  }
});

test("status responds with bridge state", async () => {
  const res: any = await client.callTool({ name: "status", arguments: {} });
  assert.match(res.content?.[0]?.text ?? "", /extension|connected/i);
});

test("unknown tool is rejected", async () => {
  const res: any = await client
    .callTool({ name: "definitely_not_a_tool", arguments: {} })
    .catch(() => ({ isError: true }));
  assert.equal(res.isError, true);
});
