// Run with: node tests/run.js  (add paths of .mcstructure files to check those too)
const assert = require("assert");
const fs = require("fs");
const path = require("path");
const vm = require("vm");
const { loadApp } = require("./load.js");
const { structureFile, file, things, byte, short, float } = require("./tiny.js");
const { stamped, PAGE } = require("../tools/stamp.js");

const tests = [];
const test = (name, run) => tests.push([name, run]);
let App;

const open = async (options) => App.openStructure(structureFile(options), "test.mcstructure");
const counted = (rows) => Object.fromEntries(rows.map(({ item, count }) => [App.itemText?.(item) ?? item.name, count]));
async function all(options) {
    const structure = await open(options);
    const containers = App.findContainers(structure);
    const materials = App.countMaterials(structure, containers);
    const plan = await App.makePlan(structure, containers);
    const stepAt = (x, y, z) => plan.stepOf[structure.index(x, y, z)];
    return { structure, containers, materials, plan, stepAt, build: counted(materials.build), fill: counted(materials.fill) };
}
// The looks of the block at a place, as "from step: state", for a build where every layer is one step (axis 0: every row from west to east).
async function looksAt(blocks, place, state, cut = 0, axis = 1) {
    const structure = await open({ size: [3, 3, 3], blocks });
    const shapes = new App.GrowingShapes(structure, (cell) => structure.position(cell)[axis] + 1);
    const cell = structure.index(...place);
    const looks = shapes.looksOf(cell).filter(({ notIn }) => !(notIn >> cut & 1));
    assert.equal(looks.at(-1).until, App.NEVER);
    return looks.map(({ block, from }) => `${from}: ${block.states[state]}`);
}
const row = (blocks) => ({ size: [blocks.length, 2, 1], blocks: Object.fromEntries(blocks.map((block, x) => [`${x},0,0`, block])) });

const WITHOUT_ABOVE = 1, LAYER_ONLY = 2;

const pairedChest = (id, at, other) => [id, { "minecraft:cardinal_direction": "south" }, { id: "Chest", x: at[0], y: at[1], z: at[2], ...(other ? { pairx: other[0], pairz: other[2], pairlead: byte(1) } : {}) }];

test("two chests that belong together become one double chest, once both are there", async () => {
    const pair = { "0,0,1": pairedChest("chest", [0, 0, 1], [1, 0, 1]), "1,0,1": pairedChest("chest", [1, 0, 1], [0, 0, 1]) };
    assert.deepEqual(await looksAt(pair, [0, 0, 1], "joins", 0, 0), ["1: undefined", "2: 5"]);
    assert.deepEqual(await looksAt(pair, [1, 0, 1], "joins", 0, 0), ["2: 4"]);
    const structure = await open({ size: [3, 3, 3], blocks: pair });
    const reach = (cell, seam) => {
        const { faces } = App.game.shapes;
        return App.game.shapes.facesOf(structure.blockAt(cell)).map((face) => faces.slice(face * 15, face * 15 + 15)).filter((row) => row[3] === 1 && row[8] === 10).some((row) => row[4] + (seam ? 1 : -1) * row[7] / 2 === (seam ? 16 : 0));
    };
    assert.ok(reach(structure.index(0, 0, 1), 1) && reach(structure.index(1, 0, 1), 0), "the fronts don't meet at the seam");
});

test("a trapped chest never joins a normal chest, and single chests stay single", async () => {
    const name = async (blocks) => App.findContainers(await open({ size: [3, 3, 3], blocks })).map((container) => container.name);
    const joins = async (blocks) => { const structure = await open({ size: [3, 3, 3], blocks }); return [0, 1].map((x) => structure.blockAt(structure.index(x, 0, 1)).states.joins); };
    const mixed = { "0,0,1": pairedChest("chest", [0, 0, 1], [1, 0, 1]), "1,0,1": pairedChest("trapped_chest", [1, 0, 1], [0, 0, 1]) };
    assert.deepEqual(await joins(mixed), [undefined, undefined]);
    assert.deepEqual(await name(mixed), ["Chest", "Trapped Chest"]);
    const trapped = { "0,0,1": pairedChest("trapped_chest", [0, 0, 1], [1, 0, 1]), "1,0,1": pairedChest("trapped_chest", [1, 0, 1], [0, 0, 1]) };
    assert.deepEqual(await joins(trapped), [5, 4]);
    assert.deepEqual(await name(trapped), ["Double Trapped Chest"]);
    const single = { "0,0,1": pairedChest("chest", [0, 0, 1]), "1,0,1": pairedChest("chest", [1, 0, 1]) };
    assert.deepEqual(await joins(single), [undefined, undefined]);
    // One says they belong together, the other belongs to a third one that isn't there.
    const broken = { "0,0,1": pairedChest("chest", [0, 0, 1], [1, 0, 1]), "1,0,1": pairedChest("chest", [1, 0, 1], [2, 0, 1]) };
    assert.deepEqual(await joins(broken), [undefined, undefined]);
});

test("containers are called by their own names", () => {
    const some = (...names) => names.map((name) => ({ name }));
    assert.equal(App.countedKinds(some("Barrel")), "1 barrel");
    assert.equal(App.countedKinds(some("Hopper", "Double Chest", "Hopper", "Bamboo Shelf", "Bamboo Shelf", "Bamboo Shelf")), "3 bamboo shelves, 2 hoppers and 1 double chest");
    assert.equal(App.countedKinds(some("Hopper", "Hopper", "Barrel", "Barrel", "Dropper", "Dropper", "Furnace", "Crafter")), "2 hoppers, 2 barrels, 2 droppers, 1 furnace and 1 crafter");
    assert.equal(App.kindNames(some("Shulker Box", "Shulker Box", "Minecart with Chest", "Minecart with Chest", "Barrel")), "shulker boxes, minecarts with chest and barrel");
    assert.equal(App.countedKinds(some("Hopper", "Hopper", "Barrel", "Dropper", "Furnace"), 3), "2 hoppers, 1 barrel and 2 others");
    assert.equal(App.theseKinds(some("Hopper", "Barrel")), "the hopper and barrel");
    assert.equal(App.theseKinds(some("Hopper", "Hopper", "Barrel")), "2 hoppers and 1 barrel");
    assert.equal(App.kindNames(some("Hopper", "Barrel", "Dropper", "Furnace")), "hopper, barrel, dropper and more");
});

test("a rail lies flat until the rail it goes up to is there", async () => {
    const rail = (direction) => ["rail", { rail_direction: direction }];
    const track = { "0,0,1": "stone", "1,0,1": "stone", "0,1,1": rail(2), "1,1,1": "stone", "1,2,1": rail(1) };
    assert.deepEqual(await looksAt(track, [0, 1, 1], "rail_direction"), ["2: 1", "3: 2"]);
    assert.deepEqual(await looksAt(track, [0, 1, 1], "rail_direction", WITHOUT_ABOVE), ["2: 1"]);
    assert.deepEqual(await looksAt({ "1,0,1": "stone", "1,1,1": rail(4), "1,1,0": "stone", "1,2,0": rail(0) }, [1, 1, 1], "rail_direction"), ["2: 0", "3: 4"]);
    // Saved like this without a rail up there, so it stays like in the file.
    assert.deepEqual(await looksAt({ "0,0,1": "stone", "0,1,1": rail(2) }, [0, 1, 1], "rail_direction"), ["2: 2"]);
});

test("a rail that slopes up to no rail is found, others are not", async () => {
    const rail = (direction) => ["golden_rail", { rail_direction: direction, rail_data_bit: false }];
    const structure = await open({ size: [3, 3, 3], blocks: { "0,0,0": rail(2), "1,0,0": "stone", "0,0,2": rail(2), "1,0,2": "stone", "1,1,2": rail(1), "2,0,1": rail(2), "0,2,1": rail(0) } });
    const at = (...place) => App.openSlopeOf(structure, structure.index(...place));
    assert.deepEqual(at(0, 0, 0), { side: 5, on: structure.index(1, 0, 0), to: structure.index(1, 1, 0) });
    assert.equal(at(0, 0, 2), undefined);
    assert.deepEqual(at(2, 0, 1), { side: 5, on: -1, to: -1 });
    assert.equal(at(0, 2, 1), undefined);
    assert.equal(at(1, 0, 0), undefined);
});

test("redstone only goes up or down to redstone that's there", async () => {
    const dust = ["redstone_wire", { redstone_signal: 0 }];
    const up = { "0,0,1": "stone", "0,1,1": dust, "1,1,1": "stone", "1,2,1": dust };
    assert.deepEqual(await looksAt(up, [0, 1, 1], "redstone_east"), ["2: side", "3: up"]);
    assert.deepEqual(await looksAt(up, [0, 1, 1], "redstone_north"), ["2: side", "3: none"]);
    assert.deepEqual(await looksAt(up, [0, 1, 1], "redstone_east", WITHOUT_ABOVE), ["2: side"]);
    const down = { "0,1,1": "stone", "0,2,1": dust, "1,0,1": "stone", "1,1,1": dust };
    assert.deepEqual(await looksAt(down, [0, 2, 1], "redstone_north"), ["3: none"]);
    assert.deepEqual(await looksAt(down, [0, 2, 1], "redstone_north", LAYER_ONLY), ["3: side"]);
});

test("trips fit in the inventory and hold everything", async () => {
    const blocks = Object.fromEntries(Array.from({ length: 10 * 20 }, (_, i) => [`${i % 10},0,${Math.floor(i / 10)}`, i < 150 ? "stone" : "dirt"]));
    blocks["0,1,0"] = ["chest", {}, { id: "Chest", Items: things([[0, "water_bucket", 1], [1, "coal", 64], [2, "coal", 10]]) }];
    const { structure, plan, materials } = await all({ size: [10, 2, 20], blocks });
    for (const room of [1, 2, 3, 27])
        checkTrips(structure, plan, materials, room);
    const [first] = App.planTrips(structure, plan.steps, 27);
    assert.equal(first.to, plan.steps.length);
    assert.equal(first.slots, 3 + 1 + 1 + 1 + 2);
    // Leaving out the chest leaves out what goes in it, but not the chest.
    assert.equal(App.planTrips(structure, plan.steps, 27, () => true)[0].slots, 3 + 1 + 1);
});

