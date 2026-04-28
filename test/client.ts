#!/usr/bin/env node
/**
 * MCP Test Client — interactive REPL for calling CodePen MCP tools.
 *
 * Usage:
 *   npx tsx test/client.ts                  # interactive mode
 *   npx tsx test/client.ts --list           # list all tools
 *   npx tsx test/client.ts --call <tool> [json-args]
 *
 * Examples:
 *   npx tsx test/client.ts --list
 *   npx tsx test/client.ts --call oembed '{"url":"https://codepen.io/pen/wvYEBwR"}'
 *   npx tsx test/client.ts --call create_pen '{"html":"<h1>Hello</h1>","css":"h1{color:red}"}'
 *   npx tsx test/client.ts --call run '{"html":"<p>Test</p>","js":"console.log(42)"}'
 */

import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";
import { mkdir, writeFile } from "fs/promises";
import * as readline from "readline";
import path from "path";
import { fileURLToPath } from "url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const SERVER_PATH = path.resolve(__dirname, "..", "dist", "index.js");
const OUTPUT_DIR = path.resolve(__dirname, "..", "test-output");

// ─── Colors ──────────────────────────────────────────────────────────────────

const dim = (s: string) => `\x1b[2m${s}\x1b[0m`;
const green = (s: string) => `\x1b[32m${s}\x1b[0m`;
const cyan = (s: string) => `\x1b[36m${s}\x1b[0m`;
const yellow = (s: string) => `\x1b[33m${s}\x1b[0m`;
const red = (s: string) => `\x1b[31m${s}\x1b[0m`;

// ─── Client setup ────────────────────────────────────────────────────────────

async function createClient(): Promise<Client> {
  const transport = new StdioClientTransport({
    command: "node",
    args: [SERVER_PATH],
  });

  const client = new Client({ name: "codepen-test-client", version: "1.0.0" });
  await client.connect(transport);
  return client;
}

function normalizeToolName(name: string): string {
  return name.startsWith("codepen_") ? name.slice("codepen_".length) : name;
}

// ─── Tool schema cache + arg hint ────────────────────────────────────────────

type ToolList = Awaited<ReturnType<Client["listTools"]>>["tools"];
let toolsCache: ToolList | null = null;

async function getTools(client: Client): Promise<ToolList> {
  if (!toolsCache) {
    const result = await client.listTools();
    toolsCache = result.tools;
  }
  return toolsCache;
}

function placeholderFor(type: string | undefined): unknown {
  switch (type) {
    case "string": return "...";
    case "number":
    case "integer": return 0;
    case "boolean": return false;
    case "array": return [];
    case "object": return {};
    default: return null;
  }
}

async function printExpectedArgs(client: Client, toolName: string): Promise<void> {
  const normalized = normalizeToolName(toolName);
  let tools: ToolList;
  try {
    tools = await getTools(client);
  } catch {
    return;
  }
  const tool = tools.find((t) => t.name === normalized || t.name === `codepen_${normalized}`);
  if (!tool) {
    console.log(dim(`  (no schema — '${toolName}' is not a registered tool)`));
    return;
  }

  const schema = tool.inputSchema as
    | { properties?: Record<string, { type?: string; description?: string }>; required?: string[] }
    | undefined;
  const props = schema?.properties ?? {};
  const required = new Set(schema?.required ?? []);

  if (Object.keys(props).length === 0) {
    console.log(dim(`  ${toolName} takes no arguments. Try: ${toolName} {}`));
    return;
  }

  console.log(yellow(`  Expected arguments for ${toolName}:`));
  const example: Record<string, unknown> = {};
  for (const [key, def] of Object.entries(props)) {
    const reqMark = required.has(key) ? red("*") : dim("?");
    const typeStr = def.type ?? "any";
    const desc = def.description ? dim(` — ${def.description}`) : "";
    console.log(`    ${reqMark} ${cyan(key)}${dim(`: ${typeStr}`)}${desc}`);
    if (required.has(key)) example[key] = placeholderFor(def.type);
  }
  console.log(dim(`\n  Example: ${toolName} ${JSON.stringify(example)}`));
}

function getImageExtension(mimeType: string): string {
  switch (mimeType) {
    case "image/png":
      return "png";
    case "image/jpeg":
      return "jpg";
    case "image/webp":
      return "webp";
    case "image/gif":
      return "gif";
    default:
      return "bin";
  }
}

