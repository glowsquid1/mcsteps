// The whole build in 3D, with a slider that goes through the steps.
(function () {
    const App = globalThis.App ??= {};
    const { make, t, later } = App;
    const LEFT = -45;
    const LINE_WIDTH = 1.5;
    // How many times longer than normal the timelapse takes.
    const SPEEDS = [[later("Slow"), 2], [later("Normal"), 1], [later("Fast"), 0.5]];
    // How long the finished build stays on a clean screen before the buttons come back.
    const END_WAIT = 4000;
    // Pressing and letting go within this many pixels is a click, not a drag.
    const CLICK_SLACK = 5;
    const TIP_WAIT = 300, TIP_GAP = 8;
    const LINES_TIP = later("Draws lines around the blocks of this step, so they're easy to spot.");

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
    // Whether the blocks on the map have the number they have in the list.
    const mapNumbers = rememberedChoice("numbers-map");

    const spin = rememberedChoice("spin");

    // Whether everything but the blocks of a step fades.
    const seeThrough = rememberedChoice("see-through");

    // A short explanation that shows when you point at something or reach it with the keyboard. Touch screens get a "?" to tap.
    let tips = 0;
    let hideOpenTip;
    function withTip(element, input, text) {
        const tip = make("span", { className: "tip", role: "tooltip", id: `tip-${++tips}`, hidden: true }, text);
        const ask = make("button", { type: "button", className: "ask", "aria-label": t("What does this do?"), "aria-describedby": tip.id }, "?");
        const box = make("div", { className: "with-tip" }, element, ask, tip);
        let timer;
        const show = () => {
            hideOpenTip?.();
            hideOpenTip = hide;
            tip.hidden = false;
            const [from, own] = [box.getBoundingClientRect(), tip.getBoundingClientRect()];
            const above = from.top - own.height - TIP_GAP;
            tip.style.left = `${Math.max(TIP_GAP, Math.min(from.left, document.documentElement.clientWidth - own.width - TIP_GAP))}px`;
            tip.style.top = `${above < TIP_GAP ? from.bottom + TIP_GAP : above}px`;
            for (const [name, isCapture] of [["scroll", true], ["pointerdown", true], ["keydown", true]])
                addEventListener(name, leave, isCapture);
        };
        const hide = () => {
            clearTimeout(timer);
            tip.hidden = true;
            for (const name of ["scroll", "pointerdown", "keydown"])
                removeEventListener(name, leave, true);
        };
        const leave = (event) => {
            if (event.type === "keydown" && event.key !== "Escape" || event.type === "pointerdown" && ask.contains(event.target))
                return;
            // Escape closes only the explanation, not the full screen behind it.
            if (event.type === "keydown") {
                event.preventDefault();
                event.stopImmediatePropagation();
            }
            hide();
        };
        box.addEventListener("pointerenter", (event) => {
            if (event.pointerType === "mouse")
                timer = setTimeout(show, TIP_WAIT);
        });
        box.addEventListener("pointerleave", (event) => event.pointerType === "mouse" && hide());
        input.addEventListener("focus", () => input.matches(":focus-visible") && show());
        box.addEventListener("focusout", hide);
        ask.addEventListener("click", () => (tip.hidden ? show() : hide()));
        input.setAttribute("aria-describedby", tip.id);
        return box;
    }

    function choiceSwitch(choice, text, onChange, tip) {
        const input = make("input", { type: "checkbox", role: "switch", className: "switch", checked: choice.isOn });
        const note = make("span", { className: "quiet" });
        input.addEventListener("change", () => {
            choice.change(input.checked);
            onChange();
        });
        const label = make("label", { className: "tick choice" }, input, make("span", {}, text, note));
        const element = tip ? withTip(label, input, tip) : label;
        const allow = (isAllowed, reason) => {
            input.disabled = !isAllowed;
            note.textContent = isAllowed ? "" : ` (${reason})`;
        };
        return { element, allow };
    }

    const previousSwitch = (onChange, tip = t("Shows everything you built before. Turn it off to see only this step.")) => choiceSwitch(previous, t("Show previous layers"), onChange, tip);
    const linesSwitch = (choice, onChange, tip) => choiceSwitch(choice, t("Show lines around the blocks"), onChange, tip && t(tip));

    const numbersSwitch = (onChange) => choiceSwitch(mapNumbers, t("Show the numbers"), onChange, t("The numbers are the same as in the list."));

    const seeThroughSwitch = (onChange) => choiceSwitch(seeThrough, t("See through the other blocks"), onChange, t("Fades everything except the blocks of this step, so you can see where they go."));

    function viewButtons(viewer) {
        const button = (text, label, action) => make("button", { type: "button", className: "button small", "aria-label": label, onclick: action }, text);
        return make("div", { className: "view-buttons" }, button(t("Turn left"), t("Turn the picture left"), () => viewer.turn(LEFT, 0)), button(t("Turn right"), t("Turn the picture right"), () => viewer.turn(-LEFT, 0)),
            button("+", t("Zoom in"), () => viewer.zoom(1.3)), button("−", t("Zoom out"), () => viewer.zoom(1 / 1.3)), button(t("Reset"), t("Put the picture back as it was"), () => viewer.reset()), fullButton(viewer));
    }

    // Makes the picture and its buttons fill the screen. Where the browser has no full screen, like on an iPhone, they fill the window.
    function fullButton(viewer) {
        const button = make("button", { type: "button", className: "button small" }, t("Full screen"));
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
            button.textContent = t("Full screen");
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
            button.textContent = t("Close full screen");
            viewer.takeScroll(true);
            document.addEventListener("keydown", onKey, true);
            document.addEventListener("fullscreenchange", onChange);
            viewer.canvas.focus({ preventScroll: true });
            box.requestFullscreen?.().then(() => box !== opened && document.exitFullscreen(), () => {}).catch(() => {});
        };
        button.addEventListener("click", () => (box ? leave() : enter()));
        return button;
    }

    // The buttons that play the build. In full screen every button hides while it plays, so it looks clean in a video.
    function filmControls(film, viewer, page) {
        const { canvas } = viewer;
        let isSpinning = false;
        let pressedAt;
        let timer;
        const button = make("button", { type: "button", className: "button main play", onclick: () => toggle() });
        const speeds = SPEEDS.map(([name, slowness]) => make("button", { type: "button", className: "button small", onclick: () => { film.slowness = slowness; show(); } }, t(name)));
        const hideButtons = (isHidden) => {
            clearTimeout(timer);
            page().classList.toggle("is-clean", isHidden);
        };
        const show = () => {
            button.textContent = film.isPlaying ? film.isReady ? t("Pause") : t("Getting ready...") : film.isOpen && !film.isFinished ? t("Play on") : film.isOpen ? t("Play again") : t("Play timelapse");
            speeds.forEach((speed, i) => speed.setAttribute("aria-pressed", String(SPEEDS[i][1] === film.slowness)));
        };
        const toggle = () => {
            if (film.isPlaying) {
                film.pause();
                hideButtons(false);
                return;
            }
            if (!film.isOpen || film.isFinished) {
                isSpinning = true;
                App.countEvent?.("Played the timelapse");
            }
            hideButtons(true);
            if (page().classList.contains("is-full"))
                canvas.focus({ preventScroll: true });
            film.play();
        };
        const changed = (share) => {
            if (share && isSpinning && spin.isOn)
                viewer.camera.turn = (viewer.camera.turn + share * 360) % 360;
            if (share && film.isFinished)
                timer = setTimeout(() => hideButtons(false), END_WAIT);
            show();
        };
        // A click on the picture is like the button, and dragging it takes over from the spin.
        canvas.addEventListener("pointerdown", (event) => { pressedAt = viewer.pointers.size === 1 && event.button === 0 ? [event.clientX, event.clientY] : undefined; });
        canvas.addEventListener("pointermove", (event) => {
            if (pressedAt && Math.hypot(event.clientX - pressedAt[0], event.clientY - pressedAt[1]) > CLICK_SLACK) {
                pressedAt = undefined;
                isSpinning = false;
            }
        });
        canvas.addEventListener("pointerup", () => {
            if (pressedAt && film.isOpen)
                click();
            pressedAt = undefined;
        });
        canvas.addEventListener("keydown", (event) => {
            if (event.key === " " && film.isOpen) {
                event.preventDefault();
                click();
            }
        });
        const click = () => (page().classList.contains("is-clean") && film.isFinished ? hideButtons(false) : toggle());
        const spinSwitch = choiceSwitch(spin, t("Spin slowly"), () => { isSpinning = spin.isOn; }, t("Turns the build around while it plays. It stops when you drag the picture yourself."));
        show();
        const element = make("div", { className: "film" }, make("div", { className: "view-buttons" }, button, make("div", { className: "speeds", role: "group", "aria-label": t("Speed of the timelapse") }, speeds), spinSwitch.element),
            make("p", { className: "quiet full-only" }, t("The buttons hide while it plays. Click the picture to pause and get them back.")));
        return { element, changed, leave: () => { film.leave(); hideButtons(false); show(); } };
    }

    const middleOf = ([low, high]) => low.map((value, axis) => (value + high[axis]) / 2);

    class ViewPage {
        constructor(build) {
            this.build = build;
        }

        show() {
            const { build } = this;
            if (!build.renderer)
                return make("div", { className: "page" }, make("h2", {}, t("No 3D here")), make("p", {}, t("This browser has WebGL turned off, so it can't draw in 3D. The lists and the maps in the guide still work.")));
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
            const hasStep = () => shown < steps.length && build.heightsOf(steps[shown - 1]).length > 0;
            const named = build.things.filter(({ isMob, shape }) => isMob || !shape);
            // Animals get their name, and what has no shape a box with one: those that are there by now, or only those of this step or layer.
            const shownNames = () => (film.isOpen ? [] : named.filter(({ step, layer }) => layer <= highest && (isAlone() ? isCut() ? layer === highest && step <= shown : step === shown : step <= shown)));
            // Without what was built before, it shows one layer when the top is cut off, and otherwise one step.
            const isAlone = () => !previous.isOn && (isCut() || hasStep());
            let lines = [];
            const rest = new App.SeeThrough(build, colors.paperNumbers);
            const canvas = make("canvas", { className: "view big", role: "img", "aria-label": t("The whole build in 3D. Arrow keys turn it, plus and minus zoom.") });
            this.viewer = new App.Viewer(canvas, build.renderer, {
                takesScroll: true, box, middle, names: () => App.namesOf(shownNames()), isShown: (x, y, z) => {
                    const cell = build.structure.index(x, y, z);
                    return y <= highest && (isAlone() ? isCut() ? y === highest && build.isPlaced(cell, shown) : build.cellsOf(steps[shown - 1]).includes(cell) : build.isPlaced(cell, shown));
                },
                paint: (renderer, view, { width, height, ratio }) => {
                    if (film.isOpen) {
                        renderer.begin(width, height, [0, 0, 0, 0]);
                        film.draw(view, { high: highest, isCut: isCut() });
                        return;
                    }
                    if (!isAlone())
                        rest.draw(this.viewer, view, { width, height });
                    else {
                        renderer.begin(width, height, [0, 0, 0, 0]);
                        if (isCut())
                            renderer.drawFaces(build.scene, view, { step: shown, low: highest, high: highest, isCut: true });
                        else if (build.alone?.step === shown)
                            renderer.drawFaces(build.alone.scene, view, {});
                    }
                    if (viewLines.isOn) {
                        renderer.drawLines(new Float32Array(shownNames().filter(({ shape }) => !shape).flatMap(({ lines }) => lines)), view, colors.accentNumbers, LINE_WIDTH * ratio);
                        renderer.drawLines(lines, view, steps[shown - 1]?.kind === "water" ? colors.waterNumbers : colors.accentNumbers, LINE_WIDTH * ratio);
                    }
                }
            });
            this.viewer.reach = build.reach;
            const film = this.film = new App.Timelapse(build, (share) => {
                filmButtons.changed(share);
                if (film.isReady && film.step !== shown) {
                    shown = film.step;
                    buildSlider.querySelector("input").value = shown;
                }
                update();
            });
            const filmButtons = filmControls(film, this.viewer, () => page);
            const stepText = make("output", {});
            const layerText = make("output", {});
            const stepValues = () => ({ n: shown, title: App.small(App.stepTitle(steps[shown - 1])) });
            const layerValues = () => ({ layer: App.small(build.layerText(highest)) });
            const update = async () => {
                if (film.isOpen) {
                    const text = film.isFinished ? t("finished") : t("step {n}: {title}", stepValues());
                    if (stepText.textContent !== text)
                        stepText.textContent = text;
                    layerText.textContent = isCut() ? t("up to {layer}", layerValues()) : t("all layers");
                    [choice, lineChoice, restChoice].forEach((one) => one.allow(false, t("not in the timelapse")));
                    this.viewer.redraw();
                    return;
                }
                const isStepAlone = isAlone() && !isCut();
                stepText.textContent = shown === steps.length ? t("finished") : isStepAlone ? t("only step {n}: {title}", stepValues()) : t("after step {n}: {title}", stepValues());
                layerText.textContent = isCut() ? isAlone() ? t("only {layer}", layerValues()) : t("up to {layer}", layerValues()) : t("all layers");
                choice.allow(isCut() || hasStep(), t("first pick a step or layer below"));
                lineChoice.allow(hasStep(), t("first pick a step below"));
                restChoice.allow(hasStep() && previous.isOn, hasStep() ? t("only with previous layers") : t("first pick a step below"));
                rest.shown = shown;
                rest.setStep(hasStep() ? steps[shown - 1] : undefined, highest);
                lines = hasStep() ? build.linesOf(steps[shown - 1], isAlone() && isCut() ? highest : 0, highest) : [];
                this.viewer.redraw();
                if (isStepAlone || hasStep()) {
                    await build.showAlone(steps[shown - 1]);
                    this.viewer.redraw();
                }
            };
            const choice = previousSwitch(() => update(), t("Shows everything you built before. Turn it off to see only this step or layer."));
            const lineChoice = linesSwitch(viewLines, () => this.viewer.redraw(), LINES_TIP);
            const restChoice = seeThroughSwitch(() => update());
            const slider = (label, max, value, output, onInput) => make("label", { className: "slider" }, make("span", {}, label, " ", output), make("input", { type: "range", min: 1, max, value, oninput: (event) => { onInput(Number(event.target.value)); update(); } }));
            const buildSlider = slider(t("Build"), Math.max(1, steps.length), steps.length, stepText, (value) => { filmButtons.leave(); shown = value; });
            update();
            const page = make("div", { className: "page view-page" }, canvas,
                make("div", { className: "view-controls" }, steps.length > 0 && filmButtons.element, make("div", { className: "choices" }, choice.element, lineChoice.element, restChoice.element), viewButtons(this.viewer),
                    buildSlider,
                    slider(t("Cut off at"), build.structure.height, build.structure.height, layerText, (value) => { highest = value - 1; }),
                    make("p", { className: "quiet" }, t("Drag to turn, scroll or pinch to zoom, hold Shift or use the right mouse button to move. When you pick a step, you can show lines around its blocks."))));
            return page;
        }

        hide() {
            this.film?.close();
            this.viewer?.close();
        }
    }

    Object.assign(App, { ViewPage, viewButtons, middleOf, previous, viewLines, mapLines, mapNumbers, seeThrough, previousSwitch, linesSwitch, numbersSwitch, seeThroughSwitch, LINE_WIDTH, LINES_TIP });
})();
