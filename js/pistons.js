// Pistons push out as soon as they have power. A piston that's out is a shorter block with a head in the spot in front of it.
// The file saves that head as a block of its own. No step places it: it comes out in the step that gives the piston its power.
(function () {
    const App = globalThis.App ??= {};
    const DOWN = 0, UP = 1;
    const PISTON = /^(sticky_)?piston$/;
    const HEAD = /^(sticky_)?piston_arm_collision$/;
    // What the file says about a piston that isn't moving and isn't out.
    const RESTING = 0;
    // The thickness of the head, in pixels.
    const THICKNESS = 4;
    const CULL = 0, CENTER = 4, HEIGHT = 8, U = 11, V = 12, PICTURE_HEIGHT = 14;

    const isPiston = (block) => block !== undefined && PISTON.test(block.id);

    // Pistons count their horizontal directions the other way around.
    function pushSide({ states }) {
        const facing = states.facing_direction ?? UP;
        return facing > UP ? facing ^ 1 : facing;
    }

    // Adds the shape of the shorter block to the table. The game data only has the piston at rest and the head.
    function addPistonsOut(shapes) {
        const width = App.FACE_WIDTH;
        const rowsOf = (key) => (shapes.models[key] ?? []).map((face) => shapes.faces.slice(face * width, (face + 1) * width));
        for (const id of ["piston", "sticky_piston"]) {
            shapes.specs[`minecraft:${id}_out`] = [["facing_direction"]];
            for (let facing = DOWN; facing < App.SIDES.length; facing++) {
                const push = pushSide({ states: { facing_direction: facing } });
                const move = (row, by) => App.OFFSETS[push].forEach((value, i) => { row[CENTER + i] += value * by; });
                const resting = rowsOf(`minecraft:${id}[0|${facing}]`);
                const [front, back] = [push, push ^ 1].map((side) => resting.find((row) => (row[CULL] & 7) === side));
                // The head has the first pixels of the side's picture, and this block has the rest.
                const sides = rowsOf(`minecraft:piston_arm_collision[0|${facing}]`).filter((row) => row[CULL] >= 0 && (row[CULL] & 7) !== push);
                for (const row of sides) {
                    move(row, -8);
                    row[HEIGHT] = 16 - THICKNESS;
                    row[V] += THICKNESS;
                    row[PICTURE_HEIGHT] = 16 - THICKNESS;
                }
                // Inside, around the rod, is the same stone as on the back.
                front[CULL] = -1;
                front[U] = back[U];
                front[V] = back[V];
                move(front, -THICKNESS);
                shapes.models[`minecraft:${id}_out[0|${facing}]`] = [back, front, ...sides].map((row) => shapes.addFace(row));
            }
        }
    }

    // The head that belongs to a piston that's out.
    const headOf = ({ id, states }) => ({ id: `${id}_arm_collision`, states: { facing_direction: states.facing_direction } });

    // Is it out in the finished build? Then its head is in the file. Files that don't say anything about it get it from the power,
    // when there's room. A head outside of the saved area can't be drawn, so that piston stays in.
    function isOutInTheEnd(structure, cell, power) {
        const block = structure.blockAt(cell);
        const ahead = structure.blockAt(structure.beside(cell, pushSide(block)));
        if (!ahead)
            return false;
        if (HEAD.test(ahead.id))
            return ahead.states.facing_direction === block.states.facing_direction;
        const saved = structure.data.get(cell);
        const isAtRest = saved !== undefined && saved.State === RESTING && !saved.NewState;
        return !isAtRest && App.isAir(ahead.id) && power.blockPoweredFrom(cell) < Infinity;
    }

    // Marks the pistons that are out in the finished build. Gives the step in which each of them pushes out, like glowTimes in power.js.
    function extendPistons(structure, stepOf, power, lastStep) {
        const times = new Map();
        const states = new App.NeighborStates(structure);
        for (let cell = 0; cell < structure.volume; cell++) {
            if (stepOf[cell] < 0 || !isPiston(structure.blockAt(cell)) || !isOutInTheEnd(structure, cell, power))
                continue;
            const from = Math.max(stepOf[cell], power.anyPowerFrom(cell));
            times.set(cell, { from: Math.min(from, lastStep), isKnown: from < Infinity });
            structure.cells[cell] = states.variant(structure.cells[cell], { is_out: 1 });
        }
        return times;
    }

    // The piston whose head is in this spot, or -1.
    function pistonOfHead(structure, cell) {
        const block = structure.blockAt(cell);
        if (!block || !(HEAD.test(block.id) || App.isAir(block.id)))
            return -1;
        return App.SIDES.map((_, side) => structure.beside(cell, side)).find((other, side) => {
            const piston = structure.blockAt(other);
            return isPiston(piston) && piston.states.is_out && pushSide(piston) === (side ^ 1);
        }) ?? -1;
    }

    Object.assign(App, { isPiston, pushSide, addPistonsOut, headOf, extendPistons, pistonOfHead });
})();
