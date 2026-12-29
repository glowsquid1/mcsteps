// Splits the whole build into trips: what to bring for a few steps at a time, so that it fits in one inventory.
//
// The trips always start and end at the same steps, no matter which step is open. So a trip you packed stays the same
// while you work through it.
(function () {
    const App = globalThis.App ??= {};
    // One or two water buckets are enough, because you can refill them.
    const WATER_BUCKETS = 2;

    // What one step uses, as groups that belong together: one per container, or one for the whole step.
    function loadsOfStep(structure, step, isSkipped = () => false) {
        if (step.kind === "levers" || step.kind === "mobs")
            return [];
        if (step.kind === "fill")
            return step.containers.filter((container) => !isSkipped(container)).map(({ slots }) => slots.map(({ item, count }) => ({ item, count })));
        if (step.kind === "things")
            return [step.things.map(({ item }) => ({ item, count: 1 }))];
        if (step.kind === "water" || step.kind === "lava")
            return [[{ item: App.item(`${step.kind}_bucket`), count: step.cells.length, isPoured: true }]];
        const cells = new Set(step.cells);
        return [step.cells.flatMap((cell) => App.itemsForBlock(structure, cell))
            .concat(structure.extras.filter(({ cell }) => cells.has(cell)).flatMap(({ cell, block }) => App.itemsForBlock(structure, cell, block)))
            .map(({ item, count }) => ({ item, count }))];
    }

    const keyOf = ({ item, isPoured }) => `${isPoured ? "poured|" : ""}${item.key}`;
    const isRefilled = ({ item, isPoured }) => isPoured && item.id === "water_bucket";
    const amountToBring = (row) => (isRefilled(row) ? Math.min(row.count, WATER_BUCKETS) : row.count);
    const slotsOf = (row) => Math.ceil(amountToBring(row) / row.item.max);

    // Adds these rows to a list, and says how many slots that takes.
    function join(rows, more) {
        const joined = new Map(rows.map((row) => [keyOf(row), { ...row }]));
        for (const row of more) {
            const known = joined.get(keyOf(row));
            if (known)
                known.count += row.count;
            else
                joined.set(keyOf(row), { ...row });
        }
        const list = [...joined.values()];
        return { rows: list, slots: list.reduce((sum, row) => sum + slotsOf(row), 0) };
    }

    const inStacks = (row) => (row.isPoured ? [row] : Array.from({ length: slotsOf(row) }, (_, i) => ({ ...row, count: Math.min(row.item.max, row.count - i * row.item.max) })));

    // A step that doesn't fit on its own takes more than one trip. A container is only split when it doesn't fit either.
    function splitStep(loads, room, isFilling) {
        const units = loads.flatMap((load) => (isFilling && join([], load).slots <= room ? [load] : join([], load).rows.flatMap(inStacks).map((stack) => [stack])));
        const parts = [];
        for (const unit of units) {
            const joined = join(parts.at(-1)?.rows ?? [], unit);
            if (parts.length && joined.slots <= room)
                parts[parts.length - 1] = joined;
            else
                parts.push(join([], unit));
        }
        return parts;
    }

    function planTrips(structure, steps, room, isSkipped) {
        const trips = [];
        let trip;
        const finish = () => {
            if (trip)
                trips.push(trip);
            trip = undefined;
        };
        for (const step of steps) {
            const { number } = step;
            const loads = loadsOfStep(structure, step, isSkipped);
            const together = join(trip?.rows ?? [], loads.flat());
            if (together.slots <= room) {
                trip = { ...together, from: trip?.from ?? number, to: number, part: 1, parts: 1 };
                continue;
            }
            finish();
            const alone = join([], loads.flat());
            if (alone.slots <= room)
                trip = { ...alone, from: number, to: number, part: 1, parts: 1 };
            else
                splitStep(loads, room, step.kind === "fill").forEach((part, i, { length }) => trips.push({ ...part, from: number, to: number, part: i + 1, parts: length }));
        }
        finish();
        for (const each of trips) {
            each.id = `${room}:${each.from}-${each.to}:${each.part}`;
            each.rows = each.rows.map((row) => ({ ...row, bring: amountToBring(row), isRefilled: isRefilled(row), key: `${keyOf(row)}|${amountToBring(row)}` })).sort((a, b) => b.bring - a.bring || a.item.name.localeCompare(b.item.name));
        }
        return trips;
    }

    Object.assign(App, { loadsOfStep, planTrips });
})();
