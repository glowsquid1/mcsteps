// One opened file: everything worked out from it, what the player ticked off, and small helpers for making the page.
(function () {
    const App = globalThis.App ??= {};
    const { t, tn, count, small } = App;

    // With more kinds of filled shulker boxes than this in one container, they start folded.
    const MOST_OPEN = 3;

    // Makes an element. Text always goes in as text, never as HTML, because names in the file can hold anything.
    function make(tag, options = {}, ...children) {
        const element = document.createElement(tag);
        for (const [name, value] of Object.entries(options)) {
            if (value === undefined || value === false || value === null)
                continue;
            if (name.startsWith("on"))
                element.addEventListener(name.slice(2), value);
            else if (name === "className" || name === "value" || name === "checked" || name === "disabled" || name === "indeterminate")
                element[name] = value;
            else
                element.setAttribute(name, value === true ? "" : value);
        }
        element.append(...children.flat(Infinity).filter((child) => child !== undefined && child !== null && child !== false && child !== ""));
        return element;
    }

    // "Hopper" to "hoppers", "Minecart with Chest" to "minecarts with chest".
    function pluralOf(name) {
        const [thing, ...rest] = name.split(" with ");
        const more = /shelf$/.test(thing) ? thing.replace(/f$/, "ves") : /(s|x|ch|sh)$/.test(thing) ? `${thing}es` : `${thing}s`;
        return [more, ...rest].join(" with ");
    }

    const listed = (parts) => (parts.length > 1 ? t("{list} and {last}", { list: parts.slice(0, -1).join(", "), last: parts.at(-1) }) : parts.join(""));
    // Only English has rules for this here. Other languages get "3 × Hopper".
    const kindWithAmount = (name, amount) => (App.isEnglish() ? `${count(amount)} ${amount === 1 ? name : pluralOf(name)}` : `${count(amount)} × ${name}`);

    // What kinds of containers these are, the most common first, as [name, how many].
    function kindsOf(containers) {
        const kinds = new Map();
        for (const { name } of containers)
            kinds.set(small(name), (kinds.get(small(name)) ?? 0) + 1);
        return [...kinds].sort((a, b) => b[1] - a[1]);
    }

    // "44 double chests, 12 barrels and 1 hopper". With a lot of kinds, the last ones are counted together.
    function countedKinds(containers, most = 5) {
        const kinds = kindsOf(containers);
        const shown = kinds.length > most ? kinds.slice(0, most - 1) : kinds;
        const others = kinds.slice(shown.length).reduce((sum, [, amount]) => sum + amount, 0);
        return listed([...shown.map(([name, amount]) => kindWithAmount(name, amount)), ...(others ? [t("{n} others", { n: count(others) })] : [])]);
    }

    // The same without numbers: "double chests, barrels and hopper".
    function kindNames(containers, most = 3) {
        const kinds = kindsOf(containers);
        const names = kinds.slice(0, most).map(([name, amount]) => (amount === 1 || !App.isEnglish() ? name : pluralOf(name)));
        return kinds.length > most ? t("{list} and more", { list: names.join(", ") }) : listed(names);
    }

    // "the dropper and hopper", or "7 double chests and 1 hopper" when there's more than one of a kind.
    function theseKinds(containers) {
        return kindsOf(containers).every(([, amount]) => amount === 1) ? t("the {kinds}", { kinds: kindNames(containers, Infinity) }) : countedKinds(containers);
    }

    class Build {
        static async open(bytes, fileName, { renderer, icons, say }) {
            const build = new Build();
            Object.assign(build, { renderer, icons });
            await say(t("Reading the blocks"));
            build.structure = await App.openStructure(bytes, fileName);
            await say(t("Counting the materials"));
            build.containers = App.findContainers(build.structure);
            build.containers.forEach((container, index) => { container.index = index; });
            build.materials = App.countMaterials(build.structure, build.containers);
            await say(t("Working out the building order"));
            build.plan = await App.makePlan(build.structure, build.containers);
            if (build.plan.steps.some(({ kind }) => kind === "mobs"))
                await build.getMobs(say);
            build.things = App.findThings(build.structure, build.plan.steps);
            await say(t("Making the pictures"));
            build.signs = [];
            if (renderer) {
                await build.getSigns();
                build.scene = await renderer.structureScene(build.structure, build.plan.stepOf, build.plan.waterStepOf, (cell) => build.plan.glowsFrom.get(cell)?.from ?? 0, undefined, build.things.concat(build.signs));
                if (build.scene.isCutOff)
                    build.structure.notes.push(t("This build is so big that the pictures leave out part of it. The lists and steps are complete."));
            }
            build.key = App.fingerprint(bytes);
            build.progress = new App.Progress(build.key);
            build.reach = Math.hypot(...build.structure.size);
            return build;
        }

        close() {
            if (this.scene)
                this.renderer.forget(this.scene);
            this.unfocus();
            this.forgetAlone();
        }

        // Where the north-west bottom corner stands. All positions are counted from there.
        get corner() { return this.progress.saved.corner ?? [0, 0, 0]; }

        positionOf(position) {
            return position.map((value, axis) => value + this.corner[axis]);
        }

        positionText(position) {
            const [x, y, z] = this.positionOf(position);
            return `X ${x}, Y ${y}, Z ${z}`;
        }

        isPlaced(cell, step) {
            return cell >= 0 && this.plan.stepOf[cell] >= 0 && this.plan.stepOf[cell] <= step;
        }

        // The two corners around every block of these layers in the finished build.
        boxOfLayers(from, to) {
            this.layerBoxes ??= this.findLayerBoxes();
            const boxes = this.layerBoxes.slice(Math.max(0, from), to + 1).filter(Boolean);
            const corner = (pick, i) => [0, 1, 2].map((axis) => pick(...boxes.map((box) => box[i][axis])));
            return boxes.length ? [corner(Math.min, 0), corner(Math.max, 1)] : [[0, 0, 0], this.structure.size];
        }

        findLayerBoxes() {
            const { structure, plan } = this;
            const boxes = Array(structure.height);
            for (let cell = 0; cell < structure.volume; cell++) {
                if (plan.stepOf[cell] < 0)
                    continue;
                const place = structure.position(cell);
                const [low, high] = boxes[place[1]] ??= [[...place], [...place]];
                place.forEach((value, axis) => {
                    low[axis] = Math.min(low[axis], value);
                    high[axis] = Math.max(high[axis], value + 1);
                });
            }
            return boxes;
        }

        layerText(y) {
            return this.progress.saved.corner ? t("Layer {n} (Y {y})", { n: y + 1, y: y + this.corner[1] }) : t("Layer {n}", { n: y + 1 });
        }

        // Without the shapes, animals and mobs still get a box with their name.
        async getMobs(say) {
            await say(t("Getting the animals and mobs"));
            try {
                const atlas = await App.loadMobs();
                this.renderer?.addMobs(await App.loadImage(atlas));
            } catch (error) {
                console.warn(error.message);
            }
        }

        // The words on the signs. Without them the signs stay empty.
        async getSigns() {
            const found = App.findSigns(this.structure, this.plan.stepOf);
            if (found.signs.length === 0)
                return;
            this.renderer.addSigns(await App.drawSigns(found));
            this.signs = found.signs;
        }

        // What a step is about that isn't a block: what it puts down, or the minecarts and stands it fills.
        thingsOf(step) {
            const filled = new Set((step.containers ?? []).map(({ entity }) => entity).filter(Boolean));
            return filled.size ? this.things.filter(({ entity }) => filled.has(entity)) : step.things ?? [];
        }

        // Every spot of a step, with those of minecarts and the like.
        cellsOf(step) {
            const { structure } = this;
            return [...new Set(step.cells.concat(this.thingsOf(step).map(({ position }) => structure.index(...position)).filter((cell) => cell >= 0)))];
        }

        // The layers a step is on.
        heightsOf(step) {
            return step.cells.map((cell) => this.structure.position(cell)[1]).concat(this.thingsOf(step).map(({ layer }) => layer));
        }

        // The lines around everything of a step. highest and lowest: only what is on these layers.
        linesOf(step, lowest = 0, highest = Infinity) {
            const isWanted = (layer) => layer >= lowest && layer <= highest;
            const cells = step.cells.filter((cell) => isWanted(this.structure.position(cell)[1]));
            return new Float32Array([...App.outline(this.structure, cells), ...this.thingsOf(step).filter(({ layer }) => isWanted(layer)).flatMap(({ lines }) => lines)]);
        }

        // In a filling step nothing is new, so the containers get drawn once more on top, in full colour. So does the redstone that goes on because of it.
        async focusOn(step) {
            this.unfocus();
            if (!this.renderer || step.kind !== "fill" && step.kind !== "levers")
                return;
            const scene = await this.sceneOf(step);
            this.unfocus();
            this.focusScene = { scene, step: step.number };
        }

        // The redstone that gets its power in this step.
        switchedOnBy({ number }) {
            return [...this.plan.glowsFrom].filter(([, { from, isKnown }]) => from === number && isKnown !== false).map(([cell]) => cell);
        }

        // Only what belongs to one step, without anything around it.
        sceneOf(step) {
            const { plan, structure, renderer } = this;
            const isPlacing = step.kind !== "fill" && step.kind !== "levers";
            const cells = [...new Set(step.cells.concat(step.flow ?? [], isPlacing ? [] : this.switchedOnBy(step)))];
            const wanted = new Set(cells);
            const pick = (isWanted) => new Proxy({}, { get: (_, cell) => (isWanted(Number(cell)) ? 0 : -1) });
            const isShown = (cell) => wanted.has(cell) && (!isPlacing || plan.stepOf[cell] === step.number);
            const extras = this.thingsOf(step).concat(this.signs.filter(({ cell }) => isShown(cell)));
            return renderer.structureScene(structure, pick(isShown),
                pick((cell) => isPlacing && wanted.has(cell) && plan.waterStepOf[cell] === step.number), (cell) => (plan.glowsFrom.get(cell)?.from > step.number ? App.NEVER : 0), cells, extras.map((thing) => ({ ...thing, step: 0 })));
        }

        // Gets the picture of one step on its own ready. Only the last one asked for is kept.
        async showAlone(step) {
            if (this.wantedAlone === step.number)
                return;
            this.wantedAlone = step.number;
            const scene = await this.sceneOf(step);
            if (this.wantedAlone !== step.number) {
                this.renderer.forget(scene);
                return;
            }
            this.forgetAlone();
            this.alone = { scene, step: step.number };
            this.wantedAlone = step.number;
        }

        forgetAlone() {
            if (this.alone)
                this.renderer.forget(this.alone.scene);
            this.alone = this.wantedAlone = undefined;
        }

        unfocus() {
            if (this.focusScene)
                this.renderer.forget(this.focusScene.scene);
            this.focusScene = undefined;
        }

        filledContainers() {
            return this.containers.filter(({ slots }) => slots.length > 0);
        }

        containersToFill() {
            return this.filledContainers().filter(({ index }) => !this.progress.isSkipped(index));
        }

        // The whole build in trips that each fit in the inventory.
        trips() {
            const { slots, skipped } = this.progress.saved;
            const key = `${slots}/${skipped.join()}`;
            if (this.tripsKey !== key) {
                this.tripsKey = key;
                this.knownTrips = App.planTrips(this.structure, this.plan.steps, slots, ({ index }) => this.progress.isSkipped(index));
            }
            return this.knownTrips;
        }

        stepThatFills(container) {
            return this.plan.steps.find((step) => step.kind === "fill" && step.containers.includes(container));
        }
    }

    const holdsItems = ({ item }) => item.inside.length > 0;
    // Shulker boxes with things inside that are in here.
    const countPacked = (slots) => slots.filter((slot) => holdsItems(slot) && /shulker_box$/.test(slot.item.id)).reduce((sum, slot) => sum + slot.count, 0);

    // The slots of a container, laid out like in the game. A shulker box with things inside opens its own slots in the list below.
    function slotGrid(build, { size, columns, slots, slotNames }) {
        const bySlot = new Map(slots.map((slot) => [slot.slot, slot]));
        const boxes = Array.from({ length: Math.max(size, ...slots.map(({ slot }) => slot + 1)) }, (_, index) => {
            const filled = bySlot.get(index);
            const label = slotNames?.[index] ?? t("Slot {n}", { n: index + 1 });
            const isPacked = filled && holdsItems(filled);
            const open = (event) => {
                const inside = event.currentTarget.closest(".slot-grid").nextElementSibling.querySelector(`:scope > li > .inside[data-slots~="${index}"]`);
                inside.open = true;
                inside.scrollIntoView({ block: "nearest" });
            };
            return make("div", { className: `slot${isPacked ? " is-packed" : ""}`, onclick: isPacked && open,
                title: filled ? `${label}: ${filled.count} ${itemText(filled.item)}${isPacked ? `. ${t("Click to see what's inside")}` : ""}` : label },
                filled && build.icons.of(filled.item), filled && filled.count > 1 && make("span", { className: "slot-count" }, String(filled.count)));
        });
        return make("div", { className: "slot-grid", style: `--columns: ${columns}`, "aria-hidden": "true" }, boxes);
    }

    // Says what to do with shulker boxes that go in with things inside.
    function packedNote(slots) {
        const amount = countPacked(slots);
        return amount > 0 && make("p", { className: "packed-note" }, tn(amount, "There's a shulker box in here with items inside. Fill it first: put it down, put its items in and break it. It keeps what's inside. Then put it in here.",
            "There are {n} shulker boxes in here with items inside. Fill them first: put each one down, put its items in and break it. They keep what's inside. Then put them in here."));
    }

    const itemText = ({ name, customName }) => (customName ? t("{name} named \"{customName}\"", { name, customName }) : name);

    // "1 to 5, 9" instead of "1, 2, 3, 4, 5, 9".
    function ranges(numbers) {
        const parts = [];
        for (const number of numbers) {
            const last = parts.at(-1);
            if (last?.[1] === number - 1)
                last[1] = number;
            else
                parts.push([number, number]);
        }
        return parts.map(([from, to]) => (from === to ? String(from) : to === from + 1 ? `${from}, ${to}` : t("{from} to {to}", { from, to }))).join(", ");
    }

    // The same contents in words: which item, how many, in which slots.
    function slotList(build, { slots, slotNames }) {
        const groups = new Map();
        for (const { slot, count: amount, item } of slots) {
            const key = `${amount}x${item.key}`;
            groups.set(key, groups.get(key) ?? { item, amount, slots: [] });
            groups.get(key).slots.push(slot);
        }
        const packedKinds = [...groups.values()].filter(holdsItems).length;
        return make("ul", { className: "slot-list" }, [...groups.values()].map(({ item, amount, slots: places }) => {
            const list = slotNames ? places.map((place) => slotNames[place] ?? place + 1).join(", ") : ranges(places.map((place) => place + 1));
            const where = slotNames ? places.length > 1 ? t("in each of {list}", { list }) : t("in {list}", { list }) : places.length > 1 ? t("in each of slots {list}", { list }) : t("in slot {list}", { list });
            return make("li", {}, make("strong", {}, `${amount} ${itemText(item)}`), ` ${where}`,
                item.details.length > 0 && make("span", { className: "quiet" }, ` (${item.details.join(", ")})`),
                item.inside.length > 0 && make("details", { className: "inside", open: packedKinds <= MOST_OPEN, "data-slots": places.join(" ") }, make("summary", {}, build.icons.of(item), make("span", {}, t("What goes inside this {name}", { name: itemText(item) }))), slotGrid(build, { size: 27, columns: 9, slots: item.inside }), slotList(build, { slots: item.inside })));
        }));
    }

    Object.assign(App, { make, Build, holdsItems, packedNote, slotGrid, slotList, itemText, countedKinds, kindNames, theseKinds });
})();
