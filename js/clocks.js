// Finds the redstone that keeps going on and off: clocks, and everything they power.
//
// It runs the redstone of the finished build for a while, one redstone tick at a time, from the moment the file was saved.
// What still switches at the end, over and over in the same way, belongs to a clock. Items and blocks don't move here, so clocks
// made with hoppers or with pistons that push things around aren't found. Those parts stay the way they were saved.
(function () {
    const App = globalThis.App ??= {};
    const DOWN = 0, UP = 1;
    const FLAT_SIDES = [2, 3, 4, 5];
    const ALL_SIDES = [0, 1, 2, 3, 4, 5];
    const FULL = 15;
    // Ticks to let everything settle, and then the ticks to look at. A clock has to come around twice in those.
    const SETTLING = 120, WATCHED = 240;
    // A lamp goes on at once, but on Bedrock it stays lit this many ticks after its power is gone. So it doesn't notice a fast clock.
    const LAMP_DELAY = 3;
    const RAIL_REACH = 8;
    // Dust that never goes out still counts when its power goes up and down by this much. You can see that.
    const VISIBLE_CHANGE = 4;

    const TORCH = /^(unlit_)?redstone_torch$/;
    const REPEATER = /^(un)?powered_repeater$/;
    const COMPARATOR = /^(un)?powered_comparator$/;
    const LAMP = /^(lit_)?redstone_lamp$/;
    const RAIL = /^(golden|activator)_rail$/;

    const sideNamed = (name) => App.SIDES.indexOf(name);

    function kindOf({ id }) {
        return id === "redstone_wire" ? "dust" : TORCH.test(id) ? "torch" : REPEATER.test(id) ? "repeater" : COMPARATOR.test(id) ? "comparator"
            : id === "observer" ? "observer" : LAMP.test(id) ? "lamp" : RAIL.test(id) ? "rail" : App.isPiston({ id }) ? "piston"
                : id === "redstone_block" || id === "lever" ? "source" : undefined;
    }

    class RedstoneRun {
        // isThere and isFilled: whether the block in this spot is built, and has its items in it.
        constructor(structure, isThere = () => true, isFilled = isThere) {
            Object.assign(this, { structure, isFilled });
            this.parts = new Map();
            for (let cell = 0; cell < structure.volume; cell++) {
                const block = structure.blockAt(cell);
                const kind = block && isThere(cell) && kindOf(block);
                if (kind)
                    this.parts.set(cell, this.partOf(cell, block, kind));
            }
            const all = [...this.parts.values()];
            const those = (...kinds) => all.filter(({ kind }) => kinds.includes(kind));
            this.dust = those("dust");
            this.movers = those("torch", "repeater", "comparator", "observer");
            this.ends = those("lamp", "rail", "piston");
            this.solid = new Map();
            for (const dust of this.dust)
                dust.next = this.dustBeside(dust);
            for (const rail of those("rail"))
                rail.along = this.railsAlong(rail);
            this.time = 0;
            this.startPairs();
            this.look();
            for (const comparator of those("comparator"))
                comparator.stored = this.storedBehind(comparator);
        }

        partOf(cell, block, kind) {
            const { structure } = this;
            const { id, states } = block;
            const part = { cell, block, kind, out: 0, isOn: false };
            const watch = (side) => structure.beside(cell, side);
            if (kind === "torch")
                Object.assign(part, { held: App.supportSides(block)[0], out: id === "redstone_torch" ? FULL : 0 });
            else if (kind === "source")
                Object.assign(part, { held: id === "lever" ? App.supportSides(block)[0] : undefined, out: id === "lever" && !states.open_bit ? 0 : FULL });
            else if (kind === "repeater" || kind === "comparator") {
                const back = sideNamed(states["minecraft:cardinal_direction"]);
                const isOn = id.startsWith("powered") || Boolean(states.output_lit_bit);
                Object.assign(part, { back, front: back ^ 1, sides: FLAT_SIDES.filter((side) => side >> 1 !== back >> 1), out: isOn ? FULL : 0 });
                if (kind === "repeater")
                    part.delay = (states.repeater_delay ?? 0) + 1;
                else
                    Object.assign(part, { subtracts: Boolean(states.output_subtract_bit), out: isOn ? structure.data.get(cell)?.OutputSignal ?? FULL : 0 });
            } else if (kind === "observer") {
                const face = sideNamed(states["minecraft:facing_direction"]);
                Object.assign(part, { front: face ^ 1, watched: watch(face), out: states.powered_bit ? FULL : 0 });
            } else if (kind === "lamp")
                part.isOn = id === "lit_redstone_lamp";
            else if (kind === "rail")
                part.isOn = Boolean(states.rail_data_bit);
            else if (kind === "piston")
                part.push = App.pushSide(block);
            part.isOn ||= part.out > 0;
            return part;
        }

        isSolid(cell) {
            if (!this.solid.has(cell))
                this.solid.set(cell, cell >= 0 && App.isConductive(this.structure.blockAt(cell)));
            return this.solid.get(cell);
        }

        // The dust that this dust hands its power to, also one layer up or down.
        dustBeside({ cell }) {
            const { structure } = this;
            const canClimb = !this.isSolid(structure.beside(cell, UP));
            return FLAT_SIDES.flatMap((side) => {
                const next = structure.beside(cell, side);
                return next < 0 ? [] : [next, canClimb ? structure.beside(next, UP) : -1, this.isSolid(next) ? -1 : structure.beside(next, DOWN)];
            }).map((next) => this.parts.get(next)).filter((next) => next?.kind === "dust");
        }

        railsAlong(rail) {
            const { structure } = this;
            const seen = new Set([rail]);
            let edge = [rail];
            for (let length = 0; length < RAIL_REACH; length++) {
                edge = edge.flatMap(({ cell }) => FLAT_SIDES.flatMap((side) => {
                    const next = structure.beside(cell, side);
                    return next < 0 ? [] : [next, structure.beside(next, UP), structure.beside(next, DOWN)];
                })).map((cell) => this.parts.get(cell)).filter((next) => next?.block.id === rail.block.id && !seen.has(next) && seen.add(next));
            }
            return [...seen];
        }

        // Two observers that look at each other never stop, but the file can be saved right between two flashes.
        startPairs() {
            for (const part of this.movers) {
                const other = part.kind === "observer" ? this.parts.get(part.watched) : undefined;
                if (other?.kind === "observer" && other.watched === part.cell && !part.out && !other.out)
                    Object.assign(part, { out: FULL, isOn: true });
            }
        }

        // What a comparator reads from the container behind it. The file only says what comes out in front.
        // With a container to read, it doesn't look at the power of the block behind it.
        storedBehind(part) {
            const { structure } = this;
            const near = structure.beside(part.cell, part.back);
            const isContainer = (cell) => Boolean(structure.data.get(cell)?.Items) && this.isFilled(cell);
            part.readsContainer = isContainer(near) || this.isSolid(near) && isContainer(structure.beside(near, part.back));
            const isRead = (cell) => cell >= 0 && (structure.data.has(cell) || App.READABLE.test(structure.blockAt(cell)?.id ?? "")) && !this.parts.has(cell) && this.isFilled(cell);
            if (!isRead(near) && !(this.isSolid(near) && isRead(structure.beside(near, part.back))) || !part.out)
                return 0;
            return part.subtracts ? Math.min(FULL, part.out + this.sideSignal(part)) : part.out;
        }

        // The power a spot gives to the spot beside it. side: the way the power goes.
        signalFrom(cell, side, forDust = false) {
            const part = this.parts.get(cell);
            if (part) {
                const { kind, out, front, held, block } = part;
                if (kind === "torch" || kind === "source")
                    return side === held ? 0 : out;
                if (front !== undefined)
                    return side === front ? out : 0;
                if (kind === "dust")
                    return forDust || side === UP ? 0 : side === DOWN || this.leadsTo(block, side) ? out : 0;
            }
            if (!this.isSolid(cell))
                return 0;
            return forDust ? this.strongPower(cell) : Math.max(this.strongPower(cell), this.weakPower(cell));
        }

        leadsTo = (block, side) => (block.states[`redstone_${App.SIDES[side]}`] ?? "none") !== "none";

        strongPower(cell) {
            if (!this.strong.has(cell)) {
                const { structure } = this;
                this.strong.set(cell, Math.max(...ALL_SIDES.map((side) => {
                    const part = this.parts.get(structure.beside(cell, side));
                    if (!part)
                        return 0;
                    const isGiving = part.front !== undefined ? part.front === (side ^ 1) : part.kind === "torch" ? side === DOWN && part.held !== UP : part.block.id === "lever" && part.held === (side ^ 1);
                    return isGiving ? part.out : 0;
                })));
            }
            return this.strong.get(cell);
        }

        // Dust powers the block under it and the blocks it leads to. That's too weak for other dust.
        weakPower(cell) {
            if (!this.weak.has(cell)) {
                this.weak.set(cell, Math.max(...ALL_SIDES.map((side) => {
                    const part = side === DOWN ? undefined : this.parts.get(this.structure.beside(cell, side));
                    return part?.kind === "dust" && (side === UP || this.leadsTo(part.block, side ^ 1)) ? part.out : 0;
                })));
            }
            return this.weak.get(cell);
        }

        // The power that comes in from one side.
        signalAt(cell, side, forDust) {
            const from = this.structure.beside(cell, side);
            return from < 0 ? 0 : this.signalFrom(from, side ^ 1, forDust);
        }

        // Repeaters and comparators take the power of any dust behind or beside them.
        signalInto(cell, side) {
            const part = this.parts.get(this.structure.beside(cell, side));
            return part?.kind === "dust" ? part.out : this.signalAt(cell, side);
        }

        sideSignal({ cell, sides }) {
            return Math.max(...sides.map((side) => (this.parts.has(this.structure.beside(cell, side)) ? this.signalInto(cell, side) : 0)));
        }

        // Spreads the power of this tick, and works out what lamps, rails and pistons do with it.
        look() {
            this.strong = new Map();
            this.weak = new Map();
            const byStrength = Array.from({ length: FULL + 1 }, () => []);
            for (const dust of this.dust) {
                dust.out = Math.max(...ALL_SIDES.map((side) => this.signalAt(dust.cell, side, true)));
                byStrength[dust.out].push(dust);
            }
            for (let strength = FULL; strength > 1; strength--) {
                for (const dust of byStrength[strength]) {
                    if (dust.out !== strength)
                        continue;
                    for (const next of dust.next.filter(({ out }) => out < strength - 1)) {
                        next.out = strength - 1;
                        byStrength[next.out].push(next);
                    }
                }
            }
            for (const dust of this.dust)
                dust.isOn = dust.out > 0;
            for (const part of this.ends)
                part.hasPower = ALL_SIDES.some((side) => side !== part.push && this.signalAt(part.cell, side) > 0);
            for (const part of this.ends) {
                const hasPower = part.along ? part.along.some((rail) => rail.hasPower) : part.hasPower;
                if (hasPower)
                    part.lastPower = this.time;
                part.isOn = hasPower || part.kind === "lamp" && this.time - (part.lastPower ?? -LAMP_DELAY) < LAMP_DELAY;
            }
        }

        // What a part gives in the next tick.
        nextOut(part) {
            const { cell, kind, out } = part;
            if (kind === "torch") {
                const on = this.structure.beside(cell, part.held);
                const support = this.parts.get(on);
                return support?.block.id === "redstone_block" || support?.kind === "piston" && support.hasPower || this.isSolid(on) && this.signalFrom(on, part.held ^ 1) > 0 ? 0 : FULL;
            }
            if (kind === "observer") {
                const seen = this.parts.get(part.watched);
                const now = seen && (seen.kind === "dust" ? seen.out : seen.isOn);
                const isChanged = part.seen !== undefined && now !== part.seen;
                part.seen = now;
                // It flashes for one tick, and misses what changes during that.
                return isChanged && out === 0 ? FULL : 0;
            }
            const rear = this.signalInto(cell, part.back);
            if (kind === "comparator") {
                const beside = this.sideSignal(part);
                const behind = part.readsContainer ? part.stored : Math.max(rear, part.stored);
                return part.subtracts ? Math.max(0, behind - beside) : behind >= beside ? behind : 0;
            }
            // A repeater with power from a repeater or comparator beside it is locked.
            const isLocked = part.sides.some((side) => {
                const other = this.parts.get(this.structure.beside(cell, side));
                return other?.out > 0 && other.front === (side ^ 1) && (other.kind === "repeater" || other.kind === "comparator");
            });
            if (isLocked)
                return out;
            // It makes short flashes as long as its delay, and doesn't notice when its power is gone for a shorter time than that.
            const now = this.time + 1;
            if (out > 0) {
                part.darkFor = rear > 0 ? 0 : (part.darkFor ?? 0) + 1;
                return part.darkFor >= part.delay && now - (part.onSince ?? -FULL) >= part.delay ? 0 : out;
            }
            if (rear > 0)
                part.switchesAt ??= this.time + part.delay;
            if (part.switchesAt !== now)
                return 0;
            Object.assign(part, { switchesAt: undefined, darkFor: 0, onSince: now });
            return FULL;
        }

        // Goes one tick further. Says whether anything changed or still will.
        tick() {
            const next = this.movers.map((part) => this.nextOut(part));
            let isBusy = false;
            this.movers.forEach((part, i) => {
                isBusy ||= next[i] !== part.out || part.switchesAt !== undefined || part.darkFor > 0 && next[i] > 0;
                part.out = next[i];
                part.isOn = part.out > 0;
            });
            this.time++;
            this.look();
            return isBusy;
        }
    }

    // The shortest stretch of ticks that keeps coming back, as one letter per tick, or undefined.
    function rhythmOf(ticks) {
        for (let length = 2; length <= ticks.length / 2; length++) {
            if (ticks.startsWith(ticks.slice(length)))
                return ticks.slice(0, length);
        }
        return undefined;
    }

    // Every part that keeps going on and off, by cell, as { kind, ticks, high, low }. ticks: "1" for on and "0" for off, for every redstone tick
    // until it starts again. high and low: the most and the least power it has. Dust behind a comparator can go from bright to dim.
    function findRhythms(structure, isThere, isFilled) {
        const run = new RedstoneRun(structure, isThere, isFilled);
        const rhythms = new Map();
        if (run.movers.length === 0)
            return rhythms;
        // Observers need one tick to see what's there.
        let quiet = 0;
        for (let time = 0; time < SETTLING; time++) {
            quiet = run.tick() ? 0 : quiet + 1;
            if (quiet > LAMP_DELAY + 1)
                return rhythms;
        }
        // Pistons would take the blocks they push with them, so those stay still in the pictures.
        const parts = [...run.parts.values()].filter(({ kind }) => kind !== "source" && kind !== "piston");
        const seen = parts.map(() => []);
        for (let time = 0; time < WATCHED; time++) {
            run.tick();
            parts.forEach((part, i) => seen[i].push(part.kind === "dust" ? part.out : Number(part.isOn)));
        }
        parts.forEach(({ cell, kind }, i) => {
            const high = Math.max(...seen[i]), low = Math.min(...seen[i]);
            if (high === low || low > 0 && high - low < VISIBLE_CHANGE)
                return;
            const ticks = rhythmOf(seen[i].map((power) => Number(power > (high + low) / 2)).join(""));
            if (ticks)
                rhythms.set(cell, { kind, ticks, high, low });
        });
        return rhythms;
    }

    // The same block with and without its light.
    function bothLooks({ kind, high, low }, { id, states }) {
        if (kind === "torch")
            return [{ id: "redstone_torch", states }, { id: "unlit_redstone_torch", states }];
        if (kind === "dust")
            return [high, low].map((power) => ({ id, states: { ...states, redstone_signal: power } }));
        const lit = kind === "observer" ? { id, states: { ...states, powered_bit: 1 } }
            : kind === "rail" ? { id, states: { ...states, rail_data_bit: 1 } }
                : kind === "lamp" ? { id: "lit_redstone_lamp", states }
                    : { id: id.replace(/^(un)?powered_/, "powered_"), states: kind === "comparator" ? { ...states, output_lit_bit: 1 } : states };
        return [lit, App.withoutPower(lit)];
    }

    // The structure with other blocks in some spots.
    function withBlocks(structure, blocks) {
        structure.palette.push(...blocks.values());
        return Object.assign(Object.create(structure), { blockAt: (cell) => blocks.get(cell) ?? structure.blockAt(cell) });
    }

    // Finds what goes on and off in the finished build, and from which step on. That goes into structure.pulses for the pictures:
    // lit and dark are the structure with all of those parts on and off, and groups has the cells that go on and off together, by their ticks.
    // Gives the times back like glowTimes in power.js. A torch does the opposite of the others: it's lit until then.
    function findPulses(structure, { stepOf, fillStepOf, leverStepOf }, lastStep) {
        const known = new Map();
        const rhythmsAt = (step) => {
            const isBefore = (when) => when >= 0 && when <= step;
            if (!known.has(step))
                known.set(step, findRhythms(structure, (cell) => isBefore(leverStepOf.get(cell) ?? stepOf[cell]), (cell) => isBefore(fillStepOf.get(cell) ?? stepOf[cell])));
            return known.get(step);
        };
        const times = new Map();
        const lit = new Map(), dark = new Map(), groups = new Map();
        for (const [cell, rhythm] of rhythmsAt(lastStep)) {
            let from = stepOf[cell];
            for (let to = lastStep; from < to;) {
                const middle = from + to >> 1;
                if (rhythmsAt(middle).has(cell))
                    to = middle;
                else
                    from = middle + 1;
            }
            times.set(cell, { from, isKnown: true });
            const [on, off] = bothLooks(rhythm, structure.blockAt(cell));
            lit.set(cell, on);
            dark.set(cell, off);
            groups.set(rhythm.ticks, (groups.get(rhythm.ticks) ?? []).concat(cell));
        }
        if (times.size > 0)
            structure.pulses = { cells: times, groups, lit: withBlocks(structure, lit), dark: withBlocks(structure, dark) };
        return times;
    }

    Object.assign(App, { RedstoneRun, findRhythms, findPulses });
})();
