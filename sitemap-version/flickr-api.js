const FLICKR_REST_URL = "https://www.flickr.com/services/rest/";

function errorText(error) {
    return error instanceof Error ? error.message : String(error);
}

function flickrErrorDetails(data) {
    const details = [];
    if (data && data.code !== undefined) details.push(`code ${data.code}`);
    if (data && data.message) details.push(data.message);
    return details.length ? ` (${details.join(": ")})` : "";
}

function createFlickrClient({ apiKey, privateMode, fetchImpl, signRequest }) {
    return async function flickrCall(method, params = {}) {
        const requestParams = Object.fromEntries(
            Object.entries({
                method,
                api_key: apiKey,
                format: "json",
                nojsoncallback: "1",
                ...params
            }).map(([key, value]) => [key, String(value)])
        );
        const requestUrl = new URL(FLICKR_REST_URL);
        Object.entries(requestParams).forEach(([key, value]) => {
            requestUrl.searchParams.set(key, value);
        });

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

        let response;
        try {
            response = await fetchImpl(requestUrl, { headers });
        } catch (error) {
            throw new Error(`Flickr API ${method} network error: ${errorText(error)}`);
        }

        let body;
        try {
            body = await response.text();
        } catch (error) {
            throw new Error(`Flickr API ${method} response read failed: ${errorText(error)}`);
        }

        let data;
        try {
            data = JSON.parse(body);
        } catch {
            const status = response.ok
                ? ""
                : ` (${response.status}${response.statusText ? ` ${response.statusText}` : ""})`;
            throw new Error(`Flickr API ${method} returned a non-JSON response${status}`);
        }

        if (!response.ok) {
            const status = `${response.status}${response.statusText ? ` ${response.statusText}` : ""}`;
            throw new Error(
                `Flickr API ${method} HTTP error ${status}${flickrErrorDetails(data)}`
            );
        }

        if (!data || typeof data !== "object" || Array.isArray(data)) {
            throw new Error(`Flickr API ${method} returned an unexpected response body`);
        }

        if (data.stat === "fail") {
            throw new Error(
                `Flickr API ${method} failed${flickrErrorDetails(data) || " without error details"}`
            );
        }

        if (data.stat !== "ok") {
            const status = data.stat === undefined ? "missing" : JSON.stringify(data.stat);
            throw new Error(
                `Flickr API ${method} returned unexpected status ${status}${flickrErrorDetails(data)}`
            );
        }

        return data;
    };
}

async function getCachedCollections({ readCache, writeCache, flickrCall, userId }) {
    const cached = readCache("collections");
    if (cached) return cached;

    const data = await flickrCall("flickr.collections.getTree", { user_id: userId });
    if (!data.collections) {
        throw new Error("Flickr API flickr.collections.getTree returned no collections data");
    }

    if (!Array.isArray(data.collections.collection)) {
        throw new Error(
            "Flickr API flickr.collections.getTree returned invalid collections data; expected collections.collection to be an array"
        );
    }

    const collections = data.collections.collection;
    writeCache("collections", collections);
    return collections;
}

module.exports = { createFlickrClient, getCachedCollections };
