const test = require("node:test");
const assert = require("node:assert/strict");
const { parseArgs } = require("./deploy-sitemaps-args");

test("deploy accepts an optional directory followed by supported options", () => {
    assert.deepEqual(parseArgs([]), {
        help: false,
        deployDir: undefined,
        showUnprocessedVideos: false
    });
    assert.deepEqual(parseArgs(["dist", "--show-unprocessed-videos"]), {
        help: false,
        deployDir: "dist",
        showUnprocessedVideos: true
    });
    assert.deepEqual(parseArgs(["--show-unprocessed-videos", "--help"]), {
        help: true,
        deployDir: undefined,
        showUnprocessedVideos: true
    });
});

test("deploy rejects unknown options, extra positionals, and positionals after options", () => {
    assert.throws(() => parseArgs(["--unknown"]), /Unknown option: --unknown/);
    assert.throws(() => parseArgs(["dist", "extra"]), /Unexpected extra positional argument/);
    assert.throws(
        () => parseArgs(["--show-unprocessed-videos", "dist"]),
        /Unexpected positional argument after options/
    );
    assert.throws(() => parseArgs([""]), /Deploy directory must not be empty/);
});
