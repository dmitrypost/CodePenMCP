// ─── CodePen MCP Service Worker ─────────────────────────────────────────────
// Bridges the Node.js MCP server (via SignalR) with the content script
// running on CodePen tabs. Manages connection state and event log.
//
// MV3 service workers get killed after ~30s idle. We use chrome.alarms
// to keep alive while enabled, and persist all state to chrome.storage.

importScripts("lib/signalr.min.js");

const HUB_URL = "http://127.0.0.1:3456/codepen-hub";
const MAX_LOG = 200;
const KEEPALIVE_ALARM = "keepalive";
const KEEPALIVE_INTERVAL = 0.4; // minutes (~24s, under the 30s kill threshold)
const BUILD_METADATA_URL = chrome.runtime.getURL("build.json");
const FAST_RETRY_DELAY_MS = 750;
const RECONNECT_DELAYS_MS = [0, 250, 1000, 2000, 5000];
const SERVER_WAIT_REASON = "waiting-for-server";

let connection = null;
let enabled = false;
let log = [];
let stateLoaded = false;
let lifecycleOp = Promise.resolve();
let lastReadyTabId = null;
let selectedTabId = null;
let loadedBuildId = null;
let reconnectTimer = null;
let connectAttemptStartedAt = null;
let lastConnectedAt = null;
let lastConnectDurationMs = null;
let lastDisconnectedAt = null;
let lastConnectionError = null;
let reconnectReason = null;

// ─── Logging ────────────────────────────────────────────────────────────────

function addLog(level, message) {
  const entry = {
    time: new Date().toISOString(),
    level,
    message,
  };
  log.push(entry);
  if (log.length > MAX_LOG) log.shift();

  // Persist log to storage
  chrome.storage.local.set({ log });

  // Notify popup if open
  chrome.runtime.sendMessage({ type: "log-entry", entry }).catch(() => {});
}

function getConnectionMetrics() {
  return {
    connectAttemptStartedAt,
    lastConnectedAt,
    lastConnectDurationMs,
    lastDisconnectedAt,
    lastConnectionError,
    reconnectReason,
    reconnectScheduled: Boolean(reconnectTimer),
  };
}

// ─── State persistence ──────────────────────────────────────────────────────

async function loadState() {
  if (stateLoaded) return;
  const data = await chrome.storage.local.get(["enabled", "log", "selectedTabId"]);
  enabled = data.enabled ?? false;
  log = data.log ?? [];
  selectedTabId = data.selectedTabId ?? null;
  loadedBuildId = await readBuildId();
  stateLoaded = true;

  if (enabled) {
    startKeepAlive();
    void connect();
  }
}

function clearReconnectTimer() {
  if (reconnectTimer) {
    clearTimeout(reconnectTimer);
    reconnectTimer = null;
  }

  reconnectReason = null;
}

function scheduleReconnect(delayMs = FAST_RETRY_DELAY_MS, reason = "retry") {
  if (!enabled || reconnectTimer || isConnectionActive(connection)) {
    return;
  }

  reconnectReason = reason;

  reconnectTimer = setTimeout(() => {
    reconnectTimer = null;
    reconnectReason = null;
    addLog("info", `Retrying connection after ${delayMs}ms`);
    void connect();
  }, delayMs);
}

function isServerUnavailableError(err) {
  const message = String(err?.message || err || "").toLowerCase();
  return message.includes("failed to fetch")
    || message.includes("fetch failed")
    || message.includes("connection refused")
    || message.includes("err_connection_refused")
    || message.includes("status code '0'")
    || message.includes("status code 0")
    || message.includes("networkerror");
}

async function saveEnabled() {
  await chrome.storage.local.set({ enabled });
}

async function saveSelectedTabId() {
  await chrome.storage.local.set({ selectedTabId });
}

async function readBuildId() {
  try {
    const response = await fetch(`${BUILD_METADATA_URL}?t=${Date.now()}`, {
      cache: "no-store",
    });
    if (!response.ok) return null;

    const data = await response.json();
    return typeof data.buildId === "string" ? data.buildId : null;
  } catch {
    return null;
  }
}

async function maybeReloadUpdatedExtension() {
  const currentBuildId = await readBuildId();
  if (!currentBuildId) return false;

  if (!loadedBuildId) {
    loadedBuildId = currentBuildId;
    return false;
  }

  if (currentBuildId !== loadedBuildId) {
    addLog("info", `Detected updated extension build ${currentBuildId}. Reloading extension...`);
    chrome.runtime.reload();
    return true;
  }

  return false;
}