async function writeImageBlockToFile(
  toolName: string,
  mimeType: string,
  base64Data: string,
  index: number,
): Promise<string> {
  await mkdir(OUTPUT_DIR, { recursive: true });

  const timestamp = new Date().toISOString().replace(/[:.]/g, "-");
  const extension = getImageExtension(mimeType);
  const suffix = index > 0 ? `-${index + 1}` : "";
  const fileName = `${toolName}-${timestamp}${suffix}.${extension}`;
  const filePath = path.join(OUTPUT_DIR, fileName);

  await writeFile(filePath, Buffer.from(base64Data, "base64"));
  return filePath;
}

// ─── Tool listing ────────────────────────────────────────────────────────────

async function listTools(client: Client): Promise<void> {
  const { tools } = await client.listTools();
  console.log(green(`\n  ${tools.length} tools available:\n`));

  const grouped: Record<string, typeof tools> = {};
  for (const tool of tools) {
    const prefix = tool.name.split("_")[0];
    const group = prefix === "login" || prefix === "close" || prefix === "status" ? "auth"
      : tool.name === "list_tabs" || tool.name === "switch_tab" ? "tabs"
      : tool.name === "list_files"
        || tool.name === "list_open_tabs"
        || tool.name === "get_active_file"
        || tool.name === "set_active_file"
        || tool.name === "open_file_tab"
        || tool.name === "read_file"
        || tool.name === "update_file"
        || tool.name === "toggle_panel"
        || tool.name === "get_preview_url"
        || tool.name === "copy_share_links" ? "files"
      : prefix === "set" || prefix === "add" || prefix === "change" ? "settings"
      : prefix === "fork" || prefix === "export" || prefix === "screenshot" || prefix === "console" || prefix === "run" ? "actions"
      : prefix === "oembed" || prefix === "prefill" || prefix === "search" ? "api"
      : "crud";
    (grouped[group] ??= []).push(tool);
  }

  for (const [group, groupTools] of Object.entries(grouped)) {
    console.log(cyan(`  [${group}]`));
    for (const tool of groupTools) {
      const params = tool.inputSchema?.properties
        ? Object.keys(tool.inputSchema.properties as Record<string, unknown>).join(", ")
        : "";
      console.log(`    ${yellow(tool.name)}${params ? dim(` (${params})`) : ""}`);
      console.log(`      ${dim(tool.description || "")}`);
    }
    console.log();
  }
}

// ─── Call a tool ─────────────────────────────────────────────────────────────

async function callTool(
  client: Client,
  name: string,
  args: Record<string, unknown> = {},
): Promise<void> {
  const normalizedName = normalizeToolName(name);
  console.log(dim(`\n  → calling ${normalizedName}(${JSON.stringify(args)})\n`));
  const start = Date.now();

  try {
    const result = await client.callTool({ name: normalizedName, arguments: args });
    const elapsed = Date.now() - start;
    let imageIndex = 0;

    for (const block of result.content as any[]) {
      if (block.type === "text") {
        // Try to pretty-print JSON, fall back to raw text
        try {
          const parsed = JSON.parse(block.text);
          console.log(green("  ✓ Result") + dim(` (${elapsed}ms):\n`));
          console.log(JSON.stringify(parsed, null, 2));
        } catch {
          console.log(green("  ✓ Result") + dim(` (${elapsed}ms):`));
          console.log(`  ${block.text}`);
        }
      } else if (block.type === "image") {
        const filePath = await writeImageBlockToFile(
          normalizedName,
          block.mimeType,
          block.data,
          imageIndex,
        );
        imageIndex += 1;

        console.log(green("  ✓ Image") + dim(` (${elapsed}ms):`));
        console.log(`  ${dim(`[base64 ${block.mimeType}, ${block.data.length} chars]`)}`);
        console.log(`  ${dim(`written to ${filePath}`)}`);
      } else {
        console.log(green("  ✓ Content") + dim(` (${elapsed}ms):`));
        console.log(JSON.stringify(block, null, 2));
      }
    }

    if (result.isError) {
      console.log(red("  ⚠ Tool returned isError: true"));
    }
  } catch (err) {
    const elapsed = Date.now() - start;
    console.log(red(`  ✗ Error (${elapsed}ms):`));
    console.log(`  ${err instanceof Error ? err.message : String(err)}`);
  }
}

// ─── Interactive REPL ────────────────────────────────────────────────────────

