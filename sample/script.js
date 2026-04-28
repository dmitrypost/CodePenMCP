/* Comet */

const canvas = document.getElementById("stage");
const ctx = canvas.getContext("2d");
const countEl = document.getElementById("count");

const pointer = {
  x: window.innerWidth / 2,
  y: window.innerHeight / 2,
};
const swarm = [];

function resize() {
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  canvas.width = window.innerWidth * dpr;
  canvas.height = window.innerHeight * dpr;
  canvas.style.width = window.innerWidth + "px";
  canvas.style.height = window.innerHeight + "px";
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
}

function emit(x, y, n) {
  for (let i = 0; i < n; i += 1) {
    swarm.push(spawnParticle(x, y));
  }
}

function frame() {
  ctx.fillStyle = "rgba(5, 3, 16, 0.18)";
  ctx.fillRect(0, 0, window.innerWidth, window.innerHeight);

  for (let i = swarm.length - 1; i >= 0; i -= 1) {
    const p = swarm[i];
    applyAttraction(p, pointer);
    stepParticle(p);
    drawParticle(ctx, p);
    if (p.life <= 0) swarm.splice(i, 1);
  }

  countEl.textContent = String(swarm.length);
  requestAnimationFrame(frame);
}

window.addEventListener("resize", resize);
window.addEventListener("pointermove", (event) => {
  pointer.x = event.clientX;
  pointer.y = event.clientY;
});
window.addEventListener("pointerdown", (event) => {
  emit(event.clientX, event.clientY, 60);
});

resize();
emit(window.innerWidth / 2, window.innerHeight / 2, 80);
requestAnimationFrame(frame);