test("water needs two buckets at most, but buckets in a chest all count", async () => {
    const pool = { size: [5, 1, 5], blocks: Object.fromEntries(Array.from({ length: 25 }, (_, i) => [`${i % 5},0,${Math.floor(i / 5)}`, i % 5 % 4 && i > 4 && i < 20 ? ["water", { liquid_depth: 0 }] : "stone"])) };
    const { structure, plan } = await all(pool);
    const [trip] = App.planTrips(structure, plan.steps, 27);
    const water = trip.rows.find(({ item }) => item.id === "water_bucket");
    assert.deepEqual([water.count, water.bring, water.isRefilled, trip.slots], [9, 2, true, 3]);
});

test("progress survives a broken save, says when saving fails, and moves with a backup", () => {
    const stored = new Map();
    let isFull = false;
    globalThis.localStorage = { getItem: (key) => stored.get(key) ?? null, setItem: (key, value) => { if (isFull) throw new Error("full"); stored.set(key, value); } };
    const first = new App.Progress("abc-1");
    first.setDone({ id: "block-0-0" }, true);
    first.setHave("build|stone", 5);
    assert.equal(first.cannotSave, false);
    assert.deepEqual(new App.Progress("abc-1").saved, first.saved);
    let calls = 0;
    first.onSave = () => calls++;
    isFull = true;
    first.setHave("build|stone", 6);
    assert.deepEqual([first.cannotSave, first.have("build|stone"), calls], [true, 6, 1]);
    isFull = false;
    first.setHave("build|stone", 7);
    assert.equal(first.cannotSave, false);

    const backup = first.toBackup("Test");
    assert.deepEqual(new App.Progress("abc-1").readBackup(backup), first.saved);
    assert.throws(() => new App.Progress("other").readBackup(backup), App.FileProblem);
    for (const wrong of ["", "null", "[]", "{}", '{"kind":"structure-guide-backup"}', "not json"])
        assert.throws(() => first.readBackup(wrong), App.FileProblem);
    const odd = JSON.parse(backup);
    odd.progress = { done: [1], have: { x: -1 }, step: 0, corner: ["a", 1, 2], skipped: [2], extra: 1 };
    assert.deepEqual(first.readBackup(JSON.stringify(odd)), { ...new App.Progress("empty").saved, skipped: [2] });
    for (const broken of ["{", "null", "5", '{"done":null}']) {
        stored.set("structure-guide:broken", broken);
        assert.deepEqual(new App.Progress("broken").saved.done, []);
    }
    delete globalThis.localStorage;
});

test("the example build opens and adds up", async () => {
    vm.runInThisContext(fs.readFileSync(path.join(__dirname, "../data/example.js"), "utf8"));
    await checkBytes(Buffer.from(globalThis.EXAMPLE_BUILD, "base64"), "example.mcstructure");
});

test("redstone is off until the step that gives it power", async () => {
    const rail = ["golden_rail", { rail_direction: 1, rail_data_bit: true }];
    const { structure, plan } = await all({ size: [4, 3, 3], blocks: {
        "0,0,0": "stone", "0,1,0": ["redstone_wire", { redstone_signal: 15 }], "0,2,0": "redstone_block",
        "0,0,2": "stone", "1,0,2": "stone", "2,0,2": "stone", "0,1,2": rail, "1,1,2": rail, "0,2,2": "redstone_block",
        "3,0,0": "stone", "3,1,0": ["powered_repeater", { "minecraft:cardinal_direction": "north", repeater_delay: 0 }]
    } });
    const at = (...place) => structure.index(...place);
    const glow = (...place) => plan.glowsFrom.get(at(...place));
    assert.ok(plan.stepOf[at(0, 1, 0)] < plan.stepOf[at(0, 2, 0)]);
    assert.deepEqual(glow(0, 1, 0), { from: plan.stepOf[at(0, 2, 0)], isKnown: true });
    assert.deepEqual(glow(0, 1, 2), { from: plan.stepOf[at(0, 2, 2)], isKnown: true });
    assert.deepEqual(glow(1, 1, 2), glow(0, 1, 2));
    // Nothing here powers the repeater, so it only glows at the very end, like in the file.
    assert.deepEqual(glow(3, 1, 0), { from: plan.steps.length, isKnown: false });
    const shapes = new App.GrowingShapes(structure, (cell) => Math.max(0, plan.stepOf[cell]), (cell) => plan.glowsFrom.get(cell)?.from ?? 0);
    const looks = (...place) => shapes.looksOf(at(...place)).filter(({ notIn }) => !(notIn & 1)).map(({ block }) => block);
    assert.deepEqual(looks(0, 1, 0).map(({ states }) => states.redstone_signal), [0, 15]);
    assert.deepEqual(looks(1, 1, 2).map(({ states }) => Boolean(states.rail_data_bit)), [false, true]);
    assert.deepEqual(looks(3, 1, 0).at(0).id, "unpowered_repeater");
});

test("fences, walls, stairs and dripstone fit what's there too", async () => {
    const ROWS = 0;
    const fence = ["oak_fence"], stairs = (side) => ["oak_stairs", { weirdo_direction: side, upside_down_bit: false }];
    assert.deepEqual(await looksAt({ "0,0,1": fence, "1,0,1": fence }, [0, 0, 1], "minecraft:connection_east", 0, ROWS), ["1: false", "2: true"]);
    assert.deepEqual(await looksAt({ "0,0,1": ["cobblestone_wall"], "1,0,1": ["cobblestone_wall"], "0,1,1": "stone" }, [0, 0, 1], "wall_connection_type_east"), ["1: short", "2: tall"]);
    assert.deepEqual(await looksAt({ "0,0,1": stairs(0), "1,0,1": stairs(2) }, [0, 0, 1], "minecraft:corner", 0, ROWS), ["1: none", "2: outer_right"]);
    const drip = (thickness) => ["pointed_dripstone", { hanging: false, dripstone_thickness: thickness }];
    assert.deepEqual(await looksAt({ "1,0,1": drip("base"), "1,1,1": drip("frustum"), "1,2,1": drip("tip") }, [1, 0, 1], "dripstone_thickness"), ["1: tip", "2: frustum", "3: base"]);
});

test("old and new file format give the same blocks", async () => {
    const options = { size: [2, 1, 1], blocks: { "0,0,0": "stone", "1,0,0": "dirt" } };
    for (const isCompressed of [false, true])
        assert.deepEqual((await all({ ...options, isCompressed })).build, { Stone: 1, Dirt: 1 });
});

test("one item puts down both halves of doors, beds and tall plants", async () => {
    const door = { "minecraft:cardinal_direction": "south", door_hinge_bit: false, open_bit: false };
    const { build } = await all({ size: [4, 3, 1], blocks: {
        "0,0,0": "stone", "1,0,0": "stone", "2,0,0": "stone", "3,0,0": "grass_block",
        "0,1,0": ["wooden_door", { ...door, upper_block_bit: false }], "0,2,0": ["wooden_door", { ...door, upper_block_bit: true }],
        "1,1,0": ["bed", { direction: 3, head_piece_bit: false, occupied_bit: false }, { color: byte(11) }], "2,1,0": ["bed", { direction: 3, head_piece_bit: true, occupied_bit: false }, { color: byte(11) }],
        "3,1,0": ["sunflower", { upper_block_bit: false }], "3,2,0": ["sunflower", { upper_block_bit: true }]
    } });
    assert.deepEqual(build, { Stone: 3, "Grass Block": 1, "Oak Door": 1, "Blue Bed": 1, Sunflower: 1 });
});

test("doors, beds and tall plants go in whole, in one step", async () => {
    const door = { "minecraft:cardinal_direction": "south", door_hinge_bit: false, open_bit: false };
    const blocks = Object.fromEntries(Array.from({ length: 36 }, (_, i) => [`${i % 6},0,${Math.floor(i / 6)}`, "grass_block"]));
    Object.assign(blocks, {
        "0,1,0": ["wooden_door", { ...door, upper_block_bit: false }], "0,2,0": ["wooden_door", { ...door, upper_block_bit: true }],
        "2,1,0": ["sunflower", { upper_block_bit: false }], "2,2,0": ["sunflower", { upper_block_bit: true }],
        // One bed for each way it can point: south, west, north, east.
        "0,1,2": ["bed", { direction: 0, head_piece_bit: false }], "0,1,3": ["bed", { direction: 0, head_piece_bit: true }],
        "2,1,2": ["bed", { direction: 1, head_piece_bit: false }], "1,1,2": ["bed", { direction: 1, head_piece_bit: true }],
        "3,1,3": ["bed", { direction: 2, head_piece_bit: false }], "3,1,2": ["bed", { direction: 2, head_piece_bit: true }],
        "4,1,2": ["bed", { direction: 3, head_piece_bit: false }], "5,1,2": ["bed", { direction: 3, head_piece_bit: true }],
        // The bottom of this door was outside the saved area, so its top still needs a place in the plan.
        "4,1,5": ["wooden_door", { ...door, upper_block_bit: true }],
        "1,1,0": "stone", "1,2,0": "stone", "1,3,0": "stone", "0,3,0": "stone"
    });
    const { structure, plan, materials } = await all({ size: [6, 4, 6], blocks });
    const at = (...place) => structure.index(...place);
    const pairs = [[[0, 1, 0], [0, 2, 0]], [[2, 1, 0], [2, 2, 0]], [[0, 1, 2], [0, 1, 3]], [[2, 1, 2], [1, 1, 2]], [[3, 1, 3], [3, 1, 2]], [[4, 1, 2], [5, 1, 2]]];
    for (const [first, second] of pairs) {
        assert.equal(App.secondHalfOf(structure, at(...first)), at(...second), `${first}`);
        assert.equal(App.secondHalfOf(structure, at(...second)), -1);
        assert.ok(plan.stepOf[at(...first)] > 0);
        assert.equal(plan.stepOf[at(...second)], plan.stepOf[at(...first)], `${first}`);
    }
    assert.ok(plan.stepOf[at(4, 1, 5)] > 0);
    assert.ok(plan.stepOf[at(0, 3, 0)] > plan.stepOf[at(0, 2, 0)]);
    const placed = plan.steps.flatMap(({ cells }) => cells);
    assert.equal(placed.length, new Set(placed).size);
    checkTrips(structure, plan, materials, 27);
});

