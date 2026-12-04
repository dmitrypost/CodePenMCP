/* Draws the lattice: crests glow warm and grow, troughs shrink and cool. */

function paintPond(ctx, width, height) {
  ctx.clearRect(0, 0, width, height);

  for (const dot of lattice) {
    const h = heightAt(dot.x, dot.y);
    const lift = Math.max(-1, Math.min(1, h));
    const radius = Math.max(0.4, CONFIG.dotRadius * (1 + lift * 1.4));
    const hue = 190 - lift * 40;
    const light = 62 + lift * 28;

    ctx.fillStyle = "hsla(" + hue + ", 85%, " + light + "%, " + (0.45 + Math.abs(lift) * 0.55) + ")";
    ctx.beginPath();
    ctx.arc(dot.x, dot.y - lift * 5, radius, 0, Math.PI * 2);
    ctx.fill();
  }
}