async function repl(client: Client): Promise<void> {
  const rl = readline.createInterface({
    input: process.stdin,
    output: process.stdout,
    prompt: cyan("\n  mcp> "),
  });

  console.log(green("\n  CodePen MCP Test Client"));
  console.log(dim("  Commands:"));
  console.log(dim("    list                          — list all tools"));
  console.log(dim("    call <tool> [json-args]        — call a tool"));
  console.log(dim("    quick                          — run quick smoke tests"));
  console.log(dim("    quit / exit                    — disconnect and exit"));
  console.log(dim("    help                           — show this message"));

  rl.prompt();

  rl.on("line", async (line) => {
    const trimmed = line.trim();
    if (!trimmed) {
      rl.prompt();
      return;
    }

    const [cmd, ...rest] = trimmed.split(/\s+/);

    try {
      switch (cmd) {
        case "list":
        case "ls":
          await listTools(client);
          break;

        case "call": {
          const toolName = rest[0];
          if (!toolName) {
            console.log(red("  Usage: call <tool_name> [json-args]"));
            break;
          }
          let args: Record<string, unknown> = {};
          const jsonStr = rest.slice(1).join(" ");
          if (jsonStr) {
            try {
              args = JSON.parse(jsonStr);
            } catch {
              console.log(red("  Invalid JSON. Use: call tool_name {\"key\":\"value\"}"));
              await printExpectedArgs(client, toolName);
              break;
            }
          }
          await callTool(client, toolName, args);
          break;
        }

        case "quick":
          await runQuickTests(client);
          break;

        case "quit":
        case "exit":
          console.log(dim("\n  Disconnecting..."));
          await client.close();
          process.exit(0);

        case "help":
          console.log(dim("  Commands: list, call <tool> [json], quick, quit"));
          break;

        default:
          // Treat unknown input as a tool name directly.
          if (cmd) {
            let args: Record<string, unknown> = {};
            const jsonStr = rest.join(" ");
            if (jsonStr) {
              try {
                args = JSON.parse(jsonStr);
              } catch {
                console.log(red("  Invalid JSON args"));
                await printExpectedArgs(client, cmd);
                break;
              }
            }
            await callTool(client, cmd, args);
          } else {
            console.log(red(`  Unknown command: ${cmd}. Type 'help' for usage.`));
          }
      }
    } catch (err) {
      console.log(red(`  Error: ${err instanceof Error ? err.message : String(err)}`));
    }

    rl.prompt();
  });

  rl.on("close", async () => {
    console.log(dim("\n  Bye!"));
    await client.close();
    process.exit(0);
  });
}

// ─── Quick smoke tests ──────────────────────────────────────────────────────

async function runQuickTests(client: Client): Promise<void> {
  console.log(yellow("\n  ── Quick Smoke Tests ──\n"));

  // Test 1: List tools
  console.log(cyan("  [1/4] Listing tools..."));
  const { tools } = await client.listTools();
  console.log(green(`    ✓ ${tools.length} tools registered`));

  // Test 2: oEmbed (no browser needed)
  console.log(cyan("\n  [2/4] Testing oembed (no browser)..."));
  await callTool(client, "oembed", {
    url: "https://codepen.io/team/codepen/pen/PNaGbb",
  });

  // Test 3: Create pen
  console.log(cyan("\n  [3/4] Testing create_pen..."));
  await callTool(client, "create_pen", {
    html: "<h1>MCP Test</h1>\n<p>Created by codepen-mcp test client</p>",
    css: "body { font-family: system-ui; display: grid; place-items: center; min-height: 100vh; margin: 0; background: #1a1a2e; color: #eee; }\nh1 { color: #e94560; }",
    js: 'console.log("Hello from MCP test!");',
    title: "MCP Test Pen",
  });

  // Test 4: Read it back
  console.log(cyan("\n  [4/4] Testing read_pen..."));
  await callTool(client, "read_pen", {});

  console.log(yellow("\n  ── Smoke tests complete ──\n"));
}

// ─── CLI entry point ─────────────────────────────────────────────────────────

async function main(): Promise<void> {
  const args = process.argv.slice(2);

  console.log(dim("  Connecting to MCP server..."));
  const client = await createClient();
  console.log(green("  Connected!\n"));

  if (args[0] === "--list") {
    await listTools(client);
    await client.close();
    return;
  }

  if (args[0] === "--call") {
    const toolName = args[1];
    if (!toolName) {
      console.error(red("  Usage: --call <tool_name> [json-args]"));
      process.exit(1);
    }
    let toolArgs: Record<string, unknown> = {};
    if (args[2]) {
      toolArgs = JSON.parse(args[2]);
    }
    await callTool(client, toolName, toolArgs);
    await client.close();
    return;
  }

  // Default: interactive REPL
  await repl(client);
}

main().catch((err) => {
  console.error(red(`Fatal: ${err instanceof Error ? err.message : String(err)}`));
  process.exit(1);
});