test("tall seagrass waits for the water around both halves", async () => {
    const wall = (y) => Object.fromEntries(Array.from({ length: 9 }, (_, i) => [`${i % 3},${y},${Math.floor(i / 3)}`, i === 4 && y > 0 ? "air" : "stone"]));
    const { structure, plan } = await all({ size: [3, 3, 3], blocks: { ...wall(0), ...wall(1), ...wall(2), "1,1,1": ["seagrass", { sea_grass_type: "double_bot" }], "1,2,1": ["seagrass", { sea_grass_type: "double_top" }] }, second: { "1,1,1": ["water", { liquid_depth: 0 }], "1,2,1": ["water", { liquid_depth: 0 }] } });
    const [low, high] = [structure.index(1, 1, 1), structure.index(1, 2, 1)];
    assert.equal(plan.stepOf[low], plan.stepOf[high]);
    assert.ok(plan.waterStepOf[low] > 0 && plan.waterStepOf[high] > 0);
    assert.ok(plan.stepOf[low] > Math.max(plan.waterStepOf[low], plan.waterStepOf[high]));
});

test("blocks turn into the items a player has", async () => {
    const { build } = await all(row([
        ["redstone_wire", { redstone_signal: 9 }], ["powered_repeater", { "minecraft:cardinal_direction": "north", repeater_delay: 1 }], ["unlit_redstone_torch", { torch_facing_direction: "top" }],
        ["lit_redstone_lamp"], ["oak_wall_sign".replace("oak_", ""), { facing_direction: 2 }], ["wheat", { growth: 7 }], ["smooth_stone_double_slab", { "minecraft:vertical_half": "bottom" }],
        ["snow_layer", { height: 3, covered_bit: false }], ["white_candle", { candles: 2, lit: false }], ["piston_arm_collision", { facing_direction: 1 }], ["sticky_piston", { facing_direction: 1 }], "air"
    ]));
    assert.equal(build["Redstone Dust"], 1);
    assert.equal(build.Repeater, 1);
    assert.equal(build["Redstone Torch"], 1);
    assert.equal(build["Redstone Lamp"], 1);
    assert.equal(build["Oak Sign"], 1);
    assert.equal(build["Wheat Seeds"], 1);
    assert.equal(build["Smooth Stone Slab"], 2);
    assert.equal(build["White Candle"], 3);
    assert.equal(build["Sticky Piston"], 1);
    assert.equal(Object.values(build).reduce((a, b) => a + b), 16, JSON.stringify(build));
});

test("old block names still work", async () => {
    const { build } = await all(row([["wool", { color: "red" }], ["stone", { stone_type: "granite" }], ["planks", { wood_type: "spruce" }], ["concrete", { color: "silver" }], ["stained_glass", { color: "light_blue" }]]));
    assert.deepEqual(build, { "Red Wool": 1, Granite: 1, "Spruce Planks": 1, "Light Gray Concrete": 1, "Light Blue Stained Glass": 1 });
});

test("only water sources need a bucket, also inside blocks and bubble columns", async () => {
    const { build, materials } = await all({
        size: [5, 2, 1], blocks: { "0,0,0": ["water", { liquid_depth: 0 }], "1,0,0": ["flowing_water", { liquid_depth: 1 }], "2,0,0": ["bubble_column", { drag_down: false }], "3,0,0": ["oak_slab", { "minecraft:vertical_half": "bottom" }], "4,0,0": ["lava", { liquid_depth: 0 }] },
        second: { "2,0,0": ["water", { liquid_depth: 0 }], "3,0,0": ["water", { liquid_depth: 0 }] }
    });
    assert.equal(build["Water Bucket"], 3);
    assert.equal(build["Lava Bucket"], 1);
    assert.equal(materials.placedWater, 3);
});

test("containers keep their slots, names and what's inside shulker boxes", async () => {
    const inner = things([[4, "diamond", 7]]);
    const chest = (half) => ({ id: "Chest", x: half, y: 0, z: 0, pairx: 1 - half, pairz: 0, pairlead: byte(1 - half), Items: things(half === 0 ? [[0, "undyed_shulker_box", 1, { tag: { Items: inner } }]] : [[26, "stick", 64, { tag: { display: { Name: "§cFilter" } } }]]) });
    const { containers, fill } = await all({ size: [3, 1, 1], blocks: {
        "0,0,0": ["chest", { "minecraft:cardinal_direction": "north" }, chest(0)], "1,0,0": ["chest", { "minecraft:cardinal_direction": "north" }, chest(1)],
        "2,0,0": ["hopper", { facing_direction: 0, toggle_bit: false }, { id: "Hopper", x: 2, y: 0, z: 0, Items: things([[1, "cobblestone", 32]]) }]
    } });
    assert.equal(containers.length, 2);
    assert.equal(containers[0].name, "Double Chest");
    assert.deepEqual(containers[0].slots.map(({ slot, count }) => [slot, count]), [[0, 1], [53, 64]]);
    assert.equal(containers[0].slots[0].item.inside[0].slot, 4);
    assert.equal(containers[0].slots[1].item.customName, "Filter");
    assert.deepEqual(containers[1].slots.map(({ slot, count, item }) => [slot, count, item.name]), [[1, 32, "Cobblestone"]]);
    assert.deepEqual(fill, { 'Stick named "Filter"': 64, Cobblestone: 32, Diamond: 7, "Shulker Box": 1 });
});

test("minecarts, armor stands and item frames count, with what they hold", async () => {
    const { containers, build, fill, plan } = await all({
        size: [3, 2, 1], origin: [100, 64, -20],
        blocks: { "0,0,0": "stone", "1,0,0": "stone", "2,0,0": "stone", "0,1,0": ["rail", { rail_direction: 1 }], "2,1,0": ["frame", { facing_direction: 4 }, { id: "ItemFrame", Item: { Name: "minecraft:map", Count: byte(1), Damage: short(0) } }] },
        entities: [
            { identifier: "minecraft:hopper_minecart", Pos: [float(100.5), float(65), float(-19.5)], ChestItems: things([[2, "tnt", 5]]) },
            { identifier: "minecraft:armor_stand", Pos: [float(101.5), float(65), float(-19.5)], Armor: things([[0, "iron_helmet", 1]]) },
            { identifier: "minecraft:cow", Pos: [float(101.5), float(65), float(-19.5)] }
        ]
    });
    assert.equal(build["Minecart with Hopper"], 1);
    assert.equal(build["Armor Stand"], 1);
    assert.equal(build["Item Frame"], 1);
    assert.equal(fill.TNT, 5);
    assert.equal(fill["Iron Helmet"], 1);
    assert.deepEqual(containers.find(({ name }) => /Hopper/.test(name)).position, [0, 1, 0]);
    assert.ok(plan.steps.findIndex(({ kind }) => kind === "things") > plan.steps.findIndex(({ kind }) => kind === "attached"));
});

test("things that need a block come after it, water after its walls, filling after placing", async () => {
    const walls = {};
    for (let x = 0; x < 3; x++) {
        for (let z = 0; z < 3; z++) {
            walls[`${x},0,${z}`] = "stone";
            walls[`${x},1,${z}`] = "glass";
        }
    }
    const { stepAt, plan } = await all({ size: [3, 4, 3], blocks: {
        ...walls, "1,1,1": ["water", { liquid_depth: 0 }], "0,2,0": "sand", "0,3,0": ["redstone_torch", { torch_facing_direction: "top" }],
        "2,2,2": ["chest", { "minecraft:cardinal_direction": "north" }, { id: "Chest", x: 2, y: 2, z: 2, Items: things([[0, "stick", 1]]) }], "2,3,2": "stone"
    } });
    assert.ok(stepAt(1, 1, 1) > stepAt(0, 1, 1) && stepAt(1, 1, 1) > stepAt(1, 0, 1));
    assert.ok(stepAt(0, 2, 0) > stepAt(0, 1, 0));
    assert.ok(stepAt(0, 3, 0) > stepAt(0, 2, 0));
    const fill = plan.steps.find(({ kind }) => kind === "fill");
    assert.ok(fill.number > stepAt(2, 2, 2));
    assert.ok(fill.number < stepAt(2, 3, 2), "a chest under a full block has to be filled before the block goes on");
});

// A stone box, 5 wide and as high as you want, with one block of room inside at 2,1,2 and a doorless wall around it.
const box = (height, changes) => {
    const blocks = {};
    for (let x = 0; x < 5; x++) for (let y = 0; y < height; y++) for (let z = 0; z < 5; z++) blocks[`${x},${y},${z}`] = "stone";
    return { size: [5, height, 5], blocks: { ...blocks, ...changes } };
};
const stepOfKind = ({ plan }, kind) => plan.steps.filter((step) => step.kind === kind);

test("a lever, a barrel and a minecart that get closed in are done while you can still get to them", async () => {
    const barrel = ["barrel", { facing_direction: 1 }, { id: "Barrel", x: 2, y: 1, z: 2, Items: things([[0, "stick", 1]]) }];
    const inside = await all(box(6, { "2,1,2": barrel, "2,2,2": ["lever", { lever_direction: "up_north_south", open_bit: true }] }));
    const [levers, fill] = [stepOfKind(inside, "levers"), stepOfKind(inside, "fill")];
    assert.ok(levers.length === 1 && levers[0].isEarly && fill.length === 1 && fill[0].isEarly);
    assert.ok(levers[0].number > inside.stepAt(2, 2, 2) && levers[0].number < inside.stepAt(2, 3, 2));
    assert.ok(fill[0].number > inside.stepAt(2, 1, 2) && fill[0].number < inside.stepAt(2, 3, 2));
    assert.ok([...levers, ...fill].every(({ closed }) => closed.length === 0));

    const free = await all({ size: [3, 2, 1], blocks: { "0,0,0": "stone", "1,0,0": "stone", "2,0,0": "stone", "1,1,0": ["lever", { lever_direction: "up_north_south", open_bit: true }], "2,1,0": barrel } });
    assert.ok([...stepOfKind(free, "levers"), ...stepOfKind(free, "fill")].every(({ isEarly, isFinish }) => !isEarly && isFinish));

    const cart = { identifier: "minecraft:chest_minecart", Pos: [2.5, 2.1, 2.5].map(float), ChestItems: things([[0, "stick", 3]]) };
    const track = await all({ ...box(6, { "2,2,2": ["rail", { rail_direction: 0 }] }), entities: [cart] });
    const [put] = stepOfKind(track, "things");
    const [load] = stepOfKind(track, "fill");
    assert.ok(put.isEarly && put.number > track.stepAt(2, 2, 2) && load.number > put.number && load.number < track.stepAt(2, 3, 2));
});

