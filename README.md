# Aurora Stones — Curling

[![make.fun](https://make.fun/badge/best-curling-game-20261228-2125.svg)](https://make.fun/bounty/best-curling-game-20261228-2125)
[![rank](https://make.fun/badge/best-curling-game-20261228-2125/NiMama1111/aurora-stones-curling-/rank.svg)](https://make.fun/bounty/best-curling-game-20261228-2125)
[![reward](https://make.fun/badge/best-curling-game-20261228-2125/NiMama1111/aurora-stones-curling-/reward.svg)](https://make.fun/bounty/best-curling-game-20261228-2125)

An entry for the [make.fun best curling game bounty](https://make.fun/bounty/best-curling-game-20261228-2125).

**Aurora charge:** sweeping charges the ice with aurora light for the rest of the end. Later stones riding a glowing trail glide further and curl less — sweep early to build a highway, or avoid your opponent's glow.

An original top-down curling game that plays offline in a desktop browser.
Red vs Yellow under aurora ribbons: eight stones each per end, four ends,
hammer to the team that did not score.

## How to play

- **Drag back and release** to throw (slingshot). The dotted guide predicts
  the stone's curl and stopping point; the white tick on the power meter is
  draw weight to the button.
- **A / D** chooses curl direction, **arrow keys** fine-tune aim and power,
  **Enter** throws.
- While a stone slides, **sweep** with fast mouse strokes or hold **Space**
  to reduce friction and carry it further — watch the brush trail polish the
  ice ahead of the stone.
- Stones collide, guards block, takeouts clear the house. A stone stopping
  short of the hog line (without touching another) is removed; stones leaving
  the sheet are out.
- Scoring follows curling: only the team with the stone closest to the
  button scores, one point per stone closer than the opponent's best.

Modes: **1** play vs the computer (it draws to the button or takes out your
shot stone), **2** two players on one sheet. **P** pauses, **M** mutes the
generated ice-and-granite sounds, **R** returns to the title.

## Run it

Static files, no build step, no network requests:

```sh
node serve.ts        # then open http://localhost:8080
```

or serve `game/` with any static file server and open `game/index.html`.

`main.ts` (Node 22) hands the entry in: it copies `game/` and `screenshots/`
to the output directory and writes `dossier.json` with the vendored
`vendor/makefun-game.ts` library, unchanged from the make.fun kit.

```sh
mkdir -p out && MAKEFUN_OUTPUT_DIR=out node main.ts
```

Screenshots in `screenshots/` are real renders of the game staged with
`?shot=start`, `?shot=play` and `?shot=end` (see `shots.json`).

## License

MIT — see `LICENSE`. Art, names and sounds are original to this entry;
sounds are generated with WebAudio, all art is drawn in code.
