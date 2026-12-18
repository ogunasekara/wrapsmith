# Wrap Bench

A single-page gift-wrapping planner. Enter a box's size and your roll width, pick a style,
and it tells you exactly how much paper to cut, where to put tape, and walks you through the
folds with a 3D animation you can step through.

Styles: **Classic**, **Diagonal**, **Pleated**, **Pillow ends**, **Cloth** (furoshiki).

## Run locally

```sh
npm install
npm run dev      # http://localhost:5173
npm test         # geometry + formatting tests
npm run build    # static site in dist/
```

## Deploy to GitHub Pages

1. Push this repo to GitHub (branch `main`).
2. In the repo: **Settings → Pages → Build and deployment → Source: GitHub Actions**.
3. Every push to `main` runs `.github/workflows/deploy.yml`, which tests, builds and publishes.

The Vite `base` is `./`, so the site works under `https://<user>.github.io/<repo>/` without
configuration.

## How it works

Paper is modelled as **rigid panels joined by hinges** (a tree, like origami simulators use).
Each style cuts the flat sheet into panels and describes steps as target hinge angles; the
same model drives the 3D animation, the cut plan's crease lines and the tape positions, so
they can't disagree.

- Angle sign convention: **positive folds toward the plain (inside) side**, negative toward
  the pattern. The builder orients every hinge so styles never deal with axis directions.
- `tests/geometry.test.ts` checks that in every finished wrap each paper corner lies on the
  box surface, for several box proportions.

```
src/
  geometry/poly.ts      2D polygons, clipping
  fold/                 panel model, builder, kinematics (angles → matrices)
  shapes/               gift shapes (box today)
  styles/               one planner per style family
    tube.ts             classic + pillow ends (rolled around the girth)
    envelope.ts         diagonal, pleated, furoshiki (box at 45° on a square)
    index.ts            style registry + style-specific options
  viz/                  three.js scene, textures
  ui/cutPlan.ts         the SVG cutting plan
  main.ts               inputs, step player, persistence
```

### Adding a shape

Add a `ShapeDef` to `src/shapes/index.ts` (its parameters and validation), then add the shape
id to the `supports` list of each style that can plan it. A style's `plan()` receives the
shape id and its dimensions and returns a `WrapPlan`. The renderer currently draws boxes, so
a new shape also needs a mesh in `viz/scene.ts`.

### Adding a style

Write a `plan()` that builds panels and steps with `FoldBuilder`, and register it in
`src/styles/index.ts`. Options listed in `options` appear in the sidebar automatically.

## Known simplifications

- Pillow ends are drawn as curled strips; the soft pinch at the corners is approximated.
- The cloth (furoshiki) wrap is shown as stiff panels. The knot is a stand-in model, and spare cloth at
  the corners is gathered rather than simulated.
- The diagonal style is the symmetric "corners meet on top" diagonal wrap, not the
  asymmetric Japanese department-store wrap (*naname-tsutsumi*).
