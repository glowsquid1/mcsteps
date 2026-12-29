// Everything in the structure that has things inside: chests, hoppers, minecarts, item frames, armor stands...
(function () {
    const App = globalThis.App ??= {};
    const { t, later } = App;

    // Pattern, number of slots, slots per row.
    const KINDS = [
        [/chest$|^barrel$|shulker_box$/, 27, 9], [/^hopper$/, 5, 5], [/^(dropper|dispenser|crafter)$/, 9, 3],
        [/^(lit_)?(furnace|blast_furnace|smoker)$/, 3, 3, [later("to cook"), later("fuel"), later("result")]],
        [/^brewing_stand$/, 5, 5, [later("ingredient"), later("left bottle"), later("middle bottle"), later("right bottle"), later("blaze powder")]],
        [/^chiseled_bookshelf$/, 6, 3], [/_shelf$/, 3, 3], [/campfire$/, 4, 4], [/^(decorated_pot|jukebox|lectern|(glow_)?frame)$/, 1, 1]
    ];
    const CARTS = { chest_minecart: 27, hopper_minecart: 5 };
    const BOATS = ["oak", "spruce", "birch", "jungle", "acacia", "dark_oak", "mangrove", "bamboo", "cherry", "pale_oak"];
    const ARMOR_SLOTS = [later("head"), later("chest@body"), later("legs"), later("feet"), later("body")];
    const NOT_THINGS = /^(item|xp_orb|arrow|player|falling_block|fishing_hook|lightning_bolt|leash_knot|npc|agent|tripod_camera)$/;

    function kindOf(id) {
        const found = KINDS.find(([pattern]) => pattern.test(id));
        return found && id !== "ender_chest" ? { size: found[1], columns: found[2], slotNames: found[3]?.map((name) => t(name)) } : undefined;
    }

    // Single things a block can hold, outside its normal list of slots.
    function heldItems(data) {
        const single = data.RecordItem ?? data.Item ?? data.item ?? (data.hasBook ? data.book : undefined);
        const cooking = [1, 2, 3, 4].map((n) => data[`Item${n}`] && { ...data[`Item${n}`], Slot: n - 1 }).filter(Boolean);
        return single?.Name ? [{ ...single, Slot: 0 }] : cooking;
    }

    function pairedWith(structure, cell, data = {}) {
        if (data.pairx === undefined || data.x === undefined)
            return -1;
        const [x, y, z] = structure.position(cell);
        return structure.index(x + data.pairx - data.x, y, z + data.pairz - data.z);
    }

    // The other half of a double chest, or -1. Only two of the same kind join, so never a trapped chest and a normal one.
    function otherHalf(structure, cell, data) {
        const other = pairedWith(structure, cell, data);
        const isSame = other >= 0 && structure.blockAt(other)?.id === structure.blockAt(cell).id;
        return isSame && pairedWith(structure, other, structure.data.get(other)) === cell ? other : -1;
    }

    // Chests next to each other join up by themselves, so the builder has to know which ones should.
    function chestNote(structure, cell) {
        const { id, states } = structure.blockAt(cell);
        if (!/chest$/.test(id) || id === "ender_chest")
            return "";
        if (otherHalf(structure, cell, structure.data.get(cell) ?? {}) >= 0)
            return t("half of a double chest");
        const direction = states["minecraft:cardinal_direction"];
        const sides = /north|south/.test(direction) ? [4, 5] : [2, 3];
        const wouldJoin = sides.some((side) => {
            const next = structure.blockAt(structure.beside(cell, side));
            return next?.id === id && next.states["minecraft:cardinal_direction"] === direction;
        });
        return wouldJoin ? t("single chest: sneak while you place it, so it doesn't join the one beside it") : t("single chest");
    }

    function findContainers(structure) {
        const containers = [];
        const seen = new Set();
        for (const cell of [...structure.data.keys()].sort((a, b) => a - b)) {
            const block = structure.blockAt(cell);
            const kind = block && kindOf(block.id);
            if (!kind || seen.has(cell))
                continue;
            const data = structure.data.get(cell);
            const other = kind.size === 27 ? otherHalf(structure, cell, data) : -1;
            const halves = other < 0 || seen.has(other) ? [cell] : data.pairlead ? [cell, other] : [other, cell];
            halves.forEach((half) => seen.add(half));
            const slots = halves.flatMap((half, i) => {
                const halfData = structure.data.get(half) ?? {};
                return App.itemsFromFile(halfData.Items?.length ? halfData.Items : heldItems(halfData), i * kind.size);
            });
            const itemId = App.idOfBlock(block.id);
            containers.push({
                id: itemId, name: halves.length === 2 ? t("Double {name}", { name: App.nameOf(itemId) }) : App.nameOf(itemId), customName: App.plainText(data.CustomName ?? ""),
                cells: halves, position: structure.position(cell), size: kind.size * halves.length, columns: kind.columns, slotNames: kind.slotNames, slots
            });
        }
        return containers.concat(structure.entities.map((entity) => entityContainer(entity)).filter(Boolean));
    }

    const entityCell = ({ position }) => position.map(Math.floor);

    function entityContainer(entity) {
        const { id, data } = entity;
        const isChestBoat = /^chest_boat$|chest_raft$/.test(id);
        const base = { entity, cells: [], position: entityCell(entity), customName: App.plainText(data.CustomName ?? "") };
        if (CARTS[id] || isChestBoat) {
            const size = CARTS[id] ?? 27;
            const thing = entityItem(entity);
            return { ...base, id: thing.id, name: thing.name, size, columns: Math.min(9, size), slots: App.itemsFromFile(data.ChestItems ?? data.Items) };
        }
        if (id === "armor_stand") {
            const slots = [...Array.from(data.Armor ?? [], (saved, i) => ({ saved, name: t(ARMOR_SLOTS[i]) })),
                { saved: data.Mainhand?.[0], name: t("main hand") }, { saved: data.Offhand?.[0], name: t("off hand") }];
            return {
                ...base, id: "armor_stand", name: App.nameOf("armor_stand"), size: slots.length, columns: 4, slotNames: slots.map(({ name }) => name),
                slots: slots.flatMap(({ saved }, slot) => (saved?.Name && saved.Count ? [{ slot, count: saved.Count & 255, item: App.itemFromFile(saved) }] : []))
            };
        }
        return undefined;
    }

    // The item that puts an entity down, or undefined for animals and other things you can't carry.
    function entityItem({ id, data }) {
        const isKnown = App.game.itemSet.has(id) && /minecart$|^(armor_stand|painting)$|_cushion$/.test(id);
        if (isKnown)
            return App.item(id);
        if (id === "ender_crystal")
            return App.item("end_crystal");
        if (id === "boat" || id === "chest_boat") {
            const wood = BOATS[data.Variant ?? 0] ?? "oak";
            const shape = wood === "bamboo" ? "raft" : "boat";
            return App.item(`${wood}_${id === "boat" ? shape : `chest_${shape}`}`);
        }
        return undefined;
    }

    // Everything to put down that isn't a block, and the animals that were saved along.
    function sortEntities(structure) {
        const things = [];
        const animals = [];
        for (const entity of structure.entities) {
            const item = entityItem(entity);
            if (item)
                things.push({ entity, item, position: entityCell(entity) });
            else if (!NOT_THINGS.test(entity.id))
                animals.push({ entity, position: entityCell(entity) });
        }
        return { things, animals };
    }

    Object.assign(App, { BOATS, findContainers, sortEntities, kindOf, chestNote, otherHalf });
})();
