// Makes data/example.js, the small build behind "Try an example". Run with: node tools/make_example.js
const fs = require("fs");
const path = require("path");
const { structureFile, things } = require("../tests/tiny.js");

const SIZE = [11, 5, 7];
const LAST = 6;
const blocks = {};
const put = (x, y, z, ...block) => { blocks[`${x},${y},${z}`] = block; };
const each = (action) => {
    for (let x = 0; x <= LAST; x++) {
        for (let z = 0; z <= LAST; z++)
            action(x, z, x === 0 || x === LAST || z === 0 || z === LAST, (x === 0 || x === LAST) && (z === 0 || z === LAST));
    }
};

// A workshop with a furnace that fills and empties itself.
each((x, z, isEdge, isCorner) => {
    put(x, 0, z, isEdge ? "cobblestone" : "spruce_planks");
    for (let y = 1; isEdge && y <= 3; y++) {
        const isWindow = y === 2 && !isCorner && (x === 3 || z === 3);
        put(x, y, z, ...(isCorner ? ["oak_log", { pillar_axis: "y" }] : [isWindow ? "glass" : "oak_planks"]));
    }
    put(x, 4, z, "spruce_slab", { "minecraft:vertical_half": "bottom" });
});
const door = (isUpper) => ["wooden_door", { "minecraft:cardinal_direction": "east", door_hinge_bit: false, open_bit: false, upper_block_bit: isUpper }];
put(3, 1, LAST, ...door(false));
put(3, 2, LAST, ...door(true));
const hopper = (direction) => ["hopper", { facing_direction: direction, toggle_bit: false }, { id: "Hopper", Items: [] }];
const chest = (items) => ["chest", { "minecraft:cardinal_direction": "south" }, { id: "Chest", Items: things(items) }];
put(1, 3, 1, ...chest([[0, "raw_iron", 32], [1, "raw_copper", 16]]));
put(1, 2, 1, ...hopper(0));
put(1, 1, 1, "furnace", { "minecraft:cardinal_direction": "south" }, { id: "Furnace", Items: [] });
put(2, 2, 1, ...chest([[0, "coal", 12]]));
put(2, 1, 1, ...hopper(4));
put(1, 0, 1, ...hopper(5));
put(2, 0, 1, ...chest([]));
put(5, 1, 1, "crafting_table");
put(3, 4, 3, "lit_redstone_lamp");
put(3, 3, 3, "lever", { lever_direction: "down_north_south", open_bit: true });

// A small wheat field next to it.
for (let x = 8; x <= 10; x++) {
    for (let z = 2; z <= 4; z++) {
        const isWater = x === 9 && z === 3;
        put(x, 0, z, ...(isWater ? ["water", { liquid_depth: 0 }] : ["farmland", { moisturized_amount: 7 }]));
        if (!isWater)
            put(x, 1, z, "wheat", { growth: 7 });
    }
}

const bytes = Buffer.from(structureFile({ size: SIZE, blocks }));
fs.writeFileSync(path.join(__dirname, "../data/example.js"), `// Made by tools/make_example.js.\nglobalThis.EXAMPLE_BUILD = "${bytes.toString("base64")}";\n`);
console.log(`data/example.js: ${bytes.length} bytes`);
