// The picture of one layer from above, with arrows and marks for everything that has a direction.
(function () {
    const App = globalThis.App ??= {};
    const { t } = App;
    const NORTH = 2, SOUTH = 3, WEST = 4, EAST = 5, UP = 1, DOWN = 0;
    const MARGIN = 26;
    const POINTS = { [NORTH]: [0, -1], [SOUTH]: [0, 1], [WEST]: [-1, 0], [EAST]: [1, 0] };
    const FULL_TURN = Math.PI * 2;
    // Where the arrow and the word go on an observer, as parts of the block: the arrow's middle and length, the word's middle.
    const OBSERVER = {
        [NORTH]: [0.5, 0.67, 0.5, 0.5, 0.2], [SOUTH]: [0.5, 0.33, 0.5, 0.5, 0.8], [WEST]: [0.5, 0.47, 0.74, 0.34, 0.83], [EAST]: [0.5, 0.47, 0.74, 0.66, 0.83],
        [UP]: [0.5, 0.36, 0.74, 0.5, 0.8], [DOWN]: [0.5, 0.36, 0.74, 0.5, 0.8]
    };
    // The corner that an observer's arrow and word leave free: 0 is left or top, 1 is right or bottom. Everything else uses the top left.
    const LIST_NUMBER = { [NORTH]: [0, 1], [WEST]: [1, 0] };
    // Arrows are see-through, so the block under them stays recognizable.
    const ARROW_STRENGTH = { edge: 0.75, line: 0.45 };

    // How big one block is drawn: as big as fits, but never too small to read.
    // A map that almost fits gets slightly smaller blocks, so it doesn't have to scroll sideways.
    function cellSize(structure, available, smallest = 22, largest = 44, tightest = 18) {
        const fits = (available - MARGIN - 6) / structure.width;
        const most = 3600 / (Math.max(structure.width, structure.depth) * (globalThis.devicePixelRatio || 1));
        return Math.max(4, Math.min(most, fits >= tightest ? Math.min(largest, fits) : smallest));
    }

    class LayerMap {
        constructor(build, renderer, colors) {
            Object.assign(this, { build, renderer, colors });
        }

        // cells: what's new in this step. picked: the ones to point out. numbers: the number in the list, per cell.
        draw(canvas, { step, y, cells, size, picked, numbers, isDone, hasLines = true }) {
            const { structure } = this.build;
            const ratio = globalThis.devicePixelRatio || 1;
            const [width, height] = [structure.width * size, structure.depth * size];
            canvas.width = Math.round((width + MARGIN + 6) * ratio);
            canvas.height = Math.round((height + MARGIN + 6) * ratio);
            canvas.style.width = `${canvas.width / ratio}px`;
            canvas.style.height = `${canvas.height / ratio}px`;
            const context = canvas.getContext("2d");
            context.scale(ratio, ratio);
            this.drawBlocks(context, { step, y, cells, size, width, height, ratio, isDone });
            this.drawGrid(context, size);
            if (hasLines)
                this.drawOutline(context, cells.filter((cell) => structure.position(cell)[1] === y), y, size, this.colors.accent, picked ? 1.5 : 2.5);
            if (picked)
                this.drawOutline(context, picked, y, size, this.colors.accent, 4, true);
            for (const cell of cells) {
                if (structure.position(cell)[1] === y)
                    this.drawMarks(context, cell, size, numbers?.get(cell), step);
            }
        }

        corner(cell, size) {
            const [x, , z] = this.build.structure.position(cell);
            return [MARGIN + x * size, MARGIN + z * size];
        }

        drawBlocks(context, { step, y, cells, size, width, height, ratio, isDone }) {
            const { structure, scene } = this.build;
            context.fillStyle = this.colors.paper;
            context.fillRect(MARGIN, MARGIN, width, height);
            if (!this.renderer || !scene) {
                this.drawWithoutWebGl(context, { step, y, cells, size });
                return;
            }
            const [pixelWidth, pixelHeight] = [Math.round(width * ratio), Math.round(height * ratio)];
            const camera = new App.Camera({ turn: 0, tilt: 90, zoom: size * ratio, center: [structure.width / 2, 0, structure.depth / 2] });
            this.renderer.begin(pixelWidth, pixelHeight, [0, 0, 0, 0]);
            const view = camera.matrix(pixelWidth, pixelHeight, structure.height + 4);
            this.renderer.drawFaces(scene, view, { step, low: Math.max(0, y - 1), high: y, fade: isDone ? 0 : 0.45, deepFade: 0.78, paper: this.colors.paperNumbers });
            const focus = this.build.focusScene;
            if (focus?.step === step)
                this.renderer.drawFaces(focus.scene, view, { step, low: y, high: y });
            context.drawImage(this.renderer.canvas, MARGIN, MARGIN, width, height);
        }

        drawWithoutWebGl(context, { step, y, cells, size }) {
            const { structure, plan, icons } = this.build;
            const isNew = new Set(cells);
            context.imageSmoothingEnabled = false;
            for (const [layer, strength] of [[y - 1, 0.2], [y, 0.5]]) {
                for (let x = 0; x < structure.width; x++) {
                    for (let z = 0; z < structure.depth; z++) {
                        const cell = structure.index(x, layer, z);
                        if (cell < 0 || plan.stepOf[cell] < 0 || plan.stepOf[cell] > step)
                            continue;
                        context.globalAlpha = isNew.has(cell) ? 1 : strength;
                        context.drawImage(icons.flatPicture(structure.blockAt(cell).id), MARGIN + x * size, MARGIN + z * size, size, size);
                    }
                }
            }
            context.globalAlpha = 1;
        }

        drawGrid(context, size) {
            const { structure, corner } = this.build;
            context.strokeStyle = this.colors.grid;
            context.lineWidth = 1;
            context.beginPath();
            for (let x = 0; x <= structure.width; x++) {
                context.moveTo(MARGIN + x * size, MARGIN);
                context.lineTo(MARGIN + x * size, MARGIN + structure.depth * size);
            }
            for (let z = 0; z <= structure.depth; z++) {
                context.moveTo(MARGIN, MARGIN + z * size);
                context.lineTo(MARGIN + structure.width * size, MARGIN + z * size);
            }
            context.stroke();
            context.fillStyle = this.colors.text;
            context.font = "11px Bahnschrift, 'Segoe UI', system-ui, sans-serif";
            context.textAlign = "center";
            context.textBaseline = "middle";
            const widest = Math.max(...[0, structure.width, structure.depth].flatMap((value) => [value + corner[0], value + corner[2]]).map((value) => String(value).length)) * 7;
            const every = Math.max(1, Math.ceil(widest / size));
            for (let x = 0; x < structure.width; x += every)
                context.fillText(x + corner[0], MARGIN + (x + 0.5) * size, MARGIN / 2);
            for (let z = 0; z < structure.depth; z += Math.max(1, Math.ceil(12 / size)))
                context.fillText(z + corner[2], MARGIN / 2, MARGIN + (z + 0.5) * size, MARGIN - 3);
        }

        drawOutline(context, cells, y, size, color, width, isFilled = false) {
            const { structure } = this.build;
            const inside = new Set(cells);
            context.strokeStyle = color;
            context.lineWidth = width;
            context.lineCap = "square";
            context.beginPath();
            for (const cell of cells) {
                const [x, cellY, z] = structure.position(cell);
                if (cellY !== y)
                    continue;
                const [left, top] = this.corner(cell, size);
                if (isFilled) {
                    context.save();
                    context.globalAlpha = 0.3;
                    context.fillStyle = color;
                    context.fillRect(left, top, size, size);
                    context.restore();
                }
                const edges = [[0, -1, left, top, left + size, top], [0, 1, left, top + size, left + size, top + size], [-1, 0, left, top, left, top + size], [1, 0, left + size, top, left + size, top + size]];
                for (const [dx, dz, fromX, fromY, toX, toY] of edges) {
                    if (inside.has(structure.index(x + dx, y, z + dz)))
                        continue;
                    context.moveTo(fromX, fromY);
                    context.lineTo(toX, toY);
                }
            }
            context.stroke();
        }

        drawMarks(context, cell, size, number, stepNumber) {
            const { structure, plan } = this.build;
            const [left, top] = this.corner(cell, size);
            const middle = [left + size / 2, top + size / 2];
            const kind = plan.steps[stepNumber - 1].kind;
            const isSpot = kind === "fill" || plan.steps[stepNumber - 1].things !== undefined;
            if (isSpot && number !== undefined)
                this.label(context, String(number), ...middle, Math.max(9, size * 0.42), this.colors.accent, this.colors.onAccent);
            if (number !== undefined && !isSpot)
                this.drawListNumber(context, cell, number, left, top, size);
            if (isSpot && (number !== undefined || kind !== "fill"))
                return;
            if (kind === "water" || kind === "lava") {
                this.drop(context, ...middle, size, kind === "water" ? this.colors.water : this.colors.accent);
                return;
            }
            const block = structure.blockAt(cell);
            const { arrow, mark, quiet } = App.describe(block, structure.data.get(cell));
            const text = kind === "levers" ? t("ON@lever") : block.id === "lever" ? "" : plan.planner.needsTemporary.has(cell) ? "!" : mark;
            if (text === "eye") {
                this.drawObserver(context, arrow, left, top, size);
                return;
            }
            if (arrow >= 0 && !App.isSecondHalf(structure, cell))
                this.arrow(context, arrow, ...middle, size * (quiet ? 0.62 : 0.74), quiet);
            if (/chest$/.test(block.id))
                this.drawJoint(context, cell, size);
            // On a trapdoor the word is in the corner, so it never covers the tip of the arrow.
            if (text)
                this.wordOn(context, text, left, top, size, ...(/trapdoor$/.test(block.id) ? [1, 0.18] : [0.5, arrow >= 0 ? 0.8 : 0.5]));
        }

        // Small and in a corner, so the block, its arrow and its words stay easy to see.
        drawListNumber(context, cell, number, left, top, size) {
            const { structure } = this.build;
            const block = structure.blockAt(cell);
            const [x, y] = block.id === "observer" && LIST_NUMBER[App.describe(block, structure.data.get(cell)).arrow] || [0, 0];
            const height = Math.max(8, size * 0.29);
            const [width, tall] = [this.widthOf(context, String(number), height), height * 1.24];
            this.label(context, String(number), left + width / 2 + x * (size - width), top + tall / 2 + y * (size - tall), height, this.colors.accent, this.colors.onAccent);
        }

        // The word "face" is on the side with the face, and the arrow points to it. When the face looks down, the map shows the back.
        drawObserver(context, side, left, top, size) {
            const [arrowX, arrowY, length, wordX, wordY] = OBSERVER[side];
            this.arrow(context, side, left + size * arrowX, top + size * arrowY, size * length, false);
            this.wordOn(context, side === DOWN ? t("back@map") : t("face@map"), left, top, size, wordX, wordY);
        }

        // A word on a block. A long one gets smaller letters and moves over, so it stays on its own block.
        wordOn(context, text, left, top, size, x, y) {
            const most = Math.max(8, size * 0.27);
            const height = Math.min(most, Math.max(7, most * size * 0.96 / this.widthOf(context, text, most)));
            const half = Math.min(0.5, this.widthOf(context, text, height) / size / 2);
            this.label(context, text, left + size * Math.min(1 - half, Math.max(half, x)), top + size * y, height, this.colors.ink, this.colors.onInk);
        }

        widthOf(context, text, height) {
            context.font = `600 ${height}px Bahnschrift, 'Segoe UI', system-ui, sans-serif`;
            return context.measureText(text).width + height * 0.5;
        }

        // A bar over the seam of a double chest.
        drawJoint(context, cell, size) {
            const { structure } = this.build;
            const other = App.otherHalf(structure, cell, structure.data.get(cell) ?? {});
            if (other < cell)
                return;
            const [from, to] = [this.corner(cell, size), this.corner(other, size)];
            const middle = from.map((value, i) => (value + to[i] + size) / 2);
            const isAcross = from[1] === to[1];
            const [width, height] = isAcross ? [size * 0.4, size * 0.16] : [size * 0.16, size * 0.4];
            context.fillStyle = this.colors.onInk;
            context.fillRect(middle[0] - width / 2 - 1.5, middle[1] - height / 2 - 1.5, width + 3, height + 3);
            context.fillStyle = this.colors.ink;
            context.fillRect(middle[0] - width / 2, middle[1] - height / 2, width, height);
        }

        label(context, text, x, y, height, background, color) {
            const width = this.widthOf(context, text, height);
            context.textAlign = "center";
            context.textBaseline = "middle";
            context.fillStyle = background;
            context.fillRect(x - width / 2, y - height * 0.62, width, height * 1.24);
            context.fillStyle = color;
            context.fillText(text, x, y + height * 0.06);
        }

        // Sideways arrows show the way. A dot in a ring points up at you, a cross in a ring points down.
        // It's made on its own small canvas first, so the light edge doesn't shine through the dark line.
        arrow(target, side, middleX, middleY, length, isQuiet) {
            const ratio = globalThis.devicePixelRatio || 1;
            const reach = Math.ceil(length);
            const canvas = this.arrowCanvas ??= document.createElement("canvas");
            canvas.width = canvas.height = 2 * reach * ratio;
            const context = canvas.getContext("2d");
            context.scale(ratio, ratio);
            const [x, y] = [reach, reach];
            const draw = (color, width, strength, mode = "source-over") => {
                context.globalAlpha = strength;
                context.globalCompositeOperation = mode;
                context.strokeStyle = color;
                context.lineWidth = width;
                context.lineCap = "round";
                context.lineJoin = "round";
                context.beginPath();
                if (side === UP || side === DOWN) {
                    const radius = length * 0.24;
                    context.moveTo(x + radius, y);
                    context.arc(x, y, radius, 0, FULL_TURN);
                    const reach = radius * 0.7;
                    if (side === DOWN) {
                        context.moveTo(x - reach, y - reach);
                        context.lineTo(x + reach, y + reach);
                        context.moveTo(x + reach, y - reach);
                        context.lineTo(x - reach, y + reach);
                    } else {
                        context.moveTo(x, y);
                        context.lineTo(x + 0.1, y);
                    }
                } else {
                    const [dx, dy] = POINTS[side];
                    const half = length / 2;
                    const head = length * 0.3;
                    const [tipX, tipY] = [x + dx * half, y + dy * half];
                    context.moveTo(x - dx * half, y - dy * half);
                    context.lineTo(tipX, tipY);
                    context.moveTo(tipX - dx * head - dy * head, tipY - dy * head - dx * head);
                    context.lineTo(tipX, tipY);
                    context.lineTo(tipX - dx * head + dy * head, tipY - dy * head + dx * head);
                }
                context.stroke();
            };
            const width = Math.max(1.5, length * (isQuiet ? 0.07 : 0.1));
            draw(this.colors.onInk, width * 2.4, ARROW_STRENGTH.edge);
            draw(this.colors.ink, width, 1, "destination-out");
            draw(this.colors.ink, width, ARROW_STRENGTH.line);
            target.drawImage(canvas, middleX - reach, middleY - reach, 2 * reach, 2 * reach);
        }

        drop(context, x, y, size, color) {
            const radius = size * 0.2;
            context.beginPath();
            context.moveTo(x, y - radius * 1.9);
            context.quadraticCurveTo(x + radius * 1.3, y - radius * 0.3, x + radius, y + radius * 0.4);
            context.arc(x, y + radius * 0.4, radius, 0, Math.PI);
            context.quadraticCurveTo(x - radius * 1.3, y - radius * 0.3, x, y - radius * 1.9);
            context.closePath();
            context.fillStyle = color;
            context.strokeStyle = "#fff";
            context.lineWidth = Math.max(1.5, size * 0.06);
            context.stroke();
            context.fill();
        }

        // Which cell is under the mouse or finger, or -1.
        cellUnder(canvas, event, y, size) {
            const box = canvas.getBoundingClientRect();
            const x = Math.floor((event.clientX - box.left - MARGIN) / size);
            const z = Math.floor((event.clientY - box.top - MARGIN) / size);
            return this.build.structure.index(x, y, z);
        }
    }

    Object.assign(App, { LayerMap, cellSize });
})();