test("a gap that goes around a corner is no way to get to something", async () => {
    // From the barrel the gap goes up, then two blocks sideways, then up again.
    const barrel = (x) => ["barrel", { facing_direction: 1 }, { id: "Barrel", x, y: 1, z: 2, Items: things([[0, "stick", 1]]) }];
    const gap = ["1,2,2", "1,3,2", "2,3,2", "3,3,2", "3,4,2", "3,5,2", "3,6,2", "3,7,2"];
    const bent = await all(box(8, { "1,1,2": barrel(1), ...Object.fromEntries(gap.map((place) => [place, "air"])) }));
    assert.ok(stepOfKind(bent, "fill")[0].isEarly);
    const straight = await all(box(4, { "2,1,2": barrel(2), "2,2,2": "air", "2,3,2": "air" }));
    assert.ok(stepOfKind(straight, "fill")[0].isFinish);
});

test("a roof waits when something still has to go under it", async () => {
    // The dripstone hangs from the roof, and the water next to it waits for the dripstone.
    const { structure, plan, stepAt } = await all(box(4, { "2,1,2": ["water", { liquid_depth: 0 }], "3,1,2": ["pointed_dripstone", { hanging: true, dripstone_thickness: "tip" }] }));
    const [roof, hole] = [structure.index(2, 2, 2), structure.index(4, 1, 2)];
    const closes = (cell) => plan.steps.find(({ kind, cells }) => kind === "close" && cells.includes(cell));
    assert.ok(closes(hole).number > stepAt(3, 1, 2) && closes(hole).number < stepAt(2, 1, 2));
    assert.ok(closes(roof).number > stepAt(2, 1, 2) && closes(roof).number < stepAt(2, 3, 2));
    assert.ok(plan.steps.every(({ closed = [] }) => closed.length === 0));
    assert.equal(new Set(plan.steps.map(({ id }) => id)).size, plan.steps.length);
});

test("a block in the air is marked for a temporary block, a hanging one waits for its ceiling", async () => {
    const { structure, plan, stepAt } = await all({ size: [5, 4, 1], blocks: { "0,0,0": "stone", "4,2,0": "stone", "0,1,0": "stone", "0,2,0": "stone", "0,3,0": "stone", "1,3,0": "stone", "1,2,0": ["lantern", { hanging: true }] } });
    assert.deepEqual([...plan.planner.needsTemporary], [structure.index(4, 2, 0)]);
    assert.ok(stepAt(1, 2, 0) > stepAt(1, 3, 0));
});

const OFF_TORCH_WEST = ["unlit_redstone_torch", { torch_facing_direction: "east" }];
const torchStep = ({ plan, stepAt }, ...place) => plan.steps[stepAt(...place) - 1];

test("a torch that stays off waits until the block it sits on has power", async () => {
    // The torch hangs on the side of a block, and the dust that powers that block lies one layer higher.
    const dust = await all({ size: [3, 3, 1], blocks: { "0,0,0": OFF_TORCH_WEST, "1,0,0": "stone", "2,0,0": "stone", "1,1,0": ["redstone_wire", { redstone_signal: 15 }], "2,1,0": "redstone_block", "2,2,0": "stone" } });
    assert.equal(torchStep(dust, 0, 0, 0).kind, "torches");
    assert.equal(torchStep(dust, 0, 0, 0).waitsFor, "ready");
    assert.ok(dust.stepAt(0, 0, 0) > dust.stepAt(1, 1, 0) && dust.stepAt(0, 0, 0) > dust.stepAt(2, 1, 0));
    assert.ok(dust.stepAt(0, 0, 0) < dust.stepAt(2, 2, 0), "it doesn't have to wait longer than that");
    assert.equal(dust.build["Redstone Torch"], 1);

    const lever = await all({ size: [3, 1, 1], blocks: { "0,0,0": OFF_TORCH_WEST, "1,0,0": "stone", "2,0,0": ["lever", { lever_direction: "east", open_bit: true }] } });
    assert.ok(lever.stepAt(0, 0, 0) > lever.plan.steps.find(({ kind }) => kind === "levers").number);

    const chest = await all({ size: [4, 2, 1], blocks: { "0,0,0": OFF_TORCH_WEST, "1,0,0": "stone", "2,0,0": ["powered_comparator", { "minecraft:cardinal_direction": "east", output_lit_bit: true, output_subtract_bit: false }], "3,0,0": ["barrel", { facing_direction: 1 }, { id: "Barrel", x: 3, y: 0, z: 0, Items: things([[0, "stick", 64]]) }] } });
    assert.ok(chest.stepAt(0, 0, 0) > chest.plan.steps.find(({ kind }) => kind === "fill").number);
});

test("a chest or shulker box is filled before something blocks its lid", async () => {
    const box = (id, facing) => [id, {}, { id: /shulker/.test(id) ? "ShulkerBox" : "Chest", x: 1, y: 1, z: 1, ...(facing === undefined ? {} : { facing: byte(facing) }), Items: things([[0, "stick", 1]]) }];
    const floor = Object.fromEntries([0, 1, 2].flatMap((x) => [0, 1, 2].map((z) => [`${x},0,${z}`, "stone"])));
    // Only the block at the lid differs. Everything is easy to reach from the sides.
    const fillOf = async (container, place, block) => {
        const made = await all({ size: [3, 4, 3], blocks: { ...floor, "1,1,1": container, "0,1,0": "stone", "0,2,0": "stone", "0,3,0": "stone", [place]: block } });
        const step = made.plan.steps.find(({ kind }) => kind === "fill");
        return { ...step, lid: made.stepAt(...place.split(",").map(Number)), cell: made.structure.index(...place.split(",").map(Number)) };
    };
    const above = "1,2,1";
    const top = ["stone_block_slab", { "minecraft:vertical_half": "top" }], bottom = ["stone_block_slab", { "minecraft:vertical_half": "bottom" }];
    for (const [container, block] of [["chest", "stone"], ["chest", "undyed_shulker_box"], ["chest", bottom], ["undyed_shulker_box", "stone"], ["blue_shulker_box", "glass"], ["undyed_shulker_box", bottom]]) {
        const fill = await fillOf(box(container, /shulker/.test(container) ? 1 : undefined), above, block);
        assert.ok(fill.isEarly && fill.number < fill.lid && !fill.closed?.length, `${container} under ${block}`);
    }
    for (const [container, block] of [["chest", "glass"], ["chest", "chest"], ["chest", top], ["undyed_shulker_box", top], ["barrel", "stone"]]) {
        const fill = await fillOf(box(container, /shulker/.test(container) ? 1 : undefined), above, block);
        assert.ok(!fill.isEarly && fill.number > fill.lid, `${container} under ${block}`);
    }
    // These open to a block that goes in with them, or that's already there. Then the step says which block to break.
    for (const [facing, place] of [[5, "2,1,1"], [0, "1,0,1"]]) {
        const fill = await fillOf(box("undyed_shulker_box", facing), place, "stone");
        assert.deepEqual(fill.closed.map(({ opener }) => opener), [fill.cell]);
    }
});

test("a comparator lights up when the container it reads is filled, also when the block behind it has power", async () => {
    const barrel = ["barrel", { facing_direction: 1 }, { id: "Barrel", x: 3, y: 0, z: 0, Items: things([[0, "stick", 64]]) }];
    const comparator = ["powered_comparator", { "minecraft:cardinal_direction": "east", output_lit_bit: true, output_subtract_bit: false }];
    for (const blocks of [{ "1,0,0": comparator, "2,0,0": barrel }, { "1,0,0": comparator, "2,0,0": "stone", "3,0,0": barrel }, { "1,0,0": comparator, "2,0,0": "stone", "3,0,0": barrel, "2,1,0": ["redstone_torch", { torch_facing_direction: "top" }], "2,0,1": "redstone_block" }]) {
        const { structure, plan } = await all({ size: [4, 2, 2], blocks: { ...blocks, "0,0,0": ["redstone_wire", { redstone_signal: 1 }] } });
        const fill = plan.steps.find(({ kind }) => kind === "fill").number;
        assert.deepEqual([[1, 0, 0], [0, 0, 0]].map((place) => plan.glowsFrom.get(structure.index(...place))), [{ from: fill, isKnown: true }, { from: fill, isKnown: true }]);
    }
});

test("what powers a torch is built ahead, then the torch, then the guide goes back to layer by layer", async () => {
    const dust = (signal) => ["redstone_wire", { redstone_signal: signal }];
    const floor = Object.fromEntries([0, 1, 2, 3, 4, 5].flatMap((x) => [0, 1, 2].map((z) => [`${x},0,${z}`, "stone"])));
    // Dust climbs from the block the torch sits on up to a redstone block in layer 5. The tower at the back has nothing to do with it.
    const { plan, stepAt } = await all({ size: [6, 5, 3], blocks: {
        ...floor, "0,1,0": OFF_TORCH_WEST, "1,1,0": "stone", "1,2,0": dust(13), "2,2,0": "stone", "2,3,0": dust(14), "3,3,0": "stone", "3,4,0": dust(15), "4,4,0": "redstone_block",
        "0,1,1": dust(0), "5,1,2": "stone", "5,2,2": "stone", "5,3,2": "stone", "5,4,2": "stone"
    } });
    const torch = stepAt(0, 1, 0);
    const power = [[1, 2, 0], [2, 3, 0], [3, 4, 0], [4, 4, 0]].map((place) => stepAt(...place));
    assert.deepEqual([...new Set(power.map((step) => plan.steps[step - 1].kind))], ["ahead"]);
    assert.ok(Math.max(...power) < torch && stepAt(5, 1, 2) < Math.min(...power));
    assert.ok(stepAt(0, 1, 1) > torch && stepAt(5, 2, 2) > stepAt(0, 1, 1));
    assert.ok(stepAt(5, 2, 2) < stepAt(5, 3, 2) && stepAt(5, 3, 2) < stepAt(5, 4, 2));
});

test("mangrove roots are a full block, not a plant that needs ground", () => {
    assert.deepEqual(["mangrove_roots", "muddy_mangrove_roots", "crimson_roots"].map((id) => App.roleOf({ id, states: {} })), ["block", "block", "attached"]);
});

