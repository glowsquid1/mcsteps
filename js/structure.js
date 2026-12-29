// The structure in the file, with every block in today's format.
(function () {
    const App = globalThis.App ??= {};
    const { FileProblem } = App;
    const MAX_CELLS = 12_000_000;

    // In the order the block shapes count them. A side's opposite is side ^ 1.
    const SIDES = ["down", "up", "north", "south", "west", "east"];
    const OFFSETS = [[0, -1, 0], [0, 1, 0], [0, 0, -1], [0, 0, 1], [-1, 0, 0], [1, 0, 0]];

    const isAir = (id) => id === "air" || id === "structure_void";
    const isWater = (id) => id === "water" || id === "flowing_water" || id === "bubble_column";
    const isLava = (id) => id === "lava" || id === "flowing_lava";
    const isLiquid = (id) => isWater(id) || isLava(id);
    // Bubble columns only form in sources, and they have no depth.
    const isSource = (block) => (block.states.liquid_depth ?? 0) === 0;

    class Structure {
        constructor(name, size, origin) {
            this.name = name;
            this.size = size;
            this.origin = origin;
            [this.width, this.height, this.depth] = size;
            this.volume = this.width * this.height * this.depth;
            this.palette = [];
            this.cells = new Int32Array(this.volume).fill(-1);
            // Water in the same place as another block: 0 none, 1 a source, 2 flowing.
            this.waterInside = new Uint8Array(this.volume);
            this.extras = [];
            this.data = new Map();
            this.entities = [];
            this.notes = [];
        }

        index(x, y, z) {
            return x < 0 || y < 0 || z < 0 || x >= this.width || y >= this.height || z >= this.depth
                ? -1 : (x * this.height + y) * this.depth + z;
        }

        position(cell) {
            const layer = Math.floor(cell / this.depth);
            return [Math.floor(layer / this.height), layer % this.height, cell % this.depth];
        }

        // The cell next to this one, or -1 outside the saved area.
        beside(cell, side) {
            const [x, y, z] = this.position(cell);
            const [dx, dy, dz] = OFFSETS[side];
            return this.index(x + dx, y + dy, z + dz);
        }

        blockAt(cell) {
            return cell < 0 ? undefined : this.palette[this.cells[cell]];
        }

        blockAtPosition(x, y, z) {
            return this.blockAt(this.index(x, y, z));
        }

        isEmpty(cell) {
            const block = this.blockAt(cell);
            return block === undefined || isAir(block.id);
        }
    }

    function checkRoot(root) {
        const size = root.size && Array.from(root.size);
        const inside = root.structure;
        if (size?.length !== 3 || !inside || typeof inside !== "object")
            throw new FileProblem(App.t("This is a Minecraft file, but not a structure. Pick a .mcstructure file that was exported from a structure block."));
        if (size.some((length) => !Number.isInteger(length) || length < 1))
            throw new FileProblem(App.t("This structure has no size, so there is nothing to build."));
        const volume = size[0] * size[1] * size[2];
        if (volume > MAX_CELLS)
            throw new FileProblem(App.t("This structure is {size} blocks. That's too big for this site. Save it in smaller pieces.", { size: size.join(" x ") }));
        const palette = inside.palette?.default ?? Object.values(inside.palette ?? {})[0];
        const layers = inside.block_indices;
        if (!palette?.block_palette || !layers?.[0])
            throw new FileProblem(App.t("There are no blocks saved in this file. It may have been saved with only entities."));
        if (layers[0].length !== volume)
            throw new FileProblem(App.t("The blocks in this file don't match its size, so it is damaged. Export the structure again."));
        return { size, layers, palette, entities: Array.isArray(inside.entities) ? inside.entities : [] };
    }

    function makeStructure(root, name) {
        const { size, layers, palette, entities } = checkRoot(root);
        const origin = Array.from(root.structure_world_origin ?? [0, 0, 0]);
        const structure = new Structure(name, size, origin);
        structure.palette = Array.from(palette.block_palette, (entry) => App.upgradeBlock(entry.name ?? "minecraft:air", entry.states));

        for (const [key, value] of Object.entries(palette.block_position_data ?? {})) {
            if (value?.block_entity_data)
                structure.data.set(Number(key), value.block_entity_data);
        }
        for (let cell = 0; cell < structure.volume; cell++)
            structure.cells[cell] = structure.palette[layers[0][cell]] ? layers[0][cell] : -1;
        readSecondLayer(structure, layers[1]);
        unpackMovingBlocks(structure);
        structure.entities = entities.filter((entity) => entity?.identifier).map((entity) => placeEntity(entity, structure));
        new App.NeighborStates(structure).fillIn();
        return structure;
    }

    function readSecondLayer(structure, layer) {
        if (!layer || layer.length !== structure.volume)
            return;
        for (let cell = 0; cell < structure.volume; cell++) {
            const block = structure.palette[layer[cell]];
            if (!block || isAir(block.id))
                continue;
            if (structure.isEmpty(cell))
                structure.cells[cell] = layer[cell];
            // A bubble column is saved with its water in the second layer. It's still one bucket.
            else if (isLiquid(structure.blockAt(cell).id) && isLiquid(block.id))
                continue;
            else if (isWater(block.id))
                structure.waterInside[cell] = isSource(block) ? 1 : 2;
            else if (isWater(structure.blockAt(cell).id)) {
                structure.waterInside[cell] = isSource(structure.blockAt(cell)) ? 1 : 2;
                structure.cells[cell] = layer[cell];
            } else
                structure.extras.push({ cell, block });
        }
    }

    // A block that a piston was pushing at the moment of saving.
    function unpackMovingBlocks(structure) {
        let count = 0;
        for (const [cell, data] of structure.data) {
            const moving = structure.blockAt(cell)?.id === "moving_block" && data.movingBlock;
            if (!moving)
                continue;
            structure.cells[cell] = structure.palette.push(App.upgradeBlock(moving.name, moving.states)) - 1;
            count++;
        }
        if (count > 0)
            structure.notes.push(App.tn(count, "{n} block was being moved by a piston when this was saved. Check where it belongs.", "{n} blocks were being moved by a piston when this was saved. Check where they belong."));
    }

    function placeEntity(entity, { origin }) {
        const position = Array.from(entity.Pos ?? origin, (value, axis) => value - origin[axis]);
        return { id: entity.identifier.replace(/^minecraft:/, ""), position, data: entity };
    }

    async function openStructure(bytes, fileName) {
        const root = await App.readStructureFile(bytes);
        return makeStructure(root, fileName.replace(/\.mcstructure$/i, ""));
    }

    Object.assign(App, { SIDES, OFFSETS, Structure, makeStructure, openStructure, isAir, isWater, isLava, isLiquid, isSource });
})();
