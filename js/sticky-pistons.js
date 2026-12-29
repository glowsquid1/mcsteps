// In the game you only see that a piston is sticky from the front. Here the sides and the back show it too: they get an edge of slime.
(function () {
    const App = globalThis.App ??= {};
    const TILE = 16;
    const U = 11, V = 12;
    const NORTH_SIDE = 0, BACK = 3;
    const SLIME = { a: "#abeb9c", b: "#84c774", c: "#6bb959", d: "#5e9c4f", e: "#3f7432" };
    const BAND = ["ccbbcccabbccdccb", "bcabbdccbbcabbcc", "ccbbccddccbbcdcb", "deeddeededdeedde"];
    const BACK_EDGE = 2;

    // Gives the sides and the back of every sticky piston pictures of their own, in a new row under the others. Tells which pictures to start from.
    function addStickyFaces(shapes, bottom) {
        const width = App.FACE_WIDTH;
        const pictureOf = (face) => shapes.faces.slice(face * width + U, face * width + V + 1);
        const upwards = shapes.models["minecraft:sticky_piston[0|1]"];
        const plain = [NORTH_SIDE, BACK].map((index) => pictureOf(upwards[index]));
        const made = new Map();
        const stickyFace = (face) => {
            const row = shapes.faces.slice(face * width, (face + 1) * width);
            const picture = plain.findIndex(([u, v]) => u === row[U] && v === row[V]);
            // The rod of a piston that's out has the wood of the side too, but it isn't on the outside of the block.
            if (picture < 0 || row[0] < 0)
                return face;
            if (!made.has(face)) {
                row[U] = picture * TILE;
                row[V] = bottom;
                made.set(face, shapes.addFace(row));
            }
            return made.get(face);
        };
        for (const key of Object.keys(shapes.models)) {
            if (/:sticky_piston(_arm_collision|_out)?\[/.test(key))
                shapes.models[key] = shapes.models[key].map(stickyFace);
        }
        return plain;
    }

    // The block pictures with the two new ones under them.
    function withStickyPistons(atlas, shapes) {
        const bottom = atlas.height;
        const [side, back] = addStickyFaces(shapes, bottom);
        const canvas = document.createElement("canvas");
        canvas.width = atlas.width;
        canvas.height = bottom + TILE;
        const context = canvas.getContext("2d");
        context.drawImage(atlas, 0, 0);
        [side, back].forEach(([u, v], i) => context.drawImage(atlas, u, v, TILE, TILE, i * TILE, bottom, TILE, TILE));
        const dot = (x, y, color) => {
            context.fillStyle = SLIME[color];
            context.fillRect(x, bottom + y, 1, 1);
        };
        BAND.forEach((line, y) => [...line].forEach((color, x) => dot(x, y, color)));
        for (let depth = 0; depth < BACK_EDGE; depth++) {
            for (let i = depth; i < TILE - depth; i++) {
                const color = BAND[depth][i];
                for (const [x, y] of [[i, depth], [i, TILE - 1 - depth], [depth, i], [TILE - 1 - depth, i]])
                    dot(TILE + x, y, color);
            }
        }
        return canvas;
    }

    Object.assign(App, { withStickyPistons, addStickyFaces });
})();
