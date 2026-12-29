// Makes the rest of the build see-through in the 3D pictures, so the blocks of a step stand out.
(function () {
    const App = globalThis.App ??= {};
    const FADE_TIME = 200;
    // How much is left of what lies below the step, and of everything beside and above it.
    const BELOW = 0.5, AROUND = 0.16;
    // Seen from the side the layers below get in the way too, so between these angles they fade like the rest.
    const FROM_SIDE = 8, FROM_ABOVE = 25;

    class SeeThrough {
        constructor(build, paper) {
            Object.assign(this, { build, paper, amount: 0 });
        }

        // startsFresh: a new picture shows the right look at once, instead of fading to it.
        setStep(step, high, { startsFresh = false } = {}) {
            const { structure } = this.build;
            const heights = (step?.cells ?? []).map((cell) => structure.position(cell)[1]).filter((y) => y <= high);
            Object.assign(this, { step: heights.length ? step : undefined, high, low: Math.min(...heights), startsFresh });
        }

        get isReady() { return this.step !== undefined && this.build.alone?.step === this.step.number; }

        // Draws the build after this step. Says whether the blocks of the step are already drawn on top.
        draw(viewer, view, size) {
            const { renderer } = viewer;
            const { build, high } = this;
            const isOn = App.seeThrough.isOn && this.step !== undefined;
            // While the blocks of the next step are being made, it stays as it is.
            const goal = !isOn ? 0 : this.isReady ? 1 : this.amount;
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
