const PRIVACY_LABELS = ["public", "friends", "family", "friends_family", "private"];
const PRIVACY_FILTERS = [
    { value: 1, label: "public" },
    { value: 2, label: "friends" },
    { value: 3, label: "family" },
    { value: 4, label: "friends_family" },
    { value: 5, label: "private" }
];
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

function combinePrivacyResults(resultsByFilter) {
    const photos = [];
    const seenIds = new Set();
    for (const { value, label } of PRIVACY_FILTERS) {
        for (const photo of resultsByFilter[value] || []) {
            if (seenIds.has(photo.id)) {
                throw new Error(`Photo ${photo.id} appeared in multiple privacy filters`);
            }
            seenIds.add(photo.id);
            photos.push({ id: photo.id, privacy: label });
        }
    }
    return photos;
}

function toCsv(rows) {
    return `${rows.map(row => row.map(value => {
        if (value === null || value === undefined) return "";
        const text = String(value);
        return /[",\r\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
    }).join(",")).join("\r\n")}\r\n`;
}

module.exports = { combinePrivacyResults, PRIVACY_FILTERS, summarizePhotos, toCsv, visibilityLabel };