async function setEnabled(nextEnabled) {
  const normalizedEnabled = Boolean(nextEnabled);

  if (enabled === normalizedEnabled) {
    broadcastStatus();
    return getStatus();
  }

  enabled = normalizedEnabled;
  await saveEnabled();

  if (enabled) {
    startKeepAlive();
    broadcastStatus();
    void connect();
  } else {
    clearReconnectTimer();
    stopKeepAlive();
    await disconnect();
    return getStatus();
  }

  return getStatus();
}

// ─── Keep-alive alarm ───────────────────────────────────────────────────────

function startKeepAlive() {
  chrome.alarms.create(KEEPALIVE_ALARM, { periodInMinutes: KEEPALIVE_INTERVAL });
}

function stopKeepAlive() {
  chrome.alarms.clear(KEEPALIVE_ALARM);
}

chrome.alarms.onAlarm.addListener((alarm) => {
  if (alarm.name === KEEPALIVE_ALARM) {
    void maybeReloadUpdatedExtension().then((reloaded) => {
      if (reloaded) return;

      // Worker woke up — make sure we're still connected if enabled
      if (enabled && (!connection || connection.state !== signalR.HubConnectionState.Connected)) {
        void connect();
      }
    });

  }
});

// ─── SignalR connection ─────────────────────────────────────────────────────

function buildConnection() {
  return new signalR.HubConnectionBuilder()
    .withUrl(HUB_URL, {
      transport: signalR.HttpTransportType.LongPolling,
    })
    .withAutomaticReconnect(RECONNECT_DELAYS_MS)
    .configureLogging(signalR.LogLevel.Warning)
    .build();
}

function isConnectionActive(currentConnection) {
  return currentConnection && [
    signalR.HubConnectionState.Connecting,
    signalR.HubConnectionState.Connected,
    signalR.HubConnectionState.Reconnecting,
  ].includes(currentConnection.state);
}

function runLifecycleStep(step) {
  lifecycleOp = lifecycleOp
    .catch(() => {})
    .then(step);

  return lifecycleOp;
}

async function connect() {
  return runLifecycleStep(async () => {
    if (!enabled) return;
    if (isConnectionActive(connection)) return;
    clearReconnectTimer();

    // Tear down stale connection object
    if (connection && connection.state === signalR.HubConnectionState.Disconnected) {
      connection = null;
    }

    addLog("info", `Connecting to ${HUB_URL}...`);
    connectAttemptStartedAt = new Date().toISOString();
    lastConnectionError = null;

    const currentConnection = buildConnection();
    connection = currentConnection;

    currentConnection.on("ExecuteCommand", async (id, command, argsJson) => {
      let args = {};
      try { args = JSON.parse(argsJson); } catch {}

      addLog("cmd", `← ${command}(${argsJson.slice(0, 120)})`);

      const result = await sendToContent(command, args);

      addLog("info", `→ ${command}: ${JSON.stringify(result).slice(0, 120)}`);

      try {
        await currentConnection.invoke("CommandResult", id, JSON.stringify(result));
      } catch (err) {
        addLog("error", `Failed to send result: ${err.message}`);
      }
    });

    currentConnection.onreconnecting(() => {
      addLog("warn", "Reconnecting to MCP server...");
      broadcastStatus();
    });

    currentConnection.onreconnected(() => {
      lastConnectedAt = new Date().toISOString();
      if (connectAttemptStartedAt) {
        lastConnectDurationMs = Date.now() - Date.parse(connectAttemptStartedAt);
      }
      addLog("info", `Reconnected to MCP server in ${lastConnectDurationMs ?? 0}ms`);
      broadcastStatus();
    });

    currentConnection.onclose(() => {
      lastDisconnectedAt = new Date().toISOString();
      addLog("warn", "Disconnected from MCP server");
      if (connection === currentConnection) {
        connection = null;
      }
      broadcastStatus();
      scheduleReconnect();
    });

    try {
      await currentConnection.start();

      if (connection !== currentConnection) {
        await currentConnection.stop();
        return;
      }

      lastConnectedAt = new Date().toISOString();
      lastConnectDurationMs = connectAttemptStartedAt
        ? Date.now() - Date.parse(connectAttemptStartedAt)
        : null;
      reconnectReason = null;
      addLog("info", `Connected to MCP server in ${lastConnectDurationMs ?? 0}ms`);
      broadcastStatus();
    } catch (err) {
      lastConnectionError = err.message;
      const elapsed = connectAttemptStartedAt
        ? Date.now() - Date.parse(connectAttemptStartedAt)
        : null;
      addLog("error", `Connection failed${elapsed !== null ? ` after ${elapsed}ms` : ""}: ${err.message}`);
      if (connection === currentConnection) {
        connection = null;
      }

      if (isServerUnavailableError(err)) {
        reconnectReason = SERVER_WAIT_REASON;
        addLog("warn", "MCP server is unavailable. Waiting for the next keep-alive retry.");
        broadcastStatus();
        return;
      }

      broadcastStatus();
      scheduleReconnect();
    }
  });
}

