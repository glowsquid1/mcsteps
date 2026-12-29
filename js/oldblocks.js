// Turns block names and states from older game versions into today's.
(function () {
    const App = globalThis.App ??= {};

    const COLORS = ["white", "orange", "magenta", "light_blue", "yellow", "lime", "pink", "gray", "light_gray", "cyan", "purple", "blue", "brown", "green", "red", "black"];
    const color = (states) => (states.color === "silver" ? "light_gray" : states.color ?? "white");
    const half = (states) => (states.top_slot_bit === undefined ? {} : { "minecraft:vertical_half": states.top_slot_bit ? "top" : "bottom" });

    const SLABS = [
        ["stone_slab_type", { smooth_stone: "smooth_stone", sandstone: "sandstone", wood: "petrified_oak", cobblestone: "cobblestone", brick: "brick", stone_brick: "stone_brick", quartz: "quartz", nether_brick: "nether_brick" }],
        ["stone_slab_type_2", { red_sandstone: "red_sandstone", purpur: "purpur", prismarine_rough: "prismarine", prismarine_dark: "dark_prismarine", prismarine_brick: "prismarine_brick", mossy_cobblestone: "mossy_cobblestone", smooth_sandstone: "smooth_sandstone", red_nether_brick: "red_nether_brick" }],
        ["stone_slab_type_3", { end_stone_brick: "end_stone_brick", smooth_red_sandstone: "smooth_red_sandstone", polished_andesite: "polished_andesite", andesite: "andesite", diorite: "diorite", polished_diorite: "polished_diorite", granite: "granite", polished_granite: "polished_granite" }],
        ["stone_slab_type_4", { mossy_stone_brick: "mossy_stone_brick", smooth_quartz: "smooth_quartz", stone: "normal_stone", cut_sandstone: "cut_sandstone", cut_red_sandstone: "cut_red_sandstone" }]
    ];
    const slab = (index, double) => (states) => {
        const [state, names] = SLABS[index];
        return `${names[states[state]] ?? Object.values(names)[0]}_${double ? "double_" : ""}slab`;
    };
    const wood = (states) => states.wood_type ?? states.old_log_type ?? states.new_log_type ?? states.old_leaf_type ?? states.new_leaf_type ?? states.sapling_type ?? "oak";
    const pick = (state, names, other) => (states) => names[states[state]] ?? other;
    const coral = (kind) => (states) => {
        const name = { blue: "tube", pink: "brain", purple: "bubble", red: "fire", yellow: "horn" }[states.coral_color] ?? "tube";
        return `${states.dead_bit || kind.dead ? "dead_" : ""}${name}_coral${kind.end}`;
    };
    const STONE_BRICKS = { default: "stone_bricks", mossy: "mossy_stone_bricks", cracked: "cracked_stone_bricks", chiseled: "chiseled_stone_bricks", smooth: "stone_bricks" };
    const SANDSTONES = (red) => ({ default: `${red}sandstone`, heiroglyphs: `chiseled_${red}sandstone`, cut: `cut_${red}sandstone`, smooth: `smooth_${red}sandstone` });

    // Old name -> new name, worked out from the states that used to tell the kinds apart.
    const RENAMED = {
        wool: (s) => `${color(s)}_wool`,
        carpet: (s) => `${color(s)}_carpet`,
        concrete: (s) => `${color(s)}_concrete`,
        concretePowder: (s) => `${color(s)}_concrete_powder`,
        concrete_powder: (s) => `${color(s)}_concrete_powder`,
        stained_glass: (s) => `${color(s)}_stained_glass`,
        stained_glass_pane: (s) => `${color(s)}_stained_glass_pane`,
        stained_hardened_clay: (s) => `${color(s)}_terracotta`,
        shulker_box: (s) => `${color(s)}_shulker_box`,
        planks: (s) => `${wood(s)}_planks`,
        fence: (s) => `${wood(s)}_fence`,
        log: (s) => `${wood(s)}_log`,
        log2: (s) => `${s.new_log_type ?? "acacia"}_log`,
        wood: (s) => `${s.stripped_bit ? "stripped_" : ""}${wood(s)}_wood`,
        leaves: (s) => `${wood(s)}_leaves`,
        leaves2: (s) => `${s.new_leaf_type ?? "acacia"}_leaves`,
        sapling: (s) => `${wood(s)}_sapling`,
        wooden_slab: (s) => `${wood(s)}_slab`,
        double_wooden_slab: (s) => `${wood(s)}_double_slab`,
        stone: pick("stone_type", { granite: "granite", granite_smooth: "polished_granite", diorite: "diorite", diorite_smooth: "polished_diorite", andesite: "andesite", andesite_smooth: "polished_andesite" }, "stone"),
        stone_slab: slab(0, false), stone_block_slab: slab(0, false), double_stone_slab: slab(0, true), double_stone_block_slab: slab(0, true),
        stone_slab2: slab(1, false), stone_block_slab2: slab(1, false), double_stone_slab2: slab(1, true), double_stone_block_slab2: slab(1, true),
        stone_slab3: slab(2, false), stone_block_slab3: slab(2, false), double_stone_slab3: slab(2, true), double_stone_block_slab3: slab(2, true),
        stone_slab4: slab(3, false), stone_block_slab4: slab(3, false), double_stone_slab4: slab(3, true), double_stone_block_slab4: slab(3, true),
        stonebrick: pick("stone_brick_type", STONE_BRICKS, "stone_bricks"),
        monster_egg: pick("monster_egg_stone_type", { cobblestone: "infested_cobblestone", stone_brick: "infested_stone_bricks", mossy_stone_brick: "infested_mossy_stone_bricks", cracked_stone_brick: "infested_cracked_stone_bricks", chiseled_stone_brick: "infested_chiseled_stone_bricks" }, "infested_stone"),
        sandstone: pick("sand_stone_type", SANDSTONES(""), "sandstone"),
        red_sandstone: pick("sand_stone_type", SANDSTONES("red_"), "red_sandstone"),
        quartz_block: pick("chisel_type", { chiseled: "chiseled_quartz_block", lines: "quartz_pillar", smooth: "smooth_quartz" }, "quartz_block"),
        purpur_block: pick("chisel_type", { lines: "purpur_pillar" }, "purpur_block"),
        prismarine: pick("prismarine_block_type", { dark: "dark_prismarine", bricks: "prismarine_bricks" }, "prismarine"),
        dirt: pick("dirt_type", { coarse: "coarse_dirt" }, "dirt"),
        sand: pick("sand_type", { red: "red_sand" }, "sand"),
        sponge: pick("sponge_type", { wet: "wet_sponge" }, "sponge"),
        cobblestone_wall: (s) => ({ end_brick: "end_stone_brick_wall" }[s.wall_block_type] ?? `${s.wall_block_type ?? "cobblestone"}_wall`),
        yellow_flower: () => "dandelion",
        red_flower: pick("flower_type", { orchid: "blue_orchid", houstonia: "azure_bluet", tulip_red: "red_tulip", tulip_orange: "orange_tulip", tulip_white: "white_tulip", tulip_pink: "pink_tulip", oxeye: "oxeye_daisy", allium: "allium", cornflower: "cornflower", lily_of_the_valley: "lily_of_the_valley" }, "poppy"),
        double_plant: pick("double_plant_type", { syringa: "lilac", grass: "tall_grass", fern: "large_fern", rose: "rose_bush", paeonia: "peony" }, "sunflower"),
        tallgrass: pick("tall_grass_type", { fern: "fern" }, "short_grass"),
        coral: coral({ end: "" }), coral_block: coral({ end: "_block" }),
        coral_fan: coral({ end: "_fan" }), coral_fan_dead: coral({ end: "_fan", dead: true }),
        anvil: pick("damage", { slightly_damaged: "chipped_anvil", very_damaged: "damaged_anvil", broken: "damaged_anvil" }, "anvil"),
        light_block: (s) => `light_block_${s.block_light_level ?? 15}`,
        grass: () => "grass_block", invisibleBedrock: () => "invisible_bedrock", tripWire: () => "trip_wire",
        movingBlock: () => "moving_block", pistonArmCollision: () => "piston_arm_collision", stickyPistonArmCollision: () => "sticky_piston_arm_collision",
        chain: () => "iron_chain", sealantern: () => "sea_lantern", seaLantern: () => "sea_lantern", lava_cauldron: () => "cauldron"
    };

    const FACING = ["down", "up", "north", "south", "west", "east"];
    const DIRECTION = ["south", "west", "north", "east"];
    const USES_CARDINAL = /^(((un)?powered_(repeater|comparator))|.*fence_gate|.*pumpkin|.*door|campfire|soul_campfire|loom|lectern|stonecutter_block|big_dripleaf|small_dripleaf_block|.*anvil|chest|trapped_chest|ender_chest|(lit_)?(furnace|blast_furnace|smoker)|calibrated_sculk_sensor|chiseled_bookshelf|decorated_pot|pink_petals|end_portal_frame|vault)$/;
    const CARDINAL_FROM_FACING = /^(chest|trapped_chest|ender_chest|(lit_)?(furnace|blast_furnace|smoker)|stonecutter_block)$/;
    const NOT_A_DOOR = /trapdoor$/;
    // Doors used to count from east.
    const DOOR_DIRECTION = ["east", "south", "west", "north"];

    function upgradeStates(id, old, name) {
        const states = { ...old, ...half(old) };
        if (name === "minecraft:lava_cauldron")
            states.cauldron_liquid = "lava";
        if (id === "observer" && states["minecraft:facing_direction"] === undefined && states.facing_direction !== undefined)
            states["minecraft:facing_direction"] = FACING[states.facing_direction];
        if (USES_CARDINAL.test(id) && !NOT_A_DOOR.test(id) && states["minecraft:cardinal_direction"] === undefined) {
            if (states.facing_direction !== undefined && CARDINAL_FROM_FACING.test(id))
                states["minecraft:cardinal_direction"] = FACING[states.facing_direction];
            else if (states.direction !== undefined)
                states["minecraft:cardinal_direction"] = (/_door$/.test(id) ? DOOR_DIRECTION : DIRECTION)[states.direction & 3];
        }
        if (id.endsWith("_stairs") || id === "cauldron")
            return states;
        if (states["minecraft:block_face"] === undefined && /amethyst/.test(id) && states.facing_direction !== undefined)
            states["minecraft:block_face"] = FACING[states.facing_direction];
        return states;
    }

    function upgradeBlock(name, oldStates) {
        const known = App.game.blockSet;
        let id = name.replace(/^minecraft:/, "");
        const states = {};
        for (const key of Object.keys(oldStates ?? {}))
            states[key] = oldStates[key];
        const rename = Object.hasOwn(RENAMED, id) ? RENAMED[id] : null;
        // Some old names are still used for one of the kinds, like stone and sand.
        if (rename) {
            const renamed = rename(states).replace(/_silver_|^silver_(?!glazed)/, (part) => part.replace("silver", "light_gray"));
            if (known.has(renamed) || !known.has(id))
                id = renamed;
        }
        if (!known.has(id) && known.has(id.toLowerCase()))
            id = id.toLowerCase();
        return { id, states: upgradeStates(id, states, name) };
    }

    Object.assign(App, { upgradeBlock, COLORS, RENAMED_BLOCKS: RENAMED });
})();
