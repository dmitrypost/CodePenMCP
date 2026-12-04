/* Ripple Pond — entry point. Wires the canvas, the loop and the controls. */

const pond = document.getElementById("pond");
const pondCtx = pond.getContext("2d");
const countLabel = document.getElementById("count");

function fitCanvas() {
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  pond.width = window.innerWidth * dpr;
  pond.height = window.innerHeight * dpr;
  pondCtx.setTransform(dpr, 0, 0, dpr, 0, 0);
  buildLattice(window.innerWidth, window.innerHeight);
}

let lastTick = 0;

function tick(now) {
  const dt = Math.min((now - lastTick) / 1000 || 0, 0.05);
  lastTick = now;

  advanceRipples(dt);
  paintPond(pondCtx, window.innerWidth, window.innerHeight);
  countLabel.textContent = String(ripples.length);

  requestAnimationFrame(tick);
}

window.addEventListener("resize", fitCanvas);
bindControls(pond, () => window.innerWidth, () => window.innerHeight);
fitCanvas();
dropRipple(window.innerWidth / 2, window.innerHeight / 2, 1.2);
requestAnimationFrame(tick);