async function disconnect() {
  return runLifecycleStep(async () => {
    clearReconnectTimer();
    const currentConnection = connection;

    if (currentConnection) {
      connection = null;
      try { await currentConnection.stop(); } catch {}
    }

    addLog("info", "Disconnected");
    broadcastStatus();
  });
}

// ─── Content script communication ───────────────────────────────────────────

function isCodePenUrl(url) {
  if (!url) return false;

  try {
    const parsed = new URL(url);
    return ["codepen.io", "cdpn.io"].includes(parsed.hostname)
      || parsed.hostname.endsWith(".codepen.io")
      || parsed.hostname.endsWith(".cdpn.io");
  } catch {
    return false;
  }
}

function isPreferredCodePenPath(url) {
  return Boolean(url) && /\/(pen\/|editor\/pen|full\/|debug\/)/.test(url);
}

function isEditorCodePenPath(url) {
  return isPreferredCodePenPath(url);
}

function hasReadablePenContent(result) {
  return Boolean(result) && [result.html, result.css, result.js].some((value) => typeof value === "string" && value.length > 0);
}

function toTabSummary(tab) {
  return {
    id: tab.id,
    windowId: tab.windowId,
    title: tab.title || "",
    url: tab.url || "",
    active: Boolean(tab.active),
    selected: tab.id === selectedTabId,
    ready: tab.id === lastReadyTabId,
  };
}

async function listCodePenTabs() {
  const allTabs = await chrome.tabs.query({});
  const allCodePenTabs = allTabs.filter((tab) => isCodePenUrl(tab.url));
  const candidates = [];
  const seen = new Set();

  const pushCandidate = (tab) => {
    if (!tab?.id || seen.has(tab.id)) return;
    seen.add(tab.id);
    candidates.push(tab);
  };

  if (selectedTabId) {
    try {
      const selectedTab = await chrome.tabs.get(selectedTabId);
      if (isCodePenUrl(selectedTab.url)) {
        pushCandidate(selectedTab);
      }
    } catch {
      selectedTabId = null;
      void saveSelectedTabId();
    }
  }

  if (lastReadyTabId) {
    try {
      const readyTab = await chrome.tabs.get(lastReadyTabId);
      if (isCodePenUrl(readyTab.url)) {
        pushCandidate(readyTab);
      }
    } catch {
      lastReadyTabId = null;
    }
  }

  const activeTabs = await chrome.tabs.query({ active: true, currentWindow: true });
  for (const tab of activeTabs) {
    if (isCodePenUrl(tab.url)) {
      pushCandidate(tab);
    }
  }

  for (const tab of allCodePenTabs) {
    if (isEditorCodePenPath(tab.url)) {
      pushCandidate(tab);
    }
  }

  for (const tab of allCodePenTabs) {
    if (isPreferredCodePenPath(tab.url)) {
      pushCandidate(tab);
    }
  }

  for (const tab of allCodePenTabs) {
    pushCandidate(tab);
  }

  return candidates;
}

async function listCodePenTabSummaries() {
  const tabs = await chrome.tabs.query({});
  return tabs
    .filter((tab) => isCodePenUrl(tab.url))
    .map(toTabSummary);
}

async function selectCodePenTab(tabId, activate = true) {
  const tab = await chrome.tabs.get(tabId);
  if (!isCodePenUrl(tab.url)) {
    throw new Error(`Tab ${tabId} is not a CodePen tab.`);
  }

  selectedTabId = tabId;
  await saveSelectedTabId();

  if (activate) {
    await chrome.tabs.update(tabId, { active: true });
    if (typeof tab.windowId === "number") {
      await chrome.windows.update(tab.windowId, { focused: true }).catch(() => {});
    }
  }

  return {
    selectedTabId,
    tab: toTabSummary(await chrome.tabs.get(tabId)),
  };
}

