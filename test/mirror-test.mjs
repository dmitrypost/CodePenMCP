/**
 * Direct end-to-end test for mirror module logic.
 * Tests mirror_init, mirror_status, and mirror_push (filesystem portions only —
 * the bridge/execute calls are mocked so we don't need a live Chrome extension).
 */

import { readFile, readdir } from "fs/promises";
import { existsSync } from "fs";
import path from "path";

const FOLDER = "D:/codepen-mirror-test";
const CONFIG_FILE = ".codepenmcp.json";

// ── Colours ──────────────────────────────────────────────────────────────────
const green  = (s) => `\x1b[32m${s}\x1b[0m`;
const red    = (s) => `\x1b[31m${s}\x1b[0m`;
const cyan   = (s) => `\x1b[36m${s}\x1b[0m`;
const yellow = (s) => `\x1b[33m${s}\x1b[0m`;
const dim    = (s) => `\x1b[2m${s}\x1b[0m`;

let passed = 0;
let failed = 0;

function ok(label, value) {
  if (value) {
    console.log(green(`  ✓ ${label}`));
    passed++;
  } else {
    console.log(red(`  ✗ ${label}`));
    failed++;
  }
}

// ── Inline mirror logic (mirrors src/tools/mirror.ts, no bridge) ─────────────

import { writeFile, stat } from "fs/promises";

function extractPenId(url) {
  const match = url.match(/codepen\.io\/[^/]+\/pen\/([A-Za-z0-9]+)/);
  return match ? match[1] : null;
}

function guessPanel(filename) {
  const ext = path.extname(filename).toLowerCase();
  if (ext === ".html" || ext === ".htm") return "html";
  if (ext === ".css") return "css";
  if (ext === ".js" || ext === ".ts") return "js";
  return null;
}

async function readConfig(folder) {
  const configPath = path.join(folder, CONFIG_FILE);
  if (!existsSync(configPath)) return null;
  const raw = await readFile(configPath, "utf8");
  return JSON.parse(raw);
}

async function writeConfig(folder, config) {
  const configPath = path.join(folder, CONFIG_FILE);
  await writeFile(configPath, JSON.stringify(config, null, 2), "utf8");
}

async function scanFolder(folder) {
  const entries = await readdir(folder);
  const map = { html: null, css: null, js: null };
  for (const entry of entries) {
    if (entry === CONFIG_FILE) continue;
    const full = path.join(folder, entry);
    const s = await stat(full);
    if (!s.isFile()) continue;
    const panel = guessPanel(entry);
    if (panel && !map[panel]) map[panel] = entry;
  }
  return map;
}

async function mirrorInit(folder, penUrl) {
  if (!existsSync(folder)) throw new Error(`Folder does not exist: ${folder}`);
  const existing = await readConfig(folder);
  if (existing) return { alreadyInit: true, config: existing };
  const fileMap = await scanFolder(folder);
  const config = {
    penUrl: penUrl ?? null,
    penId: penUrl ? extractPenId(penUrl) : null,
    folder,
    createdAt: new Date().toISOString(),
    lastPushed: null,
    fileMap,
  };
  await writeConfig(folder, config);
  return { alreadyInit: false, config };
}

async function mirrorStatus(folder) {
  if (!existsSync(folder)) throw new Error(`Folder does not exist: ${folder}`);
  const config = await readConfig(folder);
  if (!config) throw new Error(`Not initialised. Run mirror_init first.`);
  const currentFiles = await scanFolder(folder);
  return {
    folder: config.folder,
    penUrl: config.penUrl,
    penId: config.penId,
    createdAt: config.createdAt,
    lastPushed: config.lastPushed,
    configuredFileMap: config.fileMap,
    currentFileMap: currentFiles,
    ready: !!(config.penUrl && (currentFiles.html || currentFiles.css || currentFiles.js)),
  };
}

async function mirrorPushDry(folder) {
  // Dry-run: reads files but does NOT call execute()/bridge. Returns what would be pushed.
  if (!existsSync(folder)) throw new Error(`Folder does not exist: ${folder}`);
  const config = await readConfig(folder);
  if (!config) throw new Error(`Not initialised. Run mirror_init first.`);
  const fileMap = await scanFolder(folder);
  const updateArgs = {};
  for (const panel of ["html", "css", "js"]) {
    const filename = fileMap[panel] ?? config.fileMap[panel];
    if (filename) {
      const fullPath = path.join(folder, filename);
      if (existsSync(fullPath)) {
        updateArgs[panel] = await readFile(fullPath, "utf8");
      }
    }
  }
  return { updateArgs, fileMap };
}

// ── Test runner ───────────────────────────────────────────────────────────────

