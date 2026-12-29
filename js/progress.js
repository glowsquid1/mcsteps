// What the player ticked off, kept in the browser, and the backup file that can take it somewhere else.
(function () {
    const App = globalThis.App ??= {};
    const BACKUP_KIND = "structure-guide-backup";
    const EMPTY = { have: {}, done: [], skipped: [], corner: null, step: 1, tab: "materials", slots: 27, packed: {}, hasChosen: false };

    // A short number that belongs to this exact file, so ticks come back when it's opened again.
    function fingerprint(bytes) {
        let hash = 2166136261;
        for (let i = 0; i < bytes.length; i++)
            hash = Math.imul(hash ^ bytes[i], 16777619);
        return `${(hash >>> 0).toString(36)}-${bytes.length.toString(36)}`;
    }

    const isPlain = (value) => typeof value === "object" && value !== null && !Array.isArray(value);
    const isWhole = (value, least = 0) => Number.isInteger(value) && value >= least;
    const areTexts = (value) => Array.isArray(value) && value.every((text) => typeof text === "string");
    const CHECKS = {
        have: (value) => isPlain(value) && Object.values(value).every((amount) => isWhole(amount)),
        done: areTexts,
        skipped: (value) => Array.isArray(value) && value.every((index) => isWhole(index)),
        corner: (value) => value === null || Array.isArray(value) && value.length === 3 && value.every(Number.isInteger),
        step: (value) => isWhole(value, 1),
        tab: (value) => typeof value === "string",
        slots: (value) => isWhole(value, 1),
        packed: (value) => isPlain(value) && Object.values(value).every(areTexts),
        hasChosen: (value) => typeof value === "boolean"
    };

    // Only takes over what looks right. Everything else starts empty.
    function cleaned(saved) {
        const result = structuredClone(EMPTY);
        for (const [name, isRight] of Object.entries(CHECKS)) {
            if (isPlain(saved) && Object.hasOwn(saved, name) && isRight(saved[name]))
                result[name] = saved[name];
        }
        return result;
    }

    class Progress {
        constructor(fileKey) {
            this.fileKey = fileKey;
            this.key = `structure-guide:${fileKey}`;
            this.cannotSave = false;
            let saved;
            try {
                saved = JSON.parse(localStorage.getItem(this.key));
            } catch { /* Then it starts empty, and saving shows whether that works. */ }
            this.saved = cleaned(saved);
        }

        change(changes) {
            Object.assign(this.saved, changes);
            try {
                localStorage.setItem(this.key, JSON.stringify(this.saved));
                this.cannotSave = false;
            } catch {
                this.cannotSave = true;
            }
            this.onSave?.();
        }

        have(key) { return this.saved.have[key] ?? 0; }

        setHave(key, amount) {
            const have = { ...this.saved.have };
            if (amount > 0)
                have[key] = amount;
            else
                delete have[key];
            this.change({ have });
        }

        isDone(step) { return this.saved.done.includes(step.id); }

        setDone(step, isDone) {
            this.change({ done: this.saved.done.filter((id) => id !== step.id).concat(isDone ? [step.id] : []) });
        }

        isSkipped(index) { return this.saved.skipped.includes(index); }

        setSkipped(indexes, isSkipped) {
            this.change({ skipped: this.saved.skipped.filter((index) => !indexes.includes(index)).concat(isSkipped ? indexes : []) });
        }

        isPacked(trip, row) { return this.saved.packed[trip.id]?.includes(row.key) ?? false; }

        setPacked(trip, row, isPacked) {
            const packed = { ...this.saved.packed };
            packed[trip.id] = (packed[trip.id] ?? []).filter((key) => key !== row.key).concat(isPacked ? [row.key] : []);
            if (packed[trip.id].length === 0)
                delete packed[trip.id];
            this.change({ packed });
        }

        // Whether there is anything a backup could overwrite.
        get isStarted() {
            const { have, done, skipped, packed, corner } = this.saved;
            return done.length > 0 || skipped.length > 0 || corner !== null || Object.keys(have).length > 0 || Object.keys(packed).length > 0;
        }

        toBackup(name) {
            return JSON.stringify({ kind: BACKUP_KIND, version: 1, build: name, file: this.fileKey, progress: this.saved }, null, 1);
        }

        // Gives back what's in a backup, or throws a FileProblem that says why it can't be used here.
        readBackup(text) {
            let backup;
            try {
                backup = JSON.parse(text);
            } catch { /* Handled below, like any other wrong file. */ }
            if (backup?.kind !== BACKUP_KIND || !isPlain(backup.progress))
                throw new App.FileProblem(App.t("This isn't a backup from this site."));
            if (backup.file !== this.fileKey)
                throw new App.FileProblem(App.t("This backup belongs to another file, \"{name}\". Open that .mcstructure file first.", { name: String(backup.build ?? "?") }));
            return cleaned(backup.progress);
        }
    }

    Object.assign(App, { Progress, fingerprint });
})();
