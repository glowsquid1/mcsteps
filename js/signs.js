// The words on signs: what they say, line by line, and how they look on the signs in the 3D pictures.
(function () {
    const App = globalThis.App ??= {};
    const { t } = App;
    const SIGN = /(^|_)sign$/, HANGING = /hanging_sign$/;
    const BLACK = 0x000000;
    // A sign has room for this many lines. The sizes are in pixels of the game's letters: a sign is 96 of them wide, a hanging sign 62.
    const LINES = 4;
    const BOARD = { width: 96, height: 48, room: 90, line: 10 }, HANGING_BOARD = { width: 62, height: 44, room: 60, line: 9 };
    // Every pixel of a letter is this big in the picture, so that it stays sharp up close.
    const SCALE = 4;
    const ATLAS_WIDTH = 2048, MOST_HEIGHT = 4096;
    const FONT = "Mojangles, system-ui, sans-serif";
    // The edge around glowing letters: light around black ones, dark around the others.
    const LIGHT_EDGE = "#f0ebcc", DARKER = 0.4;
    // Just in front of the wood.
    const IN_FRONT = 0.004;
    const CODE_COLORS = [0x000000, 0x0000aa, 0x00aa00, 0x00aaaa, 0xaa0000, 0xaa00aa, 0xffaa00, 0xaaaaaa, 0x555555, 0x5555ff, 0x55ff55, 0x55ffff, 0xff5555, 0xff55ff, 0xffff55, 0xffffff];

    const channels = (color) => [color >> 16 & 255, color >> 8 & 255, color & 255];
    const cssOf = (color, by = 1) => `rgb(${channels(color).map((value) => Math.round(value * by)).join(" ")})`;

    // The sides of a sign with words on them. text still has the line breaks and the § codes.
    function signSides(data) {
        return [data?.FrontText ?? data, data?.BackText].map((side, i) => ({
            isFront: i === 0, text: String(side?.Text ?? ""), color: (side?.SignTextColor ?? BLACK) & 0xffffff, isGlowing: Boolean(side?.IgnoreLighting)
        })).filter(({ text }) => App.plainText(text));
    }

    // "Item Input", or for more than one line: line 2: "Running", line 4: "Start".
    function wordsOf(text) {
        const lines = text.trimEnd().split(/\r?\n/).map(App.plainText);
        return lines.length === 1 ? `"${lines[0]}"` : lines.map((words, i) => words && t("line {n}: \"{words}\"", { n: i + 1, words })).filter(Boolean).join(", ");
    }

    function signText(data) {
        return signSides(data).map(({ isFront, text }) => (isFront ? t("write on the front: {words}", { words: wordsOf(text) }) : t("write on the back: {words}", { words: wordsOf(text) })));
    }

    // The dye that comes closest to this colour, by its place in the list of colours. Black is what a sign has by itself.
    function dyeOf(color) {
        const distance = (other) => channels(color).reduce((sum, value, i) => sum + (value - channels(other)[i]) ** 2, 0);
        return App.DYES.reduce((best, dye, i) => (distance(dye) < distance(App.DYES[best]) ? i : best), 0);
    }

    // The letters one by one, with the colour and thickness that the § codes give them.
    function lettersOf(text, color) {
        const letters = [];
        let look = { color, isBold: false };
        for (let i = 0; i < text.length; i++) {
            if (text[i] === "§") {
                const code = text[++i] ?? "";
                const place = "0123456789abcdef".indexOf(code.toLowerCase());
                if (code && place >= 0)
                    look = { ...look, color: CODE_COLORS[place] };
                else if (code === "l")
                    look = { ...look, isBold: true };
                else if (code === "r")
                    look = { color, isBold: false };
                continue;
            }
            letters.push({ letter: text[i], ...look });
        }
        return letters;
    }

    // Puts the words on lines that are no wider than the sign.
    function linesOf(letters, room, widthOf) {
        const lines = [[]];
        const width = (list) => list.reduce((sum, letter) => sum + widthOf(letter), 0);
        const words = [];
        letters.forEach((letter, i) => {
            const before = letters[i - 1]?.letter;
            if (i === 0 || letter.letter === "\n" || before === "\n" || before === " ")
                words.push([]);
            words.at(-1).push(letter);
        });
        for (const word of words) {
            if (word[0].letter === "\n") {
                lines.push([]);
                continue;
            }
            const end = word.at(-1).letter === " " ? word.slice(0, -1) : word;
            if (lines.at(-1).length && width(lines.at(-1)) + width(end) > room)
                lines.push([]);
            // One long word gets cut where the sign ends.
            for (const letter of word) {
                if (letter.letter !== " " && width(lines.at(-1)) + widthOf(letter) > room)
                    lines.push([]);
                lines.at(-1).push(letter);
            }
        }
        while (lines.length > 1 && lines.at(-1).length === 0)
            lines.pop();
        return lines;
    }

    function drawWords(context, { text, color, isGlowing }, board, left, top) {
        const letterWidth = ({ letter, isBold }) => context.measureText(letter).width / SCALE + Number(isBold);
        const lines = linesOf(lettersOf(text.replaceAll("\r", ""), color), board.room, letterWidth);
        // More lines than fit get smaller letters.
        const shrink = Math.min(1, LINES / lines.length);
        context.save();
        context.translate(left + board.width * SCALE / 2, top + (board.height - LINES * board.line) * SCALE / 2);
        context.scale(shrink, shrink);
        const draw = (dx, dy, styleOf) => lines.forEach((line, row) => {
            let x = -line.reduce((sum, letter) => sum + letterWidth(letter), 0) / 2;
            for (const letter of line) {
                context.fillStyle = styleOf(letter);
                for (const bold of letter.isBold ? [0, 1] : [0])
                    context.fillText(letter.letter, Math.round((x + dx + bold) * SCALE), (row * board.line + dy + 8) * SCALE);
                x += letterWidth(letter);
            }
        });
        if (isGlowing) {
            for (const [dx, dy] of [[-1, -1], [0, -1], [1, -1], [-1, 0], [1, 0], [-1, 1], [0, 1], [1, 1]])
                draw(dx, dy, (letter) => (letter.color === BLACK ? LIGHT_EDGE : cssOf(letter.color, DARKER)));
        }
        draw(0, 0, (letter) => cssOf(letter.color));
        context.restore();
    }

    // The front and the back of the board of a sign: its two biggest sides. In the picture of the wood the front comes first.
    function boardSides(block) {
        const { shapes } = App.game;
        const sizeOf = ({ rect }) => Math.abs(rect[2] * rect[3]);
        return (shapes.facesOf(block) ?? []).map((face) => App.quadOf(shapes.faces, face)).sort((a, b) => sizeOf(b) - sizeOf(a)).slice(0, 2)
            .sort((a, b) => a.rect[0] + a.rect[1] - b.rect[0] - b.rect[1]);
    }

    // Every side of a sign that has words, with the place of its picture in one big picture. Signs that say the same share one.
    // Past a few hundred different signs the picture is full, and the rest stay empty.
    function findSigns(structure, stepOf) {
        const places = new Map();
        const signs = [];
        let [x, y] = [0, 0];
        for (const [cell, data] of structure.data) {
            const block = structure.blockAt(cell);
            if (!SIGN.test(block?.id ?? "") || stepOf[cell] < 0)
                continue;
            const board = HANGING.test(block.id) ? HANGING_BOARD : BOARD;
            const [front, back] = boardSides(block);
            const position = structure.position(cell);
            for (const side of signSides(data)) {
                const quad = side.isFront ? front : back;
                if (!quad)
                    continue;
                const key = JSON.stringify([board.width, side.text, side.color, side.isGlowing]);
                if (!places.has(key)) {
                    const [width, height] = [board.width * SCALE, board.height * SCALE];
                    if (x + width > ATLAS_WIDTH)
                        [x, y] = [0, y + BOARD.height * SCALE];
                    if (y + height > MOST_HEIGHT)
                        continue;
                    places.set(key, { side, board, rect: [x, y, width, height] });
                    x += width;
                }
                const start = quad.start.map((value, axis) => value + position[axis] + quad.normal[axis] * IN_FRONT);
                signs.push({ cell, layer: position[1], step: stepOf[cell], shape: { signs: [{ start, right: quad.right, up: quad.up, rect: places.get(key).rect }] } });
            }
        }
        return { signs, places: [...places.values()], height: y + BOARD.height * SCALE };
    }

    // Draws all the words. The letters of the game have to be there first.
    async function drawSigns({ places, height }) {
        const all = places.map(({ side }) => side.text).join("");
        await document.fonts.load(`16px ${FONT}`, all).catch(() => {});
        const canvas = document.createElement("canvas");
        [canvas.width, canvas.height] = [ATLAS_WIDTH, height];
        const context = canvas.getContext("2d");
        // An "a" with the space behind it is 6 pixels wide in the game.
        context.font = `100px ${FONT}`;
        context.font = `${100 * 6 * SCALE / context.measureText("a").width}px ${FONT}`;
        for (const { side, board, rect: [left, top] } of places)
            drawWords(context, side, board, left, top);
        return canvas;
    }

    Object.assign(App, { signSides, signText, dyeOf, findSigns, drawSigns });
})();
