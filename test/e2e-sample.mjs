#!/usr/bin/env node
/**
 * Live end-to-end test using the Ripple Pond fixture in sample/.
 *
 * Needs: `npm run build`, the Chrome extension loaded and toggled ON, a CodePen
 * editor tab open on a throwaway pen, and the MCP bridge running on :3456
 * (start it with `npm start`, or any MCP client that launched the server).
 *
 * It copies sample/ to a temp folder, pushes it to the open pen through the
 * bridge (update_pen), reads it back (read_pen), and checks every panel,
 * including that the concatenated JS files split back into the originals.
 *
 * WARNING: this OVERWRITES the HTML/CSS/JS of the currently open pen.
 *
 * Usage: node test/e2e-sample.mjs [--require]
 *   --require  fail (exit 1) instead of skipping when the extension is not connected
 */

import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { loadConfig } from "../dist/mirror/config.js";
import { mapLocalFiles } from "../dist/mirror/mapper.js";
import { concatenateFiles, splitConcatenated } from "../dist/mirror/concatenator.js";

const BRIDGE = process.env.CODEPEN_BRIDGE ?? "http://127.0.0.1:3456";
const REQUIRE = process.argv.includes("--require");
const SAMPLE = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "sample");

let failed = 0;
const check = (label, ok, detail = "") => {
  console.log(`${ok ? "  ✓" : "  ✗"} ${label}${ok ? "" : detail ? ` — ${detail}` : ""}`);
  if (!ok) failed++;
};

async function execute(command, args = {}, timeoutMs = 30000) {
  const res = await fetch(`${BRIDGE}/mcp/execute`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ command, args, timeoutMs }),
  });
  const payload = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(payload.error || `HTTP ${res.status}`);
  return payload.result;
}

const norm = (s) => (s ?? "").replace(/\r\n/g, "\n").trim();

async function main() {
  console.log("Ripple Pond sample e2e\n");

  // 1. Bridge + extension
  let health;
  try {
    health = await fetch(`${BRIDGE}/health`).then((r) => r.json());
  } catch {
    health = null;
  }
  if (!health?.connected) {
    const why = health ? "extension not connected" : `bridge not reachable at ${BRIDGE}`;
    console.log(`SKIP: ${why}`);
    process.exit(REQUIRE ? 1 : 0);
  }
  check("bridge reachable and extension connected", true);

  // 2. Work on a temp copy so the repo fixture is never touched
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "codepenmcp-e2e-"));
  try {
    for (const f of fs.readdirSync(SAMPLE)) {
      if (!f.startsWith(".codepenmcp.lock")) fs.copyFileSync(path.join(SAMPLE, f), path.join(dir, f));
    }
    const config = loadConfig(dir);
    const jsFiles = config.mapping.js;
    const local = mapLocalFiles(dir, config);
    const html = local.html.content;
    const css = local.css.content;
    const js = concatenateFiles(dir, jsFiles).content;

    // 3. Push
    console.log("\nPush");
    await execute("update_pen", { html, css, js });
    check("update_pen accepted html/css/js", true);
    await new Promise((r) => setTimeout(r, 3000)); // let the editor settle

    // 4. Read back
    console.log("\nRead back");
    const back = await execute("read_pen", {}, 15000);
    check("read_pen returned content", !!back && !back.error, back?.error);
    check("html matches", norm(back.html) === norm(html));
    check("css matches", norm(back.css) === norm(css));
    check("js matches", norm(back.js) === norm(js));

    // 5. Pull semantics: the combined JS must split back into the source files
    console.log("\nSplit");
    const parts = splitConcatenated(back.js ?? "", jsFiles);
    for (const f of jsFiles) {
      const original = fs.readFileSync(path.join(dir, f), "utf8");
      check(`${f} recovered`, norm(parts[f]) === norm(original));
    }

    // 6. Preview runs without a hard error
    console.log("\nPreview");
    await execute("run_preview");
    check("run_preview succeeded", true);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }

  console.log(failed ? `\n✗ ${failed} check(s) failed` : "\n✓ e2e passed");
  process.exit(failed ? 1 : 0);
}

main().catch((err) => {
  console.error(`\n✗ e2e error: ${err.message}`);
  process.exit(1);
});
