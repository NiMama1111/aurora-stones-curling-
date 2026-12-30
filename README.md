# Aurora Stones — Curling

[![make.fun](https://make.fun/badge/best-curling-game-20261228-2125.svg)](https://make.fun/bounty/best-curling-game-20261228-2125)
[![rank](https://make.fun/badge/best-curling-game-20261228-2125/NiMama1111/aurora-stones-curling-/rank.svg)](https://make.fun/bounty/best-curling-game-20261228-2125)
[![reward](https://make.fun/badge/best-curling-game-20261228-2125/NiMama1111/aurora-stones-curling-/reward.svg)](https://make.fun/bounty/best-curling-game-20261228-2125)

An entry for the [make.fun best curling game bounty](https://make.fun/bounty/best-curling-game-20261228-2125).

**Bobo the calico sweeper cat** (cream calico, pink bow) sweeps beside every moving stone. Her pink **Cat Paw Lucky Stone** paw-print pad appears once per end — the first stone to ride over it gets a full aurora charge and carries further.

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

## Aurora Charge edition

- **Five shot calls** — Draw, Guard, Takeout, Freeze, Raise (keys **1–5**
  or click the CALL strip). Selecting a call auto-aims at its target, shows
  a pulsing target marker and the projected landing in centimetres, then
  judges the shot and tracks your success rate per call.
- **Free-guard rule** — for the first four stones of an end, an opponent's
  guard knocked out of the guard zone is restored and the thrown stone is
  removed, exactly as the real rule protects early guards.
- **Measured finish** — every end closes with the closest stones to the
  button listed in centimetres, and the final scorecard repeats the
  measurement beside your call statistics.
- **Coach strip** — an ice report (how much of the lane is aurora-charged),
  a live win-chance estimate, and a one-line tactical suggestion while you
  aim; sweeping reports how many centimetres it saved your stone.
- **Opponents and modes** — Rookie, Pro and Champion AI skips (keys
  **7/8/9**), a two-end Demo quick match, a Practice ice for rehearsing
  calls and glow-riding, and two-player on one sheet.

## Strategy notes

The aurora charge turns sweeping into an investment. Early in an end,
sweep hard on a guard or a centre draw: the glowing trail you polish stays
charged until the end closes, and every later stone that rides it travels
further and curls less. A charged lane is a highway — build it on the line
you expect to draw on, then throw the same weight you would throw on slow
ice and watch the stone carry.

- **Build your highway first.** A swept guard on the centre line charges
  exactly the lane your scoring draws want to use.
- **Starve the opponent's glow.** If their trail crosses your line, aim
  wide of it or add curl: a stone that catches their charge will run long
  and straight, sailing through the house.
- **Call the shot.** The CALL strip auto-aims Draw, Guard, Takeout, Freeze
  and Raise, and reports the projected landing in centimetres. Calling
  honestly builds a success rate you can read on the scorecard.
- **Respect the free guards.** For the first four stones, knocking an
  opponent's guard out of the guard zone restores it and removes your
  stone. Early takeouts must be tick shots, not removals.
- **Freeze, don't chase.** When an opponent's stone sits on the button, a
  freeze that stops touching it beats a draw that slides past.
- **Raise your own.** A guard in front of your shot stone is a handle:
  raise it into the house instead of drawing around it.
- **Sweep for centimetres.** The sweep readout reports how far sweeping
  carried the stone. In a measured finish, two centimetres is the game.
- **Read the coach.** The ice report tells you how much of the lane is
  charged, the win chance prices the position, and the one-line tip names
  the shot the numbers prefer. Disagree when your highway says otherwise.
- **Hammer thinking.** With last stone, keep the house open and charge
  your lane; without it, clutter the front and make the draw hard.
- **Practice the glow.** Practice ice lets you rehearse riding a charged
  trail at draw weight until the carry feels predictable.

Controls summary: drag back and release to throw; **A/D** curl direction;
arrow keys fine-tune; **Enter** throws; mouse strokes or held **Space**
sweep; **1–5** call the shot; **7/8/9** choose the AI skip; **P** pause;
**M** mute; **R** back to the title screen.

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
