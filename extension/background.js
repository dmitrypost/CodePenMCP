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

let connection = null;
let enabled = false;
let log = [];
let stateLoaded = false;
let lifecycleOp = Promise.resolve();
let lastReadyTabId = null;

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

// ─── State persistence ──────────────────────────────────────────────────────

async function loadState() {
  if (stateLoaded) return;
  const data = await chrome.storage.local.get(["enabled", "log"]);
  enabled = data.enabled ?? false;
  log = data.log ?? [];
  stateLoaded = true;

  if (enabled) {
    startKeepAlive();
    void connect();
  }
}

async function saveEnabled() {
  await chrome.storage.local.set({ enabled });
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
    // Worker woke up — make sure we're still connected if enabled
    if (enabled && (!connection || connection.state !== signalR.HubConnectionState.Connected)) {
      void connect();
    }
  }
});

// ─── SignalR connection ─────────────────────────────────────────────────────

function buildConnection() {
  return new signalR.HubConnectionBuilder()
    .withUrl(HUB_URL)
    .withAutomaticReconnect([0, 1000, 2000, 5000, 10000])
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

    // Tear down stale connection object
    if (connection && connection.state === signalR.HubConnectionState.Disconnected) {
      connection = null;
    }

    addLog("info", `Connecting to ${HUB_URL}...`);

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
      addLog("info", "Reconnected to MCP server");
      broadcastStatus();
    });

    currentConnection.onclose(() => {
      addLog("warn", "Disconnected from MCP server");
      if (connection === currentConnection) {
        connection = null;
      }
      broadcastStatus();
    });

    try {
      await currentConnection.start();

      if (connection !== currentConnection) {
        await currentConnection.stop();
        return;
      }

      addLog("info", "Connected to MCP server");
      broadcastStatus();
    } catch (err) {
      addLog("error", `Connection failed: ${err.message}`);
      if (connection === currentConnection) {
        connection = null;
      }
      broadcastStatus();
    }
  });
}

async function disconnect() {
  return runLifecycleStep(async () => {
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
  return Boolean(url) && /\/editor\/pen/.test(url);
}

function hasReadablePenContent(result) {
  return Boolean(result) && [result.html, result.css, result.js].some((value) => typeof value === "string" && value.length > 0);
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

async function sendToContent(command, args) {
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
      const dataUrl = await chrome.tabs.captureVisibleTab(tab.windowId, {
        format: "png",
      });
      return { image: dataUrl };
    } catch (err) {
      return { error: `Screenshot failed: ${err.message}` };
    }
  }

  const errors = [];

  for (const candidate of tabs) {
    try {
      try {
        const response = await sendMessageToTab(candidate.id, command, args);
        if (command !== "read_pen" || hasReadablePenContent(response) || isEditorCodePenPath(candidate.url)) {
          lastReadyTabId = candidate.id;
          return response;
        }
      } catch (err) {
        if (!String(err?.message || err).includes("Receiving end does not exist")) {
          throw err;
        }
      }

      await injectContentScript(candidate.id);
      await new Promise((resolve) => setTimeout(resolve, 150));
      const response = await sendMessageToTab(candidate.id, command, args);
      if (command !== "read_pen" || hasReadablePenContent(response) || isEditorCodePenPath(candidate.url)) {
        lastReadyTabId = candidate.id;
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
    hubUrl: HUB_URL,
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
