const assert = require("node:assert/strict");
const crypto = require("node:crypto");
const { test } = require("node:test");
const { debugPrivateCollections } = require("./debug-private-collections");

function encodeOAuthValue(value) {
    return encodeURIComponent(String(value)).replace(/[!'()*]/g, character =>
        `%${character.charCodeAt(0).toString(16).toUpperCase()}`
    );
}

const config = {
    API_KEY: "test-api-key",
    API_SECRET: "test-api-secret",
    USER_ID: "test-user-id",
    OAUTH_TOKEN: "test-oauth-token",
    OAUTH_TOKEN_SECRET: "test-oauth-token-secret"
};

test("sends one signed private collections GET and prints the full response", async () => {
    let requestCount = 0;
    let capturedUrl;
    let capturedOptions;
    const originalLog = console.log;
    const output = [];
    console.log = (...values) => output.push(values.join(" "));

    try {
        await debugPrivateCollections(config, async (url, options) => {
            requestCount++;
            capturedUrl = url;
            capturedOptions = options;
            return {
                status: 200,
                statusText: "OK",
                ok: true,
                text: async () => JSON.stringify({
                    stat: "ok",
                    collections: { collection: [{ id: "123", title: "Test" }] }
                })
            };
        });
    } finally {
        console.log = originalLog;
    }

    assert.equal(requestCount, 1);
    assert.equal(capturedOptions.method, "GET");
    assert.equal(capturedUrl.searchParams.get("method"), "flickr.collections.getTree");
    assert.equal(capturedUrl.searchParams.get("api_key"), config.API_KEY);
    assert.equal(capturedUrl.searchParams.get("user_id"), config.USER_ID);
    assert.equal(capturedUrl.searchParams.get("privacy_filter"), "5");
    assert.match(capturedOptions.headers.Authorization, /^OAuth /);
    const oauthParameters = Object.fromEntries(
        [...capturedOptions.headers.Authorization.matchAll(/([A-Za-z0-9_]+)="([^"]*)"/g)]
            .map(([, key, value]) => [decodeURIComponent(key), decodeURIComponent(value)])
    );
    const signatureParameters = [
        ...capturedUrl.searchParams.entries(),
        ...Object.entries(oauthParameters).filter(([key]) => key !== "oauth_signature")
    ].map(([key, value]) => [encodeOAuthValue(key), encodeOAuthValue(value)]);
    signatureParameters.sort(([keyA, valueA], [keyB, valueB]) =>
        (keyA < keyB ? -1 : keyA > keyB ? 1 : 0) ||
        (valueA < valueB ? -1 : valueA > valueB ? 1 : 0)
    );
    const signatureBase = [
        "GET",
        encodeOAuthValue("https://www.flickr.com/services/rest/"),
        encodeOAuthValue(signatureParameters.map(([key, value]) => `${key}=${value}`).join("&"))
    ].join("&");
    const signingKey = `${encodeOAuthValue(config.API_SECRET)}&${encodeOAuthValue(config.OAUTH_TOKEN_SECRET)}`;
    const expectedSignature = crypto.createHmac("sha1", signingKey).update(signatureBase).digest("base64");
    assert.equal(oauthParameters.oauth_signature, expectedSignature);
    assert.ok(output.some(line => line.includes("HTTP status: 200 OK")));
    assert.ok(output.some(line => line.includes("Flickr status: ok")));
    assert.ok(output.some(line => line.includes('"title": "Test"')));
    assert.ok(output.every(line => !line.includes(config.API_SECRET)));
    assert.ok(output.every(line => !line.includes(config.OAUTH_TOKEN_SECRET)));
});

test("fails clearly and prints the response when Flickr reports an API error", async () => {
    const originalLog = console.log;
    const output = [];
    console.log = (...values) => output.push(values.join(" "));

    try {
        await assert.rejects(
            debugPrivateCollections(config, async () => ({
                status: 200,
                ok: true,
                text: async () => JSON.stringify({ stat: "fail", code: 1, message: "Invalid API key" })
            })),
            /Flickr API returned stat=fail/
        );
    } finally {
        console.log = originalLog;
    }

    assert.ok(output.some(line => line.includes("Flickr status: fail")));
    assert.ok(output.some(line => line.includes('"message": "Invalid API key"')));
});

test("fails clearly for invalid JSON and HTTP errors", async () => {
    await assert.rejects(
        debugPrivateCollections(config, async () => ({
            status: 502,
            ok: false,
            text: async () => "not JSON"
        })),
        /invalid JSON response/
    );

    await assert.rejects(
        debugPrivateCollections(config, async () => ({
            status: 403,
            statusText: "Forbidden",
            ok: false,
            text: async () => JSON.stringify({ stat: "ok" })
        })),
        /HTTP request failed with status 403/
    );
});
