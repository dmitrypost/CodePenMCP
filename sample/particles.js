/* Particle factory + per-step update + draw. Uses pickColor / withAlpha from
 * colors.js for color and applyAttraction from field.js for steering. */

function spawnParticle(x, y) {
  const angle = Math.random() * Math.PI * 2;
  const speed = 0.6 + Math.random() * 1.6;
  return {
    x,
    y,
    vx: Math.cos(angle) * speed,
    vy: Math.sin(angle) * speed,
    radius: 1.2 + Math.random() * 1.6,
    color: pickColor(),
    life: 1,
    decay: 0.0015 + Math.random() * 0.00005,
  };
}

function stepParticle(p) {
  p.vx *= 0.992;
  p.vy *= 0.992;
  p.x += p.vx;
  p.y += p.vy;
  p.life -= p.decay;
}

function drawParticle(ctx, p) {
  const alpha = Math.max(0, Math.min(1, p.life));
  ctx.beginPath();
  ctx.arc(p.x, p.y, p.radius, 0, Math.PI * 2);
  ctx.fillStyle = withAlpha(p.color, alpha);
  ctx.fill();
}
