// The whole build in 3D, with a slider that goes through the steps.
(function () {
    const App = globalThis.App ??= {};
    const { make } = App;
    const LEFT = -45;
    const LINE_WIDTH = 1.5;

    // Something you can turn on and off. The browser remembers it, and the same choice counts everywhere.
    function rememberedChoice(name) {
        const key = `structure-guide:${name}`;
        const choice = {
            isOn: true,
            change(isOn) {
                choice.isOn = isOn;
                try {
                    localStorage.setItem(key, isOn ? "on" : "off");
                } catch { /* Then it just isn't remembered. */ }
            }
        };
        try {
            choice.isOn = localStorage.getItem(key) !== "off";
        } catch { /* Private windows can block this. */ }
        return choice;
    }

    // Whether the 3D pictures also show everything built earlier.
    const previous = rememberedChoice("previous");
    // Whether there are lines around the blocks of a step, in the 3D pictures and on the map.
    const viewLines = rememberedChoice("lines-3d");
    const mapLines = rememberedChoice("lines-map");

    // Whether the rest fades when it hides the blocks of a step.
    const seeThrough = rememberedChoice("see-through");

    function choiceSwitch(choice, text, onChange) {
        const input = make("input", { type: "checkbox", role: "switch", className: "switch", checked: choice.isOn });
        const note = make("span", { className: "quiet" });
        input.addEventListener("change", () => {
            choice.change(input.checked);
            onChange();
        });
        const element = make("label", { className: "tick choice" }, input, make("span", {}, text, note));
        const allow = (isAllowed, reason) => {
            input.disabled = !isAllowed;
            note.textContent = isAllowed ? "" : ` (${reason})`;
        };
        return { element, allow };
    }

    const previousSwitch = (onChange) => choiceSwitch(previous, "Show previous layers", onChange);
    const linesSwitch = (choice, onChange) => choiceSwitch(choice, "Show lines around the blocks", onChange);

    const seeThroughSwitch = (onChange) => choiceSwitch(seeThrough, "See through what's in the way", onChange);

    function viewButtons(viewer) {
        const button = (text, label, action) => make("button", { type: "button", className: "button small", "aria-label": label, onclick: action }, text);
        return make("div", { className: "view-buttons" }, button("Turn left", "Turn the picture left", () => viewer.turn(LEFT, 0)), button("Turn right", "Turn the picture right", () => viewer.turn(-LEFT, 0)),
            button("+", "Zoom in", () => viewer.zoom(1.3)), button("−", "Zoom out", () => viewer.zoom(1 / 1.3)), button("Reset", "Put the picture back as it was", () => viewer.reset()), fullButton(viewer));
    }

    // Makes the picture and its buttons fill the screen. Where the browser has no full screen, like on an iPhone, they fill the window.
    function fullButton(viewer) {
        const button = make("button", { type: "button", className: "button small" }, "Full screen");
        const tookScroll = viewer.takesScroll;
        let box;
        let isNative = false;
        const onKey = (event) => {
            if (event.key === "Escape") {
                event.preventDefault();
                leave();
            } else if (!event.target.matches?.("input[type=range]"))
                viewer.key(event);
        };
        // The browser can still be busy leaving full screen from before, so only listen once this one has started.
        const onChange = () => {
            if (document.fullscreenElement === box)
                isNative = true;
            else if (isNative)
                leave();
        };
        const leave = () => {
            if (!box)
                return;
            const left = box;
            box = undefined;
            document.removeEventListener("keydown", onKey, true);
            document.removeEventListener("fullscreenchange", onChange);
            left.classList.remove("is-full");
            button.textContent = "Full screen";
            viewer.takeScroll(tookScroll);
            if (document.fullscreenElement === left)
                document.exitFullscreen().catch(() => {});
            button.focus({ preventScroll: true });
            button.scrollIntoView({ block: "nearest" });
        };
        const enter = () => {
            const opened = box = button.closest(".step-view, .view-page");
            isNative = false;
            box.classList.add("is-full");
            button.textContent = "Close full screen";
            viewer.takeScroll(true);
            document.addEventListener("keydown", onKey, true);
            document.addEventListener("fullscreenchange", onChange);
            viewer.canvas.focus({ preventScroll: true });
            box.requestFullscreen?.().then(() => box !== opened && document.exitFullscreen(), () => {}).catch(() => {});
        };
        button.addEventListener("click", () => (box ? leave() : enter()));
        return button;
    }

    const middleOf = ([low, high]) => low.map((value, axis) => (value + high[axis]) / 2);

    class ViewPage {
        constructor(build) {
            this.build = build;
        }

        show() {
            const { build } = this;
            if (!build.renderer)
                return make("div", { className: "page" }, make("h2", {}, "No 3D here"), make("p", {}, "This browser has WebGL turned off, so it can't draw in 3D. The lists and the maps in the guide still work."));
            const { steps } = build.plan;
            let shown = steps.length;
            const top = build.structure.height - 1;
            const whole = build.boxOfLayers(0, top);
            let highest = top;
            // With the top cut off you look at one layer, so it turns around that one. The box keeps its size, so the zoom stays.
            const middle = () => middleOf(highest === top ? whole : build.boxOfLayers(highest, highest));
            const box = () => whole.map((corner) => corner.map((value, axis) => value + middle()[axis] - middleOf(whole)[axis]));
            const colors = App.colors();
            const isCut = () => highest < top;
            const hasStep = () => shown < steps.length && steps[shown - 1].cells.length > 0;
            // Without what was built before, it shows one layer when the top is cut off, and otherwise one step.
            const isAlone = () => !previous.isOn && (isCut() || hasStep());
            let lines = [];
            const rest = new App.SeeThrough(build, colors.paperNumbers);
            const canvas = make("canvas", { className: "view big", role: "img", "aria-label": "The whole build in 3D. Arrow keys turn it, plus and minus zoom." });
            this.viewer = new App.Viewer(canvas, build.renderer, {
                takesScroll: true, box, middle, isShown: (x, y, z) => {
                    const cell = build.structure.index(x, y, z);
                    return y <= highest && (isAlone() ? isCut() ? y === highest && build.isPlaced(cell, shown) : steps[shown - 1].cells.includes(cell) : build.isPlaced(cell, shown));
                },
                paint: (renderer, view, { width, height, ratio }) => {
                    if (!isAlone())
                        rest.draw(this.viewer, view, { width, height });
                    else {
                        renderer.begin(width, height, [0, 0, 0, 0]);
                        if (isCut())
                            renderer.drawFaces(build.scene, view, { step: shown, low: highest, high: highest, isCut: true });
                        else if (build.alone?.step === shown)
                            renderer.drawFaces(build.alone.scene, view, {});
                    }
                    if (viewLines.isOn)
                        renderer.drawLines(lines, view, steps[shown - 1]?.kind === "water" ? colors.waterNumbers : colors.accentNumbers, LINE_WIDTH * ratio);
                }
            });
            this.viewer.reach = build.reach;
            this.viewer.onReset = () => rest.lookAgain();
            const stepText = make("output", {});
            const layerText = make("output", {});
            const layerOf = (cell) => build.structure.position(cell)[1];
            const update = async () => {
                const isStepAlone = isAlone() && !isCut();
                stepText.textContent = shown === steps.length ? "finished" : `${isStepAlone ? "only" : "after"} step ${shown}: ${App.stepTitle(steps[shown - 1]).toLowerCase()}`;
                layerText.textContent = isCut() ? `${isAlone() ? "only" : "up to"} ${build.layerText(highest).toLowerCase()}` : "all layers";
                choice.allow(isCut() || hasStep(), "first pick a step or layer below");
                lineChoice.allow(hasStep(), "first pick a step below");
                restChoice.allow(hasStep() && previous.isOn, hasStep() ? "only with previous layers" : "first pick a step below");
                rest.shown = shown;
                rest.setStep(hasStep() ? steps[shown - 1] : undefined, highest);
                lines = hasStep() ? App.outline(build.structure, steps[shown - 1].cells.filter((cell) => (isAlone() && isCut() ? layerOf(cell) === highest : layerOf(cell) <= highest))) : [];
                this.viewer.redraw();
                if (isStepAlone || hasStep()) {
                    await build.showAlone(steps[shown - 1]);
                    this.viewer.redraw();
                }
            };
            const choice = previousSwitch(() => update());
            const lineChoice = linesSwitch(viewLines, () => this.viewer.redraw());
            const restChoice = seeThroughSwitch(() => update());
            update();
            const slider = (label, max, value, output, onInput) => make("label", { className: "slider" }, make("span", {}, label, " ", output), make("input", { type: "range", min: 1, max, value, oninput: (event) => { onInput(Number(event.target.value)); update(); } }));
            return make("div", { className: "page view-page" }, canvas,
                make("div", { className: "view-controls" }, make("div", { className: "choices" }, choice.element, lineChoice.element, restChoice.element), viewButtons(this.viewer),
                    slider("Build", Math.max(1, steps.length), steps.length, stepText, (value) => { shown = value; }),
                    slider("Cut off at", build.structure.height, build.structure.height, layerText, (value) => { highest = value - 1; }),
                    make("p", { className: "quiet" }, "Drag to turn, scroll or pinch to zoom, hold Shift or use the right mouse button to move. When you pick a step, you can show lines around its blocks.")));
        }

        hide() {
            this.viewer?.close();
        }
    }

    Object.assign(App, { ViewPage, viewButtons, middleOf, previous, viewLines, mapLines, seeThrough, previousSwitch, linesSwitch, seeThroughSwitch, LINE_WIDTH });
})();
