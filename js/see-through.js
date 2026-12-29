// Makes the rest of the build see-through in the 3D pictures when it hides what a step is about.
(function () {
    const App = globalThis.App ??= {};
    // A block counts as hidden when less than this much of it can be seen.
    const SEEN = 0.2;
    // This share of the blocks of a step may be hidden before the rest fades.
    const MAY_BE_HIDDEN = 0.1;
    const CHECK_EVERY = 120;
    const FADE_TIME = 200;
    // How much is left of what lies below the step, and of everything beside and above it.
    const BELOW = 0.5, AROUND = 0.16;
    // Seen from the side the layers below get in the way too, so between these angles they fade like the rest.
    const FROM_SIDE = 8, FROM_ABOVE = 25;

    class SeeThrough {
        constructor(build, paper) {
            Object.assign(this, { build, paper, amount: 0, isHidden: false, lastCheck: -Infinity });
        }

        // startsFresh: a new picture shows the right look at once, instead of fading to it.
        setStep(step, high, { startsFresh = false } = {}) {
            const { structure } = this.build;
            const heights = (step?.cells ?? []).map((cell) => structure.position(cell)[1]).filter((y) => y <= high);
            Object.assign(this, { step: heights.length ? step : undefined, high, low: Math.min(...heights), startsFresh });
            this.lookAgain();
        }

        lookAgain() {
            this.needsLook = true;
            this.lastCheck = -Infinity;
        }

        // Once something was hidden the rest stays see-through for this step, so it doesn't flicker while you turn the picture.
        look(viewer, view, { width, height }) {
            if (this.isHidden && !this.needsLook)
                return;
            const wait = this.lastCheck + CHECK_EVERY - performance.now();
            if (wait > 0) {
                clearTimeout(this.timer);
                this.timer = setTimeout(() => viewer.redraw(), wait);
                return;
            }
            const { build, step, high } = this;
            const { hidden, all } = viewer.renderer.countHidden(build.scene, build.alone.scene, view, width / height, { step: step.number, high }, SEEN);
            this.isHidden = all > 0 && hidden / all > MAY_BE_HIDDEN;
            this.needsLook = false;
            this.lastCheck = performance.now();
        }

        get isReady() { return this.step !== undefined && this.build.alone?.step === this.step.number; }

        // Draws the build after this step. Says whether the blocks of the step are already drawn on top.
        draw(viewer, view, size) {
            const { renderer } = viewer;
            const { build, high } = this;
            const isOn = App.seeThrough.isOn && this.step !== undefined;
            if (isOn && this.isReady)
                this.look(viewer, view, size);
            const goal = isOn && this.isHidden ? 1 : 0;
            const now = performance.now();
            if (this.startsFresh && (!isOn || this.isReady) || matchMedia("(prefers-reduced-motion: reduce)").matches) {
                this.amount = goal;
                this.startsFresh = false;
            } else if (this.amount !== goal) {
                const by = Math.min(50, now - (this.lastDraw ?? now)) / FADE_TIME;
                this.amount = goal ? Math.min(1, this.amount + by) : Math.max(0, this.amount - by);
            }
            this.lastDraw = now;
            if (this.amount !== goal)
                viewer.redraw();
            renderer.begin(size.width, size.height, [0, 0, 0, 0]);
            // The very first picture waits for the blocks of the step, which takes a moment.
            if (this.startsFresh)
                return;
            const step = this.step?.number ?? this.shown;
            const isCut = high < build.structure.height - 1;
            if (this.amount === 0) {
                renderer.drawFaces(build.scene, view, { step, high, isCut });
                return;
            }
            const left = (part) => 1 - (1 - part) * this.amount;
            const look = { step, fade: 0.25 * this.amount, fadesAll: true, paper: this.paper };
            const above = Math.max(0, Math.min(1, (viewer.camera.tilt - FROM_SIDE) / (FROM_ABOVE - FROM_SIDE)));
            const isFromAbove = above > 0 && this.low > 0;
            if (isFromAbove)
                renderer.drawFaces(build.scene, view, { ...look, high: this.low - 1, opacity: left(AROUND + (BELOW - AROUND) * above) });
            renderer.drawFaces(build.scene, view, { ...look, low: isFromAbove ? this.low : 0, high, isCut, opacity: left(AROUND) });
            if (this.isReady) {
                renderer.forgetDepth();
                renderer.drawFaces(build.alone.scene, view, { high, opacity: this.amount });
            }
        }
    }

    Object.assign(App, { SeeThrough });
})();
