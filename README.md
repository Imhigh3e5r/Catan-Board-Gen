# Catan board generator

Fair Catan boards for 3 to 6 players, with or without Seafarers, made by a formula instead of a random shuffle.

![A generated board](src/static/share.jpg)

## How it makes a board

1. **Deal an even market.** The number tokens are dealt to the five resources first, so every resource gets the same number of dots, within one. Brick and ore have fewer tiles, so they get stronger numbers.
2. **Search.** Eight separate searches each move tiles and numbers around, thousands of layouts in all, and keep what makes the board better.
3. **Polish.** The best three are improved with the full score, and the winner is shown.

The score goes from 0 to 100. A plain random shuffle gets about 49, and the luckiest of 200,000 random shuffles got 84. Boards from here usually get 90 to 98.

| Part of the score | Weight | What it wants |
|---|---|---|
| Market | 30% | Every resource pays the same, on the map and on the spots players really take |
| Spread | 30% | Every resource all over the island, at most 4 roads from any spot |
| Fair starts | 20% | First and last pick start about equally strong, tested with 60 practice drafts |
| Numbers | 10% | No spot that is too hot, no corner that is dead |
| Harbors | 10% | No 2:1 harbor on its own resource, all of them about equally useful |

Some things are never allowed: matching tiles touching, a 6 or 8 touching another, matching numbers touching, a 2 next to a 12, a spot above 11 dots, or a spot where all three tiles are weak.

## The sea frame

Harbors stay where the frame has them, so nothing goes on top of it. Pick Shuffled in the menu to lay the loose harbor pieces as well. Seafarers has its own frame, so its harbors are always laid.

## Easy, Medium, Hard and the two sliders

Easy, Medium and Hard on top of the page put both sliders all the way left, in the middle, or all the way right. The sliders themselves are in the menu behind the gear, with everything else.

All the way left is the fairest board. Sliding right asks for more variety, and the search then aims for exactly that much:

| Slider | Left | Mark (a normal random shuffle) | Right |
|---|---|---|---|
| Resource variability | No matching tiles touch | 6 matching pairs touch | 14 pairs, big clumps |
| Dot variability | Every resource pays the same, within 1 dot, and strong numbers are spread out | Resources up to 7 dots apart, some hot corners | 15 dots apart, very hot and very cold corners |

These numbers are for 3 and 4 players. The bigger map for 5 and 6 goes up to 23 pairs and 20 dots. Fair starts and useful harbors keep counting in full wherever the sliders are: in 4-player bot games the best seat won 9 more games per 100 than the worst with both sliders on the mark and 11 more all the way right, against 15 on random shuffles. The numbers live in `WILD` in `src/engine.js`.

## Seafarers

The boat button adds the Seafarers expansion: for 3 and 4 players with the Seafarers box, for 5 and 6 with its extension. The frame, the shape of the maps and the exact tiles, numbers and harbors come from the official rulebooks. The menu has three maps:

- **New Shores.** Everyone starts on the big island, which is made with the formula above. The small islands are picked to go with it: three or four of them, never a single tile, all about equally worth the trip, and never a 6 or 8 on gold. They are 20% of the score.
- **New World.** Every board has different islands. The land is laid out first: 3 or 4 islands, or 4 to 6 on the big map, with open sea between them and enough good spots inland. Harbors are spread along all the coasts, then the same formula fills in tiles and numbers.
- **Deans Way.** A house setup for 5 and 6 players. The starting island takes up the long left side in columns of 8, 7, 6 and 3 tiles, made with the formula above. There is gold in both right corners, equally good and equally far away. The 37 spots in between are face down: the setup list says which tiles and numbers go into the pile, and ships flip them as they explore.

Easy, Medium, Hard, the sliders and crazy mode work there too. Random setups score 47 to 50 on these maps, just like on normal ones.

## Check a real board

The camera button reads a photo of a board on the table and says what is good about it and what is not, which corners are best, and which single swap would help most.

1. **Find the board.** Number tokens are small, light and round, and they lie on a regular grid. The grid that most of them agree with is the board, even when the photo is tilted. It can also be dragged into place.
2. **Read it.** Tiles are told apart by their color, compared with the paper of the tokens, so yellow lamps do not matter much. Numbers are read by a small neural network (55 KB) that was trained on 320,000 made-up tokens. Both know what is in the box, so there are never five wheat tiles on a normal board.
3. **Check it.** Every guess is shown on the straightened photo and can be corrected with a tap. Harbors are not read, only guessed.

Everything happens on the visitor's own device. Photos are never uploaded.

On 60 made-up table photos (tilted, dark, with shadows and pieces) that were not used for building it, 59 boards were read without a single mistake. Real photos are harder: they work best from straight above, before the first pieces are on the board.

## Crazy mode

The same formula upside down: the search keeps the worst board it can find. Matching tiles end up in big lumps, the 6s and 8s pile up in one corner and one resource gets the junk numbers. It still uses exactly the tiles, numbers and harbors from the box. In bot games one resource dried up in 93% of games, and with 4 players the first seat won 32% of them while the last won 21%.

## Does it play better?

Bots played 1,110,000 full games to find out, with both sliders on the left and shuffled harbors. They cannot sail, so this is about boards without Seafarers. "Dried up" means that one resource paid less than half of the average resource. "Seat luck" is how many more games out of 100 the best seat wins than the worst one.

| Players | Dried up: random | Dried up: only 6s and 8s apart | Dried up: this generator | Seat luck: random | Seat luck: only 6s and 8s apart | Seat luck: this generator |
|---|---|---|---|---|---|---|
| 3 | 44% | 42% | **15%** | 16 | 14 | **6** |
| 4 | 34% | 32% | **8%** | 15 | 14 | **7** |
| 5 | 24% | 22% | **3%** | 13 | 12 | **5** |
| 6 | 18% | 17% | **2%** | 12 | 11 | **5** |

## How it is built

Plain HTML, CSS and JavaScript. No framework, no server, no accounts and no tracking. Everything runs on the visitor's own phone or computer.

| File | What it does |
|---|---|
| `src/engine.js` | The brain: the map, the rules, the score and the search |
| `src/sea.js` | Seafarers: the sea frame, the small islands, the random islands, and one set of functions for every kind of board |
| `src/advice.js` | How good a corner is, and the verdict on a whole board |
| `src/scan.js`, `src/reader.json` | Finds and reads a board in a photo, and the trained number reader |
| `src/photo.js` | The photo screen |
| `src/art.js` | Draws the tiles, number tokens, icons and harbors |
| `src/app.js` | Buttons, saving, sharing and everything on the page that moves |
| `src/index.html`, `src/style.css` | The page and how it looks |
| `src/static/` | Icons and the picture that shows up when the link is shared |
| `build.js` | Packs it all into one file, `dist/index.html` |
| `test/` | Checks that boards follow the rules and that the page works |
| `lab/` | The bot league, an independent referee and the scripts that set the score scale |

## Changing something

Edit a file in `src/` and commit it to `main`. Netlify makes and checks more than 200 fresh boards, rebuilds the site and puts it live. If a check fails, the old version stays up.

On a computer with [Node](https://nodejs.org) (nothing to install):

```
npm test          # make boards with every option and check the rules
npm run build     # write dist/index.html, which opens in any browser
```

## Credits

The typeface is [National Park](https://github.com/benhoepner/National-Park), under the SIL Open Font License (see `licenses/`). All artwork was drawn for this project.

Fan-made and unofficial. Not affiliated with CATAN GmbH or Catan Studio.
