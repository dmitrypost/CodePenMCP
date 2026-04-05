# CodePen MCP Server - Requirements

## Overview

MCP server for CodePen, powered by a **Chrome extension bridge** instead of Playwright. The extension runs a content script directly on CodePen editor pages, giving native DOM access. Communication between the Node.js MCP server and the extension uses **SignalR** (long-polling transport).

## Architecture

```
MCP Client (Claude, etc.)
    ↕ stdio
Node.js MCP Server (src/)
    ↕ SignalR Hub (http://127.0.0.1:3456/codepen-hub)
Chrome Extension (extension/)
    ├── background.js    — service worker, SignalR client, routes commands
    ├── content.js       — injected into codepen.io, direct DOM manipulation
    ├── popup.html/js    — ON/OFF toggle + live event log
    └── lib/signalr.min.js
```

### How It Works

1. Start the MCP server: `npm start` — this starts the SignalR hub on port 3456
2. Load the Chrome extension from `extension/` folder (developer mode)
3. Open a CodePen pen in Chrome
4. Click the extension icon and toggle **ON** — connects to the hub
5. MCP tools now route through: server → SignalR → extension → content script → CodePen DOM

## Setup

### 1. Build the MCP Server

```bash
npm install
npm run build
```

### 2. Install the Chrome Extension

1. Open Chrome → `chrome://extensions/`
2. Enable **Developer mode** (top right)
3. Click **Load unpacked**
4. Select the `extension/` folder from this project
5. The "CP MCP Bridge" icon appears in the toolbar

### 3. Run

```bash
npm start
# Opens SignalR hub on http://127.0.0.1:3456/codepen-hub
```

Then open a CodePen pen, click the extension icon, toggle ON.

### MCP Client Configuration

```json
{
  "mcpServers": {
    "codepen": {
      "command": "node",
      "args": ["d:/CodePenMCP/dist/index.js"]
    }
  }
}
```

## Extension Popup

The extension icon opens a dropdown with:
- **ON/OFF toggle** — connects/disconnects from the MCP server's SignalR hub
- **Status indicator** — green (connected), yellow (connecting), grey (off)
- **Event log** — scrollable list showing commands received, results sent, errors

## Tools (32 total)

### Status & Session (2 tools)

| Tool | Description |
|------|-------------|
| `status` | Check if the extension is connected |
| `close` | Navigate away, ending the session |

### Tab Routing (2 tools)

| Tool | Description |
|------|-------------|
| `list_tabs` | List all open CodePen tabs and show which one MCP will target |
| `switch_tab` | Select which open CodePen tab MCP commands should target |

### File-Aware Editor & Workspace (10 tools)

| Tool | Description |
|------|-------------|
| `list_files` | List files visible in the current CodePen file tree |
| `list_open_tabs` | List editor tabs open inside the selected CodePen tab |
| `get_active_file` | Return the file currently focused in the editor |
| `set_active_file` | Focus a specific file by name |
| `open_file_tab` | Open a file into the editor tab strip |
| `read_file` | Read a specific file by name |
| `update_file` | Replace the content of a specific file by name |
| `toggle_panel` | Open or close Files, Assets, Settings, and other sidebar panels |
| `get_preview_url` | Return the best available preview URL |
| `copy_share_links` | Return editor, details, full-page, debug, and preview links |

### Pen CRUD (6 tools)

| Tool | Description |
|------|-------------|
| `create_pen` | Create new pen with HTML/CSS/JS and optional title |
| `open_pen` | Open existing pen by URL |
| `read_pen` | Read HTML, CSS, JS from all editor panels |
| `update_pen` | Update editor panels and refresh preview |
| `save_pen` | Save current pen (Ctrl+S) |
| `get_url` | Get URL of the currently open pen |

### Pen Actions (5 tools)

| Tool | Description |
|------|-------------|
| `run` | Create pen, set content, run preview |
| `fork_pen` | Fork the currently open pen |
| `export_pen` | Export pen as .zip |
| `screenshot` | Capture the CodePen tab as base64 PNG |
| `console_output` | Read console logs from preview |

### Settings (4 tools)

| Tool | Description |
|------|-------------|
| `set_preprocessors` | Open settings for HTML/CSS/JS preprocessors |
| `add_external_resources` | Open settings for external CSS/JS URLs |
| `set_pen_settings` | Set title, description, tags, privacy |
| `change_layout` | Change editor layout (top/left/right) |

### API (3 tools)

| Tool | Description |
|------|-------------|
| `oembed` | Get oEmbed info (no browser needed, pure fetch) |
| `prefill` | Create pen via Prefill API |
| `search_pens` | Search CodePen for pens by keyword |

## Project Structure

```
CodePenMCP/
├── extension/                  # Chrome extension (load unpacked)
│   ├── manifest.json           # Manifest V3
│   ├── background.js           # Service worker — SignalR client
│   ├── content.js              # Content script — CodePen DOM ops
│   ├── popup.html/css/js       # Extension popup UI
│   ├── lib/signalr.min.js      # Bundled SignalR browser client
│   ├── icons/                  # Extension icons
│   └── generate-icons.html     # Open in browser to generate proper icons
├── src/                        # Node.js MCP server
│   ├── index.ts                # Entry point — McpServer + bridge
│   ├── bridge.ts               # SignalR hub (HTTP server, long-polling)
│   ├── types.ts                # Shared types, Zod schemas, helpers
│   └── tools/
│       ├── index.ts            # Tool registration barrel
│       ├── auth.ts             # status, close
│       ├── files.ts            # file-aware editor and workspace tools
│       ├── pen-crud.ts         # create, open, read, update, save, get_url
│       ├── pen-actions.ts      # run, fork, export, screenshot, console
│       ├── settings.ts         # preprocessors, resources, metadata, layout
│       └── api.ts              # oembed, prefill, search
├── test/
│   └── client.ts               # Interactive MCP test client (REPL)
├── dist/                       # Compiled output
├── package.json
├── tsconfig.json
└── .vscode/launch.json
```

## SignalR Protocol Details

The bridge implements a minimal SignalR JSON hub protocol over HTTP:

- **Negotiate**: `POST /codepen-hub/negotiate` — returns connectionId + LongPolling transport
- **Poll**: `GET /codepen-hub` — extension long-polls for commands (30s timeout)
- **Send**: `POST /codepen-hub` — extension posts results back
- **Disconnect**: `DELETE /codepen-hub`

Hub methods:
- `ExecuteCommand(id, command, argsJson)` — server → extension
- `CommandResult(id, resultJson)` — extension → server

## Testing

```bash
npm run test:list                    # List all 20 tools
npm run test:client                  # Interactive REPL
npm run test:call -- status          # One-shot call
```

Or use VS Code launch configs: "Test Client (Interactive)" / "Test Client (List Tools)"

## Known Limitations

- **Extension must be ON**: Tools fail if the extension isn't connected. Use `status` to check.
- **Single tab**: Commands route to the first CodePen tab found. Multiple pen tabs may cause confusion.
- **DOM selectors**: Content script selectors for buttons (Fork, Export, Settings) may need updating if CodePen changes their UI.
- **Screenshot**: Uses `chrome.tabs.captureVisibleTab` — captures the entire visible tab, not just the preview iframe.
- **Settings tools**: Open the settings dialog but can't fully automate dropdown selection yet (depends on CodePen's dialog DOM).
- **Prefill API**: Uses a data URI form submission — some browsers may block this. Falls back gracefully.
- **Icons**: Placeholder icons included. Open `extension/generate-icons.html` in a browser to generate proper branded icons.
