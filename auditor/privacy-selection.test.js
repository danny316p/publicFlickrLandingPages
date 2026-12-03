const test = require("node:test");
const assert = require("node:assert/strict");
const { parseArgs, selectAlbums } = require("./privacy-selection");

test("parses an exact album filter alongside the collection and refresh flags", () => {
    assert.deepEqual(parseArgs([
        "--collection", "My collection",
        "--album", "My album",
        "--refresh"
    ]), {
        collectionName: "My collection",
        albumName: "My album",
        refresh: true,
        help: false
    });
});

test("rejects a missing album name", () => {
    assert.throws(() => parseArgs(["--album"]), /--album requires an album name/);
});

test("selects only the exact matching album, including in nested collections", () => {
    const collection = {
        title: "Root",
        set: [{ id: "album-1" }, { id: "album-2" }],
        collection: [{
            title: "Nested",
            set: [{ id: "album-3" }]
        }]
    };

    assert.deepEqual(selectAlbums(
        collection,
        new Map([["album-1", "Gallery"], ["album-2", "Gallery Extra"], ["album-3", "Gallery"]]),
        "Gallery"
    ), [
        { set: { id: "album-1" }, collectionPath: "Root" },
        { set: { id: "album-3" }, collectionPath: "Root / Nested" }
    ]);
});

test("reports when the requested album is not in the selected collection", () => {
    assert.throws(
        () => selectAlbums({ title: "Root", set: [] }, new Map(), "Missing"),
        /Album not found in collection "Root": Missing/
    );
});
