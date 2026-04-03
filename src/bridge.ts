/**
 * SignalR Hub that bridges MCP tool calls to the Chrome extension.
 *
 * The extension connects to this hub as a client. When an MCP tool fires,
 * it calls bridge.execute(command, args) which invokes "ExecuteCommand"
 * on the extension, then waits for "CommandResult" to come back.
 */

import http from "http";

const PORT = 3456;
const BRIDGE_ORIGIN = `http://127.0.0.1:${PORT}`;
const CORS_ORIGIN = "*";

type PendingRequest = {
  resolve: (value: any) => void;
  reject: (reason: any) => void;
  timer: ReturnType<typeof setTimeout>;
};

// ─── Minimal SignalR Hub Server ─────────────────────────────────────────────
// SignalR protocol over HTTP + Server-Sent Events (Long Polling fallback).
// We implement the subset needed: negotiate, long-polling transport, and
// the JSON hub protocol for invoke/send.

let nextId = 1;
const pending = new Map<string, PendingRequest>();
let clientResponse: http.ServerResponse | null = null;
let clientMessages: string[] = []; // queued outbound messages
let negotiated = false;
let handshakeComplete = false;
let connectionId = "ext-conn-1";
let pingInterval: ReturnType<typeof setInterval> | null = null;
let bridgeMode: "local" | "proxy" = "local";

// Inbound message buffer from extension (posted via /codepen-hub)
let inboundResolve: (() => void) | null = null;

export function getBridgeMode(): "local" | "proxy" {
  return bridgeMode;
}

export async function isExtensionConnected(): Promise<boolean> {
  if (bridgeMode === "proxy") {
    const health = await getRemoteHealth();
    return Boolean(health.connected);
  }

  return handshakeComplete;
}

async function getRemoteHealth(): Promise<{ ok: boolean; connected: boolean }> {
  const response = await fetch(`${BRIDGE_ORIGIN}/health`);
  if (!response.ok) {
    throw new Error(`Bridge health check failed with status ${response.status}`);
  }

  return response.json() as Promise<{ ok: boolean; connected: boolean }>;
}

async function proxyExecute(
  command: string,
  args: Record<string, unknown> = {},
  timeoutMs = 30000,
): Promise<any> {
  const response = await fetch(`${BRIDGE_ORIGIN}/mcp/execute`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
    },
    body: JSON.stringify({ command, args, timeoutMs }),
  });

  const payload = await response.json().catch(() => ({}));

  if (!response.ok) {
    throw new Error(payload.error || `Bridge execute failed with status ${response.status}`);
  }

  return payload.result;
}

function stopServerPing() {
  if (pingInterval) {
    clearInterval(pingInterval);
    pingInterval = null;
  }
}

function startServerPing() {
  stopServerPing();
  pingInterval = setInterval(() => {
    if (handshakeComplete) {
      sendToClient({ type: 6 });
    }
  }, 10000);
}

function resetClientState() {
  handshakeComplete = false;
  clientMessages = [];
  stopServerPing();

  if (clientResponse) {
    try {
      clientResponse.writeHead(200, {
        "Content-Type": "text/plain; charset=utf-8",
        "Access-Control-Allow-Origin": CORS_ORIGIN,
      });
      clientResponse.end("");
    } catch {}
    clientResponse = null;
  }
}

/**
 * Send a command to the extension and wait for the result.
 */
function executeLocal(
  command: string,
  args: Record<string, unknown> = {},
  timeoutMs = 30000,
): Promise<any> {
  return new Promise((resolve, reject) => {
    if (!handshakeComplete) {
      reject(new Error("Extension not connected. Enable the CodePen MCP Bridge extension and toggle ON."));
      return;
    }

    const id = String(nextId++);

    const timer = setTimeout(() => {
      pending.delete(id);
      reject(new Error(`Command "${command}" timed out after ${timeoutMs}ms`));
    }, timeoutMs);

    pending.set(id, { resolve, reject, timer });

    // Send invocation to extension via SignalR JSON protocol
    sendToClient({
      type: 1, // Invocation
      target: "ExecuteCommand",
      arguments: [id, command, JSON.stringify(args)],
    });
  });
}

