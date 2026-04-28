/* Steering force toward a target with a soft short-range repulsion so
 * particles orbit the cursor instead of crashing into it. */

const FIELD_ATTRACT = 0.045;
const FIELD_REPEL = 220;
const FIELD_MAX_FORCE = 1.4;

function applyAttraction(p, target) {
  const dx = target.x - p.x;
  const dy = target.y - p.y;
  const distSq = dx * dx + dy * dy;
  const dist = Math.sqrt(distSq) || 0.0001;

  const pull = FIELD_ATTRACT;
  const push = FIELD_REPEL / Math.max(distSq, 800);
  const net = pull - push;

  let ax = (dx / dist) * net;
  let ay = (dy / dist) * net;

  if (ax > FIELD_MAX_FORCE) ax = FIELD_MAX_FORCE;
  if (ax < -FIELD_MAX_FORCE) ax = -FIELD_MAX_FORCE;
  if (ay > FIELD_MAX_FORCE) ay = FIELD_MAX_FORCE;
  if (ay < -FIELD_MAX_FORCE) ay = -FIELD_MAX_FORCE;

  p.vx += ax;
  p.vy += ay;
}
