// Which items a block or a container slot stands for, in the way a player would have them.
(function () {
    const App = globalThis.App ??= {};
    const { t, tn, count, named } = App;

    const SIXTEEN = /^((.*_)?sign|banner|bucket|(blue_|brown_)?egg|snowball|ender_pearl|honey_bottle|armor_stand|written_book|ice_ball)$/;
    const ONE = /(_(axe|pickaxe|shovel|hoe|sword|spear|helmet|chestplate|leggings|boots|bucket|boat|raft|minecart|stew|soup|bundle|harness|horse_armor|nautilus_armor|banner_pattern)|shulker_box)$|^(minecart|bed|straw_bed|cake|potion|splash_potion|lingering_potion|saddle|bow|crossbow|trident|mace|shield|elytra|shears|flint_and_steel|fishing_rod|carrot_on_a_stick|warped_fungus_on_a_stick|brush|spyglass|enchanted_book|writable_book|totem_of_undying|bundle|goat_horn|wolf_armor|music_disc_.*)$/;

    // Blocks whose item has another name.
    const ITEM_OF_BLOCK = {
        redstone_wire: "redstone", unpowered_repeater: "repeater", powered_repeater: "repeater", unpowered_comparator: "comparator", powered_comparator: "comparator",
        unlit_redstone_torch: "redstone_torch", lit_redstone_lamp: "redstone_lamp", lit_furnace: "furnace", lit_blast_furnace: "blast_furnace", lit_smoker: "smoker",
        lit_redstone_ore: "redstone_ore", lit_deepslate_redstone_ore: "deepslate_redstone_ore", daylight_detector_inverted: "daylight_detector",
        water: "water_bucket", flowing_water: "water_bucket", bubble_column: "water_bucket", lava: "lava_bucket", flowing_lava: "lava_bucket", powder_snow: "powder_snow_bucket",
        wall_banner: "banner", standing_banner: "banner", wall_sign: "oak_sign", standing_sign: "oak_sign", darkoak_wall_sign: "dark_oak_sign", darkoak_standing_sign: "dark_oak_sign",
        trip_wire: "string", reeds: "sugar_cane", carrots: "carrot", potatoes: "potato", cocoa: "cocoa_beans", melon_stem: "melon_seeds", pumpkin_stem: "pumpkin_seeds",
        torchflower_crop: "torchflower_seeds", pitcher_crop: "pitcher_pod", sweet_berry_bush: "sweet_berries", bamboo_sapling: "bamboo", wheat: "wheat_seeds", beetroot: "beetroot_seeds",
        cave_vines: "glow_berries", cave_vines_body_with_berries: "glow_berries", cave_vines_head_with_berries: "glow_berries",
        fire: "flint_and_steel", soul_fire: "flint_and_steel", farmland: "dirt", grass_path: "dirt", unlit_copper_torch: "copper_torch"
    };
    const NO_ITEM = /^(air|structure_void|piston_arm_collision|sticky_piston_arm_collision|moving_block|portal|end_portal|end_gateway|light_block.*|unknown)$/;
    const SAVING_BLOCK = /^(structure_block|jigsaw)$/;
    const CREATIVE_ONLY = /^(bedrock|barrier|invisible_bedrock|(repeating_|chain_)?command_block|deny|allow|border_block|end_portal_frame|mob_spawner|trial_spawner|vault|infested_.*|reinforced_deepslate|budding_amethyst|frosted_ice|petrified_oak.*slab|camera)$/;

    const BED_COLORS = App.COLORS;
    const POTIONS = [
        ["water", "Water Bottle"], ["water", "Mundane Potion"], ["water", "Long Mundane Potion"], ["water", "Thick Potion"], ["water", "Awkward Potion"],
        ...levels("night_vision", "Night Vision", "3:00", "8:00"), ...levels("invisibility", "Invisibility", "3:00", "8:00"), ...levels("leaping", "Leaping", "3:00", "8:00", "II"),
        ...levels("fire_resistance", "Fire Resistance", "3:00", "8:00"), ...levels("swiftness", "Swiftness", "3:00", "8:00", "II"), ...levels("slowness", "Slowness", "1:30", "4:00"),
        ...levels("water_breathing", "Water Breathing", "3:00", "8:00"), ["healing", "Healing"], ["healing", "Healing", " II"], ["harming", "Harming"], ["harming", "Harming", " II"],
        ...levels("poison", "Poison", "0:45", "2:00", "II"), ...levels("regeneration", "Regeneration", "0:45", "2:00", "II"), ...levels("strength", "Strength", "3:00", "8:00", "II"),
        ...levels("weakness", "Weakness", "1:30", "4:00"), ["decay", "Decay"], ...levels("turtle_master", "the Turtle Master", "0:20", "0:40", "II"),
        ...levels("slow_falling", "Slow Falling", "1:30", "4:00"), ["slowness", "Slowness", " IV"], ["wind_charging", "Wind Charging"], ["weaving", "Weaving"], ["oozing", "Oozing"], ["infestation", "Infestation"]
    ];
    const ENCHANTMENTS = ["Protection", "Fire Protection", "Feather Falling", "Blast Protection", "Projectile Protection", "Thorns", "Respiration", "Depth Strider", "Aqua Affinity",
        "Sharpness", "Smite", "Bane of Arthropods", "Knockback", "Fire Aspect", "Looting", "Efficiency", "Silk Touch", "Unbreaking", "Fortune", "Power", "Punch", "Flame", "Infinity",
        "Luck of the Sea", "Lure", "Frost Walker", "Mending", "Curse of Binding", "Curse of Vanishing", "Impaling", "Riptide", "Loyalty", "Channeling", "Multishot", "Piercing",
        "Quick Charge", "Soul Speed", "Swift Sneak", "Wind Burst", "Density", "Breach", "Lunge"];
    const ROMAN = ["", "I", "II", "III", "IV", "V", "VI", "VII", "VIII", "IX", "X"];

    function levels(effect, name, short, long, strong) {
        const list = [[effect, name, ` (${short})`], [effect, name, ` (${long})`]];
        return strong ? [...list, [effect, name, ` ${strong}`]] : list;
    }

    const plainId = (name) => String(name ?? "").replace(/^minecraft:/, "");

    const nameOf = (id) => named(englishNameOf(id));

    function englishNameOf(id) {
        return App.game.names[id] ?? id.split("_").map((word) => (/^(of|on|a|the|with|and)$/.test(word) ? word : word.charAt(0).toUpperCase() + word.slice(1))).join(" ");
    }

    function maxStack(id) {
        return ONE.test(id) ? 1 : SIXTEEN.test(id) ? 16 : 64;
    }

    // Runs describe twice: for the page, and in English for the key.
    const inBoth = (describe) => ({ ...describe(), english: App.inEnglish(describe) });

    // details are the things that make two items with the same id different. The key is what gets saved in the browser, so it's the same in every language.
    function item(id, { name = nameOf(id), icon = id, details = [], customName = "", inside = [], english = {} } = {}) {
        const key = [id, english.name ?? englishNameOf(id), customName, ...(english.details ?? []), ...inside.map((entry) => `${entry.slot}:${entry.count}${entry.item.key}`)].join("|");
        return { id, name, icon, details, customName, inside, max: maxStack(id), key };
    }

    function idOfBlock(id) {
        if (Object.hasOwn(ITEM_OF_BLOCK, id))
            return ITEM_OF_BLOCK[id];
        return id.replace(/^(double_)(.*slab)$/, "$2").replace(/_double_(.*slab)$/, "_$1").replace(/_(wall|standing)_sign$/, "_sign").replace(/_wall_fan$/, "_fan").replace(/^hard_/, "");
    }

    const setBits = (bits) => bits.toString(2).replaceAll("0", "").length;

    function countOf({ id, states }) {
        if (/double_(.*)?slab$/.test(id))
            return 2;
        if (id === "snow_layer")
            return (states.height ?? 0) + 1;
        if (id === "sea_pickle")
            return (states.cluster_count ?? 0) + 1;
        if (id === "turtle_egg")
            return ["one_egg", "two_egg", "three_egg", "four_egg"].indexOf(states.turtle_egg_count ?? "one_egg") + 1 || 1;
        if (/(^|_)candle$/.test(id))
            return (states.candles ?? 0) + 1;
        if (/^(pink_petals|wildflowers|leaf_litter)$/.test(id))
            return Math.min(states.growth ?? 0, 3) + 1;
        if (states.multi_face_direction_bits !== undefined)
            return Math.max(1, setBits(states.multi_face_direction_bits));
        if (id === "vine")
            return Math.max(1, setBits(states.vine_direction_bits ?? 1));
        return 1;
    }

    // Which way the pillow is for each direction of a bed: south, west, north, east.
    const BED_SIDES = [3, 4, 2, 5];

    // The top of a door, the head of a bed: one item puts down both halves.
    function isSecondHalf(structure, cell) {
        const { id, states } = structure.blockAt(cell);
        if (states.head_piece_bit)
            return true;
        const isUpper = states.upper_block_bit || states.sea_grass_type === "double_top";
        return Boolean(isUpper) && structure.blockAt(structure.beside(cell, 0))?.id === id;
    }

    // The cell of the other half that comes with this block, or -1.
    function secondHalfOf(structure, cell) {
        const { id, states } = structure.blockAt(cell);
        if (isSecondHalf(structure, cell))
            return -1;
        const isBed = states.head_piece_bit !== undefined;
        const other = structure.beside(cell, isBed ? BED_SIDES[states.direction ?? 0] : 1);
        const block = other < 0 ? undefined : structure.blockAt(other);
        return block?.id === id && isSecondHalf(structure, other) && (!isBed || block.states.direction === states.direction) ? other : -1;
    }

    // Everything needed to put this one block down.
    function itemsForBlock(structure, cell, block = structure.blockAt(cell)) {
        const { id, states } = block;
        if (NO_ITEM.test(id) || SAVING_BLOCK.test(id))
            return [];
        if (App.isLiquid(id))
            return App.isSource(block) ? [{ item: item(idOfBlock(id)), count: 1 }] : [];
        if (block === structure.blockAt(cell) && isSecondHalf(structure, cell))
            return [];
        const data = structure.data.get(cell);
        const main = { item: itemOfBlock(id, data), count: countOf(block) };
        return [main, ...partsOf(id, states, data)];
    }

    const bedName = (color) => named(`${englishNameOf(color)} Bed`);
    const bannerName = (color) => named(`${englishNameOf(color)} Banner`);

    function itemOfBlock(id, data) {
        const itemId = idOfBlock(id);
        if (itemId === "bed")
            return item("bed", inBoth(() => ({ name: bedName(BED_COLORS[data?.color ?? 14] ?? "red") })));
        if (itemId === "banner") {
            const patterns = data?.Patterns?.length;
            return item("banner", inBoth(() => ({ name: bannerName(BED_COLORS[15 - (data?.Base ?? 0)] ?? "white"), details: patterns ? [tn(patterns, "{n} pattern", "{n} patterns")] : [] })));
        }
        const candleCake = /^(?:(.*)_)?candle_cake$/.exec(itemId);
        return candleCake ? item("cake") : item(itemId);
    }

    // Things that go into the block itself while building.
    function partsOf(id, states, data) {
        const parts = [];
        const candleCake = /^(?:(.*)_)?candle_cake$/.exec(id);
        if (candleCake)
            parts.push({ item: item(candleCake[1] ? `${candleCake[1]}_candle` : "candle"), count: 1 });
        if (id === "flower_pot" && data?.PlantBlock?.name) {
            const plant = App.upgradeBlock(data.PlantBlock.name, data.PlantBlock.states);
            if (!App.isAir(plant.id))
                parts.push({ item: item(idOfBlock(plant.id)), count: 1 });
        }
        if (id === "cauldron" && states.fill_level > 0) {
            const liquid = states.cauldron_liquid === "lava" ? "lava_bucket" : states.cauldron_liquid === "powder_snow" ? "powder_snow_bucket" : "water_bucket";
            parts.push({ item: item(liquid), count: 1 });
        }
        if (id === "respawn_anchor" && states.respawn_anchor_charge > 0)
            parts.push({ item: item("glowstone"), count: states.respawn_anchor_charge });
        if (id === "end_portal_frame" && states.end_portal_eye_bit)
            parts.push({ item: item("ender_eye"), count: 1 });
        if (/(^|_)sign$/.test(id))
            parts.push(...signParts(data));
        return parts;
    }

    // What you use on a sign after writing on it: dye for the colour, glow ink and, at the very end, honeycomb.
    function signParts(data) {
        const sides = App.signSides(data);
        const dyes = new Map();
        for (const { color } of sides) {
            const dye = BED_COLORS[App.dyeOf(color)];
            if (dye !== "black")
                dyes.set(dye, (dyes.get(dye) ?? 0) + 1);
        }
        const parts = [...dyes].map(([dye, count]) => ({ item: item(`${dye}_dye`), count, way: t("use it on the sign to color the text") }));
        const glowing = sides.filter(({ isGlowing }) => isGlowing).length;
        if (glowing)
            parts.push({ item: item("glow_ink_sac"), count: glowing, way: t("use it on the sign to make the text glow") });
        if (data?.IsWaxed)
            parts.push({ item: item("honeycomb"), count: 1, way: t("use it on the sign last, then nobody can change the text") });
        return parts;
    }

    const romanOf = (level) => ROMAN[level] ?? String(level);

    // Something from an "Items" list in the file.
    function itemFromFile(saved) {
        const tag = saved.tag ?? {};
        let id = plainId(saved.Name);
        const block = saved.Block?.name ? App.upgradeBlock(saved.Block.name, saved.Block.states) : null;
        if (block && !App.game.itemSet.has(id))
            id = idOfBlock(block.id);
        const damage = saved.Damage ?? 0;
        const potion = POTIONS[id === "arrow" ? damage - 1 : damage];
        const isPotion = /^(potion|splash_potion|lingering_potion)$/.test(id);
        const icon = potion && (isPotion || id === "arrow" && damage > 0) ? `${id}:${potion[0]}` : id;
        const inside = itemsFromFile(tag.Items ?? tag.storage_item_component_content);
        return item(id, { ...inBoth(() => ({ name: nameOfSaved(id, damage, potion), details: detailsOf(tag) })), icon, customName: App.plainText(tag.display?.Name ?? ""), inside });
    }

    function nameOfSaved(id, damage, potion) {
        if (/^(potion|splash_potion|lingering_potion)$/.test(id) && potion) {
            const kind = { potion: "", splash_potion: "Splash ", lingering_potion: "Lingering " }[id];
            return named(damage < 5 ? `${kind}${potion[1]}` : `${kind}Potion of ${potion[1]}`) + (potion[2] ?? "");
        }
        if (id === "arrow" && damage > 0 && potion)
            return named(`Arrow of ${potion[1]}`) + (potion[2] ?? "");
        if (id === "bed")
            return bedName(BED_COLORS[damage] ?? "white");
        return id === "banner" ? bannerName(BED_COLORS[15 - damage] ?? "white") : nameOf(id);
    }

    // What makes this one different from others with the same name.
    function detailsOf(tag) {
        const details = [];
        for (const enchantment of tag.ench ?? tag.StoredEnchantments ?? [])
            details.push(`${named(ENCHANTMENTS[enchantment.id] ?? `Enchantment ${enchantment.id}`)} ${romanOf(enchantment.lvl)}`);
        if (tag.Damage > 0)
            details.push(t("used, {n} durability gone", { n: String(tag.Damage) }));
        if (tag.title)
            details.push(t("titled \"{title}\"", { title: tag.title }));
        if (tag.Trim?.Pattern)
            details.push(`${App.isEnglish() ? `${nameOf(plainId(tag.Trim.Pattern))} trim` : named(`${englishNameOf(plainId(tag.Trim.Pattern))} Trim`)}, ${nameOf(plainId(tag.Trim.Material))}`);
        return details;
    }

    function itemsFromFile(list, firstSlot = 0) {
        return Array.from(list ?? []).filter((saved) => saved?.Name && (saved.Count & 255) > 0)
            .map((saved, index) => ({ slot: firstSlot + (saved.Slot === undefined ? index : saved.Slot & 255), count: saved.Count & 255, item: itemFromFile(saved) }))
            .sort((a, b) => a.slot - b.slot);
    }

    // Minecraft writes colours as § and a letter.
    const plainText = (text) => String(text).replace(/§./g, "").trim();

    function inStacks(amount, max) {
        const stacks = Math.floor(amount / max);
        const rest = amount % max;
        if (max === 1 || stacks === 0)
            return "";
        return `${tn(stacks, "{n} stack", "{n} stacks")}${rest ? ` + ${rest}` : ""}`;
    }

    function inShulkers(amount, max) {
        const stacks = Math.ceil(amount / max);
        return stacks < 27 ? "" : t("{n} shulker boxes", { n: count(Math.round(stacks / 2.7) / 10) });
    }

    Object.assign(App, { ENCHANTMENTS, item, itemsForBlock, itemsFromFile, itemFromFile, idOfBlock, nameOf, englishNameOf, maxStack, plainId, plainText, inStacks, inShulkers, isSecondHalf, secondHalfOf, CREATIVE_ONLY, SAVING_BLOCK, NO_ITEM });
})();
