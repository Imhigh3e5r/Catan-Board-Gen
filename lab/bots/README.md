# Bot league

Bots play full games on given boards to measure how fair the boards are. Every seat runs the same bot.
Make boards from this generator with `node ../export_boards.js mine.txt 4 400` (file, players, how many).

    gcc -O3 -march=native -ffast-math -o sim sim.c -lm
    ./sim boards.txt 400 1 > mine.csv          # boards, games per board, seed, [players]
    python3 analyze.py random.csv only_6_8.csv mine.csv     # any number of result files, the first is the yardstick
    python3 boards_ref.py --n 150 --seed 1     # rewrite the reference boards (--mode big for 30 tiles)
    python3 selfcheck.py                       # rule, referee, symmetry and statistics checks

Players default to 4 (base) or 6 (big). `analyze.py -h` and the top of the file explain the numbers. The headline is
"seat unfairness, adjusted": the spread of true seat win rates that comes from the board, not from seat order or dice.
More boards narrow the intervals faster than more games per board; 200-400 games per board is enough.

**Rules.** Full base game as in the box, including bank limits, piece limits and road cutting. Simplified:
player trades are 1:1 swaps only (at most 4 a turn, never with anyone at 8+ visible points), no bargaining; bots know
each other's hands when trading or playing monopoly; only knights are played before the roll; games stop after 100
turns per player. With 5-6 players the older "special building phase" is used. The big harbor spots in `boards_ref.py`
are an even spacing chosen here, not the official ones.

**Bot.** Opening: dots weighted by board scarcity, plus bonuses for more resources and numbers, wheat+ore and wood+brick
pairs, harbors and starting cards. First picks preview the rest of the draft, second picks are judged with the first,
and a small softmax (0.5 dots) mixes near-equal spots. Later turns: every plan (settlement after 0-3 roads, city, dev
card, longest road) is scored as worth / expected rolls to afford it, with swaps, bank trades and side purchases to get
there. The robber goes to the visible leader's best tile. Weights were fitted by self-play on 3,000 other random boards.
`--set name=value` changes them (names in `PNAMES` in sim.c), to test whether a result depends on the bot.

**Speed.** About 6,800 games per second per free core (4 players, 2.1 GHz Xeon).
