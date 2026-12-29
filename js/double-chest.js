// The game has its own picture for double chests. Here it's made from the single one: each half reaches up to the seam,
// has no edge there, and gets half of the lock.
(function () {
    const App = globalThis.App ??= {};
    // The faces of a chest, in the order the table has them.
    const FRONT = 0, BACK = 2, BODY_TOP = 4, LID_FRONT = 6, LID_BACK = 8, LID_BOTTOM = 11, LATCH = 12;
    const PLAIN = { [FRONT]: BACK, [LID_FRONT]: LID_BACK };
    const WIDE = 14;
    const VECTORS = [[0, -1, 0], [0, 1, 0], [0, 0, -1], [0, 0, 1], [-1, 0, 0], [1, 0, 0]];
    const dot = (a, b) => a.reduce((sum, value, i) => sum + value * b[i], 0);

    // side: where the other half is.
    function halfOfDoubleChest(shapes, single, side) {
        const { faces } = shapes;
        const width = App.FACE_WIDTH;
        const seam = VECTORS[side];
        const rowOf = (index) => faces.slice(single[index] * width, (single[index] + 1) * width);
        const result = [];

        // One strip of a face. from: its first pixel, length: how many, middle: how far its middle is from the middle of the block, towards the seam.
        const addStrip = (row, picture, { runsAlong, along }, from, length, middle) => {
            const strip = [...row];
            for (let i = 0; i < 3; i++) {
                if (seam[i] !== 0)
                    strip[4 + i] = 8 + seam[i] * middle;
            }
            strip[runsAlong ? 7 : 8] = length;
            strip.splice(11, 4, ...picture.slice(11, 15));
            strip[along] += from;
            strip[along + 2] = length;
            result.push(shapes.addFace(strip));
        };

        single.forEach((face, index) => {
            const row = rowOf(index);
            const towards = dot(row.slice(1, 4), seam);
            if (towards > 0.5 || index === BODY_TOP || index === LID_BOTTOM)
                return;
            const isLatch = index >= LATCH;
            if (towards < -0.5) {
                if (!isLatch) {
                    result.push(face);
                    return;
                }
                for (let i = 0; i < 3; i++)
                    row[4 + i] += seam[i] * 8;
                result.push(shapes.addFace(row));
                return;
            }
            const { right, up } = App.faceAxes(row, 0);
            const runsAlong = Math.abs(dot(right, seam)) > 0.5;
            const way = { runsAlong, along: runsAlong ? 11 : 12 };
            // Pixels count from the left and from the top.
            const isSeamLast = runsAlong ? dot(right, seam) > 0 : dot(up, seam) < 0;
            if (isLatch) {
                addStrip(row, row, way, isSeamLast ? 0 : 1, 1, 7.5);
                return;
            }
            addStrip(row, PLAIN[index] === undefined ? row : rowOf(PLAIN[index]), way, isSeamLast ? 0 : 1, WIDE - 1, -0.5);
            addStrip(row, row, way, isSeamLast ? WIDE / 2 - 2 : WIDE / 2, 2, 7);
        });
        return result;
    }

    const isJoiningChest = (id) => /chest$/.test(id) && id !== "ender_chest";

    // The side of a chest where its other half is, or undefined for a single chest.
    function joinSideOf(structure, cell) {
        const other = App.otherHalf(structure, cell, structure.data.get(cell) ?? {});
        return other < 0 ? undefined : [2, 3, 4, 5].find((side) => structure.beside(cell, side) === other);
    }

    Object.assign(App, { halfOfDoubleChest, isJoiningChest, joinSideOf });
})();
