# Ripple Pond (sample / e2e fixture)

A small canvas demo used as the fixture for CodePen MCP's tests. It is original
work written for this repository and is covered by the repository's MIT license.

Click the water to drop a ripple. `Space` toggles rain, `W` cycles the
wavelength, `C` calms the pond.

## Layout

| Panel | Files |
| ----- | ----- |
| HTML  | `index.html` |
| CSS   | `style.css` |
| JS    | `config.js`, `ripple.js`, `grid.js`, `render.js`, `controls.js`, `script.js` (concatenated in that order) |

The mapping lives in `.codepenmcp.json`. The JS files share one top-level scope
once concatenated, so opening `index.html` directly will not run the demo (it
only loads `script.js`). Push it through the mirror instead:

```
mirror_push   # folder = this directory
```

## How it is tested

- `npm test` runs `test/sample.test.ts`, which checks the config, the ordered
  concatenation round-trip, and runs the bundle against a stub DOM.
- `npm run test:e2e` pushes the sample to the open **Project Pen** at
  `https://codepen.io/editor/pen` as its three files (`index.html`, `style.css`,
  and one `script.js` holding the concatenated JS), reads each back, and checks
  that `script.js` splits back into the original files. It never adds files, so it
  fits the free plan's 3-file limit (needs the extension; see `test/e2e-sample.mjs`).
