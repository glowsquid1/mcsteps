// Puts the whole build in an order that works in survival.
//
// It goes up layer by layer. A block waits for a later layer when there's nothing to place it against yet, or when the
// block that holds it isn't there yet. Water waits until everything it touches is in place. Torches that are off in the
// finished build wait until something powers the block they sit on. What gives them that power is built ahead, right after
// the layer of the torch. Observers wait until the block they look at is there, or placing that block would set them off.
(function () {
    const App = globalThis.App ??= {};
    const DOWN = 0, UP = 1;
    const FILLS_PER_STEP = 16;
    const ROUNDS = 8;
    const AHEAD_ROUNDS = 4;
    const OBSERVER_ROUNDS = 6;
    // More than this isn't built ahead for one torch, and a block in the air is linked to the build with at most so many others.
    const MOST_AHEAD = 80;
    const LONGEST_LINK = 12;
    const SHULKER_BOX = /shulker_box$/;
    // A block placed "against" one of these takes its spot instead.
    const REPLACED = /^(fire|soul_fire|snow_layer|vine|glow_lichen|short_grass|tall_grass|fern|large_fern|deadbush|.*dry_grass|leaf_litter)$/;

    // Lets the page draw and react between pieces of work.
    class Breather {
        constructor() { this.last = performance.now(); }

        async rest() {
            if (performance.now() - this.last < 30)
                return;
            await new Promise((resolve) => setTimeout(resolve));
            this.last = performance.now();
        }
    }

    class Planner {
        constructor(structure, containers) {
            this.structure = structure;
            this.containers = containers;
            this.breather = new Breather();
            this.roles = structure.palette.map((block) => (App.isAir(block.id) || App.SAVING_BLOCK.test(block.id) || App.NO_ITEM.test(block.id) ? "none" : App.roleOf(block)));
            this.supports = structure.palette.map((block) => App.supportSides(block));
            // The layer that was being built when a block went in. -1 means not yet.
            this.stage = new Int32Array(structure.volume).fill(-1);
            this.needsTemporary = new Set();
            this.isLoose = new Set();
            this.findLateParts();
            this.onWater = this.findThingsOnWater();
            this.findHalves();
            this.findObservers();
            this.access = new App.Access(this);
            // What is built ahead, and in which layer that happens.
            this.ahead = new Map();
            this.aheadInAir = new Set();
            this.startOver();
        }

        startOver() {
            this.stage.fill(-1);
            this.needsTemporary = new Set(this.aheadInAir);
            // Flowing water that no source in this build feeds.
            this.strayFlow = [];
            this.stages = Array.from({ length: this.structure.height }, () => ({ solid: [], liquid: [], plants: [] }));
            this.containers.forEach((container) => { container.isCoveredLater = false; });
        }

        role(cell) {
            if (cell < 0 || this.structure.cells[cell] < 0)
                return "none";
            return this.onWater.has(cell) ? "waterPlant" : this.roles[this.structure.cells[cell]];
        }

        // Torches that stay off, and the parts next to them that have to wait for those torches.
        findLateParts() {
            const { structure } = this;
            this.offTorches = [];
            this.torchesBeside = new Map();
            for (let cell = 0; cell < structure.volume; cell++) {
                if (App.isOffTorch(structure.blockAt(cell)))
                    this.offTorches.push(cell);
            }
            // The torch of a clock never stays dark, so nothing has to wait for that. It goes in late, and starts the clock.
            const rhythms = this.offTorches.length ? App.findRhythms(structure) : new Map();
            this.darkTorches = this.offTorches.filter((torch) => !rhythms.has(torch));
            for (const torch of this.darkTorches) {
                for (const cell of App.partsBesideTorch(structure, torch))
                    this.torchesBeside.set(cell, [...this.torchesBeside.get(cell) ?? [], torch]);
            }
            this.lateParts = new Set([...this.offTorches, ...this.torchesBeside.keys()]);
        }

        // A carpet can lie on water, as long as the water is there first.
        findThingsOnWater() {
            const { structure } = this;
            const found = new Set();
            for (let cell = 0; cell < structure.volume; cell++) {
                const kind = structure.cells[cell];
                if (kind < 0 || this.roles[kind] !== "attached" || this.supports[kind].join() !== String(DOWN))
                    continue;
                const below = structure.blockAt(this.beside(cell, DOWN));
                if (below && App.isLiquid(below.id) && !this.lateParts.has(cell))
                    found.add(cell);
            }
            return found;
        }

        // Doors, beds and tall plants take two places, but go down in one go. The plan works with the first half only,
        // and the second one joins it in the finished steps.
        findHalves() {
            const { structure } = this;
            this.secondOf = new Map();
            this.firstOf = new Map();
            for (let cell = 0; cell < structure.volume; cell++) {
                if (["none", "liquid"].includes(this.role(cell)))
                    continue;
                const second = App.secondHalfOf(structure, cell);
                if (second < 0 || this.role(second) !== this.role(cell))
                    continue;
                this.secondOf.set(cell, second);
                this.firstOf.set(second, cell);
            }
        }

        findObservers() {
            const holdersOf = (cell) => this.supports[this.structure.cells[cell]].map((side) => this.beside(cell, side)).filter((next) => this.role(next) !== "none");
            this.waitsFor = App.observersThatWait(this.structure, (cell) => ["block", "machine", "attached"].includes(this.role(cell)) && !this.lateParts.has(cell), holdersOf);
            // Observers that would hold up the build, so they go in without waiting.
            this.hurried = new Set();
            this.isHurrying = false;
            this.justPlaced = new Set();
        }

        isWatching(cell) {
            return !this.isHurrying && this.waitsFor.has(cell) && !this.hurried.has(cell) && !this.ahead.has(cell);
        }

        setStage(cell, stage) {
            this.stage[cell] = stage;
            if (this.secondOf.has(cell))
                this.stage[this.secondOf.get(cell)] = stage;
        }

        withSecondHalves(steps) {
            if (this.secondOf.size === 0)
                return steps;
            return steps.map((step) => (["fill", "levers", "things", "water", "lava"].includes(step.kind) ? step
                : { ...step, cells: step.cells.flatMap((cell) => (this.secondOf.has(cell) ? [cell, this.secondOf.get(cell)] : [cell])) }));
        }

        isSolid(cell) {
            const role = this.role(cell);
            return role === "block" || role === "machine";
        }

        // Whether another block can be placed against it.
        isAnchor(cell) {
            return this.isSolid(cell) || this.role(cell) === "attached" && !REPLACED.test(this.structure.blockAt(cell).id);
        }

        layerOf(cell) {
            return Math.floor(cell / this.structure.depth) % this.structure.height;
        }

        beside(cell, side) {
            return this.structure.beside(cell, side);
        }

        async make() {
            let steps = await this.makeSteps();
            for (let round = 0; round < AHEAD_ROUNDS && this.offTorches.length && this.findAhead(steps); round++) {
                this.startOver();
                steps = await this.makeSteps();
            }
            steps = App.renumber(await this.addLateParts(await this.access.moveFinishing(steps)));
            return this.numberSteps(await this.access.openUp(await this.access.letMachinesWait(steps)));
        }

        async makeSteps() {
            await this.findBuildOrder();
            await this.placeLiquids();
            this.placeWaterPlants();
            return this.toSteps();
        }

        clearBlocks() {
            this.stage.fill(-1);
            this.stages.forEach((stage) => { stage.solid = []; });
        }

        // First an order in which no observer waits. Then the observers wait, except where that would hold up something else.
        async findBuildOrder() {
            this.isHurrying = true;
            await this.findBlockOrder();
            if (this.waitsFor.size === 0)
                return;
            const before = this.stage.slice();
            for (let round = 0; round < OBSERVER_ROUNDS; round++) {
                this.isHurrying = false;
                this.clearBlocks();
                const stuck = await this.placeEverything();
                const inTheWay = this.observersInTheWay(before);
                if (inTheWay.length === 0) {
                    this.placeStuck(stuck);
                    return;
                }
                inTheWay.forEach((cell) => this.hurried.add(cell));
            }
            this.isHurrying = true;
            this.clearBlocks();
            this.placeStuck(await this.placeEverything());
        }

        // before: the layer in which everything went in when no observer waited.
        observersInTheWay(before) {
            const waiting = [...this.waitsFor.keys()].filter((cell) => this.isWatching(cell));
            const tooLate = waiting.filter((cell) => this.stage[cell] < 0 || this.stage[cell] > Math.max(before[cell], before[this.waitsFor.get(cell)]));
            if (tooLate.length)
                return tooLate;
            const isHeldUp = (cell) => cell >= 0 && before[cell] >= 0 && (this.stage[cell] < 0 || this.stage[cell] > Math.max(before[cell], this.layerOf(cell) + 1));
            if (!before.some((_, cell) => isHeldUp(cell)))
                return [];
            const beside = waiting.filter((cell) => [0, 1, 2, 3, 4, 5].some((side) => isHeldUp(this.beside(cell, side))));
            return beside.length ? beside : waiting;
        }

        // Tries the build, looks what had to wait too long for something above it, and starts that from a temporary block instead.
        async findBlockOrder() {
            for (let round = 0; round < ROUNDS; round++) {
                this.clearBlocks();
                const stuck = await this.placeEverything();
                const late = new Set(stuck);
                for (let cell = 0; cell < this.structure.volume; cell++) {
                    if (this.isSolid(cell) && this.stage[cell] > this.layerOf(cell) + 1)
                        late.add(cell);
                }
                const starts = await this.lowestOfEachPart(late);
                if (starts.length === 0)
                    return;
                starts.forEach((cell) => this.needsTemporary.add(cell));
            }
            this.clearBlocks();
            this.placeStuck(await this.placeEverything());
        }

        async lowestOfEachPart(cells) {
            const starts = [];
            const left = new Set(cells);
            for (const start of cells) {
                if (!left.delete(start))
                    continue;
                let lowest = -1;
                const stack = [start];
                while (stack.length) {
                    const cell = stack.pop();
                    if (this.isSolid(cell) && !this.needsTemporary.has(cell) && (lowest < 0 || this.layerOf(cell) < this.layerOf(lowest)))
                        lowest = cell;
                    for (let side = 0; side < 6; side++) {
                        const next = this.beside(cell, side);
                        if (left.delete(next))
                            stack.push(next);
                    }
                }
                if (lowest >= 0)
                    starts.push(lowest);
                await this.breather.rest();
            }
            return starts;
        }

        // Whether the block that holds this one is there. Blocks outside the saved area count as there.
        isHeld(cell) {
            const sides = this.supports[this.structure.cells[cell]];
            if (sides.length === 0 || this.isLoose.has(cell))
                return true;
            return sides.some((side) => {
                const next = this.beside(cell, side);
                return next < 0 || this.stage[next] >= 0;
            });
        }

        canNeverBeHeld(cell) {
            const sides = this.supports[this.structure.cells[cell]];
            return sides.length > 0 && !sides.some((side) => {
                const next = this.beside(cell, side);
                return next < 0 || !["none", "liquid"].includes(this.role(next));
            });
        }

        canPlace(cell) {
            if (this.stage[cell] >= 0 || !this.isHeld(cell))
                return false;
            // Not in the same step either: you'd have to know which of the two goes first.
            if (this.isWatching(cell) && (this.stage[this.waitsFor.get(cell)] < 0 || this.justPlaced.has(this.waitsFor.get(cell))))
                return false;
            const hangsOnSomething = this.role(cell) === "attached" && this.supports[this.structure.cells[cell]].length > 0 && !this.isLoose.has(cell);
            if (hangsOnSomething || this.needsTemporary.has(cell) || this.layerOf(cell) === 0)
                return true;
            for (let side = 0; side < 6; side++) {
                const next = this.beside(cell, side);
                if (next >= 0 && this.stage[next] >= 0 && this.isAnchor(next))
                    return true;
            }
            return false;
        }

        cellsOfLayer(y) {
            const { structure } = this;
            const cells = [];
            for (let x = 0; x < structure.width; x++) {
                for (let z = 0; z < structure.depth; z++) {
                    const cell = structure.index(x, y, z);
                    if (["block", "machine", "attached"].includes(this.role(cell)) && !this.lateParts.has(cell) && !this.ahead.has(cell) && !this.firstOf.has(cell))
                        cells.push(cell);
                }
            }
            return cells;
        }

        async placeEverything() {
            let waiting = [];
            for (let y = 0; y < this.structure.height; y++) {
                const layer = this.cellsOfLayer(y);
                for (const cell of layer) {
                    if (this.canNeverBeHeld(cell))
                        this.isLoose.add(cell);
                }
                waiting = this.placeLayer(y, waiting.concat(layer));
                const ahead = [...this.ahead].filter(([, stage]) => stage === y).map(([cell]) => cell);
                if (ahead.length) {
                    waiting = waiting.concat(this.placeLayer(y, ahead));
                    this.joinAhead(y);
                }
                await this.breather.rest();
            }
            return waiting;
        }

        // Only odd files get here, like two blocks that hold each other.
        placeStuck(cells) {
            cells.forEach((cell) => this.isLoose.add(cell));
            this.placeLayer(this.structure.height - 1, cells, { force: true });
        }

        // Everything built ahead after one layer is one step, in the order it can be placed.
        joinAhead(y) {
            const groups = this.stages[y].solid;
            const cells = groups.flatMap((group) => group.cells.filter((cell) => this.ahead.get(cell) === y));
            if (cells.length === 0)
                return;
            groups.forEach((group) => { group.cells = group.cells.filter((cell) => this.ahead.get(cell) !== y); });
            this.stages[y].solid = groups.filter((group) => group.cells.length).concat({ kind: "ahead", y: Math.min(...cells.map((cell) => this.layerOf(cell))), cells });
        }

        // Places all it can and gives back what has to wait for the next layer.
        placeLayer(y, cells, { force = false } = {}) {
            const groups = this.stages[y].solid;
            const passes = [
                { kind: "block", here: true, roles: ["block"] }, { kind: "machine", here: true, roles: ["block", "machine"] }, { kind: "attached", here: true, roles: ["attached"] },
                { kind: "machine", here: true, roles: ["machine"], watching: true },
                { kind: "block", here: false, roles: ["block", "machine"] }, { kind: "attached", here: false, roles: ["attached"] }, { kind: "machine", here: false, roles: ["machine"], watching: true }
            ];
            let waiting = cells;
            for (let isBusy = true; isBusy && waiting.length;) {
                isBusy = false;
                for (const { kind, here, roles, watching = false } of passes) {
                    const candidates = new Set(waiting.filter((cell) => roles.includes(this.role(cell)) && (this.layerOf(cell) === y) === here && (force || this.isWatching(cell) === watching)));
                    const placed = candidates.size ? this.spread(candidates, y, force) : [];
                    if (placed.length === 0)
                        continue;
                    isBusy = true;
                    this.addGroups(groups, kind, placed, watching);
                    waiting = waiting.filter((cell) => this.stage[cell] < 0);
                }
            }
            return waiting;
        }

        spread(candidates, y, force) {
            const placed = [];
            const queue = [...candidates];
            this.justPlaced.clear();
            for (let i = 0; i < queue.length; i++) {
                const cell = queue[i];
                if (this.stage[cell] >= 0 || !candidates.has(cell) || !(force || this.canPlace(cell)))
                    continue;
                this.setStage(cell, y);
                this.justPlaced.add(cell);
                placed.push(cell);
                for (const half of this.secondOf.has(cell) ? [cell, this.secondOf.get(cell)] : [cell]) {
                    for (let side = 0; side < 6; side++) {
                        const next = this.beside(half, side);
                        if (next >= 0 && candidates.has(next) && this.stage[next] < 0)
                            queue.push(next);
                    }
                }
            }
            return placed;
        }

        // One group per layer, from the top down: what hangs is built downwards.
        addGroups(groups, kind, placed, watching = false) {
            const byLayer = new Map();
            for (const cell of placed) {
                const layer = this.layerOf(cell);
                if (!byLayer.has(layer))
                    byLayer.set(layer, []);
                byLayer.get(layer).push(cell);
            }
            for (const layer of [...byLayer.keys()].sort((a, b) => b - a)) {
                const last = groups.at(-1);
                if (last?.kind === kind && last.y === layer && !watching && !last.watching)
                    last.cells.push(...byLayer.get(layer));
                else
                    groups.push({ kind, y: layer, cells: byLayer.get(layer), ...watching && { watching } });
            }
        }

        hasLiquid(cell) {
            return cell >= 0 && (this.role(cell) === "liquid" || this.structure.waterInside[cell] > 0);
        }

        isSource(cell) {
            return this.role(cell) === "liquid" ? App.isSource(this.structure.blockAt(cell)) : this.structure.waterInside[cell] === 1;
        }

        // Water only runs sideways and down, so it's safe once everything beside and below it is there.
        async placeLiquids() {
            const { structure } = this;
            this.liquidStage = new Int32Array(structure.volume).fill(-1);
            for (let y = 0; y < structure.height; y++) {
                for (let x = 0; x < structure.width; x++) {
                    for (let z = 0; z < structure.depth; z++) {
                        const cell = structure.index(x, y, z);
                        if (this.hasLiquid(cell) && this.liquidStage[cell] < 0)
                            this.placePool(cell, y);
                    }
                }
                await this.breather.rest();
            }
        }

        placePool(start, y) {
            const pool = [start];
            let stage = y;
            this.liquidStage[start] = y;
            for (let i = 0; i < pool.length; i++) {
                const cell = pool[i];
                stage = Math.max(stage, this.stage[cell]);
                for (const side of [DOWN, 2, 3, 4, 5]) {
                    const next = this.beside(cell, side);
                    if (next < 0)
                        continue;
                    stage = Math.max(stage, this.stage[next]);
                    if (side === DOWN)
                        stage = Math.max(stage, this.liquidStage[next]);
                    else if (this.hasLiquid(next) && this.liquidStage[next] < 0) {
                        this.liquidStage[next] = y;
                        pool.push(next);
                    }
                }
            }
            for (const cell of pool)
                this.liquidStage[cell] = stage;
            const sources = pool.filter((cell) => this.isSource(cell));
            const flow = pool.filter((cell) => !this.isSource(cell));
            if (sources.length === 0) {
                this.strayFlow.push(...flow);
                return;
            }
            const isLava = (cell) => App.isLava(this.structure.blockAt(cell).id);
            for (const [kind, cells] of [["water", sources.filter((cell) => !isLava(cell))], ["lava", sources.filter(isLava)]]) {
                if (cells.length === 0)
                    continue;
                const group = this.stages[stage].liquid.find((other) => other.kind === kind && other.y === y);
                const flowing = flow.filter((cell) => isLava(cell) === (kind === "lava"));
                if (group) {
                    group.cells.push(...cells);
                    group.flow.push(...flowing);
                } else
                    this.stages[stage].liquid.push({ kind, y, cells, flow: flowing });
            }
        }

        placeWaterPlants() {
            const { structure } = this;
            for (let y = 0; y < structure.height; y++) {
                for (let x = 0; x < structure.width; x++) {
                    for (let z = 0; z < structure.depth; z++) {
                        const cell = structure.index(x, y, z);
                        if (this.role(cell) !== "waterPlant" || this.firstOf.has(cell))
                            continue;
                        const below = this.beside(cell, DOWN);
                        const held = this.supports[structure.cells[cell]].map((side) => this.beside(cell, side)).filter((next) => next >= 0).map((next) => Math.max(this.stage[next], this.liquidStage[next]));
                        const stage = Math.max(y, this.liquidStage[cell], below < 0 ? 0 : this.liquidStage[below], this.liquidStage[this.secondOf.get(cell)] ?? 0, ...held);
                        this.setStage(cell, stage);
                        const group = this.stages[stage].plants.find((other) => other.y === y);
                        if (group)
                            group.cells.push(cell);
                        else
                            this.stages[stage].plants.push({ kind: "waterPlant", y, cells: [cell] });
                    }
                }
            }
        }

        // The block that keeps the lid of this chest or shulker box shut in the finished build, or -1.
        lidBlocker(cell) {
            const { structure } = this;
            const { id } = structure.blockAt(cell);
            const isShulkerBox = SHULKER_BOX.test(id);
            if (!isShulkerBox && !/chest$/.test(id))
                return -1;
            const side = isShulkerBox ? structure.data.get(cell)?.facing ?? UP : UP;
            const next = this.beside(cell, side);
            if (!this.isSolid(next))
                return -1;
            const other = structure.blockAt(next);
            const slab = /_slab$/.test(other.id) && !/double/.test(other.id) ? other.states["minecraft:vertical_half"] ?? "bottom" : undefined;
            // The lid of a shulker box needs the nearest half of the spot in front of it. A chest also opens under glass, stairs and other chests.
            if (isShulkerBox)
                return slab && side === (slab === "top" ? UP : DOWN) ? -1 : next;
            return slab === "bottom" || SHULKER_BOX.test(other.id) || App.game.shapes.sidesOf(other).opaque === 63 ? next : -1;
        }

        toSteps() {
            const steps = [];
            const add = (step) => steps.push({ ...step, number: steps.length + 1 });
            this.stages.forEach(({ solid, liquid, plants }, stage) => {
                for (const group of [...solid, ...liquid, ...plants])
                    add({ ...group, stage });
            });
            const last = this.structure.height - 1;
            const { things, animals } = App.sortEntities(this.structure);
            if (things.length)
                add({ kind: "things", y: null, cells: [], things, stage: last, isFinish: true });
            this.leverSteps(this.leversToSwitch()).forEach((step) => add({ ...step, stage: last, isFinish: true }));
            // Things go in at the end, when the redstone works.
            this.fillSteps(this.containers.filter(({ slots }) => slots.length > 0)).forEach((step) => add({ ...step, stage: last, isFinish: true }));
            if (animals.length)
                add({ kind: "mobs", y: null, cells: [], things: animals, stage: last, isFinish: true });
            return steps;
        }

        // Late parts, observers that waited, and what moves to where you can get to it, count on their own in the ids, so what was ticked off stays with the right step.
        numberSteps(steps) {
            const counts = { late: 0, watching: 0, moved: 0, mobs: 0, others: 0 };
            const groupOf = ({ isLate, watching, kind }) => (isLate ? "late" : watching ? "watching" : kind === "mobs" ? "mobs" : ["fill", "levers", "things", "close"].includes(kind) ? "moved" : "others");
            return this.withSecondHalves(steps).map((step, i) => ({ ...step, number: i + 1, id: `${step.isLate ? "late-" : step.watching ? "observers-" : ""}${step.kind}-${step.y ?? "all"}-${counts[groupOf(step)]++}` }));
        }

        findPower(steps) {
            const { stepOf } = this.timesOf(steps);
            const fillStepOf = new Map(steps.flatMap(({ kind, cells, number }) => (kind === "fill" ? cells.map((cell) => [cell, number]) : [])));
            const leverStepOf = new Map(steps.flatMap(({ kind, cells, number }) => (kind === "levers" ? cells.map((cell) => [cell, number]) : [])));
            const lastOfStage = this.lastStepOfEachStage(steps);
            return { stepOf, fillStepOf, leverStepOf, lastOfStage, power: new App.PowerTimes(this.structure, { stepOf, fillStepOf, leverStepOf }).find() };
        }

        timesOf(steps) {
            return stepOfEachCell(this.structure, this.withSecondHalves(steps), this.strayFlow);
        }

        lastStepOfEachStage(steps) {
            const lastOfStage = new Int32Array(this.structure.height);
            for (const { stage, number, isFinish } of steps) {
                if (!isFinish)
                    lastOfStage[stage] = number;
            }
            for (let stage = 1; stage < lastOfStage.length; stage++)
                lastOfStage[stage] ||= lastOfStage[stage - 1];
            return lastOfStage;
        }

        holderOf(cell) {
            return this.beside(cell, this.supports[this.structure.cells[cell]][0]);
        }

        // Finds what powers each torch that would have to wait, and says to build it right after the layer of that torch.
        findAhead(steps) {
            const { power, fillStepOf, lastOfStage } = this.findPower(steps);
            let isNew = false;
            const waiting = this.offTorches.map((torch) => ({ holder: this.holderOf(torch), y: this.layerOf(torch) })).filter(({ holder }) => holder >= 0)
                .map(({ holder, y }) => ({ holder, stage: Math.max(y, this.stage[holder]) })).sort((a, b) => a.stage - b.stage);
            for (const { holder, stage } of waiting) {
                const powered = power.blockPoweredFrom(holder);
                if (powered === Infinity || powered <= lastOfStage[stage])
                    continue;
                const path = power.pathTo(holder);
                // Containers are only filled when the redstone works, and levers only go on then. A clock isn't built early either: it never stops.
                if (fillStepOf.has(path.at(-1)) || /^(lever|powered_repeater)$/.test(this.structure.blockAt(path.at(-1)).id))
                    continue;
                const { parts, inAir } = this.withWhatHoldsThem(path, stage);
                if (parts.size > MOST_AHEAD)
                    continue;
                inAir.forEach((cell) => this.aheadInAir.add(cell));
                for (const cell of parts) {
                    if ((this.ahead.get(cell) ?? Infinity) > stage) {
                        this.ahead.set(cell, stage);
                        isNew = true;
                    }
                }
            }
            return isNew;
        }

        // Adds the blocks that hold these parts, and what links those to the part of the build that is already there.
        withWhatHoldsThem(path, stage) {
            const isThere = (cell) => cell < 0 || this.stage[cell] >= 0 && this.stage[cell] <= stage || (this.ahead.get(cell) ?? Infinity) <= stage;
            const parts = new Set(path.filter((cell) => !isThere(cell)));
            const placed = new Set();
            const inAir = [];
            const sidesOf = (cell) => [0, 1, 2, 3, 4, 5].map((side) => this.beside(cell, side));
            const holdersOf = (cell) => this.supports[this.structure.cells[cell]].map((side) => this.beside(cell, side));
            const isReady = (cell) => isThere(cell) || placed.has(cell);
            const canPlace = (cell) => {
                const holders = holdersOf(cell);
                return (holders.length === 0 || holders.some(isReady)) && (!this.isSolid(cell) || sidesOf(cell).some((next) => next >= 0 && isReady(next) && this.isAnchor(next)));
            };
            while (placed.size < parts.size && parts.size <= MOST_AHEAD) {
                for (const cell of parts)
                    App.blocksBetweenDust(this.structure, cell).filter((next) => !isThere(next)).forEach((next) => parts.add(next));
                const left = [...parts].filter((cell) => !placed.has(cell));
                const ready = left.filter(canPlace);
                if (ready.length) {
                    ready.forEach((cell) => placed.add(cell));
                    continue;
                }
                const missing = left.flatMap((cell) => (holdersOf(cell).some((next) => isReady(next) || parts.has(next)) ? [] : holdersOf(cell).filter((next) => this.role(next) !== "none").slice(0, 1)));
                if (missing.length) {
                    missing.forEach((cell) => parts.add(cell));
                    continue;
                }
                // Something here has to be linked, or has to start in the air.
                const start = left.find((cell) => this.isSolid(cell)) ?? left[0];
                const link = this.isSolid(start) ? this.linkToBuild(start, (next) => isReady(next) && this.isAnchor(next), (next) => !holdersOf(next).includes(start)) : undefined;
                if (link?.some((cell) => !parts.has(cell)))
                    link.forEach((cell) => parts.add(cell));
                else {
                    inAir.push(start);
                    placed.add(start);
                }
            }
            return { parts, inAir };
        }

        // The shortest row of parts from the finished build between this one and something it can be placed against.
        linkToBuild(start, isGoal, isAllowed) {
            const cameFrom = new Map([[start, undefined]]);
            let edge = [start];
            for (let length = 0; length < LONGEST_LINK && edge.length; length++) {
                const next = [];
                for (const cell of edge) {
                    for (let side = 0; side < 6; side++) {
                        const other = this.beside(cell, side);
                        if (other < 0 || cameFrom.has(other))
                            continue;
                        if (isGoal(other)) {
                            const link = [];
                            for (let step = cell; step !== start; step = cameFrom.get(step))
                                link.push(step);
                            return link;
                        }
                        if (!this.isAnchor(other) || this.firstOf.has(other) || this.secondOf.has(other) || this.lateParts.has(other) || App.isOffDust(this.structure.blockAt(other)) || !isAllowed(other))
                            continue;
                        cameFrom.set(other, cell);
                        next.push(other);
                    }
                }
                edge = next;
            }
            return undefined;
        }

        // Puts in each torch that is off in the finished build, at the end of the first layer where its power is there.
        // The parts that waited for it come right after.
        async addLateParts(steps) {
            const { structure } = this;
            if (this.offTorches.length === 0)
                return steps;
            // After which steps torches can go in: when a layer is done, when the levers are on, and at the very end.
            const { stepOf, leverStepOf, lastOfStage, power } = this.findPower(steps);
            const moments = [...new Set([...lastOfStage, ...leverStepOf.values(), steps.length])].sort((a, b) => a - b);

            const place = (cell, kind, after) => {
                const holder = this.holderOf(cell);
                const earliest = lastOfStage[Math.max(this.layerOf(cell), holder < 0 ? 0 : this.stage[holder])];
                return { cell, kind, earliest, wanted: after <= earliest ? earliest : moments.find((moment) => moment >= after) ?? steps.length };
            };
            const darkFrom = new Map();
            const places = this.offTorches.map((cell) => {
                const powered = power.blockPoweredFrom(this.holderOf(cell));
                const torch = { ...place(cell, "torches", powered), powered };
                darkFrom.set(cell, torch.wanted);
                return torch;
            });
            for (const [cell, torches] of this.torchesBeside)
                places.push(place(cell, "attached", Math.max(...torches.map((torch) => darkFrom.get(torch)))));
            // A part that is on in the end, but has no power yet when the torch next to it goes in, would react to the blink too.
            const moved = new Set();
            for (const torch of this.darkTorches) {
                const moment = darkFrom.get(torch);
                for (const cell of App.partsBesideTorch(structure, torch, true)) {
                    if (!this.ahead.has(cell) && stepOf[cell] <= moment && (power.onFrom.get(cell) ?? Infinity) > moment && !moved.has(cell)) {
                        moved.add(cell);
                        places.push({ ...place(cell, "attached", moment), earliest: moment, wanted: moment });
                    }
                }
            }
            if (moved.size)
                steps = steps.map((step) => (["block", "machine", "attached"].includes(step.kind) ? { ...step, cells: step.cells.filter((cell) => !moved.has(cell)) } : step));
            const covered = await this.findCovered(places.filter(({ wanted, earliest }) => wanted > earliest), stepOf, steps.length);
            const groups = new Map(moments.map((moment) => [moment, new Map()]));
            for (const { cell, kind, earliest, powered, wanted } of places) {
                const y = this.layerOf(cell);
                // What gets covered can't wait.
                const isCovered = covered.has(cell);
                const waitsFor = kind === "attached" ? "torches" : powered === Infinity ? "unknown" : isCovered ? "later" : "ready";
                const group = groups.get(isCovered ? earliest : wanted);
                const key = `${y} ${waitsFor} ${isCovered}`;
                if (!group.has(key))
                    group.set(key, { kind, y, cells: [], waitsFor, isCovered, isLate: true });
                group.get(key).cells.push(cell);
            }
            const inOrder = (number) => [...groups.get(number)?.values() ?? []].sort((a, b) => (a.kind === "torches" ? 0 : 1) - (b.kind === "torches" ? 0 : 1) || a.y - b.y);
            return inOrder(0).concat(steps.flatMap((step) => [step, ...inOrder(step.number)])).filter(({ kind, cells, things }) => things || kind === "fill" || cells.length > 0);
        }

        // The places nobody can get to any more by the step they want to wait for.
        async findCovered(places, stepOf, lastStep) {
            const covered = new Set();
            const targets = places.map(({ cell, wanted }) => ({ cells: [cell], sides: this.supports[this.structure.cells[cell]], from: wanted, onStuck: () => covered.add(cell) }));
            await this.access.findLastChances(targets, stepOf, lastStep);
            return covered;
        }

        leversToSwitch() {
            const cells = [];
            for (let cell = 0; cell < this.structure.volume; cell++) {
                const block = this.structure.blockAt(cell);
                if (block?.id === "lever" && block.states.open_bit)
                    cells.push(cell);
            }
            return cells;
        }

        leverSteps(cells) {
            const sorted = [...cells].sort((a, b) => this.layerOf(a) - this.layerOf(b));
            return sorted.length ? [{ kind: "levers", y: this.layerOf(sorted[0]), cells: sorted }] : [];
        }

        fillSteps(containers) {
            const byLayer = new Map();
            for (const container of containers) {
                const y = container.position[1];
                byLayer.set(y, [...(byLayer.get(y) ?? []), container]);
            }
            return [...byLayer].sort(([a], [b]) => a - b).flatMap(([y, list]) => {
                const parts = [];
                for (let i = 0; i < list.length; i += FILLS_PER_STEP)
                    parts.push({ kind: "fill", y, containers: list.slice(i, i + FILLS_PER_STEP), cells: list.slice(i, i + FILLS_PER_STEP).flatMap(({ cells }) => cells) });
                return parts;
            });
        }
    }

    // When each block goes in, as a step number. The pictures use this to show the build up to a step.
    function stepOfEachCell(structure, steps, strayFlow) {
        const stepOf = new Int32Array(structure.volume).fill(-1);
        const waterStepOf = new Int32Array(structure.volume).fill(-1);
        for (const { kind, cells, flow = [], number } of steps) {
            for (const cell of cells.concat(flow)) {
                if (kind === "water" && !App.isLiquid(structure.blockAt(cell)?.id ?? ""))
                    waterStepOf[cell] = number;
                else if (kind !== "fill" && kind !== "levers")
                    stepOf[cell] = number;
            }
        }
        for (const cell of strayFlow)
            (App.isLiquid(structure.blockAt(cell).id) ? stepOf : waterStepOf)[cell] = steps.length;
        return { stepOf, waterStepOf };
    }

    async function makePlan(structure, containers) {
        const planner = new Planner(structure, containers);
        const steps = await planner.make();
        const times = stepOfEachCell(structure, steps, planner.strayFlow);
        // Late parts join the order at the end, but a block can still be placed against them.
        for (const cell of planner.needsTemporary) {
            const isBesideLatePart = App.OFFSETS.some((_, side) => {
                const next = structure.beside(cell, side);
                return planner.lateParts.has(next) && times.stepOf[next] < times.stepOf[cell];
            });
            if (isBesideLatePart)
                planner.needsTemporary.delete(cell);
        }
        const { power } = planner.findPower(steps);
        const glowsFrom = power.glowTimes(steps.length);
        const pushesFrom = App.extendPistons(structure, times.stepOf, power, steps.length);
        const pulsesFrom = App.findPulses(structure, power, steps.length);
        for (const step of steps)
            step.isClock = step.kind === "torches" && step.cells.every((cell) => pulsesFrom.has(cell));
        // glowsFrom: when each part gets the look it has in the finished build, so pistons and the parts of clocks are in there too.
        return { steps, planner, ...times, glowsFrom: new Map([...glowsFrom, ...pushesFrom, ...pulsesFrom]), pushesFrom, pulsesFrom };
    }

    Object.assign(App, { makePlan, Breather });
})();
