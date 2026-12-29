// An observer fires when something changes in front of its face, also when that's you placing a block.
(function () {
    const App = globalThis.App ??= {};

    // The spot an observer looks at, or -1.
    function watchedSpot(structure, cell) {
        const block = structure.blockAt(cell);
        return block?.id === "observer" ? structure.beside(cell, App.SIDES.indexOf(block.states["minecraft:facing_direction"])) : -1;
    }

    // Which observers can wait until the block they look at is there. Gives back a map from observer to that block.
    // canWaitFor: whether the order of the layers says when that block goes in. holdersOf: the only things that can hold a block.
    function observersThatWait(structure, canWaitFor, holdersOf) {
        const waits = new Map();
        for (let cell = 0; cell < structure.volume; cell++) {
            const spot = watchedSpot(structure, cell);
            if (spot >= 0 && canWaitFor(spot))
                waits.set(cell, spot);
        }
        // What an observer looks at can need that same observer: a repeater on top of it, or a second observer that looks back.
        const needsItself = (observer) => {
            const seen = new Set();
            const left = [waits.get(observer)];
            while (left.length) {
                const cell = left.pop();
                if (cell === observer)
                    return true;
                if (seen.has(cell))
                    continue;
                seen.add(cell);
                const holders = holdersOf(cell);
                if (holders.length === 1)
                    left.push(holders[0]);
                if (waits.has(cell))
                    left.push(waits.get(cell));
            }
            return false;
        };
        for (const observer of [...waits.keys()]) {
            if (needsItself(observer))
                waits.delete(observer);
        }
        return waits;
    }

    // The blocks of a step that set off an observer that's there already, or that goes in during the same step.
    function setsOffObservers(structure, { stepOf, waterStepOf }, { kind, cells, number }) {
        if (["fill", "levers", "things", "mobs"].includes(kind))
            return [];
        const times = kind === "water" ? waterStepOf : stepOf;
        return cells.filter((cell) => (times[cell] === number || stepOf[cell] === number) && App.OFFSETS.some((_, side) => {
            const next = structure.beside(cell, side);
            return next >= 0 && watchedSpot(structure, next) === cell && stepOf[next] > 0 && stepOf[next] <= number;
        }));
    }

    Object.assign(App, { watchedSpot, observersThatWait, setsOffObservers });
})();
