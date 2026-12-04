import { test, describe } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import vm from "node:vm";
import { fileURLToPath } from "node:url";

import { loadConfig } from "../src/mirror/config.js";
import { mapLocalFiles } from "../src/mirror/mapper.js";
import { concatenateFiles, splitConcatenated } from "../src/mirror/concatenator.js";

// Offline checks for the "Ripple Pond" fixture in sample/ that the live e2e test
// (test/e2e-sample.mjs) pushes to CodePen. No browser or extension required.
const SAMPLE = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "sample");
const config = loadConfig(SAMPLE)!;

describe("sample fixture", () => {
  test("has a valid mirror config with html, css and a multi-file js mapping", () => {
    assert.ok(config, "sample/.codepenmcp.json missing or invalid");
    assert.equal(config.mapping.html, "index.html");
    assert.equal(config.mapping.css, "style.css");
    assert.ok(Array.isArray(config.mapping.js) && config.mapping.js.length > 1);
  });

  test("every mapped file exists and is non-empty", () => {
    const mapped = [config.mapping.html, config.mapping.css, ...(config.mapping.js as string[])] as string[];
    for (const f of mapped) {
      const p = path.join(SAMPLE, f);
      assert.ok(fs.existsSync(p), `${f} missing`);
      assert.ok(fs.statSync(p).size > 0, `${f} empty`);
    }
  });

  test("config is deterministic: no lastSync and no stale lock file committed", () => {
    assert.equal(config.lastSync, undefined);
    assert.equal(fs.existsSync(path.join(SAMPLE, ".codepenmcp.lock")), false);
  });

  test("html panel is stripped to body content with the elements the JS needs", () => {
    const { html } = mapLocalFiles(SAMPLE, config);
    assert.ok(html);
    assert.doesNotMatch(html.content, /<html[\s>]|<head[\s>]|<body[\s>]|<!doctype/i);
    assert.match(html.content, /id="pond"/);
    assert.match(html.content, /id="count"/);
  });

  test("js concatenation is ordered and round-trips losslessly", () => {
    const files = config.mapping.js as string[];
    const merged = concatenateFiles(SAMPLE, files);
    const markers = [...merged.content.matchAll(/\/\* === (.+?) === \*\//g)].map((m) => m[1]);
    assert.deepEqual(markers, files);

    const parts = splitConcatenated(merged.content, files);
    for (const f of files) {
      assert.equal(parts[f], fs.readFileSync(path.join(SAMPLE, f), "utf8"), `${f} changed in round-trip`);
    }
  });

  test("concatenated js runs against a stub DOM and animates without throwing", () => {
    const files = config.mapping.js as string[];
    const code = concatenateFiles(SAMPLE, files).content;

    // Universal stub: any property is another stub, any call returns a stub.
    const stub = (): any =>
      new Proxy(function () {}, {
        get: (_t, k) => (k === Symbol.toPrimitive ? () => 0 : k === "length" ? 0 : stub()),
        set: () => true,
        apply: () => stub(),
        construct: () => stub(),
      });

    const frames: Array<() => void> = [];
    const listeners: Record<string, Array<(e: any) => void>> = {};
    const countEl = { textContent: "" };
    // Plain object: the stub Proxy swallows property writes, so it can't hold listeners.
    const pondEl: any = {
      width: 0,
      height: 0,
      getContext: () => stub(),
      addEventListener: (t: string, fn: (e: any) => void) => (listeners[t] ??= []).push(fn),
    };
    const win: any = {
      innerWidth: 800,
      innerHeight: 600,
      devicePixelRatio: 1,
      addEventListener: (t: string, fn: (e: any) => void) => (listeners[t] ??= []).push(fn),
    };
    const sandbox: any = {
      window: win,
      document: {
        getElementById: (id: string) => (id === "count" ? countEl : id === "pond" ? pondEl : stub()),
        createElement: () => stub(),
        body: stub(),
        addEventListener: (t: string, fn: (e: any) => void) => (listeners[t] ??= []).push(fn),
      },
      requestAnimationFrame: (fn: () => void) => frames.push(fn),
      cancelAnimationFrame: () => {},
      setTimeout, clearTimeout, setInterval: () => 0, clearInterval: () => {},
      performance: { now: () => 0 },
      AudioContext: stub(), webkitAudioContext: stub(),
      console, Math, Date,
    };
    sandbox.globalThis = sandbox;
    Object.assign(win, sandbox);

    vm.createContext(sandbox);
    assert.doesNotThrow(() => new vm.Script(code, { filename: "sample-bundle.js" }), "bundle has syntax errors");
    vm.runInContext(code, sandbox, { filename: "sample-bundle.js" });

    assert.ok(frames.length > 0, "script never scheduled an animation frame");
    const run = (src: string) => vm.runInContext(src, sandbox);
    assert.equal(run("ripples.length"), 1, "pond should start with one ripple");

    let t = 0;
    for (let i = 0; i < 5; i++) {
      t += 16;
      for (const f of frames.splice(0) as Array<(now: number) => void>) f(t);
    }
    assert.equal(countEl.textContent, "1", "counter should reflect live ripples");

    // Behaviour: a click adds a ripple, the wavefront has not reached far points yet,
    // and the "c" key calms the pond.
    listeners.pointerdown?.forEach((fn) => fn({ clientX: 10, clientY: 10 }));
    assert.equal(run("ripples.length"), 2);
    assert.equal(run("heightAt(10 + 5000, 10)"), 0, "wave must not arrive instantly");
    listeners.keydown?.forEach((fn) => fn({ key: "c" }));
    assert.equal(run("ripples.length"), 0);
  });
});
