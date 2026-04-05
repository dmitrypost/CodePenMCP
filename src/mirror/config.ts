import fs from "fs";
import path from "path";
import crypto from "crypto";

export interface MirrorConfig {
  penUrl?: string;
  penId?: string;
  mapping: {
    html?: string | string[];
    css?: string | string[];
    js?: string | string[];
  };
  preprocessors?: {
    html?: string;
    css?: string;
    js?: string;
  };
  externalResources?: {
    css?: string[];
    js?: string[];
  };
  autoRun?: boolean;
  captureConsole?: boolean;
  syncDirection?: "push" | "pull" | "both";
  ignore?: string[];
  lastSync?: {
    timestamp: string;
    hashes: {
      html?: string;
      css?: string;
      js?: string;
    };
  };
}

const CONFIG_FILENAME = ".codepenmcp.json";

export function loadConfig(dir: string): MirrorConfig | null {
  const configPath = path.join(dir, CONFIG_FILENAME);
  try {
    const raw = fs.readFileSync(configPath, "utf8");
    return JSON.parse(raw) as MirrorConfig;
  } catch {
    return null;
  }
}

export function saveConfig(dir: string, config: MirrorConfig): void {
  const configPath = path.join(dir, CONFIG_FILENAME);
  fs.writeFileSync(configPath, JSON.stringify(config, null, 2), "utf8");
}

export interface InitOptions {
  penUrl?: string;
  penId?: string;
  htmlFile?: string;
  cssFile?: string;
  jsFile?: string;
}

export function initConfig(dir: string, options: InitOptions = {}): MirrorConfig {
  const existing = loadConfig(dir);

  const config: MirrorConfig = {
    ...existing,
    penUrl: options.penUrl ?? existing?.penUrl,
    penId: options.penId ?? existing?.penId,
    mapping: {
      html: options.htmlFile ?? existing?.mapping?.html ?? "index.html",
      css: options.cssFile ?? existing?.mapping?.css ?? "style.css",
      js: options.jsFile ?? existing?.mapping?.js ?? "script.js",
    },
    preprocessors: existing?.preprocessors ?? {
      html: "none",
      css: "none",
      js: "none",
    },
    externalResources: existing?.externalResources ?? {},
    autoRun: existing?.autoRun ?? true,
    syncDirection: existing?.syncDirection ?? "push",
    ignore: existing?.ignore ?? ["node_modules", ".git", "dist"],
  };

  saveConfig(dir, config);
  return config;
}

export function computeContentHash(content: string): string {
  return crypto.createHash("sha256").update(content, "utf8").digest("hex").slice(0, 16);
}
