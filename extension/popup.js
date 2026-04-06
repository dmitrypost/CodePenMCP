// ─── CodePen MCP Popup ──────────────────────────────────────────────────────

const toggleSwitch = document.getElementById("toggleSwitch");
const toggleLabel = document.getElementById("toggleLabel");
const statusDot = document.getElementById("statusDot");
const connInfo = document.getElementById("connInfo");
const logContainer = document.getElementById("logContainer");
const clearLogBtn = document.getElementById("clearLog");

let currentStatus = {
  enabled: false,
  connected: false,
  hubUrl: "",
  waitingForServer: false,
};
let statusPollId = null;

// ─── UI Updates ─────────────────────────────────────────────────────────────

function updateUI(status) {
  currentStatus = {
    ...currentStatus,
    ...status,
  };

  toggleSwitch.checked = currentStatus.enabled;
  toggleLabel.textContent = currentStatus.enabled ? "On" : "Off";
  toggleLabel.className = "toggle-label" + (currentStatus.enabled ? " on" : "");

  statusDot.className = "status-dot" + (currentStatus.connected ? " connected" : currentStatus.enabled ? " connecting" : "");

  connInfo.textContent = currentStatus.connected
    ? `Connected to ${currentStatus.hubUrl}`
    : currentStatus.waitingForServer
      ? "Waiting for local MCP server..."
    : currentStatus.enabled
      ? "Connecting..."
      : "Disconnected";

  syncStatusPolling();
}

function requestStatus() {
  chrome.runtime.sendMessage({ type: "get-status" }, (response) => {
    if (chrome.runtime.lastError || !response) return;
    updateUI(response);
    if (response.log) renderLog(response.log);
  });
}

function syncStatusPolling() {
  const shouldPoll = currentStatus.enabled && !currentStatus.connected;

  if (shouldPoll && !statusPollId) {
    statusPollId = setInterval(() => {
      requestStatus();
    }, 250);
  }

  if (!shouldPoll && statusPollId) {
    clearInterval(statusPollId);
    statusPollId = null;
  }
}

function renderLog(entries) {
  if (!entries || entries.length === 0) {
    logContainer.innerHTML = '<div class="log-empty">No events yet</div>';
    return;
  }

  logContainer.innerHTML = entries
    .slice()
    .reverse()
    .map((e) => {
      const t = formatTimestamp(e.time);
      const msg = e.message.length > 200 ? e.message.slice(0, 200) + "..." : e.message;
      return `<div class="log-entry ${e.level}"><span class="time">${t}</span>${escapeHtml(msg)}</div>`;
    })
    .join("");
}

function appendLogEntry(entry) {
  // Remove "no events" placeholder
  const empty = logContainer.querySelector(".log-empty");
  if (empty) empty.remove();

  const t = formatTimestamp(entry.time);
  const msg = entry.message.length > 200 ? entry.message.slice(0, 200) + "..." : entry.message;
  const div = document.createElement("div");
  div.className = `log-entry ${entry.level}`;
  div.innerHTML = `<span class="time">${t}</span>${escapeHtml(msg)}`;
  logContainer.prepend(div);

  // Cap displayed entries
  while (logContainer.children.length > 100) {
    logContainer.lastElementChild.remove();
  }
}

function formatTimestamp(value) {
  if (!value) return "";

  const date = new Date(value);
  if (Number.isNaN(date.getTime())) {
    return value;
  }

  return date.toLocaleTimeString([], {
    hour12: false,
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    fractionalSecondDigits: 3,
  });
}

function escapeHtml(str) {
  return str.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}

// ─── Events ─────────────────────────────────────────────────────────────────

toggleSwitch.addEventListener("change", () => {
  const previousEnabled = currentStatus.enabled;
  const nextEnabled = toggleSwitch.checked;

  updateUI({ enabled: nextEnabled });

  chrome.runtime.sendMessage({ type: "set-enabled", enabled: nextEnabled }, (status) => {
    if (chrome.runtime.lastError) {
      updateUI({ enabled: previousEnabled });
      return;
    }

    if (status) updateUI(status);
  });
});

clearLogBtn.addEventListener("click", () => {
  chrome.runtime.sendMessage({ type: "clear-log" }, () => {
    logContainer.innerHTML = '<div class="log-empty">No events yet</div>';
  });
});

// Listen for live log entries from background
chrome.runtime.onMessage.addListener((msg) => {
  if (msg.type === "log-entry") {
    appendLogEntry(msg.entry);
  }
  if (msg.type === "status") {
    updateUI(msg);
  }
});

chrome.storage.onChanged.addListener((changes, areaName) => {
  if (areaName !== "local") return;

  if (changes.enabled) {
    updateUI({ enabled: Boolean(changes.enabled.newValue) });
  }

  if (changes.log) {
    renderLog(changes.log.newValue || []);
  }
});

// ─── Init ───────────────────────────────────────────────────────────────────

chrome.storage.local.get(["enabled", "log"], (stored) => {
  if (chrome.runtime.lastError) return;

  updateUI({ enabled: stored.enabled ?? false });
  renderLog(stored.log || []);
});

requestStatus();
