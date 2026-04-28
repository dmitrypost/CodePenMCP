import fs from "fs";
import path from "path";
import { type MirrorConfig, saveConfig } from "./config.js";
import { mapLocalFiles } from "./mapper.js";
import { concatenateFiles, isArrayMapping } from "./concatenator.js";
import { execute } from "../bridge.js";

type Panel = "html" | "css" | "js";

type WatcherState = {
  watchers: fs.FSWatcher[];
  debounceTimer: ReturnType<typeof setTimeout> | null;
  pendingPanels: Set<Panel>;
  stopped: boolean;
  config: MirrorConfig;
};

const activeWatchers = new Map<string, WatcherState>();

function normalizeBasename(name: string): string {
  return path.basename(name).toLowerCase();
}

export function startWatching(
  dir: string,
  config: MirrorConfig,
  onSync?: (result: { changed: Panel[]; error?: string }) => void,
): () => void {
  // Stop any existing watcher for this dir first
  stopWatching(dir);

  const state: WatcherState = {
    watchers: [],
    debounceTimer: null,
    pendingPanels: new Set(),
    stopped: false,
    config,
  };

  activeWatchers.set(dir, state);

  // Build (parentDir → basename → panel) so we can watch each parent
  // directory once and dispatch by filename. Per-file fs.watch is unreliable
  // on Windows because atomic saves (write-temp + rename) invalidate the
  // file-level handle silently.
  const dirsToWatch = new Map<string, Map<string, Panel>>();

  for (const panel of ["html", "css", "js"] as const) {
    const mapping = config.mapping[panel];
    if (!mapping) continue;

    const filenames = isArrayMapping(mapping) ? mapping : [mapping];

    for (const filename of filenames) {
      const filePath = path.resolve(dir, filename);
      const parent = path.dirname(filePath);
      const base = normalizeBasename(filePath);

      let parentMap = dirsToWatch.get(parent);
      if (!parentMap) {
        parentMap = new Map();
        dirsToWatch.set(parent, parentMap);
      }
      parentMap.set(base, panel);
    }
  }

  for (const [parent, baseToPanel] of dirsToWatch) {
    try {
      const watcher = fs.watch(parent, { persistent: true }, (_eventType, filename) => {
        if (state.stopped || !filename) return;
        const base = normalizeBasename(filename.toString());
        const panel = baseToPanel.get(base);
        if (!panel) return;
        state.pendingPanels.add(panel);
        scheduleFlush(dir, state, onSync);
      });

      watcher.on("error", (err) => {
        console.error(`[mirror] Watcher error on ${parent}: ${err.message}`);
      });

      state.watchers.push(watcher);
      const watched = [...baseToPanel.keys()].join(", ");
      console.error(`[mirror] Watching ${parent} for [${watched}]`);
    } catch (err) {
      console.error(
        `[mirror] Could not watch ${parent}: ${err instanceof Error ? err.message : String(err)}`,
      );
    }
  }

  return () => stopWatching(dir);
}

function scheduleFlush(
  dir: string,
  state: WatcherState,
  onSync?: (result: { changed: Panel[]; error?: string }) => void,
): void {
  if (state.debounceTimer) clearTimeout(state.debounceTimer);

  state.debounceTimer = setTimeout(() => {
    state.debounceTimer = null;
    void flush(dir, state, onSync);
  }, 400);
}

async function flush(
  dir: string,
  state: WatcherState,
  onSync?: (result: { changed: Panel[]; error?: string }) => void,
): Promise<void> {
  if (state.stopped || state.pendingPanels.size === 0) return;

  const changed = [...state.pendingPanels] as Panel[];
  state.pendingPanels.clear();

  try {
    const files = mapLocalFiles(dir, state.config);
    const args: Record<string, string> = {};
    const hashes: Record<string, string> = { ...state.config.lastSync?.hashes };

    for (const panel of changed) {
      const mapping = state.config.mapping[panel];
      if (!mapping) continue;

      if (isArrayMapping(mapping)) {
        const mf = concatenateFiles(dir, mapping);
        args[panel] = mf.content;
        hashes[panel] = mf.hash;
      } else {
        const mapped = files[panel];
        if (mapped) {
          args[panel] = mapped.content;
          hashes[panel] = mapped.hash;
        }
      }
    }

    if (Object.keys(args).length === 0) return;

    console.error(`[mirror] Pushing changes: ${changed.join(", ")}`);
    await execute("update_pen", args);

    if (state.config.autoRun) {
      await execute("run_preview");
    }

    state.config.lastSync = {
      timestamp: new Date().toISOString(),
      hashes,
    };
    saveConfig(dir, state.config);

    console.error(`[mirror] Synced: ${changed.join(", ")}`);
    onSync?.({ changed });
  } catch (err) {
    const error = err instanceof Error ? err.message : String(err);
    console.error(`[mirror] Push failed: ${error}`);
    onSync?.({ changed, error });
  }
}

export function stopWatching(dir: string): void {
  const state = activeWatchers.get(dir);
  if (!state) return;

  state.stopped = true;
  if (state.debounceTimer) {
    clearTimeout(state.debounceTimer);
    state.debounceTimer = null;
  }
  for (const w of state.watchers) {
    try { w.close(); } catch { /* ignore */ }
  }
  activeWatchers.delete(dir);
  console.error(`[mirror] Stopped watching ${dir}`);
}

export function isWatching(dir: string): boolean {
  return activeWatchers.has(dir);
}
