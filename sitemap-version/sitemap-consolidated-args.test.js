const test = require("node:test");
const assert = require("node:assert/strict");
const { parseArgs } = require("./sitemap-consolidated-args");

test("generator accepts documented flags and defaults", () => {
    assert.deepEqual(parseArgs([]), {
        help: false,
        privateMode: false,
        refresh: false,
        fast: false,
        showUnprocessedVideos: false
    });
    assert.deepEqual(
        parseArgs([
            "--private",
            "--refresh",
            "--fast",
            "--show-unprocessed-videos",
            "--help"
        ]),
        {
            help: true,
            privateMode: true,
            refresh: true,
            fast: true,
            showUnprocessedVideos: true
        }
    );
});

test("generator rejects unknown options and positional arguments", () => {
    assert.throws(() => parseArgs(["--unknown"]), /Unknown option: --unknown/);
    assert.throws(() => parseArgs(["input.html"]), /Unexpected positional argument/);
});
