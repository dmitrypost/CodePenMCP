# CodePen MCP Agent Guide

This repository exposes CodePen as an MCP server. AI tools should prefer the MCP tools over browser automation when operating on CodePen.

## Preconditions

- The Chrome extension from `extension/` must be loaded in a Chromium browser.
- A supported CodePen editor tab should already be open.
- The extension popup should be toggled ON.
- If the bridge is disconnected, use `status` and `get_log` before retrying mutating actions.

## Recommended tool flow

1. Call `status` first.
2. If multiple CodePen tabs are open, call `list_tabs` and `switch_tab`.
3. For project-mode editing, prefer `list_files`, `get_active_file`, `open_file_tab`, `read_file`, and `update_file`.
4. Use `read_pen` and `update_pen` only for classic panel workflows or broad HTML/CSS/JS updates.
5. Use `save_pen` after meaningful edits when persistence matters.
6. Use `get_preview_url` or `copy_share_links` when the user asks for URLs.

## Mirror workflow

- Use `mirror_init` to create the local mapping file.
- Use `mirror_push` or `mirror_pull` for one-time sync.
- Use `mirror_start` only when the user wants continuous synchronization.
- The local mirror config file is `.codepenmcp.json` inside the mapped folder.

## Safety notes

- Do not use collaborator, privacy, deploy, asset delete, or destructive file tools unless the user asked for them.
- Several tools depend on the currently visible CodePen UI. If an action fails, re-check the active tab and editor state before retrying.
- Prefer file-aware tools over generic editor commands when both can accomplish the same task.