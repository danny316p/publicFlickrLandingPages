const crypto = require("crypto");

const API_URL = "https://www.flickr.com/services/rest/";

function encodeOAuthValue(value) {
    return encodeURIComponent(String(value)).replace(/[!'()*]/g, character =>
        `%${character.charCodeAt(0).toString(16).toUpperCase()}`
    );
}

function createAuthorizationHeader(url, config) {
    const oauthParameters = {
        oauth_consumer_key: config.API_KEY,
        oauth_nonce: crypto.randomBytes(16).toString("hex"),
        oauth_signature_method: "HMAC-SHA1",
        oauth_timestamp: Math.floor(Date.now() / 1000),
        oauth_token: config.OAUTH_TOKEN,
        oauth_version: "1.0"
    };
    const parameters = [
        ...url.searchParams.entries(),
        ...Object.entries(oauthParameters)
    ].map(([key, value]) => [encodeOAuthValue(key), encodeOAuthValue(value)]);
    parameters.sort(([keyA, valueA], [keyB, valueB]) =>
        (keyA < keyB ? -1 : keyA > keyB ? 1 : 0) ||
        (valueA < valueB ? -1 : valueA > valueB ? 1 : 0)
    );

    const normalizedParameters = parameters
        .map(([key, value]) => `${key}=${value}`)
        .join("&");
    const signatureBase = [
        "GET",
        encodeOAuthValue(API_URL),
        encodeOAuthValue(normalizedParameters)
    ].join("&");
    const signingKey = `${encodeOAuthValue(config.API_SECRET)}&${encodeOAuthValue(config.OAUTH_TOKEN_SECRET)}`;
    oauthParameters.oauth_signature = crypto
        .createHmac("sha1", signingKey)
        .update(signatureBase)
        .digest("base64");

    const authorization = Object.entries(oauthParameters)
        .map(([key, value]) => `${encodeOAuthValue(key)}="${encodeOAuthValue(value)}"`)
        .join(", ");
    return `OAuth ${authorization}`;
}

function validateConfig(config) {
    const required = ["API_KEY", "API_SECRET", "USER_ID", "OAUTH_TOKEN", "OAUTH_TOKEN_SECRET"];
    const missing = required.filter(key =>
        typeof config[key] !== "string" || !config[key].trim() || config[key].startsWith("YOUR_")
    );
    if (missing.length) {
        throw new Error(`Configure these values in secrets/config.js: ${missing.join(", ")}`);
    }
}

async function debugPrivateCollections(config, fetchImpl = global.fetch || require("node-fetch")) {
    validateConfig(config);

    const url = new URL(API_URL);
    const requestParameters = {
        method: "flickr.collections.getTree",
        api_key: config.API_KEY,
        user_id: config.USER_ID,
        privacy_filter: "5",
        format: "json",
        nojsoncallback: "1"
    };
    Object.entries(requestParameters).forEach(([key, value]) => url.searchParams.set(key, value));

    let response;
    try {
        response = await fetchImpl(url, {
            method: "GET",
            headers: { Authorization: createAuthorizationHeader(url, config) }
        });
    } catch (error) {
        throw new Error("Flickr request failed before a response was received");
    }

    const statusText = response.statusText ? ` ${response.statusText}` : "";
    console.log(`HTTP status: ${response.status}${statusText}`);

    let data;
    try {
        data = JSON.parse(await response.text());
    } catch (error) {
        console.log("Flickr status: unavailable (response was not valid JSON)");
        throw new Error("Flickr returned an invalid JSON response");
    }

    console.log(`Flickr status: ${data.stat || "unavailable"}`);
    console.log(JSON.stringify(data, null, 2));

    if (!response.ok) {
        throw new Error(`Flickr HTTP request failed with status ${response.status}`);
    }
    if (data.stat === "fail") {
        throw new Error("Flickr API returned stat=fail");
    }
}

function loadConfig() {
    let config;
    try {
        config = require("../secrets/config.js");
    } catch (error) {
        throw new Error("Unable to load secrets/config.js; ensure the file exists and is valid");
    }

    return {
        API_KEY: config.API_KEY,
        API_SECRET: config.API_SECRET,
        USER_ID: config.USER_ID,
        OAUTH_TOKEN: config.OAUTH_TOKEN,
        OAUTH_TOKEN_SECRET: config.OAUTH_TOKEN_SECRET
    };
}

if (require.main === module) {
    try {
        debugPrivateCollections(loadConfig()).catch(error => {
            console.error(`Private collections debug failed: ${error.message}`);
            process.exitCode = 1;
        });
    } catch (error) {
        console.error(`Private collections debug failed: ${error.message}`);
        process.exitCode = 1;
    }
}

module.exports = { debugPrivateCollections };
