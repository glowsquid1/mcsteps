// Animals and mobs as 3D shapes, standing still. data/mobs.js has them in every kind and colour, and is only loaded for a build that has some.
(function () {
    const App = globalThis.App ??= {};
    // The name the game's own files use, and the one in a saved file.
    const SAVED_AS = {
        variant: "Variant", mark_variant: "MarkVariant", skin_id: "SkinID", is_baby: "IsBaby", is_sheared: "Sheared", is_tamed: "IsTamed", is_saddled: "Saddled", is_chested: "Chested", trade_tier: "TradeTier"
    };
    const DYES = [0xf0f0f0, 0xf9801d, 0xc74ebd, 0x3ab3da, 0xfed83d, 0x80c71f, 0xf38baa, 0x474f52, 0x9d9d97, 0x169c9c, 0x8932b8, 0x3c44aa, 0x835432, 0x5e7c16, 0xb02e26, 0x1d1d21];
    const NO_DYE = 0xffffff;
    App.DYES = DYES;
    let loading;

    // Gets the shapes ready and gives their picture. Again after a failure, like without internet.
    function loadMobs() {
        loading ??= (async () => {
            if (!globalThis.MOBS)
                await fetchFile();
            const bytes = Uint8Array.from(atob(globalThis.MOBS.data), (letter) => letter.charCodeAt(0));
            App.mobs = JSON.parse(new TextDecoder().decode(await App.unpack(bytes, "gzip")));
            return globalThis.MOBS.atlas;
        })().catch((error) => {
            loading = undefined;
            throw error;
        });
        return loading;
    }

    // The page names the file in a script the browser skips, so it has an address that changes with its content like all others.
    function fetchFile() {
        return new Promise((resolve, reject) => {
            const script = document.createElement("script");
            script.src = document.getElementById("mobs-file").src;
            script.onload = resolve;
            script.onerror = () => reject(new Error("The animals and mobs didn't load"));
            document.head.append(script);
        });
    }

    const savedValue = (name, data) => (name.startsWith(".") ? data.properties?.[`minecraft:${name.slice(1)}`] : data[SAVED_AS[name]]);

    // The answer for what is saved. A kind that isn't known gets the usual look.
    function lookUp(names, answers, data, usual) {
        const values = names.map((name) => String(savedValue(name, data) ?? usual[name]));
        for (let i = 0; i <= names.length; i++) {
            const answer = answers[values];
            if (answer !== undefined)
                return answer;
            values[i] = String(usual[names[i]]);
        }
        return Object.values(answers)[0];
    }

    // All sides of a mob, or undefined when there's no shape for it. place moves a point to its spot in the build.
    function mobSides({ id, data }, place) {
        const mob = App.mobs?.mobs[id];
        if (!mob)
            return undefined;
        const { shapes, pictures, steps } = App.mobs;
        const [layers, usual] = mob;
        const dyes = [NO_DYE, DYES[data.Color ?? 0] ?? NO_DYE, DYES[data.Color2 ?? 0] ?? NO_DYE];
        const sides = layers.flatMap(([shapeNames, shapeOf, pictureNames, pictureOf, dye]) => {
            const shape = shapes[lookUp(shapeNames, shapeOf, data, usual)];
            const picture = pictures[lookUp(pictureNames, pictureOf, data, usual)];
            if (!shape || !picture)
                return [];
            const [width, isTwoSided, boxes] = shape;
            // Some pictures are finer than the shape was made for.
            const detail = picture[2] / width;
            return boxes.flatMap((box) => boxSides(box, picture, detail, isTwoSided).map((side) => ({ ...side, dye: dyes[dye] })));
        });
        return sides.length ? sides : undefined;

        // A box is a corner and its three edges, then where it is in the picture.
        function boxSides(box, [left, top], detail, isTwoSided) {
            const [uv, isMirrored] = box.slice(12);
            const [start, across, down, deep] = [0, 3, 6, 9].map((at) => box.slice(at, at + 3).map((value) => value / steps / 16));
            const point = (x, y, z) => place(start.map((value, i) => value + across[i] * x + down[i] * y + deep[i] * z));
            const isUnfolded = uv.length === 5;
            const rects = (isUnfolded ? App.unfolded(...uv) : uv).map((rect) => rect && [rect[0] * detail + left, rect[1] * detail + top, rect[2] * detail, rect[3] * detail]);
            const found = App.sidesFrom(point, rects, Boolean(isMirrored));
            // Wings and fins are flat and have their own back. Everything else can be seen from the inside, through its holes.
            const isFlat = [across, down, deep].some((edge) => Math.hypot(...edge) < 1e-4);
            return isTwoSided && !(isFlat && found.length === 2) ? found.concat(found.map(App.turnedOver)) : found;
        }
    }

    Object.assign(App, { loadMobs, mobSides });
})();
