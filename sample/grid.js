/* A regular lattice of dots that the renderer lifts and tints. */

let lattice = [];

function buildLattice(width, height) {
  lattice = [];
  const inset = CONFIG.spacing / 2;
  for (let y = inset; y < height; y += CONFIG.spacing) {
    for (let x = inset; x < width; x += CONFIG.spacing) {
      lattice.push({ x, y });
    }
  }
  return lattice.length;
}