async function sendMessageToTab(tabId, command, args) {
  return chrome.tabs.sendMessage(tabId, {
    type: "mcp-command",
    command,
    args,
  });
}

async function injectContentScript(tabId) {
  await chrome.scripting.executeScript({
    target: { tabId },
    files: ["content.js"],
  });
}

// CodePen's <cp-codemirror-editor> exposes the CM6 EditorView as a JS object
// expando (.editorView / .editorView.view). Those are page-world properties,
// invisible from the content script's isolated world. Run reads/writes in
// MAIN world so we can reach them.

const PAGE_PANEL_TO_FILE = { html: "index.html", css: "style.css", js: "script.js" };

function pageReadDocs(panelToFile) {
  function getCmView(host) {
    const candidates = [host && host.editorView && host.editorView.view, host && host.editorView, host && host.cmView, host && host.cm];
    for (const v of candidates) {
      if (v && v.state && v.state.doc && typeof v.state.doc.toString === "function") return v;
    }
    return null;
  }
  function findHostByFile(file) {
    const target = String(file).toLowerCase();
    const hosts = document.querySelectorAll("cp-codemirror-editor");
    for (const el of hosts) {
      const id = (el.getAttribute("data-test-id") || "").toLowerCase();
      if (id === "codemirror-instance-" + target) return el;
    }
    for (const el of hosts) {
      const id = (el.getAttribute("data-test-id") || "").toLowerCase();
      if (id.endsWith("/" + target) || id.endsWith(target)) return el;
    }
    return null;
  }
  function readFile(file) {
    const host = findHostByFile(file);
    if (!host) return null;
    const view = getCmView(host);
    return view ? view.state.doc.toString() : null;
  }
  // Classic (CodeMirror 5) editor: window.CP.editors[panel].editor is the CM5 instance.
  function readClassic(panel) {
    const e = window.CP && window.CP.editors && window.CP.editors[panel];
    const cm = e && e.editor;
    return cm && typeof cm.getValue === "function" ? cm.getValue() : null;
  }
  function readPanel(panel) {
    const v = readFile(panelToFile[panel]);
    return v !== null ? v : readClassic(panel);
  }
  return {
    html: readPanel("html"),
    css: readPanel("css"),
    js: readPanel("js"),
  };
}

function pageWriteDocs(payload) {
  const panelToFile = payload.panelToFile;
  function getCmView(host) {
    const candidates = [host && host.editorView && host.editorView.view, host && host.editorView, host && host.cmView, host && host.cm];
    for (const v of candidates) {
      if (v && v.state && v.state.doc && typeof v.state.doc.toString === "function") return v;
    }
    return null;
  }
  function findHostByFile(file) {
    const target = String(file).toLowerCase();
    const hosts = document.querySelectorAll("cp-codemirror-editor");
    for (const el of hosts) {
      const id = (el.getAttribute("data-test-id") || "").toLowerCase();
      if (id === "codemirror-instance-" + target) return el;
    }
    for (const el of hosts) {
      const id = (el.getAttribute("data-test-id") || "").toLowerCase();
      if (id.endsWith("/" + target) || id.endsWith(target)) return el;
    }
    return null;
  }
  function writeFile(file, content) {
    const host = findHostByFile(file);
    if (!host) return false;
    const view = getCmView(host);
    if (!view || typeof view.dispatch !== "function") return false;
    view.dispatch({ changes: { from: 0, to: view.state.doc.length, insert: String(content) } });
    return true;
  }
  // Classic (CodeMirror 5) editor: window.CP.editors[panel].editor is the CM5 instance.
  function writeClassic(panel, content) {
    const e = window.CP && window.CP.editors && window.CP.editors[panel];
    const cm = e && e.editor;
    if (!cm || typeof cm.setValue !== "function") return false;
    cm.setValue(String(content));
    return true;
  }
  function writePanel(panel, content) {
    return writeFile(panelToFile[panel], content) || writeClassic(panel, content);
  }
  const changed = [];
  for (const panel of ["html", "css", "js"]) {
    if (typeof payload[panel] === "string" && writePanel(panel, payload[panel])) changed.push(panel);
  }
  return { changed };
}

