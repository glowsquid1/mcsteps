// Draws blocks with WebGL. One hidden canvas makes every picture, and the result is copied to the canvas on the page.
(function () {
    const App = globalThis.App ??= {};
    const { FACE_WIDTH, NEVER } = App;
    const DOWN = 0, UP = 1;
    const NUMBERS_PER_FACE = 8;
    // The height shares its number with three bits that say in which cuts a face doesn't count.
    const HEIGHT_BITS = 13;
    const MAX_FACES = 6_000_000;
    const FACES_PER_ROW = 256;
    const TEXELS_PER_FACE = 4;
    // The longest side of the small picture that shows what is hidden, in pixels.
    const CHECK_SIZE = 320;
    const SHADE = [0.55, 1, 0.8, 0.8, 0.65, 0.65];

    const FACE_VERTEX = `#version 300 es
        precision highp float;
        uniform highp sampler2D u_faces;
        uniform mat4 u_view;
        uniform float u_step, u_low, u_high, u_fade, u_deepFade;
        uniform bool u_isCut, u_fadesAll;
        in vec4 a_place;
        in vec4 a_steps;
        out vec2 v_uv;
        flat out vec4 v_rect;
        flat out float v_shade, v_fade;
        flat out vec3 v_place;
        void main() {
            vec2 corner = vec2(gl_VertexID & 1, gl_VertexID >> 1);
            int face = int(a_place.w);
            ivec2 at = ivec2((face % ${FACES_PER_ROW}) * ${TEXELS_PER_FACE}, face / ${FACES_PER_ROW});
            vec4 start = texelFetch(u_faces, at, 0);
            vec4 right = texelFetch(u_faces, at + ivec2(1, 0), 0);
            vec4 up = texelFetch(u_faces, at + ivec2(2, 0), 0);
            v_rect = texelFetch(u_faces, at + ivec2(3, 0), 0);
            float y = float(int(a_place.y) & ${(1 << HEIGHT_BITS) - 1});
            int cut = !u_isCut || y != u_high ? 0 : y == u_low ? 2 : 1;
            bool isOtherLook = a_steps.z > u_step || a_steps.w <= u_step || (int(a_place.y) >> ${HEIGHT_BITS} >> cut & 1) == 1;
            bool isEndOfSlice = start.w == ${UP}.0 && y == u_high || start.w == ${DOWN}.0 && y == u_low;
            bool isCovered = a_steps.y <= u_step && !isEndOfSlice;
            if (isOtherLook || isCovered || y < u_low || y > u_high) {
                gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
                return;
            }
            v_uv = v_rect.xy + v_rect.zw * vec2(corner.x, 1.0 - corner.y);
            v_shade = right.w;
            v_place = vec3(a_place.x, y, a_place.z);
            v_fade = a_steps.x == u_step && !u_fadesAll ? 0.0 : y < u_high ? u_deepFade : u_fade;
            gl_Position = u_view * vec4(vec3(a_place.x, y, a_place.z) + start.xyz + right.xyz * corner.x + up.xyz * corner.y, 1.0);
        }`;
    const FACE_FRAGMENT = `#version 300 es
        precision highp float;
        uniform sampler2D u_atlas;
        uniform vec3 u_paper;
        uniform bool u_seeThrough, u_showsPlace;
        uniform float u_opacity;
        in vec2 v_uv;
        flat in vec4 v_rect;
        flat in float v_shade, v_fade;
        flat in vec3 v_place;
        out vec4 color;
        void main() {
            vec2 low = min(v_rect.xy, v_rect.xy + v_rect.zw), high = max(v_rect.xy, v_rect.xy + v_rect.zw);
            vec4 texel = texture(u_atlas, clamp(v_uv, low + 0.02, high - 0.02) / 1024.0);
            if (texel.a < 0.06 || (texel.a > 0.95) == u_seeThrough)
                discard;
            // Not for looking at: this says which block is to be seen where.
            if (u_showsPlace) {
                color = vec4(mod(v_place, 256.0) / 255.0, 1.0);
                return;
            }
            vec3 lit = texel.rgb * v_shade;
            float grey = dot(lit, vec3(0.3, 0.6, 0.1));
            lit = mix(lit, vec3(grey), v_fade * 0.5);
            color = vec4(mix(lit, u_paper, v_fade), (u_seeThrough ? texel.a : 1.0) * u_opacity);
        }`;
    const LINE_VERTEX = `#version 300 es
        precision highp float;
        uniform mat4 u_view;
        uniform vec2 u_size;
        uniform float u_width;
        in vec3 a_from, a_to;
        void main() {
            vec4 from = u_view * vec4(a_from, 1.0), to = u_view * vec4(a_to, 1.0);
            vec2 along = (to.xy - from.xy) * u_size;
            along = length(along) < 0.001 ? vec2(1.0, 0.0) : normalize(along);
            float side = (gl_VertexID & 1) == 0 ? -1.0 : 1.0;
            bool atEnd = gl_VertexID > 1;
            vec2 shift = (vec2(-along.y, along.x) * side + along * (atEnd ? 1.0 : -1.0)) * u_width / u_size;
            gl_Position = vec4((atEnd ? to.xy : from.xy) + shift, (atEnd ? to.z : from.z) - 0.0002, 1.0);
        }`;
    const LINE_FRAGMENT = `#version 300 es
        precision highp float;
        uniform vec4 u_color;
        out vec4 color;
        void main() { color = vec4(u_color.rgb * u_color.a, u_color.a); }`;

    const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
    const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
    const scaled = (a, by) => a.map((value) => value * by);
    const plus = (a, b) => a.map((value, i) => value + b[i]);
    const unit = (a) => scaled(a, 1 / Math.hypot(...a));

    function turned(vector, axis, degrees) {
        const angle = degrees * Math.PI / 180;
        return plus(scaled(vector, Math.cos(angle)), scaled(cross(axis, vector), Math.sin(angle)));
    }

    // Where a face starts, and which way its picture runs. The table was made for Bedrock particles, so up and down are the other way around there.
    function faceAxes(faces, at) {
        const facing = unit(faces.slice(at + 1, at + 4));
        const isFlat = Math.abs(facing[1]) > 0.999;
        const flattened = isFlat ? [0, 0, 1] : unit(plus([0, 1, 0], scaled(facing, -facing[1])));
        const up = turned(flattened, facing, (isFlat ? -1 : 1) * faces[at + 9]);
        const normal = isFlat ? scaled(facing, -1) : facing;
        return { right: cross(up, normal), up, normal };
    }

    // A slanted face gets a mix of the shades of the sides it leans to.
    function shadeOf([x, y, z]) {
        return x * x * SHADE[x < 0 ? 4 : 5] + y * y * SHADE[y < 0 ? 0 : 1] + z * z * SHADE[z < 0 ? 2 : 3];
    }

    function faceTable(faces) {
        const count = faces.length / FACE_WIDTH;
        const height = Math.ceil(count / FACES_PER_ROW);
        const table = new Float32Array(FACES_PER_ROW * TEXELS_PER_FACE * 4 * height);
        for (let face = 0; face < count; face++) {
            const at = face * FACE_WIDTH;
            const { right, up, normal } = faceAxes(faces, at);
            const across = scaled(right, faces[at + 7] / 16);
            const upwards = scaled(up, faces[at + 8] / 16);
            const start = plus(scaled(faces.slice(at + 4, at + 7), 1 / 16), scaled(plus(across, upwards), -0.5));
            const side = faces[at] < 0 ? -1 : faces[at] & 7;
            table.set([...start, side, ...across, shadeOf(normal), ...upwards, 0, ...faces.slice(at + 11, at + 15)], face * TEXELS_PER_FACE * 4);
        }
        return { table, width: FACES_PER_ROW * TEXELS_PER_FACE, height };
    }

    // A flat camera without perspective, so blocks far away stay as big as blocks close by.
    class Camera {
        constructor({ turn = 35, tilt = 35, zoom = 20, center = [0, 0, 0] } = {}) {
            Object.assign(this, { turn, tilt, zoom, center });
        }

        axes() {
            const turn = this.turn * Math.PI / 180;
            const tilt = this.tilt * Math.PI / 180;
            const ahead = [Math.sin(turn), 0, -Math.cos(turn)];
            return {
                right: [Math.cos(turn), 0, Math.sin(turn)], up: plus(scaled(ahead, Math.sin(tilt)), [0, Math.cos(tilt), 0]),
                forward: plus(scaled(ahead, Math.cos(tilt)), [0, -Math.sin(tilt), 0])
            };
        }

        matrix(width, height, reach) {
            const { right, up, forward } = this.axes();
            const rows = [scaled(right, 2 * this.zoom / width), scaled(up, 2 * this.zoom / height), scaled(forward, 1 / reach)];
            const columns = [0, 1, 2].flatMap((axis) => [rows[0][axis], rows[1][axis], rows[2][axis], 0]);
            return new Float32Array([...columns, ...rows.map((row) => -dot(row, this.center)), 1]);
        }

        // Moves and zooms so a box just fits in the picture.
        fit([low, high], width, height, margin = 1.08) {
            const { right, up } = this.axes();
            this.center = low.map((value, axis) => (value + high[axis]) / 2);
            const size = low.map((value, axis) => high[axis] - value);
            const reach = (direction) => direction.reduce((sum, value, axis) => sum + Math.abs(value) * size[axis], 0) * margin;
            this.zoom = Math.min(width / reach(right), height / reach(up));
            return this;
        }

        // Turns around the middle and zooms so the box fits from every angle, so turning it never changes the zoom.
        fitAround([low, high], middle, width, height, margin = 1.02) {
            this.center = middle;
            const [across, tall, deep] = middle.map((value, axis) => 2 * Math.max(value - low[axis], high[axis] - value));
            this.zoom = Math.min(width / Math.hypot(across, deep), height / Math.hypot(across, tall, deep)) / margin;
            return this;
        }
    }

    class Renderer {
        constructor(atlas, shapes) {
            this.shapes = shapes;
            this.canvas = document.createElement("canvas");
            const gl = this.gl = this.canvas.getContext("webgl2", { alpha: true, antialias: true, premultipliedAlpha: true, preserveDrawingBuffer: true });
            if (!gl)
                throw new Error("WebGL 2 is off");
            this.canvas.addEventListener("webglcontextlost", (event) => { event.preventDefault(); this.isLost = true; });
            this.maxSize = Math.min(4096, gl.getParameter(gl.MAX_RENDERBUFFER_SIZE), ...gl.getParameter(gl.MAX_VIEWPORT_DIMS));
            this.faceProgram = this.program(FACE_VERTEX, FACE_FRAGMENT, ["a_place", "a_steps"]);
            this.lineProgram = this.program(LINE_VERTEX, LINE_FRAGMENT, ["a_from", "a_to"]);
            const { table, width, height } = faceTable(shapes.faces);
            this.faceTexture = this.texture(() => gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA32F, width, height, 0, gl.RGBA, gl.FLOAT, table));
            this.atlasTexture = this.texture(() => gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, atlas));
        }

        program(vertex, fragment, attributes) {
            const { gl } = this;
            const program = gl.createProgram();
            for (const [type, source] of [[gl.VERTEX_SHADER, vertex], [gl.FRAGMENT_SHADER, fragment]]) {
                const shader = gl.createShader(type);
                gl.shaderSource(shader, source);
                gl.compileShader(shader);
                if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS))
                    throw new Error(gl.getShaderInfoLog(shader));
                gl.attachShader(program, shader);
            }
            attributes.forEach((name, i) => gl.bindAttribLocation(program, i, name));
            gl.linkProgram(program);
            if (!gl.getProgramParameter(program, gl.LINK_STATUS))
                throw new Error(gl.getProgramInfoLog(program));
            const uniforms = {};
            for (let i = 0; i < gl.getProgramParameter(program, gl.ACTIVE_UNIFORMS); i++) {
                const { name } = gl.getActiveUniform(program, i);
                uniforms[name] = gl.getUniformLocation(program, name);
            }
            return { program, uniforms };
        }

        texture(upload) {
            const { gl } = this;
            const texture = gl.createTexture();
            gl.bindTexture(gl.TEXTURE_2D, texture);
            gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
            upload();
            for (const [name, value] of [[gl.TEXTURE_MIN_FILTER, gl.NEAREST], [gl.TEXTURE_MAG_FILTER, gl.NEAREST], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]])
                gl.texParameteri(gl.TEXTURE_2D, name, value);
            return texture;
        }

        // Puts a list of faces on the graphics card. blocks is a function that calls add(x, y, z, face, step, stepOfNeighbour, look).
        async scene(blocks) {
            const { gl } = this;
            let numbers = new Uint16Array(6000 * NUMBERS_PER_FACE);
            let length = 0;
            await blocks((x, y, z, face, step, neighborStep, { from = step, until = NEVER, notIn = 0 } = {}) => {
                if (length === MAX_FACES * NUMBERS_PER_FACE)
                    return;
                if (length === numbers.length) {
                    const bigger = new Uint16Array(numbers.length * 2);
                    bigger.set(numbers);
                    numbers = bigger;
                }
                numbers[length] = x;
                numbers[length + 1] = y | notIn << HEIGHT_BITS;
                numbers[length + 2] = z;
                numbers[length + 3] = face;
                numbers[length + 4] = step;
                numbers[length + 5] = neighborStep;
                numbers[length + 6] = from;
                numbers[length + 7] = until;
                length += NUMBERS_PER_FACE;
            });
            const buffer = gl.createBuffer();
            gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
            gl.bufferData(gl.ARRAY_BUFFER, numbers.subarray(0, length), gl.STATIC_DRAW);
            return { buffer, count: length / NUMBERS_PER_FACE, isCutOff: length === MAX_FACES * NUMBERS_PER_FACE };
        }

        forget(scene) {
            this.gl.deleteBuffer(scene.buffer);
        }

        // The whole structure, with the step in which every block goes in. only: just these cells.
        structureScene(structure, stepOf, waterStepOf, glowsFrom, only) {
            const water = { id: "water", states: { liquid_depth: 0 } };
            const stepAt = (cell) => (stepOf[cell] < 0 ? NEVER : stepOf[cell]);
            // What isn't built in any step, like flowing water, is always there. With only some cells, there's nothing else to see.
            const shapes = new App.GrowingShapes(structure, (cell) => (stepOf[cell] >= 0 ? stepOf[cell] : only ? NEVER : 0), glowsFrom);
            const addBlock = (add, cell, block, step, isWaterInside, look) => {
                const faces = this.shapes.facesOf(block);
                const [x, y, z] = structure.position(cell);
                for (const face of faces ?? this.shapes.unknown) {
                    const cull = this.shapes.faces[face * FACE_WIDTH];
                    const neighborStep = cull < 0 ? NEVER : this.stepThatCovers(shapes, stepAt, waterStepOf, cell, block, cull & 7, isWaterInside);
                    if (neighborStep > step || cull >= 0 && (cull & 7) <= UP)
                        add(x, y, z, face, step, neighborStep, look);
                }
            };
            const breather = new App.Breather();
            return this.scene(async (add) => {
                const visit = (cell) => {
                    const block = structure.blockAt(cell);
                    if (block && stepOf[cell] >= 0 && !App.isAir(block.id))
                        (shapes.looksOf(cell) ?? [{ block }]).forEach((look) => addBlock(add, cell, look.block, stepOf[cell], false, look));
                    if (waterStepOf[cell] >= 0)
                        addBlock(add, cell, water, waterStepOf[cell], true);
                };
                if (only)
                    only.forEach(visit);
                else
                    for (let cell = 0; cell < structure.volume; cell++) {
                        visit(cell);
                        if (cell % 5000 === 0)
                            await breather.rest();
                    }
                for (const { cell, block } of only ? structure.extras.filter((extra) => stepOf[extra.cell] >= 0) : structure.extras)
                    addBlock(add, cell, block, Math.max(0, stepOf[cell]), false);
            });
        }

        stepThatCovers(shapes, stepAt, waterStepOf, cell, block, side, isWaterInside) {
            const { structure } = shapes;
            const next = structure.beside(cell, side);
            const other = structure.blockAt(next);
            if (!other)
                return NEVER;
            const isWater = isWaterInside || App.isWater(block.id);
            if (isWater && waterStepOf[next] >= 0)
                return waterStepOf[next];
            if (App.isAir(other.id))
                return NEVER;
            const { covered, opaque } = this.sidesInEveryLook(shapes, next, other);
            const bit = 1 << (side ^ 1);
            const isSame = isWater ? App.isWater(other.id) : other.id === block.id && covered & bit;
            return opaque & bit || isSame ? stepAt(next) : NEVER;
        }

        // Stairs can lose a full side while the stairs next to them aren't there yet.
        sidesInEveryLook(shapes, cell, block) {
            const sides = this.shapes.sidesOf(block);
            if (!block.id.endsWith("_stairs"))
                return sides;
            return shapes.looksOf(cell).map((look) => this.shapes.sidesOf(look.block)).reduce((all, { covered, opaque }) => ({ covered: all.covered & covered, opaque: all.opaque & opaque }), sides);
        }

        begin(width, height, clear) {
            const { gl } = this;
            if (this.canvas.width !== width || this.canvas.height !== height) {
                this.canvas.width = width;
                this.canvas.height = height;
            }
            gl.viewport(0, 0, width, height);
            gl.clearColor(...clear);
            gl.depthMask(true);
            gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
            gl.enable(gl.DEPTH_TEST);
            gl.depthFunc(gl.LEQUAL);
        }

        // From here on, everything is drawn in front of what's already there.
        forgetDepth() {
            this.gl.clear(this.gl.DEPTH_BUFFER_BIT);
        }

        // Counts how many blocks of a part are hidden by the whole build from this angle: less than this share of them is seen.
        // Blocks that hide behind their own part don't count. It uses a small picture that never gets shown.
        countHidden(whole, part, view, shape, { step, high }, share) {
            const { gl } = this;
            const [width, height] = [Math.round(Math.min(CHECK_SIZE, CHECK_SIZE * shape)), Math.round(Math.min(CHECK_SIZE, CHECK_SIZE / shape))].map((size) => Math.max(1, size));
            this.checkBuffer ??= { frame: gl.createFramebuffer(), color: gl.createRenderbuffer(), depth: gl.createRenderbuffer() };
            const { frame, color, depth } = this.checkBuffer;
            gl.bindFramebuffer(gl.FRAMEBUFFER, frame);
            if (this.checkBuffer.width !== width || this.checkBuffer.height !== height) {
                for (const [buffer, format, place] of [[color, gl.RGBA8, gl.COLOR_ATTACHMENT0], [depth, gl.DEPTH_COMPONENT24, gl.DEPTH_ATTACHMENT]]) {
                    gl.bindRenderbuffer(gl.RENDERBUFFER, buffer);
                    gl.renderbufferStorage(gl.RENDERBUFFER, format, width, height);
                    gl.framebufferRenderbuffer(gl.FRAMEBUFFER, place, gl.RENDERBUFFER, buffer);
                }
                Object.assign(this.checkBuffer, { width, height });
            }
            const pixels = new Uint8Array(width * height * 4);
            const seen = (isBehindTheRest) => {
                gl.viewport(0, 0, width, height);
                gl.clearColor(0, 0, 0, 0);
                gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
                gl.enable(gl.DEPTH_TEST);
                gl.depthFunc(gl.LEQUAL);
                if (isBehindTheRest) {
                    gl.colorMask(false, false, false, false);
                    this.drawFaces(whole, view, { step, high, isCut: false, showsPlace: true });
                    gl.colorMask(true, true, true, true);
                }
                this.drawFaces(part, view, { high, showsPlace: true });
                gl.readPixels(0, 0, width, height, gl.RGBA, gl.UNSIGNED_BYTE, pixels);
                const counts = new Map();
                for (let i = 0; i < pixels.length; i += 4) {
                    if (pixels[i + 3]) {
                        const place = pixels[i] << 16 | pixels[i + 1] << 8 | pixels[i + 2];
                        counts.set(place, (counts.get(place) ?? 0) + 1);
                    }
                }
                return counts;
            };
            const [alone, together] = [seen(false), seen(true)];
            gl.bindFramebuffer(gl.FRAMEBUFFER, null);
            const hidden = [...alone].filter(([place, count]) => (together.get(place) ?? 0) < count * share).length;
            return { hidden, all: alone.size };
        }

        // opacity: less than 1 makes it see-through as a whole. You then see the front of it only, not every block behind it.
        drawFaces(scene, view, { step = NEVER - 1, low = 0, high = NEVER, isCut = false, fade = 0, deepFade = fade, fadesAll = false, paper = [1, 1, 1], opacity = 1, showsPlace = false }) {
            const { gl } = this;
            const { program, uniforms } = this.faceProgram;
            gl.useProgram(program);
            gl.uniformMatrix4fv(uniforms.u_view, false, view);
            for (const [name, value] of Object.entries({ u_step: step, u_low: low, u_high: high, u_fade: fade, u_deepFade: deepFade, u_opacity: opacity }))
                gl.uniform1f(uniforms[name], value);
            for (const [name, isOn] of Object.entries({ u_isCut: isCut, u_fadesAll: fadesAll, u_showsPlace: showsPlace }))
                gl.uniform1i(uniforms[name], Number(isOn));
            gl.uniform3fv(uniforms.u_paper, paper);
            gl.uniform1i(uniforms.u_faces, 0);
            gl.uniform1i(uniforms.u_atlas, 1);
            gl.activeTexture(gl.TEXTURE0);
            gl.bindTexture(gl.TEXTURE_2D, this.faceTexture);
            gl.activeTexture(gl.TEXTURE1);
            gl.bindTexture(gl.TEXTURE_2D, this.atlasTexture);
            gl.bindBuffer(gl.ARRAY_BUFFER, scene.buffer);
            const stride = NUMBERS_PER_FACE * 2;
            for (const [place, size, offset] of [[0, 4, 0], [1, 4, 8]]) {
                gl.enableVertexAttribArray(place);
                gl.vertexAttribPointer(place, size, gl.UNSIGNED_SHORT, false, stride, offset);
                gl.vertexAttribDivisor(place, 1);
            }
            gl.enable(gl.CULL_FACE);
            for (const isSeeThrough of [false, true]) {
                gl.uniform1i(uniforms.u_seeThrough, Number(isSeeThrough));
                gl.depthMask(!isSeeThrough);
                if (!isSeeThrough && opacity < 1) {
                    gl.colorMask(false, false, false, false);
                    gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, scene.count);
                    gl.colorMask(true, true, true, true);
                }
                if ((isSeeThrough || opacity < 1) && !showsPlace) {
                    gl.enable(gl.BLEND);
                    gl.blendFuncSeparate(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA, gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
                }
                gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, scene.count);
            }
            gl.disable(gl.BLEND);
            gl.depthMask(true);
        }

        // Lines around blocks. What's behind other blocks shows through a little.
        drawLines(lines, view, color, width) {
            const { gl } = this;
            if (lines.length === 0)
                return;
            const { program, uniforms } = this.lineProgram;
            gl.useProgram(program);
            gl.uniformMatrix4fv(uniforms.u_view, false, view);
            gl.uniform2f(uniforms.u_size, this.canvas.width, this.canvas.height);
            gl.uniform1f(uniforms.u_width, width);
            this.lineBuffer ??= gl.createBuffer();
            gl.bindBuffer(gl.ARRAY_BUFFER, this.lineBuffer);
            gl.bufferData(gl.ARRAY_BUFFER, lines, gl.STREAM_DRAW);
            for (const place of [0, 1]) {
                gl.enableVertexAttribArray(place);
                gl.vertexAttribPointer(place, 3, gl.FLOAT, false, 24, place * 12);
                gl.vertexAttribDivisor(place, 1);
            }
            gl.disable(gl.CULL_FACE);
            gl.enable(gl.BLEND);
            gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
            gl.depthMask(false);
            for (const [test, strength] of [[gl.GREATER, 0.3], [gl.LEQUAL, 1]]) {
                gl.depthFunc(test);
                gl.uniform4f(uniforms.u_color, ...color, strength);
                gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, lines.length / 6);
            }
            gl.depthFunc(gl.LEQUAL);
            gl.depthMask(true);
            gl.disable(gl.BLEND);
        }

        copyTo(canvas) {
            const context = canvas.getContext("2d");
            context.clearRect(0, 0, canvas.width, canvas.height);
            context.drawImage(this.canvas, 0, 0);
            return context;
        }
    }

    // The outer edges of a group of blocks, as from-to points. Blocks side by side share one outline.
    function outline(structure, cells) {
        const inside = new Set(cells);
        const lines = [];
        const done = new Set();
        for (const cell of cells) {
            const [x, y, z] = structure.position(cell);
            for (let axis = 0; axis < 3; axis++) {
                const [a, b] = [(axis + 1) % 3, (axis + 2) % 3];
                for (let corner = 0; corner < 4; corner++) {
                    const from = [x, y, z];
                    from[a] += corner & 1;
                    from[b] += corner >> 1;
                    const key = `${axis}:${from}`;
                    if (done.has(key))
                        continue;
                    done.add(key);
                    const has = (da, db) => {
                        const place = [...from];
                        place[a] -= da;
                        place[b] -= db;
                        return inside.has(structure.index(...place));
                    };
                    const [here, beside, behind, across] = [has(0, 0), has(1, 0), has(0, 1), has(1, 1)];
                    const count = here + beside + behind + across;
                    if (count === 4 || count === 2 && here !== across)
                        continue;
                    const to = [...from];
                    to[axis]++;
                    lines.push(...from, ...to);
                }
            }
        }
        return new Float32Array(lines);
    }

    Object.assign(App, { Renderer, Camera, outline, faceAxes });
})();
