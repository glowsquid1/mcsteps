// Browsers can keep an old copy of the page for ten minutes. This asks the site for the newest one and loads the page again if it's different.
(function () {
    const KEY = "structure-guide:reloaded-at";
    // At most one reload in this time, so it can't go on forever.
    const WAIT = 60000;
    // Later than this, or once somebody has clicked, it leaves the page alone. The next visit is then up to date.
    const MAY_RELOAD_FOR = 4000;
    if (!location.protocol.startsWith("http"))
        return;
    const version = document.documentElement.dataset.version;
    fetch(location.pathname, { cache: "no-cache" }).then((answer) => (answer.ok ? answer.text() : "")).then((html) => {
        const newest = html.match(/<html data-version="(\w+)"/)?.[1];
        const isTooLate = performance.now() > MAY_RELOAD_FOR || navigator.userActivation?.hasBeenActive;
        if (!newest || newest === version || isTooLate || Date.now() - Number(sessionStorage.getItem(KEY)) < WAIT)
            return;
        sessionStorage.setItem(KEY, Date.now());
        location.reload();
    }).catch(() => {});
})();