// Single-file read/write by project file name (modern Project Pen editor).
function pageReadFile(file) {
  const target = String(file).toLowerCase();
  const hosts = Array.from(document.querySelectorAll("cp-codemirror-editor"));
  const host =
    hosts.find((el) => (el.getAttribute("data-test-id") || "").toLowerCase() === "codemirror-instance-" + target) ||
    hosts.find((el) => (el.getAttribute("data-test-id") || "").toLowerCase().endsWith("/" + target));
  if (!host) return { found: false };
  for (const v of [host.editorView && host.editorView.view, host.editorView, host.cmView, host.cm]) {
    if (v && v.state && v.state.doc && typeof v.state.doc.toString === "function") {
      return { found: true, content: v.state.doc.toString() };
    }
  }
  return { found: false };
}

function pageWriteFile(payload) {
  const target = String(payload.file).toLowerCase();
  const hosts = Array.from(document.querySelectorAll("cp-codemirror-editor"));
  const host =
    hosts.find((el) => (el.getAttribute("data-test-id") || "").toLowerCase() === "codemirror-instance-" + target) ||
    hosts.find((el) => (el.getAttribute("data-test-id") || "").toLowerCase().endsWith("/" + target));
  if (!host) return { written: false };
  for (const v of [host.editorView && host.editorView.view, host.editorView, host.cmView, host.cm]) {
    if (v && v.state && v.state.doc && typeof v.dispatch === "function") {
      v.dispatch({ changes: { from: 0, to: v.state.doc.length, insert: String(payload.content) } });
      // CodeMirror normalizes \r\n to \n, so compare with line endings normalized.
      return { written: v.state.doc.toString() === String(payload.content).replace(/\r\n/g, "\n") };
    }
  }
  return { written: false };
}

async function readFileViaPageWorld(tabId, file) {
  const [entry] = await chrome.scripting.executeScript({ target: { tabId }, world: "MAIN", func: pageReadFile, args: [file] });
  return entry?.result || { found: false };
}

async function writeFileViaPageWorld(tabId, file, content) {
  const [entry] = await chrome.scripting.executeScript({ target: { tabId }, world: "MAIN", func: pageWriteFile, args: [{ file, content }] });
  return entry?.result || { written: false };
}

async function readPanelDocsViaPageWorld(tabId) {
  const [entry] = await chrome.scripting.executeScript({
    target: { tabId },
    world: "MAIN",
    func: pageReadDocs,
    args: [PAGE_PANEL_TO_FILE],
  });
  return entry?.result || { html: null, css: null, js: null };
}

async function writePanelDocsViaPageWorld(tabId, args) {
  const [entry] = await chrome.scripting.executeScript({
    target: { tabId },
    world: "MAIN",
    func: pageWriteDocs,
    args: [{ panelToFile: PAGE_PANEL_TO_FILE, html: args?.html, css: args?.css, js: args?.js }],
  });
  return entry?.result || { changed: [] };
}

function isMissingReceiverError(err) {
  return String(err?.message || err).includes("Receiving end does not exist");
}

async function getScreenshotDataUrl(blob) {
  return await new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(reader.error || new Error("Failed to read screenshot blob."));
    reader.onloadend = () => resolve(reader.result);
    reader.readAsDataURL(blob);
  });
}

async function requestPreviewBounds(tabId) {
  try {
    return await sendMessageToTab(tabId, "screenshot", { area: "preview" });
  } catch (err) {
    if (!isMissingReceiverError(err)) {
      throw err;
    }

    await injectContentScript(tabId);
    return await sendMessageToTab(tabId, "screenshot", { area: "preview" });
  }
}

async function cropScreenshotToBounds(dataUrl, bounds) {
  const response = await fetch(dataUrl);
  const blob = await response.blob();
  const bitmap = await createImageBitmap(blob);

  const viewportWidth = Number(bounds.viewportWidth) || bitmap.width;
  const viewportHeight = Number(bounds.viewportHeight) || bitmap.height;
  const scaleX = bitmap.width / viewportWidth;
  const scaleY = bitmap.height / viewportHeight;

  const sourceX = Math.max(0, Math.round(Number(bounds.x || 0) * scaleX));
  const sourceY = Math.max(0, Math.round(Number(bounds.y || 0) * scaleY));
  const sourceWidth = Math.max(1, Math.round(Number(bounds.width || 0) * scaleX));
  const sourceHeight = Math.max(1, Math.round(Number(bounds.height || 0) * scaleY));

  const cropWidth = Math.max(1, Math.min(sourceWidth, bitmap.width - sourceX));
  const cropHeight = Math.max(1, Math.min(sourceHeight, bitmap.height - sourceY));

  const canvas = new OffscreenCanvas(cropWidth, cropHeight);
  const context = canvas.getContext("2d");
  if (!context) {
    throw new Error("Unable to create screenshot canvas context.");
  }

  context.drawImage(
    bitmap,
    sourceX,
    sourceY,
    cropWidth,
    cropHeight,
    0,
    0,
    cropWidth,
    cropHeight,
  );

  const croppedBlob = await canvas.convertToBlob({ type: "image/png" });
  return await getScreenshotDataUrl(croppedBlob);
}

