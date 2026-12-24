const test = require("node:test");
const assert = require("node:assert/strict");
const {
    parseDeployArgs,
    parseGeneratorArgs
} = require("./cli-args");

test("generator accepts documented flags and defaults", () => {
    assert.deepEqual(parseGeneratorArgs([]), {
        help: false,
        privateMode: false,
        refresh: false,
        fast: false,
        showUnprocessedVideos: false
    });
    assert.deepEqual(
        parseGeneratorArgs([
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
    assert.throws(() => parseGeneratorArgs(["--unknown"]), /Unknown option: --unknown/);
    assert.throws(() => parseGeneratorArgs(["input.html"]), /Unexpected positional argument/);
});

test("deploy accepts an optional directory followed by supported options", () => {
    assert.deepEqual(parseDeployArgs([]), {
        help: false,
        deployDir: undefined,
        showUnprocessedVideos: false
    });
    assert.deepEqual(parseDeployArgs(["dist", "--show-unprocessed-videos"]), {
        help: false,
        deployDir: "dist",
        showUnprocessedVideos: true
    });
    assert.deepEqual(parseDeployArgs(["--show-unprocessed-videos", "--help"]), {
        help: true,
        deployDir: undefined,
        showUnprocessedVideos: true
    });
});

test("deploy rejects unknown options, extra positionals, and positionals after options", () => {
    assert.throws(() => parseDeployArgs(["--unknown"]), /Unknown option: --unknown/);
    assert.throws(() => parseDeployArgs(["dist", "extra"]), /Unexpected extra positional argument/);
    assert.throws(
        () => parseDeployArgs(["--show-unprocessed-videos", "dist"]),
        /Unexpected positional argument after options/
    );
    assert.throws(() => parseDeployArgs([""]), /Deploy directory must not be empty/);
});
