# CodePen MCP Feature Roadmap

This roadmap is based on the current CodePen editor surface visible in the browser:

- Files
- Blocks
- Deployment
- Privacy & Collaboration
- Details & Comments
- Assets
- Settings
- Templates
- Multi-file tabs for `index.html`, `style.css`, `script.js`

## Current Foundation

The MCP server already has a working base layer for:

- extension connection and status checks
- open, read, update, save, and get URL for pens
- screenshot, console output, fork, export, and run actions
- prefill, oEmbed, and search API helpers
- explicit CodePen tab routing with `list_tabs` and `switch_tab`
- unpacked-extension auto-reload detection for local development builds

This means the roadmap should now prioritize richer editor semantics rather than more basic transport work.

## Recently Added

### Multi-Tab Routing

The server now supports explicit tab selection across multiple open CodePen tabs.

Shipped tools:

- `list_tabs`
  List open CodePen tabs and show which one MCP will target.
- `switch_tab`
  Explicitly select the target CodePen tab.

Why it matters:

- It removes ambiguity when multiple CodePen tabs are open.
- It provides the routing foundation for future file-aware and project-aware tools.

### File-Aware Editor Controls

The server now supports deterministic file operations against the modern CodePen editor DOM.

Shipped tools:

- `list_files`
- `list_open_tabs`
- `get_active_file`
- `set_active_file`
- `open_file_tab`
- `read_file`
- `update_file`
- `toggle_panel`
- `get_preview_url`
- `copy_share_links`

Why it matters:

- It stops relying on fixed panel ordering for common edit flows.
- It exposes the current file tree, open tabs, and shareable output URLs.
- It gives MCP a stable base for later asset, template, and deployment automation.

### Expanded Editor Surface

The server now exposes a much broader DOM-backed tool surface across the current CodePen editor.

Newly implemented tools:

- `close_file_tab`
- `create_file`
- `delete_file`
- `rename_file`
- `create_folder`
- `move_file`
- `search_files`
- `list_assets`
- `upload_asset`
- `delete_asset`
- `copy_asset_url`
- `list_blocks`
- `search_blocks`
- `insert_block`
- `list_templates`
- `use_template`
- `get_privacy_settings`
- `set_privacy_settings`
- `list_collaborators`
- `invite_collaborator`
- `remove_collaborator`
- `get_pen_details`
- `set_pen_details`
- `list_comments`
- `add_comment`
- `reply_to_comment`
- `get_deployment_status`
- `deploy_project`
- `search_workspace`
- `run_editor_command`

Current constraints observed in the live editor:

- some file mutation actions still depend on whichever context actions CodePen exposes for the active file row
- asset upload and some collaboration/privacy states are account-gated in the current UI
- comment and collaborator mutation flows depend on the relevant composer controls being visible for the current pen/account state

## Near-Term Milestones

### Milestone 1. File-Aware Editor Model

Goal:

- stop treating CodePen as only three classic panels
- model the modern editor as files plus tabs

Suggested deliverables:

- `list_files`
- `read_file`
- `update_file`
- `get_active_file`
- `set_active_file`

Success criteria:

- MCP can target `index.html`, `style.css`, and `script.js` by file name
- reads and writes are deterministic even with multiple editor tabs open

### Milestone 2. File Tree Operations

Goal:

- manipulate the Files sidebar directly

Suggested deliverables:

- `create_file`
- `delete_file`
- `rename_file`
- `create_folder`
- `move_file`
- `search_files`

Success criteria:

- MCP can manage project structure without relying on manual editor setup

### Milestone 3. Assets and Templates

Goal:

- support the project bootstrap and media workflow

Suggested deliverables:

- `list_assets`
- `upload_asset`
- `delete_asset`
- `copy_asset_url`
- `list_templates`
- `use_template`

Success criteria:

- assets can be managed and referenced from files
- common template workflows can be automated

## High-Value Next Features

### 1. File System Operations

The current MCP server can read and update the main pen content, but the editor now exposes a real file tree and multi-file workflow.

Suggested tools:

- `list_files`
  Return the file tree for the current pen or project.
- `read_file`
  Read a specific file such as `index.html`, `style.css`, `script.js`, `.codepen/*`, or nested project files.
- `update_file`
  Update a named file without relying on panel ordering.
- `create_file`
  Create a new file from the Files sidebar.
- `delete_file`
  Remove a selected file.
- `rename_file`
  Rename a file or folder.
- `create_folder`
  Create a folder in the file tree.
- `move_file`
  Move files across folders if the CodePen UI supports drag/drop or rename-based moves.
- `search_files`
  Use the editor's file search input to locate files quickly.

Why this matters:

- It makes the server work with current CodePen Projects-style workflows, not just classic three-panel pens.
- It removes ambiguity around `read_pen` and `update_pen` when multiple files are open.

Implementation note:

- This should be the next major feature area to build.

### 2. Active File and Tab Control

The editor shows multiple open tabs, each with its own tab strip.

Suggested tools:

- `list_open_tabs`
  Return the currently open editor tabs inside the selected CodePen tab.
- `open_file_tab`
  Open a file into the editor tabset.
- `close_file_tab`
  Close an editor tab.
- `get_active_file`
  Return which file is focused right now.
- `set_active_file`
  Focus a specific file before reading or writing.

