// Makes sure you can get to everything a step asks for, without breaking what's already there.
//
// Filling, levers, animals and things like minecarts come last, when the redstone works. What is closed in by then happens earlier:
// at the last moment you can still get to it. Where a block goes on too soon and shuts off the spot of a later one, that
// block waits instead. If nothing helps, the step says which block to break.
(function () {
    const App = globalThis.App ??= {};
    const DOWN = 0, UP = 1;
    const ALL_SIDES = [0, 1, 2, 3, 4, 5];
    const FINISHING = ["things", "levers", "fill", "mobs"];
    const ROUNDS = 4;

    function groupBy(list, keyOf) {
        const groups = new Map();
        for (const each of list) {
            const key = keyOf(each);
            groups.has(key) ? groups.get(key).push(each) : groups.set(key, [each]);
        }
        return groups;
    }

    const renumber = (steps) => steps.map((step, i) => ({ ...step, number: i + 1 }));

    class Access {
        constructor(planner) {
            Object.assign(this, { planner, structure: planner.structure });
        }

        blocks(cell) {
            return this.planner.isSolid(cell) || App.isLava(this.structure.blockAt(cell)?.id ?? "");
        }

        // Finds after which step you can get to each target for the last time, as target.last. -1 means never.
        // Going back through the steps only makes room, so the first moment that works is the last one in the guide.
        // A target has { cells, sides, from }: any of the cells will do, and later than from doesn't matter. With onStuck it
        // only matters whether you can get there at from.
        async findLastChances(targets, stepOf, count) {
            const { structure, planner } = this;
            const byStep = Array.from({ length: count + 1 }, () => []);
            for (let cell = 0; cell < structure.volume; cell++) {
                if (stepOf[cell] > 0 && this.blocks(cell))
                    byStep[stepOf[cell]].push(cell);
            }
            const startingAt = groupBy(targets, ({ from }) => from);
            const reach = new App.Reach(structure, (cell) => stepOf[cell] > 0, (cell) => this.blocks(cell));
            let waiting = [];
            let room = [];
            for (let number = count; number >= 0; number--) {
                const isNear = (target) => target.cells.some((cell) => reach.isNear(cell, room));
                const canReach = ({ cells, sides, isShut }) => cells.some((cell) => reach.canClick(cell, sides)) && !isShut?.(number);
                const still = [];
                for (const target of waiting) {
                    if (isNear(target) && canReach(target))
                        target.last = number;
                    else
                        still.push(target);
                }
                for (const target of startingAt.get(number) ?? []) {
                    target.last = canReach(target) ? number : -1;
                    if (target.last < 0)
                        target.onStuck ? target.onStuck(reach) : still.push(target);
                    await planner.breather.rest();
                }
                waiting = still;
                room = reach.takeAway(byStep[number]);
                await planner.breather.rest();
            }
            return targets;
        }

        finishingTargets(steps, stepOf) {
            const { structure, planner } = this;
            const from = steps.length;
            const cellAt = (position) => structure.index(...position);
            const thingsStep = steps.find(({ kind }) => kind === "things")?.number ?? 0;
            const thing = (each, kind) => {
                const cell = cellAt(each.position.map(Math.floor));
                const held = cell < 0 ? [] : [cell, planner.beside(cell, DOWN)].filter((next) => next >= 0).map((next) => stepOf[next]);
                return { kind, what: each, cells: [cell], sides: ALL_SIDES, from, earliest: Math.max(0, ...held) };
            };
            const container = (each) => {
                const isThing = each.cells.length === 0;
                const cells = isThing ? [cellAt(each.position)] : each.cells;
                const isShut = (number) => each.cells.some((cell) => planner.isBlockedFromOpening(cell, each.id, (above) => stepOf[above] <= number));
                return { kind: "fill", what: each, cells, isShut, from, isThing, earliest: isThing ? thingsStep : Math.max(...cells.map((cell) => stepOf[cell])) };
            };
            return steps.flatMap(({ kind, cells, things, containers }) => {
                if (things)
                    return things.map((each) => thing(each, kind));
                if (kind === "levers")
                    return cells.map((cell) => ({ kind, what: cell, cells: [cell], from, earliest: stepOf[cell] }));
                return kind === "fill" ? containers.map(container) : [];
            }).map((target) => ({ ...target, cells: target.cells.filter((cell) => cell >= 0) })).filter(({ cells }) => cells.length);
        }

        // Moves the finishing touches you can't get to at the end to an earlier moment.
        async moveFinishing(steps) {
            const { planner } = this;
            const { stepOf } = planner.timesOf(steps);
            const targets = await this.findLastChances(this.finishingTargets(steps, stepOf), stepOf, steps.length);
            const ends = [...planner.lastStepOfEachStage(steps)];
            const moved = new Map();
            const early = new Map();
            const put = (target, moment) => {
                early.set(target.what, moment);
                if (!moved.has(moment))
                    moved.set(moment, []);
                moved.get(moment).push(target);
            };
            const cartOf = new Map(targets.filter(({ kind }) => kind === "things").map(({ what }) => [what.entity, what]));
            for (const target of targets.filter(({ last }) => last < steps.length)) {
                // What sits in a minecart can only go in when the minecart is there.
                if (target.isThing)
                    target.earliest = early.get(cartOf.get(target.what.entity)) ?? target.earliest;
                // Preferably when a whole layer is done.
                const end = Math.max(...ends.filter((number) => number <= target.last));
                target.isClosed = target.last < target.earliest;
                put(target, target.isClosed ? target.earliest : end >= target.earliest ? end : target.last);
            }
            if (moved.size === 0)
                return steps;
            const isLeft = (what) => !early.has(what);
            const left = (step) => ({
                ...step, ...step.things && { things: step.things.filter(isLeft) }, ...step.kind === "levers" && { cells: step.cells.filter(isLeft) },
                ...step.kind === "fill" && { containers: step.containers.filter(isLeft), cells: step.containers.filter(isLeft).flatMap(({ cells }) => cells) }
            });
            const isWanted = ({ kind, things, cells, containers }) => (things ?? (kind === "fill" ? containers : cells)).length > 0;
            return renumber(steps.flatMap((step) => [left(step), ...this.earlySteps(moved.get(step.number) ?? [], step.stage)]).filter(isWanted));
        }

        earlySteps(targets, stage) {
            const { planner } = this;
            const of = (wanted) => targets.filter(({ kind }) => kind === wanted).map(({ what }) => what);
            const closed = targets.filter(({ isClosed }) => isClosed);
            const withThings = (kind) => (of(kind).length ? [{ kind, y: null, cells: [], things: of(kind) }] : []);
            const containers = of("fill");
            containers.forEach((container) => { container.isCoveredLater = true; });
            const steps = [...withThings("things"), ...planner.leverSteps(of("levers")), ...planner.fillSteps(containers), ...withThings("mobs")];
            return steps.map((step) => ({
                ...step, stage, isEarly: true,
                closed: closed.filter(({ kind, what }) => kind === step.kind && (step.things ?? step.containers ?? step.cells).includes(what)).map(({ cells: [cell] }) => ({ cell }))
            }));
        }

        // The sides you have to click to place a block, seen from its own spot.
        sidesToClick(cell, number, stepOf) {
            const { planner } = this;
            const supports = planner.supports[this.structure.cells[cell]];
            if (planner.needsTemporary.has(cell) || planner.onWater.has(cell))
                return ALL_SIDES;
            if (supports.length > 0 && !planner.isLoose.has(cell))
                return supports;
            const sides = ALL_SIDES.filter((side) => {
                const next = planner.beside(cell, side);
                return next < 0 ? side === DOWN : stepOf[next] > 0 && stepOf[next] <= number && planner.isAnchor(next);
            });
            return sides.length ? sides : ALL_SIDES;
        }

        // Finds what you can't place any more when its step comes, and lets the blocks that shut it off wait until it's in.
        async openUp(steps) {
            const { planner, structure } = this;
            const before = this.torchesWithoutPower(steps);
            let closed = [];
            const cannotWait = new Set();
            for (let round = 0; round < ROUNDS; round++) {
                const times = planner.timesOf(steps);
                const { stepOf } = times;
                const lids = new Map();
                closed = [];
                const targets = steps.filter(({ kind }) => !FINISHING.includes(kind)).flatMap(({ kind, cells, number }) => cells.filter((cell) => !planner.firstOf.has(cell)).map((cell) => {
                    const isInside = (kind === "water" || kind === "lava") && !App.isLiquid(structure.blockAt(cell).id);
                    const sides = isInside ? undefined : this.sidesToClick(cell, number, stepOf);
                    const onStuck = (reach) => {
                        const openers = ALL_SIDES.map((side) => planner.beside(cell, side)).filter((next) => next >= 0 && this.blocks(next) && stepOf[next] > 0 && stepOf[next] < number && reach.wouldOpen(next, cell, sides));
                        openers.sort((a, b) => planner.layerOf(b) - planner.layerOf(a));
                        const lid = openers.find((next) => lids.get(next) >= number || !cannotWait.has(next) && this.canWait(next, number, times, lids));
                        if (lid === undefined)
                            closed.push({ cell, number, opener: openers[0] });
                        else
                            lids.set(lid, Math.max(number, lids.get(lid) ?? 0));
                    };
                    return { cells: [cell], sides, from: number - 1, onStuck };
                }));
                await this.findLastChances(targets, stepOf, steps.length);
                if (lids.size === 0)
                    break;
                const opened = this.withLids(steps, lids);
                // A block can also carry power, and then a torch would light up that has to stay dark.
                if (this.torchesWithoutPower(opened) > before) {
                    lids.forEach((_, lid) => cannotWait.add(lid));
                    continue;
                }
                steps = opened;
            }
            const byStep = groupBy(closed, ({ number }) => number);
            return steps.map((step) => (byStep.has(step.number) ? { ...step, closed: byStep.get(step.number) } : step));
        }

        withLids(steps, lids) {
            const { planner } = this;
            const closing = (step) => {
                const cells = [...lids].filter(([, number]) => number === step.number).map(([cell]) => cell);
                return [...groupBy(cells, (cell) => planner.layerOf(cell))].sort(([a], [b]) => a - b).map(([y, list]) => ({ kind: "close", y, cells: list, stage: step.stage, isFinish: step.isFinish }));
            };
            return renumber(steps.flatMap((step) => {
                const cells = FINISHING.includes(step.kind) ? step.cells : step.cells.filter((cell) => !lids.has(cell));
                return [...cells.length || FINISHING.includes(step.kind) ? [{ ...step, cells }] : [], ...closing(step)];
            }));
        }

        torchesWithoutPower(steps) {
            const { planner } = this;
            if (planner.offTorches.length === 0)
                return 0;
            const { power, stepOf } = planner.findPower(steps);
            return planner.offTorches.filter((torch) => power.blockPoweredFrom(planner.holderOf(torch)) >= stepOf[torch]).length;
        }

        // Whether everything else still works out when this block goes in right after a later step.
        canWait(lid, number, { stepOf, waterStepOf }, lids) {
            const { planner, structure } = this;
            if (planner.secondOf.has(lid) || planner.firstOf.has(lid) || structure.waterInside[lid] > 0 || planner.ahead.has(lid) || planner.containers.some(({ cells, isCoveredLater }) => isCoveredLater && cells.includes(lid)))
                return false;
            const timeOf = (cell) => (cell === lid ? number + 0.5 : lids.has(cell) ? lids.get(cell) + 0.5 : stepOf[cell]);
            const steps = new Set();
            for (const side of ALL_SIDES) {
                const next = planner.beside(lid, side);
                if (next < 0 || stepOf[next] <= 0)
                    continue;
                // Water runs out through a missing side or bottom.
                if (planner.hasLiquid(next) && side !== DOWN && Math.max(stepOf[next], waterStepOf[next]) <= number)
                    return false;
                if (timeOf(next) >= stepOf[lid] && timeOf(next) < number + 0.5)
                    steps.add(stepOf[next]);
            }
            const isPlacedAgainst = ALL_SIDES.some((side) => {
                const next = planner.beside(lid, side);
                return next >= 0 && stepOf[next] > 0 && timeOf(next) <= number && planner.isAnchor(next);
            });
            return isPlacedAgainst && planner.supports[structure.cells[lid]].every((side) => planner.beside(lid, side) < 0 || timeOf(planner.beside(lid, side)) <= number)
                && [...steps].every((step) => this.leftOver(step, stepOf, timeOf) <= this.leftOver(step, stepOf, (cell) => stepOf[cell]));
        }

        // How many blocks of a step have nothing to be placed against.
        leftOver(step, stepOf, timeOf) {
            const { planner, structure } = this;
            this.cellsOfStep ??= new WeakMap();
            if (!this.cellsOfStep.has(stepOf)) {
                const lists = new Map();
                stepOf.forEach((number, cell) => {
                    if (!lists.has(number))
                        lists.set(number, []);
                    lists.get(number).push(cell);
                });
                this.cellsOfStep.set(stepOf, lists);
            }
            const left = new Set(this.cellsOfStep.get(stepOf).get(step).filter((cell) => timeOf(cell) === step && !planner.firstOf.has(cell) && !["liquid", "waterPlant"].includes(planner.role(cell))));
            const isIn = (cell) => cell >= 0 && timeOf(cell) > 0 && timeOf(cell) <= step && !left.has(cell);
            const canPlace = (cell) => {
                const supports = planner.supports[structure.cells[cell]];
                const isLoose = planner.isLoose.has(cell);
                if (supports.length > 0 && !isLoose && !supports.some((side) => planner.beside(cell, side) < 0 || isIn(planner.beside(cell, side))))
                    return false;
                return planner.role(cell) === "attached" && supports.length > 0 || isLoose || planner.needsTemporary.has(cell) || planner.layerOf(cell) === 0
                    || ALL_SIDES.some((side) => isIn(planner.beside(cell, side)) && planner.isAnchor(planner.beside(cell, side)));
            };
            const queue = [...left];
            for (const cell of queue) {
                if (!left.has(cell) || !canPlace(cell))
                    continue;
                left.delete(cell);
                queue.push(...ALL_SIDES.map((side) => planner.beside(cell, side)).filter((next) => left.has(next)));
            }
            return left.size;
        }
    }

    Object.assign(App, { Access, renumber });
})();
