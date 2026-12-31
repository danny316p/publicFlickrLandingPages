const FLICKR_REST_URL = "https://www.flickr.com/services/rest/";
const COLLECTIONS_METHOD = "flickr.collections.getTree";

function errorText(error) {
    return error instanceof Error ? error.message : String(error);
}

function buildRequestParams(apiKey, method, params) {
    return Object.fromEntries(
        Object.entries({
            method,
            api_key: apiKey,
            format: "json",
            nojsoncallback: "1",
            ...params
        }).map(([key, value]) => [key, String(value)])
    );
}

function buildRequestUrl(params) {
    const url = new URL(FLICKR_REST_URL);
    Object.entries(params).forEach(([key, value]) => {
        url.searchParams.set(key, value);
    });
    return url;
}

function flickrErrorDetails(data) {
    const details = [];
    if (data && data.code !== undefined) details.push(`code ${data.code}`);
    if (data && data.message) details.push(data.message);
    return details.length ? ` (${details.join(": ")})` : "";
}

function httpStatus(response) {
    return `${response.status}${response.statusText ? ` ${response.statusText}` : ""}`;
}

async function readResponseData(response, method) {
    let body;
    try {
        body = await response.text();
    } catch (error) {
        throw new Error(`Flickr API ${method} response read failed: ${errorText(error)}`);
    }

    try {
        return JSON.parse(body);
    } catch {
        const status = response.ok ? "" : ` (${httpStatus(response)})`;
        throw new Error(`Flickr API ${method} returned a non-JSON response${status}`);
    }
}

function validateResponse(response, data, method) {
    if (!response.ok) {
        throw new Error(
            `Flickr API ${method} HTTP error ${httpStatus(response)}${flickrErrorDetails(data)}`
        );
    }

    if (!data || typeof data !== "object" || Array.isArray(data)) {
        throw new Error(`Flickr API ${method} returned an unexpected response body`);
    }

    if (data.stat === "fail") {
        const details = flickrErrorDetails(data) || " without error details";
        throw new Error(`Flickr API ${method} failed${details}`);
    }

    if (data.stat !== "ok") {
        const status = data.stat === undefined ? "missing" : JSON.stringify(data.stat);
        throw new Error(
            `Flickr API ${method} returned unexpected status ${status}${flickrErrorDetails(data)}`
        );
    }
}

async function sendRequest(fetchImpl, requestUrl, method, headers) {
    try {
        return await fetchImpl(requestUrl, { headers });
    } catch (error) {
        throw new Error(`Flickr API ${method} network error: ${errorText(error)}`);
    }
}

function createFlickrClient({ apiKey, privateMode, fetchImpl, signRequest }) {
    return async function flickrCall(method, params = {}) {
        const requestParams = buildRequestParams(apiKey, method, params);
        const requestUrl = buildRequestUrl(requestParams);

        let headers = {};
        if (privateMode) {
            try {
                headers = signRequest({
                    url: FLICKR_REST_URL,
                    method: "GET",
                    data: requestParams
                });
            } catch (error) {
                throw new Error(`Flickr API ${method} OAuth signing failed: ${errorText(error)}`);
            }
        }

        const response = await sendRequest(fetchImpl, requestUrl, method, headers);
        const data = await readResponseData(response, method);
        validateResponse(response, data, method);
        return data;
    };
}

async function getCachedCollections({ readCache, writeCache, flickrCall, userId }) {
    const cached = readCache("collections");
    if (cached) {
        console.log(`   Using Cached collections data`);
        return cached;
    }

    const data = await flickrCall(COLLECTIONS_METHOD, { user_id: userId });
    if (!data.collections) {
        throw new Error(`Flickr API ${COLLECTIONS_METHOD} returned no collections data`);
    }

    if (!Array.isArray(data.collections.collection)) {
        throw new Error(
            `Flickr API ${COLLECTIONS_METHOD} returned invalid collections data; expected collections.collection to be an array`
        );
    }

    const collections = data.collections.collection;
    writeCache("collections", collections);
    return collections;
}

module.exports = { createFlickrClient, getCachedCollections };
