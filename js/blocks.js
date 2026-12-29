// What a builder needs to know about a block: when to place it, what holds it, and which way it goes.
(function () {
    const App = globalThis.App ??= {};
    const DOWN = 0, UP = 1, NORTH = 2, SOUTH = 3, WEST = 4, EAST = 5;
    const SIDES = App.SIDES;
    const DIRECTION = [SOUTH, WEST, NORTH, EAST];
    const WINDS = ["south", "south-southwest", "southwest", "west-southwest", "west", "west-northwest", "northwest", "north-northwest",
        "north", "north-northeast", "northeast", "east-northeast", "east", "east-southeast", "southeast", "south-southeast"];
    const RAIL_SHAPES = ["runs north-south", "runs east-west", "goes up to the east", "goes up to the west", "goes up to the north", "goes up to the south",
        "curve, south to east", "curve, south to west", "curve, north to west", "curve, north to east"];
    const RAIL_WITHOUT_CURVES = 6;

    const WATER_PLANT = /^(kelp|seagrass|sea_pickle|waterlily|frog_spawn|.*_coral|.*_coral_fan|.*_coral_wall_fan)$/;
    const GRAVITY = /^(sand|red_sand|gravel|suspicious_(sand|gravel)|.*concrete_powder|(chipped_|damaged_)?anvil|dragon_egg)$/;
    const ON_TOP = /^(redstone_wire|(un)?powered_(repeater|comparator)|.*rail|.*pressure_plate|.*carpet|snow_layer|.*_door|cake|(.*_)?candle_cake|(.*_)?candle|.*sapling|mangrove_propagule|dandelion|poppy|blue_orchid|allium|azure_bluet|.*_tulip|oxeye_daisy|cornflower|lily_of_the_valley|wither_rose|torchflower.*|.*_mushroom|.*_fungus|(?!(muddy_)?mangrove_roots$).*_roots|nether_sprouts|deadbush|.*bush|short_grass|tall_grass|fern|large_fern|.*dry_grass|sunflower|lilac|peony|pitcher_.*|wheat|carrots|potatoes|beetroot|melon_stem|pumpkin_stem|nether_wart|reeds|cactus|cactus_flower|bamboo|bamboo_sapling|.*standing_sign|standing_banner|turtle_egg|sniffer_egg|pink_petals|wildflowers|leaf_litter|closed_eyeblossom|open_eyeblossom|firefly_bush|kelp|seagrass|sea_pickle|.*_coral|.*_coral_fan|waterlily|frog_spawn|flower_pot|fire|soul_fire|big_dripleaf|small_dripleaf_block|twisting_vines|chorus_flower|chorus_plant|azalea|flowering_azalea)$/;
    const HANGS_BELOW = /^(weeping_vines|cave_vines.*|pale_hanging_moss|spore_blossom|hanging_roots)$/;
    const BLOCK_ON_TOP = /^(cactus|scaffolding|azalea|flowering_azalea|chorus_plant)$/;

    const MACHINE = /^(hopper|dropper|dispenser|crafter|observer|(sticky_)?piston|.*chest|barrel|.*shulker_box|(lit_)?(furnace|blast_furnace|smoker)|brewing_stand|noteblock|(lit_)?redstone_lamp|redstone_block|target|slime|honey_block|tnt|jukebox|composter|cauldron|lectern|daylight_detector(_inverted)?|(calibrated_)?sculk_sensor|sculk_shrieker|.*copper_bulb|decorated_pot|chiseled_bookshelf|.*_shelf|.*trapdoor|.*fence_gate|trapped_chest|beacon|enchanting_table|loom|stonecutter_block|cartography_table|grindstone|smithing_table|.*lightning_rod|crafting_table)$/;

    // Which cells next to a block could hold it up. Any one of them is enough. Empty means it holds itself.
    function supportSides({ id, states }) {
        if (/torch$/.test(id)) {
            const side = SIDES.indexOf(states.torch_facing_direction);
            return [side < 0 ? DOWN : side];
        }
        if (id === "lever") {
            const direction = String(states.lever_direction ?? "up");
            return [direction.startsWith("up") ? DOWN : direction.startsWith("down") ? UP : SIDES.indexOf(direction) ^ 1];
        }
        if (/_button$|wall_sign$|^wall_banner$|^ladder$|^(glow_)?frame$/.test(id))
            return [(states.facing_direction ?? 1) ^ 1];
        if (/hanging_sign$/.test(id))
            return states.hanging ? [UP] : [];
        if (id === "tripwire_hook")
            return [DIRECTION[states.direction ?? 0] ^ 1];
        if (id === "cocoa")
            return [DIRECTION[states.direction ?? 0]];
        if (/coral_wall_fan$/.test(id))
            return [[WEST, EAST, NORTH, SOUTH][states.coral_direction ?? 0]];
        if (/lantern$/.test(id) && id !== "sea_lantern")
            return [states.hanging ? UP : DOWN];
        if (id === "bell")
            return { hanging: [UP], standing: [DOWN] }[states.attachment] ?? [NORTH, SOUTH, WEST, EAST];
        if (/amethyst_(bud|cluster)$|^amethyst_cluster$/.test(id))
            return [SIDES.indexOf(states["minecraft:block_face"] ?? "up") ^ 1];
        if (/^(pointed_dripstone|icicle|sulfur_spike)$/.test(id))
            return [states.hanging ? UP : DOWN];
        if (id === "vine")
            return bitSides(states.vine_direction_bits ?? 0, [SOUTH, WEST, NORTH, EAST]).concat(UP);
        if (states.multi_face_direction_bits !== undefined)
            return bitSides(states.multi_face_direction_bits, [DOWN, UP, SOUTH, WEST, NORTH, EAST]);
        if (id === "scaffolding")
            return [DOWN, NORTH, SOUTH, WEST, EAST];
        if (HANGS_BELOW.test(id))
            return [UP];
        return ON_TOP.test(id) || GRAVITY.test(id) ? [DOWN] : [];
    }

    const bitSides = (bits, sides) => sides.filter((_, i) => bits & 1 << i);

    // "block", "machine", "attached", "liquid" or "waterPlant": the kind of step it belongs in.
    function roleOf(block) {
        const { id } = block;
        if (App.isLiquid(id))
            return "liquid";
        if (WATER_PLANT.test(id))
            return "waterPlant";
        if (BLOCK_ON_TOP.test(id) || GRAVITY.test(id))
            return "block";
        if (supportSides(block).length > 0 || id === "trip_wire")
            return "attached";
        return MACHINE.test(id) ? "machine" : "block";
    }

    const words = (side) => (side === UP ? "up" : side === DOWN ? "down" : SIDES[side]);
    const cardinal = ({ states }) => SIDES.indexOf(states["minecraft:cardinal_direction"]);
    const times = (count) => (count === 1 ? "once" : count === 2 ? "twice" : `${count} times`);
    const where = (side) => (side === DOWN ? "on top of the block below" : side === UP ? "on the bottom of the block above" : `on the side of the block to the ${SIDES[side]}`);

    // arrow: the side something points at. mark: a few letters on the map. text: the same in words.
    const RULES = [
        [/^hopper$/, ({ states }) => ({ arrow: states.facing_direction, text: [`pours ${states.facing_direction === DOWN ? "down" : `to the ${words(states.facing_direction)}`}`] })],
        [/^(un)?powered_repeater$/, (block) => {
            const clicks = block.states.repeater_delay ?? 0;
            const out = cardinal(block) ^ 1;
            return { arrow: out, mark: String(clicks + 1), text: [`signal goes ${words(out)}`, `delay ${clicks + 1}${clicks ? ` (use it ${times(clicks)})` : ""}`] };
        }],
        [/^(un)?powered_comparator$/, (block) => {
            const out = cardinal(block) ^ 1;
            const subtracts = Boolean(block.states.output_subtract_bit);
            return { arrow: out, mark: subtracts ? "S" : "C", text: [`signal goes ${words(out)}`, subtracts ? "subtract mode (use it once, front light on)" : "compare mode (front light off)"] };
        }],
        [/^observer$/, ({ states }) => {
            const face = SIDES.indexOf(states["minecraft:facing_direction"]);
            return { arrow: face, mark: "eye", text: [`face looks ${words(face)}`, `signal comes out ${words(face ^ 1)}`] };
        }],
        [/^(sticky_)?piston$/, ({ states }) => {
            // Pistons count their horizontal directions the other way around.
            const push = states.facing_direction > UP ? states.facing_direction ^ 1 : states.facing_direction;
            return { arrow: push, text: [`pushes ${words(push)}`] };
        }],
        [/^(dropper|dispenser)$/, ({ states }) => ({ arrow: states.facing_direction, text: [`opening faces ${words(states.facing_direction)}`] })],
        [/^barrel$/, ({ states }) => ({ arrow: states.facing_direction, text: [`lid faces ${words(states.facing_direction)}`] })],
        [/^crafter$/, ({ states }) => {
            const [front, top] = String(states.orientation ?? "north_up").split("_");
            return { arrow: SIDES.indexOf(front), text: [`front faces ${front}`, `top faces ${top}`] };
        }],
        [/_stairs$/, ({ states }) => {
            const side = [EAST, WEST, SOUTH, NORTH][states.weirdo_direction ?? 0];
            return { arrow: side, quiet: true, text: [`tall side ${words(side)}`, ...(states.upside_down_bit ? ["upside down"] : [])], corner: states["minecraft:corner"] };
        }],
        [/double_(.*)?slab$/, () => ({ text: ["two slabs in one block"] })],
        [/_slab$/, ({ states }) => (states["minecraft:vertical_half"] === "top" ? { mark: "T", quiet: true, text: ["top half"] } : { text: ["bottom half"] })],
        [/trapdoor$/, ({ id, states }) => {
            const side = [WEST, EAST, NORTH, SOUTH][states.direction ?? 0];
            const height = states.upside_down_bit ? "top" : "bottom";
            const redstone = id === "iron_trapdoor" && states.open_bit ? ["opened by redstone"] : [];
            return states.open_bit ? { text: [`open, flat against the ${words(side)} side`, `hinge at the ${height}`, ...redstone] } : { text: [`closed, at the ${height}`, `hinge on the ${words(side)} side`] };
        }],
        [/fence_gate$/, (block) => ({ text: [block.states.open_bit ? "open" : "closed", /north|south/.test(block.states["minecraft:cardinal_direction"]) ? "runs east-west" : "runs north-south"] })],
        [/_door$/, (block) => {
            const edge = { east: SOUTH, north: EAST, south: WEST, west: NORTH }[block.states["minecraft:cardinal_direction"]] ?? SOUTH;
            return { text: [`on the ${words(edge)} edge of the block`, `hinge ${block.states.door_hinge_bit ? "right" : "left"}`, block.states.open_bit ? "open" : "closed"] };
        }],
        [/^bed$|^straw_bed$/, ({ states }) => ({ arrow: DIRECTION[states.direction ?? 0], text: [`pillow to the ${words(DIRECTION[states.direction ?? 0])}`] })],
        [/^lever$/, (block) => ({ mark: block.states.open_bit ? "ON" : "OFF", text: [where(supportSides(block)[0]), block.states.open_bit ? "switched on" : "switched off"] })],
        [/torch$|_button$/, (block) => ({ text: [where(supportSides(block)[0])] })],
        [/^ladder$|^(glow_)?frame$|^cocoa$|^tripwire_hook$|^wall_banner$|wall_sign$/, (block) => ({ text: [where(supportSides(block)[0])] })],
        [/standing_sign$|^standing_banner$/, ({ states }) => ({ text: [`faces ${WINDS[states.ground_sign_direction ?? 0]}`] })],
        [/hanging_sign$/, ({ states }) => ({ text: [states.hanging ? "under a block" : "on a wall"] })],
        [/lantern$/, ({ id, states }) => (id === "sea_lantern" ? {} : { text: [states.hanging ? "hanging" : "standing"] })],
        [/rail$/, ({ states }) => {
            const shape = states.rail_direction ?? 0;
            return { text: [RAIL_SHAPES[shape] ?? ""], isSlope: shape > 1 && shape < RAIL_WITHOUT_CURVES };
        }],
        [/^noteblock$/, (block, data) => ({ mark: data?.note ? String(data.note) : "", text: [data?.note ? `use it ${times(data.note)} (note ${data.note})` : "don't tune it (note 0)"] })],
        [/^snow_layer$/, ({ states }) => ({ text: [`${(states.height ?? 0) + 1} layer${states.height ? "s" : ""} high`] })],
        [/candle$/, ({ states }) => ({ text: [`${(states.candles ?? 0) + 1} on this spot`, states.lit ? "lit" : "not lit"] })],
        [/^sea_pickle$/, ({ states }) => ({ text: [`${(states.cluster_count ?? 0) + 1} on this spot`] })],
        [/^turtle_egg$/, ({ states }) => ({ text: [String(states.turtle_egg_count ?? "one_egg").replace("_", " ")] })],
        [/campfire$/, ({ states }) => ({ text: [states.extinguished ? "put out" : "burning"] })],
        [/^composter$/, ({ states }) => ({ text: [states.composter_fill_level ? `filled to level ${states.composter_fill_level} of 8` : "empty"] })],
        [/^cauldron$/, ({ states }) => ({ text: [states.fill_level ? `${Math.ceil(states.fill_level / 2)}/3 full of ${String(states.cauldron_liquid ?? "water").replace("_", " ")}` : "empty"] })],
        [/^respawn_anchor$/, ({ states }) => ({ text: [`charged ${states.respawn_anchor_charge ?? 0} of 4`] })],
        [/^daylight_detector_inverted$/, () => ({ text: ["night mode (use it once)"] })],
        [/copper_bulb$/, ({ states }) => ({ text: [states.lit ? "lit" : "not lit"] })],
        [/^cake$/, ({ states }) => ({ text: states.bite_counter ? [`${states.bite_counter} bites eaten`] : [] })],
        [/^grindstone$|^bell$/, ({ states }) => ({ text: [{ standing: "standing", hanging: "hanging", side: "on a wall", multiple: "between two walls" }[states.attachment] ?? ""] })],
        [/^farmland$/, () => ({ text: ["dirt, then use a hoe on it"] })],
        [/^grass_path$/, () => ({ text: ["dirt, then use a shovel on it"] })],
        [/^(soul_)?fire$/, () => ({ text: ["light it"] })],
        [/^(end_rod|.*lightning_rod)$/, ({ states }) => ({ arrow: states.facing_direction, quiet: true, text: [`points ${words(states.facing_direction ?? UP)}`] })],
        [/^pointed_dripstone$|^icicle$|^sulfur_spike$/, ({ states }) => ({ text: [states.hanging ? "points down" : "points up"] })]
    ];

    // Anything left over that still has a front or a grain.
    function generalDirection(block) {
        const { id, states } = block;
        if (states.pillar_axis)
            return { text: [states.pillar_axis === "y" ? "standing up" : states.pillar_axis === "x" ? "lying east-west" : "lying north-south"] };
        const side = cardinal(block);
        if (side >= 0)
            return { arrow: side, quiet: !/chest|furnace|smoker/.test(id), text: [/anvil$/.test(id) ? `long side ${side < WEST ? "east-west" : "north-south"}` : `front faces ${words(side)}`] };
        if (states.facing_direction !== undefined && /glazed_terracotta$|_head$|skull$/.test(id))
            return states.facing_direction > UP ? { arrow: states.facing_direction, quiet: true, text: [`faces ${words(states.facing_direction)}`] } : {};
        return {};
    }

    function describe(block, data) {
        for (const [pattern, rule] of RULES) {
            if (pattern.test(block.id)) {
                const result = rule(block, data);
                return { ...result, text: (result.text ?? []).filter(Boolean) };
            }
        }
        return { text: [], ...generalDirection(block) };
    }

    function signText(data) {
        const sides = [data?.FrontText?.Text ?? data?.Text, data?.BackText?.Text].map((text) => App.plainText(text ?? ""));
        return sides.map((text, i) => ({ side: i === 0 ? "front" : "back", text })).filter(({ text }) => text);
    }

    const isGravity = (id) => GRAVITY.test(id);

    Object.assign(App, { supportSides, roleOf, describe, signText, isGravity, sideWords: words });
})();
