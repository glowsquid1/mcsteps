// The shopping list.
(function () {
    const App = globalThis.App ??= {};
    const { make, count, many } = App;

    // With more kinds than this in the containers, the page first asks which ones to fill, and keeps the list folded.
    const MANY_KINDS = 40;
    const ROWS_AT_ONCE = 100;
    const FILLER = /^(barrier|structure_void|bedrock|light_block.*)$/;

    // Things a player has to know before starting.
    function notesFor(build) {
        const { structure, materials, containers } = build;
        const notes = [...structure.notes];
        const water = materials.placedWater;
        if (water > 1)
            notes.push(`You place ${count(water)} water sources. You don't need that many buckets: refill one or two from an endless water pool.`);
        const waterlogged = structure.waterInside.reduce((sum, value) => sum + (value === 1), 0);
        if (waterlogged > 0)
            notes.push(`${many(waterlogged, "water source goes", "water sources go")} inside other blocks, like slabs or stairs. The guide has a separate step for the water, so you won't miss ${waterlogged === 1 ? "it" : "them"}.`);
        const impossible = App.countContents(containers).filter(({ item }) => App.CREATIVE_ONLY.test(item.id) || FILLER.test(item.id));
        const holds = (key) => ({ item }) => item.key === key || item.inside.some(holds(key));
        for (const { item, count: amount } of impossible) {
            const holders = containers.filter(({ slots }) => slots.some(holds(item.key)));
            notes.push(`The ${App.kindNames(holders)} ${holders.length === 1 ? "holds" : "hold"} ${count(amount)} ${item.name} items. You can't get those in survival. They only hold slots, so use the same number of any cheap item that stacks to 64, and rename it at an anvil so nothing else joins the stack.`);
        }
        for (const [id, amount] of materials.creative)
            notes.push(`${many(amount, App.nameOf(id) + " block")} can't be collected in survival.`);
        if (materials.savingBlocks > 0)
            notes.push(`${many(materials.savingBlocks, "structure block")} left out. ${materials.savingBlocks === 1 ? "It was" : "They were"} only there to save the build.`);
        const hasRails = materials.build.some(({ item }) => /rail$/.test(item.id));
        const hasCarts = materials.things.some(({ item }) => /minecart$/.test(item.id));
        if (hasRails && !hasCarts)
            notes.push("There are rails, but no minecarts were saved in this file. If the build uses minecarts, you have to find out where they go from its video or maker.");
        if (materials.animals.length > 0) {
            const mobs = new Map();
            materials.animals.forEach(({ entity: { id } }) => mobs.set(id, (mobs.get(id) ?? 0) + 1));
            notes.push(`Animals or mobs were saved too: ${[...mobs].map(([id, amount]) => `${count(amount)} ${App.mobName(id)}`).join(", ")}. Bring those yourself. The guide shows where they go.`);
        }
        const temporary = build.plan.planner.needsTemporary.size;
        if (temporary > 0)
            notes.push(`${many(temporary, "block starts", "blocks start")} in the air. Bring some dirt to build up to ${temporary === 1 ? "it" : "them"}.`);
        return notes;
    }

    class MaterialsPage {
        constructor(build, go) {
            Object.assign(this, { build, go });
            this.search = "";
            this.rowsShown = ROWS_AT_ONCE;
        }

        show() {
            const notes = notesFor(this.build);
            this.lists = make("div", { className: "lists" });
            this.element = make("div", { className: "page materials" },
                notes.length > 0 && make("section", { className: "notes" }, make("h2", {}, "Before you start"), make("ul", {}, notes.map((note) => make("li", {}, note)))),
                make("div", { className: "tools" },
                    make("label", { className: "field" }, make("span", {}, "Find an item"), make("input", { type: "search", oninput: (event) => { this.search = event.target.value.toLowerCase(); this.rowsShown = ROWS_AT_ONCE; this.fill(); } })),
                    make("label", { className: "tick" }, make("input", { type: "checkbox", onchange: (event) => { this.hidesReady = event.target.checked; this.fill(); } }), "Hide what I have")),
                this.lists);
            this.fill();
            return this.element;
        }

        fill() {
            const { build } = this;
            this.lists.replaceChildren(this.list("build", "To build with", build.materials.build, this.tripsNote()), build.filledContainers().length > 0 ? this.fillPart() : "");
        }

        tripsNote() {
            const { build } = this;
            const trips = build.trips();
            return trips.length > 1 && make("p", { className: "quiet" }, `The guide splits this${build.containersToFill().length ? " and the items to put in" : ""} into ${count(trips.length)} trips that each fit in your inventory. `,
                make("button", { type: "button", className: "link", onclick: () => this.go("guide", build.progress.saved.step, { showsTrip: true }) }, "Show what to bring"));
        }

        fillPart() {
            const { build } = this;
            const { progress } = build;
            const title = `To put in the ${App.kindNames(build.filledContainers())}`;
            const toFill = build.containersToFill();
            const rows = App.countContents(toFill);
            const isBig = build.materials.fill.length > MANY_KINDS;
            if (isBig && !progress.saved.hasChosen && !this.search)
                return this.question(title);
            const skipped = build.filledContainers().filter((container) => !toFill.includes(container));
            const choose = isBig ? () => { progress.change({ hasChosen: false }); this.fill(); } : () => this.go("containers");
            const extra = make("p", { className: "quiet" }, skipped.length ? `You left out ${App.countedKinds(skipped)}. ` : "Some of this may be things the owner just stored there. ",
                make("button", { type: "button", className: "link", onclick: choose }, "Choose which ones to fill"));
            return this.list("fill", title, rows, extra, isBig);
        }

        // Big storage builds hold hundreds of kinds of items, and often that's just what the owner kept there.
        question(title) {
            const { build } = this;
            const { progress } = build;
            const left = make("p", { role: "status" });
            const refresh = () => {
                const rows = App.countContents(build.containersToFill());
                left.textContent = rows.length ? `That's ${many(rows.length, "kind")} of items, ${count(rows.reduce((sum, row) => sum + row.count, 0))} in total.` : "Then you don't need any items to put in.";
            };
            refresh();
            return make("section", { className: "question" }, make("h2", {}, title), make("h3", {}, "Which ones do you want to fill?"),
                make("p", {}, "Hoppers, droppers and dispensers often hold items that make the machine work. Chests, barrels and shulker boxes may just hold what the owner stored there."),
                make("div", { className: "kinds" }, App.kindTicks(build, refresh)), left,
                make("div", { className: "question-buttons" }, make("button", { type: "button", className: "button main", onclick: () => { progress.change({ hasChosen: true }); this.fill(); } }, "Use this choice"),
                    make("button", { type: "button", className: "button", onclick: () => { progress.change({ hasChosen: true }); this.go("containers"); } }, "Choose one by one")));
        }

        list(kind, title, rows, extra, isLong) {
            const { progress } = this.build;
            const wanted = rows.filter(({ item, count: amount }) => App.itemText(item).toLowerCase().includes(this.search) && !(this.hidesReady && progress.have(`${kind}|${item.key}`) >= amount));
            const total = make("p", { className: "total" });
            const update = () => {
                const ready = rows.filter(({ item, count: amount }) => progress.have(`${kind}|${item.key}`) >= amount).length;
                total.textContent = `${many(rows.length, "kind")} of items, ${count(rows.reduce((sum, row) => sum + row.count, 0))} in total. ${ready} of ${rows.length} ready.`;
            };
            update();
            const empty = this.search ? `Nothing here is called "${this.search}".` : rows.length ? "You have everything on this list." : "Nothing needed.";
            const isFolded = isLong && !this.search && wanted.length > 0;
            const shownRows = () => {
                if (wanted.length === 0)
                    return [make("p", { className: "quiet" }, empty)];
                const amount = isLong ? this.rowsShown : wanted.length;
                const more = Math.min(ROWS_AT_ONCE, wanted.length - amount);
                return [make("ul", { className: "rows" }, wanted.slice(0, amount).map((row) => this.row(kind, row, update))),
                    more > 0 && make("button", { type: "button", className: "button more", onclick: () => { this.rowsShown += ROWS_AT_ONCE; holder.replaceChildren(...shownRows()); } }, `Show ${more} more`)].filter(Boolean);
            };
            const holder = make("div", {});
            if (!isFolded) {
                holder.append(...shownRows());
                return make("section", {}, make("h2", {}, title), total, extra, holder);
            }
            const fold = make("details", { className: "fold" }, make("summary", {}, `Show the ${many(wanted.length, "kind")} of items`), holder);
            const open = () => holder.childElementCount === 0 && holder.append(...shownRows());
            fold.addEventListener("toggle", () => {
                this.isFoldOpen = fold.open;
                open();
            });
            if (this.isFoldOpen) {
                open();
                fold.open = true;
            }
            return make("section", {}, make("h2", {}, title), total, extra, fold);
        }

        row(kind, { item, count: amount }, update) {
            const { progress, icons } = this.build;
            const key = `${kind}|${item.key}`;
            const name = App.itemText(item);
            const tick = make("input", { type: "checkbox", "aria-label": `I have all ${name}` });
            const have = make("input", { type: "number", min: 0, max: 999999, inputmode: "numeric", placeholder: "0", "aria-label": `How many ${name} you have` });
            const row = make("li", { className: "row" });
            const refresh = (keepsText) => {
                const got = progress.have(key);
                tick.checked = got >= amount;
                tick.indeterminate = got > 0 && got < amount;
                if (!keepsText)
                    have.value = got || "";
                row.classList.toggle("is-ready", got >= amount);
                update();
            };
            tick.addEventListener("change", () => { progress.setHave(key, tick.checked ? amount : 0); refresh(); });
            have.addEventListener("input", () => { progress.setHave(key, Math.max(0, Math.floor(Number(have.value) || 0))); refresh(true); });
            const notes = [...item.details, item.customName && "name it at an anvil", kind === "build" && /^(water|lava)_bucket$/.test(item.id) && "times you pour one"].filter(Boolean);
            const isPoured = kind === "build" && /^(water|lava)_bucket$/.test(item.id);
            const big = isPoured ? [] : [App.inStacks(amount, item.max), App.inShulkers(amount, item.max)].filter(Boolean);
            row.append(make("label", { className: "tick-box" }, tick), icons.of(item),
                make("div", { className: "row-name" }, make("span", {}, name), notes.length > 0 && make("small", {}, notes.join(", "))),
                make("div", { className: "row-count" }, make("strong", {}, count(amount)), big.length > 0 && make("small", {}, big.join(", "))),
                make("label", { className: "have" }, make("span", {}, "I have"), have));
            refresh();
            return row;
        }
    }

    App.MaterialsPage = MaterialsPage;
})();
