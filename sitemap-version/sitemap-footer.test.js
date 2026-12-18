const test = require("node:test");
const assert = require("node:assert/strict");
const { getSourceCommit, renderGenerationFooter } = require("./sitemap-footer");

test("resolves the full commit hash from the source checkout", () => {
    assert.match(getSourceCommit(), /^[0-9a-f]{40,64}$/i);
});

test("renders a UTC generation time and full source commit hash", () => {
    const generatedAt = new Date("2026-12-17T20:43:35.170Z");
    const commit = "0123456789abcdef0123456789abcdef01234567";

    assert.equal(
        renderGenerationFooter(generatedAt, commit),
        '<footer class="generation-footer">Generated 2026-12-17 20:43:35 UTC from source commit <code>0123456789abcdef0123456789abcdef01234567</code>.</footer>'
    );
});

test("rejects invalid generation metadata", () => {
    assert.throws(() => renderGenerationFooter(new Date(NaN), "a".repeat(40)), /valid generation date/);
    assert.throws(() => renderGenerationFooter(new Date(), "not-a-commit"), /valid source commit hash/);
});
