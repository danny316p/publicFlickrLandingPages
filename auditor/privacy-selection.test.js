const test = require("node:test");
const assert = require("node:assert/strict");
const {
    parseArgs,
    selectAllPhotosets,
    selectAlbumFromPhotosets,
    selectAlbums
} = require("./privacy-selection");

test("parses no collection filter by default", () => {
    assert.deepEqual(parseArgs([]), {
        collectionName: null,
        albumName: null,
        refresh: false,
        help: false
    });
});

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

test("does not apply the default collection when only an album is requested", () => {
    assert.deepEqual(parseArgs(["--album", "My album"]), {
        collectionName: null,
        albumName: "My album",
        refresh: false,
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

test("selects a globally unique album by exact title when no collection is specified", () => {
    const album = { id: "album-1", title: { _content: "Gallery" } };
    assert.deepEqual(selectAlbumFromPhotosets([album], "Gallery"), [
        { set: album, collectionPath: "" }
    ]);
});

test("rejects ambiguous global album titles", () => {
    const albums = [
        { id: "album-1", title: { _content: "Gallery" } },
        { id: "album-2", title: { _content: "Gallery" } }
    ];
    assert.throws(
        () => selectAlbumFromPhotosets(albums, "Gallery"),
        /Multiple albums named "Gallery" found; use --collection to disambiguate/
    );
});

test("selects all account albums without a collection scope", () => {
    const photosets = [{ id: "album-1" }, { id: "album-2" }];
    assert.deepEqual(selectAllPhotosets(photosets), [
        { set: photosets[0], collectionPath: "" },
        { set: photosets[1], collectionPath: "" }
    ]);
});
