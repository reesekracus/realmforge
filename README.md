# Realmforge

A free, single-player fantasy city builder for phone and browser. Pick a race, found a settlement, and grow it from hamlet to free city while threats gather at the borders.

The game design lives in the design doc; this repository holds the game.

## Run it

```
npm install
npm run dev      # local dev server
npm test         # simulation and map tests
npm run build    # production build in dist/
npm run shots    # phone and laptop screenshots of the build (needs Playwright)
npx wrangler dev # the built game plus the save service, with a local database
node e2e/api.mjs # save service checks; node e2e/saves.mjs for the phone-to-laptop play-through
```

## How it is built

| Part | Where |
| --- | --- |
| Map generation (deterministic per seed) | `src/game/map.ts` |
| Build catalogue | `src/game/catalog.ts` |
| Painted ground, in chunks | `src/render/ground.ts` |
| Trees, buildings, WebGL view | `src/render/world.ts` (PixiJS) |
| Pan and zoom for touch, mouse and keys | `src/render/camera.ts` |
| Interface | `index.html`, `src/ui/style.css`, `src/main.ts` |
| Name-and-code login, cloud saves, slots | `src/login.ts`, `src/cloud.ts` |
| Save service (Cloudflare Worker + D1) | `worker/index.ts`, `wrangler.jsonc` |
| Art | `public/art/` (made with free Hugging Face models) |

The map only redraws when something moves, to keep phones cool.

## Milestones

1. Foundation: painted map, pan and zoom, interface shell **(this build)**
2. First playable: placing roads and buildings, the core simulation
3. A living town: families, stories, overlays, seasons
4. Threats and defense
5. Logins and cross-device saves
6. All four races
7. Polish to the quality bar
