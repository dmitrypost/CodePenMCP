import { test, describe, beforeEach, afterEach } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

import { concatenateFiles, splitConcatenated } from "../../src/mirror/concatenator.js";
import { formatConsoleOutput } from "../../src/mirror/console.js";
import { startWatching, stopWatching, isWatching } from "../../src/mirror/watcher.js";
import {
  textContent,
  errorContent,
  HtmlPreProcessorSchema,
  CssPreProcessorSchema,
  JsPreProcessorSchema,
  LayoutSchema,
} from "../../src/types.js";

let dir: string;
beforeEach(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), "codepenmcp-test-"));
});
afterEach(() => {
  fs.rmSync(dir, { recursive: true, force: true });
});

describe("concatenator round-trip edge cases", () => {
  const roundTrip = (files: Record<string, string>) => {
    const names = Object.keys(files);
    for (const [n, c] of Object.entries(files)) fs.writeFileSync(path.join(dir, n), c);
    const merged = concatenateFiles(dir, names);
    return splitConcatenated(merged.content, names);
  };

  test("content without trailing newline survives", () => {
    const files = { "a.js": "const a = 1;", "b.js": "const b = 2;" };
    assert.deepEqual(roundTrip(files), files);
  });

  test("three files, mixed endings", () => {
    const files = { "a.js": "a\n", "b.js": "b", "c.js": "c\n\n" };
    assert.deepEqual(roundTrip(files), files);
  });

  test("blank lines inside content survive", () => {
    const files = { "a.js": "x\n\n\ny\n", "b.js": "z\n" };
    assert.deepEqual(roundTrip(files), files);
  });

  test("repeated round-trips are stable (no newline drift)", () => {
    const names = ["a.js", "b.js"];
    fs.writeFileSync(path.join(dir, "a.js"), "one\n");
    fs.writeFileSync(path.join(dir, "b.js"), "two\n");
    let merged = concatenateFiles(dir, names);
    for (let i = 0; i < 3; i++) {
      const parts = splitConcatenated(merged.content, names);
      for (const n of names) fs.writeFileSync(path.join(dir, n), parts[n]);
      const next = concatenateFiles(dir, names);
      assert.equal(next.content, merged.content);
      assert.equal(next.hash, merged.hash);
      merged = next;
    }
  });

  test("empty file in the middle stays empty", () => {
    const files = { "a.js": "a\n", "b.js": "", "c.js": "c\n" };
    assert.deepEqual(roundTrip(files), files);
  });
});

describe("console formatting", () => {
  test("empty output formats to empty string", () => {
    assert.equal(formatConsoleOutput({ entries: [], raw: "" }), "");
  });

  test("non-empty output is wrapped in markers", () => {
    const out = formatConsoleOutput({ entries: [], raw: "[LOG] hi" });
    assert.match(out, /--- Console Output ---\n\[LOG\] hi\n--- End Console ---/);
  });
});

describe("watcher lifecycle", () => {
  test("start, isWatching, stop", () => {
    fs.writeFileSync(path.join(dir, "index.html"), "<p>x</p>");
    assert.equal(isWatching(dir), false);
    const stop = startWatching(dir, { mapping: { html: "index.html" } });
    try {
      assert.equal(isWatching(dir), true);
    } finally {
      stop();
    }
    assert.equal(isWatching(dir), false);
  });

  test("restarting replaces the previous watcher; stopWatching is idempotent", () => {
    fs.writeFileSync(path.join(dir, "style.css"), "a{}");
    startWatching(dir, { mapping: { css: "style.css" } });
    const stop = startWatching(dir, { mapping: { css: "style.css" } });
    assert.equal(isWatching(dir), true);
    stop();
    stopWatching(dir);
    assert.equal(isWatching(dir), false);
  });
});

describe("types helpers", () => {
  test("textContent / errorContent shapes", () => {
    assert.deepEqual(textContent("hi"), { content: [{ type: "text", text: "hi" }] });
    const err = errorContent("boom");
    assert.equal(err.isError, true);
    assert.equal(err.content[0].text, "Error: boom");
  });

  test("preprocessor and layout schemas accept valid, reject invalid", () => {
    assert.equal(HtmlPreProcessorSchema.safeParse("slim").success, true);
    assert.equal(CssPreProcessorSchema.safeParse("scss").success, true);
    assert.equal(JsPreProcessorSchema.safeParse("typescript").success, true);
    assert.equal(LayoutSchema.safeParse("left").success, true);
    assert.equal(CssPreProcessorSchema.safeParse("postcss").success, false);
    assert.equal(LayoutSchema.safeParse("bottom").success, false);
  });
});
