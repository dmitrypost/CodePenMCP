/* Ripple Pond — tunables shared by every other file. Panel files are
 * concatenated into one script, so top-level names are global. */

const CONFIG = {
  spacing: 16,        // px between grid dots
  waveSpeed: 150,     // px per second the wavefront travels
  wavelength: 64,     // px between crests
  damping: 0.6,       // energy lost per second
  cutoff: 0.03,       // ripples quieter than this are removed
  maxRipples: 28,
  dotRadius: 1.6,
  rainEveryMs: 260,
};

const WAVELENGTHS = [40, 64, 96];