async function resolveScreenshotTab() {
  const tabs = await listCodePenTabs();
  const screenshotTab = tabs.find((candidate) => candidate?.id && isCodePenUrl(candidate.url));

  if (!screenshotTab?.id || typeof screenshotTab.windowId !== "number") {
    return null;
  }

  await selectCodePenTab(screenshotTab.id, true);
  return await chrome.tabs.get(screenshotTab.id);
}

async function sendToContent(command, args) {
  if (command === "list_tabs") {
    return { tabs: await listCodePenTabSummaries() };
  }

  if (command === "switch_tab") {
    return selectCodePenTab(args.tabId, args.activate !== false);
  }

  if (command === "get_log") {
    return {
      status: getStatus(),
      metrics: getConnectionMetrics(),
      log,
    };
  }

  const tabs = await listCodePenTabs();
  if (tabs.length === 0) {
    return { error: "No CodePen tab found. Open codepen.io/editor/pen in a tab." };
  }

  const tab = tabs[0];

  if (command === "navigate") {
    try {
      await chrome.tabs.update(tab.id, { url: args.url });
      await new Promise((r) => setTimeout(r, 3000));
      return { navigated: args.url };
    } catch (err) {
      return { error: `Navigation failed: ${err.message}` };
    }
  }

  if (command === "screenshot") {
    try {
      const screenshotTab = await resolveScreenshotTab();
      if (!screenshotTab?.id || typeof screenshotTab.windowId !== "number") {
        return { error: "Screenshot requires a selected or available CodePen tab." };
      }

      await new Promise((resolve) => setTimeout(resolve, 150));

      const dataUrl = await chrome.tabs.captureVisibleTab(screenshotTab.windowId, {
        format: "png",
      });

      if (args.area === "preview") {
        const bounds = await requestPreviewBounds(screenshotTab.id);
        if (bounds?.error) {
          return { error: `Preview screenshot failed: ${bounds.error}` };
        }

        const previewDataUrl = await cropScreenshotToBounds(dataUrl, bounds);
        return { image: previewDataUrl, tabId: screenshotTab.id, area: "preview" };
      }

      return { image: dataUrl, tabId: screenshotTab.id, area: "tab" };
    } catch (err) {
      return { error: `Screenshot failed: ${err.message}` };
    }
  }

  const errors = [];

  async function augmentResponse(tabId, response) {
    if (command === "read_pen") {
      try {
        const docs = await readPanelDocsViaPageWorld(tabId);
        return {
          ...response,
          html: typeof docs.html === "string" ? docs.html : (response?.html ?? ""),
          css: typeof docs.css === "string" ? docs.css : (response?.css ?? ""),
          js: typeof docs.js === "string" ? docs.js : (response?.js ?? ""),
        };
      } catch (err) {
        addLog("warn", `read_pen page-world doc fetch failed: ${err.message}`);
        return response;
      }
    }
    if (command === "read_file" && args?.file) {
      try {
        const doc = await readFileViaPageWorld(tabId, response?.file || args.file);
        if (doc.found) return { ...response, error: undefined, content: doc.content };
      } catch (err) {
        addLog("warn", `read_file page-world read failed: ${err.message}`);
      }
      return response;
    }
    if (command === "update_file" && args?.file && typeof args.content === "string") {
      try {
        const res = await writeFileViaPageWorld(tabId, response?.file || args.file, args.content);
        if (res.written) return { ...response, error: undefined, updated: true, file: response?.file || args.file };
        // The isolated-world path cannot see page-world editors; don't trust its "updated".
        if (response?.updated) {
          return { ...response, updated: false, error: `Could not verify write to ${args.file}: editor not reachable` };
        }
      } catch (err) {
        addLog("warn", `update_file page-world write failed: ${err.message}`);
      }
      return response;
    }
    if (command === "update_pen") {
      try {
        const result = await writePanelDocsViaPageWorld(tabId, args);
        return {
          ...response,
          changed: [...new Set([...(response?.changed ?? []), ...(result.changed ?? [])])],
        };
      } catch (err) {
        addLog("warn", `update_pen page-world write failed: ${err.message}`);
        return response;
      }
    }
    return response;
  }

  for (const candidate of tabs) {
    try {
      try {
        let response = await sendMessageToTab(candidate.id, command, args);
        response = await augmentResponse(candidate.id, response);
        if (command !== "read_pen" || hasReadablePenContent(response) || isEditorCodePenPath(candidate.url)) {
          lastReadyTabId = candidate.id;
          selectedTabId = candidate.id;
          void saveSelectedTabId();
          return response;
        }
      } catch (err) {
        if (!String(err?.message || err).includes("Receiving end does not exist")) {
          throw err;
        }
      }

      await injectContentScript(candidate.id);
      await new Promise((resolve) => setTimeout(resolve, 150));
      let response = await sendMessageToTab(candidate.id, command, args);
      response = await augmentResponse(candidate.id, response);
      if (command !== "read_pen" || hasReadablePenContent(response) || isEditorCodePenPath(candidate.url)) {
        lastReadyTabId = candidate.id;
        selectedTabId = candidate.id;
        void saveSelectedTabId();
        return response;
      }

      errors.push(`${candidate.url || "unknown tab"}: returned empty editor content`);
    } catch (err) {
      errors.push(`${candidate.url || "unknown tab"}: ${err.message}`);
    }
  }

  return {
    error: `Content script unavailable for all CodePen tabs. ${errors.join(" | ")}`,
  };
}

