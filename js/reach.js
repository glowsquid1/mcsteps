// Works out where a player can still get to while the build grows: is there a place to stand, and a straight line to the spot?
(function () {
    const App = globalThis.App ??= {};
    const DOWN = 0, UP = 1;
    // How far a player reaches from the eyes, and how high those are, standing and sneaking.
    const ARM = 4.5;
    const EYES = [1.62, 1.27];
    // Where the middle of a player can be inside one block.
    const STANDS = [[0.5, 0.5], [0.3, 0.3], [0.7, 0.3], [0.3, 0.7], [0.7, 0.7]];
    // Spots on a side that you can aim at.
    const AIMS = [[0.5, 0.5], [0.15, 0.15], [0.85, 0.15], [0.15, 0.85], [0.85, 0.85]];
    const JUST_INSIDE = 0.02;
    const FIRST_TRIES = 30;
    // Free room around the build to walk in. The build stands on the ground.
    const ROOM = 5;

    // The places in reach of a block, nearest first.
    const NEARBY = [];
    for (let x = -4; x <= 4; x++) {
        for (let y = -6; y <= 4; y++) {
            for (let z = -4; z <= 4; z++) {
                if (Math.hypot(Math.max(0, Math.abs(x) - 1), Math.max(0, Math.abs(y + 1) - 1), Math.max(0, Math.abs(z) - 1)) <= ARM)
                    NEARBY.push([x, y, z]);
            }
        }
    }
    NEARBY.sort((a, b) => Math.hypot(a[0], a[1] + 1, a[2]) - Math.hypot(b[0], b[1] + 1, b[2]));

    class Reach {
        // isThere(cell) says if a block is there at first. blocks(cell) says if you can't walk or click through that block.
        constructor(structure, isThere, blocks) {
            const { width, height, depth } = structure;
            Object.assign(this, { structure, blocks, w: width + 2 * ROOM, h: height + ROOM + 1, d: depth + 2 * ROOM });
            this.open = new Uint8Array(this.w * this.h * this.d).fill(1);
            this.canStand = new Uint8Array(this.open.length);
            this.seenIn = new Uint32Array(this.open.length);
            this.search = 0;
            for (let x = 0; x < this.w; x++) {
                for (let z = 0; z < this.d; z++)
                    this.open[this.at(x, 0, z)] = 0;
            }
            for (let cell = 0; cell < structure.volume; cell++) {
                if (isThere(cell) && blocks(cell))
                    this.open[this.placeOf(cell)] = 0;
            }
            this.walkFrom([this.at(0, 1, 0)]);
        }

        // The ground is at 0 here, so everything is one higher.
        at(x, y, z) {
            return (x * this.h + y) * this.d + z;
        }

        placeOf(cell) {
            const [x, y, z] = this.structure.position(cell);
            return this.at(x + ROOM, y + 1, z + ROOM);
        }

        fits(place) {
            const y = Math.floor(place / this.d) % this.h;
            return y > 0 && y < this.h - 1 && this.open[place] === 1 && this.open[place + this.d] === 1;
        }

        *beside(place) {
            const x = Math.floor(place / (this.h * this.d)), z = place % this.d;
            yield place + this.d;
            yield place - this.d;
            if (x < this.w - 1) yield place + this.h * this.d;
            if (x > 0) yield place - this.h * this.d;
            if (z < this.d - 1) yield place + 1;
            if (z > 0) yield place - 1;
        }

        walkFrom(starts) {
            const queue = [...new Set(starts)].filter((place) => !this.canStand[place] && this.fits(place));
            queue.forEach((place) => { this.canStand[place] = 1; });
            for (let i = 0; i < queue.length; i++) {
                for (const next of this.beside(queue[i])) {
                    if (!this.canStand[next] && this.fits(next)) {
                        this.canStand[next] = 1;
                        queue.push(next);
                    }
                }
            }
            return queue;
        }

        // Going back in time: these blocks aren't there yet, so there may be more room. Gives back where.
        takeAway(cells) {
            const places = cells.filter((cell) => this.blocks(cell)).map((cell) => this.placeOf(cell));
            places.forEach((place) => { this.open[place] = 1; });
            const starts = places.flatMap((place) => [place, place - this.d]).filter((place) => this.fits(place) && [...this.beside(place)].some((next) => this.canStand[next]));
            return [...places, ...this.walkFrom(starts)];
        }

        // Whether any of these places is close enough to matter for this spot.
        isNear(cell, places) {
            if (places.length === 0)
                return false;
            const [x, y, z] = this.structure.position(cell);
            return places.some((place) => Math.abs(Math.floor(place / (this.h * this.d)) - x - ROOM) <= ROOM && Math.abs(Math.floor(place / this.d) % this.h - y - 1) <= ROOM + 1 && Math.abs(place % this.d - z - ROOM) <= ROOM);
        }

        // Whether you could click this spot if one block next to it wasn't there.
        wouldOpen(lid, cell, sides) {
            const place = this.placeOf(lid);
            this.open[place] = 1;
            const isOpen = this.canClick(cell, sides);
            this.open[place] = 0;
            return isOpen;
        }

        // Whether you can click a spot. sides: the sides of the spot you have to click from inside it, to place something there.
        // Without them you click what is in the spot itself, from outside.
        canClick(cell, sides) {
            const [x, y, z] = this.structure.position(cell);
            const [tx, ty, tz] = [x + ROOM, y + 1, z + ROOM];
            const target = this.at(tx, ty, tz);
            if (sides ? !this.open[target] : ![...this.beside(target)].some((next) => this.open[next]))
                return false;
            const aims = this.aimsAt([tx, ty, tz], target, sides);
            if (aims.length === 0)
                return false;
            let hasSearched = false;
            for (let i = 0; i < NEARBY.length; i++) {
                // A straight line only runs through open spots. Knowing those saves trying every place that can't work.
                if (i === FIRST_TRIES) {
                    hasSearched = true;
                    if (!this.searchAround(target, [tx, ty, tz]))
                        return false;
                }
                const [dx, dy, dz] = NEARBY[i];
                const [px, py, pz] = [tx + dx, ty + dy, tz + dz];
                if (px < 0 || pz < 0 || py < 1 || px >= this.w || pz >= this.d || py >= this.h - 1 || !this.canStand[this.at(px, py, pz)] || hasSearched && this.seenIn[this.at(px, py + 1, pz)] !== this.search)
                    continue;
                // You can't put a block where you stand.
                if (sides && dx === 0 && dz === 0 && (dy === 0 || dy === -1) && this.blocks(cell))
                    continue;
                for (const [sx, sz] of STANDS) {
                    for (const height of EYES) {
                        const eye = [px + sx, py + height, pz + sz];
                        if (aims.some((aim) => this.sees(eye, aim, target)))
                            return true;
                    }
                }
            }
            return false;
        }

        // Marks the open spots around a target that are connected to it, and says if a player's head can be in one of them.
        searchAround(target, [tx, ty, tz]) {
            this.search++;
            this.seenIn[target] = this.search;
            let hasPlace = false;
            const queue = [target];
            for (const place of queue) {
                hasPlace ||= this.canStand[place - this.d] === 1;
                for (const next of this.beside(place)) {
                    if (this.seenIn[next] === this.search || !this.open[next])
                        continue;
                    const isNear = Math.abs(Math.floor(next / (this.h * this.d)) - tx) <= ROOM && Math.abs(Math.floor(next / this.d) % this.h - ty) <= ROOM && Math.abs(next % this.d - tz) <= ROOM;
                    if (!isNear)
                        continue;
                    this.seenIn[next] = this.search;
                    queue.push(next);
                }
            }
            return hasPlace;
        }

        aimsAt(corner, target, sides) {
            const aims = [];
            for (const side of sides ?? [0, 1, 2, 3, 4, 5]) {
                const axis = side < 2 ? 1 : side < 4 ? 2 : 0;
                const isFar = side === UP || side === 3 || side === 5;
                if (!sides && !this.open[target + (axis === 1 ? this.d : axis === 2 ? 1 : this.h * this.d) * (isFar ? 1 : -1)])
                    continue;
                for (const [a, b] of AIMS) {
                    const point = [0, 0, 0];
                    point[axis] = isFar ? 1 - JUST_INSIDE : JUST_INSIDE;
                    point[(axis + 1) % 3] = a;
                    point[(axis + 2) % 3] = b;
                    aims.push({ point: point.map((value, i) => value + corner[i]), axis, isFar, fromInside: Boolean(sides) });
                }
            }
            return aims;
        }

        // Follows the line from the eyes block by block.
        sees(eye, { point, axis, isFar, fromInside }, target) {
            const way = point.map((value, i) => value - eye[i]);
            // From inside you look at the far end of the spot, from outside at the near end.
            if (way[axis] === 0 || way[axis] > 0 !== (isFar === fromInside) || Math.hypot(...way) > ARM)
                return false;
            const now = eye.map(Math.floor);
            const move = way.map(Math.sign);
            const each = way.map((value) => Math.abs(1 / value));
            const next = way.map((value, i) => (value === 0 ? Infinity : (value > 0 ? now[i] + 1 - eye[i] : eye[i] - now[i]) * each[i]));
            for (;;) {
                const place = this.at(...now);
                if (place === target)
                    return true;
                if (!this.open[place])
                    return false;
                const i = next[0] < next[1] ? (next[0] < next[2] ? 0 : 2) : next[1] < next[2] ? 1 : 2;
                if (next[i] > 1)
                    return false;
                now[i] += move[i];
                next[i] += each[i];
            }
        }
    }

    Object.assign(App, { Reach });
})();
