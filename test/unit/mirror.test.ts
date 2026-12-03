import { test, describe, beforeEach, afterEach } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

import { initConfig, loadConfig, saveConfig, computeContentHash } from "../../src/mirror/config.js";
import {
  stripHtmlBoilerplate,
  wrapHtmlBoilerplate,
  detectPreprocessor,
  mapLocalFiles,
} from "../../src/mirror/mapper.js";
import {
  buildSourceComment,
  concatenateFiles,
  splitConcatenated,
  isArrayMapping,
} from "../../src/mirror/concatenator.js";
import { acquireLock, releaseLock, isLocked } from "../../src/mirror/lockfile.js";

let dir: string;
beforeEach(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), "codepenmcp-test-"));
});
afterEach(() => {
  fs.rmSync(dir, { recursive: true, force: true });
});

describe("config", () => {
  test("loadConfig returns null when missing or invalid", () => {
    assert.equal(loadConfig(dir), null);
    fs.writeFileSync(path.join(dir, ".codepenmcp.json"), "{not json");
    assert.equal(loadConfig(dir), null);
  });

  test("initConfig writes defaults", () => {
    const cfg = initConfig(dir);
    assert.deepEqual(cfg.mapping, { html: "index.html", css: "style.css", js: "script.js" });
    assert.equal(cfg.syncDirection, "push");
    assert.equal(cfg.autoRun, true);
    assert.deepEqual(loadConfig(dir), JSON.parse(JSON.stringify(cfg)));
  });

  test("initConfig keeps existing values and applies overrides", () => {
    saveConfig(dir, { penId: "abc", mapping: { css: "main.scss" }, syncDirection: "both" });
    const cfg = initConfig(dir, { htmlFile: "page.html" });
    assert.equal(cfg.penId, "abc");
    assert.equal(cfg.syncDirection, "both");
    assert.equal(cfg.mapping.css, "main.scss");
    assert.equal(cfg.mapping.html, "page.html");
  });

  test("computeContentHash is deterministic, 16 hex chars", () => {
    const h = computeContentHash("hello");
    assert.match(h, /^[0-9a-f]{16}$/);
    assert.equal(h, computeContentHash("hello"));
    assert.notEqual(h, computeContentHash("hello!"));
  });
});

describe("mapper", () => {
  test("stripHtmlBoilerplate extracts body content", () => {
    const html = "<!DOCTYPE html><html><head><title>x</title></head><body>\n<h1>Hi</h1>\n</body></html>";
    assert.equal(stripHtmlBoilerplate(html), "<h1>Hi</h1>");
  });

  test("stripHtmlBoilerplate leaves fragments alone", () => {
    assert.equal(stripHtmlBoilerplate("  <p>frag</p>  "), "<p>frag</p>");
  });

  test("stripHtmlBoilerplate handles documents without body", () => {
    assert.equal(
      stripHtmlBoilerplate("<!DOCTYPE html><html><head><title>t</title></head><div>x</div></html>"),
      "<div>x</div>",
    );
  });

  test("wrap then strip round-trips", () => {
    assert.equal(stripHtmlBoilerplate(wrapHtmlBoilerplate("<p>a</p>", "T")), "<p>a</p>");
    assert.match(wrapHtmlBoilerplate("x", "My Title"), /<title>My Title<\/title>/);
  });

  test("detectPreprocessor maps extensions", () => {
    assert.equal(detectPreprocessor("a.scss"), "scss");
    assert.equal(detectPreprocessor("a.TS"), "typescript");
    assert.equal(detectPreprocessor("a.md"), "markdown");
    assert.equal(detectPreprocessor("a.css"), "none");
    assert.equal(detectPreprocessor("noext"), "none");
  });

  test("mapLocalFiles reads present files, skips missing and array mappings", () => {
    fs.writeFileSync(path.join(dir, "index.html"), "<html><body><b>x</b></body></html>");
    fs.writeFileSync(path.join(dir, "style.css"), "b{color:red}");
    const files = mapLocalFiles(dir, {
      mapping: { html: "index.html", css: "style.css", js: ["a.js", "b.js"] },
    });
    assert.equal(files.html?.content, "<b>x</b>");
    assert.equal(files.css?.content, "b{color:red}");
    assert.equal(files.css?.file, "style.css");
    assert.equal(files.js, undefined);
    const missing = mapLocalFiles(dir, { mapping: { html: "nope.html" } });
    assert.equal(missing.html, undefined);
  });
});

describe("concatenator", () => {
  test("buildSourceComment format", () => {
    assert.equal(buildSourceComment("a.js"), "/* === a.js === */\n");
  });

  test("concatenate then split round-trips", () => {
    fs.writeFileSync(path.join(dir, "a.js"), "const a = 1;\n");
    fs.writeFileSync(path.join(dir, "b.js"), "const b = 2;\n");
    const merged = concatenateFiles(dir, ["a.js", "b.js"]);
    assert.equal(merged.file, "a.js+b.js");
    assert.equal(merged.hash, computeContentHash(merged.content));
    assert.deepEqual(splitConcatenated(merged.content, ["a.js", "b.js"]), {
      "a.js": "const a = 1;\n",
      "b.js": "const b = 2;\n",
    });
  });

  test("missing source file yields an empty section", () => {
    fs.writeFileSync(path.join(dir, "a.js"), "x");
    const merged = concatenateFiles(dir, ["a.js", "gone.js"]);
    assert.match(merged.content, /\/\* === gone\.js === \*\//);
    assert.equal(splitConcatenated(merged.content, ["a.js", "gone.js"])["gone.js"], "");
  });

  test("splitConcatenated ignores unknown markers and fills absent files", () => {
    const out = splitConcatenated("/* === other.js === */\nzzz", ["a.js"]);
    assert.deepEqual(out, { "a.js": "" });
  });

  test("isArrayMapping", () => {
    assert.equal(isArrayMapping(["a"]), true);
    assert.equal(isArrayMapping("a"), false);
  });
});

describe("lockfile", () => {
  const lockFile = () => path.join(dir, ".codepenmcp.lock");

  test("acquire / isLocked / release", () => {
    assert.equal(isLocked(dir), false);
    acquireLock(dir);
    assert.equal(isLocked(dir), true);
    releaseLock(dir);
    assert.equal(isLocked(dir), false);
    assert.equal(fs.existsSync(lockFile()), false);
  });

  test("acquire throws if held by a live process", () => {
    // The parent process is alive, so its lock must be respected.
    fs.writeFileSync(lockFile(), JSON.stringify({ pid: process.ppid || 1, timestamp: "t" }));
    assert.throws(() => acquireLock(dir), /already being watched/);
  });

  test("stale lock is stolen", () => {
    fs.writeFileSync(lockFile(), JSON.stringify({ pid: 2 ** 22 + 12345, timestamp: "t" }));
    assert.equal(isLocked(dir), false);
    acquireLock(dir);
    assert.equal(JSON.parse(fs.readFileSync(lockFile(), "utf8")).pid, process.pid);
  });

  test("releaseLock does not remove a lock owned by another process", () => {
    fs.writeFileSync(lockFile(), JSON.stringify({ pid: process.pid + 1, timestamp: "t" }));
    releaseLock(dir);
    assert.equal(fs.existsSync(lockFile()), true);
  });
});
