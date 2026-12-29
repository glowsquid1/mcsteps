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
            const cell = App.game.icons[item.icon] ?? App.game.icons[item.id];
            if (cell !== undefined) {
                this.copy(canvas, this.itemAtlas, cell % COLUMNS * CELL, Math.floor(cell / COLUMNS) * CELL, CELL, CELL);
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

    Object.assign(App, { Icons, loadImage });
})();
