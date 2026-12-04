/* Ripple model: each ripple is an expanding ring whose energy fades with age. */

const ripples = [];

function dropRipple(x, y, strength = 1) {
  if (ripples.length >= CONFIG.maxRipples) ripples.shift();
  ripples.push({ x, y, age: 0, strength });
}

function energyOf(ripple) {
  return ripple.strength * Math.exp(-CONFIG.damping * ripple.age);
}

function advanceRipples(dt) {
  for (let i = ripples.length - 1; i >= 0; i -= 1) {
    ripples[i].age += dt;
    if (energyOf(ripples[i]) < CONFIG.cutoff) ripples.splice(i, 1);
  }
}

// Water height at a point: the sum of every ripple's travelling sine wave.
// Points the wavefront has not reached yet stay flat.
function heightAt(px, py) {
  let height = 0;
  for (const r of ripples) {
    const front = r.age * CONFIG.waveSpeed;
    const behind = front - Math.hypot(px - r.x, py - r.y);
    if (behind < 0) continue;
    const envelope = Math.exp(-behind / (CONFIG.wavelength * 2));
    const phase = (behind / CONFIG.wavelength) * Math.PI * 2;
    height += energyOf(r) * envelope * Math.sin(phase);
  }
  return height;
}
