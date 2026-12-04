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
    return normalizeLabel(name).replace(/\\/g, "/").replace(/^\/+/, "").toLowerCase();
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
    const normalizedCandidate = normalizeFileName(candidate);
    const normalizedTarget = normalizeFileName(target);

    return normalizedCandidate === normalizedTarget
      || normalizedCandidate.endsWith(`/${normalizedTarget}`)
      || normalizedTarget.endsWith(`/${normalizedCandidate}`);
  }

  function splitPathSegments(path) {
    return String(path || "")
      .split(/[\\/]+/)
      .map((segment) => normalizeLabel(segment))
      .filter(Boolean);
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

  function setFormControlValue(control, value) {
    if (!control) {
      return;
    }

    const prototype = control instanceof HTMLTextAreaElement
      ? HTMLTextAreaElement.prototype
      : HTMLInputElement.prototype;
    const descriptor = Object.getOwnPropertyDescriptor(prototype, "value");

    if (descriptor?.set) {
      descriptor.set.call(control, value);
    } else {
      control.value = value;
    }
  }

  function updateTextControl(control, value) {
    if (!control) {
      return false;
    }

    setFormControlValue(control, value);
    control.dispatchEvent(new InputEvent("input", { bubbles: true, data: value, inputType: "insertText" }));
    control.dispatchEvent(new Event("change", { bubbles: true }));
    return true;
  }

  function pressEnter(target) {
    if (!target) {
      return;
    }

    target.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true }));
    target.dispatchEvent(new KeyboardEvent("keypress", { key: "Enter", bubbles: true }));
    target.dispatchEvent(new KeyboardEvent("keyup", { key: "Enter", bubbles: true }));
  }

  function getActionLabel(element) {
    return normalizeLabel(
      element?.getAttribute?.("aria-label")
      || element?.getAttribute?.("title")
      || element?.textContent
      || ""
    );
  }

  function findVisibleElements(selectors, root = document) {
    return selectors
      .flatMap((selector) => Array.from(root.querySelectorAll(selector)))
      .filter(isVisible);
  }

  function findVisibleButton(predicate, root = document) {
    return findVisibleElements(["button", "[role='button']", "[role='menuitem']", "a"], root)
      .find((element) => predicate(getActionLabel(element), element)) || null;
  }

  function findVisibleButtonsByText(patterns, root = document) {
    const tests = Array.isArray(patterns) ? patterns : [patterns];
    return findVisibleElements(["button", "[role='button']", "[role='menuitem']", "a"], root)
      .filter((element) => {
        const label = getActionLabel(element);
        return tests.some((pattern) => pattern.test(label));
      });
  }

  function getInlineTreeEditor() {
    return findVisibleElements([
      '[role="tree"] input[type="text"]',
      '[role="tree"] input:not([type])',
      '[role="tree"] [role="textbox"]',
    ]).find((element) => !element.disabled) || null;
  }

  function getFilesTree() {
    return document.querySelector('[role="tree"][aria-label="Files"], [role="tree"]');
  }

  function getFilesPanelHeading() {
    return Array.from(document.querySelectorAll("h1, h2, h3, [role='heading']"))
      .find((element) => isVisible(element) && normalizeLabel(element.textContent || "") === "Files") || null;
  }

  function getFileSearchInput() {
    return findVisibleElements([
      'input[placeholder="Search files..."]',
      'input[type="search"]',
      'input[aria-label="Search Files"]',
    ]).find((element) => !element.disabled) || null;
  }

  function getOmnibarInput() {
    return findVisibleElements([
      'input[data-test-id="omnibar-input"]',
      '#Omnibar',
      'input[placeholder="Search Files, Settings & more..."]',
    ]).find((element) => !element.disabled) || null;
  }

  function getOmnibarResults() {
    return Array.from(document.querySelectorAll('[role="option"], [data-test-id*="omnibar-results-item"]'))
      .filter(isVisible)
      .map((element) => ({
        label: normalizeLabel(element.textContent || ""),
        element,
      }))
      .filter((item) => Boolean(item.label));
  }

  function dismissTransientUi() {
    const omnibar = getOmnibarInput();
    if (omnibar) {
      omnibar.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
      omnibar.dispatchEvent(new KeyboardEvent("keyup", { key: "Escape", bubbles: true }));
    }

    const closeButtons = findVisibleButtonsByText([/^Close$/i]);
    for (const button of closeButtons) {
      const modal = button.closest("dialog, [role='dialog']");
      if (modal) {
        button.click();
      }
    }
  }

  function getVisibleModal(predicate) {
    return Array.from(document.querySelectorAll("dialog, [role='dialog']"))
      .filter(isVisible)
      .find((element) => predicate(normalizeLabel(element.textContent || ""), element)) || null;
  }

  function getSettingsModal() {
    return getVisibleModal((text) => text.includes("Settings"));
  }

  function findFieldGroup(root, label) {
    const normalized = normalizeFileName(label);
    return Array.from(root.querySelectorAll("div, section, form, [role='group']"))
      .filter(isVisible)
      .find((element) => normalizeFileName(element.textContent || "").includes(normalized)
        && element.querySelector("input, textarea, [contenteditable='true'], [role='textbox']")) || null;
  }

  function getEditableControl(root) {
    if (!root) {
      return null;
    }

    return root.querySelector("textarea, input:not([type='search']):not([type='radio']):not([type='file']), [contenteditable='true'], [role='textbox']");
  }

  function readEditableValue(control) {
    if (!control) {
      return null;
    }

    if (typeof control.value === "string") {
      return control.value;
    }

    return control.textContent || "";
  }

  function writeEditableValue(control, value) {
    if (!control) {
      return false;
    }

    if (control instanceof HTMLInputElement || control instanceof HTMLTextAreaElement) {
      return updateTextControl(control, value);
    }

    control.textContent = value;
    control.dispatchEvent(new InputEvent("input", { bubbles: true, data: value, inputType: "insertText" }));
    control.dispatchEvent(new Event("change", { bubbles: true }));
    return true;
  }

  function getTemplates() {
    return Array.from(document.querySelectorAll('a[href*="template="]'))
      .filter(isVisible)
      .map((element) => {
        const href = element.href || element.getAttribute("href") || "";
        const templateId = new URL(href, window.location.origin).searchParams.get("template");
        return {
          name: normalizeLabel(element.textContent || ""),
          href,
          templateId,
        };
      })
      .filter((item) => item.name && item.href);
  }

  function getPenTitle() {
    const selectors = [
      ".PenEditorHeaderTitleAndAuthor_penTitle__B83jg",
      ".PenEditorHeaderTitleAndAuthor_title__PdDUD",
      ".PenEditorHeader_title__FR0EX h1",
      "header h1",
    ];

    for (const selector of selectors) {
      const element = document.querySelector(selector);
      if (element && isVisible(element)) {
        const text = normalizeLabel(element.textContent || "");
        if (text) {
          return text;
        }
      }
    }

    return null;
  }

  function getAssetsRoot() {
    const candidates = Array.from(document.querySelectorAll("div, section, aside"))
      .filter(isVisible)
      .filter((element) => {
        const heading = Array.from(element.querySelectorAll("h1, h2, h3, [role='heading']"))
          .find((node) => isVisible(node) && normalizeLabel(node.textContent || "") === "Assets");
        return Boolean(heading) && Boolean(element.querySelector('[role="tablist"]'));
      })
      .sort((left, right) => left.textContent.length - right.textContent.length);

    return candidates[0] || null;
  }

  function getBlockCards() {
    return Array.from(document.querySelectorAll('[data-test-id^="block-card-"]'))
      .filter(isVisible)
      .map((element) => {
        const testId = element.getAttribute("data-test-id") || "";
        const byTestId = testId.replace(/^block-card-/, "");
        const name = normalizeLabel(byTestId || element.textContent || "");

        return {
          name,
          element,
          testId,
        };
      })
      .filter((item) => item.name && !/^block-card-icon/i.test(item.testId));
  }

  function getAssetTabs(root = document) {
    return Array.from(root.querySelectorAll('[role="tab"]'))
      .filter(isVisible)
      .map((element) => ({
        name: normalizeLabel(element.textContent || ""),
        selected: element.getAttribute("aria-selected") === "true",
      }))
      .filter((item) => /your files|packages|photos|icons|fonts|colors|patterns/i.test(item.name));
  }

  function getAssetLinks(root = document) {
    return Array.from(root.querySelectorAll("a"))
      .filter(isVisible)
      .map((element) => ({
        name: normalizeLabel(element.textContent || ""),
        href: element.href || element.getAttribute("href") || null,
      }))
      .filter((item) => {
        if (!item.href) {
          return false;
        }

        if (/codepen\.io\/features\/pro/i.test(item.href)) {
          return false;
        }

        return /assets\.codepen\.io|cpwebassets|cdn/i.test(item.href);
      });
  }

  function getCommentThreads() {
    return Array.from(document.querySelectorAll("article, li, [data-comment-id], [class*='comment']"))
      .filter(isVisible)
      .map((element) => normalizeLabel(element.textContent || ""))
      .filter((text) => text && text.length > 6)
      .filter((text, index, list) => list.indexOf(text) === index);
  }

  function getPrivacyOptions() {
    return Array.from(document.querySelectorAll('input[name="privacy-option"]'))
      .map((input) => {
        const container = input.closest("[role='radio']")
          || input.closest("label")
          || input.parentElement?.closest("[role='radio']")
          || input.parentElement;
        const rawLabel = normalizeLabel(container?.textContent || "");
        const label = rawLabel
          .replace(/;/g, " ")
          .replace(/\b(PRO|More Information)\b/gi, "")
          .replace(/\s+/g, " ")
          .trim()
          .match(/^(Public|Private|Password Protected|Collaborators Only)\b/i)?.[1] || rawLabel;

        return {
          label,
          checked: input.checked,
          disabled: input.disabled,
          input,
        };
      })
      .filter((item) => item.label);
  }

  function getCollaboratorNames() {
    return Array.from(document.querySelectorAll("[data-collaborator], [class*='collaborator'], [class*='avatar'] + span"))
      .filter(isVisible)
      .map((element) => normalizeLabel(element.textContent || ""))
      .filter(Boolean)
      .filter((name, index, list) => list.indexOf(name) === index);
  }

  function getDeploymentButtons() {
    return findVisibleButtonsByText([/deploy/i, /save/i]);
  }

  function clickCreationRoot() {
    const heading = getFilesPanelHeading();
    if (heading) {
      heading.click();
      return true;
    }

    const tree = getFilesTree();
    if (tree) {
      tree.click();
      return true;
    }

    return false;
  }

  async function selectTreeItem(item) {
    if (!item?.element) {
      return false;
    }

    const button = item.element.querySelector("button") || item.element;
    button.click();
    await wait(120);
    return true;
  }

  async function ensureFolderExpanded(item) {
    if (!item || item.kind !== "folder") {
      return false;
    }

    if (item.element.getAttribute("aria-expanded") === "false") {
      await selectTreeItem(item);
      await wait(150);
    }

    return item.element.getAttribute("aria-expanded") === "true" || item.element.getAttribute("aria-expanded") === null;
  }

  async function selectCreationParent(folderName) {
    if (!folderName) {
      clickCreationRoot();
      await wait(80);
      return true;
    }

    const folder = findTreeItem(folderName);
    if (!folder) {
      return false;
    }

    await selectTreeItem(folder);
    await ensureFolderExpanded(folder);
    return true;
  }

  async function ensureFolderPath(folderPath) {
    const segments = splitPathSegments(folderPath);
    let currentPath = [];

    for (const segment of segments) {
      currentPath.push(segment);
      let folder = findTreeItem(segment);

      if (!folder) {
        const parentName = currentPath.length > 1 ? currentPath[currentPath.length - 2] : null;
        await selectCreationParent(parentName);
        const created = await createTreeEntry("folder", segment, { parent: parentName });
        if (!created.ok) {
          return created;
        }
        folder = findTreeItem(segment);
      }

      if (!folder) {
        return { ok: false, error: `Folder not found after create: ${segment}` };
      }

      await selectTreeItem(folder);
      await ensureFolderExpanded(folder);
    }

    return {
      ok: true,
      folder: segments[segments.length - 1] || null,
    };
  }

  async function ensurePanelOpen(panel) {
    dismissTransientUi();
    await wait(50);

    const button = getSidebarButton(panel);
    if (!button) {
      return { ok: false, error: `Sidebar panel not found: ${panel}` };
    }

    if (!isSidebarButtonActive(button)) {
      button.click();
      await wait(150);
    }

    return { ok: true, panel };
  }

  async function createTreeEntry(kind, path, options = {}) {
    const ensured = await ensurePanelOpen("files");
    if (!ensured.ok) {
      return ensured;
    }

    if (/[\\/]/.test(path)) {
      return {
        ok: false,
        error: `Nested ${kind} paths are not supported by the current inline create flow: ${path}`,
      };
    }

    await selectCreationParent(options.parent || null);

    const createButton = kind === "folder"
      ? findVisibleButton((label) => label === "Create New Folder")
      : document.querySelector('[data-test-id="create-new-file-button"]') || findVisibleButton((label) => label === "Create New File");

    if (!createButton || !isVisible(createButton)) {
      return { ok: false, error: `Create ${kind} control not found` };
    }

    createButton.click();
    await wait(150);

    const input = getInlineTreeEditor();
    if (!input) {
      return { ok: false, error: `Unable to find inline ${kind} editor` };
    }

    input.focus();
    updateTextControl(input, path);
    pressEnter(input);
    await wait(300);

    const created = getFileTreeItems().find((item) => item.kind === kind && matchesFileName(item.name, path));

    if (!created) {
      return {
        ok: false,
        error: `Create ${kind} did not produce a visible tree entry: ${path}`,
        files: getFileTreeItems().map((item) => ({ name: item.name, kind: item.kind })),
      };
    }

    return {
      ok: true,
      kind,
      path: created.name,
      files: getFileTreeItems().map((item) => ({ name: item.name, kind: item.kind })),
    };
  }

  async function openOmnibar(query) {
    const button = document.querySelector('[data-test-id="omnibar-button"]')
      || findVisibleButton((label) => /search files, settings/i.test(label));

    if (!button) {
      return { ok: false, error: "Omnibar button not found" };
    }

    button.click();
    await wait(150);

    const input = getOmnibarInput();
    if (!input) {
      return { ok: false, error: "Omnibar input not found" };
    }

    input.focus();
    updateTextControl(input, query);
    await wait(250);

    return {
      ok: true,
      input,
      results: getOmnibarResults(),
    };
  }

  async function openFileContextMenu(file) {
    const ensured = await ensurePanelOpen("files");
    if (!ensured.ok) {
      return ensured;
    }

    const treeItem = findTreeItem(file);
    if (!treeItem) {
      return { ok: false, error: `File not found: ${file}` };
    }

    const existingMenus = new Set(
      Array.from(document.querySelectorAll('[role="menu"]'))
        .filter((element) => isVisible(element))
        .map((element) => element.id || element.textContent || "")
    );

    const trigger = treeItem.element.querySelector("[title]")
      || treeItem.element.querySelector(".Draggable_root__6Z_21")
      || treeItem.element.querySelector("button")
      || treeItem.element;
    const rect = trigger.getBoundingClientRect();
    trigger.dispatchEvent(new MouseEvent("contextmenu", {
      bubbles: true,
      cancelable: true,
      button: 2,
      clientX: rect.left + Math.min(8, Math.max(4, rect.width / 4)),
      clientY: rect.top + Math.min(8, Math.max(4, rect.height / 2)),
      view: window,
    }));
    await wait(150);

    const menu = Array.from(document.querySelectorAll('[role="menu"]'))
      .filter((element) => isVisible(element))
      .find((element) => {
        const key = element.id || element.textContent || "";
        const text = normalizeLabel(element.textContent || "");
        return !existingMenus.has(key) && /rename|delete|new file|new folder|duplicate|copy relative path/i.test(text);
      })
      || Array.from(document.querySelectorAll('[role="menu"]'))
        .filter((element) => isVisible(element))
        .find((element) => /rename|delete|new file|new folder|duplicate|copy relative path/i.test(normalizeLabel(element.textContent || "")));

    const actions = menu
      ? Array.from(menu.querySelectorAll("button, [role='menuitem']"))
        .filter(isVisible)
        .map((element) => ({
          label: getActionLabel(element),
          element,
        }))
      : [];

    return actions.length > 0
      ? { ok: true, actions }
      : { ok: false, error: `Context actions not available for ${file}` };
  }

  async function performContextAction(file, patterns) {
    const menu = await openFileContextMenu(file);
    if (!menu.ok) {
      return menu;
    }

    const action = menu.actions.find((item) => patterns.some((pattern) => pattern.test(item.label)));
    if (!action) {
      return {
        ok: false,
        error: `Action not available for ${file}`,
        availableActions: menu.actions.map((item) => item.label),
      };
    }

    action.element.click();
    await wait(150);
    return { ok: true, action: action.label };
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
      .filter((element) => {
        const tablist = element.closest('[role="tablist"]');
        const label = normalizeLabel(tablist?.getAttribute("aria-label") || tablist?.textContent || "");
        return /editor tabs/i.test(label) || element.closest("[data-tour='editor-tab']") || element.className?.includes("EditorTab_root");
      })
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
      .map((element) => {
        const titleNode = element.querySelector("[title]");
        const buttonNode = element.querySelector("button");
        const rawName = titleNode?.getAttribute("title") || buttonNode?.textContent || element.textContent || "";

        return {
          name: normalizeLabel(rawName),
          kind: element.getAttribute("aria-expanded") !== null ? "folder" : "file",
          element,
        };
      })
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

  // CodePen's <cp-codemirror-editor> exposes the CM6 EditorView either directly
  // on `.editorView` or wrapped one level deeper at `.editorView.view`. Try
  // both, plus a couple of other names some forks have used.
  function getCmView(editor) {
    if (!editor) return null;
    const candidates = [
      editor.editorView?.view,
      editor.editorView,
      editor.cmView,
      editor.cm,
    ];
    for (const view of candidates) {
      if (view?.state?.doc && typeof view.state.doc.toString === "function") {
        return view;
      }
    }
    return null;
  }

  function readEditorElement(editor) {
    if (!editor) {
      return "";
    }

    const view = getCmView(editor);
    if (view) {
      return view.state.doc.toString();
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

    const view = getCmView(editor);
    if (view && typeof view.dispatch === "function") {
      view.dispatch({
        changes: {
          from: 0,
          to: view.state.doc.length,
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

    // Nothing was verifiably written; report failure so callers don't claim success.
    return false;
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
      if (html !== undefined && setEditorContent("html", html)) changed.push("html");
      if (css !== undefined && setEditorContent("css", css)) changed.push("css");
      if (js !== undefined && setEditorContent("js", js)) changed.push("js");
      return { changed, url: window.location.href };
    },

    /** List files visible in the current CodePen file tree */
    async list_files() {
      const ensured = await ensurePanelOpen("files");
      if (!ensured.ok) {
        return ensured;
      }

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

    /** Close a specific file tab */
    close_file_tab({ file }) {
      const tab = findOpenTab(file);
      if (!tab) {
        return { error: `Open tab not found: ${file}` };
      }

      const closeButton = tab.element.querySelector('[aria-label="Close tab"]');
      if (!closeButton) {
        return { error: `Close control not found for tab: ${file}` };
      }

      closeButton.click();
      return {
        closed: true,
        file: tab.name,
        openTabs: getOpenEditorTabs().map((item) => item.name),
      };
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

    /** Create a new file in the file tree */
    async create_file({ path, content }) {
      const segments = splitPathSegments(path);
      if (segments.length === 0) {
        return { ok: false, error: "File path is required" };
      }

      const fileName = segments[segments.length - 1];
      const folderPath = segments.slice(0, -1).join("/");

      if (folderPath) {
        const ensuredFolder = await ensureFolderPath(folderPath);
        if (!ensuredFolder.ok) {
          return ensuredFolder;
        }
      }

      const result = await createTreeEntry("file", fileName, { parent: folderPath ? segments[segments.length - 2] : null });
      if (!result.ok) {
        return result;
      }

      if (typeof content === "string") {
        await wait(150);
        return handlers.update_file({ file: fileName, content });
      }

      return {
        ...result,
        path,
      };
    },

    /** Create a new folder in the file tree */
    async create_folder({ path }) {
      const segments = splitPathSegments(path);
      if (segments.length === 0) {
        return { ok: false, error: "Folder path is required" };
      }

      if (segments.length === 1) {
        return createTreeEntry("folder", segments[0]);
      }

      return ensureFolderPath(path);
    },

    /** Rename a file via the file-tree context menu when available */
    async rename_file({ file, nextName }) {
      const action = await performContextAction(file, [/rename/i]);
      if (!action.ok) {
        return action;
      }

      const input = getInlineTreeEditor();
      if (!input) {
        return { error: `Rename input not found for ${file}` };
      }

      input.focus();
      updateTextControl(input, nextName);
      input.blur();
      const outside = getFilesPanelHeading() || getFilesTree() || document.body;
      outside.click();
      await wait(300);

      const renamed = getFileTreeItems().find((item) => matchesFileName(item.name, nextName));
      if (!renamed) {
        return {
          ok: false,
          error: `Rename did not produce a visible tree entry: ${nextName}`,
          files: getFileTreeItems().map((item) => ({ name: item.name, kind: item.kind })),
        };
      }

      return {
        renamed: true,
        from: file,
        to: renamed.name,
        files: getFileTreeItems().map((item) => ({ name: item.name, kind: item.kind })),
      };
    },

    /** Delete a file via the file-tree context menu when available */
    async delete_file({ file }) {
      const action = await performContextAction(file, [/delete/i, /remove/i]);
      if (!action.ok) {
        return action;
      }

      const confirm = findVisibleButton((label) => /delete|remove|confirm|yes/i.test(label));
      if (confirm) {
        confirm.click();
        await wait(200);
      }

      return {
        deleted: !findTreeItem(file),
        file,
        files: getFileTreeItems().map((item) => ({ name: item.name, kind: item.kind })),
      };
    },

    /** Move a file using the context menu if CodePen exposes a move action */
    async move_file({ file, destination }) {
      const segments = splitPathSegments(destination);
      if (segments.length === 0) {
        return { error: "Destination path is required" };
      }

      const destinationFolder = segments.length > 1 ? segments[segments.length - 2] : segments[0];
      const sourceItem = findTreeItem(file);
      if (!sourceItem) {
        return { error: `File not found: ${file}` };
      }

      const targetFolder = findTreeItem(destinationFolder);
      if (!targetFolder || targetFolder.kind !== "folder") {
        return { error: `Destination folder not found: ${destinationFolder}` };
      }

      const sourceNode = sourceItem.element.querySelector("[title]") || sourceItem.element.querySelector(".Draggable_root__6Z_21") || sourceItem.element;
      const targetNode = targetFolder.element.querySelector("[title]") || targetFolder.element.querySelector("button") || targetFolder.element;

      const dataTransfer = new DataTransfer();
      const dragEvents = ["dragstart", "dragenter", "dragover", "drop", "dragend"];
      for (const eventName of dragEvents) {
        const target = eventName === "dragenter" || eventName === "dragover" || eventName === "drop"
          ? targetNode
          : sourceNode;
        target.dispatchEvent(new DragEvent(eventName, {
          bubbles: true,
          cancelable: true,
          dataTransfer,
        }));
      }
      await wait(300);

      return {
        moved: true,
        file,
        destination,
        files: getFileTreeItems().map((item) => ({ name: item.name, kind: item.kind })),
      };
    },

    /** Search the visible file tree */
    async search_files({ query }) {
      const ensured = await ensurePanelOpen("files");
      if (!ensured.ok) {
        return ensured;
      }

      const input = getFileSearchInput();
      if (!input) {
        return { error: "File search input not found" };
      }

      input.focus();
      updateTextControl(input, query);
      await wait(150);

      const matches = getFileTreeItems()
        .filter((item) => normalizeFileName(item.name).includes(normalizeFileName(query)))
        .map((item) => ({ name: item.name, kind: item.kind }));

      return {
        query,
        matches,
      };
    },

    /** List templates shown in the Files sidebar */
    async list_templates() {
      const ensured = await ensurePanelOpen("files");
      if (!ensured.ok) {
        return ensured;
      }

      return {
        templates: getTemplates(),
      };
    },

    /** Navigate to a named template */
    async use_template({ template }) {
      const ensured = await ensurePanelOpen("files");
      if (!ensured.ok) {
        return ensured;
      }

      const match = getTemplates().find((item) => {
        return matchesFileName(item.name, template)
          || normalizeFileName(item.templateId || "") === normalizeFileName(template);
      });

      if (!match) {
        return { error: `Template not found: ${template}` };
      }

      window.location.href = match.href;
      return {
        applied: true,
        template: match,
      };
    },

    /** List blocks visible in the Blocks sidebar */
    async list_blocks() {
      const ensured = await ensurePanelOpen("blocks");
      if (!ensured.ok) {
        return ensured;
      }

      return {
        blocks: getBlockCards().map((item) => ({ name: item.name })),
      };
    },

    /** Search visible block cards by name */
    async search_blocks({ query }) {
      const result = await handlers.list_blocks();
      if (result.error) {
        return result;
      }

      return {
        query,
        matches: result.blocks.filter((item) => normalizeFileName(item.name).includes(normalizeFileName(query))),
      };
    },

    /** Click a block card to insert or activate it */
    async insert_block({ block }) {
      const ensured = await ensurePanelOpen("blocks");
      if (!ensured.ok) {
        return ensured;
      }

      const match = getBlockCards().find((item) => matchesFileName(item.name, block));
      if (!match) {
        return { error: `Block not found: ${block}` };
      }

      match.element.click();
      return {
        inserted: true,
        block: match.name,
      };
    },

    /** List the current asset panel state */
    async list_assets() {
      const ensured = await ensurePanelOpen("assets");
      if (!ensured.ok) {
        return ensured;
      }

      await wait(300);

      const root = getAssetsRoot();
      const assetText = normalizeLabel(root?.textContent || "");
      const upgradeRequired = /asset uploading is a .*feature/i.test(assetText);

      if (!root) {
        return {
          tabs: [],
          assets: [],
          upgradeRequired: false,
          error: "Assets panel root not found",
        };
      }

      return {
        tabs: getAssetTabs(root),
        assets: upgradeRequired ? [] : getAssetLinks(root),
        upgradeRequired,
      };
    },

    /** Asset upload is gated by the current UI/account state */
    async upload_asset({ path }) {
      const result = await handlers.list_assets();
      if (result.error) {
        return result;
      }

      if (result.upgradeRequired) {
        return { error: `Asset upload is not available for the current CodePen account: ${path}` };
      }

      const fileInput = findVisibleElements(['input[type="file"]']).find((element) => !element.disabled) || null;
      if (!fileInput) {
        return { error: `Asset upload control not found for ${path}` };
      }

      return { error: "Asset upload requires direct file chooser access and is not available through the current content script." };
    },

    /** Return the first visible asset URL or a named match */
    async copy_asset_url({ asset }) {
      const result = await handlers.list_assets();
      if (result.error) {
        return result;
      }

      const match = asset
        ? result.assets.find((item) => matchesFileName(item.name, asset) || normalizeFileName(item.href || "").includes(normalizeFileName(asset)))
        : result.assets[0];

      if (!match) {
        return { error: asset ? `Asset not found: ${asset}` : "No visible asset URL found" };
      }

      return {
        asset: match.name || asset || null,
        url: match.href,
      };
    },

    /** Delete a named asset if the UI exposes a delete action */
    async delete_asset({ asset }) {
      const result = await handlers.list_assets();
      if (result.error) {
        return result;
      }

      if (result.upgradeRequired) {
        return { error: `Asset deletion is not available for the current CodePen account: ${asset}` };
      }

      return { error: `Delete action not available for asset: ${asset}` };
    },

    /** Read current privacy settings */
    async get_privacy_settings() {
      const ensured = await ensurePanelOpen("privacy");
      if (!ensured.ok) {
        return ensured;
      }

      return {
        options: getPrivacyOptions().map((item) => ({
          label: item.label,
          checked: item.checked,
          disabled: item.disabled,
        })),
      };
    },

    /** Change privacy setting if the option is enabled */
    async set_privacy_settings({ privacy }) {
      const result = await handlers.get_privacy_settings();
      if (result.error) {
        return result;
      }

      const option = getPrivacyOptions().find((item) => normalizeFileName(item.label).includes(normalizeFileName(privacy)));
      if (!option) {
        return { error: `Privacy option not found: ${privacy}` };
      }

      if (option.disabled) {
        return { error: `Privacy option is disabled for the current account: ${option.label}` };
      }

      option.input.click();
      return handlers.get_privacy_settings();
    },

    /** List currently visible collaborators */
    async list_collaborators() {
      const ensured = await ensurePanelOpen("privacy");
      if (!ensured.ok) {
        return ensured;
      }

      return {
        collaborators: getCollaboratorNames(),
      };
    },

    /** Collaborator invites are gated by the current account */
    async invite_collaborator({ collaborator }) {
      const result = await handlers.list_collaborators();
      if (result.error) {
        return result;
      }

      const inviteButton = findVisibleButton((label) => /invite|add collaborator|upgrade to invite/i.test(label));
      if (!inviteButton) {
        return { error: `Invite control not found for collaborator: ${collaborator}` };
      }

      if (/upgrade to invite/i.test(getActionLabel(inviteButton))) {
        return { error: `Collaborator invites are not available for the current account: ${collaborator}` };
      }

      return { error: `Invite flow requires additional UI automation and is not available yet for ${collaborator}` };
    },

    /** Removing collaborators is only possible when collaborator controls are visible */
    async remove_collaborator({ collaborator }) {
      const result = await handlers.list_collaborators();
      if (result.error) {
        return result;
      }

      return { error: `Remove collaborator control not found for ${collaborator}` };
    },

    /** Read visible pen details */
    async get_pen_details() {
      const title = getPenTitle();
      const detailsButton = getSidebarButton("details");
      if (detailsButton && !isSidebarButtonActive(detailsButton)) {
        detailsButton.click();
        await wait(150);
      }

      const detailText = normalizeLabel(document.body.textContent || "");
      const descriptionMatch = /No description\.|Pens with descriptions are more helpful and easier to find\./i.test(detailText)
        ? null
        : null;

      return {
        title,
        description: descriptionMatch,
        hasDescription: !/No description\./i.test(detailText),
        hasTags: !/No tags\./i.test(detailText),
        comments: getCommentThreads(),
      };
    },

    /** Update editable pen details through the Settings modal when available */
    async set_pen_details({ title, description, tags }) {
      const settingsButton = getSidebarButton("settings");
      if (!settingsButton) {
        return { error: "Settings panel not found" };
      }

      settingsButton.click();
      await wait(200);

      const modal = getSettingsModal();
      if (!modal) {
        return { error: "Settings modal did not open" };
      }

      const changes = [];
      const warnings = [];

      if (typeof title === "string") {
        const titleGroup = findFieldGroup(modal, "Pen Title");
        const titleControl = getEditableControl(titleGroup);
        if (writeEditableValue(titleControl, title)) {
          changes.push("title");
        } else {
          warnings.push("Unable to locate Pen Title field");
        }
      }

      if (typeof description === "string") {
        const descriptionGroup = findFieldGroup(modal, "Pen Description");
        const descriptionControl = getEditableControl(descriptionGroup);
        if (writeEditableValue(descriptionControl, description)) {
          changes.push("description");
        } else {
          warnings.push("Unable to locate Pen Description field");
        }
      }

      if (Array.isArray(tags)) {
        const tagsGroup = findFieldGroup(modal, "Tags");
        const tagsControl = getEditableControl(tagsGroup);
        if (tagsControl?.disabled) {
          warnings.push("Tags cannot be changed until the pen is saved");
        } else if (writeEditableValue(tagsControl, tags.join(", "))) {
          changes.push("tags");
        } else {
          warnings.push("Unable to locate Tags field");
        }
      }

      return {
        updated: changes,
        warnings,
      };
    },

    /** List visible comments in the current details/comments surface */
    async list_comments() {
      const ensured = await ensurePanelOpen("details");
      if (!ensured.ok) {
        return ensured;
      }

      return {
        comments: getCommentThreads(),
      };
    },

    /** Add a comment when a composer is visible */
    async add_comment({ text }) {
      const result = await handlers.list_comments();
      if (result.error) {
        return result;
      }

      const composer = findVisibleElements(["textarea", "[contenteditable='true']", "[role='textbox']"])
        .find((element) => /comment|reply/i.test(getActionLabel(element.closest("section, div, form") || element)) || element.tagName === "TEXTAREA") || null;

      if (!composer) {
        return { error: `Comment composer not found for text: ${text}` };
      }

      if (!writeEditableValue(composer, text)) {
        return { error: "Unable to write comment text" };
      }

      const submit = findVisibleButton((label) => /comment|reply|post|send/i.test(label));
      if (!submit) {
        return { error: "Comment submit button not found" };
      }

      submit.click();
      await wait(200);
      return handlers.list_comments();
    },

    /** Reply to a comment thread when reply controls are visible */
    async reply_to_comment({ text }) {
      return handlers.add_comment({ text });
    },

    /** Read deployment state from the sidebar */
    async get_deployment_status() {
      const ensured = await ensurePanelOpen("deployment");
      if (!ensured.ok) {
        return ensured;
      }

      const deploymentText = normalizeLabel(document.body.textContent || "");
      const deployButton = findVisibleButton((label) => /save & deploy|deploy/i.test(label));

      return {
        ready: Boolean(deployButton),
        upgradeRequired: /Deployment PRO/i.test(deploymentText) || /Upgrade/i.test(getActionLabel(deployButton)),
        text: deploymentText,
      };
    },

    /** Trigger deployment when the button is available */
    async deploy_project() {
      const status = await handlers.get_deployment_status();
      if (status.error) {
        return status;
      }

      const deployButton = findVisibleButton((label) => /save & deploy|deploy/i.test(label));
      if (!deployButton) {
        return { error: "Deploy button not found" };
      }

      deployButton.click();
      await wait(200);
      return handlers.get_deployment_status();
    },

    /** Search CodePen's omnibar for files, settings, and commands */
    async search_workspace({ query }) {
      const omnibar = await openOmnibar(query);
      if (!omnibar.ok) {
        return omnibar;
      }

      return {
        query,
        results: omnibar.results.map((item) => ({ label: item.label })),
      };
    },

    /** Run an editor command via the omnibar when the command is visible */
    async run_editor_command({ command }) {
      const omnibar = await openOmnibar(command);
      if (!omnibar.ok) {
        return omnibar;
      }

      const match = omnibar.results.find((item) => normalizeFileName(item.label).includes(normalizeFileName(command)));
      if (!match) {
        return {
          error: `Command not found: ${command}`,
          results: omnibar.results.map((item) => item.label),
        };
      }

      match.element.click();
      return {
        ran: true,
        command: match.label,
      };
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
        viewportWidth: window.innerWidth,
        viewportHeight: window.innerHeight,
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
