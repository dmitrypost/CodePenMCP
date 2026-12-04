#!/usr/bin/env node
/**
 * Live end-to-end test using the Ripple Pond fixture in sample/, against the
 * modern CodePen Project Pen editor (file tree + one CodeMirror 6 editor per file).
 *
 * A Project Pen starts with exactly three files (index.html, style.css,
 * script.js) and free accounts are capped at three. The sample keeps its
 * JavaScript split across several local files, and the mirror concatenates
 * them into the pen's single script.js. This test checks that whole path and
 * never creates, renames or deletes a file in the pen.
 *
 * Needs: the Chrome extension loaded and toggled ON, signed in to CodePen, a tab
 * open on https://codepen.io/editor/pen (a new, unsaved Project Pen), and the MCP
 * bridge running on :3456 (start it with `npm start`, or any MCP client that
 * launched the server). Run `npm run build` first.
 *
 * WARNING: this overwrites index.html, style.css and script.js of the open pen.
 * It does not save.
 *
 * Usage: node test/e2e-sample.mjs [--require]
 *   --require  fail (exit 1) instead of skipping when the extension or a
 *              Project Pen editor is not available
 */

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { loadConfig } from "../dist/mirror/config.js";
import { concatenateFiles, splitConcatenated } from "../dist/mirror/concatenator.js";

const BRIDGE = process.env.CODEPEN_BRIDGE ?? "http://127.0.0.1:3456";
const REQUIRE = process.argv.includes("--require");
const SAMPLE = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "sample");

let failed = 0;
const check = (label, ok, detail = "") => {
  console.log(`${ok ? "  ✓" : "  ✗"} ${label}${ok ? "" : detail ? ` — ${detail}` : ""}`);
  if (!ok) failed++;
};
const skip = (why) => {
  console.log(`SKIP: ${why}`);
  process.exit(REQUIRE ? 1 : 0);
};

async function execute(command, args = {}, timeoutMs = 30000) {
  const res = await fetch(`${BRIDGE}/mcp/execute`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ command, args, timeoutMs }),
  });
  const payload = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(payload.error || `HTTP ${res.status}`);
  const result = payload.result;
  const err = result && (result.error || (result.ok === false && "failed"));
  if (err) throw new Error(`${command}: ${err}`);
  return result;
}

const norm = (s) => (s ?? "").replace(/\r\n/g, "\n").trim();
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function main() {
  console.log("Ripple Pond sample e2e (Project Pen, mirrored/concatenated)\n");

  // 1. Bridge + extension + modern editor
  let health;
  try {
    health = await fetch(`${BRIDGE}/health`).then((r) => r.json());
  } catch {
    health = null;
  }
  if (!health) skip(`bridge not reachable at ${BRIDGE}`);
  if (!health.connected) skip("extension not connected");
  check("bridge reachable and extension connected", true);

  const tree = await execute("list_files");
  if (!/codepen\.io\/editor\//.test(tree.url ?? "") || !Array.isArray(tree.files)) {
    skip(`open https://codepen.io/editor/pen (a Project Pen) first; tab is at ${tree.url}`);
  }
  const names = tree.files.filter((f) => f.kind === "file").map((f) => f.name);
  check("project has the three starter files", ["index.html", "style.css", "script.js"].every((f) => names.includes(f)), names.join(", "));
  check("project is within the 3-file limit", names.length <= 3, `${names.length} files: ${names.join(", ")}`);

  // 2. Build what the mirror would push: html + css as-is, JS concatenated
  const config = loadConfig(SAMPLE);
  const jsFiles = config.mapping.js;
  const html = fs.readFileSync(path.join(SAMPLE, config.mapping.html), "utf8");
  const css = fs.readFileSync(path.join(SAMPLE, config.mapping.css), "utf8");
  const js = concatenateFiles(SAMPLE, jsFiles).content;
  const outgoing = { "index.html": html, "style.css": css, "script.js": js };

  console.log("\nPush (3 files, JS concatenated)");
  for (const [file, content] of Object.entries(outgoing)) {
    try {
      const res = await execute("update_file", { file, content });
      check(`update_file ${file}`, res.updated === true, JSON.stringify(res));
    } catch (err) {
      check(`update_file ${file}`, false, err.message);
    }
  }
  await sleep(1500); // let the editor settle

  // 3. Read each file back
  console.log("\nRead back");
  for (const [file, content] of Object.entries(outgoing)) {
    try {
      const back = await execute("read_file", { file });
      check(`${file} content matches`, norm(back.content) === norm(content), `got ${norm(back.content).length} chars, want ${norm(content).length}`);
      if (file === "script.js") {
        // The concatenated script must split back into the original source files
        const parts = splitConcatenated(back.content ?? "", jsFiles);
        for (const f of jsFiles) {
          check(`  ${f} recovered from script.js`, norm(parts[f]) === norm(fs.readFileSync(path.join(SAMPLE, f), "utf8")));
        }
      }
    } catch (err) {
      check(`read_file ${file}`, false, err.message);
    }
  }

  // 4. Panel view of the same project
  console.log("\nPanel view");
  const pen = await execute("read_pen", {}, 15000);
  check("read_pen html == index.html", norm(pen.html) === norm(html));
  check("read_pen css == style.css", norm(pen.css) === norm(css));
  check("read_pen js == script.js", norm(pen.js) === norm(js));

  // 5. The pen is still within limits, nothing was added
  const after = await execute("list_files");
  const afterNames = after.files.filter((f) => f.kind === "file").map((f) => f.name);
  check("no files were created", afterNames.length === names.length, afterNames.join(", "));

  // 6. Preview
  console.log("\nPreview");
  await execute("run_preview");
  check("run_preview succeeded", true);
  const preview = await execute("get_preview_url");
  check("preview url returned", /^https:\/\/(cdpn\.io|codepen\.io)\//.test(preview?.preview ?? ""), JSON.stringify(preview));

  console.log(failed ? `\n✗ ${failed} check(s) failed` : "\n✓ e2e passed");
  process.exit(failed ? 1 : 0);
}

main().catch((err) => {
  console.error(`\n✗ e2e error: ${err.message}`);
  process.exit(1);
});
