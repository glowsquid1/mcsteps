// Some blocks look the same as another one from most sides: a sticky piston and a normal one, a dispenser and a dropper.
// Here every side tells them apart: sticky pistons get an edge of slime, and dispensers a yellow edge.
(function () {
    const App = globalThis.App ??= {};
    const TILE = 16;
    const U = 11, V = 12;
    const NORTH_SIDE = 0, BACK = 3;
    const SLIME = { a: "#abeb9c", b: "#84c774", c: "#6bb959", d: "#5e9c4f", e: "#3f7432" };
    const BAND = ["ccbbcccabbccdccb", "bcabbdccbbcabbcc", "ccbbccddccbbcdcb", "deeddeededdeedde"];
    const YELLOW = ["#d9a514", "#ffd84a"];
    const EDGE = 2;
    const STICKY_PISTONS = /:sticky_piston(_arm_collision|_out)?\[/;
    const DISPENSERS = /:dispenser\[/;

    const pictureOf = (shapes, face) => shapes.faces.slice(face * App.FACE_WIDTH + U, face * App.FACE_WIDTH + V + 1);
    const modelsOf = (shapes, pattern) => Object.keys(shapes.models).filter((key) => pattern.test(key));

    // The pictures that get a changed copy, as { pattern, pictures }. pattern says which blocks use those copies.
    function markedPictures(shapes) {
        const piston = shapes.models["minecraft:sticky_piston[0|1]"];
        const dispenser = new Map(modelsOf(shapes, DISPENSERS).flatMap((key) => shapes.models[key]).map((face) => pictureOf(shapes, face)).map((picture) => [picture.join(), picture]));
        return [
            { pattern: STICKY_PISTONS, pictures: [NORTH_SIDE, BACK].map((index) => pictureOf(shapes, piston[index])) },
            { pattern: DISPENSERS, pictures: [...dispenser.values()] }
        ];
    }

    // Gives these blocks pictures of their own, in a new row under the others. Tells which pictures to start from, in the order of that row.
    function addMarkedFaces(shapes, bottom) {
        const width = App.FACE_WIDTH;
        const row = [];
        for (const { pattern, pictures } of markedPictures(shapes)) {
            const made = new Map();
            const first = row.length;
            const markedFace = (face) => {
                const numbers = shapes.faces.slice(face * width, (face + 1) * width);
                const picture = pictures.findIndex(([u, v]) => u === numbers[U] && v === numbers[V]);
                // The rod of a piston that's out has the wood of the side too, but it isn't on the outside of the block.
                if (picture < 0 || numbers[0] < 0)
                    return face;
                if (!made.has(face)) {
                    numbers[U] = (first + picture) * TILE;
                    numbers[V] = bottom;
                    made.set(face, shapes.addFace(numbers));
                }
                return made.get(face);
            };
            for (const key of modelsOf(shapes, pattern))
                shapes.models[key] = shapes.models[key].map(markedFace);
            row.push(...pictures);
        }
        return row;
    }

    // The block pictures with the new ones under them.
    function withMarks(atlas, shapes) {
        const bottom = atlas.height;
        const pictures = addMarkedFaces(shapes, bottom);
        const canvas = document.createElement("canvas");
        canvas.width = atlas.width;
        canvas.height = bottom + TILE;
        const context = canvas.getContext("2d");
        context.drawImage(atlas, 0, 0);
        pictures.forEach(([u, v], i) => context.drawImage(atlas, u, v, TILE, TILE, i * TILE, bottom, TILE, TILE));
        const dot = (picture, x, y, color) => {
            context.fillStyle = color;
            context.fillRect(picture * TILE + x, bottom + y, 1, 1);
        };
        const edge = (picture, colorAt) => {
            for (let depth = 0; depth < EDGE; depth++) {
                for (let i = depth; i < TILE - depth; i++) {
                    for (const [x, y] of [[i, depth], [i, TILE - 1 - depth], [depth, i], [TILE - 1 - depth, i]])
                        dot(picture, x, y, colorAt(depth, i));
                }
            }
        };
        const [side, back, ...dispensers] = pictures.keys();
        BAND.forEach((line, y) => [...line].forEach((color, x) => dot(side, x, y, SLIME[color])));
        edge(back, (depth, i) => SLIME[BAND[depth][i]]);
        dispensers.forEach((picture) => edge(picture, (depth) => YELLOW[depth]));
        return canvas;
    }

    Object.assign(App, { withMarks, addMarkedFaces });
})();
