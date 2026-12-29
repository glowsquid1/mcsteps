// One step at a time: what to place, where, and how it looks when it's done.
(function () {
    const App = globalThis.App ??= {};
    const { make, count, many } = App;
    const MOST_SLOPES = 4;
    const MOST_SLOTS = 972;
    const MOST_OPENERS = 4;
    const MOST_INSIDE = 4;

    const TITLES = {
        block: "Place the blocks", machine: "Place the machines and the blocks around them", attached: "Add redstone and everything that needs a block to hold it", water: "Pour the water", lava: "Pour the lava",
        waterPlant: "Add what stands in or on the water", things: "Put down the minecarts, stands and pictures", mobs: "Bring the animals and mobs", levers: "Switch on the levers", torches: "Add the torches that stay off", ahead: "Build the power for the next torches", close: "Close it up"
    };
    const titleOf = (step) => (step.waitsFor === "torches" ? "Add the redstone next to the dark torches" : step.kind === "fill" ? `Fill the ${App.kindNames(step.containers)}` : TITLES[step.kind]);
    const isAnywhere = ({ kind, things, isEarly }) => things !== undefined || kind === "levers" && !isEarly;
    // Where a step is. Only what is built ahead and early levers can span more than one layer.
    function placeOf(build, step) {
        if (isAnywhere(step))
            return "Anywhere in the build";
        const top = step.kind === "ahead" || step.kind === "levers" ? Math.max(...step.cells.map((cell) => build.structure.position(cell)[1])) : step.y;
        return `${build.layerText(step.y)}${top > step.y ? ` to ${build.layerText(top).toLowerCase().replace("(y", "(Y")}` : ""}`;
    }
    const LEGEND = {
        arrow: "Arrow: where the front, the pour, the push or the signal goes", ring: "Dot in a ring: points up. Cross in a ring: points down",
        delay: "1 to 4: repeater delay", mode: "C: comparator in compare mode. S: subtract mode", face: "face: the side of the observer that looks",
        temporary: "!: nothing to place it against yet, use a temporary block", drop: "Drop: one bucket", note: "Number: how often to use the note block", half: "T: top half", joint: "Bar between two chests: one double chest"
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
                this.element.append(make("h2", {}, "Nothing to build"), make("p", {}, "This structure only holds air."));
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
            this.numbers = this.numbersOf(step);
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
            return step.things && new Map(this.cells.map((cell, i) => [cell, i + 1]));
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
            return make("header", { className: "step-top" },
                make("p", { className: "step-number" }, make("span", {}, String(step.number)), make("small", {}, `of ${steps.length}`)),
                make("div", { className: "step-title" }, make("h2", {}, titleOf(step)), make("p", {}, placeOf(build, step), ` of ${build.structure.height}`.repeat(isAnywhere(step) ? 0 : 1))),
                make("div", { className: "step-buttons" }, this.moveButtons(step),
                    make("label", { className: "tick" }, tick, "Done")));
        }

        moveButtons(step) {
            const isLast = step.number === this.build.plan.steps.length;
            const go = (by) => {
                this.open(step.number + by);
                this.element.scrollIntoView({ block: "start" });
            };
            return [make("button", { type: "button", className: "button", disabled: step.number === 1, onclick: () => go(-1) }, "Back"),
                make("button", { type: "button", className: "button main", onclick: () => { this.setDone(step, true); if (!isLast) go(1); } }, isLast ? "Done, that was the last step" : "Done, next step")];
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
            this.mapCanvas = make("canvas", { className: "map", role: "img", "aria-label": `Layer ${this.y + 1} from above. The list on this page says what is new.` });
            this.mapBox = make("div", { className: "map-box", tabindex: 0, role: "group", "aria-label": "Map, scroll to see all of it" }, this.mapCanvas);
            this.under = make("p", { className: "under", "aria-live": "polite" }, "Point at or tap a block to see what it is.");
            this.mapCanvas.addEventListener("pointermove", (event) => this.pointAt(event));
            this.mapCanvas.addEventListener("click", (event) => this.pointAt(event));
            this.resize.disconnect();
            this.resize.observe(this.mapBox);
            const layers = this.layers.length > 1 && make("div", { className: "layer-choice", role: "group", "aria-label": "Layer on the map" }, this.layers.map((y) =>
                make("button", { type: "button", className: "button small", "aria-pressed": String(y === this.y), onclick: (event) => {
                    this.y = y;
                    [...event.currentTarget.parentElement.children].forEach((button) => button.setAttribute("aria-pressed", String(button === event.currentTarget)));
                    this.drawMap();
                } }, build.layerText(y))));
            const caption = make("span", {});
            const describe = () => {
                caption.textContent = ` north is up.${step.kind === "fill" || step.kind === "levers" || step.things ? "" : App.mapLines.isOn ? " The outlined blocks are new." : " The faded blocks are from earlier steps."}`;
            };
            describe();
            const lines = App.linesSwitch(App.mapLines, () => {
                describe();
                this.drawMap();
            });
            return make("figure", { className: "step-map" }, make("figcaption", {}, make("strong", {}, "From above:"), caption), lines.element, layers, this.mapBox, this.under, this.legend(step));
        }

        picture3d(step) {
            const { build } = this;
            this.viewer = undefined;
            if (!build.renderer) {
                return make("p", { className: "quiet" }, "This browser can't draw the 3D picture. Everything else works.");
            }
            const canvas = make("canvas", { className: "view", role: "img", "aria-label": "The build so far in 3D. Arrow keys turn it, plus and minus zoom." });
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
                restChoice.allow(App.previous.isOn, "only with previous layers");
                viewer.redraw();
                await build.showAlone(step);
                viewer.redraw();
            };
            const restChoice = App.seeThroughSwitch(update);
            update();
            return make("figure", { className: "step-view" }, make("figcaption", {}, make("strong", {}, "In 3D:"), " drag to turn it, use the right mouse button or hold Shift to move it.", make("span", { className: "full-only" }, " Scroll or pinch to zoom.")), canvas,
                make("div", { className: "choices" }, App.previousSwitch(update).element, App.linesSwitch(App.viewLines, () => viewer.redraw(), App.LINES_TIP).element, restChoice.element), App.viewButtons(this.viewer));
        }

        legend(step) {
            const { structure, plan } = this.build;
            if (step.kind === "fill" || step.things)
                return make("p", { className: "legend" }, "The numbers are the same as in the list.");
            if (step.kind === "water" || step.kind === "lava")
                return make("p", { className: "legend" }, LEGEND.drop);
            const used = new Set();
            for (const cell of step.cells) {
                const block = structure.blockAt(cell);
                const { arrow, mark } = App.describe(block, structure.data.get(cell));
                if (arrow >= 0)
                    used.add(arrow > 1 ? "arrow" : "ring");
                if (plan.planner.needsTemporary.has(cell))
                    used.add("temporary");
                if (App.chestNote(structure, cell).startsWith("half"))
                    used.add("joint");
                if (mark && block.id !== "lever")
                    used.add({ C: "mode", S: "mode", T: "half", eye: "face" }[mark] ?? (block.id === "noteblock" ? "note" : "delay"));
            }
            return used.size > 0 && make("ul", { className: "legend" }, [...used].map((name) => make("li", {}, LEGEND[name])));
        }

        drawMap() {
            if (!this.mapBox?.isConnected)
                return;
            this.size = App.cellSize(this.build.structure, this.mapBox.clientWidth);
            this.map.draw(this.mapCanvas, { step: this.step.number, y: this.y, cells: this.cells, size: this.size, picked: this.picked, numbers: this.numbers, hasLines: App.mapLines.isOn });
        }

        pointAt(event) {
            const { structure, plan } = this.build;
            const cell = this.map.cellUnder(this.mapCanvas, event, this.y, this.size);
            const block = structure.blockAt(cell);
            const isThere = cell >= 0 && plan.stepOf[cell] >= 0 && plan.stepOf[cell] <= this.step.number;
            const place = cell >= 0 && this.build.positionText(structure.position(cell));
            this.under.textContent = cell < 0 ? "Point at or tap a block to see what it is." : isThere ? `${[App.isLiquid(block.id) ? App.nameOf(block.id) : App.nameOf(App.idOfBlock(block.id)), ...this.wayText(cell, this.step), ...this.powerText(cell, this.step), ...(block.id === "redstone_wire" ? this.climbsLater(cell, this.step).map(({ side, step }) => `goes up to the ${App.sideWords(side)} in step ${step}`) : [])].join(", ")}. ${place}${plan.waterStepOf[cell] >= 0 ? ". Holds water" : ""}` : `Nothing yet. ${plan.planner.lateParts.has(cell) ? `${App.nameOf(App.idOfBlock(block.id))} goes here in step ${plan.stepOf[cell]}. ` : ""}${place}`;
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
            const [later] = /rail$/.test(block.id) ? this.climbsLater(cell, step) : [];
            if (later)
                return [`flat for now, goes up to the ${App.sideWords(later.side)} in step ${later.step}`];
            const open = this.openSlopes().find((slope) => slope.cell === cell);
            return open?.moment > step.number ? [...text, `step ${open.moment} says how`] : text;
        }

        // Redstone is drawn off until the step that gives it power.
        powerText(cell, { number }) {
            const power = this.build.plan.glowsFrom.get(cell);
            return power?.isKnown && power.from > number ? [`off for now, gets power in step ${power.from}`] : [];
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

        slopeTips({ number }) {
            const { build } = this;
            const slopes = this.openSlopes().filter(({ moment }) => moment === number);
            if (slopes.length === 0)
                return [];
            const isOne = slopes.length === 1;
            const placeOfRail = ({ cell, side }) => `${build.positionText(build.structure.position(cell))} (up to the ${App.sideWords(side)})`;
            const listed = slopes.slice(0, MOST_SLOPES).map(placeOfRail).join("; ") + (slopes.length > MOST_SLOPES ? `; and ${slopes.length - MOST_SLOPES} more` : "");
            return [[`${isOne ? "One rail slopes" : `${count(slopes.length)} rails slope`} up, but the file has no rail up there: ${listed}.`,
                `To get ${isOne ? "that slope" : "those slopes"}, put a spare rail on top of the block ${isOne ? "it goes" : "each one goes"} up to, then break the spare rail. Check that the slope stays.`,
                slopes.some(({ hasBlock }) => !hasBlock) && "If there's no block to put it on, use dirt for a moment.",
                slopes.some(({ isTaken }) => isTaken) && "If something is in that spot already, take it out first and put it back afterwards."].filter(Boolean).join(" ")];
        }

        climbTips(step) {
            const { structure } = this.build;
            const climbing = step.cells.filter((cell) => this.climbsLater(cell, step).length > 0);
            const rails = climbing.filter((cell) => structure.blockAt(cell).id !== "redstone_wire").length;
            const dust = climbing.length - rails;
            const what = [rails && many(rails, "rail"), dust && `${count(dust)} redstone`].filter(Boolean).join(" and ");
            return climbing.length ? [`${what} here will go up a block later. ${climbing.length === 1 ? "It lies" : "They lie"} flat until the next one up there is placed, and then ${climbing.length === 1 ? "changes by itself" : "change by themselves"}.`] : [];
        }

        tips(step) {
            const { structure, plan } = this.build;
            const tips = [];
            const ids = step.cells.map((cell) => structure.blockAt(cell).id);
            const has = (pattern) => ids.some((id) => pattern.test(id));
            const temporary = step.cells.filter((cell) => plan.planner.needsTemporary.has(cell)).length;
            if (temporary)
                tips.push(`${many(temporary, "block has", "blocks have")} nothing beside ${temporary === 1 ? "it" : "them"} yet (marked !). Build up to ${temporary === 1 ? "it" : "them"} with dirt and break the dirt afterwards.`);
            if (step.kind === "machine" && has(/^hopper$/))
                tips.push("Hoppers pour into the block you click. Sneak while you click a chest or another hopper, so it doesn't open.");
            if (["attached", "ahead"].includes(step.kind) && has(/repeater$|comparator$/))
                tips.push("Repeaters and comparators point away from you when you place them.");
            if (["attached", "ahead"].includes(step.kind) && ids.includes("lever"))
                tips.push("Leave all levers off for now. A later step says which ones to switch on.");
            if (step.kind !== "fill" && step.kind !== "levers")
                tips.push(...this.climbTips(step));
            tips.push(...this.slopeTips(step));
            if (step.kind === "ahead")
                tips.push(...this.aheadTips(step));
            if (step.isLate)
                tips.push(...this.torchTips(step), ...this.blinkTips(step));
            if (has(/^observer$/))
                tips.push("Observers may fire while you build. That's fine.");
            if (step.kind === "water") {
                const inside = step.cells.filter((cell) => !App.isLiquid(structure.blockAt(cell).id)).length;
                if (inside)
                    tips.push(`${inside === step.cells.length ? "All of this water goes" : `${inside} of these go`} inside a block that's already there. Use the bucket on that block. On chests and other things that open, sneak first.`);
                if (step.cells.length > 1)
                    tips.push("Every marked spot is its own bucket of water, also when water already flows there.");
                if (has(/^bubble_column$/))
                    tips.push("Bubble columns need a water source in every block of the column. They start by themselves above soul sand or magma.");
            }
            if (step.kind === "fill" && step.containers.some(({ isCoveredLater }) => isCoveredLater))
                tips.push("Fill these now. Later steps close them in, and then you can't get to them anymore.");
            if (step.isEarly && step.kind === "levers")
                tips.push("Switch these on now. Later steps close them in, and then you can't get to them anymore.");
            if (step.isEarly && step.kind === "things")
                tips.push("Put these down now. Later steps close them in, and then you can't get to them anymore.");
            if (step.isEarly && step.kind === "mobs")
                tips.push("Get these in now. Later steps close them in, and then you can't get to them anymore.");
            if (step.kind === "mobs")
                tips.push("This is where they stood when the build was saved. If they can walk around in there, the exact spot doesn't matter.");
            if (step.kind === "close")
                tips.push("These blocks waited on purpose. With them in place you couldn't get to the spots of the step before.");
            tips.push(...this.closedTips(step));
            if (step.kind === "fill" && step.containers.some(({ id }) => id === "hopper" || id === "hopper_minecart"))
                tips.push("A hopper passes its items on right away unless redstone locks it. If the items leave, put a switched-on lever next to it while you build.");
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
                return `You can't get to ${spots.length === 1 ? `the spot at ${placeOfCell(spots[0].cell)}` : `${spots.length} of these spots`} right now. Break the ${App.nameOf(App.idOfBlock(structure.blockAt(opener).id))} at ${placeOfCell(opener)} first, and put it back after this step.`;
            });
            if (openers.length > MOST_OPENERS)
                tips.push(`${many(openers.length - MOST_OPENERS, "more spot is", "more spots are")} shut off by one block too. Break that block and put it back afterwards.`);
            if (others.length)
                tips.push(`${others.length === 1 ? `The spot at ${placeOfCell(others[0].cell)} is` : `${count(others.length)} of these spots are`} hard to get to. Dig or break your way in from the nearest side, and put those blocks back afterwards.`);
            return tips;
        }

        aheadTips({ cells, number }) {
            const { build } = this;
            const torches = build.plan.steps.find((step) => step.number > number && step.kind === "torches");
            const isTall = new Set(cells.map((cell) => build.structure.position(cell)[1])).size > 1;
            return [`This goes in early, so the torches${torches ? ` in step ${torches.number}` : ""} go dark as soon as you place them. After that the guide goes back to layer by layer.`,
                isTall && "Start with the lowest layer and work up. If a block has nothing to hold on to yet, do the layer above it first."].filter(Boolean);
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
                ...say(/^tnt$/, "Careful, the blink can light the TNT next to a torch. Break that TNT first and put it back when the torch is dark."),
                ...say(/piston$/, "The blink can move a piston next to a torch. If it pushed a block away, put that block back."),
                ...say(/^(dropper|dispenser|crafter)$/, "The blink can make a machine next to a torch throw out an item. If it does, put the item back.", isFilled),
                ...say(/copper_bulb$/, "The blink can switch a copper bulb next to a torch. If it does, switch it back with a button.")
            ];
        }

        torchTips({ cells, waitsFor, isCovered }) {
            const isOne = cells.length === 1;
            if (waitsFor === "torches") {
                return [isCovered ? `Later steps cover ${isOne ? "this spot, so it goes" : "these spots, so they go"} in before the torch next to ${isOne ? "it" : "them"}. That torch may set ${isOne ? "it" : "them"} off for a moment.`
                    : `The guide left ${isOne ? "this" : "these"} out until now, so the torches that stay off couldn't set ${isOne ? "it" : "them"} off. Check that those torches are dark first.`];
            }
            const covered = `Later steps cover ${isOne ? "this spot, so it has" : "these spots, so they have"} to go in now.`;
            if (waitsFor === "unknown")
                return [`${isOne ? "This torch is" : "These torches are"} off in the file, but the guide can't tell what switches ${isOne ? "it" : "them"} off. ${isOne ? "It" : "They"} may glow until the machine runs.`, isCovered && covered].filter(Boolean);
            if (waitsFor === "later")
                return [`${isOne ? "This torch glows" : "These torches glow"} for now and ${isOne ? "goes" : "go"} dark later, when ${isOne ? "its" : "their"} power is there.`, covered];
            return [`${isOne ? "This torch" : "These torches"} may blink once and then go dark, because the block ${isOne ? "it sits" : "they sit"} on has power now. If ${isOne ? "it keeps" : "one keeps"} glowing, check the redstone around it.`];
        }

        parts(step) {
            if (step.kind === "fill")
                return this.fillList(step);
            if (step.things)
                return this.thingList(step);
            return make("section", {}, make("h3", {}, step.kind === "levers" ? "These go on" : "You need"), make("ul", { className: "parts" }, this.groupParts(step).map(({ item, count: amount, ways }) =>
                make("li", {}, this.build.icons.of(item), make("div", {}, make("p", {}, make("strong", {}, `${count(amount)} × `), App.itemText(item)), this.wayList(ways)))))
            , step.cells.length > 0 && make("p", { className: "quiet" }, "Pick a line to see those blocks on the map."));
        }

        wayList(ways) {
            return make("ul", { className: "ways" }, [...ways].map(([text, { cells, amount }]) => make("li", {}, make("button", { type: "button", className: "way", "aria-pressed": "false", onclick: (event) => this.pick(event.currentTarget, cells) }, `${ways.size > 1 ? `${count(amount)} × ` : ""}${text || "as shown on the map"}`))));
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
                    add(App.item(`${step.kind}_bucket`), 1, App.isLiquid(block.id) ? "in the open spot" : `inside the ${App.nameOf(App.idOfBlock(block.id))}`, cell);
                    continue;
                }
                const text = this.wayText(cell, step).filter((part) => block.id !== "lever" || !/^switched/.test(part));
                text.push(...[App.chestNote(structure, cell)].filter(Boolean));
                if (step.kind !== "levers")
                    text.push(...App.signText(data).map(({ side, text: words }) => `write on the ${side}: "${words}"`));
                App.itemsForBlock(structure, cell).forEach(({ item, count: amount }, i) => add(item, amount, i === 0 ? text.join(", ") : `goes in the ${App.nameOf(App.idOfBlock(block.id))}`, cell));
                structure.extras.filter((extra) => extra.cell === cell).forEach((extra) => App.itemsForBlock(structure, cell, extra.block).forEach(({ item, count: amount }) => add(item, amount, "in the same spot as another block", cell)));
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
            const isOne = placed.length === 1;
            const title = `What goes in ${App.theseKinds(placed)}`;
            const element = make("section", { className: "contents" }, make("h3", {}, title),
                make("p", {}, `Leave ${isOne ? "it" : "them"} empty for now, so nothing starts running too early. The guide tells you when to fill ${isOne ? "it" : "them"}.`),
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
            const isOne = containers.length === 1;
            const when = numbers.length === 1 ? `step ${numbers[0]}` : numbers.length === 2 ? `steps ${numbers.join(" and ")}` : `steps ${numbers[0]} to ${numbers.at(-1)}`;
            return make("section", { className: "card goes-in" },
                make("h3", {}, `Items go in ${App.theseKinds(containers)}`),
                make("p", {}, `Leave ${isOne ? "it" : "them"} empty for now. You fill ${isOne ? "it" : "them"} in ${when}.`),
                make("ul", {}, sorted.slice(0, MOST_INSIDE).map(({ item, amount }) => make("li", {}, build.icons.of(item), make("span", {}, make("strong", {}, `${count(amount)} × `), App.itemText(item)))),
                    sorted.length > MOST_INSIDE && make("li", { className: "quiet" }, `and ${many(sorted.length - MOST_INSIDE, "more kind")}`)),
                make("button", { type: "button", className: "button small", onclick: showSlots }, "See every slot"));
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
                `Fill ${bySteps.size > 1 ? `${count(amount)} ` : ""}in step ${number}`));
            return make("li", { className: "card" },
                make("header", {}, make("h3", {}, group.length > 1 && `${count(group.length)} × `, first.name, first.customName && make("small", {}, `named "${first.customName}"`)),
                    group.length === 1 && make("span", { className: "quiet" }, build.positionText(first.position))),
                group.length > 1 && make("p", { className: "quiet" }, "The same in each one:"),
                App.slotGrid(build, first), App.slotList(build, first), make("div", { className: "fill-steps" },
                    cells.length > 0 && make("button", { type: "button", className: "way", "aria-pressed": "false", onclick: (event) => this.showOnMap(event.currentTarget, cells) }, "Show on the map"), links));
        }

        // What to bring for this step and the ones around it, as much as fits in the inventory.
        trip(step) {
            const { build } = this;
            const { progress, icons } = build;
            const element = make("details", { className: "trip" });
            const heading = make("summary", {});
            const body = make("div", {});
            const link = make("button", { type: "button", className: "link", onclick: () => { element.open = true; element.scrollIntoView({ block: "start" }); } });
            const stepsOf = ({ from, to }) => (from === to ? `step ${from}` : `steps ${from} to ${to}`);
            const partOf = ({ part, parts }) => (parts > 1 ? `, part ${part} of ${parts}` : "");
            let at = build.trips().findIndex(({ to }) => to >= step.number);

            const slots = make("input", { type: "number", min: 1, max: MOST_SLOTS, inputmode: "numeric", value: progress.saved.slots });
            slots.addEventListener("change", () => {
                progress.change({ slots: Math.min(MOST_SLOTS, Math.max(1, Math.round(Number(slots.value)) || 27)) });
                slots.value = progress.saved.slots;
                at = build.trips().findIndex(({ to }) => to >= step.number);
                fill();
            });
            const move = (by) => make("button", { type: "button", className: "button small", onclick: () => { at += by; fill(); } }, by < 0 ? "Trip before" : "Next trip");
            const [before, after] = [move(-1), move(1)];
            const position = make("p", { className: "trip-number", role: "status" });

            const row = (trip, each) => {
                const { item, bring, isRefilled } = each;
                const tick = make("input", { type: "checkbox", checked: progress.isPacked(trip, each) });
                const label = make("label", { className: "trip-item" }, tick, icons.of(item), make("span", {}, make("strong", {}, `${count(bring)} × `), App.itemText(item),
                    make("small", {}, [App.inStacks(bring, item.max), isRefilled && "refill between pours", item.customName && "name it at an anvil", ...item.details, item.inside.length > 0 && "already filled, the filling step shows with what"].filter(Boolean).join(", "))));
                const refresh = () => label.classList.toggle("is-packed", tick.checked);
                tick.addEventListener("change", () => { progress.setPacked(trip, each, tick.checked); refresh(); });
                refresh();
                return make("li", {}, label);
            };
            const notes = (trip) => {
                const { stepOf, planner } = build.plan;
                const inAir = trip.part === 1 ? [...planner.needsTemporary].filter((cell) => stepOf[cell] >= trip.from && stepOf[cell] <= trip.to).length : 0;
                return [
                    trip.parts > 1 && `Step ${trip.from} needs more than fits at once, so it takes ${trip.parts} trips.`,
                    inAir > 0 && `Bring some dirt too: ${many(inAir, "block starts", "blocks start")} in the air. It isn't counted here.`
                ].filter(Boolean);
            };
            const fill = () => {
                const trips = build.trips();
                const trip = trips[at];
                heading.textContent = `Bring for ${stepsOf(trip)}${partOf(trip)} (${trip.slots} of ${many(progress.saved.slots, "slot")})`;
                position.textContent = `Trip ${count(at + 1)} of ${count(trips.length)}`;
                before.disabled = at === 0;
                after.disabled = at === trips.length - 1;
                link.textContent = `What to bring for ${stepsOf(trip)}${partOf(trip)}`;
                body.replaceChildren(...notes(trip).map((text) => make("p", {}, text)),
                    trip.rows.length ? make("ul", { className: "trip-items" }, trip.rows.map((each) => row(trip, each))) : make("p", { className: "quiet" }, "You don't need any items for this."));
            };
            fill();
            element.append(heading, make("div", { className: "trip-tools" }, position, before, after,
                make("label", { className: "trip-slots" }, make("span", {}, "Free slots"), slots), make("p", { className: "quiet" }, "27 is your inventory without the hotbar, so tools and food still fit.")), body);
            element.open = this.isTripOpen;
            element.addEventListener("toggle", () => { this.isTripOpen = element.open; });
            return { element, link };
        }

        fillList(step) {
            const { build } = this;
            const wanted = step.containers.map((container, i) => ({ container, number: i + 1 })).filter(({ container }) => !build.progress.isSkipped(container.index));
            if (wanted.length === 0)
                return make("p", {}, `You chose to leave the ${App.kindNames(step.containers)} empty. `, make("button", { type: "button", className: "link", onclick: () => this.go("containers") }, "Change that"));
            return make("ol", { className: "fills" }, wanted.map(({ container, number }) => make("li", { className: "card" },
                make("header", {}, make("span", { className: "number" }, String(number)), make("h3", {}, container.name, container.customName && make("small", {}, `named "${container.customName}"`)), make("span", { className: "quiet" }, build.positionText(container.position))),
                App.slotGrid(build, container), App.slotList(build, container))));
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
                    `${titleOf(step)}${isAnywhere(step) ? "" : `, ${placeOf(build, step).toLowerCase()}`}`), build.progress.isDone(step) && make("span", { className: "quiet" }, " done"))));
            });
            return details;
        }

        updateSteps() {
            const done = this.build.plan.steps.filter((step) => this.build.progress.isDone(step)).length;
            this.stepCount.textContent = `All steps (${done} of ${this.build.plan.steps.length} done)`;
        }
    }

    Object.assign(App, { GuidePage, stepTitle: titleOf });
})();
