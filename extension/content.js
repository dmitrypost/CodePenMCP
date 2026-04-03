// ─── CodePen MCP Content Script ─────────────────────────────────────────────
// Injected into codepen.io/*/pen/* pages. Executes commands from the
// service worker and returns results. Has direct DOM access to CodePen.

(() => {
  "use strict";

  // ─── Editor Helpers ─────────────────────────────────────────────────────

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

  function readCodeMirrorDom(root) {
    const cm5 = root.querySelector(".CodeMirror");
    if (cm5 && cm5.CodeMirror) {
      return cm5.CodeMirror.getValue();
    }

    const cm6 = root.querySelector(".cm-editor");
    if (cm6) {
      const lines = Array.from(cm6.querySelectorAll(".cm-line"))
        .map((line) => line.textContent || "");
      if (lines.length > 0) {
        return lines.join("\n");
      }

      const content = cm6.querySelector(".cm-content");
      if (content) {
        return content.textContent || "";
      }
    }

    const textarea = root.querySelector("textarea");
    if (textarea && typeof textarea.value === "string") {
      return textarea.value;
    }

    return "";
  }

  /** Get editor content from a panel */
  function getEditorContent(panel) {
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
      const content = readCodeMirrorDom(root);
      if (content) {
        return content;
      }
    }

    return "";
  }

  /** Set editor content for a panel */
  function setEditorContent(panel, code) {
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
      document.querySelector(".editor-pane .CodeMirror")
      || document.querySelector(".editor-pane .cm-editor")
      || document.querySelector(".code-wrap .CodeMirror")
      || document.querySelector(".code-wrap .cm-editor")
    );
  }

  // ─── Command Handlers ───────────────────────────────────────────────────

  const handlers = {
    /** Ping — health check */
    ping() {
      return { ok: true, url: window.location.href, editor: isEditorPage() };
    },

    /** Read all three editor panels */
    read_pen() {
      return {
        html: getEditorContent("html"),
        css: getEditorContent("css"),
        js: getEditorContent("js"),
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

  // Announce readiness
  chrome.runtime.sendMessage({
    type: "content-ready",
    url: window.location.href,
    editor: hasEditorSurface(),
  });
})();
