# Contributing to CodePen MCP

Thanks for contributing. This project sits at the boundary between an MCP server, a Chrome extension, and a live third-party UI, so the highest-value contributions are usually the ones that are small, reproducible, and explicit about what changed in the CodePen surface.

## Ways to Contribute

- Report bugs or regressions.
- Propose new tools or workflow improvements.
- Fix broken selectors or editor interactions after CodePen UI changes.
- Improve docs, setup instructions, and troubleshooting guidance.
- Add tests or better manual validation coverage.

## Before You Start

- Keep changes focused. Do not mix unrelated fixes in one pull request.
- Prefer root-cause fixes over UI-specific patches when practical.
- Preserve the current repo style and structure.
- Document behavior changes when they affect setup, tools, or developer workflow.

## Local Setup

1. Install dependencies:

```bash
npm install
```

2. Build the server and extension assets:

```bash
npm run build:all
```

3. Load the unpacked extension from `extension/` in Chrome.

4. Start the MCP server:

```bash
npm start
```

5. Open a CodePen editor page and enable the extension in the popup.

## Useful Validation Commands

```bash
npm run build
npm run build:ext
npm run build:all
npm run pack:all
npm run pack:ext
npm version patch
npm run test:list
npm run test:client
npm run test:call -- status
```

When a change touches DOM interactions, validate the affected workflow in a real CodePen tab. If the change affects tab routing, file-aware editing, assets, deployment, comments, privacy, or templates, include the exact user flow you tested.

## Release Versioning

Use the GitHub Actions `Release Artifacts` workflow for automatic version increments during release publishing.

- Choose `patch`, `minor`, or `major` on workflow dispatch
- The workflow runs `npm version`, which updates `package.json`, `package-lock.json`, and the extension manifest version together
- The generated tag then triggers the artifact build and GitHub release upload

## How to Raise an Issue

Open a GitHub issue when you can describe a specific bug, regression, feature request, or documentation gap.

### For bug reports, include:

- What you expected to happen.
- What actually happened.
- The exact tool name or command involved.
- Whether the problem is in the MCP server, extension popup, content script behavior, or CodePen UI interaction.
- Steps to reproduce from a clean starting point.
- Relevant logs or error text.
- Screenshots if the failure is UI-specific.

Useful details to attach when available:

- Output from `status` or `get_log`.
- Whether the server was running in local mode or proxy mode.
- The CodePen page type you were using, such as editor, details, full, or live.
- Whether the issue appears only when multiple CodePen tabs are open.

### For feature requests, include:

- The workflow you are trying to automate.
- Why the existing tools are insufficient.
- The proposed tool name or behavior if you already have one in mind.
- Any CodePen UI constraints or account-tier limitations that may affect the design.

## How to Open a Pull Request

1. Make one focused change or one tightly related set of changes.
2. Build the repo and run the most relevant validation commands.
3. Update docs when behavior, setup, or supported workflows change.
4. Open a pull request with a clear description of the problem and the fix.

### A good pull request includes:

- A concise title.
- A short problem statement.
- A summary of the implementation.
- The validation you ran.
- Screenshots or logs when the change is UI-dependent.
- Notes about any remaining limitations or follow-up work.

### Pull request scope expectations

- Do not bundle formatting-only edits with behavior changes.
- Do not change unrelated files to satisfy a local preference.
- Keep public tool names and behavior stable unless the change explicitly requires otherwise.
- If you change selectors or editor assumptions, explain what changed in the live CodePen UI.

## Code Areas and What to Watch

- `src/bridge.ts`: bridge lifecycle, connection mode, request routing, diagnostics.
- `src/tools/`: MCP tool registration and tool-level behavior.
- `src/mirror/`: local folder mirroring, hashes, watcher behavior, lock handling.
- `extension/background.js`: extension connection state and command routing.
- `extension/content.js`: DOM selectors and CodePen UI automation.

The content script is the most likely place to break when CodePen updates its editor DOM. If your change depends on a selector update, call that out clearly in the issue or PR.

## Documentation Changes

Update the relevant docs when needed:

- `README.md` for setup, architecture, or user-facing workflows.
- `CONTRIBUTING.md` for contributor workflow changes.
- `NOTICE` only if the attribution request itself needs to change.

## Pull Request Checklist

- The change is scoped and explained.
- The project builds successfully.
- Relevant manual or command-line validation was performed.
- Docs were updated if needed.
- Logs, screenshots, or reproduction notes were added when useful.

## Attribution and License

By contributing, you agree that your contributions are provided under the same MIT License used by this repository. See `LICENSE` for the license text and `NOTICE` for the attribution request.