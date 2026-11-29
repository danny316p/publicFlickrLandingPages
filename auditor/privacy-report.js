const PRIVACY_LABELS = ["public", "friends", "family", "friends_family", "private"];
const isEnabled = value => value === true || value === 1 || value === "1";

function visibilityLabel(visibility) {
    if (isEnabled(visibility.ispublic)) return "public";
    if (isEnabled(visibility.isfriend) && isEnabled(visibility.isfamily)) return "friends_family";
    if (isEnabled(visibility.isfriend)) return "friends";
    if (isEnabled(visibility.isfamily)) return "family";
    return "private";
}

function summarizePhotos(privacyLabels) {
    const counts = Object.fromEntries(PRIVACY_LABELS.map(label => [label, 0]));
    for (const label of privacyLabels) {
        if (!Object.prototype.hasOwnProperty.call(counts, label)) {
            throw new Error(`Unknown privacy label: ${label}`);
        }
        counts[label]++;
    }
    return {
        ...counts,
        total: privacyLabels.length,
        mixed: counts.public > 0 && counts.private > 0
    };
}

function toCsv(rows) {
    return `${rows.map(row => row.map(value => {
        if (value === null || value === undefined) return "";
        const text = String(value);
        return /[",\r\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
    }).join(",")).join("\r\n")}\r\n`;
}

module.exports = { summarizePhotos, toCsv, visibilityLabel };