test("a lit torch and a torch without known power are not held back forever", async () => {
    const lit = await all({ size: [2, 2, 1], blocks: { "0,0,0": ["redstone_torch", { torch_facing_direction: "east" }], "1,0,0": "stone" } });
    assert.equal(torchStep(lit, 0, 0, 0).kind, "attached");
    const unknown = await all({ size: [2, 2, 1], blocks: { "0,0,0": OFF_TORCH_WEST, "1,0,0": "stone" } });
    assert.equal(torchStep(unknown, 0, 0, 0).waitsFor, "unknown");
    // Walled in on all sides: it can't wait until the end.
    const walls = {};
    for (let x = 0; x < 9; x++) for (let y = 0; y < 9; y++) for (let z = 0; z < 9; z++) walls[`${x},${y},${z}`] = "stone";
    const covered = await all({ size: [9, 9, 9], blocks: { ...walls, "4,4,4": OFF_TORCH_WEST } });
    assert.ok(torchStep(covered, 4, 4, 4).isCovered);
    assert.ok(covered.stepAt(4, 4, 4) < covered.stepAt(4, 5, 4));
    // A powered piston switches off the torch on it.
    const piston = await all({ size: [3, 1, 1], blocks: { "0,0,0": OFF_TORCH_WEST, "1,0,0": ["piston", { facing_direction: 1 }], "2,0,0": "redstone_block" } });
    assert.equal(torchStep(piston, 0, 0, 0).waitsFor, "ready");
});

test("parts that a new torch would set off wait until that torch is in", async () => {
    const top = { torch_facing_direction: "top" };
    const facing = (id, side) => [id, { "minecraft:cardinal_direction": side, repeater_delay: 0 }];
    // A lit torch powers the block under the torch that stays off. Next to it lie dust, a repeater that listens to it and one that doesn't.
    const { structure, plan, stepAt, build } = await all({ size: [3, 3, 3], blocks: {
        "0,0,0": "stone", "1,0,0": "stone", "2,0,0": "stone", "0,0,1": "stone", "2,0,1": "stone", "0,0,2": "stone", "1,0,2": "stone", "2,0,2": "stone",
        "1,0,1": "redstone_block", "1,1,1": ["unlit_redstone_torch", top], "0,1,1": ["redstone_wire", { redstone_signal: 0 }],
        "2,1,1": facing("unpowered_repeater", "west"), "1,1,0": facing("unpowered_repeater", "east"), "1,1,2": ["dropper", { facing_direction: 1 }]
    } });
    const torch = stepAt(1, 1, 1);
    assert.ok(stepAt(0, 1, 1) > torch && stepAt(2, 1, 1) > torch);
    assert.ok(stepAt(1, 1, 0) < torch && stepAt(1, 1, 2) < torch);
    assert.deepEqual(App.machinesBesideTorch(structure, structure.index(1, 1, 1)), [structure.index(1, 1, 2)]);
    assert.equal(new Set(plan.steps.map(({ id }) => id)).size, plan.steps.length);
    assert.equal(build["Redstone Dust"], 1);
    assert.equal(build.Repeater, 2);
});

test("a block on top of a torch that stays off needs no temporary block", async () => {
    const top = { torch_facing_direction: "top" };
    const { plan, build } = await all({ size: [1, 7, 1], blocks: { "0,0,0": "stone", "0,1,0": ["redstone_torch", top], "0,2,0": "stone", "0,3,0": ["unlit_redstone_torch", top], "0,4,0": "stone", "0,5,0": ["redstone_torch", top], "0,6,0": "stone" } });
    assert.equal(plan.planner.needsTemporary.size, 0);
    assert.deepEqual(build, { Stone: 4, "Redstone Torch": 3 });
});

test("directions are told the right way around", async () => {
    const { structure } = await all(row([
        ["unpowered_repeater", { "minecraft:cardinal_direction": "north", repeater_delay: 3 }], ["unpowered_comparator", { "minecraft:cardinal_direction": "east", output_subtract_bit: true, output_lit_bit: false }],
        ["observer", { "minecraft:facing_direction": "up", powered_bit: false }], ["hopper", { facing_direction: 4, toggle_bit: false }], ["piston", { facing_direction: 2 }]
    ]));
    const text = (x) => App.describe(structure.blockAt(structure.index(x, 0, 0))).text.join(", ");
    assert.equal(text(0), "signal goes south, delay 4 (use it 3 times)");
    assert.match(text(1), /signal goes west, subtract mode/);
    assert.equal(text(2), "face looks up, signal comes out down");
    assert.equal(text(3), "pours to the west");
    assert.equal(text(4), "pushes south");
});

const looking = (side) => ["observer", { "minecraft:facing_direction": side, powered_bit: false }];

test("an observer goes in after the block it looks at", async () => {
    // Two observers in a row look at a block, and one on the ground looks up at a block above it.
    const { stepAt, plan, structure } = await all({ size: [5, 3, 1], blocks: {
        "0,0,0": ["stone"], "1,0,0": looking("west"), "2,0,0": looking("west"), "3,0,0": ["stone"], "4,0,0": looking("up"), "4,1,0": ["stone"], "3,1,0": ["stone"]
    } });
    assert.ok(stepAt(0, 0, 0) < stepAt(1, 0, 0) && stepAt(1, 0, 0) < stepAt(2, 0, 0) && stepAt(4, 1, 0) < stepAt(4, 0, 0));
    assert.equal(plan.planner.needsTemporary.size, 0);
    assert.ok(plan.steps.every((step) => App.setsOffObservers(structure, plan, step).length === 0));
});

test("an observer that has to be there first goes in early, and the step that sets it off says so", async () => {
    const repeater = ["unpowered_repeater", { "minecraft:cardinal_direction": "north", repeater_delay: 0 }];
    const onTop = await all({ size: [1, 2, 1], blocks: { "0,0,0": looking("up"), "0,1,0": repeater } });
    assert.ok(onTop.stepAt(0, 0, 0) < onTop.stepAt(0, 1, 0));
    assert.equal(App.setsOffObservers(onTop.structure, onTop.plan, onTop.plan.steps[onTop.stepAt(0, 1, 0) - 1]).length, 1);
    // Two that look at each other: one of them has to go first.
    const pair = await all({ size: [2, 1, 1], blocks: { "0,0,0": looking("east"), "1,0,0": looking("west") } });
    assert.ok(pair.stepAt(0, 0, 0) > 0 && pair.stepAt(1, 0, 0) > 0 && pair.stepAt(0, 0, 0) !== pair.stepAt(1, 0, 0));
    // The file can have a repeater with nothing under it.
    const floating = await all({ size: [2, 2, 1], blocks: { "0,1,0": looking("east"), "1,1,0": repeater } });
    assert.ok(floating.stepAt(0, 1, 0) > 0 && floating.stepAt(1, 1, 0) > 0);
    // What stands on an observer waits with it, but never forever.
    const tower = await all({ size: [2, 4, 1], blocks: { "0,0,0": looking("east"), "1,0,0": ["stone"], "0,1,0": looking("up"), "0,2,0": ["stone"], "0,3,0": repeater } });
    assert.ok([0, 1, 2, 3].every((y) => tower.stepAt(0, y, 0) > 0));
});

test("signs say what to write on which line, and need glow ink, dye and honeycomb", async () => {
    const side = (Text, color = 0, glow = 0) => ({ Text, SignTextColor: (0xff000000 | color) | 0, IgnoreLighting: byte(glow) });
    const sign = (front, back, waxed = 0) => ({ id: "Sign", FrontText: front, BackText: back, IsWaxed: byte(waxed) });
    const { structure, plan, build } = await all({ size: [3, 2, 2], blocks: {
        "0,0,0": "stone", "1,0,0": "stone", "2,0,0": "stone",
        "0,0,1": ["wall_sign", { facing_direction: 3 }, sign(side("\nRunning\n\n§lStart", 0xb02e26, 1), side(""), 1)],
        "1,1,0": ["standing_sign", { ground_sign_direction: 0 }, sign(side("Item Input"), side("Back", 0, 1))],
        "2,1,0": ["standing_sign", { ground_sign_direction: 8 }, sign(side(""), side(""))]
    } });
    const words = (...place) => App.signText(structure.data.get(structure.index(...place)));
    assert.deepEqual(words(0, 0, 1), ['write on the front: line 2: "Running", line 4: "Start"']);
    assert.deepEqual(words(1, 1, 0), ['write on the front: "Item Input"', 'write on the back: "Back"']);
    assert.deepEqual(words(2, 1, 0), []);
    assert.equal(build["Glow Ink Sac"], 2);
    assert.equal(build["Red Dye"], 1);
    assert.equal(build.Honeycomb, 1);
    assert.equal(build["Black Dye"], undefined);
    // The words are on the south side of a sign that faces south, and the back is on the north side.
    const { signs } = App.findSigns(structure, plan.stepOf);
    const depthOf = (i) => signs[i].shape.signs[0].start[2];
    const [front, back] = signs.map(({ cell }, i) => (cell === structure.index(1, 1, 0) ? depthOf(i) : undefined)).filter((depth) => depth !== undefined);
    assert.equal(signs.length, 3);
    assert.ok(front > 0.5 && back < 0.5);
});

test("a trapdoor shows the side it stands against when it's open", () => {
    // direction 0 to 3, and where the open trapdoor's shape stands: along which axis (0 west to east, 2 north to south) and at which end.
    const sides = [["west", 4, 0, 0], ["east", 5, 0, 1], ["north", 2, 2, 0], ["south", 3, 2, 1]];
    const { shapes } = App.game;
    sides.forEach(([name, side, axis, end], direction) => {
        const describe = (isOpen, isHigh) => App.describe({ id: "trapdoor", states: { direction, open_bit: isOpen, upside_down_bit: isHigh } });
        const open = { id: "trapdoor", states: { direction, open_bit: 1, upside_down_bit: 0 } };
        const spots = shapes.facesOf(open).map((face) => App.quadOf(shapes.faces, face)).flatMap(({ start, right, up }) => [start[axis], start[axis] + right[axis] + up[axis]]);
        assert.ok(spots.every((spot) => Math.abs(spot - end) < 0.2), name);
        assert.deepEqual([describe(0, 0).arrow, describe(1, 0).arrow], [side, side]);
        assert.deepEqual(describe(0, 0).text, ["closed, at the bottom", `opens up, against the ${name} side`]);
        assert.deepEqual(describe(0, 1).text, ["closed, at the top", `opens down, against the ${name} side`]);
        assert.deepEqual([describe(0, 0).mark, describe(0, 1).mark], ["", "T"]);
    });
});

