// Opening a file, the tabs, and what happens when something goes wrong.
(function () {
    const App = globalThis.App ??= {};
    const { make, count, t, tn, later } = App;
    const TABS = [["materials", later("Materials"), App.MaterialsPage], ["containers", later("Containers"), App.ContainersPage], ["guide", later("Guide"), App.GuidePage], ["view", later("3D view"), App.ViewPage]];

    const page = document.getElementById("page");
    const picker = document.getElementById("picker");
    const fileName = document.getElementById("file-name");
    const openOther = document.getElementById("open-other");
    const themeButton = document.getElementById("theme");
    const languagePicker = document.getElementById("language");
    const backupPicker = document.getElementById("backup-picker");
    const START_TITLE = "MC Steps";
    let tools;
    let build;
    let current;
    // The file of the open build. Another language reads it again, because names are part of everything in a build.
    let opened;

    // The colours for the pictures come from the stylesheet, so they follow the light or dark look.
    App.colors = () => {
        const style = getComputedStyle(document.documentElement);
        const get = (name) => style.getPropertyValue(`--${name}`).trim();
        const numbers = (name) => [1, 3, 5].map((at) => parseInt(get(name).slice(at, at + 2), 16) / 255);
        return {
            paper: get("map"), text: get("text"), grid: get("grid"), accent: get("accent"), onAccent: get("on-accent"), water: get("water"), ink: get("ink"), onInk: get("on-ink"),
            paperNumbers: numbers("map"), accentNumbers: numbers("accent"), waterNumbers: numbers("water")
        };
    };

    async function start() {
        await speak(App.savedLanguage());
        const [itemAtlas, blockAtlas, thingAtlas] = await Promise.all([App.loadImage(globalThis.ITEM_ATLAS), App.loadImage(globalThis.BLOCK_ATLAS), App.loadImage(globalThis.THINGS.atlas), App.loadGameData(globalThis.GAME_DATA)]);
        const blockPictures = App.withStickyPistons(blockAtlas, App.game.shapes);
        let renderer;
        try {
            renderer = new App.Renderer(blockPictures, App.game.shapes, thingAtlas);
        } catch (error) {
            console.warn("No 3D pictures:", error.message);
        }
        tools = { renderer, icons: new App.Icons(itemAtlas, blockPictures, renderer) };
        showStart();
    }

    function showStart(problem) {
        openOther.hidden = true;
        fileName.textContent = "";
        document.title = START_TITLE;
        const recent = make("div", {});
        page.replaceChildren(make("section", { className: "start" },
            make("h1", {}, t("Build any .mcstructure in survival")),
            make("p", {}, t("Open the file and get a list of every item you need, what goes in every chest, barrel and hopper, and a guide that shows where every block goes, layer by layer.")),
            problem && make("div", { className: "problem", role: "alert" }, make("h2", {}, t("That file didn't open")), make("p", {}, problem)),
            make("button", { type: "button", className: "drop", onclick: () => picker.click() }, make("strong", {}, t("Choose a .mcstructure file")), make("span", {}, t("or drop it anywhere on this page"))),
            make("p", { className: "example" }, t("No file yet?"), " ", make("button", { type: "button", className: "link", onclick: () => openExample() }, t("Try an example: a small workshop"))),
            recent,
            make("h2", {}, t("Where do I get one?")),
            make("p", {}, t("Download one from a build's maker, or save your own: in Minecraft Bedrock on a computer, put a structure block next to the build, set it to Save, pick the size and press Export."))));
        fillRecent(recent);
    }

    // The builds opened before in this browser, with how far they are.
    async function fillRecent(holder) {
        const builds = await App.recent.list();
        if (builds.length === 0) {
            holder.replaceChildren();
            return;
        }
        holder.replaceChildren(make("h2", {}, t("Go on with a build")), make("ul", { className: "recent" }, builds.map(({ key, name, fileName: file, steps, bytes, opened }) => {
            const done = Math.min(steps, new App.Progress(key).saved.done.length);
            const day = new Date(opened).toLocaleDateString(App.isEnglish() ? "en-US" : App.languageCode(), { month: "long", day: "numeric" });
            return make("li", {}, make("button", { type: "button", className: "recent-open", onclick: () => openBytes(file, () => bytes) }, make("strong", {}, name), make("span", { className: "quiet" }, tn(steps, "{done} of {n} step done, last opened {day}", "{done} of {n} steps done, last opened {day}", { done: count(done), day }))),
                make("button", { type: "button", className: "button small", "aria-label": t("Remove {name} from this list", { name }), onclick: async () => { await App.recent.remove(key); fillRecent(holder); } }, t("Remove")));
        })), make("p", { className: "quiet" }, t("Kept in this browser, on this device. Removing one keeps its ticks for when you open the file again.")));
    }

    const openExample = (isAgain = false) => openBytes(`${t("Example workshop")}.mcstructure`, () => Uint8Array.from(atob(globalThis.EXAMPLE_BUILD), (letter) => letter.charCodeAt(0)), true, isAgain);

    async function open(file) {
        if (!/\.json$/i.test(file.name)) {
            await openBytes(file.name, async () => new Uint8Array(await file.arrayBuffer()));
            return;
        }
        if (build)
            await loadBackup(file);
        else if (tools)
            showStart(t("{file} looks like a backup of your progress. Open the .mcstructure file first, then load the backup under \"Save or move my progress\".", { file: file.name }));
    }

    async function openBytes(name, read, isExample = false, isAgain = false) {
        if (!tools)
            return;
        closeBuild();
        const status = make("p", { className: "working", role: "status" }, t("Opening {name}...", { name }));
        page.replaceChildren(status);
        const say = async (text) => {
            status.textContent = `${text}...`;
            await new Promise((resolve) => setTimeout(resolve, 20));
        };
        try {
            await say(t("Reading the file"));
            const bytes = await read();
            build = await App.Build.open(bytes, name, { ...tools, say });
            opened = { name, bytes, isExample };
            if (!isExample && !isAgain)
                App.recent.add({ key: build.key, name: build.structure.name, fileName: name, steps: build.plan.steps.length, bytes });
        } catch (error) {
            if (!(error instanceof App.FileProblem))
                console.error(error);
            showStart(error instanceof App.FileProblem ? `${name}: ${error.message}` : t("{name} has something in it that this site doesn't understand ({problem}).", { name, problem: error.message }));
            return;
        }
        openOther.hidden = false;
        fileName.textContent = build.structure.name;
        document.title = `${build.structure.name} - MC Steps`;
        if (!isAgain)
            App.countEvent?.(isExample ? "Opened the example" : "Opened a build");
        showBuild();
    }

    function closeBuild() {
        current?.hide?.();
        current = undefined;
        build?.close();
        build = undefined;
    }

    function showBuild() {
        const { structure, plan, materials } = build;
        const [width, height, depth] = structure.size;
        const total = structure.cells.reduce((sum, _, cell) => sum + (plan.stepOf[cell] >= 0 && !App.isLiquid(structure.blockAt(cell).id)), 0);
        const facts = [t("{width} wide (west to east), {depth} long (north to south), {height} high", { width, depth, height }), tn(total, "{n} block", "{n} blocks"),
            build.filledContainers().length ? t("{kinds} to fill", { kinds: App.countedKinds(build.filledContainers()) }) : t("nothing to fill"), tn(plan.steps.length, "{n} step", "{n} steps")];
        const body = make("div", { id: "tab-body", role: "tabpanel" });
        const tabs = TABS.map(([id, name]) => make("button", { type: "button", role: "tab", id: `tab-${id}`, "aria-controls": "tab-body", onclick: () => go(id) }, t(name)));
        const bar = make("div", { className: "tabs", role: "tablist", "aria-label": t("Parts of the guide") }, tabs);
        bar.addEventListener("keydown", (event) => {
            const by = { ArrowLeft: -1, ArrowRight: 1 }[event.key];
            if (!by)
                return;
            event.preventDefault();
            event.stopPropagation();
            const next = tabs[(tabs.indexOf(document.activeElement) + by + tabs.length) % tabs.length];
            next.focus();
            next.click();
        });
        const counted = new Set();
        const go = (id, step, options) => {
            current?.hide?.();
            build.progress.change({ tab: id });
            tabs.forEach((tab, i) => {
                const isOpen = TABS[i][0] === id;
                tab.setAttribute("aria-selected", String(isOpen));
                tab.tabIndex = isOpen ? 0 : -1;
            });
            body.setAttribute("aria-labelledby", `tab-${id}`);
            const Page = TABS.find(([name]) => name === id)[2];
            current = new Page(build, go);
            page.dataset.tab = id;
            if (!counted.has(id)) {
                counted.add(id);
                App.countEvent?.(`Looked at ${TABS.find(([name]) => name === id)[1]}`);
            }
            body.replaceChildren(current.show(step, options));
            if (step)
                bar.scrollIntoView({ block: "start" });
        };
        const saving = savePart();
        page.replaceChildren(make("section", { className: "facts" }, make("h1", {}, structure.name), make("p", { className: "fact-list" }, facts.join(" · ")), cornerForm(), saving.element), saving.warning, bar, body);
        refresh = () => go(build.progress.saved.tab);
        go(TABS.some(([id]) => id === build.progress.saved.tab) ? build.progress.saved.tab : "materials");
        if (materials.build.length === 0)
            body.prepend(make("p", { className: "problem" }, t("There are no blocks in this structure, only air.")));
    }

    let refresh = () => {};

    // A warning when the browser can't keep the ticks, and the backup file.
    function savePart() {
        const { progress } = build;
        const saveButton = (className) => make("button", { type: "button", className, onclick: saveBackup }, t("Save a backup file"));
        const warning = make("div", { className: "problem", role: "alert" });
        const isShown = () => warning.childElementCount > 0;
        progress.onSave = () => {
            if (progress.cannotSave && !isShown()) {
                warning.append(make("h2", {}, t("Your progress isn't being saved")), make("p", {}, t("This browser doesn't let the site keep your ticks. That happens in private windows, or when its storage is full or blocked. Save a backup file before you close this page.")), saveButton("button"));
            } else if (!progress.cannotSave && isShown())
                warning.replaceChildren();
            warning.hidden = !isShown();
        };
        warning.hidden = true;
        backupNote = make("p", { role: "status" });
        const element = make("details", { className: "corner saving" }, make("summary", {}, t("Save or move my progress")),
            make("div", { className: "panel" }, make("p", {}, t("Your ticks are kept in this browser, on this device. A backup file keeps them safe, or takes them to another device: open the same .mcstructure file there, then load the backup.")),
                make("div", { className: "corner-inputs" }, saveButton("button"), make("button", { type: "button", className: "button", onclick: () => backupPicker.click() }, t("Load a backup file"))), backupNote));
        return { element, warning };
    }

    let backupNote;

    function saveBackup() {
        const { name } = build.structure;
        const url = URL.createObjectURL(new Blob([build.progress.toBackup(name)], { type: "application/json" }));
        make("a", { href: url, download: `${name.replace(/[\\/:*?"<>|]/g, " ").trim() || "build"} progress.json` }).click();
        setTimeout(() => URL.revokeObjectURL(url), 10000);
    }

    async function loadBackup(file) {
        const say = (text) => {
            backupNote.textContent = text;
            backupNote.closest("details").open = true;
            backupNote.scrollIntoView({ block: "nearest" });
        };
        const before = build;
        try {
            const text = await file.text();
            if (build !== before)
                return;
            const { progress } = build;
            const saved = progress.readBackup(text);
            const known = new Set(build.plan.steps.map(({ id }) => id));
            const doneIn = ({ done }) => count(done.filter((id) => known.has(id)).length);
            if (progress.isStarted && !confirm(t("Replace your progress here (steps done: {here}) with the backup (steps done: {there})?", { here: doneIn(progress.saved), there: doneIn(saved) })))
                return;
            progress.change(saved);
            showBuild();
            say(t("Backup loaded. Steps done: {n}.", { n: doneIn(saved) }));
        } catch (error) {
            say(error instanceof App.FileProblem ? error.message : t("That file couldn't be read ({problem}).", { problem: error.message }));
        }
    }

    function cornerForm() {
        const { structure, progress } = build;
        const saved = progress.saved.corner;
        const inputs = ["X", "Y", "Z"].map((axis, i) => make("input", { type: "number", step: 1, "aria-label": t("{axis} of the corner", { axis }), placeholder: axis, value: saved ? saved[i] : "" }));
        const apply = (corner) => {
            progress.change({ corner });
            inputs.forEach((input, i) => { input.value = corner ? corner[i] : ""; });
            refresh();
        };
        return make("details", { className: "corner" }, make("summary", {}, t("Show the coordinates of my own world")),
            make("form", { onsubmit: (event) => { event.preventDefault(); apply(inputs.map((input) => Math.round(Number(input.value) || 0))); } },
                make("p", {}, t("Stand where the lowest north-west corner of the build comes and type your position. Every place in the lists and maps then uses those numbers. Without it, the corner is 0, 0, 0.")),
                make("div", { className: "corner-inputs" }, inputs, make("button", { type: "submit", className: "button" }, t("Use this corner")),
                    make("button", { type: "button", className: "button", onclick: () => apply([...structure.origin]) }, t("Use the spot it was saved from ({place})", { place: structure.origin.join(", ") })),
                    make("button", { type: "button", className: "button", onclick: () => apply(null) }, t("Back to 0, 0, 0")))));
    }

    // Changes the language of everything on the page that's always there. Without its file the page stays as it was.
    async function speak(code) {
        await App.setLanguage(code).catch((error) => console.warn(error.message));
        languagePicker.value = App.languageCode();
        languagePicker.setAttribute("aria-label", t("Language"));
        nameTheme();
    }

    languagePicker.append(...App.LANGUAGES.map(([code, name]) => make("option", { value: code, lang: code }, name)));
    languagePicker.addEventListener("change", async () => {
        const before = App.languageCode();
        await speak(languagePicker.value);
        if (!tools || App.languageCode() === before)
            return;
        if (!build)
            showStart();
        else if (opened.isExample)
            openExample(true);
        else
            openBytes(opened.name, () => opened.bytes, false, true);
    });

    const nameTheme = () => { themeButton.textContent = document.documentElement.dataset.theme === "dark" ? t("Light look") : t("Dark look"); };

    function setTheme(theme) {
        document.documentElement.dataset.theme = theme;
        nameTheme();
        try {
            localStorage.setItem("structure-guide:theme", theme);
        } catch { /* Then it just isn't remembered. */ }
    }

    let savedTheme;
    try {
        savedTheme = localStorage.getItem("structure-guide:theme");
    } catch { /* Private windows can block this. */ }
    setTheme(savedTheme ?? (matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light"));
    themeButton.addEventListener("click", () => {
        setTheme(document.documentElement.dataset.theme === "dark" ? "light" : "dark");
        if (build)
            refresh();
    });

    openOther.addEventListener("click", () => {
        closeBuild();
        showStart();
    });
    backupPicker.addEventListener("change", () => {
        if (backupPicker.files[0] && build)
            loadBackup(backupPicker.files[0]);
        backupPicker.value = "";
    });
    picker.addEventListener("change", () => {
        if (picker.files[0])
            open(picker.files[0]);
        picker.value = "";
    });
    let depth = 0;
    const setDragging = (change) => {
        depth = Math.max(0, change === 0 ? 0 : depth + change);
        document.body.classList.toggle("is-dragging", depth > 0);
    };
    document.addEventListener("dragenter", () => setDragging(1));
    document.addEventListener("dragleave", () => setDragging(-1));
    document.addEventListener("dragover", (event) => event.preventDefault());
    document.addEventListener("drop", (event) => {
        event.preventDefault();
        setDragging(0);
        if (event.dataTransfer.files[0])
            open(event.dataTransfer.files[0]);
    });

    App.openFile = open;
    start().catch((error) => {
        console.error(error);
        page.replaceChildren(make("div", { className: "problem", role: "alert" }, make("h2", {}, t("The page couldn't start")), make("p", {}, `${error.message.replace(/\.$/, "")}. ${t("Check that the data folder is next to index.html, and use an up-to-date browser.")}`)));
    });
})();
