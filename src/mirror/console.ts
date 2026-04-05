import { execute } from "../bridge.js";

export interface ConsoleEntry {
  level: string;
  message: string;
  timestamp?: string;
}

export interface ConsoleOutput {
  entries: ConsoleEntry[];
  raw: string;
}

export async function getConsoleOutput(): Promise<ConsoleOutput> {
  let result: unknown;
  try {
    result = await execute("console_output", {});
  } catch {
    return { entries: [], raw: "(console_output unavailable)" };
  }

  if (!result || typeof result !== "object") {
    return { entries: [], raw: String(result ?? "") };
  }

  const r = result as Record<string, unknown>;

  // Handle structured entries array
  if (Array.isArray(r.entries)) {
    const entries = r.entries as ConsoleEntry[];
    const raw = entries
      .map((e) => `[${e.level?.toUpperCase() ?? "LOG"}] ${e.message}`)
      .join("\n");
    return { entries, raw };
  }

  // Handle plain text output
  if (typeof r.output === "string") {
    return { entries: [], raw: r.output };
  }
  if (typeof r.logs === "string") {
    return { entries: [], raw: r.logs };
  }

  return { entries: [], raw: JSON.stringify(result) };
}

export function formatConsoleOutput(output: ConsoleOutput): string {
  if (!output.raw && output.entries.length === 0) return "";
  return `\n--- Console Output ---\n${output.raw}\n--- End Console ---`;
}