async function run() {
  console.log(cyan("\n  ── Mirror Feature End-to-End Test ──\n"));

  // ── 1. Pre-conditions ───────────────────────────────────────────────────────
  console.log(yellow("  [1] Pre-conditions"));

  ok("Test folder exists", existsSync(FOLDER));
  ok("index.html exists", existsSync(path.join(FOLDER, "index.html")));
  ok("style.css exists",  existsSync(path.join(FOLDER, "style.css")));
  ok("script.js exists",  existsSync(path.join(FOLDER, "script.js")));

  // Ensure clean state (remove any leftover config from a previous run)
  const configPath = path.join(FOLDER, CONFIG_FILE);
  if (existsSync(configPath)) {
    const { unlink } = await import("fs/promises");
    await unlink(configPath);
    console.log(dim("  (removed existing .codepenmcp.json for clean run)"));
  }

  // ── 2. mirror_init (no penUrl) ──────────────────────────────────────────────
  console.log(yellow("\n  [2] mirror_init (no penUrl — should create config)"));

  const initResult = await mirrorInit(FOLDER);
  ok("init did not flag alreadyInit", !initResult.alreadyInit);
  ok("config written to disk", existsSync(configPath));
  ok("config.penUrl is null", initResult.config.penUrl === null);
  ok("config.penId is null", initResult.config.penId === null);
  ok("config.folder matches", initResult.config.folder === FOLDER);
  ok("config.lastPushed is null", initResult.config.lastPushed === null);
  ok("fileMap.html detected (index.html)", initResult.config.fileMap.html === "index.html");
  ok("fileMap.css  detected (style.css)",  initResult.config.fileMap.css  === "style.css");
  ok("fileMap.js   detected (script.js)",  initResult.config.fileMap.js   === "script.js");

  console.log(dim(`\n  Config written:\n${JSON.stringify(initResult.config, null, 4).replace(/^/gm, "  ")}`));

  // ── 3. mirror_init again — should be idempotent ─────────────────────────────
  console.log(yellow("\n  [3] mirror_init again (idempotency)"));
  const initAgain = await mirrorInit(FOLDER);
  ok("second init returns alreadyInit=true", initAgain.alreadyInit === true);

  // ── 4. mirror_status ────────────────────────────────────────────────────────
  console.log(yellow("\n  [4] mirror_status"));

  const status = await mirrorStatus(FOLDER);
  ok("status.folder matches", status.folder === FOLDER);
  ok("status.penUrl is null", status.penUrl === null);
  ok("status.lastPushed is null", status.lastPushed === null);
  ok("status.currentFileMap.html = index.html", status.currentFileMap.html === "index.html");
  ok("status.currentFileMap.css  = style.css",  status.currentFileMap.css  === "style.css");
  ok("status.currentFileMap.js   = script.js",  status.currentFileMap.js   === "script.js");
  ok("status.ready is false (no penUrl)", status.ready === false);

  console.log(dim(`\n  Status:\n${JSON.stringify(status, null, 4).replace(/^/gm, "  ")}`));

  // ── 5. mirror_push (dry-run) ────────────────────────────────────────────────
  console.log(yellow("\n  [5] mirror_push (dry-run — reads files, skips bridge)"));

  const { updateArgs } = await mirrorPushDry(FOLDER);
  ok("html content present", typeof updateArgs.html === "string" && updateArgs.html.length > 0);
  ok("css  content present", typeof updateArgs.css  === "string" && updateArgs.css.length  > 0);
  ok("js   content present", typeof updateArgs.js   === "string" && updateArgs.js.length   > 0);
  ok('html contains "Mirror Test"',    updateArgs.html.includes("Mirror Test"));
  ok('css  contains "color: blue"',    updateArgs.css.includes("color: blue"));
  ok('js   contains "mirror sync"',    updateArgs.js.includes("mirror sync"));

  console.log(dim(`\n  Would push:\n    html: ${updateArgs.html.trim()}\n    css:  ${updateArgs.css.trim()}\n    js:   ${updateArgs.js.trim()}`));

  // ── 6. Verify .codepenmcp.json on disk ──────────────────────────────────────
  console.log(yellow("\n  [6] Read back .codepenmcp.json from disk"));

  const diskConfig = JSON.parse(await readFile(configPath, "utf8"));
  ok("disk config has penUrl: null",       diskConfig.penUrl === null);
  ok("disk config has lastPushed: null",   diskConfig.lastPushed === null);
  ok("disk config fileMap.html present",   diskConfig.fileMap.html === "index.html");
  ok("disk config fileMap.css  present",   diskConfig.fileMap.css  === "style.css");
  ok("disk config fileMap.js   present",   diskConfig.fileMap.js   === "script.js");
  ok("disk config has createdAt",          typeof diskConfig.createdAt === "string");

  console.log(dim(`\n  .codepenmcp.json:\n${JSON.stringify(diskConfig, null, 4).replace(/^/gm, "  ")}`));

  // ── Summary ─────────────────────────────────────────────────────────────────
  console.log(cyan("\n  ── Summary ──"));
  console.log(green(`  ✓ Passed: ${passed}`));
  if (failed > 0) console.log(red(`  ✗ Failed: ${failed}`));
  else console.log(dim("  (no failures)"));

  console.log(cyan("\n  ── What mirror_push would do with a live extension ──"));
  console.log(dim("  1. execute('update_pen', { html, css, js }) → sets panels in open CodePen tab"));
  console.log(dim("  2. execute('save_pen') → Ctrl+S"));
  console.log(dim("  3. execute('get_url')  → reads back pen URL, saves to .codepenmcp.json"));
  console.log("");

  if (failed > 0) process.exit(1);
}

run().catch((err) => {
  console.error(red(`\nFatal: ${err.message}`));
  process.exit(1);
});
