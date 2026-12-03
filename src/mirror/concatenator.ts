import fs from "fs";
import path from "path";
import { computeContentHash } from "./config.js";
import type { MappedFile } from "./mapper.js";

const COMMENT_RE = /^\/\* === (.+?) === \*\/\n?/;

export function buildSourceComment(filename: string): string {
  return `/* === ${filename} === */\n`;
}

export function concatenateFiles(dir: string, files: string[]): MappedFile {
  const parts: string[] = [];

  for (const filename of files) {
    const filePath = path.join(dir, filename);
    let content = "";
    try {
      content = fs.readFileSync(filePath, "utf8");
    } catch {
      // Missing file — include empty section so boundaries are preserved
    }
    parts.push(buildSourceComment(filename) + content);
  }

  const combined = parts.join("\n");
  return {
    content: combined,
    hash: computeContentHash(combined),
    file: files.join("+"),
  };
}

export function splitConcatenated(content: string, files: string[]): Record<string, string> {
  const result: Record<string, string> = {};

  // Build a map of filename → index for quick lookup
  const fileSet = new Set(files);

  // Split on comment boundaries — each section starts with /* === filename === */
  const boundary = /\/\* === (.+?) === \*\//g;
  const sections: Array<{ filename: string; start: number }> = [];

  let match: RegExpExecArray | null;
  while ((match = boundary.exec(content)) !== null) {
    if (fileSet.has(match[1])) {
      sections.push({ filename: match[1], start: match.index + match[0].length });
    }
  }

  for (let i = 0; i < sections.length; i++) {
    const { filename, start } = sections[i];
    const end = i + 1 < sections.length
      ? content.lastIndexOf(`/* === ${sections[i + 1].filename} === */`, sections[i + 1].start)
      : content.length;

    // Trim the leading newline that follows the comment
    let body = content.slice(start, end);
    if (body.startsWith("\n")) body = body.slice(1);
    // Non-last sections are followed by the "\n" separator added by concatenateFiles
    if (i + 1 < sections.length && body.endsWith("\n")) body = body.slice(0, -1);
    result[filename] = body;
  }

  // Any file not found in content gets an empty string
  for (const f of files) {
    if (!(f in result)) result[f] = "";
  }

  return result;
}

export function isArrayMapping(value: unknown): value is string[] {
  return Array.isArray(value);
}
