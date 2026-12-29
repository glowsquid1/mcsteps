// Which language the site speaks. The code holds the English text. js/languages/ has the same texts in other languages, and data/names/ what Minecraft calls things there.
(function () {
    const App = globalThis.App ??= {};
    // English first, because that's what everybody starts with.
    const LANGUAGES = [["en", "English"], ["es", "Español"], ["pt-BR", "Português"], ["fr", "Français"], ["de", "Deutsch"], ["ru", "Русский"], ["ja", "日本語"], ["zh-CN", "简体中文"]];
    const KEY = "structure-guide:language";
    const ENGLISH = { code: "en", texts: {}, names: {} };
    let current = ENGLISH;

    const isEnglish = () => current === ENGLISH;
    const count = (number) => number.toLocaleString(isEnglish() ? "en-US" : current.code);
    const filled = (text, values) => text.replace(/\{(\w+)\}/g, (whole, name) => values[name] ?? whole);
    // What comes after @ only tells the translator what is meant.
    const plain = (english) => english.replace(/@\w+$/, "");

    // The text in the language of the page. {name} in it is filled in with values.name.
    const t = (english, values = {}) => filled(current.texts[english] ?? plain(english), values);

    // The same for a text that depends on a number, which goes in the place of {n}.
    // Translations have as many forms as the language needs: one for all, one and more, or one, a few and more.
    function tn(number, one, more, values = {}) {
        const forms = current.texts[more];
        let text = number === 1 ? one : more;
        if (forms) {
            const kind = new Intl.PluralRules(current.code).select(number);
            text = forms[kind === "one" ? 0 : kind === "few" && forms.length > 2 ? 1 : forms.length - 1];
        }
        return filled(text, { n: count(number), ...values });
    }

    // Marks a text that's kept somewhere and translated later, with t.
    const later = (english) => english;

    // The same as t, but the values can be elements of the page. Gives back a list to put in an element.
    function rich(english, values) {
        return t(english).split(/(\{\w+\})/).map((part) => (/^\{\w+\}$/.test(part) ? values[part.slice(1, -1)] : part)).filter((part) => part !== "");
    }

    // The name Minecraft itself uses for something, from its English name.
    function named(english) {
        if (isEnglish())
            return english;
        const song = /^Music Disc \((.*)\)$/.exec(english);
        return song ? `${named("Music Disc")} (${song[1]})` : current.names[english] ?? english;
    }

    // Runs something as if the page was English. What's saved in the browser is always in English, so it fits every language.
    function inEnglish(action) {
        const before = current;
        current = ENGLISH;
        try {
            return action();
        } finally {
            current = before;
        }
    }

    // In the middle of a sentence English writes its texts small. Other languages have their own rules.
    const small = (text) => (isEnglish() ? text.toLowerCase() : text);

    const load = (source) => new Promise((resolve, reject) => {
        const script = document.createElement("script");
        script.src = source;
        script.onload = resolve;
        script.onerror = () => reject(new Error(`The language file ${source} didn't load`));
        document.head.append(script);
    });

    function savedLanguage() {
        try {
            return localStorage.getItem(KEY) ?? "en";
        } catch { /* Private windows can block this. */ }
        return "en";
    }

    // Changes the language, and loads its files when they're not there yet. A language file calls App.addLanguage(code, { texts }) or (code, { names }).
    const loaded = {};
    const addLanguage = (code, parts) => { loaded[code] = { code, texts: {}, names: {}, ...loaded[code], ...parts }; };

    async function setLanguage(code) {
        const isKnown = LANGUAGES.some(([known]) => known === code);
        if (isKnown && code !== "en" && !loaded[code])
            await Promise.all([...document.querySelectorAll(`[data-language="${code}"]`)].map((line) => load(line.getAttribute("src")))).catch((error) => { delete loaded[code]; throw error; });
        current = loaded[code] ?? ENGLISH;
        if (globalThis.document)
            translatePage();
        try {
            globalThis.localStorage?.setItem(KEY, current.code);
        } catch { /* Then it just isn't remembered. */ }
    }

    // The parts of index.html that are always there. {link} is the link inside them.
    function translatePage() {
        document.documentElement.lang = current.code;
        document.body.style.setProperty("--drop-text", JSON.stringify(t("Drop it to open")));
        for (const element of document.querySelectorAll("[data-text]"))
            element.replaceChildren(...rich(element.dataset.text, { link: element.querySelector("a") }));
    }

    Object.assign(App, { LANGUAGES, t, tn, later, rich, named, inEnglish, small, count, isEnglish, savedLanguage, addLanguage, setLanguage, languageCode: () => current.code });
})();
