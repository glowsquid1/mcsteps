// Writes tiny .mcstructure files with known contents, so the tests know what has to come out.
const zlib = require("zlib");

const END = 0, BYTE = 1, SHORT = 2, INT = 3, FLOAT = 5, STRING = 8, LIST = 9, COMPOUND = 10, BYTES = 7;

class Typed { constructor(type, value) { this.type = type; this.value = value; } }
const byte = (value) => new Typed(BYTE, value);
const short = (value) => new Typed(SHORT, value);
const float = (value) => new Typed(FLOAT, value);

function typeOf(value) {
    if (value instanceof Typed) return value.type;
    if (Buffer.isBuffer(value)) return BYTES;
    if (typeof value === "number") return INT;
    if (typeof value === "boolean") return BYTE;
    if (typeof value === "string") return STRING;
    return Array.isArray(value) ? LIST : COMPOUND;
}

function number(method, size, value) {
    const buffer = Buffer.alloc(size);
    buffer[method](value);
    return buffer;
}

function text(value) {
    const bytes = Buffer.from(value, "utf8");
    return Buffer.concat([number("writeUInt16LE", 2, bytes.length), bytes]);
}

function payload(value) {
    const plain = value instanceof Typed ? value.value : value;
    switch (typeOf(value)) {
        case BYTE: return number("writeInt8", 1, Number(plain));
        case SHORT: return number("writeInt16LE", 2, plain);
        case INT: return number("writeInt32LE", 4, plain);
        case FLOAT: return number("writeFloatLE", 4, plain);
        case STRING: return text(plain);
        case BYTES: return Buffer.concat([number("writeInt32LE", 4, plain.length), plain]);
        case LIST: return Buffer.concat([Buffer.from([plain.length ? typeOf(plain[0]) : END]), number("writeInt32LE", 4, plain.length), ...plain.map(payload)]);
        default: return Buffer.concat([...Object.entries(plain).map(([name, child]) => Buffer.concat([Buffer.from([typeOf(child)]), text(name), payload(child)])), Buffer.from([END])]);
    }
}

const file = (root) => Buffer.concat([Buffer.from([COMPOUND]), text(""), payload(root)]);

// blocks: { "x,y,z": "name" or ["name", states, blockData] }. second: the same for the water layer.
function structureFile({ size, blocks = {}, second = {}, entities = [], isCompressed = false, origin = [0, 0, 0] }) {
    const palette = [];
    const known = new Map();
    const data = {};
    const layer = (list, isMain) => {
        const cells = new Array(size[0] * size[1] * size[2]).fill(-1);
        for (const [place, block] of Object.entries(list)) {
            const [x, y, z] = place.split(",").map(Number);
            const [name, states = {}, blockData] = [block].flat();
            const key = JSON.stringify([name, states]);
            if (!known.has(key))
                known.set(key, palette.push({ name: `minecraft:${name}`, states, version: 18168865 }) - 1);
            const cell = (x * size[1] + y) * size[2] + z;
            cells[cell] = known.get(key);
            if (isMain && blockData)
                data[cell] = { block_entity_data: blockData };
        }
        return cells;
    };
    const inside = { block_indices: [layer(blocks, true), layer(second, false)], entities, palette: { default: { block_palette: palette, block_position_data: data } } };
    const start = { format_version: 1, size };
    const root = isCompressed ? { ...start, compression: 1, structure: zlib.deflateSync(file(inside)), structure_world_origin: origin } : { ...start, structure: inside, structure_world_origin: origin };
    return new Uint8Array(file(root));
}

const things = (list) => list.map(([slot, name, count, more = {}]) => ({ Slot: byte(slot), Name: `minecraft:${name}`, Count: byte(count), Damage: short(0), ...more }));

module.exports = { structureFile, file, things, byte, short, float };
