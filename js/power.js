// Works out from which step on each part of the redstone has the power it has in the finished build.
//
// A torch that is off in the finished build only goes dark when the block it sits on has power. Placed earlier, it glows
// and sets off what's next to it. A torch that isn't there yet does the same as a torch that is off: nothing. So the guide
// leaves those torches out until their power is there.
//
// A new torch still lights up for a moment before it goes dark. So the parts it would set off with that, and that are off
// in the finished build, wait until the torch is in. Parts that are off never give power to anything, so nothing misses them.
//
// Two observers that look at each other keep setting each other off: a clock that never stops. Its power goes on and off
// all the time. That's enough to light things up, but it only keeps a torch dark after a slow repeater has made it steady.
(function () {
    const App = globalThis.App ??= {};
    const DOWN = 0, UP = 1;
    const FLAT_SIDES = [2, 3, 4, 5];
    const ALL_SIDES = [0, 1, 2, 3, 4, 5];
    const FULL = 15;

    const REPEATER = /^(un)?powered_repeater$/;
    const COMPARATOR = /^(un)?powered_comparator$/;
    // Blocks a comparator can read without anything being put in them.
    const READABLE = /^(cauldron|composter|cake|respawn_anchor|end_portal_frame|bee_nest|beehive)$/;
    const PISTON = /^(sticky_)?piston$/;
    const LAMP = /^lit_redstone_lamp$/;
    const POWERED_RAIL = /^(golden|activator)_rail$/;
    const RAIL_REACH = 8;
    // The delay a repeater needs, as it is saved, so that it stays on between two pulses of a clock.
    const STEADY_DELAY = 1;
    // Full blocks that don't pass power on to what's next to them.
    const NOT_CONDUCTIVE = /^(redstone_block|observer|(sticky_)?piston|glowstone|sea_lantern|beacon|.*glass|.*leaves|leaves_flowered|.*copper_grate|(blue_|frosted_)?ice|tnt|.*shulker_box)$/;

    const isOffTorch = (block) => block?.id === "unlit_redstone_torch";
    const isDust = (block) => block?.id === "redstone_wire";
    const isOffDust = (block) => isDust(block) && !(block.states.redstone_signal > 0);
    const signalOf = (block) => block.states.redstone_signal ?? 0;
    // Repeaters and comparators are saved with the side their signal comes in.
    const inputSide = (block) => App.SIDES.indexOf(block.states["minecraft:cardinal_direction"]);

    function isOn(block) {
        if (isDust(block))
            return signalOf(block) > 0;
        return /^powered_(repeater|comparator)$/.test(block.id) || COMPARATOR.test(block.id) && Boolean(block.states.output_lit_bit);
    }

    // Parts that are saved glowing, and the same part without power.
    const glows = (block) => isOn(block) || LAMP.test(block.id) || /rail$/.test(block.id) && Boolean(block.states.rail_data_bit);

    function withoutPower({ id, states }) {
        if (PISTON.test(id))
            return { id, states: { ...states, is_out: undefined } };
        if (id === "redstone_wire")
            return { id, states: { ...states, redstone_signal: 0 } };
        if (/rail$/.test(id))
            return { id, states: { ...states, rail_data_bit: 0 } };
        if (COMPARATOR.test(id))
            return { id: "unpowered_comparator", states: { ...states, output_lit_bit: 0 } };
        if (id === "observer")
            return { id, states: { ...states, powered_bit: 0 } };
        // Power is what makes a torch go dark.
        if (id === "unlit_redstone_torch")
            return { id: "redstone_torch", states };
        return { id: LAMP.test(id) ? "redstone_lamp" : id.replace(/^powered_/, "unpowered_"), states };
    }

    function isConductive(block) {
        return block !== undefined && !App.isAir(block.id) && !App.isLiquid(block.id) && !NOT_CONDUCTIVE.test(block.id) && App.game.shapes.sidesOf(block).covered === 63;
    }

    // Everything a torch gives power to when it lights up here, as [cell, block, side the power goes].
    function reachOfTorch(structure, torch) {
        const found = [];
        const look = (from, except) => {
            for (const side of ALL_SIDES) {
                const cell = structure.beside(from, side);
                if (side !== except && cell >= 0 && structure.blockAt(cell))
                    found.push([cell, structure.blockAt(cell), side]);
            }
        };
        look(torch, App.supportSides(structure.blockAt(torch))[0]);
        const above = structure.beside(torch, UP);
        if (above >= 0 && isConductive(structure.blockAt(above)))
            look(above, DOWN);
        return found;
    }

    // The observers that look at each other, two by two.
    function observerClocks(structure) {
        const clocks = [];
        for (let cell = 0; cell < structure.volume; cell++) {
            const other = App.watchedSpot(structure, cell);
            if (other > cell && App.watchedSpot(structure, other) === cell)
                clocks.push([cell, other]);
        }
        return clocks;
    }

    // The dust, repeaters and comparators in its reach that are off in the finished build, or the ones that are on.
    function partsBesideTorch(structure, torch, wantsOn = false) {
        return reachOfTorch(structure, torch).filter(([, block, side]) => isOn(block) === wantsOn && (isDust(block) || (REPEATER.test(block.id) || COMPARATOR.test(block.id)) && inputSide(block) === (side ^ 1))).map(([cell]) => cell);
    }

    // The machines in its reach that do something you would have to undo.
    function machinesBesideTorch(structure, torch) {
        return reachOfTorch(structure, torch).filter(([, block]) => PISTON.test(block.id) || /^(tnt|dropper|dispenser|crafter|.*copper_bulb)$/.test(block.id)).map(([cell]) => cell);
    }

    // Solid blocks that keep this dust apart from dust one layer higher or lower. Without them the two connect.
    function blocksBetweenDust(structure, dust) {
        const at = (cell, side) => (cell < 0 ? -1 : structure.beside(cell, side));
        const isDustAt = (cell) => cell >= 0 && isDust(structure.blockAt(cell));
        const above = at(dust, UP);
        const found = FLAT_SIDES.map((side) => at(dust, side)).filter((next) => next >= 0 && isDustAt(at(next, DOWN)));
        if (above >= 0 && FLAT_SIDES.some((side) => isDustAt(at(at(dust, side), UP))))
            found.push(above);
        return isDustAt(dust) ? found.filter((cell) => isConductive(structure.blockAt(cell))) : [];
    }

    class PowerTimes {
        // stepOf: the step each block goes in. fillStepOf and leverStepOf: the step each container is filled in and each lever is switched on in, by cell.
        // steadyFrom: only for the power that stays on, see find. The slow repeaters behind a clock, with the step from which they are on.
        constructor(structure, { stepOf, fillStepOf, leverStepOf }, steadyFrom) {
            Object.assign(this, { structure, stepOf, fillStepOf, leverStepOf, steadyFrom });
            this.onFrom = new Map();
            this.weakFrom = new Map();
            this.strongFrom = new Map();
            // Who gave each part and each block its power first, as { cell, how }. how is "part", "weak" or "strong".
            this.givers = { part: new Map(), weak: new Map(), strong: new Map() };
            this.waiting = [];
        }

        // Finds all power, and once more without the flickering of clocks when there are any.
        find() {
            const clocks = observerClocks(this.structure).filter((pair) => pair.every((cell) => this.stepOf[cell] >= 0));
            this.spread(clocks);
            this.steady = this;
            if (clocks.length) {
                const slow = [...this.onFrom].filter(([cell]) => {
                    const { id, states } = this.structure.blockAt(cell);
                    return REPEATER.test(id) && states.repeater_delay >= STEADY_DELAY;
                });
                this.steady = new PowerTimes(this.structure, this, new Map(slow)).spread([]);
            }
            return this;
        }

        // Goes through the steps in order and lets the power spread through what's there.
        spread(clocks) {
            this.now = 0;
            this.startAtSources();
            for (const pair of clocks)
                this.at(Math.max(...pair.map((cell) => this.stepOf[cell])), () => pair.forEach((cell) => this.spreadFromObserver(cell)));
            this.steadyFrom?.forEach((step, cell) => this.at(step, () => this.turnOn(cell)));
            for (; this.now < this.waiting.length; this.now++) {
                const actions = this.waiting[this.now] ?? [];
                for (let i = 0; i < actions.length; i++)
                    actions[i]();
            }
            return this;
        }

        // The step from which this block has power that stays on, or Infinity if none was found.
        blockPoweredFrom(cell) {
            return this.steady.anyPowerFrom(cell);
        }

        anyPowerFrom(cell) {
            return Math.min(this.weakFrom.get(cell) ?? Infinity, this.strongFrom.get(cell) ?? Infinity);
        }

        // From which step everything that glows in the finished build has its power, by cell. known: false when no source was found,
        // like for a signal that was just passing by when the file was saved. Those glow in the last step.
        glowTimes(lastStep) {
            const { structure, stepOf } = this;
            const times = new Map();
            const rails = [];
            for (let cell = 0; cell < structure.volume; cell++) {
                const block = structure.blockAt(cell);
                if (!block || stepOf[cell] < 0 || !glows(block))
                    continue;
                const isRail = POWERED_RAIL.test(block.id);
                times.set(cell, isOn(block) ? this.onFrom.get(cell) ?? Infinity : isRail || LAMP.test(block.id) ? this.touchedFrom(cell) : Infinity);
                if (isRail && times.get(cell) < Infinity)
                    rails.push([cell, times.get(cell)]);
            }
            for (const [rail, from] of rails)
                this.spreadAlongRails(rail, from, times);
            return new Map([...times].map(([cell, from]) => [cell, { from: Math.min(from, lastStep), isKnown: from < Infinity }]));
        }

        // When a lamp or rail gets power from what's next to it.
        touchedFrom(cell) {
            const { structure, stepOf } = this;
            const times = ALL_SIDES.map((side) => {
                const next = structure.beside(cell, side);
                const block = next < 0 ? undefined : structure.blockAt(next);
                if (!block || stepOf[next] < 0)
                    return Infinity;
                if (block.id === "redstone_torch")
                    return App.supportSides(block)[0] === (side ^ 1) ? Infinity : stepOf[next];
                if (block.id === "redstone_block")
                    return stepOf[next];
                if (block.id === "lever")
                    return this.leverStepOf.get(next) ?? Infinity;
                return isConductive(block) ? this.anyPowerFrom(next) : Infinity;
            });
            return Math.max(stepOf[cell], Math.min(this.anyPowerFrom(cell), ...times));
        }

        spreadAlongRails(start, from, times) {
            const { structure, stepOf } = this;
            const { id } = structure.blockAt(start);
            const seen = new Set([start]);
            let edge = [[start, from]];
            for (let length = 0; length < RAIL_REACH && edge.length; length++) {
                edge = edge.flatMap(([cell, time]) => FLAT_SIDES.flatMap((side) => {
                    const next = structure.beside(cell, side);
                    return next < 0 ? [] : [next, structure.beside(next, UP), structure.beside(next, DOWN)];
                }).filter((next) => next >= 0 && !seen.has(next) && times.has(next) && structure.blockAt(next).id === id).map((next) => {
                    seen.add(next);
                    const reached = Math.max(time, stepOf[next]);
                    times.set(next, Math.min(times.get(next), reached));
                    return [next, reached];
                }));
            }
        }

        // Everything that has to be there to power this block, from the block back to the source, or to the slow repeater behind a clock.
        pathTo(block) {
            const { weakFrom, strongFrom, givers } = this.steady;
            const path = [];
            const how = (weakFrom.get(block) ?? Infinity) <= (strongFrom.get(block) ?? Infinity) ? "weak" : "strong";
            for (let giver = { cell: block, how }; giver; giver = givers[giver.how].get(giver.cell))
                path.push(giver.cell);
            return path;
        }

        at(step, action) {
            (this.waiting[Math.max(step, this.now)] ??= []).push(action);
        }

        startAtSources() {
            const { structure, stepOf } = this;
            for (let cell = 0; cell < structure.volume; cell++) {
                const block = structure.blockAt(cell);
                if (!block || stepOf[cell] < 0)
                    continue;
                if (block.id === "redstone_torch" || block.id === "redstone_block")
                    this.at(stepOf[cell], () => this.spreadFromSource(cell, block));
                else if (this.leverStepOf.has(cell))
                    this.at(this.leverStepOf.get(cell), () => this.spreadFromSource(cell, block));
                else if (COMPARATOR.test(block.id) && isOn(block))
                    this.waitForContainer(cell, block);
            }
        }

        // What a comparator can read: the spot behind it, and the one after that when there's a solid block in between.
        readPlaces(cell, block) {
            const { structure } = this;
            const side = inputSide(block);
            const near = structure.beside(cell, side);
            return [near, near >= 0 && this.isConductive(near) ? structure.beside(near, side) : -1].filter((place) => place >= 0);
        }

        waitForContainer(cell, block) {
            const { structure, stepOf } = this;
            const places = this.readPlaces(cell, block);
            const [near] = places;
            for (const place of places) {
                const filled = this.fillStepOf.get(place) ?? (READABLE.test(structure.blockAt(place)?.id ?? "") ? stepOf[place] : -1);
                if (filled >= 0)
                    this.at(Math.max(filled, stepOf[near]), () => this.turnOn(cell, { cell: place, how: "part" }));
            }
        }

        isConductive(cell) {
            return isConductive(this.structure.blockAt(cell));
        }

        spreadFromSource(cell, block) {
            const { structure } = this;
            const from = { cell, how: "part" };
            const heldOn = block.id === "redstone_block" ? undefined : App.supportSides(block)[0];
            for (const side of ALL_SIDES) {
                if (block.id !== "redstone_torch" || side !== heldOn)
                    this.feed(from, structure.beside(cell, side), side, FULL);
            }
            if (block.id === "redstone_torch")
                this.powerBlock(from, structure.beside(cell, UP), FULL);
            else if (block.id === "lever")
                this.powerBlock(from, structure.beside(cell, heldOn), FULL);
            else
                this.weakFrom.set(cell, this.now);
        }

        // Gives power to a repeater or comparator that has its back to it, to dust, and to a piston. side is the way the power goes.
        // A torch on a piston that has power is off, just like on a solid block.
        feed(from, cell, side, strength, reachesDust = true) {
            const block = cell < 0 ? undefined : this.structure.blockAt(cell);
            if (!block)
                return;
            if (PISTON.test(block.id))
                this.powerBlock(from, cell, strength, false);
            else if (isDust(block) ? reachesDust && signalOf(block) <= strength : (REPEATER.test(block.id) || COMPARATOR.test(block.id)) && inputSide(block) === (side ^ 1) && !this.readsContainer(cell, block))
                this.turnOn(cell, from);
        }

        // A comparator that reads a container doesn't look at the power of the block behind it.
        readsContainer(cell, block) {
            return COMPARATOR.test(block.id) && this.readPlaces(cell, block).some((place) => this.fillStepOf.has(place));
        }

        turnOn(cell, from) {
            const block = this.structure.blockAt(cell);
            if (this.onFrom.has(cell) || this.stepOf[cell] < 0 || !isOn(block))
                return;
            if (this.stepOf[cell] > this.now) {
                this.at(this.stepOf[cell], () => this.turnOn(cell, from));
                return;
            }
            this.onFrom.set(cell, this.now);
            this.givers.part.set(cell, from);
            if (isDust(block))
                this.at(this.now, () => this.spreadFromDust(cell, block));
            else
                this.at(this.now, () => this.spreadFromOutput(cell, block));
        }

        spreadFromOutput(cell, block) {
            this.giveTo(cell, inputSide(block) ^ 1);
        }

        // An observer gives its power to what's behind it.
        spreadFromObserver(cell) {
            this.giveTo(cell, App.SIDES.indexOf(this.structure.blockAt(cell).states["minecraft:facing_direction"]) ^ 1);
        }

        giveTo(cell, side) {
            const next = this.structure.beside(cell, side);
            this.feed({ cell, how: "part" }, next, side, FULL);
            this.powerBlock({ cell, how: "part" }, next, FULL);
        }

        spreadFromDust(cell, block) {
            const { structure } = this;
            const from = { cell, how: "part" };
            const strength = signalOf(block);
            const above = structure.beside(cell, UP);
            const canClimb = above < 0 || !this.isConductive(above);
            this.powerBlock(from, structure.beside(cell, DOWN), strength, false);
            for (const side of FLAT_SIDES) {
                const next = structure.beside(cell, side);
                if (next < 0)
                    continue;
                if ((block.states[`redstone_${App.SIDES[side]}`] ?? "none") !== "none") {
                    this.feed(from, next, side, 0, false);
                    this.powerBlock(from, next, strength, false);
                }
                const reached = [next];
                if (canClimb)
                    reached.push(structure.beside(next, UP));
                if (!this.isConductive(next))
                    reached.push(structure.beside(next, DOWN));
                for (const other of reached) {
                    if (other >= 0 && isDust(structure.blockAt(other)))
                        this.feed(from, other, side, strength - 1);
                }
            }
        }

        // Dust only powers a block weakly: that's enough for a torch, repeater or comparator, but not for other dust.
        powerBlock(giver, cell, strength, isStrong = true) {
            const from = isStrong ? this.strongFrom : this.weakFrom;
            if (cell < 0 || !this.structure.blockAt(cell) || this.stepOf[cell] < 0 || from.has(cell))
                return;
            if (this.stepOf[cell] > this.now) {
                this.at(this.stepOf[cell], () => this.powerBlock(giver, cell, strength, isStrong));
                return;
            }
            from.set(cell, this.now);
            this.givers[isStrong ? "strong" : "weak"].set(cell, giver);
            if (!this.isConductive(cell))
                return;
            for (const side of ALL_SIDES)
                this.feed({ cell, how: isStrong ? "strong" : "weak" }, this.structure.beside(cell, side), side, strength, isStrong);
        }
    }

    Object.assign(App, { READABLE, isConductive, PowerTimes, withoutPower, isOffTorch, isOffDust, partsBesideTorch, machinesBesideTorch, blocksBetweenDust });
})();
