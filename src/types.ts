import { z } from "zod";

// ─── Editor Panel Types ──────────────────────────────────────────────────────

export type EditorPanel = "html" | "css" | "js";

// ─── Preprocessor Constants ──────────────────────────────────────────────────

export const HtmlPreProcessors = ["none", "slim", "haml", "markdown"] as const;
export const CssPreProcessors = ["none", "less", "scss", "sass", "stylus"] as const;
export const JsPreProcessors = ["none", "coffeescript", "babel", "livescript", "typescript"] as const;
export const Layouts = ["top", "left", "right"] as const;
export const CssStarters = ["normalize", "reset", "neither"] as const;
export const CssPrefixes = ["autoprefixer", "prefixfree", "neither"] as const;

// ─── Zod Schemas (reusable) ─────────────────────────────────────────────────

export const HtmlPreProcessorSchema = z.enum(HtmlPreProcessors);
export const CssPreProcessorSchema = z.enum(CssPreProcessors);
export const JsPreProcessorSchema = z.enum(JsPreProcessors);
export const LayoutSchema = z.enum(Layouts);
export const CssStarterSchema = z.enum(CssStarters);
export const CssPrefixSchema = z.enum(CssPrefixes);

// ─── Response Interfaces ────────────────────────────────────────────────────

export interface OEmbedResponse {
  type: string;
  version: string;
  title: string;
  author_name: string;
  author_url: string;
  provider_name: string;
  provider_url: string;
  height: number;
  width: number;
  thumbnail_url?: string;
  thumbnail_width?: number;
  thumbnail_height?: number;
  html: string;
}

export interface SearchResult {
  title: string;
  author: string;
  url: string;
  preview?: string;
}

export interface PrefillData {
  title?: string;
  description?: string;
  private?: boolean;
  tags?: string[];
  editors?: string;
  layout?: string;
  html?: string;
  css?: string;
  js?: string;
  html_pre_processor?: string;
  css_pre_processor?: string;
  js_pre_processor?: string;
  css_starter?: string;
  css_prefix?: string;
  css_external?: string;
  js_external?: string;
  head?: string;
  html_classes?: string;
}

// ─── MCP Content Helpers ────────────────────────────────────────────────────

export function textContent(text: string) {
  return { content: [{ type: "text" as const, text }] };
}

export function errorContent(text: string) {
  return { content: [{ type: "text" as const, text: `Error: ${text}` }], isError: true as const };
}
