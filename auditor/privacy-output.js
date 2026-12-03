const crypto = require("crypto");

function filenamePart(value) {
    const slug = value
        .normalize("NFKD")
        .replace(/[\u0300-\u036f]/g, "")
        .replace(/[^a-zA-Z0-9]+/g, "-")
        .replace(/^-|-$/g, "")
        .slice(0, 48)
        .replace(/-$/g, "")
        || "unnamed";
    const hash = crypto.createHash("sha256").update(value).digest("hex").slice(0, 8);
    return `${slug}-${hash}`;
}

function buildOutputFilenames({ collectionName, albumName }) {
    const scope = [];
    if (collectionName) scope.push(`collection-${filenamePart(collectionName)}`);
    if (albumName) scope.push(`album-${filenamePart(albumName)}`);
    if (scope.length === 0) {
        throw new Error("An output filename requires a collection or album scope");
    }

    const suffix = scope.join("_");
    return {
        detail: `privacy_report_${suffix}.csv`,
        summary: `album_summary_${suffix}.csv`
    };
}

module.exports = { buildOutputFilenames };
