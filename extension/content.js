// ─── CodePen MCP Content Script ─────────────────────────────────────────────
// Injected into codepen.io/*/pen/* pages. Executes commands from the
// service worker and returns results. Has direct DOM access to CodePen.

(() => {
  "use strict";

  let lastActiveFileName = null;

  const LegacyPanelToFile = {
    html: "index.html",
    css: "style.css",
    js: "script.js",
  };

  const SidebarPanelIds = {
    files: "sidebar-nav-files",
    blocks: "sidebar-nav-blocks",
    deployment: "sidebar-nav-deployment",
    privacy: "sidebar-nav-permissions",
    permissions: "sidebar-nav-permissions",
    collaboration: "sidebar-nav-permissions",
    details: "sidebar-nav-details",
    comments: "sidebar-nav-details",
    assets: "sidebar-nav-assets",
    settings: "sidebar-nav-settings",
  };

  // ─── Editor Helpers ─────────────────────────────────────────────────────

  function wait(ms) {
    return new Promise((resolve) => setTimeout(resolve, ms));
  }

  function normalizeLabel(text) {
    return (text || "")
      .replace(/File Context Menu/gi, "")
      .replace(/Close Tab/gi, "")
      .replace(/Drop to Upload Files/gi, "")
      .replace(/\s+/g, " ")
      .trim();
  }

  function normalizeFileName(name) {
    return normalizeLabel(name).toLowerCase();
  }

  function isVisible(element) {
    if (!element) {
      return false;
    }

    const style = window.getComputedStyle(element);
    if (style.display === "none" || style.visibility === "hidden") {
      return false;
    }

    return element.getClientRects().length > 0;
  }

  function getLegacyPanelForFile(file) {
    const normalized = normalizeFileName(file);

    if (normalized === "html" || normalized.endsWith("index.html")) {
      return "html";
    }

    if (normalized === "css" || normalized.endsWith("style.css")) {
      return "css";
    }

    if (normalized === "js" || normalized.endsWith("script.js")) {
      return "js";
    }

    return null;
  }

  function getFileNameForPanel(panel) {
    return LegacyPanelToFile[panel] || panel;
  }

  function matchesFileName(candidate, target) {
    return normalizeFileName(candidate) === normalizeFileName(target);
  }

  function dedupeByName(items) {
    const seen = new Set();
    return items.filter((item) => {
      const key = normalizeFileName(item.name);
      if (!key || seen.has(key)) {
        return false;
      }
      seen.add(key);
      return true;
    });
  }

  function isFileLikeName(name) {
    const value = normalizeLabel(name);
    return Boolean(value) && !/[\\/]$/.test(value);
  }

  function readEditorDom(root) {
    if (!root) {
      return "";
    }

    const cm5 = root.querySelector?.(".CodeMirror");
    if (cm5 && cm5.CodeMirror) {
      return cm5.CodeMirror.getValue();
    }

    const cm6 = root.querySelector?.(".cm-editor");
    if (cm6) {
      const lines = Array.from(cm6.querySelectorAll(".cm-line")).map(
        (line) => line.textContent || ""
      );
      if (lines.length > 0) {
        return lines.join("\n");
      }

      const content = cm6.querySelector(".cm-content");
      if (content) {
        return content.textContent || "";
      }
    }

    const textarea = root.querySelector?.("textarea");
    if (textarea && typeof textarea.value === "string") {
      return textarea.value;
    }

    return "";
  }

  function writeEditorDom(root, code) {
    if (!root) {
      return false;
    }

    const cm5 = root.querySelector?.(".CodeMirror");
    if (cm5 && cm5.CodeMirror) {
      cm5.CodeMirror.setValue(code);
      return true;
    }

    const textarea = root.querySelector?.("textarea");
    if (textarea) {
      textarea.value = code;
      textarea.dispatchEvent(new Event("input", { bubbles: true }));
      textarea.dispatchEvent(new Event("change", { bubbles: true }));
      return true;
    }

    return false;
  }

  function getOpenEditorTabs() {
    const tabs = Array.from(document.querySelectorAll('[role="tab"]'))
      .filter(isVisible)
      .map((element) => ({
        name: normalizeLabel(element.textContent || ""),
        selected:
          element.getAttribute("aria-selected") === "true"
          || element.getAttribute("tabindex") === "0"
          || element.getAttribute("data-state") === "active",
        element,
      }))
      .filter((tab) => isFileLikeName(tab.name));

    return dedupeByName(tabs);
  }

  function getFileTreeItems() {
    const items = Array.from(document.querySelectorAll('[role="treeitem"]'))
      .filter(isVisible)
      .map((element) => ({
        name: normalizeLabel(element.textContent || ""),
        kind: element.getAttribute("aria-expanded") !== null ? "folder" : "file",
        element,
      }))
      .filter((item) => isFileLikeName(item.name));

    return dedupeByName(items);
  }

  function getEditorElements() {
    return Array.from(document.querySelectorAll("cp-codemirror-editor"));
  }

  function getEditorFileName(editor) {
    const testId = editor?.getAttribute?.("data-test-id") || "";
    const match = /^codemirror-instance-(.+)$/.exec(testId);
    if (match) {
      return match[1];
    }

    const labelledBy = editor?.closest?.('[role="tabpanel"]')?.getAttribute("aria-labelledby");
    if (labelledBy) {
      const labelEl = document.getElementById(labelledBy);
      if (labelEl) {
        return normalizeLabel(labelEl.textContent || labelledBy);
      }
    }

    return null;
  }

  function getEditorElementForFile(file) {
    for (const editor of getEditorElements()) {
      const editorFile = getEditorFileName(editor);
      if (editorFile && matchesFileName(editorFile, file)) {
        return editor;
      }
    }

    const legacyPanel = getLegacyPanelForFile(file);
    if (legacyPanel) {
      for (const root of getPanelRoots(legacyPanel)) {
        const editor = root.querySelector("cp-codemirror-editor");
        if (editor) {
          return editor;
        }
      }
    }

    return null;
  }

  function readEditorElement(editor) {
    if (!editor) {
      return "";
    }

    if (editor.editorView?.state?.doc) {
      return editor.editorView.state.doc.toString();
    }

    const direct = readEditorDom(editor);
    if (direct) {
      return direct;
    }

    const shadow = editor.shadowRoot;
    if (shadow) {
      return readEditorDom(shadow);
    }

    return "";
  }

  function writeEditorElement(editor, code) {
    if (!editor) {
      return false;
    }

    if (editor.editorView?.dispatch && editor.editorView.state?.doc) {
      editor.editorView.dispatch({
        changes: {
          from: 0,
          to: editor.editorView.state.doc.length,
          insert: code,
        },
      });
      return true;
    }

    if (writeEditorDom(editor, code)) {
      return true;
    }

    if (editor.shadowRoot && writeEditorDom(editor.shadowRoot, code)) {
      return true;
    }

    return false;
  }

  function getFocusedEditorFile() {
    for (const editor of getEditorElements()) {
      if (editor.matches(":focus-within")) {
        return getEditorFileName(editor);
      }

      const shadow = editor.shadowRoot;
      if (shadow && shadow.querySelector(".cm-focused, .CodeMirror-focused")) {
        return getEditorFileName(editor);
      }
    }

    return null;
  }

  function getActiveFileName() {
    const focused = getFocusedEditorFile();
    if (focused) {
      lastActiveFileName = focused;
      return focused;
    }

    const selectedTab = getOpenEditorTabs().find((tab) => tab.selected);
    if (selectedTab) {
      lastActiveFileName = selectedTab.name;
      return selectedTab.name;
    }

    if (lastActiveFileName) {
      return lastActiveFileName;
    }

    const openTab = getOpenEditorTabs()[0];
    if (openTab) {
      return openTab.name;
    }

    const treeFile = getFileTreeItems().find((item) => item.kind === "file");
    return treeFile?.name || null;
  }

  function findOpenTab(file) {
    return getOpenEditorTabs().find((tab) => matchesFileName(tab.name, file)) || null;
  }

  function findTreeItem(file) {
    return getFileTreeItems().find((item) => matchesFileName(item.name, file)) || null;
  }

  function getSidebarButton(panel) {
    const key = normalizeFileName(panel);
    const testId = SidebarPanelIds[key];
    if (testId) {
      const byId = document.querySelector(`[data-test-id="${testId}"]`);
      if (byId) {
        return byId;
      }
    }

    return Array.from(document.querySelectorAll("button, [role='button']")).find((button) =>
      normalizeFileName(button.textContent || "").includes(key)
    ) || null;
  }

  function isSidebarButtonActive(button) {
    if (!button) {
      return false;
    }

    return button.getAttribute("aria-pressed") === "true"
      || button.getAttribute("aria-expanded") === "true"
      || button.getAttribute("aria-selected") === "true"
      || /active|selected/i.test(button.className || "");
  }

  async function ensureFileFocused(file) {
    const current = getActiveFileName();
    if (current && matchesFileName(current, file)) {
      return { ok: true, file: current, source: "current" };
    }

    const openTab = findOpenTab(file);
    if (openTab) {
      openTab.element.click();
      lastActiveFileName = openTab.name;
      await wait(150);
      return { ok: true, file: openTab.name, source: "tab" };
    }

    const filesButton = getSidebarButton("files");
    if (filesButton && !isSidebarButtonActive(filesButton)) {
      filesButton.click();
      await wait(150);
    }

    const treeItem = findTreeItem(file);
    if (treeItem) {
      treeItem.element.click();
      lastActiveFileName = treeItem.name;
      await wait(250);
      return { ok: true, file: treeItem.name, source: "tree" };
    }

    return { ok: false, error: `File not found: ${file}` };
  }

  /** Get a CodeMirror editor instance by panel type */
  function getEditor(panel) {
    // CodePen exposes CP.editors on the window
    const cp = window.CP;
    if (cp && cp.editors) {
      const ed = cp.editors[panel];
      if (ed) return ed;
    }
    return null;
  }

  function getPanelRoots(panel) {
    const selectors = [
      `[data-panel="${panel}"]`,
      `[data-panel-type="${panel}"]`,
      `[data-type="${panel}"]`,
      `#${panel}-box`,
      `#box-${panel}`,
      `.${panel}-box`,
      `.box-${panel}`,
      `.${panel}-editor`,
      `#${panel}`,
    ];

    const roots = selectors
      .flatMap((selector) => Array.from(document.querySelectorAll(selector)))
      .filter((element, index, list) => list.indexOf(element) === index);

    if (roots.length > 0) {
      return roots;
    }

    const panels = document.querySelectorAll(".editor-pane, .code-wrap, .editor");
    const idx = { html: 0, css: 1, js: 2 }[panel];
    return panels[idx] ? [panels[idx]] : [];
  }

  /** Get editor content from a panel */
  function getEditorContent(panel) {
    const fileName = getFileNameForPanel(panel);
    const fileEditor = getEditorElementForFile(fileName);
    if (fileEditor) {
      return readEditorElement(fileEditor);
    }

    const ed = getEditor(panel);

    // CM5: CP.editors[panel].editor IS the CodeMirror instance directly
    if (ed && ed.editor && typeof ed.editor.getValue === "function") {
      return ed.editor.getValue();
    }

    // Legacy path checked by earlier code (not present on current CodePen)
    if (ed && ed.codeMirror) return ed.codeMirror.getValue();

    // CM6 fallback — look for EditorView
    if (ed && ed.editor && ed.editor.state) {
      return ed.editor.state.doc.toString();
    }

    for (const root of getPanelRoots(panel)) {
      const content = readEditorDom(root);
      if (content) {
        return content;
      }
    }

    return "";
  }

  /** Set editor content for a panel */
  function setEditorContent(panel, code) {
    const fileName = getFileNameForPanel(panel);
    const fileEditor = getEditorElementForFile(fileName);
    if (fileEditor) {
      return writeEditorElement(fileEditor, code);
    }

    const ed = getEditor(panel);

    // CM5: CP.editors[panel].editor IS the CodeMirror instance directly
    if (ed && ed.editor && typeof ed.editor.setValue === "function") {
      ed.editor.setValue(code);
      return true;
    }

    // Legacy path (not present on current CodePen)
    if (ed && ed.codeMirror) {
      ed.codeMirror.setValue(code);
      return true;
    }

    // CM6
    if (ed && ed.editor && ed.editor.dispatch) {
      ed.editor.dispatch({
        changes: { from: 0, to: ed.editor.state.doc.length, insert: code },
      });
      return true;
    }

    // Fallback: focus panel then find active CM
    const shortcut = { html: 1, css: 2, js: 3 }[panel];
    if (shortcut) {
      // Dispatch Alt+N keyboard shortcut
      document.dispatchEvent(
        new KeyboardEvent("keydown", {
          key: String(shortcut),
          altKey: true,
          bubbles: true,
        })
      );
    }

    // Try to find focused CM
    setTimeout(() => {
      const cms = document.querySelectorAll(".CodeMirror");
      for (const cm of cms) {
        if (cm.CodeMirror && cm.classList.contains("CodeMirror-focused")) {
          cm.CodeMirror.setValue(code);
          return;
        }
      }
    }, 200);

    return true;
  }

  /** Check if we're on a CodePen editor page */
  function isEditorPage() {
    return /codepen\.io\/.*(pen|editor\/pen)/.test(window.location.href);
  }

  function hasEditorSurface() {
    if (getEditor("html") || getEditor("css") || getEditor("js")) {
      return true;
    }

    return Boolean(
      document.querySelector("cp-codemirror-editor")
      || document.querySelector(".cm-editor")
      || document.querySelector(".editor-pane .CodeMirror")
      || document.querySelector(".editor-pane .cm-editor")
      || document.querySelector(".code-wrap .CodeMirror")
      || document.querySelector(".code-wrap .cm-editor")
    );
  }

  // ─── Command Handlers ───────────────────────────────────────────────────

  const handlers = {
    /** Ping — health check */
    ping() {
      return { ok: true, url: window.location.href, editor: isEditorPage() && hasEditorSurface() };
    },

    /** Read all three editor panels */
    read_pen() {
      return {
        html: getEditorContent("html"),
        css: getEditorContent("css"),
        js: getEditorContent("js"),
        activeFile: getActiveFileName(),
        openTabs: getOpenEditorTabs().map((tab) => tab.name),
        files: getFileTreeItems().map((item) => item.name),
        url: window.location.href,
      };
    },

    /** Update one or more editor panels */
    update_pen({ html, css, js }) {
      const changed = [];
      if (html !== undefined) { setEditorContent("html", html); changed.push("html"); }
      if (css !== undefined) { setEditorContent("css", css); changed.push("css"); }
      if (js !== undefined) { setEditorContent("js", js); changed.push("js"); }
      return { changed, url: window.location.href };
    },

    /** List files visible in the current CodePen file tree */
    list_files() {
      const files = getFileTreeItems().map((item) => ({
        name: item.name,
        kind: item.kind,
      }));

      return {
        files,
        activeFile: getActiveFileName(),
        openTabs: getOpenEditorTabs().map((tab) => tab.name),
        url: window.location.href,
      };
    },

    /** List open editor tabs inside the current CodePen editor */
    list_open_tabs() {
      return {
        tabs: getOpenEditorTabs().map((tab) => ({
          name: tab.name,
          selected: tab.selected,
        })),
        activeFile: getActiveFileName(),
        url: window.location.href,
      };
    },

    /** Get the current active file */
    get_active_file() {
      return {
        file: getActiveFileName(),
        openTabs: getOpenEditorTabs().map((tab) => tab.name),
        url: window.location.href,
      };
    },

    /** Focus or open a specific file */
    async set_active_file({ file }) {
      const result = await ensureFileFocused(file);
      if (!result.ok) {
        return result;
      }

      return {
        ok: true,
        file: result.file,
        source: result.source,
        openTabs: getOpenEditorTabs().map((tab) => tab.name),
      };
    },

    /** Open a specific file tab */
    async open_file_tab({ file }) {
      return handlers.set_active_file({ file });
    },

    /** Read a specific file by name */
    async read_file({ file }) {
      const focus = await ensureFileFocused(file);
      if (!focus.ok) {
        return focus;
      }

      const editor = getEditorElementForFile(focus.file) || getEditorElementForFile(file);
      if (editor) {
        return {
          file: focus.file,
          content: readEditorElement(editor),
          activeFile: getActiveFileName(),
          url: window.location.href,
        };
      }

      const legacyPanel = getLegacyPanelForFile(file);
      if (legacyPanel) {
        return {
          file: getFileNameForPanel(legacyPanel),
          content: getEditorContent(legacyPanel),
          activeFile: getActiveFileName(),
          url: window.location.href,
        };
      }

      return { error: `Unable to read file: ${file}` };
    },

    /** Update a specific file by name */
    async update_file({ file, content }) {
      const focus = await ensureFileFocused(file);
      if (!focus.ok) {
        return focus;
      }

      const editor = getEditorElementForFile(focus.file) || getEditorElementForFile(file);
      if (editor && writeEditorElement(editor, content)) {
        lastActiveFileName = focus.file;
        return {
          updated: true,
          file: focus.file,
          activeFile: getActiveFileName(),
          url: window.location.href,
        };
      }

      const legacyPanel = getLegacyPanelForFile(file);
      if (legacyPanel && setEditorContent(legacyPanel, content)) {
        lastActiveFileName = getFileNameForPanel(legacyPanel);
        return {
          updated: true,
          file: getFileNameForPanel(legacyPanel),
          activeFile: getActiveFileName(),
          url: window.location.href,
        };
      }

      return { error: `Unable to update file: ${file}` };
    },

    /** Toggle one of the main sidebar panels */
    toggle_panel({ panel, open }) {
      const button = getSidebarButton(panel);
      if (!button) {
        return { error: `Sidebar panel not found: ${panel}` };
      }

      const activeBefore = isSidebarButtonActive(button);
      if (open === undefined || activeBefore !== open) {
        button.click();
      }

      return {
        panel,
        open: isSidebarButtonActive(button),
      };
    },

    /** Return share and preview links that can be derived from the current editor URL */
    copy_share_links() {
      const currentUrl = new URL(window.location.href);
      const previewFrame = document.querySelector("#result, iframe[name='result'], .result-iframe");
      const previewUrl = previewFrame?.src || null;
      const editorUrl = currentUrl.href
        .replace("/full/", "/pen/")
        .replace("/details/", "/pen/")
        .replace("/debug/", "/pen/")
        .replace("/live/", "/pen/");

      const detailsUrl = editorUrl.replace("/pen/", "/details/");
      const fullUrl = editorUrl.replace("/pen/", "/full/");
      const debugUrl = editorUrl.replace("/pen/", "/debug/");
      const liveUrl = previewUrl && /^https?:/i.test(previewUrl)
        ? previewUrl
        : editorUrl.replace("/pen/", "/full/");

      return {
        editor: editorUrl,
        details: detailsUrl,
        full: fullUrl,
        debug: debugUrl,
        preview: liveUrl,
      };
    },

    /** Return the preview URL if one is currently available */
    get_preview_url() {
      const links = handlers.copy_share_links();
      return {
        preview: links.preview,
        editor: links.editor,
      };
    },

    /** Save the pen (Ctrl+S) */
    save_pen() {
      document.dispatchEvent(
        new KeyboardEvent("keydown", {
          key: "s",
          ctrlKey: true,
          bubbles: true,
        })
      );
      return { saved: true, url: window.location.href };
    },

    /** Run / refresh the preview */
    run_preview() {
      // Try the run button first
      const runBtn = document.querySelector(
        'button[title="Run"], button[aria-label="Run"], #run'
      );
      if (runBtn) {
        runBtn.click();
        return { ran: true };
      }
      // Fallback: Ctrl+Enter or Ctrl+R
      document.dispatchEvent(
        new KeyboardEvent("keydown", {
          key: "Enter",
          ctrlKey: true,
          bubbles: true,
        })
      );
      return { ran: true };
    },

    /** Get current URL */
    get_url() {
      return { url: window.location.href };
    },

    /** Navigate to a URL */
    navigate({ url }) {
      window.location.href = url;
      return { navigating: url };
    },

    /** Click the Fork button */
    fork_pen() {
      const btn =
        document.querySelector('button[title="Fork"]') ||
        document.querySelector('[data-action="fork"]') ||
        [...document.querySelectorAll("button")].find((b) =>
          b.textContent?.trim().toLowerCase().includes("fork")
        );
      if (btn) {
        btn.click();
        return { forked: true };
      }
      return { forked: false, error: "Fork button not found" };
    },

    /** Set the pen title */
    set_title({ title }) {
      const el =
        document.querySelector(".pen-title input") ||
        document.querySelector("[data-type='pen-title'] input") ||
        document.querySelector(".title-container input") ||
        document.querySelector("#item-title");
      if (el) {
        el.focus();
        el.value = title;
        el.dispatchEvent(new Event("input", { bubbles: true }));
        el.dispatchEvent(new Event("change", { bubbles: true }));
        return { title };
      }
      return { error: "Title element not found" };
    },

    /** Take a screenshot of the preview iframe */
    async screenshot() {
      const iframe =
        document.querySelector("#result") ||
        document.querySelector('iframe[name="result"]') ||
        document.querySelector(".result-iframe");
      if (!iframe) return { error: "Preview iframe not found" };

      // We can capture the iframe element bounds via canvas from the parent
      // But cross-origin prevents drawImage. Return iframe bounds instead.
      const rect = iframe.getBoundingClientRect();
      return {
        iframe: true,
        x: rect.x,
        y: rect.y,
        width: rect.width,
        height: rect.height,
        note: "Use chrome.tabs.captureVisibleTab in service worker for actual screenshot",
      };
    },

    /** Read console output from CodePen's console panel */
    console_output({ clear }) {
      // Try to open console if not visible
      const toggleBtn =
        document.querySelector('button[title="Console"]') ||
        document.querySelector(".console-toggle") ||
        [...document.querySelectorAll("button")].find((b) =>
          b.textContent?.trim().toLowerCase() === "console"
        );
      if (toggleBtn) toggleBtn.click();

      const panel =
        document.querySelector(".console-output") ||
        document.querySelector(".console-entries") ||
        document.querySelector("#console-output");

      const text = panel ? panel.textContent?.trim() || "(empty)" : "(console panel not found)";

      if (clear && panel) {
        const clearBtn =
          document.querySelector(".console-clear") ||
          [...document.querySelectorAll("button")].find((b) =>
            b.textContent?.trim().toLowerCase() === "clear"
          );
        if (clearBtn) clearBtn.click();
      }

      return { output: text };
    },

    /** Open settings dialog */
    open_settings() {
      const btn =
        document.querySelector('button[title="Settings"]') ||
        document.querySelector(".settings-button") ||
        [...document.querySelectorAll("button")].find((b) =>
          b.textContent?.trim().toLowerCase() === "settings"
        );
      if (btn) {
        btn.click();
        return { opened: true };
      }
      return { opened: false, error: "Settings button not found" };
    },

    /** Change editor layout */
    change_layout({ layout }) {
      const viewBtn =
        document.querySelector('button[title="Change View"]') ||
        document.querySelector(".change-view-button") ||
        [...document.querySelectorAll("button")].find((b) =>
          b.textContent?.trim().toLowerCase().includes("change view")
        );
      if (viewBtn) {
        viewBtn.click();
        // Wait a tick, then click the layout option
        setTimeout(() => {
          const opt =
            document.querySelector(`[data-layout="${layout}"]`) ||
            document.querySelector(`[data-value="${layout}"]`) ||
            [...document.querySelectorAll("button, a")].find((el) =>
              el.textContent?.trim().toLowerCase().includes(layout)
            );
          if (opt) opt.click();
        }, 300);
        return { layout };
      }
      return { error: "Change View button not found" };
    },

    /** Click the export button and attempt .zip export */
    export_pen() {
      const btn =
        document.querySelector('button[title="Export"]') ||
        [...document.querySelectorAll("button")].find((b) =>
          b.textContent?.trim().toLowerCase().includes("export")
        );
      if (btn) {
        btn.click();
        setTimeout(() => {
          const zipBtn =
            [...document.querySelectorAll("button, a")].find((el) =>
              el.textContent?.trim().toLowerCase().includes("export .zip")
            );
          if (zipBtn) zipBtn.click();
        }, 500);
        return { exporting: true };
      }
      return { error: "Export button not found" };
    },
  };

  // ─── Message Listener ───────────────────────────────────────────────────

  chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
    if (msg.type !== "mcp-command") return;

    const { command, args } = msg;
    const handler = handlers[command];

    if (!handler) {
      sendResponse({ error: `Unknown command: ${command}` });
      return;
    }

    try {
      const result = handler(args || {});
      // Handle async handlers
      if (result && typeof result.then === "function") {
        result.then(
          (r) => sendResponse(r),
          (e) => sendResponse({ error: e.message })
        );
        return true; // keep channel open for async
      }
      sendResponse(result);
    } catch (err) {
      sendResponse({ error: err.message });
    }
  });

  document.addEventListener(
    "click",
    (event) => {
      const path = event.composedPath ? event.composedPath() : [];

      const interactive = path.find((node) => {
        if (!(node instanceof Element)) {
          return false;
        }

        return node.matches('[role="tab"], [role="treeitem"], cp-codemirror-editor');
      });

      if (interactive instanceof Element) {
        const name = interactive.matches("cp-codemirror-editor")
          ? getEditorFileName(interactive)
          : normalizeLabel(interactive.textContent || "");

        if (name) {
          lastActiveFileName = name;
        }
      }
    },
    true
  );

  document.addEventListener(
    "focusin",
    (event) => {
      const path = event.composedPath ? event.composedPath() : [];
      const editor = path.find((node) => node instanceof Element && node.matches("cp-codemirror-editor"));
      if (editor instanceof Element) {
        const name = getEditorFileName(editor);
        if (name) {
          lastActiveFileName = name;
        }
      }
    },
    true
  );

  // Announce readiness
  chrome.runtime.sendMessage({
    type: "content-ready",
    url: window.location.href,
    editor: hasEditorSurface(),
  });
})();
