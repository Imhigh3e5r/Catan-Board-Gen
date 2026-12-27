# Lab

Tools that were used to build and check the generator. The website does not need any of this.

| Tool | What it is for |
|---|---|
| `export_boards.js` | Writes boards from the generator to a text file for the tools below |
| `referee.py` | Checks board files against the rules. Written separately from the engine, so one can catch a mistake in the other |
| `bots/` | The bot league: a fast game simulator in C and the script that compares boards |
| `calibrate.js` | Measures 200,000 random shuffles and writes the score scale into `src/engine.js`. Run it after changing what the score measures |
| `calibrate_sea.js` | The same for the Seafarers maps |

```
node export_boards.js mine.txt 4 400     # file, players, how many
python3 referee.py mine.txt              # needs numpy
node calibrate.js 200000 2 60            # shuffles, passes, boards; takes a while the first time
```

The referee always reports rule G10 (3:1 harbors side by side) for boards made with printed harbors. The frame in the box has them like that.

How the numbers in the main README were made: 400 boards of each kind for 3 and 4 players and 300 for 5 and 6, 250 games per board (300 for 4 players), every seat played by the same bot. Two more kinds of bot gave the same picture.
