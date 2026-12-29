// Counts visits to mcsteps.com with Google Analytics, but only after somebody says yes. A copy of the site somewhere else never asks and never counts.
(function () {
    const { make } = globalThis.App;
    const ID = "G-Y6ZNN6TDP5";
    const KEY = "structure-guide:count-visits";
    const question = document.getElementById("visits-question");
    const info = document.getElementById("visits-info");
    if (!/^(www\.)?mcsteps\.com$/.test(location.hostname))
        return;

    let answer;
    try {
        answer = localStorage.getItem(KEY);
    } catch { /* Then it asks again next time. */ }

    function count() {
        window[`ga-disable-${ID}`] = false;
        if (window.dataLayer)
            return;
        window.dataLayer = [];
        // Google's code only understands the arguments object itself.
        const gtag = function () { window.dataLayer.push(arguments); };
        gtag("consent", "default", { analytics_storage: "granted", ad_storage: "denied", ad_user_data: "denied", ad_personalization: "denied" });
        gtag("js", new Date());
        // The fixed title keeps the name of an opened build out of it. Google's own scroll and click events only listen to "set".
        gtag("set", { page_title: "MC Steps" });
        gtag("config", ID, { page_title: "MC Steps", allow_google_signals: false, allow_ad_personalization_signals: false });
        document.head.append(make("script", { async: true, src: `https://www.googletagmanager.com/gtag/js?id=${ID}` }));
    }

    function stop() {
        window[`ga-disable-${ID}`] = true;
        for (const name of document.cookie.split("; ").map((cookie) => cookie.split("=")[0]).filter((name) => name.startsWith("_ga"))) {
            for (const domain of ["", "; domain=mcsteps.com"])
                document.cookie = `${name}=; max-age=0; path=/${domain}`;
        }
    }

    function choose(isYes) {
        answer = isYes ? "yes" : "no";
        try {
            localStorage.setItem(KEY, answer);
        } catch { /* Then it just isn't remembered. */ }
        question.hidden = true;
        (isYes ? count : stop)();
    }

    document.getElementById("visits-yes").addEventListener("click", () => choose(true));
    document.getElementById("visits-no").addEventListener("click", () => choose(false));
    document.getElementById("visits-change").addEventListener("click", () => {
        question.hidden = false;
        question.scrollIntoView({ block: "center" });
        question.focus({ preventScroll: true });
    });
    info.hidden = false;
    if (answer === "yes")
        count();
    else
        question.hidden = answer === "no";
})();
