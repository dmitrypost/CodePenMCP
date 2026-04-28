/* Twinkling starfield backdrop. Owns its own canvas behind everything else
 * so the comet trail layer can stay simple. Self-contained — no shared state
 * with the other panels. */

(() => {
  const STAR_COUNT = 160;
  const starCanvas = document.createElement("canvas");
  starCanvas.id = "stars";
  starCanvas.style.cssText =
    "position:fixed;inset:0;width:100%;height:100%;z-index:-1;pointer-events:none;";
  document.body.insertBefore(starCanvas, document.body.firstChild);

  const sctx = starCanvas.getContext("2d");
  const stars = [];

  function reset() {
    starCanvas.width = window.innerWidth;
    starCanvas.height = window.innerHeight;
    stars.length = 0;
    for (let i = 0; i < STAR_COUNT; i += 1) {
      stars.push({
        x: Math.random() * window.innerWidth,
        y: Math.random() * window.innerHeight,
        r: Math.random() * 1.2 + 0.2,
        phase: Math.random() * Math.PI * 2,
        speed: 0.3 + Math.random() * 1.4,
      });
    }
  }

  function tick(t) {
    sctx.clearRect(0, 0, starCanvas.width, starCanvas.height);
    for (const s of stars) {
      const pulse = (Math.sin(t * 0.001 * s.speed + s.phase) + 1) * 0.5;
      sctx.beginPath();
      sctx.arc(s.x, s.y, s.r * (0.6 + pulse * 0.5), 0, Math.PI * 2);
      sctx.fillStyle = `rgba(220, 220, 255, ${0.15 + pulse * 0.45})`;
      sctx.fill();
    }
    requestAnimationFrame(tick);
  }

  reset();
  window.addEventListener("resize", reset);
  requestAnimationFrame(tick);
})();