Why this matters:

- It makes read/write operations deterministic.
- It is the cleanest way to support modern CodePen projects.

Implementation note:

- External browser tab routing is now in place.
- The remaining work here is editor-tab routing inside a selected CodePen tab.

### 3. Asset Management

The editor exposes an Assets section. That creates a strong opportunity for media-aware tools.

Suggested tools:

- `list_assets`
  Return uploaded assets and URLs.
- `upload_asset`
  Upload a local file into the CodePen asset manager.
- `delete_asset`
  Remove an asset.
- `copy_asset_url`
  Return the CDN URL for a chosen asset.
- `insert_asset_reference`
  Insert a selected asset URL into the active file.

Why this matters:

- It closes a current workflow gap for images, fonts, audio, and downloadable resources.

### 4. Blocks Automation

The editor exposes a Blocks area. That likely enables reusable component or snippet workflows.

Suggested tools:

- `list_blocks`
  Return available blocks.
- `insert_block`
  Insert a block into the current file or editor position.
- `create_block_from_selection`
  Save current code as a reusable block.
- `search_blocks`
  Search existing blocks by name.

Why this matters:

- It makes the MCP server useful for scaffold/reuse flows, not only raw string replacement.

### 5. Template Workflows

The visible Templates panel already exposes named templates.

Suggested tools:

- `list_templates`
  Return built-in and account templates available in the editor.
- `use_template`
  Create or reset a pen from a named template.
- `save_as_template`
  Save the current work as a reusable template.

Why this matters:

- It gives MCP a fast project bootstrap path.

### 6. Privacy and Collaboration Controls

The editor exposes Privacy & Collaboration directly in the side navigation.

Suggested tools:

- `get_privacy_settings`
  Read current privacy/collaboration configuration.
- `set_privacy_settings`
  Change public/private/unlisted settings where the account supports it.
- `list_collaborators`
  Return collaborators on the current item.
- `invite_collaborator`
  Add a collaborator.
- `remove_collaborator`
  Remove a collaborator.

Why this matters:

- It turns the server into a useful automation layer for team workflows.

### 7. Details and Comments Access

The editor exposes Details & Comments, which suggests metadata and feedback are directly accessible.

Suggested tools:

- `get_pen_details`
  Read title, description, tags, and other visible metadata.
- `set_pen_details`
  Expand the existing metadata tooling into a real UI-backed implementation.
- `list_comments`
  Return comment threads visible on the current pen.
- `add_comment`
  Add a new comment.
- `reply_to_comment`
  Reply to an existing thread.

Why this matters:

- It supports review and iterative collaboration directly from MCP.

### 8. Deployment and Share Outputs

The editor exposes Deployment as a first-class section.

Suggested tools:

- `get_deployment_status`
  Read whether the current project has a deployment target.
- `deploy_project`
  Trigger deployment if supported.
- `get_preview_url`
  Return preview or deployed URLs.
- `copy_share_links`
  Return editor, details, full-page, debug, and deployed URLs in one response.

Why this matters:

- This closes the loop from editing to distribution.

### 9. Search, Command Palette, and Editor Controls

The header exposes "Search Files, Settings & more..." and a Controls button.

Suggested tools:

- `search_workspace`
  Use the editor search to find files, settings, or symbols.
- `run_editor_command`
  Execute commands exposed via the editor command palette or controls menu.
- `toggle_panel`
  Open or close side sections such as Files, Assets, Settings, Console, or Details.

Why this matters:

- It gives the MCP server a generic escape hatch for advanced editor actions.

### 10. Better Read/Write Semantics

The current `read_pen` and `update_pen` tools are still classic-pen oriented.

Suggested evolution:

- Keep `read_pen` and `update_pen` as convenience wrappers.
- Add file-aware equivalents for modern CodePen projects.
- Return structured metadata such as active file, open tabs, available files, and editor mode.

Example future response shape:

```json
{
  "mode": "project",
  "activeFile": "index.html",
  "openTabs": ["index.html", "style.css", "script.js"],
  "files": {
    "index.html": "...",
    "style.css": "...",
    "script.js": "..."
  },
  "url": "https://codepen.io/editor/pen"
}
```

## Recommended Implementation Order

1. File-aware read and write operations
2. Active editor file/tab selection
3. File tree mutation tools
4. Asset management
5. Template support
6. Privacy/collaboration and comments
7. Deployment support

## Proposed Release Plan

### v2.1

- `list_files`
- `read_file`
- `get_active_file`
- `set_active_file`
- shipped

### v2.2

- `update_file`
- `create_file`
- `rename_file`
- `delete_file`
- `create_folder`

### v2.3

- `list_assets`
- `upload_asset`
- `copy_asset_url`
- `list_templates`
- `use_template`

### v2.4

- `get_privacy_settings`
- `set_privacy_settings`
- `list_comments`
- `add_comment`
- `reply_to_comment`

### v2.5

- `get_deployment_status`
- `deploy_project`
- `get_preview_url`
- `copy_share_links`

## Likely Root Technical Requirement

The content script should evolve from panel-specific selectors into a more explicit model of the editor:

- discover the file tree
- identify active tabs
- map file names to open editors
- read/write by file name instead of panel position
- tolerate both classic pen and modern project layouts

That change would also make the current `read_pen` and `update_pen` tools more reliable.