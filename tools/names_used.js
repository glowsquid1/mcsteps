// Lists every English name the site can show, for build_names.py.
const { loadApp } = require("../tests/load.js");

loadApp().then((App) => {
    const names = new Set([...App.game.items, ...App.game.blocks].map(App.englishNameOf));
    for (const id of Object.keys(globalThis.THINGS.sizes))
        names.add(App.mobName(id));
    const add = (id, tag = {}) => {
        const [slot] = App.itemsFromFile([{ Name: `minecraft:${id}`, Count: 1, Slot: 0, Damage: tag.Damage ?? 0, tag }]);
        names.add(slot.item.name.replace(/ II$| IV$| \(.*/, ""));
    };
    for (let Damage = 0; Damage < 48; Damage++) {
        for (const id of ["potion", "splash_potion", "lingering_potion", "arrow"])
            add(id, { Damage });
    }
    for (let Damage = 0; Damage < 16; Damage++) {
        add("bed", { Damage });
        add("banner", { Damage });
    }
    console.log(JSON.stringify([...names, ...App.ENCHANTMENTS].filter(Boolean)));
});
