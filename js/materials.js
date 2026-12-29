// Adds up everything a player has to collect.
(function () {
    const App = globalThis.App ??= {};

    class Tally {
        constructor() { this.rows = new Map(); }

        add(item, count) {
            const row = this.rows.get(item.key);
            if (row)
                row.count += count;
            else
                this.rows.set(item.key, { item, count });
        }

        // Also counts what's inside shulker boxes and bundles.
        addWithInside(item, count) {
            this.add(item, count);
            for (const inside of item.inside)
                this.addWithInside(inside.item, inside.count * count);
        }

        list() {
            return [...this.rows.values()].sort((a, b) => b.count - a.count || a.item.name.localeCompare(b.item.name));
        }
    }

    function countContents(containers) {
        const fill = new Tally();
        for (const { item, count } of containers.flatMap(({ slots }) => slots))
            fill.addWithInside(item, count);
        return fill.list();
    }

    function countMaterials(structure, containers) {
        const build = new Tally();
        const creative = new Map();
        let savingBlocks = 0;
        let placedWater = 0;
        const addBlock = (cell, block) => {
            if (App.SAVING_BLOCK.test(block.id)) {
                savingBlocks++;
                return;
            }
            if (App.CREATIVE_ONLY.test(block.id))
                creative.set(block.id, (creative.get(block.id) ?? 0) + 1);
            for (const { item, count } of App.itemsForBlock(structure, cell, block)) {
                build.add(item, count);
                if (item.id === "water_bucket")
                    placedWater += count;
            }
        };
        for (let cell = 0; cell < structure.volume; cell++) {
            const block = structure.blockAt(cell);
            if (block && !App.isAir(block.id))
                addBlock(cell, block);
            if (structure.waterInside[cell] === 1) {
                build.add(App.item("water_bucket"), 1);
                placedWater++;
            }
        }
        for (const { cell, block } of structure.extras)
            addBlock(cell, block);
        const { things, animals } = App.sortEntities(structure);
        for (const { item } of things)
            build.add(item, 1);
        return { build: build.list(), fill: countContents(containers), creative, savingBlocks, placedWater, things, animals };
    }

    Object.assign(App, { countMaterials, countContents });
})();
