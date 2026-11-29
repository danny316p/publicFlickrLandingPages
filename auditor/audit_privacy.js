const fs = require("fs");
const path = require("path");
const crypto = require("crypto");
const { summarizePhotos, toCsv, visibilityLabel } = require("./privacy-report");

const DEFAULT_COLLECTION_NAME = "BrickFair VA 2025";
const CACHE_DIR = path.join(__dirname, ".cache_privacy");
const CACHE_TTL_MS = 24 * 60 * 60 * 1000;
const PER_PHOTO_DELAY_MS = 200;
const COLLECTION_DELAY_MS = 3000;
const MAX_ATTEMPTS = 5;
let config;
let oauth;
let token;

function parseArgs(args) {
    let collectionName = DEFAULT_COLLECTION_NAME;
    let refresh = false;

    for (let index = 0; index < args.length; index++) {
        const arg = args[index];
        if (arg === "--help" || arg === "-h") {
            return { help: true };
        }
        if (arg === "--refresh") {
            refresh = true;
            continue;
        }
        if (arg === "--collection") {
            collectionName = args[++index];
            if (!collectionName || collectionName.startsWith("--")) {
                throw new Error("--collection requires a collection name");
            }
            continue;
        }
        throw new Error(`Unknown argument: ${arg}`);
    }

    return { collectionName, refresh, help: false };
}

function printHelp() {
    console.log("Usage: node auditor/audit_privacy.js [--collection NAME] [--refresh]");
    console.log(`Defaults to the "${DEFAULT_COLLECTION_NAME}" collection.`);
    console.log("--refresh ignores cached Flickr data and fetches it again.");
}

function validateConfig() {
    const required = ["API_KEY", "API_SECRET", "USER_ID", "OAUTH_TOKEN", "OAUTH_TOKEN_SECRET"];
    const missing = required.filter(key => {
        const value = config[key];
        return typeof value !== "string" || !value.trim() || value.startsWith("YOUR_");
    });
    if (missing.length) {
        throw new Error(`Configure these values in secrets/config.js: ${missing.join(", ")}`);
    }
}

function loadConfig() {
    const configPath = path.join(__dirname, "..", "secrets", "config.js");
    if (!fs.existsSync(configPath)) {
        throw new Error("Missing secrets/config.js; copy secrets/config.example.js and add your Flickr credentials");
    }
    config = require(configPath);
    validateConfig();
    const OAuth = require("oauth-1.0a");
    oauth = OAuth({
        consumer: { key: config.API_KEY, secret: config.API_SECRET },
        signature_method: "HMAC-SHA1",
        hash_function(base, key) {
            return crypto.createHmac("sha1", key).update(base).digest("base64");
        }
    });
    token = { key: config.OAUTH_TOKEN, secret: config.OAUTH_TOKEN_SECRET };
}

function sleep(ms) {
    return new Promise(resolve => setTimeout(resolve, ms));
}

function cachePath(key) {
    return path.join(CACHE_DIR, `${key}.json`);
}

function readCache(key, refresh) {
    if (refresh) return null;

    const file = cachePath(key);
    if (!fs.existsSync(file)) return null;

    try {
        const entry = JSON.parse(fs.readFileSync(file, "utf8"));
        if (Date.now() - entry.cachedAt < CACHE_TTL_MS) return entry.value;
    } catch (error) {
        console.warn(`Ignoring invalid cache file ${file}: ${error.message}`);
    }
    return null;
}

function writeCache(key, value) {
    fs.mkdirSync(CACHE_DIR, { recursive: true });
    fs.writeFileSync(cachePath(key), JSON.stringify({ cachedAt: Date.now(), value }, null, 2));
}

async function safeFetch(url, makeOptions) {
    for (let attempt = 1; attempt <= MAX_ATTEMPTS; attempt++) {
        try {
            const response = await fetch(url, makeOptions());
            if (response.status === 429 || response.status >= 500) {
                if (attempt === MAX_ATTEMPTS) {
                    throw new Error(`Flickr returned HTTP ${response.status} after ${attempt} attempts`);
                }
                const retryAfter = Number(response.headers.get("retry-after"));
                const delay = Number.isFinite(retryAfter) && retryAfter > 0
                    ? Math.min(60_000, retryAfter * 1000)
                    : Math.min(60_000, 2_000 * attempt);
                console.warn(`Flickr returned HTTP ${response.status}; retrying in ${delay}ms`);
                await sleep(delay);
                continue;
            }
            if (!response.ok) {
                throw new Error(`Flickr returned HTTP ${response.status} ${response.statusText}`);
            }
            return response;
        } catch (error) {
            if (attempt === MAX_ATTEMPTS || /^Flickr returned HTTP \d/.test(error.message)) {
                throw error;
            }
            const delay = Math.min(30_000, 1_000 * attempt);
            console.warn(`Flickr request failed (${error.message}); retrying in ${delay}ms`);
            await sleep(delay);
        }
    }
    throw new Error("Flickr request failed after all retry attempts");
}

