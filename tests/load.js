// Runs the site's scripts in Node, so the tests use exactly what the browser uses.
const fs = require("fs");
const path = require("path");
const vm = require("vm");

const ROOT = path.join(__dirname, "..");
const SCRIPTS = ["language", "nbt", "gamedata", "double-chest", "sticky-pistons", "pistons", "oldblocks", "structure", "neighbors", "items", "blocks", "containers", "materials", "power", "clocks", "reach", "observers", "access", "plan", "packing", "render", "mobs", "things", "signs", "icons", "build", "progress"];

async function loadApp() {
    globalThis.window = globalThis;
    vm.runInThisContext(fs.readFileSync(path.join(ROOT, "data/game-data.js"), "utf8"));
    vm.runInThisContext(fs.readFileSync(path.join(ROOT, "data/things.js"), "utf8"));
    vm.runInThisContext(fs.readFileSync(path.join(ROOT, "data/mobs.js"), "utf8"));
    for (const name of SCRIPTS)
        vm.runInThisContext(fs.readFileSync(path.join(ROOT, `js/${name}.js`), "utf8"), { filename: `${name}.js` });
    await globalThis.App.loadGameData(globalThis.GAME_DATA);
    return globalThis.App;
}

module.exports = { loadApp };
