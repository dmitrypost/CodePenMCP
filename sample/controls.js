/* Keyboard controls. Reaches into globals declared by script.js (`swarm`,
 * `emit`) — that works because all panel files are concatenated into a single
 * script with a shared top-level scope. Late binding inside the keydown
 * handler avoids any TDZ trouble around when controls.js is concatenated. */

(() => {
  const toast = document.createElement("div");
  toast.style.cssText = [
    "position:fixed",
    "bottom:1.5rem",
    "right:1.5rem",
    "padding:0.4rem 0.8rem",
    "background:rgba(8, 4, 24, 0.7)",
    "color:#f1fa8c",
    "border:1px solid rgba(241, 250, 140, 0.25)",
    "border-radius:6px",
    "font:600 0.75rem/1 ui-monospace, monospace",
    "letter-spacing:0.12em",
    "text-transform:uppercase",
    "opacity:0",
    "transition:opacity 200ms ease",
    "pointer-events:none",
    "z-index:5",
  ].join(";");
  document.body.appendChild(toast);

  let hideTimer = null;
  function flash(message) {
    toast.textContent = message;
    toast.style.opacity = "1";
    if (hideTimer) clearTimeout(hideTimer);
    hideTimer = setTimeout(() => {
      toast.style.opacity = "0";
    }, 1200);
  }

  window.addEventListener("keydown", (event) => {
    if (event.repeat) return;
    const key = event.key.toLowerCase();

    if (key === "r") {
      swarm.length = 0;
      flash("cleared");
    } else if (key === "b") {
      emit(window.innerWidth / 2, window.innerHeight / 2, 220);
      flash("burst!");
    } else if (key === "c") {
      for (let i = 0; i < 16; i += 1) {
        const angle = (i / 16) * Math.PI * 2;
        const x = window.innerWidth / 2 + Math.cos(angle) * 180;
        const y = window.innerHeight / 2 + Math.sin(angle) * 180;
        emit(x, y, 24);
      }
      flash("constellation");
    }
  });
})();