async function flickrCall(method, params = {}) {
    const endpoint = "https://www.flickr.com/services/rest/";
    const request = {
        url: endpoint,
        method: "GET",
        data: { method, format: "json", nojsoncallback: "1", ...params }
    };
    const url = new URL(endpoint);
    Object.entries(request.data).forEach(([key, value]) => url.searchParams.set(key, value));

    const response = await safeFetch(url, () => ({
        headers: oauth.toHeader(oauth.authorize(request, token)),
        signal: AbortSignal.timeout(30_000)
    }));
    const data = await response.json();
    if (data.stat === "fail") {
        throw new Error(`Flickr API ${method} failed (${data.code}): ${data.message}`);
    }
    return data;
}

async function getCollections() {
    const data = await flickrCall("flickr.collections.getTree", { user_id: config.USER_ID });
    return data.collections?.collection || [];
}

async function getPhotosets() {
    const all = [];
    let pages = 1;
    for (let page = 1; page <= pages; page++) {
        const data = await flickrCall("flickr.photosets.getList", {
            user_id: config.USER_ID,
            page,
            per_page: 500
        });
        if (!data.photosets) throw new Error("Flickr returned no photoset data");
        pages = Number(data.photosets.pages) || 1;
        all.push(...(data.photosets.photoset || []));
    }
    return all;
}

async function getPhotoIds(setId, refresh) {
    const key = `ids_${setId}`;
    const cached = readCache(key, refresh);
    if (cached) return cached;

    const all = [];
    let pages = 1;
    for (let page = 1; page <= pages; page++) {
        const data = await flickrCall("flickr.photosets.getPhotos", {
            photoset_id: setId,
            page,
            per_page: 500
        });
        if (!data.photoset) throw new Error(`Flickr returned no photos for album ${setId}`);
        pages = Number(data.photoset.pages) || 1;
        all.push(...(data.photoset.photo || []).map(photo => photo.id));
    }
    writeCache(key, all);
    return all;
}

async function getVisibility(photoId, refresh) {
    const key = `vis_${photoId}`;
    const cached = readCache(key, refresh);
    if (cached) return cached;

    const data = await flickrCall("flickr.photos.getInfo", { photo_id: photoId });
    if (!data.photo?.visibility) {
        throw new Error(`Flickr returned no visibility data for photo ${photoId}`);
    }
    writeCache(key, data.photo.visibility);
    return data.photo.visibility;
}

function findCollection(collections, name) {
    for (const collection of collections) {
        if (collection.title === name) return collection;
        const nested = findCollection(collection.collection || [], name);
        if (nested) return nested;
    }
    return null;
}

function listCollectionAlbums(collection, collectionPath = collection.title) {
    const albums = (collection.set || []).map(set => ({ set, collectionPath }));
    for (const nested of collection.collection || []) {
        albums.push(...listCollectionAlbums(nested, `${collectionPath} / ${nested.title}`));
    }
    return albums;
}

async function auditCollection(collection, albumNames, options) {
    const detailRows = [];
    const summaryRows = [];

    for (const { set, collectionPath } of listCollectionAlbums(collection)) {
        const albumName = albumNames.get(set.id) || set.id;
        console.log(`Auditing ${albumName}`);
        const photoIds = await getPhotoIds(set.id, options.refresh);
        const photos = [];

        for (const [index, photoId] of photoIds.entries()) {
            const visibility = await getVisibility(photoId, options.refresh);
            const privacy = visibilityLabel(visibility);
            photos.push(privacy);
            detailRows.push([
                collectionPath,
                albumName,
                photoId,
                `https://www.flickr.com/photos/${config.USER_ID}/${photoId}`,
                privacy
            ]);

            if ((index + 1) % 25 === 0) {
                console.log(`  Checked ${index + 1}/${photoIds.length} photos`);
            }
            await sleep(PER_PHOTO_DELAY_MS);
        }

        const counts = summarizePhotos(photos);
        summaryRows.push([
            collectionPath,
            albumName,
            counts.total,
            counts.public,
            counts.friends,
            counts.family,
            counts.friends_family,
            counts.private,
            counts.mixed
        ]);
        await sleep(COLLECTION_DELAY_MS);
    }

    return { detailRows, summaryRows };
}

async function main(args) {
    const options = parseArgs(args);
    if (options.help) {
        printHelp();
        return;
    }
    loadConfig();
    fs.mkdirSync(CACHE_DIR, { recursive: true });

    const [collections, photosets] = await Promise.all([getCollections(), getPhotosets()]);
    const collection = findCollection(collections, options.collectionName);
    if (!collection) {
        throw new Error(`Collection not found: ${options.collectionName}`);
    }

    const albumNames = new Map(photosets.map(photoset => [
        photoset.id,
        photoset.title?._content || photoset.id
    ]));
    console.log(`Auditing collection: ${collection.title}`);
    const { detailRows, summaryRows } = await auditCollection(collection, albumNames, options);

    const outputDir = __dirname;
    fs.writeFileSync(
        path.join(outputDir, "privacy_report.csv"),
        toCsv([["collection", "album", "photo_id", "photo_url", "privacy"], ...detailRows])
    );
    fs.writeFileSync(
        path.join(outputDir, "album_summary.csv"),
        toCsv([["collection", "album", "total", "public", "friends", "family", "friends_family", "private", "mixed"], ...summaryRows])
    );
    console.log(`Reports written to ${outputDir}`);
}

if (require.main === module) {
    main(process.argv.slice(2)).catch(error => {
        console.error(`Privacy audit failed: ${error.message}`);
        process.exitCode = 1;
    });
}
