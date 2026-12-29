// Counts visits to mcsteps.com with Umami, without cookies. A copy of the site somewhere else never counts.
(function () {
    const App = globalThis.App;
    const { make } = App;
    const WEBSITE = "c2399f35-c6b3-4f57-b0f8-066ff516584a";
    // Somebody who keeps switching between the site and the game counts as leaving at most once in this time.
    const LEAVE_WAIT = 60000;
    if (!/^(www\.)?mcsteps\.com$/.test(location.hostname))
        return;
    document.getElementById("visits-info").hidden = false;

    // The site asked about Google Analytics for a short while. This clears what that left behind.
    try {
        localStorage.removeItem("structure-guide:count-visits");
    } catch { /* Then there's nothing to clear. */ }
    for (const name of document.cookie.split("; ").map((cookie) => cookie.split("=")[0]).filter((name) => name.startsWith("_ga"))) {
        for (const domain of ["", "; domain=mcsteps.com"])
            document.cookie = `${name}=; max-age=0; path=/${domain}`;
    }

    // The fixed title keeps the name of an opened build out of it.
    window.umamiConfig = { beforeSend: (type, sent) => ({ ...sent, title: "MC Steps" }) };
    document.head.append(make("script", { async: true, src: "https://cloud.umami.is/script.js", "data-website-id": WEBSITE }));

    // What happens on the page, only by these fixed names. Umami measures a visit from the first to the last thing it hears.
    App.countEvent = (name) => window.umami?.track(name);
    let lastLeft = -Infinity;
    document.addEventListener("visibilitychange", () => {
        if (document.visibilityState === "hidden" && performance.now() - lastLeft > LEAVE_WAIT) {
            lastLeft = performance.now();
            App.countEvent("Left the page");
        }
    });
})();
