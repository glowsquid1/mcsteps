// Reads .mcstructure files: little-endian NBT, in newer game versions with a zlib-compressed "structure" inside.
(function () {
    const App = globalThis.App ??= {};
    class FileProblem extends Error {}

    const CUT_OFF = App.later("This file stops in the middle. It was probably not copied or downloaded completely. Export the structure again and try the new file.");
    const MAX_DEPTH = 512;

    class NbtReader {
        constructor(bytes) {
            this.bytes = bytes;
            this.view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
            this.at = 0;
            this.text = new TextDecoder("utf-8");
            this.depth = 0;
        }

        take(size) {
            const start = this.at;
            if (size < 0 || start + size > this.bytes.length)
                throw new FileProblem(App.t(CUT_OFF));
            this.at = start + size;
            return start;
        }

        byte() { return this.view.getInt8(this.take(1)); }
        int() { return this.view.getInt32(this.take(4), true); }

        string() {
            const length = this.view.getUint16(this.take(2), true);
            const start = this.take(length);
            return this.text.decode(this.bytes.subarray(start, start + length));
        }

        intArray(length) {
            const start = this.take(length * 4);
            const result = new Int32Array(length);
            for (let i = 0; i < length; i++)
                result[i] = this.view.getInt32(start + i * 4, true);
            return result;
        }

        list() {
            const type = this.byte();
            const length = this.int();
            if (type === 3)
                return this.intArray(length);
            const result = [];
            if (length > 0 && type === 0)
                throw new FileProblem(App.t(CUT_OFF));
            for (let i = 0; i < length; i++)
                result.push(this.value(type));
            return result;
        }

        compound() {
            const result = {};
            for (;;) {
                const type = this.byte();
                if (type === 0)
                    return result;
                const name = this.string();
                const value = this.value(type);
                Object.defineProperty(result, name, { value, enumerable: true, configurable: true, writable: true });
            }
        }

        value(type) {
            switch (type) {
                case 1: return this.byte();
                case 2: return this.view.getInt16(this.take(2), true);
                case 3: return this.int();
                case 4: return Number(this.view.getBigInt64(this.take(8), true));
                case 5: return this.view.getFloat32(this.take(4), true);
                case 6: return this.view.getFloat64(this.take(8), true);
                case 7: {
                    const length = this.int();
                    const start = this.take(length);
                    return this.bytes.subarray(start, start + length);
                }
                case 8: return this.string();
                case 11: return this.intArray(this.int());
                case 12: {
                    const length = this.int();
                    this.take(length * 8);
                    return [];
                }
                case 9:
                case 10: {
                    if (++this.depth > MAX_DEPTH)
                        throw new FileProblem(App.t("This file is damaged and can't be read."));
                    const result = type === 9 ? this.list() : this.compound();
                    this.depth--;
                    return result;
                }
                default: throw new FileProblem(App.t("This file is damaged, or it isn't a Minecraft Bedrock structure."));
            }
        }

        root() {
            const type = this.byte();
            this.string();
            if (type !== 10)
                throw new FileProblem(App.t("This isn't a Minecraft Bedrock structure file."));
            return this.value(type);
        }
    }

    async function unpack(bytes, format) {
        if (typeof DecompressionStream === "undefined")
            throw new FileProblem(App.t("This file is compressed, and this browser is too old to open it. Update your browser, or use a recent Chrome, Edge, Firefox or Safari."));
        try {
            const stream = new Blob([bytes]).stream().pipeThrough(new DecompressionStream(format));
            return new Uint8Array(await new Response(stream).arrayBuffer());
        } catch {
            throw new FileProblem(App.t("The blocks inside this file are damaged and can't be unpacked. Export the structure again and try the new file."));
        }
    }

    function refuseOtherFiles(bytes) {
        if (bytes.length === 0)
            throw new FileProblem(App.t("This file is empty."));
        const [a, b] = bytes;
        if (a === 0x50 && b === 0x4B)
            throw new FileProblem(App.t("This is a zip, world or add-on file. Pick the .mcstructure file itself. If it's inside this one, unzip it first."));
        if (a === 0x1F && b === 0x8B)
            throw new FileProblem(App.t("This looks like a Minecraft Java file (.nbt, .schem or .litematic). This site reads Bedrock .mcstructure files."));
        if (a !== 10)
            throw new FileProblem(App.t("This isn't a .mcstructure file. In Minecraft Bedrock, use a structure block in Save mode and press Export to make one."));
    }

    // Gives back the file's root, with "structure" always unpacked.
    async function readStructureFile(bytes) {
        refuseOtherFiles(bytes);
        const root = new NbtReader(bytes).root();
        if (root.structure instanceof Uint8Array) {
            const unpacked = new NbtReader(await unpack(root.structure, "deflate")).root();
            root.structure = unpacked.structure ?? unpacked;
        }
        return root;
    }

    Object.assign(globalThis.App ??= {}, { FileProblem, NbtReader, unpack, readStructureFile });
})();
