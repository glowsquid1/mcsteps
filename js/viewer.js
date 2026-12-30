// A 3D picture that turns when you drag it.
(function () {
    const App = globalThis.App ??= {};
    const DEGREES_PER_PIXEL = 0.4;
    const TURN_STEP = 15;
    const ZOOM_STEP = 1.25;
    const RAY_STEP = 0.2;
    const NAME_SIZE = 13;
    // How long a redstone tick lasts here, in milliseconds. That's half as fast as in the game: the fastest clocks would flash
    // five times a second there, and more than three is dangerous for people who can't take flashing lights.
    const TICK_TIME = 200;

    class Viewer {
        // paint(renderer, view, size) draws the picture. box() gives the two corners that have to fit, middle() the point it turns around.
        // isShown(x, y, z) says if there is a block to see in that spot. names() gives what to write in the picture, as { text, at }.
        constructor(canvas, renderer, { paint, box, middle, isShown, names, takesScroll = false }) {
            Object.assign(this, { canvas, renderer, paint, box, middle, isShown, names });
            this.camera = new App.Camera({ turn: 35, tilt: 35 });
            this.zoomBy = 1;
            this.moved = [0, 0, 0];
            this.pointers = new Map();
            canvas.tabIndex = 0;
            this.takeScroll(takesScroll);
            canvas.addEventListener("pointerdown", (event) => this.press(event));
            canvas.addEventListener("pointermove", (event) => this.move(event));
            for (const name of ["pointerup", "pointercancel"])
                canvas.addEventListener(name, (event) => this.pointers.delete(event.pointerId));
            canvas.addEventListener("keydown", (event) => this.key(event));
            canvas.addEventListener("contextmenu", (event) => event.preventDefault());
            canvas.addEventListener("wheel", (event) => this.wheel(event), { passive: false });
            this.observer = new ResizeObserver(() => this.redraw());
            this.observer.observe(canvas);
        }

        // Without this, scrolling and swiping over the picture move the page.
        takeScroll(takesScroll) {
            this.takesScroll = takesScroll;
            this.canvas.style.touchAction = takesScroll ? "none" : "pan-y";
        }

        wheel(event) {
            if (!this.takesScroll)
                return;
            event.preventDefault();
            this.zoom(event.deltaY < 0 ? 1.12 : 1 / 1.12);
        }

        press(event) {
            this.canvas.setPointerCapture(event.pointerId);
            this.pointers.set(event.pointerId, [event.clientX, event.clientY]);
        }

        move(event) {
            const last = this.pointers.get(event.pointerId);
            if (!last)
                return;
            const now = [event.clientX, event.clientY];
            const others = [...this.pointers].filter(([id]) => id !== event.pointerId).map(([, place]) => place);
            const [dx, dy] = [now[0] - last[0], now[1] - last[1]];
            this.pointers.set(event.pointerId, now);
            if (others.length === 1) {
                const apart = (place) => Math.hypot(place[0] - others[0][0], place[1] - others[0][1]);
                this.zoomBy *= apart(now) / Math.max(1, apart(last));
                this.shift(dx / 2, dy / 2);
            } else if (event.buttons === 2 || event.shiftKey)
                this.shift(dx, dy);
            else
                this.turn(dx * DEGREES_PER_PIXEL, dy * DEGREES_PER_PIXEL);
            this.redraw();
        }

        shift(dx, dy) {
            const { right, up } = this.camera.axes();
            const ratio = this.canvas.width / Math.max(1, this.canvas.clientWidth);
            this.moved = this.moved.map((value, axis) => value + (up[axis] * dy - right[axis] * dx) * ratio / this.camera.zoom);
            this.lookAtBlock();
        }

        // After moving, turns around the block in the middle of the picture. Going nearer or further changes nothing you see.
        lookAtBlock() {
            const { forward } = this.camera.axes();
            const middle = this.middle();
            const from = middle.map((value, axis) => value + this.moved[axis]);
            const far = Math.hypot(...this.moved) + 2 * this.reach;
            const goTo = (distance) => { this.moved = this.moved.map((value, axis) => value + forward[axis] * distance); };
            for (let distance = -far; distance <= far; distance += RAY_STEP) {
                if (this.isShown(...from.map((value, axis) => Math.floor(value + forward[axis] * distance)))) {
                    goTo(distance);
                    return;
                }
            }
            // Nothing there, so stay at the height of the middle, unless you look at it from the side.
            if (Math.abs(forward[1]) > 0.3)
                goTo(-this.moved[1] / forward[1]);
        }

        // The side of the build that faces you follows: right and down are positive.
        turn(across, down) {
            this.camera.turn = (this.camera.turn + across) % 360;
            this.camera.tilt = Math.max(-90, Math.min(90, this.camera.tilt + down));
            this.redraw();
        }

        zoom(by) {
            this.zoomBy = Math.max(0.3, Math.min(40, this.zoomBy * by));
            this.redraw();
        }

        reset() {
            Object.assign(this.camera, { turn: 35, tilt: 35 });
            this.zoomBy = 1;
            this.moved = [0, 0, 0];
            this.redraw();
        }

        key(event) {
            const actions = {
                ArrowLeft: () => this.turn(-TURN_STEP, 0), ArrowRight: () => this.turn(TURN_STEP, 0), ArrowUp: () => this.turn(0, -TURN_STEP), ArrowDown: () => this.turn(0, TURN_STEP),
                "+": () => this.zoom(ZOOM_STEP), "=": () => this.zoom(ZOOM_STEP), "-": () => this.zoom(1 / ZOOM_STEP)
            };
            if (!actions[event.key] || event.ctrlKey || event.altKey || event.metaKey)
                return;
            event.preventDefault();
            event.stopPropagation();
            actions[event.key]();
        }

        redraw() {
            if (this.isWaiting)
                return;
            this.isWaiting = true;
            requestAnimationFrame(() => { this.isWaiting = false; this.draw(); });
        }

        draw() {
            const { canvas, renderer, camera } = this;
            const ratio = Math.min(2, globalThis.devicePixelRatio || 1) * (canvas.clientWidth < 700 ? 1.5 : 1);
            const width = Math.min(renderer.maxSize, Math.round(canvas.clientWidth * ratio));
            const height = Math.min(renderer.maxSize, Math.round(canvas.clientHeight * ratio));
            if (!width || !height || renderer.isLost || this.isClosed)
                return;
            if (canvas.width !== width || canvas.height !== height)
                Object.assign(canvas, { width, height });
            const box = this.box();
            camera.fitAround(box, this.middle(), width, height);
            camera.zoom *= this.zoomBy;
            camera.center = camera.center.map((value, axis) => value + this.moved[axis]);
            const view = camera.matrix(width, height, 2 * this.reach + 20);
            this.paintNow(view, { width, height, ratio });
            this.writeNames(renderer.copyTo(canvas), view, { width, height, ratio });
        }

        // Shows the clocks at this moment, and comes back when one of them goes on or off.
        paintNow(view, size) {
            const { renderer } = this;
            const now = performance.now();
            const isStill = matchMedia("(prefers-reduced-motion: reduce)").matches;
            Object.assign(renderer, { tick: isStill ? undefined : Math.floor(now / TICK_TIME), wait: Infinity });
            this.paint(renderer, view, size);
            clearTimeout(this.timer);
            if (renderer.wait < Infinity)
                this.comeBack((renderer.tick + renderer.wait) * TICK_TIME - now);
            renderer.tick = undefined;
        }

        // While the picture is scrolled out of sight, nothing has to be drawn.
        comeBack(time) {
            this.timer = setTimeout(() => {
                const { top, bottom } = this.canvas.getBoundingClientRect();
                if (bottom < 0 || top > innerHeight)
                    this.comeBack(TICK_TIME);
                else
                    this.redraw();
            }, time);
        }

        // A name that would cover another one is left out. Turning or zooming in shows it.
        writeNames(context, view, { width, height, ratio }) {
            const names = this.names?.() ?? [];
            if (names.length === 0)
                return;
            const { text: color, paper } = App.colors();
            const tall = NAME_SIZE * 1.7 * ratio;
            const taken = [];
            Object.assign(context, { font: `${NAME_SIZE * ratio}px ${getComputedStyle(this.canvas).fontFamily}`, textAlign: "center", textBaseline: "middle" });
            for (const { text, at: [x, y, z] } of names) {
                const across = (view[0] * x + view[4] * y + view[8] * z + view[12] + 1) / 2 * width;
                const down = (1 - (view[1] * x + view[5] * y + view[9] * z + view[13])) / 2 * height - tall * 0.8;
                const wide = context.measureText(text).width + tall * 0.7;
                if (taken.some((other) => Math.abs(other.across - across) < (other.wide + wide) / 2 && Math.abs(other.down - down) < tall))
                    continue;
                taken.push({ across, down, wide });
                context.fillStyle = color;
                context.fillRect(across - wide / 2 - ratio, down - tall / 2 - ratio, wide + 2 * ratio, tall + 2 * ratio);
                context.fillStyle = paper;
                context.fillRect(across - wide / 2, down - tall / 2, wide, tall);
                context.fillStyle = color;
                context.fillText(text, across, down);
            }
        }

        close() {
            clearTimeout(this.timer);
            this.isClosed = true;
            this.observer.disconnect();
        }
    }

    Object.assign(App, { Viewer });
})();
