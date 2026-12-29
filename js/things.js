// What isn't a block: minecarts, boats, armor stands and end crystals as 3D shapes, and the spots of animals and mobs.
(function () {
    const App = globalThis.App ??= {};
    const QUARTER = Math.PI / 2, TILT = Math.PI / 16;
    const EAST_WEST = [1, 2, 3], NORTH_SOUTH = [0, 4, 5];
    // How high above the ground the game saves the position of a minecart on a rail, of one beside the rails, and of a boat.
    const ON_RAIL = 0.4375, OFF_RAIL = 0.35, BOAT_HEIGHT = 0.375;
    // How far a minecart or boat is lifted, in pixels.
    const LIFT = 6;
    const CART_BLOCK = 0.75;
    // The block in a minecart, and how high it sits in there.
    const IN_CART = { chest_minecart: ["chest", 0.375], hopper_minecart: ["hopper", 0.047], tnt_minecart: ["tnt", 0.281], command_block_minecart: ["command_block", 0.281] };
    const PLAIN_SIZE = [0.8, 0.8];

    // A box as the game describes it: the place in the picture, a corner, the size, where it's moved to, and how it's turned around x, y and z.
    // Down is positive, 16 pixels are a block.
    const MINECART = [
        [[0, 10], [-10, -8, -1], [20, 16, 2], [0, 4, 0], [QUARTER, 0, 0]],
        [[0, 0], [-8, -9, -1], [16, 8, 2], [-9, 4, 0], [0, 3 * QUARTER, 0]], [[0, 0], [-8, -9, -1], [16, 8, 2], [9, 4, 0], [0, QUARTER, 0]],
        [[0, 0], [-8, -9, -1], [16, 8, 2], [0, 4, -7], [0, 2 * QUARTER, 0]], [[0, 0], [-8, -9, -1], [16, 8, 2], [0, 4, 7]]
    ];
    const paddles = (y, right, left) => [[1, right, -1.001, 0], [-1, left, 0.001, 2 * QUARTER]].flatMap(([side, at, blade, turn]) => [
        [at, [-1, 0, -5], [2, 2, 18], [3, y, 9 * side], [0, turn, TILT]], [at, [blade, -3, 8], [1, 6, 7], [3, y, 9 * side], [0, turn, TILT]]
    ]);
    const BOAT = [
        [[0, 0], [-14, -9, -3], [28, 16, 3], [0, 3, 1], [QUARTER, 0, 0]],
        [[0, 19], [-13, -7, -1], [18, 6, 2], [-15, 4, 4], [0, 3 * QUARTER, 0]], [[0, 27], [-8, -7, -1], [16, 6, 2], [15, 4, 0], [0, QUARTER, 0]],
        [[0, 35], [-14, -7, -1], [28, 6, 2], [0, 4, -9], [0, 2 * QUARTER, 0]], [[0, 43], [-14, -7, -1], [28, 6, 2], [0, 4, 9]], ...paddles(-5, [62, 0], [62, 20])
    ];
    const RAFT = [[[0, 0], [-14, -11, -4], [28, 20, 4], [0, -2.1, 1], [QUARTER, 0, 0]], [[0, 0], [-14, -9, -8], [28, 16, 4], [0, -2.1, 1], [QUARTER, 0, 0]], ...paddles(-4, [0, 24], [40, 24])];
    const chestAt = (y) => [
        [[0, 17], [0, 0, 0], [12, 8, 12], [-2, y, -6], [0, -QUARTER, 0]], [[0, 0], [0, 0, 0], [12, 4, 12], [-2, y - 4, -6], [0, -QUARTER, 0]],
        [[0, 0], [0, 0, 0], [2, 4, 1], [-1, y - 1, -1], [0, -QUARTER, 0]]
    ];
    const ARMOR_STAND = [
        [[0, 32], [-6, -1, -6], [12, 1, 12]], [[0, 26], [-6, -24, -1.5], [12, 3, 3]], [[16, 0], [-3, -21, -1], [2, 7, 2]], [[48, 16], [1, -21, -1], [2, 7, 2]],
        [[0, 48], [-4, -14, -1], [8, 2, 2]], [[0, 0], [-1, -31, -1], [2, 7, 2]], [[32, 16], [5, -24, -1], [2, 12, 2]], [[24, 0], [-7, -24, -1], [2, 12, 2]],
        [[40, 16], [0.9, -12, -1], [2, 11, 2]], [[8, 0], [-2.9, -12, -1], [2, 11, 2]]
    ];
    const crystalBox = (at, size) => [at, [-8, -8, -8], [16, 16, 16], [0, -24, 0], [QUARTER / 2, 0, 0.6155], size];
    const CRYSTAL = [crystalBox([0, 0], 1), crystalBox([0, 0], 0.875), crystalBox([64, 0], 0.765)];
    const CRYSTAL_BASE = [[0, 32], [-12, -8, -12], [24, 8, 24]];

    const plus = (a, b) => a.map((value, i) => value + b[i]);
    const minus = (a, b) => a.map((value, i) => value - b[i]);
    const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
    const around = {
        x: ([x, y, z], angle) => [x, y * Math.cos(angle) - z * Math.sin(angle), y * Math.sin(angle) + z * Math.cos(angle)],
        y: ([x, y, z], angle) => [x * Math.cos(angle) + z * Math.sin(angle), y, z * Math.cos(angle) - x * Math.sin(angle)],
        z: ([x, y, z], angle) => [x * Math.cos(angle) - y * Math.sin(angle), x * Math.sin(angle) + y * Math.cos(angle), z]
    };

    // For every side of a box, up, down and the four around it: the corners at the top left, top right and bottom left of its picture.
    const SIDE_CORNERS = [
        [[0, 0, 1], [1, 0, 1], [0, 0, 0]], [[0, 1, 0], [1, 1, 0], [0, 1, 1]], [[0, 0, 1], [0, 0, 0], [0, 1, 1]],
        [[0, 0, 0], [1, 0, 0], [0, 1, 0]], [[1, 0, 0], [1, 0, 1], [1, 1, 0]], [[1, 0, 1], [0, 0, 1], [1, 1, 1]]
    ];

    // Where the six sides are in the picture, for a box that is cut open and laid flat with its corner at u, v.
    const unfolded = (u, v, width, height, depth) => [
        [u + depth, v, width, depth], [u + depth + width, v + depth, width, -depth], [u, v + depth, depth, height],
        [u + depth, v + depth, width, height], [u + depth + width, v + depth, depth, height], [u + 2 * depth + width, v + depth, width, height]
    ];

    // The sides of a box, as { start, right, up, rect }: a corner, two edges, and the part of the picture. point gives the spot of a place in the box, from 0 to 1.
    // In a mirrored box the pictures run the other way.
    function sidesFrom(point, rects, isMirrored = false) {
        return SIDE_CORNERS.flatMap((corners, side) => {
            if (!rects[side])
                return [];
            const [a, b, c] = corners.map((corner) => point(...corner));
            const right = minus(b, a), up = minus(a, c);
            if (Math.hypot(...cross(right, up)) < 1e-6)
                return [];
            const face = { start: c, right, up, rect: rects[side] };
            return [isMirrored ? turnedOver(face) : face];
        });
    }

    // The same side seen from behind.
    const turnedOver = ({ start, right, up, rect: [x, y, width, height], ...rest }) => ({ start: plus(start, right), right: right.map((value) => -value), up, rect: [x + width, y, -width, height], ...rest });

    function sidesOfBox([[u, v], low, [width, height, depth], shift = [0, 0, 0], [rx, ry, rz] = [0, 0, 0], size = 1], [left, top], place) {
        const point = (x, y, z) => {
            const inBox = [low[0] + x * width, low[1] + y * height, low[2] + z * depth].map((value) => value * size);
            const [a, b, c] = plus(around.z(around.y(around.x(inBox, rx), ry), rz), shift);
            // The game's models have down as positive.
            return place([-a / 16, -b / 16, c / 16]);
        };
        return sidesFrom(point, unfolded(left + u, top + v, width, height, depth));
    }

    const cellOf = ({ position }) => position.map(Math.floor);

    // How a minecart lies: turned like the rail under it, or like it was saved.
    function cartTurn(structure, entity, yaw) {
        const rail = structure.blockAt(structure.index(...cellOf(entity)));
        if (!/rail$/.test(rail?.id ?? ""))
            return { turn: Math.PI - yaw, lowered: OFF_RAIL };
        const direction = rail.states.rail_direction;
        const turn = EAST_WEST.includes(direction) ? 0 : NORTH_SOUTH.includes(direction) ? QUARTER : direction % 2 ? -QUARTER / 2 : QUARTER / 2;
        return { turn, lowered: ON_RAIL };
    }

    // The sides of a block that isn't in the grid. spot is the middle of its bottom.
    function blockSides(block, size, turn, spot) {
        const onScale = (vector) => around.y(vector.map((value) => value * size), turn);
        return (App.game.shapes.facesOf(block) ?? []).map((face) => {
            const { start, right, up, rect } = App.quadOf(App.game.shapes.faces, face);
            return { start: plus(onScale([start[0] - 0.5, start[1], start[2] - 0.5]), spot), right: onScale(right), up: onScale(up), rect };
        });
    }

    // What the game puts on a mob as a block: [block, states, the middle of its bottom, how it's turned, how big]. The mob looks north here.
    function wornBy(id, data) {
        if (id === "snow_golem" && !data.Sheared)
            return [["carved_pumpkin", { "minecraft:cardinal_direction": "north" }, [0, 1.28, 0], 0, 0.625]];
        if (id === "mooshroom" && !data.IsBaby)
            return [[-0.2, 1.35, 0.5], [0.13, 1.35, 0], [0, 1.45, -0.7]].map((spot) => [data.Variant ? "brown_mushroom" : "red_mushroom", {}, spot, QUARTER / 2, 1]);
        return [];
    }

    // The shape of a thing: own is drawn with the pictures of data/things.js, blocks with those of the blocks, mobs with those of data/mobs.js. undefined without a shape.
    function shapeOf(structure, { entity }, isMob) {
        const { places } = globalThis.THINGS;
        const { id, position: [x, y, z], data } = entity;
        const yaw = Number(data.Rotation?.[0] ?? 0) * Math.PI / 180;
        const putAt = (turn, lowered) => (point) => plus(around.y(point, turn), [x, y - lowered, z]);
        if (isMob) {
            const mobs = App.mobSides(entity, putAt(Math.PI - yaw, 0));
            return mobs && { mobs, blocks: wornBy(id, data).flatMap(([block, states, spot, turn, size]) =>
                blockSides({ id: block, states }, size, Math.PI - yaw + turn, putAt(Math.PI - yaw, 0)(spot))) };
        }
        const boxes = (list, picture, place) => list.flatMap((box) => sidesOfBox(box, places[picture], place));
        if (/minecart$/.test(id)) {
            const { turn, lowered } = cartTurn(structure, entity, yaw);
            const place = putAt(turn, lowered - LIFT / 16);
            const [block, height] = IN_CART[id] ?? [];
            const states = block === "chest" ? { "minecraft:cardinal_direction": "south" } : block === "hopper" ? { facing_direction: 0, toggle_bit: false } : {};
            const blocks = block ? blockSides({ id: block, states }, CART_BLOCK, turn, [x, y - lowered + height, z]) : [];
            return { own: boxes(MINECART, "minecart", place), blocks };
        }
        if (id === "boat" || id === "chest_boat") {
            const wood = App.BOATS[data.Variant ?? 0] ?? "oak";
            const isRaft = wood === "bamboo";
            // Boats are saved a quarter turn further than where they point.
            const place = putAt(Math.PI - yaw + 2 * QUARTER, BOAT_HEIGHT - LIFT / 16);
            return { own: boxes(isRaft ? RAFT : BOAT, wood, place).concat(id === "chest_boat" ? boxes(chestAt(isRaft ? -10.1 : -5), "boat_chest", place) : []), blocks: [] };
        }
        if (id === "armor_stand")
            return { own: boxes(ARMOR_STAND, id, putAt(Math.PI - yaw, 0)), blocks: [] };
        if (id === "ender_crystal")
            return { own: boxes(data.ShowBottom ? [...CRYSTAL, CRYSTAL_BASE] : CRYSTAL, id, putAt(0, 0)), blocks: [] };
        return undefined;
    }

    // The two corners around a thing or an animal.
    function boundsOf({ entity, shape, isMob }) {
        const { id, position: [x, y, z] } = entity;
        if (shape) {
            const corners = Object.values(shape).flat().flatMap(({ start, right, up }) => [start, plus(start, right), plus(start, up), plus(plus(start, right), up)]);
            return [Math.min, Math.max].map((pick) => [0, 1, 2].map((axis) => corners.reduce((most, corner) => pick(most, corner[axis]), corners[0][axis])));
        }
        if (!isMob)
            return [cellOf(entity), cellOf(entity).map((value) => value + 1)];
        const [width, height] = globalThis.THINGS.sizes[id] ?? PLAIN_SIZE;
        return [[x - width / 2, y, z - width / 2], [x + width / 2, y + height, z + width / 2]];
    }

    // The twelve edges of a box, as from-to points.
    function boxLines([low, high]) {
        return [0, 1, 2].flatMap((axis) => [0, 1, 2, 3].flatMap((corner) => {
            const from = [...low];
            const [a, b] = [(axis + 1) % 3, (axis + 2) % 3];
            from[a] = corner & 1 ? high[a] : low[a];
            from[b] = corner >> 1 ? high[b] : low[b];
            const to = [...from];
            to[axis] = high[axis];
            return [...from, ...to];
        }));
    }

    const mobName = (id) => App.named(globalThis.THINGS.names[id] ?? App.englishNameOf(id));

    // The names to write in a picture: of animals and mobs, and of what has no shape of its own. What stands in the same spot shares one line.
    function namesOf(things) {
        const spots = new Map();
        for (const { entity, bounds: [low, high], name } of things.filter(({ isMob, shape }) => isMob || !shape)) {
            const key = String(cellOf(entity));
            const spot = spots.get(key) ?? { names: new Map(), at: [(low[0] + high[0]) / 2, high[1], (low[2] + high[2]) / 2] };
            spot.names.set(name, (spot.names.get(name) ?? 0) + 1);
            spot.at[1] = Math.max(spot.at[1], high[1]);
            spots.set(key, spot);
        }
        return [...spots.values()].map(({ names, at }) => ({ text: [...names].map(([name, amount]) => (amount > 1 ? `${amount} × ${name}` : name)).join(", "), at }));
    }

    // Gives every thing and animal of the plan its shape, its box, its layer and its step.
    function findThings(structure, steps) {
        return steps.flatMap(({ things = [], number, kind }) => things.map((thing) => {
            const isMob = kind === "mobs";
            Object.assign(thing, { step: number, isMob, shape: shapeOf(structure, thing, isMob), name: isMob ? mobName(thing.entity.id) : thing.item.name });
            thing.layer = Math.max(0, Math.min(structure.height - 1, thing.position[1]));
            thing.bounds = boundsOf(thing);
            thing.lines = boxLines(thing.bounds);
            return thing;
        }));
    }

    Object.assign(App, { findThings, namesOf, mobName, sidesFrom, turnedOver, unfolded });
})();
