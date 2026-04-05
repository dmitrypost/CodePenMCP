import fs from "fs";
import path from "path";
import { type MirrorConfig, computeContentHash } from "./config.js";

export interface MappedFile {
  content: string;
  hash: string;
  file: string;
}

export interface MappedFiles {
  html?: MappedFile;
  css?: MappedFile;
  js?: MappedFile;
}

export function mapLocalFiles(dir: string, config: MirrorConfig): MappedFiles {
  const result: MappedFiles = {};

  for (const panel of ["html", "css", "js"] as const) {
    const filename = config.mapping[panel];
    // Array mappings are handled by the concatenator — skip here
    if (!filename || Array.isArray(filename)) continue;

    const filePath = path.join(dir, filename);
    try {
      let content = fs.readFileSync(filePath, "utf8");
      if (panel === "html") {
        content = stripHtmlBoilerplate(content);
      }
      result[panel] = {
        content,
        hash: computeContentHash(content),
        file: filename,
      };
    } catch {
      // File doesn't exist yet — skip silently
    }
  }

  return result;
}

export function detectPreprocessor(filename: string): string {
  const ext = path.extname(filename).toLowerCase();
  const map: Record<string, string> = {
    ".scss": "scss",
    ".sass": "sass",
    ".less": "less",
    ".styl": "stylus",
    ".ts": "typescript",
    ".tsx": "typescript",
    ".coffee": "coffeescript",
    ".pug": "pug",
    ".jade": "pug",
    ".haml": "haml",
    ".slim": "slim",
    ".md": "markdown",
    ".markdown": "markdown",
  };
  return map[ext] ?? "none";
}

export function stripHtmlBoilerplate(html: string): string {
  const trimmed = html.trim();

  // If it doesn't look like a full document, return as-is
  if (!/<html[\s>]/i.test(trimmed) && !/<!doctype/i.test(trimmed)) {
    return trimmed;
  }

  // Extract body content
  const bodyMatch = trimmed.match(/<body[^>]*>([\s\S]*?)<\/body>/i);
  if (bodyMatch) {
    return bodyMatch[1].trim();
  }

  // No body tag — strip structural wrappers and return inner content
  return trimmed
    .replace(/<!DOCTYPE[^>]*>/i, "")
    .replace(/<head[\s\S]*?<\/head>/i, "")
    .replace(/<\/?html[^>]*>/gi, "")
    .replace(/<\/?body[^>]*>/gi, "")
    .trim();
}

export function wrapHtmlBoilerplate(bodyContent: string, title?: string): string {
  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>${title ?? "CodePen Local"}</title>
</head>
<body>
${bodyContent}
</body>
</html>`;
}
