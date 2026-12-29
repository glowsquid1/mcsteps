# MC Steps

Opens a Minecraft Bedrock `.mcstructure` file and shows three things: every item you need, what goes in every container, and a guide that shows step by step where each block goes.

## Open it

Go to [mcsteps.com](https://mcsteps.com), or download this project and double-click `index.html`. Then drop your file on the page. Nothing has to be installed, and your file stays on your computer. mcsteps.com counts visits with [Umami](https://umami.is), without cookies, and never sends your file or its name.

What you tick off is remembered per file, in the browser you use. The last five builds are kept there too, so you can go on with one click. "Save or move my progress" makes a backup file, for safety or for another device.

The site starts in English. The list in the top corner changes it to Spanish, Portuguese, French, German, Russian, Japanese or Chinese.

## Folders

- `js/`: the site. `structure.js` reads the file, `items.js` turns blocks into items, `plan.js` decides the order, `reach.js` checks if a player can get to a spot, `access.js` changes the order so every step can be done, `see-through.js` fades the rest of the build so the blocks of a step stand out, `power.js` works out when each part of the redstone has power, `packing.js` splits the build into trips that fit in the inventory, `progress.js` and `recent.js` remember things, `timelapse.js` plays the build from start to finish, `things.js` has the shapes of minecarts, boats, armor stands and end crystals, `mobs.js` has the models of animals and mobs, `render.js` and `map.js` draw the pictures, and the files ending in `-page.js` are the tabs.
- `data/`: block shapes, names and pictures. `python tools/build_data.py` makes them again. That is only needed when Minecraft adds blocks. `python tools/build_mobs.py` makes the animals and mobs (`mobs.js`) again, from the Minecraft for Windows on this computer. `example.js` is the small example build, made by `node tools/make_example.js`.
- `js/language.js` changes the language. The code holds the English texts, `js/languages/` has the same texts in the other languages, and `data/names/` has what Minecraft calls everything there. `python -B tools/build_names.py` makes the names again from the Minecraft for Windows on this computer. A new text in the code goes through `t` or `tn` and needs a line in every language file. The tests say which ones are missing.
- `tests/`: `node tests/run.js` checks tiny builds with known answers. Add the path of a `.mcstructure` file to check that one too.
- `tools/stamp.js`: run `node tools/stamp.js` before every upload. It gives changed files a new address in `index.html`, so browsers load them right away. The tests fail when you forget it. `newest.js` refreshes a page that a browser kept from before.
- `js/visits.js`: counts visits. It only does something on mcsteps.com. Hosting your own copy? Then it stays off.

## License and credits

- Made by [glowsquid1](https://github.com/glowsquid1).
- The code of this site is under the MIT license (`LICENSE`). Mojang's files in it are not.
- Block shapes and the block texture sheet come from [Construct](https://github.com/ForestOfLight/Construct) by ForestOfLight, MIT license (`licenses/Construct-LICENSE.txt`).
- The block, item and menu pictures, the names and the fonts belong to Mojang. `licenses/Mojang-NOTICE.md` lists the files.

NOT AN OFFICIAL MINECRAFT PRODUCT. NOT APPROVED BY OR ASSOCIATED WITH MOJANG OR MICROSOFT.
