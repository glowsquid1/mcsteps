// One step at a time: what to place, where, and how it looks when it's done.
(function () {
    const App = globalThis.App ??= {};
    const { make, count, t, tn, later, small } = App;
    const MOST_SLOPES = 4;
    const MOST_SLOTS = 972;
    const MOST_OPENERS = 4;
    const MOST_INSIDE = 4;

    const TITLES = {
        block: later("Place the blocks"), machine: later("Place the machines and the blocks around them"), attached: later("Add redstone and everything that needs a block to hold it"), water: later("Pour the water"), lava: later("Pour the lava"),
        waterPlant: later("Add what stands in or on the water"), things: later("Put down the minecarts, stands and pictures"), mobs: later("Bring the animals and mobs"), levers: later("Switch on the levers"), torches: later("Add the torches that stay off"), clock: later("Add the torches of the clock"), ahead: later("Build the power for the next torches"), close: later("Close it up")
    };
    const titleOf = (step) => (step.watching ? t("Place the observers") : step.waitsFor === "torches" ? step.kind === "machine" ? t("Add the machines next to the dark torches") : t("Add the redstone next to the dark torches") : step.kind === "fill" ? t("Fill the {kinds}", { kinds: App.kindNames(step.containers) }) : t(TITLES[step.isClock ? "clock" : step.kind]));
    const isAnywhere = ({ kind, things, isEarly }) => things !== undefined || kind === "levers" && !isEarly;
    // Where a step is. Only what is built ahead and early levers can span more than one layer.
    function placeOf(build, step) {
        if (isAnywhere(step))
            return t("Anywhere in the build");
        const top = step.kind === "ahead" || step.kind === "levers" ? Math.max(...step.cells.map((cell) => build.structure.position(cell)[1])) : step.y;
        return top > step.y ? t("{from} to {to}", { from: build.layerText(step.y), to: small(build.layerText(top)).replace("(y", "(Y") }) : build.layerText(step.y);
    }
    const LEGEND = {
        arrow: later("Arrow: where the front, the pour, the push or the signal goes"), ring: later("Dot in a ring: points up. Cross in a ring: points down"),
        delay: later("1 to 4: repeater delay"), mode: later("C: comparator in compare mode. S: subtract mode"), face: later("face: the side of the observer that looks"), back: later("back: the side of the observer with the red dot. Its face looks down"),
        sticky: later("Green edge: sticky piston"), dispenser: later("Yellow edge: dispenser. A dropper has no edge"), opens: later("Arrow on a trapdoor: the side it stands against when it's open"),
        temporary: later("!: nothing to place it against yet, use a temporary block"), drop: later("Drop: one bucket"), note: later("Number: how often to use the note block"), half: later("T: top half"), joint: later("Bar between two chests: one double chest")
    };

    class GuidePage {
        constructor(build, go) {
            Object.assign(this, { build, go });
            this.map = new App.LayerMap(build, build.renderer, App.colors());
            this.onKey = (event) => {
                if (event.target.matches?.("input, select, textarea, canvas") || event.ctrlKey || event.altKey || event.metaKey)
                    return;
                const by = { ArrowLeft: -1, ArrowRight: 1 }[event.key];
                if (by)
                    this.open(this.step.number + by);
            };
        }

        show(number, { showsTrip } = {}) {
            this.isTripOpen = Boolean(showsTrip);
            const { steps } = this.build.plan;
            this.element = make("div", { className: "page guide" });
            if (steps.length === 0) {
                this.element.append(make("h2", {}, t("Nothing to build")), make("p", {}, t("This structure only holds air.")));
                return this.element;
            }
            this.content = make("div", { className: "step" });
            this.element.append(this.content);
            document.addEventListener("keydown", this.onKey);
            this.resize = new ResizeObserver(() => this.drawMap());
            this.open(number ?? Math.min(this.build.progress.saved.step, steps.length));
            if (showsTrip)
                requestAnimationFrame(() => this.content.querySelector(".trip").scrollIntoView({ block: "start" }));
            return this.element;
        }

        hide() {
            document.removeEventListener("keydown", this.onKey);
            this.resize?.disconnect();
            this.viewer?.close();
            this.build.unfocus();
        }

        async open(number) {
            const { build } = this;
            const { steps } = build.plan;
            if (number < 1 || number > steps.length)
                return;
            const step = this.step = steps[number - 1];
            build.progress.change({ step: number });
            this.picked = undefined;
            // The top of a door comes with the bottom, so it doesn't need a map of its own.
            this.cells = build.cellsOf(step);
            const own = new Set(this.cells);
            const secondHalves = new Set(step.cells.map((cell) => App.secondHalfOf(build.structure, cell)).filter((cell) => own.has(cell)));
            this.layers = [...new Set(this.cells.filter((cell) => !secondHalves.has(cell)).map((cell) => build.structure.position(cell)[1]))].sort((a, b) => a - b);
            this.y = this.layers[0] ?? 0;
            this.groups = step.kind === "fill" || step.things ? [] : this.groupParts(step);
            this.numbers = this.numbersOf(step);
            this.showNumbers();
            this.viewer?.close();
            const contents = this.contents(step);
            const trip = this.trip(step);
            this.content.replaceChildren(this.header(step), contents.note, make("div", { className: "step-body" }, this.mapPicture(step), make("div", { className: "step-text" }, this.tips(step), this.parts(step), trip.link), this.picture3d(step)), trip.element, contents.element, make("div", { className: "step-end" }, this.moveButtons(step)), this.allSteps());
            await build.focusOn(step);
            if (this.step !== step)
                return;
            this.drawMap();
            this.showNewBlocks();
            this.viewer?.redraw();
        }

        // The numbers on the map, which are the same as in the list. What stands in the same spot shares a number.
        numbersOf(step) {
            const { structure } = this.build;
            if (step.kind === "fill")
                return new Map(step.containers.map(({ cells, position }, i) => [cells[0] ?? structure.index(...position), i + 1]));
            if (step.things)
                return new Map(this.cells.map((cell, i) => [cell, i + 1]));
            // With only one kind of block there's nothing to tell apart.
            if (this.groups.length < 2)
                return undefined;
            const inList = new Map(this.groups.map(({ item }, i) => [item.key, i + 1]));
            const numbers = new Map();
            for (const cell of step.cells) {
                const [part] = App.itemsForBlock(structure, cell);
                const second = App.secondHalfOf(structure, cell);
                if (part)
                    [cell, second].filter((half) => half >= 0).forEach((half) => numbers.set(half, inList.get(part.item.key)));
            }
            return numbers;
        }

        showNumbers() {
            this.content.classList.toggle("no-numbers", !App.mapNumbers.isOn);
        }

        // Scrolls the map to what's new, or to some of it, when it doesn't fit.
        showNewBlocks(cells = this.cells, spare = 0) {
            const { structure } = this.build;
            const places = cells.map((cell) => structure.position(cell)).filter(([, y]) => y === this.y);
            if (!this.mapBox?.isConnected || places.length === 0)
                return;
            const start = (axis) => (Math.min(...places.map((place) => place[axis])) - spare) * this.size;
            this.mapBox.scrollTo(start(0), start(2));
        }

        header(step) {
            const { build } = this;
            const { steps } = build.plan;
            const tick = make("input", { type: "checkbox", checked: build.progress.isDone(step) });
            tick.addEventListener("change", () => this.setDone(step, tick.checked));
            this.tick = tick;
            const skip = this.skipTo(step);
            return make("header", { className: "step-top" },
                make("p", { className: "step-number" }, make("span", {}, String(step.number)), make("small", {}, t("of {total}", { total: count(steps.length) }))),
                make("div", { className: "step-title" }, make("h2", {}, titleOf(step)), make("p", {}, placeOf(build, step), isAnywhere(step) ? "" : ` ${t("of {total}", { total: count(build.structure.height) })}`),
                    skip.button),
                make("div", { className: "step-buttons" }, this.moveButtons(step),
                    make("label", { className: "tick" }, tick, t("Done"))),
                skip.form);
        }

        // Goes straight to any step, without ticking off the ones in between.
        skipTo(step) {
            const last = this.build.plan.steps.length;
            const go = (number) => {
                this.open(Math.min(last, Math.max(1, number)));
                this.element.scrollIntoView({ block: "start" });
            };
            const number = make("input", { type: "number", min: 1, max: last, inputmode: "numeric", id: "skip-to", value: step.number });
            const form = make("form", { className: "skip", hidden: true, novalidate: true, onsubmit: (event) => {
                event.preventDefault();
                if (number.value)
                    go(Math.round(number.value));
            } }, make("label", { for: "skip-to" }, t("Step number")), number, make("span", { className: "quiet" }, t("of {total}", { total: count(last) })),
                make("button", { type: "submit", className: "button main" }, t("Go@verb")), make("button", { type: "button", className: "button", onclick: () => go(last) }, t("Last step")));
            const button = make("button", { type: "button", className: "link", "aria-expanded": "false", onclick: () => {
                form.hidden = !form.hidden;
                button.setAttribute("aria-expanded", String(!form.hidden));
                if (!form.hidden)
                    number.select();
            } }, t("Skip to a step"));
            return { button, form };
        }

        moveButtons(step) {
            const isLast = step.number === this.build.plan.steps.length;
            const go = (by) => {
                this.open(step.number + by);
                this.element.scrollIntoView({ block: "start" });
            };
            return [make("button", { type: "button", className: "button", disabled: step.number === 1, onclick: () => go(-1) }, t("Back")),
                make("button", { type: "button", className: "button main", onclick: () => { this.setDone(step, true); if (!isLast) go(1); } }, isLast ? t("Done, that was the last step") : t("Done, next step"))];
        }

        setDone(step, isDone) {
            this.build.progress.setDone(step, isDone);
            this.tick.checked = this.build.progress.isDone(this.step);
            this.updateSteps();
        }

        mapPicture(step) {
            const { build } = this;
            if (this.cells.length === 0)
                return "";
            this.mapCanvas = make("canvas", { className: "map", role: "img", "aria-label": t("Layer {n} from above. The list on this page says what is new.", { n: this.y + 1 }) });
            this.mapBox = make("div", { className: "map-box", tabindex: 0, role: "group", "aria-label": t("Map, scroll to see all of it") }, this.mapCanvas);
            this.under = make("p", { className: "under", "aria-live": "polite" }, t("Point at or tap a block to see what it is."));
            this.mapCanvas.addEventListener("pointermove", (event) => this.pointAt(event));
            this.mapCanvas.addEventListener("click", (event) => this.pointAt(event));
            this.resize.disconnect();
            this.resize.observe(this.mapBox);
            const layers = this.layers.length > 1 && make("div", { className: "layer-choice", role: "group", "aria-label": t("Layer on the map") }, this.layers.map((y) =>
                make("button", { type: "button", className: "button small", "aria-pressed": String(y === this.y), onclick: (event) => {
                    this.y = y;
                    [...event.currentTarget.parentElement.children].forEach((button) => button.setAttribute("aria-pressed", String(button === event.currentTarget)));
                    this.drawMap();
                } }, build.layerText(y))));
            const caption = make("span", {});
            const describe = () => {
                caption.textContent = ` ${[t("north is up."), step.kind === "fill" || step.kind === "levers" || step.things ? "" : App.mapLines.isOn ? t("The outlined blocks are new.") : t("The faded blocks are from earlier steps.")].join(" ")}`;
            };
            describe();
            const lines = App.linesSwitch(App.mapLines, () => {
                describe();
                this.drawMap();
            });
            const numbers = this.numbers && App.numbersSwitch(() => {
                this.showNumbers();
                this.drawMap();
            });
            return make("figure", { className: "step-map" }, make("figcaption", {}, make("strong", {}, t("From above:")), caption), make("div", { className: "choices" }, lines.element, numbers?.element), layers, this.mapBox, this.under, this.legend(step));
        }

        picture3d(step) {
            const { build } = this;
            this.viewer = undefined;
            if (!build.renderer) {
                return make("p", { className: "quiet" }, t("This browser can't draw the 3D picture. Everything else works."));
            }
            const canvas = make("canvas", { className: "view", role: "img", "aria-label": t("The build so far in 3D. Arrow keys turn it, plus and minus zoom.") });
            const colors = App.colors();
            const lines = build.linesOf(step);
            const names = App.namesOf(step.things ?? []);
            const heights = build.heightsOf(step);
            const [lowest, highest] = [Math.min(...heights), Math.max(...heights)];
            const box = build.boxOfLayers(lowest - 2, highest);
            const middle = App.middleOf(build.boxOfLayers(lowest, highest));
            const own = new Set(this.cells);
            const rest = new App.SeeThrough(build, colors.paperNumbers);
            rest.shown = step.number;
            rest.setStep(step, build.structure.height - 1, { startsFresh: true });
            const viewer = this.viewer = new App.Viewer(canvas, build.renderer, {
                box: () => box, middle: () => middle, names: () => names, isShown: (x, y, z) => {
                    const cell = build.structure.index(x, y, z);
                    return App.previous.isOn ? build.isPlaced(cell, step.number) : own.has(cell);
                },
                paint: (renderer, view, { width, height, ratio }) => {
                    if (App.previous.isOn)
                        rest.draw(viewer, view, { width, height });
                    else {
                        renderer.begin(width, height, [0, 0, 0, 0]);
                        if (build.alone?.step === step.number)
                            renderer.drawFaces(build.alone.scene, view, {});
                    }
                    if (App.viewLines.isOn)
                        renderer.drawLines(lines, view, step.kind === "water" ? colors.waterNumbers : colors.accentNumbers, App.LINE_WIDTH * ratio);
                }
            });
            this.viewer.reach = build.reach;
            const update = async () => {
                restChoice.allow(App.previous.isOn, t("only with previous layers"));
                viewer.redraw();
                await build.showAlone(step);
                viewer.redraw();
            };
            const restChoice = App.seeThroughSwitch(update);
            update();
            return make("figure", { className: "step-view" }, make("figcaption", {}, make("strong", {}, t("In 3D:")), ` ${t("drag to turn it, use the right mouse button or hold Shift to move it.")}`, make("span", { className: "full-only" }, ` ${t("Scroll or pinch to zoom.")}`)), canvas,
                make("div", { className: "choices" }, App.previousSwitch(update).element, App.linesSwitch(App.viewLines, () => viewer.redraw(), App.LINES_TIP).element, restChoice.element), App.viewButtons(this.viewer));
        }

        legend(step) {
            const { structure, plan } = this.build;
            if (step.kind === "fill" || step.things)
                return make("p", { className: "legend number-note" }, t("The numbers are the same as in the list."));
            if (step.kind === "water" || step.kind === "lava")
                return make("p", { className: "legend" }, t(LEGEND.drop));
            const used = new Set();
            for (const cell of step.cells) {
                const block = structure.blockAt(cell);
                const { arrow, mark } = App.describe(block, structure.data.get(cell));
                if (arrow >= 0)
                    used.add(/trapdoor$/.test(block.id) ? "opens" : arrow > 1 ? "arrow" : "ring");
                if (block.id === "sticky_piston")
                    used.add("sticky");
                if (block.id === "dispenser")
                    used.add("dispenser");
                if (plan.planner.needsTemporary.has(cell))
                    used.add("temporary");
                if (App.otherHalf(structure, cell, structure.data.get(cell) ?? {}) >= 0)
                    used.add("joint");
                if (mark && block.id !== "lever")
                    used.add({ C: "mode", S: "mode", T: "half", eye: arrow === 0 ? "back" : "face" }[mark] ?? (block.id === "noteblock" ? "note" : "delay"));
            }
            const note = this.numbers && make("li", { className: "number-note" }, t("The numbers are the same as in the list."));
            return (note || used.size > 0) && make("ul", { className: "legend" }, note, [...used].map((name) => make("li", {}, t(LEGEND[name]))));
        }

        drawMap() {
            if (!this.mapBox?.isConnected)
                return;
            this.size = App.cellSize(this.build.structure, this.mapBox.clientWidth);
            this.map.draw(this.mapCanvas, { step: this.step.number, y: this.y, cells: this.cells, size: this.size, picked: this.picked, numbers: App.mapNumbers.isOn ? this.numbers : undefined, hasLines: App.mapLines.isOn });
        }

        pointAt(event) {
            const { structure, plan } = this.build;
            const cell = this.map.cellUnder(this.mapCanvas, event, this.y, this.size);
            const block = structure.blockAt(cell);
            const isThere = cell >= 0 && plan.stepOf[cell] >= 0 && plan.stepOf[cell] <= this.step.number;
            const place = cell >= 0 && this.build.positionText(structure.position(cell));
            const head = !isThere && cell >= 0 && this.headText(cell);
            this.under.textContent = head ? `${head} ${place}` : cell < 0 ? t("Point at or tap a block to see what it is.") : isThere ? `${[App.isLiquid(block.id) ? App.nameOf(block.id) : App.nameOf(App.idOfBlock(block.id)), ...this.wayText(cell, this.step), ...this.powerText(cell, this.step), ...(block.id === "redstone_wire" ? this.climbsLater(cell, this.step).map(({ side, step }) => t("goes up to the {side} in step {step}", { side: App.sideWords(side), step })) : [])].join(", ")}. ${place}${plan.waterStepOf[cell] >= 0 ? `. ${t("Holds water")}` : ""}` : [t("Nothing yet."), plan.planner.lateParts.has(cell) && t("{name} goes here in step {step}.", { name: App.nameOf(App.idOfBlock(block.id)), step: plan.stepOf[cell] }), place].filter(Boolean).join(" ");
        }

        // For the spot in front of a piston: its head, or that the head will come out here.
        headText(cell) {
            const { structure, plan } = this.build;
            const piston = App.pistonOfHead(structure, cell);
            const push = plan.pushesFrom.get(piston);
            if (!push || plan.stepOf[piston] > this.step.number)
                return undefined;
            if (push.from <= this.step.number)
                return t("The head of a piston. It comes out by itself.");
            return push.isKnown ? t("Keep this spot empty. A piston pushes out here in step {n}.", { n: push.from }) : undefined;
        }

        // Rails and redstone that go up to something a later step places. Until then they lie flat.
        climbsLater(cell, { number }) {
            const { structure, plan } = this.build;
            return App.climbsOf(structure, cell).map(({ side, to }) => ({ side, step: plan.stepOf[to] })).filter(({ step }) => step > number);
        }

        // How a block has to be placed, in words.
        wayText(cell, step) {
            const { structure } = this.build;
            const block = structure.blockAt(cell);
            const { text } = App.describe(block, structure.data.get(cell));
            const [climb] = /rail$/.test(block.id) ? this.climbsLater(cell, step) : [];
            if (climb)
                return [t("flat for now, goes up to the {side} in step {step}", { side: App.sideWords(climb.side), step: climb.step })];
            const open = this.openSlopes().find((slope) => slope.cell === cell);
            return open?.moment > step.number ? [...text, t("step {n} says how", { n: open.moment })] : text;
        }

        // Redstone is drawn off until the step that gives it power.
        powerText(cell, { number }) {
            const { glowsFrom, pushesFrom } = this.build.plan;
            const power = glowsFrom.get(cell);
            // Torches and observers don't wait for power.
            if (!power?.isKnown || power.from <= number || /torch$|^observer$/.test(this.build.structure.blockAt(cell).id))
                return [];
            return [pushesFrom.has(cell) ? t("pulled in for now, pushes out in step {n}", { n: power.from }) : t("off for now, gets power in step {n}", { n: power.from })];
        }

        // Rails that slope up to no rail. They need a spare rail for a moment, as soon as the block to put it on is there.
        openSlopes() {
            const { structure, plan } = this.build;
            this.knownSlopes ??= Array.from(plan.stepOf, (step, cell) => ({ cell, step })).filter(({ step }) => step > 0).flatMap(({ cell, step }) => {
                const slope = App.openSlopeOf(structure, cell);
                if (!slope)
                    return [];
                const moment = Math.max(step, plan.stepOf[slope.on] ?? -1);
                const isTaken = plan.stepOf[slope.to] > 0 && plan.stepOf[slope.to] <= moment;
                return [{ ...slope, cell, moment, isTaken, hasBlock: plan.stepOf[slope.on] > 0 }];
            });
            return this.knownSlopes;
        }

        pistonTips({ number }) {
            const moving = [...this.build.plan.pushesFrom.values()].filter(({ from, isKnown }) => isKnown && from === number).length;
            return moving ? [tn(moving, "{n} piston pushes out in this step, because it gets power now.", "{n} pistons push out in this step, because they get power now.")] : [];
        }

        slopeTips({ number }) {
            const { build } = this;
            const slopes = this.openSlopes().filter(({ moment }) => moment === number);
            if (slopes.length === 0)
                return [];
            const placeOfRail = ({ cell, side }) => t("{place} (up to the {side})", { place: build.positionText(build.structure.position(cell)), side: App.sideWords(side) });
            const listed = slopes.slice(0, MOST_SLOPES).map(placeOfRail).join("; ") + (slopes.length > MOST_SLOPES ? `; ${t("and {n} more", { n: count(slopes.length - MOST_SLOPES) })}` : "");
            return [[tn(slopes.length, "One rail slopes up, but the file has no rail up there: {list}. To get that slope, put a spare rail on top of the block it goes up to, then break the spare rail. Check that the slope stays.",
                "{n} rails slope up, but the file has no rail up there: {list}. To get those slopes, put a spare rail on top of the block each one goes up to, then break the spare rail. Check that the slope stays.", { list: listed }),
                slopes.some(({ hasBlock }) => !hasBlock) && t("If there's no block to put it on, use dirt for a moment."),
                slopes.some(({ isTaken }) => isTaken) && t("If something is in that spot already, take it out first and put it back afterwards.")].filter(Boolean).join(" ")];
        }

        climbTips(step) {
            const { structure } = this.build;
            const climbing = step.cells.filter((cell) => this.climbsLater(cell, step).length > 0);
            const rails = climbing.filter((cell) => structure.blockAt(cell).id !== "redstone_wire").length;
            const dust = climbing.length - rails;
            const what = [rails && `${count(rails)} × ${App.nameOf("rail")}`, dust && `${count(dust)} × ${App.nameOf("redstone")}`].filter(Boolean).join(", ");
            return climbing.length ? [t("{what}: will go up a block later. They lie flat until the next one up there is placed, and then change by themselves.", { what })] : [];
        }

        tips(step) {
            const { structure, plan } = this.build;
            const tips = [];
            const ids = step.cells.map((cell) => structure.blockAt(cell).id);
            const has = (pattern) => ids.some((id) => pattern.test(id));
            const temporary = step.cells.filter((cell) => plan.planner.needsTemporary.has(cell)).length;
            if (temporary)
                tips.push(tn(temporary, "{n} block has nothing beside it yet (marked !). Build up to it with dirt and break the dirt afterwards.", "{n} blocks have nothing beside them yet (marked !). Build up to them with dirt and break the dirt afterwards."));
            if (step.kind === "machine" && has(/^hopper$/))
                tips.push(t("Hoppers pour into the block you click. Sneak while you click a chest or another hopper, so it doesn't open."));
            if (["attached", "ahead"].includes(step.kind) && has(/repeater$|comparator$/))
                tips.push(t("Repeaters and comparators point away from you when you place them."));
            if (["attached", "ahead"].includes(step.kind) && ids.includes("lever"))
                tips.push(t("Leave all levers off for now. A later step says which ones to switch on."));
            if (step.kind !== "fill" && step.kind !== "levers")
                tips.push(...this.climbTips(step));
            tips.push(...this.slopeTips(step));
            if (step.kind === "ahead")
                tips.push(...this.aheadTips(step));
            if (step.isLate)
                tips.push(...this.torchTips(step), ...this.blinkTips(step));
            if (has(/^observer$/))
                tips.push(t("Observers go down with the face away from you and the red dot towards you."));
            const trapdoors = step.cells.map((cell) => structure.blockAt(cell)).filter(({ id }) => /trapdoor$/.test(id));
            if (trapdoors.length)
                tips.push(t("Trapdoors open against the block you click to place them. So click the block on the side the arrow points to. If there's none, put any block there for a moment."));
            if (trapdoors.some(({ states }) => states.upside_down_bit))
                tips.push(t("For a trapdoor marked T, click the top half of that block."));
            tips.push(...this.pistonTips(step));
            if (step.watching)
                tips.push(t("They waited until the block in front of their face was there. Placing that block later would set them off."));
            const settingOff = App.setsOffObservers(structure, plan, step).length;
            if (settingOff)
                tips.push(tn(settingOff, "{n} block in this step is in front of an observer that has to go in first, so that observer fires once. If that moves a piston, put everything back in its place.", "{n} blocks in this step are in front of observers that have to go in first, so those observers fire once. If that moves a piston, put everything back in its place."));
            if (step.kind === "water") {
                const inside = step.cells.filter((cell) => !App.isLiquid(structure.blockAt(cell).id)).length;
                if (inside)
                    tips.push(inside === step.cells.length ? t("All of this water goes inside a block that's already there. Use the bucket on that block. On chests and other things that open, sneak first.") : t("{n} of these go inside a block that's already there. Use the bucket on that block. On chests and other things that open, sneak first.", { n: count(inside) }));
                if (step.cells.length > 1)
                    tips.push(t("Every marked spot is its own bucket of water, also when water already flows there."));
                if (has(/^bubble_column$/))
                    tips.push(t("Bubble columns need a water source in every block of the column. They start by themselves above soul sand or magma."));
            }
            const isShutOff = ({ cells }) => step.closed?.some(({ cell }) => cells.includes(cell));
            if (step.kind === "fill" && step.containers.some((container) => container.isCoveredLater && !isShutOff(container)))
                tips.push(t("Fill these now. Later steps close them in, and then you can't get to them anymore."));
            if (step.isEarly && step.kind === "levers")
                tips.push(t("Switch these on now. Later steps close them in, and then you can't get to them anymore."));
            if (step.isEarly && step.kind === "things")
                tips.push(t("Put these down now. Later steps close them in, and then you can't get to them anymore."));
            if (step.isEarly && step.kind === "mobs")
                tips.push(t("Get these in now. Later steps close them in, and then you can't get to them anymore."));
            if (step.kind === "mobs")
                tips.push(t("This is where they stood when the build was saved. If they can walk around in there, the exact spot doesn't matter."));
            if (step.kind === "close")
                tips.push(t("These blocks waited on purpose. With them in place you couldn't get to the spots of the step before."));
            tips.push(...this.closedTips(step));
            if (step.kind === "fill" && step.containers.some(({ id }) => id === "hopper" || id === "hopper_minecart"))
                tips.push(t("A hopper passes its items on right away unless redstone locks it. If the items leave, put a switched-on lever next to it while you build."));
            return tips.length > 0 && make("ul", { className: "tips" }, tips.map((tip) => make("li", {}, tip)));
        }

        // Spots that nothing in the order can keep open.
        closedTips({ closed = [] }) {
            const { build } = this;
            const { structure } = build;
            const placeOfCell = (cell) => build.positionText(structure.position(cell));
            const [withOpener, others] = [closed.filter(({ opener }) => opener !== undefined), closed.filter(({ opener }) => opener === undefined)];
            const openers = [...new Set(withOpener.map(({ opener }) => opener))];
            const tips = openers.slice(0, MOST_OPENERS).map((opener) => {
                const spots = withOpener.filter((each) => each.opener === opener);
                return tn(spots.length, "You can't get to the spot at {place} right now. Break this block first, and put it back after this step: {block} at {opener}.", "You can't get to {n} of these spots right now. Break this block first, and put it back after this step: {block} at {opener}.",
                    { place: placeOfCell(spots[0].cell), block: App.nameOf(App.idOfBlock(structure.blockAt(opener).id)), opener: placeOfCell(opener) });
            });
            if (openers.length > MOST_OPENERS)
                tips.push(tn(openers.length - MOST_OPENERS, "{n} more spot is shut off by one block too. Break that block and put it back afterwards.", "{n} more spots are shut off by one block too. Break that block and put it back afterwards."));
            if (others.length)
                tips.push(tn(others.length, "The spot at {place} is hard to get to. Dig or break your way in from the nearest side, and put those blocks back afterwards.", "{n} of these spots are hard to get to. Dig or break your way in from the nearest side, and put those blocks back afterwards.", { place: placeOfCell(others[0].cell) }));
            return tips;
        }

        aheadTips({ cells, number }) {
            const { build } = this;
            const torches = build.plan.steps.find((step) => step.number > number && step.kind === "torches");
            const isTall = new Set(cells.map((cell) => build.structure.position(cell)[1])).size > 1;
            return [torches ? t("This goes in early, so the torches in step {n} go dark as soon as you place them. After that the guide goes back to layer by layer.", { n: torches.number }) : t("This goes in early, so the torches go dark as soon as you place them. After that the guide goes back to layer by layer."),
                isTall && t("Start with the lowest layer and work up. If a block has nothing to hold on to yet, do the layer above it first.")].filter(Boolean);
        }

        // Machines that touch a torch can't always wait for it, so say what the blink may do.
        blinkTips({ kind, cells, number }) {
            const { structure, plan } = this.build;
            if (kind !== "torches")
                return [];
            const isFilled = (cell) => plan.steps.some((step) => step.kind === "fill" && step.number < number && step.cells.includes(cell));
            const nearby = [...new Set(cells.flatMap((cell) => App.machinesBesideTorch(structure, cell)))].filter((cell) => plan.stepOf[cell] < number);
            const say = (pattern, text, isWanted = () => true) => nearby.filter((cell) => pattern.test(structure.blockAt(cell).id) && isWanted(cell)).slice(0, 1).map(() => text);
            return [
                ...say(/^tnt$/, t("Careful, the blink can light the TNT next to a torch. Break that TNT first and put it back when the torch is dark.")),
                ...say(/piston$/, t("The blink can move a piston next to a torch. If it pushed a block away, put that block back.")),
                ...say(/^(dropper|dispenser|crafter)$/, t("The blink can make a machine next to a torch throw out an item. If it does, put the item back."), isFilled),
                ...say(/copper_bulb$/, t("The blink can switch a copper bulb next to a torch. If it does, switch it back with a button."))
            ];
        }

        torchTips({ cells, waitsFor, isCovered }) {
            const { structure, plan } = this.build;
            const isFlashing = (cell) => plan.pulsesFrom.has(cell) && /torch$/.test(structure.blockAt(cell).id);
            const flashing = cells.filter(isFlashing);
            if (flashing.length > 0) {
                const others = cells.filter((cell) => !isFlashing(cell));
                return [tn(flashing.length, "This torch is part of a clock, so it keeps going on and off.", "{n} torches are part of a clock, so they keep going on and off."), ...(others.length ? this.torchTips({ cells: others, waitsFor, isCovered }) : [])];
            }
            if (waitsFor === "torches") {
                return [isCovered ? tn(cells.length, "Later steps cover this spot, so it goes in before the torch next to it. That torch may set it off for a moment.", "Later steps cover these spots, so they go in before the torch next to them. That torch may set them off for a moment.")
                    : tn(cells.length, "The guide left this out until now, so the torches that stay off couldn't set it off. Check that those torches are dark first.", "The guide left these out until now, so the torches that stay off couldn't set them off. Check that those torches are dark first.")];
            }
            const covered = tn(cells.length, "Later steps cover this spot, so it has to go in now.", "Later steps cover these spots, so they have to go in now.");
            if (waitsFor === "unknown")
                return [tn(cells.length, "This torch is off in the file, but the guide can't tell what switches it off. It may glow until the machine runs.", "These torches are off in the file, but the guide can't tell what switches them off. They may glow until the machine runs."), isCovered && covered].filter(Boolean);
            if (waitsFor === "later")
                return [tn(cells.length, "This torch glows for now and goes dark later, when its power is there.", "These torches glow for now and go dark later, when their power is there."), covered];
            return [tn(cells.length, "This torch may blink once and then go dark, because the block it sits on has power now. If it keeps glowing, check the redstone around it.", "These torches may blink once and then go dark, because the block they sit on has power now. If one keeps glowing, check the redstone around it.")];
        }

        parts(step) {
            if (step.kind === "fill")
                return this.fillList(step);
            if (step.things)
                return this.thingList(step);
            return make("section", {}, make("h3", {}, step.kind === "levers" ? t("These go on") : t("You need")), make("ul", { className: "parts" }, this.groups.map(({ item, count: amount, ways }, i) =>
                make("li", {}, this.numbers && make("span", { className: "number" }, String(i + 1)), this.build.icons.of(item), make("div", {}, make("p", {}, make("strong", {}, `${count(amount)} × `), App.itemText(item)), this.wayList(ways)))))
            , step.cells.length > 0 && make("p", { className: "quiet" }, t("Pick a line to see those blocks on the map.")));
        }

        wayList(ways) {
            return make("ul", { className: "ways" }, [...ways].map(([text, { cells, amount }]) => make("li", {}, make("button", { type: "button", className: "way", "aria-pressed": "false", onclick: (event) => this.pick(event.currentTarget, cells) }, `${ways.size > 1 ? `${count(amount)} × ` : ""}${text || t("as shown on the map")}`))));
        }

        pick(button, cells) {
            const isOff = button.getAttribute("aria-pressed") === "true";
            this.content.querySelectorAll(".way").forEach((other) => other.setAttribute("aria-pressed", "false"));
            button.setAttribute("aria-pressed", String(!isOff));
            this.picked = isOff ? undefined : cells;
            const { structure } = this.build;
            if (!isOff && !cells.some((cell) => structure.position(cell)[1] === this.y)) {
                [this.y] = [structure.position(cells[0])[1]];
                this.content.querySelectorAll(".layer-choice button").forEach((other, i) => other.setAttribute("aria-pressed", String(this.layers[i] === this.y)));
            }
            this.drawMap();
        }

        showOnMap(button, cells) {
            this.pick(button, cells);
            if (!this.picked)
                return;
            this.showNewBlocks(cells, 3);
            this.mapBox.closest("figure").scrollIntoView({ block: "start" });
        }

        // The items for this step, split by the way they have to be placed.
        groupParts(step) {
            const { structure } = this.build;
            const groups = new Map();
            const add = (item, amount, text, cell) => {
                groups.set(item.key, groups.get(item.key) ?? { item, count: 0, ways: new Map() });
                const group = groups.get(item.key);
                group.count += amount;
                group.ways.set(text, group.ways.get(text) ?? { cells: [], amount: 0 });
                group.ways.get(text).cells.push(...[cell, App.secondHalfOf(structure, cell)].filter((half) => half >= 0));
                group.ways.get(text).amount += amount;
            };
            for (const cell of step.cells) {
                const block = structure.blockAt(cell);
                const data = structure.data.get(cell);
                if (step.kind === "water" || step.kind === "lava") {
                    add(App.item(`${step.kind}_bucket`), 1, App.isLiquid(block.id) ? t("in the open spot") : t("inside the block: {name}", { name: App.nameOf(App.idOfBlock(block.id)) }), cell);
                    continue;
                }
                const text = this.wayText(cell, step).filter((part) => block.id !== "lever" || part !== t("switched on") && part !== t("switched off"));
                text.push(...[App.chestNote(structure, cell)].filter(Boolean));
                if (step.kind !== "levers")
                    text.push(...App.signText(data));
                App.itemsForBlock(structure, cell).forEach(({ item, count: amount, way }, i) => add(item, amount, i === 0 ? text.join(", ") : way ?? t("goes in: {name}", { name: App.nameOf(App.idOfBlock(block.id)) }), cell));
                structure.extras.filter((extra) => extra.cell === cell).forEach((extra) => App.itemsForBlock(structure, cell, extra.block).forEach(({ item, count: amount }) => add(item, amount, t("in the same spot as another block"), cell)));
            }
            return [...groups.values()].sort((a, b) => b.count - a.count);
        }

        // What goes in the chests, hoppers and so on of this step. They get filled in a later step, but it helps to know now.
        contents(step) {
            const { build } = this;
            const isPlacedHere = ({ cells, entity }) => (cells.length ? Math.max(...cells.map((cell) => build.plan.stepOf[cell])) === step.number : step.kind === "things" && step.things.some((thing) => thing.entity === entity));
            const placed = build.containersToFill().filter(isPlacedHere);
            if (placed.length === 0)
                return { element: "", note: "" };
            const title = t("What goes in {kinds}", { kinds: App.theseKinds(placed) });
            const element = make("section", { className: "contents" }, make("h3", {}, title),
                make("p", {}, tn(placed.length, "Leave it empty for now, so nothing starts running too early. The guide tells you when to fill it.", "Leave them empty for now, so nothing starts running too early. The guide tells you when to fill them.")),
                make("ul", { className: "cards" }, App.sameContents(placed).map((group) => this.contentCard(group))));
            return { element, note: this.contentsNote(placed, () => element.scrollIntoView({ block: "start" })) };
        }

        // Stands right under the title, so nobody goes on thinking the containers stay empty.
        contentsNote(containers, showSlots) {
            const { build } = this;
            const items = new Map();
            for (const { item, count: amount } of containers.flatMap(({ slots }) => slots)) {
                const known = items.get(item.key) ?? { item, amount: 0 };
                known.amount += amount;
                items.set(item.key, known);
            }
            const sorted = [...items.values()].sort((a, b) => b.amount - a.amount);
            const numbers = [...new Set(containers.map((container) => build.stepThatFills(container).number))].sort((a, b) => a - b);
            const when = numbers.length === 1 ? t("step {n}", { n: numbers[0] }) : numbers.length === 2 ? t("steps {a} and {b}", { a: numbers[0], b: numbers[1] }) : t("steps {from} to {to}", { from: numbers[0], to: numbers.at(-1) });
            return make("section", { className: "card goes-in" },
                make("h3", {}, t("Items go in {kinds}", { kinds: App.theseKinds(containers) })),
                make("p", {}, tn(containers.length, "Leave it empty for now. You fill it in {when}.", "Leave them empty for now. You fill them in {when}.", { when })),
                make("ul", {}, sorted.slice(0, MOST_INSIDE).map(({ item, amount }) => make("li", {}, build.icons.of(item), make("span", {}, make("strong", {}, `${count(amount)} × `), App.itemText(item), App.holdsItems({ item }) && make("small", {}, ` (${t("with items inside")})`)))),
                    sorted.length > MOST_INSIDE && make("li", { className: "quiet" }, tn(sorted.length - MOST_INSIDE, "and {n} more kind", "and {n} more kinds"))),
                make("button", { type: "button", className: "button small", onclick: showSlots }, t("See every slot")));
        }

        contentCard(group) {
            const { build } = this;
            const [first] = group;
            const cells = group.flatMap((container) => container.cells);
            const bySteps = new Map();
            for (const container of group) {
                const { number } = build.stepThatFills(container);
                bySteps.set(number, (bySteps.get(number) ?? 0) + 1);
            }
            const links = [...bySteps].map(([number, amount]) => make("button", { type: "button", className: "link", onclick: () => { this.open(number); this.element.scrollIntoView({ block: "start" }); } },
                bySteps.size > 1 ? t("Fill {n} in step {step}", { n: count(amount), step: number }) : t("Fill in step {step}", { step: number })));
            return make("li", { className: "card" },
                make("header", {}, make("h3", {}, group.length > 1 && `${count(group.length)} × `, first.name, first.customName && make("small", {}, t("named \"{name}\"", { name: first.customName }))),
                    group.length === 1 && make("span", { className: "quiet" }, build.positionText(first.position))),
                group.length > 1 && make("p", { className: "quiet" }, t("The same in each one:")),
                App.packedNote(first.slots), App.slotGrid(build, first), App.slotList(build, first), make("div", { className: "fill-steps" },
                    cells.length > 0 && make("button", { type: "button", className: "way", "aria-pressed": "false", onclick: (event) => this.showOnMap(event.currentTarget, cells) }, t("Show on the map")), links));
        }

        // What to bring for this step and the ones around it, as much as fits in the inventory.
        trip(step) {
            const { build } = this;
            const { progress, icons } = build;
            const element = make("details", { className: "trip" });
            const heading = make("summary", {});
            const body = make("div", {});
            const link = make("button", { type: "button", className: "link", onclick: () => { element.open = true; element.scrollIntoView({ block: "start" }); } });
            const stepsOf = ({ from, to }) => (from === to ? t("step {n}", { n: from }) : t("steps {from} to {to}", { from, to }));
            const partOf = ({ part, parts }) => (parts > 1 ? `, ${t("part {part} of {parts}", { part, parts })}` : "");
            let at = build.trips().findIndex(({ to }) => to >= step.number);

            const slots = make("input", { type: "number", min: 1, max: MOST_SLOTS, inputmode: "numeric", value: progress.saved.slots });
            slots.addEventListener("change", () => {
                progress.change({ slots: Math.min(MOST_SLOTS, Math.max(1, Math.round(Number(slots.value)) || 27)) });
                slots.value = progress.saved.slots;
                at = build.trips().findIndex(({ to }) => to >= step.number);
                fill();
            });
            const move = (by) => make("button", { type: "button", className: "button small", onclick: () => { at += by; fill(); } }, by < 0 ? t("Trip before") : t("Next trip"));
            const [before, after] = [move(-1), move(1)];
            const position = make("p", { className: "trip-number", role: "status" });

            const row = (trip, each) => {
                const { item, bring, isRefilled } = each;
                const tick = make("input", { type: "checkbox", checked: progress.isPacked(trip, each) });
                const label = make("label", { className: "trip-item" }, tick, icons.of(item), make("span", {}, make("strong", {}, `${count(bring)} × `), App.itemText(item),
                    make("small", {}, [App.inStacks(bring, item.max), isRefilled && t("refill between pours"), item.customName && t("name it at an anvil"), ...item.details, item.inside.length > 0 && t("already filled, the filling step shows with what")].filter(Boolean).join(", "))));
                const refresh = () => label.classList.toggle("is-packed", tick.checked);
                tick.addEventListener("change", () => { progress.setPacked(trip, each, tick.checked); refresh(); });
                refresh();
                return make("li", {}, label);
            };
            const notes = (trip) => {
                const { stepOf, planner } = build.plan;
                const inAir = trip.part === 1 ? [...planner.needsTemporary].filter((cell) => stepOf[cell] >= trip.from && stepOf[cell] <= trip.to).length : 0;
                return [
                    trip.parts > 1 && t("Step {step} needs more than fits at once, so it takes {n} trips.", { step: trip.from, n: trip.parts }),
                    inAir > 0 && tn(inAir, "Bring some dirt too: {n} block starts in the air. It isn't counted here.", "Bring some dirt too: {n} blocks start in the air. It isn't counted here.")
                ].filter(Boolean);
            };
            const fill = () => {
                const trips = build.trips();
                const trip = trips[at];
                heading.textContent = `${t("Bring for {steps}", { steps: `${stepsOf(trip)}${partOf(trip)}` })} (${tn(progress.saved.slots, "{used} of {n} slot", "{used} of {n} slots", { used: count(trip.slots) })})`;
                position.textContent = t("Trip {n} of {total}", { n: count(at + 1), total: count(trips.length) });
                before.disabled = at === 0;
                after.disabled = at === trips.length - 1;
                link.textContent = t("What to bring for {steps}", { steps: `${stepsOf(trip)}${partOf(trip)}` });
                body.replaceChildren(...notes(trip).map((text) => make("p", {}, text)),
                    trip.rows.length ? make("ul", { className: "trip-items" }, trip.rows.map((each) => row(trip, each))) : make("p", { className: "quiet" }, t("You don't need any items for this.")));
            };
            fill();
            element.append(heading, make("div", { className: "trip-tools" }, position, before, after,
                make("label", { className: "trip-slots" }, make("span", {}, t("Free slots")), slots), make("p", { className: "quiet" }, t("27 is your inventory without the hotbar, so tools and food still fit."))), body);
            element.open = this.isTripOpen;
            element.addEventListener("toggle", () => { this.isTripOpen = element.open; });
            return { element, link };
        }

        fillList(step) {
            const { build } = this;
            const wanted = step.containers.map((container, i) => ({ container, number: i + 1 })).filter(({ container }) => !build.progress.isSkipped(container.index));
            if (wanted.length === 0)
                return make("p", {}, t("You chose to leave these empty: {kinds}.", { kinds: App.kindNames(step.containers) }), " ", make("button", { type: "button", className: "link", onclick: () => this.go("containers") }, t("Change that")));
            return make("ol", { className: "fills" }, wanted.map(({ container, number }) => make("li", { className: "card" },
                make("header", {}, make("span", { className: "number" }, String(number)), make("h3", {}, container.name, container.customName && make("small", {}, t("named \"{name}\"", { name: container.customName }))), make("span", { className: "quiet" }, build.positionText(container.position))),
                App.packedNote(container.slots), App.slotGrid(build, container), App.slotList(build, container))));
        }

        thingList(step) {
            const { build } = this;
            const spots = new Map();
            for (const { item, name, position } of step.things) {
                const key = `${item?.key ?? name} ${position}`;
                const spot = spots.get(key) ?? { item, name, position, amount: 0 };
                spot.amount++;
                spots.set(key, spot);
            }
            const picture = ({ item, position }) => [this.numbers.has(build.structure.index(...position)) && make("span", { className: "number" }, String(this.numbers.get(build.structure.index(...position)))), item && build.icons.of(item)];
            return make("ul", { className: "parts things" }, [...spots.values()].map((spot) => make("li", {}, picture(spot),
                make("div", {}, make("p", {}, spot.amount > 1 && make("strong", {}, `${count(spot.amount)} × `), spot.item ? App.itemText(spot.item) : spot.name), make("p", { className: "quiet" }, build.positionText(spot.position))))));
        }

        allSteps() {
            const { build } = this;
            this.stepList = make("ol", { className: "all-steps" });
            this.stepCount = make("summary", {});
            this.updateSteps();
            let isFilled = false;
            const details = make("details", { className: "all" }, this.stepCount, this.stepList);
            details.addEventListener("toggle", () => {
                if (isFilled)
                    return;
                isFilled = true;
                this.stepList.append(...build.plan.steps.map((step) => make("li", {}, make("button", { type: "button", className: "link", "aria-current": step === this.step ? "step" : undefined, onclick: () => { this.open(step.number); this.element.scrollIntoView({ block: "start" }); } },
                    `${titleOf(step)}${isAnywhere(step) ? "" : `, ${small(placeOf(build, step))}`}`), build.progress.isDone(step) && make("span", { className: "quiet" }, ` ${t("done")}`))));
            });
            return details;
        }

        updateSteps() {
            const done = this.build.plan.steps.filter((step) => this.build.progress.isDone(step)).length;
            this.stepCount.textContent = t("All steps ({done} of {total} done)", { done: count(done), total: count(this.build.plan.steps.length) });
        }
    }

    Object.assign(App, { GuidePage, stepTitle: titleOf });
})();
