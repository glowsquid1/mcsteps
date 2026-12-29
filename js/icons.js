// Small pictures of items. Flat items come from the item pictures, blocks are drawn in 3D.
(function () {
    const App = globalThis.App ??= {};
    const SIZE = 64;
    const COLUMNS = 32;
    const CELL = 16;

    // Blocks that look different from their item's name, and states that show a block from its best side.
    const BLOCK_OF_ITEM = { undyed_shulker_box: "undyed_shulker_box", hay_block: "hay_block" };
    const SHOWN_STATES = {
        "minecraft:cardinal_direction": "south", facing_direction: 3, "minecraft:facing_direction": "south", "minecraft:block_face": "up", weirdo_direction: 0, pillar_axis: "y",
        orientation: "south_up", direction: 0, "minecraft:vertical_half": "bottom", torch_facing_direction: "top", lever_direction: "up_north_south", attachment: "standing",
        wall_post_bit: 1, wall_connection_type_east: "short", wall_connection_type_west: "short", wall_connection_type_north: "none", wall_connection_type_south: "none"
    };

    // Items that are a flat picture in the game, although their block has a shape. Plants are flat too, and those are found by their crossed faces.
    const FLAT = /(rail|torch|glass_pane|_bars|coral_fan)$|^(ladder|lever|vine|waterlily|frog_spawn|glow_lichen|sculk_vein|tripwire_hook|sunflower)$/;
    const NEVER_FLAT = /dripleaf|^spore_blossom$/;
    // Here the biggest picture is the mirrored back, or what it's mounted on. The next one is the right one.
    const SECOND_PICTURE = /(rail|glass_pane)$|^(lever|vine|waterlily|frog_spawn|glow_lichen|sculk_vein|tripwire_hook)$/;

    // Where the flat picture of an item is in the block pictures, or undefined for an item that's shown in 3D.
    function flatPlaceOf(id) {
        const { shapes } = App.game;
        const width = App.FACE_WIDTH;
        // Of tall plants, the item shows the top half.
        const rows = (shapes.facesOf({ id, states: { ...SHOWN_STATES, upper_block_bit: 1 } }) ?? []).map((face) => shapes.faces.slice(face * width, (face + 1) * width));
        const isCrossed = rows.length === 4 && rows.every(([, x, , z]) => x !== 0 && z !== 0);
        if (NEVER_FLAT.test(id) || rows.length === 0 || !isCrossed && !FLAT.test(id))
            return undefined;
        const sizes = new Map();
        for (const row of rows) {
            const [u, v, across, down] = row.slice(11);
            const place = [Math.min(u, u + across), Math.min(v, v + down)].map((value) => Math.floor(value / CELL) * CELL).join();
            sizes.set(place, (sizes.get(place) ?? 0) + Math.abs(across * down));
        }
        const places = [...sizes].sort(([, a], [, b]) => b - a).map(([place]) => place.split(",").map(Number));
        // A sunflower has its stem and the back of the flower first.
        return places[id === "sunflower" ? 2 : SECOND_PICTURE.test(id) ? 1 : 0];
    }

    function loadImage(source) {
        return new Promise((resolve, reject) => {
            const image = new Image();
            image.onload = () => resolve(image);
            image.onerror = () => reject(new Error("A picture file is missing"));
            image.src = source;
        });
    }

    class Icons {
        constructor(itemAtlas, blockAtlas, renderer) {
            this.itemAtlas = itemAtlas;
            this.blockAtlas = blockAtlas;
            this.renderer = renderer;
            this.drawn = new Map();
            this.isDrawing = Promise.resolve();
        }

        // Gives back a canvas right away. Blocks are drawn into it a moment later.
        of(item) {
            const canvas = document.createElement("canvas");
            canvas.className = "icon";
            canvas.setAttribute("aria-hidden", "true");
            canvas.width = canvas.height = SIZE;
            const { icons } = App.game;
            // Waxed copper looks the same as copper without wax.
            const cell = icons[item.icon] ?? icons[item.id] ?? icons[item.id.replace(/^waxed_/, "")];
            if (cell !== undefined) {
                this.copy(canvas, this.itemAtlas, cell % COLUMNS * CELL, Math.floor(cell / COLUMNS) * CELL, CELL, CELL);
                return canvas;
            }
            const flat = flatPlaceOf(item.id);
            if (flat) {
                this.copy(canvas, this.blockAtlas, ...flat, CELL, CELL);
                return canvas;
            }
            const id = BLOCK_OF_ITEM[item.id] ?? item.id;
            if (this.drawn.has(id))
                this.copy(canvas, this.drawn.get(id), 0, 0, SIZE, SIZE);
            else
                this.isDrawing = this.isDrawing.then(() => this.drawBlock(id)).then((picture) => this.copy(canvas, picture, 0, 0, SIZE, SIZE)).catch(() => this.copy(canvas, this.flatPicture(id), 0, 0, SIZE, SIZE));
            return canvas;
        }

        copy(canvas, picture, x, y, width, height) {
            const context = canvas.getContext("2d");
            context.imageSmoothingEnabled = false;
            context.drawImage(picture, x, y, width, height, 0, 0, canvas.width, canvas.height);
        }

        async drawBlock(id) {
            if (this.drawn.has(id))
                return this.drawn.get(id);
            if (!this.renderer)
                return this.flatPicture(id);
            const faces = this.facesFor(id);
            const scene = await this.renderer.scene((add) => faces.forEach((face) => add(0, 0, 0, face, 0, App.NEVER)));
            const camera = new App.Camera({ turn: -45, tilt: 30 }).fit([[0, 0, 0], [1, 1, 1]], SIZE, SIZE, 1.02);
            this.renderer.begin(SIZE, SIZE, [0, 0, 0, 0]);
            this.renderer.drawFaces(scene, camera.matrix(SIZE, SIZE, 4), { step: 0 });
            this.renderer.forget(scene);
            const picture = document.createElement("canvas");
            picture.width = picture.height = SIZE;
            this.renderer.copyTo(picture);
            this.drawn.set(id, picture);
            return picture;
        }

        facesFor(id) {
            return App.game.shapes.facesOf({ id, states: SHOWN_STATES }) ?? App.game.shapes.unknown;
        }

        // Without WebGL: just the side of the block.
        flatPicture(id) {
            const { faces } = App.game;
            const face = this.facesFor(id)[2] ?? this.facesFor(id)[0];
            const picture = document.createElement("canvas");
            picture.width = picture.height = SIZE;
            const [u, v, width, height] = faces.slice(face * App.FACE_WIDTH + 11, face * App.FACE_WIDTH + 15);
            this.copy(picture, this.blockAtlas, Math.min(u, u + width), Math.min(v, v + height), Math.abs(width), Math.abs(height));
            this.drawn.set(id, picture);
            return picture;
        }
    }

    Object.assign(App, { Icons, loadImage, flatPlaceOf });
})();