test("two observers that look at each other are a clock that gives power", async () => {
    // From the west: a torch on a stone, a repeater that powers that stone, and a stone behind two observers.
    const build = (delay, second = "west") => {
        const blocks = {
            "0,1,0": OFF_TORCH_WEST, "1,1,0": ["stone"], "2,1,0": ["powered_repeater", { "minecraft:cardinal_direction": "east", repeater_delay: delay }],
            "3,1,0": ["stone"], "4,1,0": looking("east"), "5,1,0": looking(second)
        };
        for (const x of [0, 1, 2, 3, 4, 5])
            blocks[`${x},0,0`] = ["stone"];
        return all({ size: [6, 2, 1], blocks });
    };
    const steady = await build(3);
    const clock = Math.max(steady.stepAt(4, 1, 0), steady.stepAt(5, 1, 0));
    assert.deepEqual(steady.plan.glowsFrom.get(steady.structure.index(2, 1, 0)), { from: clock, isKnown: true });
    assert.equal(steady.plan.steps[steady.stepAt(0, 1, 0) - 1].waitsFor, "ready");
    assert.ok(steady.stepAt(0, 1, 0) > clock);
    // A fast repeater flickers along with the clock, and one observer by itself gives no power.
    const fast = await build(0);
    assert.equal(fast.plan.glowsFrom.get(fast.structure.index(2, 1, 0)).isKnown, true);
    assert.equal(fast.plan.steps[fast.stepAt(0, 1, 0) - 1].waitsFor, "unknown");
    const single = await build(3, "up");
    assert.equal(single.plan.glowsFrom.get(single.structure.index(2, 1, 0)).isKnown, false);
});

test("every kind of clock goes on and off, from the step that starts it", async () => {
    const facing = (id, side, states) => [id, { "minecraft:cardinal_direction": side, ...states }];
    const dust = (signal) => ["redstone_wire", { redstone_signal: signal }];
    const run = async (blocks) => {
        const floor = Object.keys(blocks).map((place) => [place.replace(",1,", ",0,"), "stone"]);
        const made = await all({ size: [6, 2, 2], blocks: { ...blocks, ...Object.fromEntries(floor) } });
        const rhythms = App.findRhythms(made.structure, () => true);
        const at = (x, z) => rhythms.get(made.structure.index(x, 1, z))?.ticks;
        return { ...made, at, from: (x, z) => made.plan.pulsesFrom.get(made.structure.index(x, 1, z))?.from };
    };
    // Two observers that look at each other flash in turn, and the dust behind them goes along. A lamp is too slow for that.
    const pair = await run({ "0,1,0": looking("east"), "1,1,0": looking("west"), "2,1,0": dust(0), "3,1,0": "redstone_lamp" });
    assert.deepEqual([pair.at(0, 0), pair.at(1, 0)].sort(), ["01", "10"]);
    assert.deepEqual([pair.at(2, 0), pair.at(3, 0)], [pair.at(1, 0), undefined]);
    assert.equal(pair.from(2, 0), Math.max(pair.stepAt(0, 1, 0), pair.stepAt(1, 1, 0), pair.stepAt(2, 1, 0)));
    // An observer that looks at the dust it powers itself.
    const on = ["observer", { "minecraft:facing_direction": "west", powered_bit: true }];
    const ring = await run({ "1,1,0": on, "0,1,0": dust(11), "2,1,0": dust(15), "2,1,1": dust(14), "1,1,1": dust(13), "0,1,1": dust(12) });
    assert.ok([[1, 0], [0, 0], [2, 0]].every((place) => ring.at(...place)?.length === 2));
    // A torch that switches itself off through two repeaters: three ticks each and one for the torch, on and off.
    const torch = await run({ "0,1,0": ["redstone_torch", { torch_facing_direction: "south" }], "0,1,1": "stone", "1,1,0": facing("unpowered_repeater", "west", { repeater_delay: 2 }), "2,1,0": dust(0), "2,1,1": dust(0), "1,1,1": facing("unpowered_repeater", "east", { repeater_delay: 2 }) });
    assert.deepEqual([...torch.at(0, 0)].sort().join(""), "00000001111111");
    assert.equal(torch.plan.glowsFrom.get(torch.structure.index(2, 1, 0)).from, torch.from(2, 0));
    // The same torch, saved while it was dark, goes in last and starts the clock.
    const dark = await run({ "0,1,0": ["unlit_redstone_torch", { torch_facing_direction: "south" }], "0,1,1": "stone", "1,1,0": facing("powered_repeater", "west", { repeater_delay: 2 }), "2,1,0": dust(15), "2,1,1": dust(14), "1,1,1": facing("powered_repeater", "east", { repeater_delay: 2 }) });
    assert.equal(dark.plan.steps[dark.stepAt(0, 1, 0) - 1].isClock, true);
    assert.equal(dark.from(2, 0), dark.stepAt(0, 1, 0));
    // A comparator that takes its own power away. Close to it the dust gets dim, further on it goes out.
    const comparator = await run({ "0,1,0": "redstone_block", "1,1,0": facing("powered_comparator", "west", { output_lit_bit: true, output_subtract_bit: true }), "2,1,0": dust(15), "2,1,1": dust(14), "1,1,1": dust(13) });
    assert.ok(comparator.at(1, 1)?.length === 2 && comparator.at(2, 0)?.length === 2);
    // Two repeaters in a ring keep a pulse going around.
    const repeaters = await run({ "0,1,0": dust(0), "1,1,0": facing("powered_repeater", "west", { repeater_delay: 3 }), "2,1,0": dust(15), "2,1,1": dust(14), "1,1,1": facing("unpowered_repeater", "east", { repeater_delay: 3 }), "0,1,1": dust(0) });
    assert.equal(repeaters.at(1, 0)?.length, 8);
    // Without a clock everything stays the way it is.
    const still = await run({ "0,1,0": "redstone_block", "1,1,0": dust(15), "2,1,0": facing("powered_repeater", "west", { repeater_delay: 0 }), "3,1,0": "lit_redstone_lamp" });
    assert.equal(still.plan.pulsesFrom.size, 0);
    assert.equal(still.structure.pulses, undefined);
});

test("a piston next to a torch that stays off goes in once that torch is dark", async () => {
    const torch = ["unlit_redstone_torch", { torch_facing_direction: "top" }];
    // The lit torch under a block keeps the torch on top of it off.
    const blocks = { "1,0,0": ["stone"], "1,1,0": ["redstone_torch", { torch_facing_direction: "top" }], "1,2,0": ["stone"], "1,3,0": torch };
    for (const y of [0, 1, 2])
        blocks[`2,${y},0`] = blocks[`3,${y},0`] = ["stone"];
    const { stepAt, plan } = await all({ size: [4, 4, 1], blocks: { ...blocks, "2,3,0": ["sticky_piston", { facing_direction: 1 }], "3,3,0": looking("west") } });
    assert.ok(stepAt(1, 3, 0) < stepAt(2, 3, 0) && stepAt(2, 3, 0) < stepAt(3, 3, 0));
    assert.equal(plan.steps[stepAt(2, 3, 0) - 1].waitsFor, "torches");
    // Here a rail lies on the piston, so the piston can't wait for the torch.
    const needed = await all({ size: [4, 5, 1], blocks: { ...blocks, "2,3,0": ["piston", { facing_direction: 0 }], "2,4,0": ["rail", { rail_direction: 0 }] } });
    assert.ok(needed.stepAt(2, 3, 0) > 0 && needed.stepAt(2, 3, 0) < needed.stepAt(2, 4, 0));
});

test("rails, torches, plants and panes are flat pictures, like in the game", () => {
    const { shapes, items, icons } = App.game;
    // Places in the block pictures, compared with the pictures of the game itself.
    const known = { rail: [944, 528], golden_rail: [272, 480], ladder: [896, 528], lever: [992, 528], torch: [448, 496], glass_pane: [880, 464], iron_bars: [496, 560], sunflower: [864, 608] };
    for (const [id, place] of Object.entries(known))
        assert.deepEqual(App.flatPlaceOf(id), place, id);
    for (const id of ["stone", "chest", "hopper", "piston", "trapdoor", "stone_button", "white_carpet", "oak_fence", "end_rod", "spore_blossom", "big_dripleaf", "scaffolding"])
        assert.equal(App.flatPlaceOf(id), undefined, id);
    const flat = items.filter((id) => icons[id] === undefined && App.flatPlaceOf(id));
    assert.ok(flat.length > 100 && flat.every((id) => shapes.facesOf({ id, states: {} })));
});

test("pistons push out in the step that gives them power", async () => {
    const PUSHES_EAST = { facing_direction: 4 };
    const floor = Object.fromEntries([0, 1, 2, 3].map((x) => [`${x},0,0`, ["stone"]]));
    const build = async (front, data, power = "redstone_block") => {
        const made = await all({ size: [4, 2, 1], blocks: { ...floor, "0,1,0": power, "1,1,0": ["piston", PUSHES_EAST, data], "2,1,0": front } });
        const cell = made.structure.index(1, 1, 0);
        return { ...made, cell, push: made.plan.pushesFrom.get(cell), isOut: Boolean(made.structure.blockAt(cell).states.is_out) };
    };
    const saved = await build(["piston_arm_collision", PUSHES_EAST]);
    assert.deepEqual(saved.push, { from: Math.max(saved.stepAt(0, 1, 0), saved.stepAt(1, 1, 0)), isKnown: true });
    assert.equal(saved.isOut, true);
    assert.equal(App.pistonOfHead(saved.structure, saved.structure.index(2, 1, 0)), saved.cell);
    // The head isn't something to place or to bring.
    assert.equal(saved.plan.stepOf[saved.structure.index(2, 1, 0)], -1);
    // Without a word about it in the file, power and an empty spot are enough. A block in the way, or no power, keeps it in.
    assert.equal((await build("air")).isOut, true);
    assert.equal((await build("obsidian")).isOut, false);
    assert.equal((await build("air", undefined, "stone")).isOut, false);
    // The file says that it isn't out and doesn't want to be, so the file wins.
    assert.equal((await build("air", { State: byte(0), NewState: byte(0) })).isOut, false);
    // Out in the file, but nothing in the build gives it power: it comes out at the very end.
    const unknown = await build(["piston_arm_collision", PUSHES_EAST], undefined, "stone");
    assert.deepEqual(unknown.push, { from: unknown.plan.steps.length, isKnown: false });
});

