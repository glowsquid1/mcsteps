// Plays how the build goes up, a few blocks at a time, in the order of the guide.
(function () {
    const App = globalThis.App ??= {};
    // The film is cut into this many moments at most. Every moment adds a few blocks.
    const MOST_MOMENTS = 1200;
    const BLOCKS_PER_SECOND = 10, SHORTEST = 6, LONGEST = 20;
    // After a hiccup it goes on from where it was, instead of jumping.
    const LONGEST_FRAME = 100;

    // The moment at which every block, all water and every minecart appears. ends: the last moment of every step.
    function momentsOf({ steps, stepOf, waterStepOf }) {
        const placed = steps.map(({ number, cells, flow = [] }) => cells.concat(flow).filter((cell) => stepOf[cell] === number || waterStepOf[cell] === number));
        const put = steps.map((step) => (step.things ?? []).filter(({ shape }) => shape));
        const total = placed.concat(put).reduce((sum, list) => sum + list.length, 0);
        const last = Math.max(1, Math.min(total, MOST_MOMENTS));
        const blocks = new Int32Array(stepOf.length).fill(-1), water = new Int32Array(stepOf.length).fill(-1);
        const things = [];
        const ends = [0];
        let count = 0;
        const next = () => 1 + Math.floor(count++ * last / total);
        steps.forEach(({ number }, i) => {
            for (const cell of placed[i]) {
                const moment = next();
                if (stepOf[cell] === number)
                    blocks[cell] = moment;
                if (waterStepOf[cell] === number)
                    water[cell] = moment;
            }
            things.push(...put[i].map((thing) => ({ ...thing, step: next() })));
            ends[number] = Math.max(ends[number - 1] ?? 0, count && 1 + Math.floor((count - 1) * last / total));
        });
        // What no step places, like water that flows in by itself, comes at the end.
        for (let cell = 0; cell < stepOf.length; cell++) {
            if (stepOf[cell] >= 0 && blocks[cell] < 0)
                blocks[cell] = ends[stepOf[cell]] || last;
            if (waterStepOf[cell] >= 0 && water[cell] < 0)
                water[cell] = ends[waterStepOf[cell]] || last;
        }
        return { blocks, water, things, ends, last, total };
    }

    class Timelapse {
        // onChange: called whenever there is something new to draw.
        constructor(build, onChange) {
            Object.assign(this, { build, onChange, at: 0, slowness: 1, isOpen: false, isPlaying: false, isReady: false });
        }

        get isFinished() { return this.isReady && this.at >= this.last; }

        // The step it's at.
        get step() { return this.isFinished ? this.build.plan.steps.length : Math.max(1, this.ends.findIndex((end) => end >= this.at)); }

        async prepare() {
            const { structure, plan, renderer } = this.build;
            const { blocks, water, things, ends, last, total } = momentsOf(plan);
            const glowsFrom = (cell) => {
                const from = plan.glowsFrom.get(cell)?.from ?? 0;
                return from > plan.stepOf[cell] ? ends[from] : 0;
            };
            const scene = await renderer.structureScene(structure, blocks, water, glowsFrom, undefined, things.concat(this.build.signs.map((sign) => ({ ...sign, step: blocks[sign.cell] }))));
            if (this.isClosed) {
                renderer.forget(scene);
                return;
            }
            Object.assign(this, { scene, ends, last, isReady: true, seconds: Math.max(SHORTEST, Math.min(LONGEST, total / BLOCKS_PER_SECOND)) });
        }

        async play() {
            Object.assign(this, { isOpen: true, isPlaying: true });
            this.onChange();
            if (!this.isReady)
                await (this.preparing ??= this.prepare());
            if (this.isClosed || !this.isPlaying)
                return;
            if (this.isFinished)
                this.at = 0;
            this.lastFrame = undefined;
            cancelAnimationFrame(this.frame);
            this.frame = requestAnimationFrame((now) => this.tick(now));
        }

        tick(now) {
            const share = Math.min(LONGEST_FRAME, now - (this.lastFrame ?? now)) / (1000 * this.seconds * this.slowness);
            this.lastFrame = now;
            this.at = Math.min(this.last, this.at + share * this.last);
            this.isPlaying = !this.isFinished;
            this.onChange(share);
            if (this.isPlaying)
                this.frame = requestAnimationFrame((later) => this.tick(later));
        }

        pause() {
            cancelAnimationFrame(this.frame);
            this.isPlaying = false;
            this.onChange();
        }

        // Back to the normal picture.
        leave() {
            cancelAnimationFrame(this.frame);
            Object.assign(this, { isOpen: false, isPlaying: false, at: 0 });
        }

        draw(view, cut) {
            if (this.isReady)
                this.build.renderer.drawFaces(this.scene, view, { step: Math.floor(this.at), ...cut });
        }

        close() {
            this.leave();
            this.isClosed = true;
            if (this.scene)
                this.build.renderer.forget(this.scene);
        }
    }

    Object.assign(App, { Timelapse, momentsOf });
})();
