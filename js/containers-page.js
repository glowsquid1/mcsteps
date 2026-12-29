// Everything that has to be filled. Containers with exactly the same things inside share one card.
(function () {
    const App = globalThis.App ??= {};
    const { make, count, t, tn } = App;
    const PLACES_SHOWN = 6;
    const CARDS_AT_ONCE = 40;

    function sameContents(containers) {
        const groups = new Map();
        for (const container of containers) {
            const key = [container.name, container.customName, ...container.slots.map(({ slot, count, item }) => `${slot}:${count}:${item.key}`)].join("/");
            groups.set(key, groups.get(key) ?? []);
            groups.get(key).push(container);
        }
        return [...groups.values()];
    }

    // One tick per kind of container, for filling or skipping all of that kind at once.
    function kindTicks(build, onChange) {
        const byName = new Map();
        for (const container of build.filledContainers())
            byName.set(container.name, [...(byName.get(container.name) ?? []), container.index]);
        return [...byName].map(([name, indexes]) => {
            const skipped = indexes.filter((index) => build.progress.isSkipped(index)).length;
            const tick = make("input", { type: "checkbox", checked: skipped === 0, indeterminate: skipped > 0 && skipped < indexes.length });
            tick.addEventListener("change", () => {
                build.progress.setSkipped(indexes, !tick.checked);
                onChange();
            });
            return make("label", { className: "tick" }, tick, `${name} (${indexes.length})`);
        });
    }

    class ContainersPage {
        constructor(build, go) {
            Object.assign(this, { build, go });
            this.search = "";
            this.shown = CARDS_AT_ONCE;
        }

        show() {
            const { build } = this;
            const filled = build.filledContainers();
            const empty = build.containers.filter(({ slots }) => slots.length === 0);
            const emptyText = App.countedKinds(empty, Infinity);
            if (filled.length === 0) {
                return make("div", { className: "page" }, make("h2", {}, t("Nothing to fill")),
                    make("p", {}, build.containers.length ? t("Everything in this build is empty: {kinds}.", { kinds: emptyText }) : t("This build has no chests, barrels, hoppers or anything else that holds items.")));
            }
            this.cards = make("div", { className: "cards" });
            this.kinds = make("div", { className: "kinds" });
            this.fillKinds();
            this.fillCards();
            return make("div", { className: "page containers" },
                make("h2", {}, t("{kinds} to fill", { kinds: App.countedKinds(filled, Infinity) })),
                make("p", {}, t("Slots count from the top left, row by row. Untick what you don't want to fill, like chests with someone's old loot. Those items then leave your material list.")),
                this.kinds,
                make("div", { className: "tools" }, make("label", { className: "field" }, make("span", {}, t("Find an item, chest, barrel or hopper")),
                    make("input", { type: "search", oninput: (event) => { this.search = event.target.value.toLowerCase(); this.shown = CARDS_AT_ONCE; this.fillCards(); } }))),
                this.cards,
                empty.length > 0 && make("p", { className: "quiet" }, t("These stay empty: {kinds}.", { kinds: emptyText })));
        }

        fillKinds() {
            this.kinds.replaceChildren(...kindTicks(this.build, () => this.fillCards()));
        }

        skip(indexes, isSkipped) {
            this.build.progress.setSkipped(indexes, isSkipped);
            this.fillKinds();
            this.fillCards();
        }

        fillCards() {
            const groups = sameContents(this.build.filledContainers()).filter(([{ name, customName, slots }]) =>
                [name, customName, ...slots.flatMap(({ item }) => [App.itemText(item), ...item.inside.map((inside) => App.itemText(inside.item))])].some((text) => text.toLowerCase().includes(this.search)));
            const rest = groups.length - this.shown;
            this.cards.replaceChildren(...groups.slice(0, this.shown).map((group) => this.card(group)),
                ...(rest > 0 ? [make("button", { type: "button", className: "button more", onclick: () => { this.shown += CARDS_AT_ONCE; this.fillCards(); } }, t("Show {n} more", { n: count(Math.min(rest, CARDS_AT_ONCE)) }))] : []),
                ...(groups.length ? [] : [make("p", { className: "quiet" }, t("Nothing matches \"{search}\".", { search: this.search }))]));
        }

        card(group) {
            const { build } = this;
            const [first] = group;
            const indexes = group.map(({ index }) => index);
            const isSkipped = indexes.every((index) => build.progress.isSkipped(index));
            const tick = make("input", { type: "checkbox", checked: !isSkipped });
            tick.addEventListener("change", () => this.skip(indexes, !tick.checked));
            const place = (container) => {
                const step = build.stepThatFills(container);
                return make("li", {}, make("button", { type: "button", className: "link", onclick: () => this.go("guide", step.number) }, build.positionText(container.position)));
            };
            return make("article", { className: `card${isSkipped ? " is-skipped" : ""}` },
                make("header", {}, build.icons.of(App.item(first.id)),
                    make("h3", {}, group.length > 1 ? `${group.length} × ${first.name}` : first.name, first.customName && make("small", {}, t("named \"{name}\"", { name: first.customName }))),
                    make("label", { className: "tick" }, tick, t("Fill"))),
                App.packedNote(first.slots), App.slotGrid(build, first), App.slotList(build, first),
                make("div", { className: "places" }, make("p", {}, group.length > 1 ? t("All the same, at:") : t("At:")), make("ul", {}, group.slice(0, PLACES_SHOWN).map(place)),
                    group.length > PLACES_SHOWN && make("details", {}, make("summary", {}, tn(group.length - PLACES_SHOWN, "{n} more place", "{n} more places")), make("ul", {}, group.slice(PLACES_SHOWN).map(place)))));
        }
    }

    Object.assign(App, { ContainersPage, sameContents, kindTicks });
})();