export function execute(
  command: string,
  args: Record<string, unknown> = {},
  timeoutMs = 30000,
): Promise<any> {
  if (bridgeMode === "proxy") {
    return proxyExecute(command, args, timeoutMs);
  }

  return executeLocal(command, args, timeoutMs);
}

function sendToClient(msg: object) {
  const frame = JSON.stringify(msg) + "\x1e"; // SignalR record separator
  clientMessages.push(frame);

  // If the client is long-polling, flush immediately
  flushToClient();
}

function sendRawToClient(frame: string) {
  clientMessages.push(frame);
  flushToClient();
}

function flushToClient() {
  if (clientResponse && clientMessages.length > 0) {
    const data = clientMessages.join("");
    clientMessages = [];
    try {
      clientResponse.writeHead(200, {
        "Content-Type": "text/plain; charset=utf-8",
        "Access-Control-Allow-Origin": CORS_ORIGIN,
        "Access-Control-Allow-Headers": "*",
      });
      clientResponse.end(data);
    } catch {}
    clientResponse = null;
  }
}

function handleCommandResult(id: string, resultJson: string) {
  const req = pending.get(id);
  if (!req) return;
  pending.delete(id);
  clearTimeout(req.timer);

  try {
    req.resolve(JSON.parse(resultJson));
  } catch {
    req.resolve(resultJson);
  }
}

// ─── HTTP Server ────────────────────────────────────────────────────────────

function handleRequest(req: http.IncomingMessage, res: http.ServerResponse) {
  const url = new URL(req.url || "/", `http://127.0.0.1:${PORT}`);
  const path = url.pathname;

  // CORS preflight
  if (req.method === "OPTIONS") {
    res.writeHead(200, {
      "Access-Control-Allow-Origin": CORS_ORIGIN,
      "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
      "Access-Control-Allow-Headers": "*",
      "Access-Control-Max-Age": "86400",
    });
    res.end();
    return;
  }

  // ─── Negotiate ──────────────────────────────────────────────────────────
  if (path === "/codepen-hub/negotiate" && req.method === "POST") {
    resetClientState();
    negotiated = true;
    connectionId = "ext-conn-" + Date.now();
    console.error(`[bridge] Extension negotiated (connectionId: ${connectionId})`);
    res.writeHead(200, {
      "Content-Type": "application/json",
      "Access-Control-Allow-Origin": CORS_ORIGIN,
      "Access-Control-Allow-Headers": "*",
    });
    res.end(JSON.stringify({
      connectionId,
      connectionToken: connectionId,
      negotiateVersion: 1,
      availableTransports: [
        { transport: "LongPolling", transferFormats: ["Text"] },
      ],
    }));
    return;
  }

  // ─── Long Polling GET — extension waits for messages ────────────────────
  if (path === "/codepen-hub" && req.method === "GET") {
    // If we have queued messages, send immediately
    if (clientMessages.length > 0) {
      const data = clientMessages.join("");
      clientMessages = [];
      res.writeHead(200, {
        "Content-Type": "text/plain; charset=utf-8",
        "Access-Control-Allow-Origin": CORS_ORIGIN,
        "Access-Control-Allow-Headers": "*",
      });
      res.end(data);
      return;
    }

    // Otherwise, hold the response open until we have something to send
    // or 30s timeout (SignalR long-poll convention)
    if (clientResponse) {
      // Close previous poll
      try {
        clientResponse.writeHead(200, {
          "Content-Type": "text/plain; charset=utf-8",
          "Access-Control-Allow-Origin": CORS_ORIGIN,
        });
        clientResponse.end("");
      } catch {}
    }
    clientResponse = res;

    const timeout = setTimeout(() => {
      if (clientResponse === res) {
        clientResponse = null;
        res.writeHead(200, {
          "Content-Type": "text/plain; charset=utf-8",
          "Access-Control-Allow-Origin": CORS_ORIGIN,
        });
        res.end("");
      }
    }, 30000);

    res.on("close", () => {
      clearTimeout(timeout);
      if (clientResponse === res) clientResponse = null;
    });

    return;
  }

  // ─── Long Polling POST — extension sends messages to us ─────────────────
  if (path === "/codepen-hub" && req.method === "POST") {
    let body = "";
    req.on("data", (chunk) => { body += chunk; });
    req.on("end", () => {
      res.writeHead(200, {
        "Content-Type": "text/plain",
        "Access-Control-Allow-Origin": CORS_ORIGIN,
        "Access-Control-Allow-Headers": "*",
      });
      res.end("");

      // Parse SignalR frames (delimited by \x1e)
      const frames = body.split("\x1e").filter(Boolean);
      for (const frame of frames) {
        try {
          const msg = JSON.parse(frame);
          handleInbound(msg);
        } catch {}
      }
    });
    return;
  }

  // ─── Delete — connection cleanup ────────────────────────────────────────
  if (path === "/codepen-hub" && req.method === "DELETE") {
    console.error("[bridge] Extension disconnected");
    negotiated = false;
    resetClientState();
    res.writeHead(200, {
      "Access-Control-Allow-Origin": CORS_ORIGIN,
    });
    res.end("");
    return;
  }

  // ─── Health check ───────────────────────────────────────────────────────
  if (path === "/health") {
    res.writeHead(200, { "Content-Type": "application/json" });
    res.end(JSON.stringify({ ok: true, connected: handshakeComplete }));
    return;
  }

  if (path === "/mcp/execute" && req.method === "POST") {
    let body = "";
    req.on("data", (chunk) => { body += chunk; });
    req.on("end", async () => {
      try {
        const payload = JSON.parse(body || "{}");
        const result = await executeLocal(
          payload.command,
          payload.args || {},
          payload.timeoutMs ?? 30000,
        );

        res.writeHead(200, {
          "Content-Type": "application/json",
          "Access-Control-Allow-Origin": CORS_ORIGIN,
          "Access-Control-Allow-Headers": "*",
        });
        res.end(JSON.stringify({ result }));
      } catch (err) {
        const statusCode = handshakeComplete ? 500 : 409;
        res.writeHead(statusCode, {
          "Content-Type": "application/json",
          "Access-Control-Allow-Origin": CORS_ORIGIN,
          "Access-Control-Allow-Headers": "*",
        });
        res.end(JSON.stringify({
          error: err instanceof Error ? err.message : String(err),
        }));
      }
    });
    return;
  }

  res.writeHead(404);
  res.end("Not found");
}