// ─── Status ─────────────────────────────────────────────────────────────────

function getStatus() {
  return {
    enabled,
    connected: connection !== null && connection.state === signalR.HubConnectionState.Connected,
    waitingForServer: enabled && !connection && reconnectReason === SERVER_WAIT_REASON,
    hubUrl: HUB_URL,
    selectedTabId,
    metrics: getConnectionMetrics(),
  };
}

function broadcastStatus() {
  chrome.runtime.sendMessage({ type: "status", ...getStatus() }).catch(() => {});
}

// ─── Message handler (from popup & content script) ──────────────────────────

chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  // Ensure state is loaded before handling any message
  const handle = async () => {
    await loadState();

    switch (msg.type) {
      case "get-status":
        return { ...getStatus(), log };

      case "toggle":
        return setEnabled(!enabled);

      case "set-enabled":
        return setEnabled(msg.enabled);

      case "clear-log":
        log = [];
        await chrome.storage.local.set({ log: [] });
        return { cleared: true };

      case "content-ready":
        if (sender.tab?.id && msg.editor) {
          lastReadyTabId = sender.tab.id;
          if (!selectedTabId) {
            selectedTabId = sender.tab.id;
            await saveSelectedTabId();
          }
        }
        addLog("info", `Content script ready: ${msg.url}`);
        return undefined;

      default:
        return undefined;
    }
  };

  handle().then(
    (result) => { if (result !== undefined) sendResponse(result); },
    (err) => { sendResponse({ error: err.message }); }
  );

  return true; // keep channel open for async response
});

// ─── Init ───────────────────────────────────────────────────────────────────

loadState();

async function reInjectContentScript() {
  const tabs = await chrome.tabs.query({ url: "*://codepen.io/*" });
  for (const tab of tabs) {
    chrome.scripting.executeScript({
      target: { tabId: tab.id },
      files: ["content.js"],
    }).catch(() => {});
  }
}

chrome.runtime.onStartup.addListener(() => {
  void loadState().then(() => {
    if (enabled) {
      startKeepAlive();
      void connect();
    }
  });
  void reInjectContentScript();
});

chrome.runtime.onInstalled.addListener(() => {
  void loadState().then(() => {
    if (enabled) {
      startKeepAlive();
      void connect();
    }
  });
  void reInjectContentScript();
});

chrome.tabs.onRemoved.addListener((tabId) => {
  if (tabId === lastReadyTabId) {
    lastReadyTabId = null;
  }

  if (tabId === selectedTabId) {
    selectedTabId = null;
    void saveSelectedTabId();
  }
});
