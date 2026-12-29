// The last few builds, kept in this browser so they open again with one click. Everything here may fail quietly:
// some browsers and private windows don't allow it, and then the list just stays empty.
(function () {
    const App = globalThis.App ??= {};
    const NAME = "structure-guide";
    const STORE = "recent";
    const MOST = 5;
    const LARGEST = 20 * 1024 * 1024;

    const finished = (request) => new Promise((resolve, reject) => {
        request.onsuccess = () => resolve(request.result);
        request.onerror = () => reject(request.error);
    });

    let database;
    async function store(mode) {
        database ??= new Promise((resolve, reject) => {
            const request = indexedDB.open(NAME, 1);
            request.onupgradeneeded = () => request.result.createObjectStore(STORE, { keyPath: "key" });
            request.onsuccess = () => resolve(request.result);
            request.onerror = request.onblocked = () => reject(request.error);
        });
        return (await database).transaction(STORE, mode).objectStore(STORE);
    }

    async function quietly(action, instead) {
        try {
            return await action();
        } catch (error) {
            console.warn("Recent builds don't work here:", error?.message);
            return instead;
        }
    }

    const recent = {
        // Newest first.
        list: () => quietly(async () => (await finished((await store("readonly")).getAll())).sort((a, b) => b.opened - a.opened), []),

        add: ({ key, name, fileName, steps, bytes }) => quietly(async () => {
            if (bytes.length > LARGEST)
                return;
            await finished((await store("readwrite")).put({ key, name, fileName, steps, bytes, opened: Date.now() }));
            for (const old of (await recent.list()).slice(MOST))
                await recent.remove(old.key);
        }),

        remove: (key) => quietly(async () => finished((await store("readwrite")).delete(key)))
    };

    App.recent = recent;
})();
