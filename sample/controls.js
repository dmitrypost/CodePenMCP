/* Input: click to drop ripples, keys for rain / wavelength / calm. The handlers
 * look up globals from other files at call time, so concatenation order only
 * matters for code that runs immediately. */

let rainTimer = null;
let wavelengthIndex = 1;

function toggleRain(width, height) {
  if (rainTimer) {
    clearInterval(rainTimer);
    rainTimer = null;
    return;
  }
  rainTimer = setInterval(() => {
    dropRipple(Math.random() * width(), Math.random() * height(), 0.5 + Math.random() * 0.6);
  }, CONFIG.rainEveryMs);
}

function bindControls(target, width, height) {
  target.addEventListener("pointerdown", (event) => {
    dropRipple(event.clientX, event.clientY, 1);
  });

  window.addEventListener("keydown", (event) => {
    const key = String(event.key || "").toLowerCase();
    if (key === " ") {
      event.preventDefault && event.preventDefault();
      toggleRain(width, height);
    } else if (key === "w") {
      wavelengthIndex = (wavelengthIndex + 1) % WAVELENGTHS.length;
      CONFIG.wavelength = WAVELENGTHS[wavelengthIndex];
    } else if (key === "c") {
      ripples.length = 0;
    }
  });
}