test("a piston that's out is a shorter block, with a head that joins it", () => {
    const { shapes } = App.game;
    const cornersOf = (block) => shapes.facesOf(block).map((face) => App.quadOf(shapes.faces, face)).flatMap(({ start, right, up }) => [start, start.map((value, i) => value + right[i] + up[i])]);
    for (const id of ["piston", "sticky_piston"]) {
        for (let facing = 0; facing < 6; facing++) {
            const block = { id, states: { facing_direction: facing, is_out: 1 } };
            const side = App.pushSide(block);
            const [axis, isAhead] = [[1, 1, 2, 2, 0, 0][side], side % 2 === 1];
            // How far something reaches in the direction of the push, from the back of the piston.
            const reach = (corners) => corners.map((corner) => (isAhead ? corner[axis] : 1 - corner[axis]));
            const body = reach(cornersOf(block));
            assert.ok(Math.abs(Math.max(...body) - 0.75) < 1e-6 && Math.abs(Math.min(...body)) < 1e-6, `${id} ${facing}`);
            const head = reach(cornersOf(App.headOf(block)));
            assert.ok(Math.abs(Math.max(...head) - 1) < 1e-6 && Math.abs(Math.min(...head) + 0.25) < 1e-6, `${id} ${facing}`);
            // Only its back still hides the block behind it.
            assert.equal(shapes.sidesOf(block).opaque, 1 << (side ^ 1));
            assert.equal(shapes.sidesOf(App.withoutPower(block)).opaque, 63);
        }
    }
});

test("a sticky piston looks sticky from every side, and a normal one stays as it is", () => {
    const width = App.FACE_WIDTH;
    const { shapes } = App.game;
    const faces = (id, side) => shapes.models[`minecraft:${id}[0|${side}]`];
    const pictureOf = (face) => shapes.faces.slice(face * width + 11, face * width + 13).join();
    const before = [0, 1, 2, 3, 4, 5].map((side) => faces("piston", side).map(pictureOf));
    App.addMarkedFaces(shapes, 1024);
    for (let side = 0; side < 6; side++) {
        assert.deepEqual(faces("piston", side).map(pictureOf), before[side]);
        const normal = new Set(before[side]);
        assert.equal(faces("sticky_piston", side).length, 6);
        assert.ok(faces("sticky_piston", side).every((face) => !normal.has(pictureOf(face))));
        // Every side of a dispenser differs from every side of a dropper.
        const facing = (id, way) => shapes.facesOf({ id, states: { facing_direction: way, triggered_bit: 0 } }).map(pictureOf);
        const dropper = new Set([0, 1, 2, 3, 4, 5].flatMap((way) => facing("dropper", way)));
        assert.ok(facing("dispenser", side).length === 6 && facing("dispenser", side).every((picture) => !dropper.has(picture)));
    }
});

test("wrong and broken files get a clear message", async () => {
    const good = structureFile({ size: [2, 1, 1], blocks: { "0,0,0": "stone" } });
    const packed = structureFile({ size: [2, 1, 1], blocks: { "0,0,0": "stone" }, isCompressed: true });
    const damaged = packed.slice();
    damaged.fill(7, packed.indexOf(0x78) + 2, packed.indexOf(0x78) + 30);
    const cases = {
        empty: new Uint8Array(0), text: new TextEncoder().encode("hello there"), zip: new Uint8Array([0x50, 0x4B, 3, 4, 0]), java: new Uint8Array([0x1F, 0x8B, 8, 0]),
        "cut off": good.slice(0, good.length / 2), "cut off compressed": packed.slice(0, packed.length - 20), damaged, "other nbt": new Uint8Array(file({ hello: 1 })),
        "no size": structureFile({ size: [0, 1, 1] }), "wrong size": new Uint8Array(file({ size: [4, 4, 4], structure: { block_indices: [[0, 0]], palette: { default: { block_palette: [{ name: "minecraft:stone", states: {} }] } } } })),
        "way too big": new Uint8Array(file({ size: [4000, 4000, 4000], structure: { block_indices: [[0, 0]], palette: { default: { block_palette: [{ name: "minecraft:stone", states: {} }] } } } }))
    };
    for (const [name, bytes] of Object.entries(cases))
        await assert.rejects(App.openStructure(bytes, "x.mcstructure"), (error) => error instanceof App.FileProblem && error.message.length > 15, name);
    for (let length = 1; length < good.length; length += 3)
        await assert.rejects(App.openStructure(good.slice(0, length), "x"), App.FileProblem, `cut at ${length}`);
});

test("only air, and blocks nobody knows, don't break anything", async () => {
    const air = await all({ size: [2, 2, 2] });
    assert.equal(air.plan.steps.length, 0);
    const strange = await all({ size: [2, 1, 1], blocks: { "0,0,0": ["my_addon_block", { odd: 5 }], "1,0,0": "stone" } });
    assert.equal(strange.build["My Addon Block"], 1);
});

// What has to be true for every build, tiny or huge.
const checkFile = (name) => checkBytes(fs.readFileSync(name), path.basename(name));

async function checkBytes(bytes, name) {
    const structure = await App.openStructure(new Uint8Array(bytes), name);
    const containers = App.findContainers(structure);
    const materials = App.countMaterials(structure, containers);
    const { steps, planner, stepOf, waterStepOf } = await App.makePlan(structure, containers);

    for (let cell = 0; cell < structure.volume; cell++) {
        const block = structure.blockAt(cell);
        if (!block || App.isAir(block.id) || App.SAVING_BLOCK.test(block.id) || App.NO_ITEM.test(block.id))
            continue;
        assert.ok(stepOf[cell] > 0, `${block.id} at ${structure.position(cell)} is in no step`);
        const second = App.secondHalfOf(structure, cell);
        assert.ok(second < 0 || stepOf[second] === stepOf[cell], `${block.id} at ${structure.position(cell)} is split over two steps`);
        if (structure.waterInside[cell] === 1)
            assert.ok(waterStepOf[cell] >= stepOf[cell], `water at ${structure.position(cell)}`);
        if (planner.isLoose.has(cell) || planner.onWater.has(cell) || App.isLiquid(block.id))
            continue;
        const sides = App.supportSides(block).map((side) => structure.beside(cell, side));
        assert.ok(sides.length === 0 || sides.some((next) => next < 0 || stepOf[next] > 0 && stepOf[next] <= stepOf[cell]), `${block.id} at ${structure.position(cell)} comes before what holds it`);
    }

    const numberOf = (wanted) => steps.filter(({ kind }) => kind === wanted);
    const fillStepOf = new Map(numberOf("fill").flatMap(({ cells, number }) => cells.map((cell) => [cell, number])));
    const power = new App.PowerTimes(structure, { stepOf, fillStepOf, leverStepOf: new Map(numberOf("levers").flatMap(({ cells, number }) => cells.map((cell) => [cell, number]))) }).find();
    for (let cell = 0; cell < structure.volume; cell++) {
        const block = structure.blockAt(cell);
        if (!/redstone_torch$/.test(block?.id ?? ""))
            continue;
        const powered = power.blockPoweredFrom(structure.beside(cell, App.supportSides(block)[0]));
        if (App.isOffTorch(block)) {
            assert.ok(powered < stepOf[cell] || steps[stepOf[cell] - 1].waitsFor !== "ready", `the torch at ${structure.position(cell)} would glow`);
            for (const part of App.partsBesideTorch(structure, cell))
                assert.ok(stepOf[part] > stepOf[cell] || steps[stepOf[part] - 1].isCovered, `the blink of the torch at ${structure.position(cell)} sets something off`);
        } else
            assert.equal(powered, Infinity, `the torch at ${structure.position(cell)} would go dark`);
    }

    checkAccess(structure, { steps, planner, stepOf });
    const guide = Object.create(App.GuidePage.prototype);
    guide.build = { structure, plan: { steps, stepOf, waterStepOf, planner } };
    const inSteps = new Map();
    for (const step of steps.filter(({ kind }) => !["fill", "levers", "things"].includes(kind))) {
        assert.equal(new Set(step.cells).size, step.cells.length, `step ${step.number} has a block twice`);
        for (const { item, count } of guide.groupParts(step))
            inSteps.set(item.key, (inSteps.get(item.key) ?? 0) + count);
    }
    for (const { item } of materials.things)
        inSteps.set(item.key, (inSteps.get(item.key) ?? 0) + 1);
    assert.deepEqual(new Map([...inSteps].sort()), new Map(materials.build.map(({ item, count }) => [item.key, count]).sort()), "the steps use something else than the material list");
    const filled = steps.filter(({ kind }) => kind === "fill").flatMap((step) => step.containers);
    assert.equal(new Set(filled).size, containers.filter(({ slots }) => slots.length > 0).length, "a container is missing from the steps");
    assert.equal(filled.length, new Set(filled).size);

    checkTrips(structure, { steps }, materials, 27);
    checkTrips(structure, { steps }, materials, 5);
}

// You have to be able to get to everything when its step comes, or the step has to say that you can't.
function checkAccess(structure, { steps, planner, stepOf }) {
    const blocks = (cell) => planner.isSolid(cell) || App.isLava(structure.blockAt(cell)?.id ?? "");
    const reach = new App.Reach(structure, (cell) => stepOf[cell] > 0, blocks);
    const sides = [0, 1, 2, 3, 4, 5];
    for (const { kind, number, cells, containers, things: put, closed = [] } of [...steps].reverse()) {
        const isClosed = (cell) => closed.some((each) => each.cell === cell);
        const check = (cell, from) => assert.ok(cell < 0 || isClosed(cell) || reach.canClick(cell, from), `you can't get to ${structure.blockAt(cell)?.id} at ${structure.position(cell)} in step ${number}, ${kind}`);
        if (kind === "fill")
            containers.filter((container) => container.cells.length).forEach((container) => assert.ok(container.cells.some((cell) => isClosed(cell) || reach.canClick(cell)), `you can't fill the ${container.name} at ${container.position} in step ${number}`));
        else if (kind === "levers")
            cells.forEach((cell) => check(cell));
        else if (kind === "things")
            put.forEach(({ position }) => check(structure.index(...position), sides));
        else {
            reach.takeAway(cells.filter((cell) => stepOf[cell] === number));
            cells.filter((cell) => !planner.firstOf.has(cell)).forEach((cell) => check(cell, stepOf[cell] === number ? sides : undefined));
        }
    }
}

