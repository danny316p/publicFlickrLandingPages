const test = require("node:test");
const assert = require("node:assert/strict");
const { createFlickrClient, getCachedCollections } = require("./flickr-api");

const METHOD = "flickr.collections.getTree";

function response(body, { ok = true, status = 200, statusText = "OK" } = {}) {
    return {
        ok,
        status,
        statusText,
        async text() {
            return typeof body === "string" ? body : JSON.stringify(body);
        }
    };
}

test("private calls sign the same query parameters that are sent", async () => {
    let signedRequest;
    let sentUrl;
    let sentHeaders;
    const flickrCall = createFlickrClient({
        apiKey: "test-api-key",
        privateMode: true,
        signRequest(request) {
            signedRequest = request;
            return { Authorization: "OAuth test" };
        },
        async fetchImpl(url, options) {
            sentUrl = new URL(url);
            sentHeaders = options.headers;
            return response({ stat: "ok", collections: { collection: [] } });
        }
    });

    await flickrCall(METHOD, { user_id: "12345" });

    assert.equal(signedRequest.url, "https://www.flickr.com/services/rest/");
    assert.equal(signedRequest.method, "GET");
    assert.equal(signedRequest.data.api_key, "test-api-key");
    assert.deepEqual(
        signedRequest.data,
        Object.fromEntries(sentUrl.searchParams.entries())
    );
    assert.deepEqual(sentHeaders, { Authorization: "OAuth test" });
});

test("public calls do not invoke OAuth signing", async () => {
    let signed = false;
    const flickrCall = createFlickrClient({
        apiKey: "test-api-key",
        privateMode: false,
        signRequest() {
            signed = true;
            return {};
        },
        async fetchImpl() {
            return response({ stat: "ok" });
        }
    });

    await flickrCall(METHOD);

    assert.equal(signed, false);
});

test("Flickr API failures include method, code, and message", async () => {
    const flickrCall = createFlickrClient({
        apiKey: "test-api-key",
        privateMode: false,
        async fetchImpl() {
            return response({ stat: "fail", code: 1, message: "User not found" });
        }
    });

    await assert.rejects(flickrCall(METHOD), error =>
        error.message.includes(`${METHOD} failed (code 1: User not found)`)
    );
});

test("failed collection responses are not converted to or cached as an empty list", async () => {
    let writeCount = 0;
    const getCollections = () => getCachedCollections({
        readCache: () => null,
        writeCache: () => {
            writeCount++;
        },
        flickrCall: async () => {
            throw new Error("Flickr API flickr.collections.getTree failed (code 1: User not found)");
        },
        userId: "12345"
    });

    await assert.rejects(getCollections(), /Flickr API flickr\.collections\.getTree failed/);
    assert.equal(writeCount, 0);
});

test("successful collection responses retain the existing cache behavior", async () => {
    const collections = [{ id: "1-12345", title: "Public collection" }];
    const writes = [];
    const result = await getCachedCollections({
        readCache: () => null,
        writeCache: (key, value) => writes.push([key, value]),
        flickrCall: async method => {
            assert.equal(method, METHOD);
            return { stat: "ok", collections: { collection: collections } };
        },
        userId: "12345"
    });

    assert.deepEqual(result, collections);
    assert.deepEqual(writes, [["collections", collections]]);
});

test("successful responses without collection data are not cached as empty", async () => {
    let writeCount = 0;
    await assert.rejects(
        getCachedCollections({
            readCache: () => null,
            writeCache: () => {
                writeCount++;
            },
            flickrCall: async () => ({ stat: "ok" }),
            userId: "12345"
        }),
        /returned no collections data/
    );
    assert.equal(writeCount, 0);
});

test("successful responses missing the nested collection array are not cached as empty", async () => {
    let writeCount = 0;
    await assert.rejects(
        getCachedCollections({
            readCache: () => null,
            writeCache: () => {
                writeCount++;
            },
            flickrCall: async () => ({ stat: "ok", collections: {} }),
            userId: "12345"
        }),
        /expected collections\.collection to be an array/
    );
    assert.equal(writeCount, 0);
});

test("HTTP, malformed JSON, unexpected status, and network failures are explicit", async (t) => {
    const cases = [
        {
            name: "HTTP errors",
            fetchImpl: async () => response(
                { stat: "fail", code: 105, message: "Service unavailable" },
                { ok: false, status: 503, statusText: "Service Unavailable" }
            ),
            message: `${METHOD} HTTP error 503 Service Unavailable (code 105: Service unavailable)`
        },
        {
            name: "malformed JSON",
            fetchImpl: async () => response("<html>not JSON</html>"),
            message: `${METHOD} returned a non-JSON response`
        },
        {
            name: "unexpected Flickr status",
            fetchImpl: async () => response({ stat: "maybe", code: 77, message: "Unexpected result" }),
            message: `${METHOD} returned unexpected status "maybe" (code 77: Unexpected result)`
        },
        {
            name: "network failures",
            fetchImpl: async () => {
                throw new Error("connection refused");
            },
            message: `${METHOD} network error: connection refused`
        }
    ];

    for (const scenario of cases) {
        await t.test(scenario.name, async () => {
            const flickrCall = createFlickrClient({
                apiKey: "test-api-key",
                privateMode: false,
                fetchImpl: scenario.fetchImpl
            });

            await assert.rejects(flickrCall(METHOD), error =>
                error.message.includes(scenario.message)
            );
        });
    }
});
