// The shopping list.
(function () {
    const App = globalThis.App ??= {};
    const { make, count, t, tn } = App;

    // With more kinds than this in the containers, the page first asks which ones to fill, and keeps the list folded.
    const MANY_KINDS = 40;
    const ROWS_AT_ONCE = 100;
    const FILLER = /^(barrier|structure_void|bedrock|light_block.*)$/;

    const kindsInTotal = (rows) => tn(rows.length, "{n} kind of item, {total} in total.", "{n} kinds of items, {total} in total.", { total: count(rows.reduce((sum, row) => sum + row.count, 0)) });

    // Things a player has to know before starting.
    function notesFor(build) {
        const { structure, materials, containers } = build;
        const notes = [...structure.notes];
        const water = materials.placedWater;
        if (water > 1)
            notes.push(t("You place {n} water sources. You don't need that many buckets: refill one or two from an endless water pool.", { n: count(water) }));
        const waterlogged = structure.waterInside.reduce((sum, value) => sum + (value === 1), 0);
        if (waterlogged > 0)
            notes.push(tn(waterlogged, "{n} water source goes inside another block, like a slab or stairs. The guide has a separate step for the water, so you won't miss it.", "{n} water sources go inside other blocks, like slabs or stairs. The guide has a separate step for the water, so you won't miss them."));
        const impossible = App.countContents(containers).filter(({ item }) => App.CREATIVE_ONLY.test(item.id) || FILLER.test(item.id));
        const holds = (key) => ({ item }) => item.key === key || item.inside.some(holds(key));
        for (const { item, count: amount } of impossible) {
            const holders = containers.filter(({ slots }) => slots.some(holds(item.key)));
            notes.push(t("{amount} × {item} in: {kinds}. You can't get those in survival. They only hold slots, so use the same number of any cheap item that stacks to 64, and rename it at an anvil so nothing else joins the stack.", { kinds: App.kindNames(holders), amount: count(amount), item: item.name }));
        }
        for (const [id, amount] of materials.creative)
            notes.push(t("{amount} × {name} can't be collected in survival.", { amount: count(amount), name: App.nameOf(id) }));
        if (materials.savingBlocks > 0)
            notes.push(tn(materials.savingBlocks, "{n} structure block left out. It was only there to save the build.", "{n} structure blocks left out. They were only there to save the build."));
        const hasRails = materials.build.some(({ item }) => /rail$/.test(item.id));
        const hasCarts = materials.things.some(({ item }) => /minecart$/.test(item.id));
        if (hasRails && !hasCarts)
            notes.push(t("There are rails, but no minecarts were saved in this file. If the build uses minecarts, you have to find out where they go from its video or maker."));
        if (materials.animals.length > 0) {
            const mobs = new Map();
            materials.animals.forEach(({ entity: { id } }) => mobs.set(id, (mobs.get(id) ?? 0) + 1));
            notes.push(t("Animals or mobs were saved too: {list}. Bring those yourself. The guide shows where they go.", { list: [...mobs].map(([id, amount]) => `${count(amount)} ${App.mobName(id)}`).join(", ") }));
        }
        const temporary = build.plan.planner.needsTemporary.size;
        if (temporary > 0)
            notes.push(tn(temporary, "{n} block starts in the air. Bring some dirt to build up to it.", "{n} blocks start in the air. Bring some dirt to build up to them."));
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
                notes.length > 0 && make("section", { className: "notes" }, make("h2", {}, t("Before you start")), make("ul", {}, notes.map((note) => make("li", {}, note)))),
                make("div", { className: "tools" },
                    make("label", { className: "field" }, make("span", {}, t("Find an item")), make("input", { type: "search", oninput: (event) => { this.search = event.target.value.toLowerCase(); this.rowsShown = ROWS_AT_ONCE; this.fill(); } })),
                    make("label", { className: "tick" }, make("input", { type: "checkbox", onchange: (event) => { this.hidesReady = event.target.checked; this.fill(); } }), t("Hide what I have"))),
                this.lists);
            this.fill();
            return this.element;
        }

        fill() {
            const { build } = this;
            this.lists.replaceChildren(this.list("build", t("To build with"), build.materials.build, this.tripsNote()), build.filledContainers().length > 0 ? this.fillPart() : "");
        }

        tripsNote() {
            const { build } = this;
            const trips = build.trips();
            return trips.length > 1 && make("p", { className: "quiet" }, build.containersToFill().length ? t("The guide splits this and the items to put in into {n} trips that each fit in your inventory.", { n: count(trips.length) }) : t("The guide splits this into {n} trips that each fit in your inventory.", { n: count(trips.length) }), " ",
                make("button", { type: "button", className: "link", onclick: () => this.go("guide", build.progress.saved.step, { showsTrip: true }) }, t("Show what to bring")));
        }

        fillPart() {
            const { build } = this;
            const { progress } = build;
            const title = t("To put in the {kinds}", { kinds: App.kindNames(build.filledContainers()) });
            const toFill = build.containersToFill();
            const rows = App.countContents(toFill);
            const isBig = build.materials.fill.length > MANY_KINDS;
            if (isBig && !progress.saved.hasChosen && !this.search)
                return this.question(title);
            const skipped = build.filledContainers().filter((container) => !toFill.includes(container));
            const choose = isBig ? () => { progress.change({ hasChosen: false }); this.fill(); } : () => this.go("containers");
            const extra = make("p", { className: "quiet" }, skipped.length ? t("You left out {kinds}.", { kinds: App.countedKinds(skipped) }) : t("Some of this may be things the owner just stored there."), " ",
                make("button", { type: "button", className: "link", onclick: choose }, t("Choose which ones to fill")));
            return this.list("fill", title, rows, extra, isBig);
        }

        // Big storage builds hold hundreds of kinds of items, and often that's just what the owner kept there.
        question(title) {
            const { build } = this;
            const { progress } = build;
            const left = make("p", { role: "status" });
            const refresh = () => {
                const rows = App.countContents(build.containersToFill());
                left.textContent = rows.length ? kindsInTotal(rows) : t("Then you don't need any items to put in.");
            };
            refresh();
            return make("section", { className: "question" }, make("h2", {}, title), make("h3", {}, t("Which ones do you want to fill?")),
                make("p", {}, t("Hoppers, droppers and dispensers often hold items that make the machine work. Chests, barrels and shulker boxes may just hold what the owner stored there.")),
                make("div", { className: "kinds" }, App.kindTicks(build, refresh)), left,
                make("div", { className: "question-buttons" }, make("button", { type: "button", className: "button main", onclick: () => { progress.change({ hasChosen: true }); this.fill(); } }, t("Use this choice")),
                    make("button", { type: "button", className: "button", onclick: () => { progress.change({ hasChosen: true }); this.go("containers"); } }, t("Choose one by one"))));
        }

        list(kind, title, rows, extra, isLong) {
            const { progress } = this.build;
            const wanted = rows.filter(({ item, count: amount }) => App.itemText(item).toLowerCase().includes(this.search) && !(this.hidesReady && progress.have(`${kind}|${item.key}`) >= amount));
            const total = make("p", { className: "total" });
            const update = () => {
                const ready = rows.filter(({ item, count: amount }) => progress.have(`${kind}|${item.key}`) >= amount).length;
                total.textContent = `${kindsInTotal(rows)} ${t("{ready} of {total} ready.", { ready: count(ready), total: count(rows.length) })}`;
            };
            update();
            const empty = this.search ? t("Nothing here is called \"{search}\".", { search: this.search }) : rows.length ? t("You have everything on this list.") : t("Nothing needed.");
            const isFolded = isLong && !this.search && wanted.length > 0;
            const shownRows = () => {
                if (wanted.length === 0)
                    return [make("p", { className: "quiet" }, empty)];
                const amount = isLong ? this.rowsShown : wanted.length;
                const more = Math.min(ROWS_AT_ONCE, wanted.length - amount);
                return [make("ul", { className: "rows" }, wanted.slice(0, amount).map((row) => this.row(kind, row, update))),
                    more > 0 && make("button", { type: "button", className: "button more", onclick: () => { this.rowsShown += ROWS_AT_ONCE; holder.replaceChildren(...shownRows()); } }, t("Show {n} more", { n: count(more) }))].filter(Boolean);
            };
            const holder = make("div", {});
            if (!isFolded) {
                holder.append(...shownRows());
                return make("section", {}, make("h2", {}, title), total, extra, holder);
            }
            const fold = make("details", { className: "fold" }, make("summary", {}, tn(wanted.length, "Show {n} kind of item", "Show the {n} kinds of items")), holder);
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
            const tick = make("input", { type: "checkbox", "aria-label": t("I have all of this: {item}", { item: name }) });
            const have = make("input", { type: "number", min: 0, max: 999999, inputmode: "numeric", placeholder: "0", "aria-label": t("How many you have: {item}", { item: name }) });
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
            const notes = [...item.details, item.customName && t("name it at an anvil"), App.holdsItems({ item }) && t("with items inside, they're on this list too"), kind === "build" && /^(water|lava)_bucket$/.test(item.id) && t("times you pour one")].filter(Boolean);
            const isPoured = kind === "build" && /^(water|lava)_bucket$/.test(item.id);
            const big = isPoured ? [] : [App.inStacks(amount, item.max), App.inShulkers(amount, item.max)].filter(Boolean);
            row.append(make("label", { className: "tick-box" }, tick), icons.of(item),
                make("div", { className: "row-name" }, make("span", {}, name), notes.length > 0 && make("small", {}, notes.join(", "))),
                make("div", { className: "row-count" }, make("strong", {}, count(amount)), big.length > 0 && make("small", {}, big.join(", "))),
                make("label", { className: "have" }, make("span", {}, t("I have")), have));
            refresh();
            return row;
        }
    }

    App.MaterialsPage = MaterialsPage;
})();