// Everything on the lists has to be in a trip, every trip has to fit, and the trips have to follow the steps.
function checkTrips(structure, { steps }, { build, fill }, room) {
    const trips = App.planTrips(structure, steps, room);
    const brought = new Map();
    let last = { to: 0, part: 1, parts: 1 };
    for (const trip of trips) {
        assert.ok(trip.slots <= room, `trip ${trip.id} doesn't fit`);
        assert.equal(trip.slots, trip.rows.reduce((sum, { bring, item }) => sum + Math.ceil(bring / item.max), 0));
        assert.ok(trip.part > 1 ? trip.from === last.from && trip.part === last.part + 1 : trip.from === last.to + 1 && last.part === last.parts, `trip ${trip.id} is out of order`);
        for (const { item, count } of trip.rows)
            brought.set(item.key, (brought.get(item.key) ?? 0) + count);
        last = trip;
    }
    assert.equal(last.to, steps.length);
    const wanted = new Map(build.map(({ item, count }) => [item.key, count]));
    for (const { slots } of steps.filter(({ kind }) => kind === "fill").flatMap(({ containers }) => containers)) {
        for (const { item, count } of slots)
            wanted.set(item.key, (wanted.get(item.key) ?? 0) + count);
    }
    assert.deepEqual(new Map([...brought].sort()), new Map([...wanted].sort()), "the trips bring something else than the lists");
    assert.ok(fill.length === 0 || wanted.size > 0);
}

test("the timelapse adds every block, in the order of the steps", async () => {
    const { structure, plan } = await all({ size: [4, 3, 2], blocks: Object.fromEntries(Array.from({ length: 24 }, (_, i) => [`${i % 4},${Math.floor(i / 8)},${Math.floor(i / 4) % 2}`, ["stone"]])) });
    const { blocks, ends, last, total } = App.momentsOf(plan);
    assert.deepEqual([total, last, ends.at(-1)], [24, 24, 24]);
    for (let cell = 0; cell < structure.volume; cell++) {
        const step = plan.stepOf[cell];
        assert.ok(blocks[cell] > ends[step - 1] && blocks[cell] <= ends[step], `cell ${cell} comes at the wrong moment`);
    }
});

test("minecarts stand on their rail, animals get a step while you can still reach them, and the timelapse shows both in order", async () => {
    const at = (id, x, y, z, more = {}) => ({ identifier: `minecraft:${id}`, Pos: [x, y, z].map(float), Rotation: [float(0), float(0)], ...more });
    const blocks = { "0,1,1": ["rail", { rail_direction: 1 }] };
    for (let x = 0; x < 6; x++) {
        for (let z = 0; z < 3; z++)
            blocks[`${x},0,${z}`] = ["stone"];
    }
    for (let i = 0; i < 27; i++) {
        const [x, y, z] = [3 + i % 3, 1 + Math.floor(i / 9), Math.floor(i / 3) % 3];
        if (x !== 4 || z !== 1 || y === 3)
            blocks[`${x},${y},${z}`] = ["stone"];
    }
    const { structure, plan, stepAt } = await all({ size: [6, 4, 3], blocks, entities: [at("chest_minecart", 0.5, 1.4375, 1.5), at("chest_boat", 1.5, 1.375, 0.5, { Variant: 7 }), at("villager_v2", 4.5, 1, 1.5), at("cow", 1.5, 1, 2.5)] });
    const found = App.findThings(structure, plan.steps);
    const [cart, raft, villager, cow] = ["Minecart with Chest", "Bamboo Chest Raft", "Villager", "Cow"].map((wanted) => found.find(({ name }) => name === wanted));
    const [low, high] = cart.bounds;
    assert.ok(Math.abs((low[0] + high[0]) / 2 - 0.5) < 0.01 && low[1] >= 1 && low[1] < 1.1 && high[0] - low[0] > high[2] - low[2], "the minecart lies along its rail");
    assert.ok(cart.shape.blocks.length > 0 && raft.shape.own.length > 0 && !villager.shape);
    assert.ok(villager.step < stepAt(4, 3, 1), "the villager goes in before the roof");
    assert.equal(cow.step, plan.steps.length);
    assert.deepEqual(App.namesOf([villager, { ...villager, name: "Zombie" }, villager, cart]).map(({ text }) => text), ["2 × Villager, Zombie"]);
    const { things, ends } = App.momentsOf(plan);
    assert.equal(things.length, 2);
    assert.ok(things.every(({ step }) => step > ends[cart.step - 1] && step <= ends[cart.step]));
});

test("every animal and mob has a model that fits its kind, and one the site doesn't know keeps its name", async () => {
    await App.loadMobs();
    const ids = Object.keys(App.mobs.mobs);
    assert.ok(ids.length > 85, `only ${ids.length} mobs`);
    const at = (id, more = {}) => ({ identifier: `minecraft:${id}`, Pos: [2.5, 1, 2.5].map(float), Rotation: [float(0), float(0)], ...more });
    const show = async (...entities) => {
        const { structure, plan } = await all({ size: [5, 4, 5], blocks: { "0,0,0": ["stone"] }, entities });
        return App.findThings(structure, plan.steps);
    };
    const without = (await show(...ids.map((id) => at(id)))).filter(({ shape }) => !shape?.mobs?.length);
    assert.deepEqual(without.map(({ name }) => name), []);
    const [cow, calf, white, pink, unknown] = await show(at("cow"), at("cow", { IsBaby: 1 }), at("sheep"), at("sheep", { Color: 6 }), at("not_a_mob"));
    const height = ({ bounds: [low, high] }) => high[1] - low[1];
    assert.ok(height(calf) < height(cow) * 0.8, "a calf is smaller than a cow");
    const dyes = ({ shape }) => new Set(shape.mobs.map(({ dye }) => dye));
    assert.notDeepEqual(dyes(white), dyes(pink));
    assert.ok(!unknown?.shape);
});

// The texts of index.html and of every t, tn, later and rich in the code.
function textsInCode() {
    const one = new Set([...fs.readFileSync(PAGE, "utf8").matchAll(/data-text="([^"]*)"/g)].map((match) => match[1]));
    const more = new Map();
    const quoted = '"((?:[^"\\\\]|\\\\.)*)"';
    const read = (text) => JSON.parse(`"${text}"`);
    const folder = path.join(__dirname, "../js");
    for (const name of fs.readdirSync(folder).filter((file) => file.endsWith(".js"))) {
        const code = fs.readFileSync(path.join(folder, name), "utf8");
        for (const [, text] of code.matchAll(new RegExp(`\\b(?:t|later|rich)\\(${quoted}`, "g")))
            one.add(read(text));
        for (const [, single, several] of code.matchAll(new RegExp(`\\btn\\([^"]*?${quoted},\\s*${quoted}`, "g")))
            more.set(read(several), read(single));
    }
    return { one, more };
}

const otherLanguages = () => App.LANGUAGES.map(([code]) => code).filter((code) => code !== "en");

async function inLanguage(code, run) {
    for (const folder of ["js/languages", "data/names"])
        vm.runInThisContext(fs.readFileSync(path.join(__dirname, `../${folder}/${code}.js`), "utf8"));
    await App.setLanguage(code);
    try {
        await run();
    } finally {
        await App.setLanguage("en");
    }
}

test("every language has every text, with the same blanks to fill in", () => {
    const { one, more } = textsInCode();
    const blanks = (text) => [...new Set(text.match(/\{\w+\}/g))].sort().join();
    const addLanguage = App.addLanguage;
    for (const code of otherLanguages()) {
        let texts;
        App.addLanguage = (_, parts) => { texts = parts.texts; };
        vm.runInThisContext(fs.readFileSync(path.join(__dirname, `../js/languages/${code}.js`), "utf8"));
        App.addLanguage = addLanguage;
        assert.deepEqual(Object.keys(texts).sort(), [...one, ...more.keys()].sort(), code);
        for (const text of one)
            assert.equal(blanks(texts[text]), blanks(text), `${code}: ${text}`);
        for (const [text, single] of more) {
            const forms = texts[text];
            assert.ok(Array.isArray(forms) && forms.length >= 1 && forms.length <= 3, `${code}: ${text}`);
            forms.forEach((form, i) => assert.ok(blanks(form) === blanks(text) || i === 0 && blanks(form) === blanks(single), `${code}: ${form}`));
        }
    }
});

test("ticks, steps and trips fit every language, and names are Minecraft's own", async () => {
    vm.runInThisContext(fs.readFileSync(path.join(__dirname, "../data/example.js"), "utf8"));
    const bytes = Uint8Array.from(Buffer.from(globalThis.EXAMPLE_BUILD, "base64"));
    const idsOf = async () => {
        const structure = await App.openStructure(bytes, "example");
        const containers = App.findContainers(structure);
        const { build, fill = [] } = App.countMaterials(structure, containers);
        const { steps } = await App.makePlan(structure, containers);
        const trips = App.planTrips(structure, steps, 27).map(({ id, rows }) => [id, rows.map(({ key }) => key).sort()]);
        return JSON.stringify([[...build, ...fill].map(({ item }) => item.key).sort(), steps.map(({ id }) => id), trips]);
    };
    const english = await idsOf();
    for (const code of otherLanguages())
        await inLanguage(code, async () => assert.equal(await idsOf(), english, code));
    await inLanguage("de", () => {
        assert.equal(App.nameOf("hopper"), "Trichter");
        const [slot] = App.itemsFromFile([{ Name: "minecraft:splash_potion", Count: 1, Slot: 0, Damage: 25 }]);
        assert.match(slot.item.name, /trank/);
        assert.match(slot.item.key, /Splash Potion/);
    });
    await inLanguage("ru", () => assert.deepEqual([1, 2, 5, 21].map((n) => App.tn(n, "{n} step", "{n} steps")), ["1 шаг", "2 шага", "5 шагов", "21 шаг"]));
    assert.equal(App.nameOf("hopper"), "Hopper");
});

test("the page asks for the newest files (if not: node tools/stamp.js)", () => {
    const html = fs.readFileSync(PAGE, "utf8").replace(/\r\n/g, "\n");
    assert.ok(stamped(html) === html, "a file changed after the last stamp");
});

(async () => {
    App = await loadApp();
    App.make = App.make ?? (() => {});
    for (const name of ["map", "build", "guide-page", "timelapse"])
        vm.runInThisContext(fs.readFileSync(path.join(__dirname, `../js/${name}.js`), "utf8"), { filename: `${name}.js` });
    for (const name of process.argv.slice(2))
        test(`every block, support and item adds up in ${path.basename(name)}`, () => checkFile(name));
    let failed = 0;
    for (const [name, run] of tests) {
        try {
            await run();
            console.log(`ok    ${name}`);
        } catch (error) {
            failed++;
            console.log(`FAIL  ${name}\n      ${error.message.split("\n").slice(0, 25).join("\n      ")}`);
        }
    }
    console.log(failed ? `${failed} of ${tests.length} failed` : `all ${tests.length} passed`);
    process.exitCode = failed ? 1 : 0;
})();
