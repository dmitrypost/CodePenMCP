// Paste this whole IIFE into the DevTools console of the CodePen project-pen tab.
// It probes editor mounts, attempts every known content-extraction strategy,
// and dumps a JSON summary plus a copy() of the result for easy sharing.
(() => {
  function summarize(node) {
    if (!node) return null;
    const view = node.editorView?.view ?? node.editorView ?? node.cmView ?? node.cm;
    return {
      tag: node.tagName?.toLowerCase(),
      id: node.id || null,
      class: typeof node.className === "string" ? node.className.slice(0, 100) : null,
      dataTestId: node.getAttribute?.("data-test-id") || null,
      dataPanel: node.getAttribute?.("data-panel") || null,
      ariaLabel: node.getAttribute?.("aria-label") || null,
      role: node.getAttribute?.("role") || null,
      hidden: node.hasAttribute?.("hidden") || false,
      hasShadow: !!node.shadowRoot,
      hasEditorView: !!(view && view.state && view.state.doc),
      docLength: view?.state?.doc?.length ?? null,
      textLength: (node.textContent || "").length,
    };
  }

  function readCM6(host) {
    const view = host?.editorView?.view ?? host?.editorView ?? host?.cmView ?? host?.cm;
    return view?.state?.doc ? view.state.doc.toString() : null;
  }

  function readDom(root) {
    if (!root) return null;
    const cm5 = root.querySelector?.(".CodeMirror");
    if (cm5?.CodeMirror) return cm5.CodeMirror.getValue();
    const cm6 = root.querySelector?.(".cm-editor");
    if (cm6) {
      const lines = Array.from(cm6.querySelectorAll(".cm-line")).map((l) => l.textContent || "");
      if (lines.length) return lines.join("\n");
      const content = cm6.querySelector(".cm-content");
      if (content) return content.textContent || "";
    }
    return null;
  }

  function readBest(host) {
    return (
      readCM6(host) ??
      readDom(host) ??
      (host.shadowRoot ? readDom(host.shadowRoot) : null)
    );
  }

  const cpCm = Array.from(document.querySelectorAll("cp-codemirror-editor"));
  const cmEditor = Array.from(document.querySelectorAll(".cm-editor"));
  const cmContent = Array.from(document.querySelectorAll(".cm-content"));
  const monaco = Array.from(document.querySelectorAll(".monaco-editor"));
  const tabpanels = Array.from(document.querySelectorAll('[role="tabpanel"]'));
  const dataPanel = Array.from(document.querySelectorAll("[data-panel]"));

  const result = {
    url: location.href,
    counts: {
      cpCodemirrorEditor: cpCm.length,
      cmEditor: cmEditor.length,
      cmContent: cmContent.length,
      monaco: monaco.length,
      tabpanels: tabpanels.length,
      dataPanel: dataPanel.length,
    },
    cpEditors: window.CP?.editors ? Object.keys(window.CP.editors) : null,
    cpCm: cpCm.map(summarize),
    cmEditorSamples: cmEditor.slice(0, 3).map(summarize),
    monaco: monaco.map(summarize),
    dataPanel: dataPanel.map(summarize),
    tabpanels: tabpanels.slice(0, 6).map((p) => {
      const labelledBy = p.getAttribute("aria-labelledby");
      return {
        ...summarize(p),
        ariaLabelledBy: labelledBy,
        labelText: labelledBy ? document.getElementById(labelledBy)?.textContent : null,
        childTags: Array.from(p.children).slice(0, 4).map((c) => c.tagName?.toLowerCase()),
        cmEditorInside: !!p.querySelector(".cm-editor"),
        cpCmInside: !!p.querySelector("cp-codemirror-editor"),
      };
    }),
    sampleReads: cpCm.slice(0, 3).map((host) => ({
      dataTestId: host.getAttribute("data-test-id"),
      lengthCM6: readCM6(host)?.length ?? null,
      lengthDom: readDom(host)?.length ?? null,
      lengthShadow: host.shadowRoot ? readDom(host.shadowRoot)?.length ?? null : null,
      bestPreview: (readBest(host) || "").slice(0, 160),
    })),
  };

  console.log("%c[codepen probe]", "color:#bd93f9;font-weight:bold", result);
  try {
    copy(JSON.stringify(result, null, 2));
    console.log("%cresult JSON copied to clipboard", "color:#50fa7b");
  } catch {}
  return result;
})();
