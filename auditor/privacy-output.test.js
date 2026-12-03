const test = require("node:test");
const assert = require("node:assert/strict");
const { buildOutputFilenames } = require("./privacy-output");

test("includes collection and album arguments in report filenames", () => {
    assert.deepEqual(buildOutputFilenames({
        collectionName: "BrickFair VA 2025",
        albumName: "Lego: Day One"
    }), {
        detail: "privacy_report_collection-BrickFair-VA-2025-3dd5a43a_album-Lego-Day-One-a24a0149.csv",
        summary: "album_summary_collection-BrickFair-VA-2025-3dd5a43a_album-Lego-Day-One-a24a0149.csv"
    });
});

test("names unscoped album reports after the album argument", () => {
    const output = buildOutputFilenames({ collectionName: null, albumName: "My Album" });
    assert.match(output.detail, /^privacy_report_album-My-Album-[a-f0-9]{8}\.csv$/);
    assert.match(output.summary, /^album_summary_album-My-Album-[a-f0-9]{8}\.csv$/);
});

test("sanitizes path characters and differentiates similarly normalized titles", () => {
    const pathLike = buildOutputFilenames({ collectionName: "../../private/report", albumName: null });
    const plain = buildOutputFilenames({ collectionName: "private report", albumName: null });
    assert.match(pathLike.detail, /^privacy_report_collection-private-report-[a-f0-9]{8}\.csv$/);
    assert.notEqual(pathLike.detail, plain.detail);
});

test("requires a report scope", () => {
    assert.throws(() => buildOutputFilenames({ collectionName: null, albumName: null }), /requires a collection or album scope/);
});