function handleInbound(msg: any) {
  // Handshake response
  if (msg.protocol === "json") {
    if (!negotiated) {
      return;
    }

    if (!handshakeComplete) {
      handshakeComplete = true;
      console.error("[bridge] SignalR handshake complete");
      sendRawToClient("{}\x1e");
      startServerPing();
    }
    return;
  }

  // type 1 = Invocation
  if (msg.type === 1 && msg.target === "CommandResult") {
    const [id, resultJson] = msg.arguments || [];
    if (id && resultJson) {
      handleCommandResult(id, resultJson);
    }
    return;
  }

  // type 6 = Ping
  if (msg.type === 6) {
    sendToClient({ type: 6 }); // Pong
    return;
  }
}

// ─── Start ──────────────────────────────────────────────────────────────────

let server: http.Server | null = null;

export function startBridge(): Promise<"local" | "proxy"> {
  return new Promise((resolve, reject) => {
    let settled = false;

    server = http.createServer(handleRequest);
    server.listen(PORT, "127.0.0.1", () => {
      bridgeMode = "local";
      console.error(`[bridge] SignalR hub listening on http://127.0.0.1:${PORT}/codepen-hub`);
      settled = true;
      resolve("local");
    });
    server.on("error", async (err: NodeJS.ErrnoException) => {
      if (settled) {
        return;
      }

      if (err.code === "EADDRINUSE") {
        try {
          const health = await getRemoteHealth();
          if (health.ok) {
            bridgeMode = "proxy";
            server = null;
            settled = true;
            console.error(`[bridge] Reusing existing bridge at ${BRIDGE_ORIGIN}/codepen-hub`);
            resolve("proxy");
            return;
          }
        } catch {
          // Fall through to reject with the original port conflict.
        }
      }

      settled = true;
      reject(err);
    });
  });
}

export function stopBridge(): Promise<void> {
  return new Promise((resolve) => {
    if (server) {
      server.close(() => resolve());
    } else {
      resolve();
    }
  });
}
