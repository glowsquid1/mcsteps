// Opens data/game-data.js: block shapes, names and item pictures.
(function () {
    const App = globalThis.App ??= {};
    const FACE_WIDTH = 15;

    async function loadGameData(packed) {
        const bytes = Uint8Array.from(atob(packed), (letter) => letter.charCodeAt(0));
        const game = JSON.parse(new TextDecoder().decode(await App.unpack(bytes, "gzip")));
        game.blockSet = new Set(game.blocks);
        game.itemSet = new Set(game.items);
        game.shapes = new App.Shapes(game);
        App.game = game;
        return game;
    }

    // Finds the baked faces that belong to a block and its states.
    class Shapes {
        constructor(game) {
            this.faces = game.faces;
            this.models = game.models;
            this.specs = game.specs;
            this.keysOf = new Map();
            this.cache = new Map();
            this.doubles = new Map();
            this.addMissingShapes();
            App.addPistonsOut(this);
            this.addDoubleChests();
        }

        // Item frames aren't in the table, and a block from a newer Minecraft isn't either.
        addMissingShapes() {
            const plain = this.models["minecraft:light_gray_concrete[0|]"] ?? this.models[Object.keys(this.models)[0]];
            this.unknown = plain.map((face) => face);
            const planks = this.models["minecraft:birch_planks[0|]"];
            this.frames = App.SIDES.map((_, facing) => planks.map((face) => this.addPlate(face, facing)));
        }

        addFace(row) {
            this.faces.push(...row);
            return this.faces.length / FACE_WIDTH - 1;
        }

        // For every single chest: how it looks with its other half on each side it can be.
        addDoubleChests() {
            for (const name of Object.keys(this.specs)) {
                const id = name.slice(name.indexOf(":") + 1);
                if (!App.isJoiningChest(id))
                    continue;
                for (const { key, values } of this.entriesOf(id)) {
                    const sides = values.some((value) => value === "north" || value === "south") ? [4, 5] : [2, 3];
                    const single = this.models[key];
                    this.doubles.set(single, Object.fromEntries(sides.map((side) => [side, App.halfOfDoubleChest(this, single, side)])));
                }
            }
        }

        // A thin plate against the side opposite to where it faces, cut from a full block.
        addPlate(face, facing) {
            const row = this.faces.slice(face * FACE_WIDTH, (face + 1) * FACE_WIDTH);
            const axis = facing >> 1 === 0 ? 1 : facing >> 1 === 1 ? 2 : 0;
            const isFar = (facing & 1) === 1;
            const side = row[0] & 7;
            const sideAxis = side >> 1 === 0 ? 1 : side >> 1 === 1 ? 2 : 0;
            row[0] = -1;
            const size = [12, 12, 12];
            size[axis] = 1;
            const center = [8, 8, 8];
            center[axis] = isFar ? 0.5 : 15.5;
            const outwards = side & 1 ? 1 : -1;
            for (let i = 0; i < 3; i++)
                row[4 + i] = center[i] + (i === sideAxis ? outwards * size[i] / 2 : 0);
            row[7] = sideAxis === 0 ? size[2] : size[0];
            row[8] = sideAxis === 1 ? size[2] : size[1];
            row[13] = row[7];
            row[14] = row[8];
            return this.addFace(row);
        }

        // The numbers of the faces, or undefined for a block we have no shape for.
        facesOf(block) {
            const known = this.cache.get(block);
            if (known !== undefined)
                return known;
            const isFrame = /^(glow_)?frame$/.test(block.id);
            const found = isFrame ? this.frames[block.states.facing_direction ?? 3] : this.exact(block) ?? this.closest(block) ?? null;
            const shown = this.doubles.get(found)?.[block.states?.joins] ?? found;
            this.cache.set(block, shown);
            return shown;
        }

        exact({ id: name, states }) {
            const id = states.is_out ? `${name}_out` : name;
            const shapes = this.specs[`minecraft:${id}`];
            for (let i = 0; i < (shapes?.length ?? 0); i++) {
                const values = shapes[i].map((name) => states[name]);
                const model = values.includes(undefined) ? undefined : this.models[`minecraft:${id}[${i}|${values.map(plain).join(",")}]`];
                if (model)
                    return model;
            }
            return undefined;
        }

        // For states the file doesn't have, and for in-between values like a pressure plate at signal 7.
        closest({ id, states }) {
            const shapes = this.specs[`minecraft:${id}`];
            if (!shapes)
                return undefined;
            let best;
            let bestScore = -Infinity;
            for (const { key, shape, values } of this.entriesOf(id)) {
                let score = 0;
                shapes[shape].forEach((name, i) => {
                    const wanted = states[name];
                    if (wanted === undefined)
                        score += values[i] === "none" || values[i] === "0" || values[i] === "bottom" ? 0.1 : 0;
                    else if (plain(wanted) === values[i])
                        score += 10;
                    else if (!Number.isNaN(Number(values[i])) && !Number.isNaN(Number(wanted)))
                        score -= Math.abs(Number(values[i]) - Number(wanted)) / 100;
                });
                if (score > bestScore) {
                    bestScore = score;
                    best = this.models[key];
                }
            }
            return best;
        }

        entriesOf(id) {
            if (this.keysOf.size === 0) {
                for (const key of Object.keys(this.models)) {
                    const bracket = key.indexOf("[");
                    const bar = key.indexOf("|");
                    const block = key.slice(10, bracket);
                    if (!this.keysOf.has(block))
                        this.keysOf.set(block, []);
                    this.keysOf.get(block).push({ key, shape: Number(key.slice(bracket + 1, bar)), values: key.slice(bar + 1, -1).split(",") });
                }
            }
            return this.keysOf.get(id) ?? [];
        }

        // Which of the six sides are filled completely, and which of those you can't see through. One bit per side.
        sidesOf(block) {
            if (block.sides)
                return block.sides;
            let covered = 0;
            let opaque = 0;
            const faces = this.facesOf(block);
            for (const face of faces ?? []) {
                const cull = this.faces[face * FACE_WIDTH];
                if (cull >= 0 && cull & 8) {
                    covered |= 1 << (cull & 7);
                    if (cull & 16)
                        opaque |= 1 << (cull & 7);
                }
            }
            if (!faces && !App.isAir(block.id))
                covered = opaque = 63;
            return block.sides = { covered, opaque };
        }
    }

    function plain(value) {
        return typeof value === "boolean" ? String(Number(value)) : String(value);
    }

    Object.assign(App, { loadGameData, Shapes, FACE_WIDTH });
})();
