/* Palette + alpha-blend helper. pickColor() flows through particles.js into
 * drawParticle(); withAlpha() composites a fading particle onto the canvas. */

const PALETTE = [
  "#ff79c6",
  "#bd93f9",
  "#8be9fd",
  "#50fa7b",
  "#ffb86c",
  "#f1fa8c",
];

function pickColor() {
  return PALETTE[Math.floor(Math.random() * PALETTE.length)];
}

function withAlpha(hex, alpha) {
  const a = Math.round(Math.max(0, Math.min(1, alpha)) * 255)
    .toString(16)
    .padStart(2, "0");
  return hex + a;
}
