// Gives every file that index.html loads an address that changes with its content, so browsers never mix old and new files.
// Run before every upload: node tools/stamp.js
const crypto = require("crypto");
const fs = require("fs");
const path = require("path");

const ROOT = path.join(__dirname, "..");
const PAGE = path.join(ROOT, "index.html");
// Line endings don't count, because git can change them.
const codeOf = (bytes) => crypto.createHash("sha256").update(bytes.toString("latin1").replace(/\r\n/g, "\n"), "latin1").digest("hex").slice(0, 8);

function stamped(html) {
    const files = html.replace(/\?v=\w+/g, "").replace(/ data-version="\w*"/, "")
        .replace(/(src|href)="([\w./-]+\.(?:js|css|png|ico))"/g, (_, kind, file) => `${kind}="${file}?v=${codeOf(fs.readFileSync(path.join(ROOT, file)))}"`);
    return files.replace("<html ", `<html data-version="${codeOf(Buffer.from(files))}" `);
}

if (require.main === module) {
    const html = fs.readFileSync(PAGE, "utf8");
    const now = stamped(html);
    if (now !== html)
        fs.writeFileSync(PAGE, now);
    console.log(now === html ? "nothing changed" : "index.html is up to date again");
}

module.exports = { stamped, PAGE };
