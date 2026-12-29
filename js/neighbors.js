// Works out the states that depend on the blocks next to it. Files from older game versions don't have them.
// The redstone rules come from ForestOfLight's Construct add-on (MIT, see licenses/).
(function () {
    const App = globalThis.App ??= {};
    const DOWN = 0, UP = 1, NORTH = 2, SOUTH = 3, WEST = 4, EAST = 5;
    const FLAT_SIDES = [NORTH, SOUTH, WEST, EAST];

    const SOURCES = /^(redstone_block|(unlit_)?redstone_torch|lever|target|daylight_detector(_inverted)?|trapped_chest|tripwire_hook|lectern|detector_rail|(un)?powered_comparator|(calibrated_)?sculk_sensor|(.*_)?lightning_rod|jukebox|.*_button|.*_pressure_plate)$/;
    const REPEATER = /^(un)?powered_repeater$/;
    const PISTON = /^(sticky_)?piston$/;
    // These fill their whole block, but redstone still climbs past them.
    const NOT_CONDUCTIVE = /^(redstone_block|observer|(sticky_)?piston|glowstone|sea_lantern|target|.*glass|.*leaves|(blue_|frosted_)?ice|tnt)$/;
    const CONNECTS = /(_fence|_pane|^iron_bars|^nether_brick_fence|copper_bars|^glass_pane)$/;
    const NEVER_CONNECTED = /(leaves|leaves_flowered|shulker_box|pumpkin|^melon_block|^barrier)$/;
    // Which way a stair goes up, by its weirdo_direction.
    const STAIR_SIDE = [EAST, WEST, SOUTH, NORTH];
    const LEFT_OF = { [NORTH]: WEST, [WEST]: SOUTH, [SOUTH]: EAST, [EAST]: NORTH };

    // The side a sloped rail goes up to, by its rail_direction, and how it lies without that slope.
    const SLOPE_SIDE = { 2: EAST, 3: WEST, 4: NORTH, 5: SOUTH };
    const FLAT_RAIL = { 2: 1, 3: 1, 4: 0, 5: 0 };
    const NEVER = 65535;
    const WHOLE = 0, WITHOUT_ABOVE = 1, LAYER_ONLY = 2;

    const sideName = (side) => App.SIDES[side];
    const isWire = (block) => block?.id === "redstone_wire";

    class NeighborStates {
        constructor(structure) {
            this.structure = structure;
            this.variants = new Map();
            // Blocks this says no to are treated as if they aren't there.
            this.sees = () => true;
        }

        at(cell) {
            return cell >= 0 && this.sees(cell) ? this.structure.blockAt(cell) : undefined;
        }

        fillIn() {
            const { structure } = this;
            const rules = structure.palette.map((block) => this.ruleFor(block));
            const changes = [];
            for (let cell = 0; cell < structure.volume; cell++) {
                const missing = rules[structure.cells[cell]]?.(cell);
                if (missing)
                    changes.push([cell, missing]);
            }
            for (const [cell, missing] of changes)
                structure.cells[cell] = this.variant(structure.cells[cell], missing);
        }

        variant(index, missing) {
            const key = `${index} ${JSON.stringify(missing)}`;
            if (!this.variants.has(key)) {
                const { id, states } = this.structure.palette[index];
                this.variants.set(key, this.structure.palette.push({ id, states: { ...states, ...missing } }) - 1);
            }
            return this.variants.get(key);
        }

        ruleFor({ id, states }) {
            if (id === "redstone_wire" && FLAT_SIDES.every((side) => (states[`redstone_${sideName(side)}`] ?? "none") === "none"))
                return (cell) => this.redstone(cell);
            if (id === "scaffolding" && !states.bottom && states.stability > 0)
                return (cell) => this.scaffolding(cell);
            if (id.endsWith("_stairs") && states["minecraft:corner"] === undefined)
                return (cell) => ({ "minecraft:corner": this.stairCorner(cell) });
            if (CONNECTS.test(id) && states["minecraft:connection_north"] === undefined)
                return (cell) => this.connections(cell, id);
            if (id.endsWith("_wall") && states.wall_post_bit === undefined)
                return (cell) => this.wall(cell);
            if (App.isJoiningChest(id))
                return (cell) => this.joined(cell);
            return undefined;
        }

        // Which side the other half of a double chest is on. The game doesn't keep that in the states, but the picture needs it.
        joined(cell) {
            const side = App.joinSideOf(this.structure, cell);
            return side === undefined || !this.at(this.structure.beside(cell, side)) ? undefined : { joins: side };
        }

        beside(cell, side) {
            return this.at(this.structure.beside(cell, side));
        }

        // Scaffolding that nothing holds up from below has another frame at the bottom.
        scaffolding(cell) {
            const below = this.beside(cell, DOWN);
            return below && below.id !== "scaffolding" ? { bottom: true } : undefined;
        }

        redstone(cell) {
            const { structure } = this;
            const connections = {};
            const canClimb = !this.isConductive(this.beside(cell, UP));
            for (const side of FLAT_SIDES) {
                const nextCell = structure.beside(cell, side);
                connections[side] = nextCell < 0 ? "none" : this.wireConnection(nextCell, side, canClimb);
            }
            // One connection makes a straight line, and none makes a cross.
            const connected = FLAT_SIDES.filter((side) => connections[side] !== "none");
            if (connected.length === 0)
                FLAT_SIDES.forEach((side) => { connections[side] = "side"; });
            if (connected.length === 1)
                connections[connected[0] ^ 1] = "side";
            return Object.fromEntries(FLAT_SIDES.map((side) => [`redstone_${sideName(side)}`, connections[side]]));
        }

        wireConnection(nextCell, side, canClimb) {
            const next = this.at(nextCell);
            if (canClimb && next && isWire(this.beside(nextCell, UP)))
                return App.game.shapes.sidesOf(next).covered & 1 << (side ^ 1) ? "up" : "side";
            if (isWire(next) || connectsToWire(next, side))
                return "side";
            if (!this.isConductive(next) && isWire(this.beside(nextCell, DOWN)))
                return "side";
            return "none";
        }

        isConductive(block) {
            return block !== undefined && !NOT_CONDUCTIVE.test(block.id) && App.game.shapes.sidesOf(block).opaque === 63;
        }

        stairCorner(cell) {
            const stairs = this.structure.blockAt(cell);
            const facing = STAIR_SIDE[stairs.states.weirdo_direction ?? 0];
            const sideOf = (block) => STAIR_SIDE[block.states.weirdo_direction ?? 0];
            const isMatch = (block) => block?.id.endsWith("_stairs") && Boolean(block.states.upside_down_bit) === Boolean(stairs.states.upside_down_bit);
            const isAcross = (side) => side >> 1 !== facing >> 1;
            const canTurn = (side) => {
                const next = this.beside(cell, side);
                return !isMatch(next) || sideOf(next) !== facing;
            };
            const front = this.beside(cell, facing);
            if (isMatch(front) && isAcross(sideOf(front)) && canTurn(sideOf(front) ^ 1))
                return sideOf(front) === LEFT_OF[facing] ? "outer_left" : "outer_right";
            const back = this.beside(cell, facing ^ 1);
            if (isMatch(back) && isAcross(sideOf(back)) && canTurn(sideOf(back)))
                return sideOf(back) === LEFT_OF[facing] ? "inner_left" : "inner_right";
            return "none";
        }

        connections(cell, id) {
            const isFence = id.endsWith("_fence");
            return Object.fromEntries(FLAT_SIDES.map((side) => {
                const next = this.beside(cell, side);
                const isAlike = next !== undefined && (isFence
                    ? next.id.endsWith("_fence") && (next.id === "nether_brick_fence") === (id === "nether_brick_fence") || next.id.endsWith("fence_gate")
                    : CONNECTS.test(next.id) && !next.id.endsWith("_fence") || next.id.endsWith("_wall"));
                return [`minecraft:connection_${sideName(side)}`, isAlike || this.isFullSide(next, side ^ 1)];
            }));
        }

        isFullSide(block, side) {
            return block !== undefined && !App.isAir(block.id) && !App.isLiquid(block.id) && !NEVER_CONNECTED.test(block.id)
                && Boolean(App.game.shapes.sidesOf(block).covered & 1 << side);
        }

        wall(cell) {
            const above = this.beside(cell, UP);
            const isTall = above !== undefined && !App.isAir(above.id) && Boolean(App.game.shapes.sidesOf(above).covered & 1 << DOWN);
            const linked = FLAT_SIDES.filter((side) => {
                const next = this.beside(cell, side);
                return next !== undefined && (/_wall$|_pane$|fence_gate$|^iron_bars$/.test(next.id) || this.isFullSide(next, side ^ 1));
            });
            const isStraight = linked.length === 2 && linked[0] >> 1 === linked[1] >> 1;
            return {
                wall_post_bit: !isStraight,
                ...Object.fromEntries(FLAT_SIDES.map((side) => [`wall_connection_type_${sideName(side)}`, linked.includes(side) ? (isTall ? "tall" : "short") : "none"]))
            };
        }
    }

    // How blocks look while the build isn't finished: a rail lies flat until there's a rail to go up to, just like in the game.
    // seenFrom gives the step in which a cell appears, glowsFrom the one in which it has the power it's saved with.
    class GrowingShapes extends NeighborStates {
        constructor(structure, seenFrom, glowsFrom = () => 0) {
            super(structure);
            this.seenFrom = seenFrom;
            this.glowsFrom = glowsFrom;
            this.rules = new Map();
            this.known = new Map();
        }

        ruleFor(block) {
            const { id } = block;
            if (id === "redstone_wire")
                return (cell) => this.redstone(cell);
            if (/rail$/.test(id) && SLOPE_SIDE[block.states.rail_direction])
                return (cell) => this.slope(cell, block.states.rail_direction);
            if (id.endsWith("_stairs"))
                return (cell) => ({ "minecraft:corner": this.stairCorner(cell) });
            if (CONNECTS.test(id))
                return (cell) => this.connections(cell, id);
            if (id.endsWith("_wall"))
                return (cell) => this.wall(cell);
            if (id.endsWith("fence_gate"))
                return (cell) => this.gate(cell, block);
            if (block.states.joins !== undefined)
                return (cell) => this.joined(cell) ?? { joins: undefined };
            if (block.states.dripstone_thickness !== undefined)
                return (cell) => ({ dripstone_thickness: this.thickness(cell, block) });
            return undefined;
        }

        slope(cell, direction) {
            const top = this.beside(this.structure.beside(cell, SLOPE_SIDE[direction]), UP);
            return { rail_direction: top && isRail(top) ? direction : FLAT_RAIL[direction] };
        }

        gate(cell, { states }) {
            const sides = /north|south/.test(states["minecraft:cardinal_direction"]) ? [WEST, EAST] : [NORTH, SOUTH];
            return { in_wall_bit: sides.some((side) => this.beside(cell, side)?.id.endsWith("_wall")) };
        }

        thickness(cell, { id, states }) {
            const ahead = states.hanging ? DOWN : UP;
            const isPart = (block) => block?.id === id && Boolean(block.states.hanging) === Boolean(states.hanging);
            const next = this.beside(cell, ahead);
            if (!isPart(next))
                return next?.id === id ? "merge" : "tip";
            if (!isPart(this.beside(this.structure.beside(cell, ahead), ahead)))
                return "frustum";
            return isPart(this.beside(cell, ahead ^ 1)) ? "middle" : "base";
        }

        // Every look a block has: from which step until which step, and in which cuts of the picture it doesn't count (one bit per cut).
        // undefined for blocks that always look the same.
        looksOf(cell) {
            const block = this.structure.blockAt(cell);
            if (!this.rules.has(block))
                this.rules.set(block, this.ruleFor(block));
            const rule = this.rules.get(block) ?? (this.glowsFrom(cell) > this.seenFrom(cell) ? () => ({}) : undefined);
            if (!rule)
                return undefined;
            if (!this.known.has(cell))
                this.known.set(cell, this.findLooks(cell, block, rule));
            return this.known.get(cell);
        }

        findLooks(cell, block, rule) {
            const height = this.structure.position(cell)[1];
            this.sees = () => true;
            const finished = JSON.stringify(rule(cell));
            let usesOtherLayers = false;
            const inCut = (cut) => {
                const looks = [];
                for (let step = this.seenFrom(cell), next; step < NEVER; step = next) {
                    next = NEVER;
                    this.sees = (other) => {
                        const y = this.structure.position(other)[1];
                        usesOtherLayers ||= y !== height;
                        if (cut !== WHOLE && y > height || cut === LAYER_ONLY && y < height)
                            return false;
                        const seenFrom = this.seenFrom(other);
                        if (seenFrom > step)
                            next = Math.min(next, seenFrom);
                        return seenFrom <= step;
                    };
                    const shape = rule(cell);
                    const isOff = this.glowsFrom(cell) > step;
                    if (isOff)
                        next = Math.min(next, this.glowsFrom(cell));
                    const isFinished = JSON.stringify(shape) === finished;
                    const now = isFinished && !isOff ? block : this.lookOf(block, isFinished ? {} : shape, isOff);
                    if (looks.at(-1)?.block === now)
                        looks.at(-1).until = next;
                    else
                        looks.push({ block: now, from: step, until: next, notIn: 0 });
                }
                return looks;
            };
            const whole = inCut(WHOLE);
            if (!usesOtherLayers)
                return whole;
            const byCut = [whole, inCut(WITHOUT_ABOVE), inCut(LAYER_ONLY)];
            const isSame = (a, b) => a.length === b.length && a.every((look, i) => look.block === b[i].block && look.from === b[i].from);
            const different = byCut.filter((looks, i) => byCut.findIndex((other) => isSame(other, looks)) === i);
            return different.flatMap((looks) => {
                const notIn = byCut.reduce((bits, other, cut) => bits | (isSame(other, looks) ? 0 : 1 << cut), 0);
                return looks.map((look) => ({ ...look, notIn }));
            });
        }

        lookOf(block, shape, isOff) {
            const key = `${this.structure.palette.indexOf(block)} ${isOff} ${JSON.stringify(shape)}`;
            if (!this.variants.has(key)) {
                const look = { id: block.id, states: { ...block.states, ...shape } };
                this.variants.set(key, isOff ? App.withoutPower(look) : look);
            }
            return this.variants.get(key);
        }
    }

    const isRail = (block) => /rail$/.test(block.id);

    // Where a rail or redstone goes up to in the finished build: the side, and the cell of the one up there.
    function climbsOf(structure, cell) {
        const { id, states } = structure.blockAt(cell);
        const sides = id === "redstone_wire" ? FLAT_SIDES.filter((side) => states[`redstone_${sideName(side)}`] === "up")
            : isRail({ id }) && SLOPE_SIDE[states.rail_direction] ? [SLOPE_SIDE[states.rail_direction]] : [];
        return sides.map((side) => ({ side, to: structure.beside(structure.beside(cell, side), UP) }))
            .filter(({ to }) => to >= 0 && (id === "redstone_wire" ? isWire : isRail)(structure.blockAt(to) ?? { id: "" }));
    }

    // A rail that slopes up although there's no rail up there: the side, the cell of the block it leans on, and the empty spot on top.
    function openSlopeOf(structure, cell) {
        const block = structure.blockAt(cell);
        const side = block && isRail(block) && SLOPE_SIDE[block.states.rail_direction];
        if (!side || climbsOf(structure, cell).length > 0)
            return undefined;
        const on = structure.beside(cell, side);
        return { side, on, to: on < 0 ? -1 : structure.beside(on, UP) };
    }

    function connectsToWire(block, side) {
        if (!block)
            return false;
        if (REPEATER.test(block.id))
            return /north|south/.test(block.states["minecraft:cardinal_direction"]) === (side === NORTH || side === SOUTH);
        if (block.id === "observer")
            return block.states["minecraft:facing_direction"] === sideName(side);
        // Pistons count their horizontal directions the other way around.
        if (PISTON.test(block.id))
            return block.states.facing_direction !== side;
        return SOURCES.test(block.id);
    }

    Object.assign(App, { NeighborStates, GrowingShapes, climbsOf, openSlopeOf, NEVER });
})();
