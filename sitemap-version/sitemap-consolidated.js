const fs = require("fs");
const path = require("path");
const fetch = require("node-fetch");
const OAuth = require("oauth-1.0a");
const crypto = require("crypto");

// ---------- CONFIG ----------
var config_consts = require("../secrets/config.js");
const API_KEY = config_consts.API_KEY;
const API_SECRET = config_consts.API_SECRET;
const USER_ID = config_consts.USER_ID;
const OAUTH_TOKEN = config_consts.OAUTH_TOKEN;
const OAUTH_TOKEN_SECRET = config_consts.OAUTH_TOKEN_SECRET;
const COLLECTION_ID = config_consts.COLLECTION_ID;
const HAS_COLLECTION_ID = COLLECTION_ID !== undefined
    && COLLECTION_ID !== null
    && String(COLLECTION_ID).trim() !== "";

// Presets come from ../secrets/sitemap-presets.js
const PRESETS = require("../secrets/sitemap-presets.js");
const { renderHeaderExtras } = require("./sitemap-header.js");
const SITEMAP_HEADER = config_consts.sitemapHeader;
const DEFAULT_PRESET = {
    name: "all",
    q: "",
    minPhotos: 0,
    hasVideos: false,
    hideControls: false
};

// Determine mode from filename or environment
const mode = process.env.FLICKR_MODE ||
             (process.argv.includes("--private") ? "private" : "public");
const suffix = mode;
const FAST_MODE = process.argv.includes("--fast");

// ---------- SEPARATE CACHE DIRS PER MODE ----------
const BASE_CACHE_DIR = path.join(__dirname, ".cache");

const safeUserId = USER_ID.replace(/[^a-zA-Z0-9]/g, '_');
const CACHE_DIR = path.join(BASE_CACHE_DIR, mode, safeUserId);
const CACHE_TTL = 1000 * 60 * 60 * 24 * 7;
const FORCE_REFRESH = process.argv.includes("--refresh");
const SHOW_UNPROCESSED_VIDEOS = process.argv.includes("--show-unprocessed-videos");

if (!fs.existsSync(CACHE_DIR)) fs.mkdirSync(CACHE_DIR, { recursive: true });

// ---------- CACHE ----------
function cachePath(key) {
    return path.join(CACHE_DIR, key + ".json");
}

function readCache(key) {
    const f = cachePath(key);
    if (!fs.existsSync(f)) return null;
    if (!FORCE_REFRESH) {
        const age = Date.now() - fs.statSync(f).mtimeMs;
        if (age < CACHE_TTL) return JSON.parse(fs.readFileSync(f));
    }
    return null;
}

function writeCache(key, data) {
    fs.writeFileSync(cachePath(key), JSON.stringify(data, null, 2));
}

// ---------- OAUTH (for private mode) ----------
let oauth = null;
let token = null;

function setupOAuth() {
    if (!oauth && mode === "private") {
        oauth = OAuth({
            consumer: { key: API_KEY, secret: API_SECRET },
            signature_method: "HMAC-SHA1",
            hash_function(base, key) {
                return crypto.createHmac("sha1", key).update(base).digest("base64");
            }
        });
        token = { key: OAUTH_TOKEN, secret: OAUTH_TOKEN_SECRET };
    }
}

// ---------- API ----------
async function flickrCall(method, params = {}) {
    const url = "https://www.flickr.com/services/rest/";
    const full = new URL(url);
    full.searchParams.set("method", method);
    full.searchParams.set("api_key", API_KEY);
    full.searchParams.set("format", "json");
    full.searchParams.set("nojsoncallback", "1");

    Object.entries(params).forEach(([k, v]) => full.searchParams.set(k, v));

    let headers = {};

    if (mode === "private") {
        setupOAuth();
        const req = {
            url,
            method: "GET",
            data: {
                method,
                format: "json",
                nojsoncallback: "1",
                ...params
            }
        };
        const authHeaders = oauth.toHeader(oauth.authorize(req, token));
        headers = authHeaders;
    }

    return (await fetch(full, { headers })).json();
}

// ---------- FETCH ----------
async function getCollections() {
    const c = readCache("collections");
    if (c) return c;
    const d = await flickrCall("flickr.collections.getTree", { user_id: USER_ID });
    const result = d.collections ? d.collections.collection : [];
    writeCache("collections", result);
    return result;
}

async function getPhotosets() {
    const c = readCache("photosets");
    if (c) return c;
    let page = 1, pages = 1, all = [];
    while (page <= pages) {
        const d = await flickrCall("flickr.photosets.getList", { user_id: USER_ID, page, per_page: 500 });
        if (d.photosets) {
            pages = d.photosets.pages || 1;
            all.push(...(d.photosets.photoset || []));
        } else {
            break;
        }
        page++;
    }
    writeCache("photosets", all);
    return all;
}

async function getPhotosetMediaIds(photosetId) {
    const cacheKey = `photoset_${photosetId}_media_ids`;
    const cached = readCache(cacheKey);
    if (cached) return cached;

    async function fetchMediaIds(media) {
        let page = 1, pages = 1;
        const ids = [];
        while (page <= pages) {
            const d = await flickrCall("flickr.photosets.getPhotos", {
                photoset_id: photosetId,
                media,
                page,
                per_page: 500
            });
            if (!d.photoset) {
                throw new Error(`Failed to fetch ${media} for photoset ${photosetId}`);
            }
            pages = d.photoset.pages || 1;
            (d.photoset.photo || []).forEach(item => ids.push(item.id));
            page++;
        }
        return ids;
    }

    const [photoIds, videoIds] = await Promise.all([
        fetchMediaIds("photos"),
        fetchMediaIds("videos")
    ]);

    const mediaIds = { photoIds, videoIds };
    writeCache(cacheKey, mediaIds);
    return mediaIds;
}

async function addPhotosetMediaIds(photosets) {
    for (const photoset of photosets) {
        Object.assign(photoset, await getPhotosetMediaIds(photoset.id));
    }
    return photosets;
}

async function getUserInfo() {
    const c = readCache("user_info");
    if (c) return c;
    const d = await flickrCall("flickr.people.getInfo", { user_id: USER_ID });
    if (!d.person) {
        throw new Error("Failed to get user info");
    }
    const p = d.person;
    const user = {
        username: p.username._content,
        realname: p.realname._content,
        nsid: p.nsid,
        pathAlias: p.path_alias,
        iconfarm: p.iconfarm,
        iconserver: p.iconserver
    };
    writeCache("user_info", user);
    return user;
}

async function getTotalPhotoCount() {
    const c = readCache("total_photos");
    if (c) return c;
    const d = await flickrCall("flickr.people.getPhotos", { user_id: USER_ID, per_page: 1 });
    const total = parseInt(d.photos?.total || 0);
    writeCache("total_photos", total);
    return total;
}

// ---------- HELPERS ----------
const realId = id => id.split("-").pop();
const baseUser = u => u.pathAlias || u.nsid;
const albumUrl = id => `https://www.flickr.com/photos/${USER_ID}/albums/${id}`;
const collectionUrl = (id, u) => `https://www.flickr.com/photos/${baseUser(u)}/collections/${realId(id)}`;
const collectionsUrl = (u) => `https://www.flickr.com/photos/${baseUser(u)}/collections`;
const albumsUrl = (u) => `https://www.flickr.com/photos/${baseUser(u)}/albums`;
const photosUrl = (u) => `https://www.flickr.com/photos/${baseUser(u)}`;
const countLabel = (count, singular) =>
    `${count.toLocaleString()} ${count === 1 ? singular : `${singular}s`}`;
const linkedCountLabel = (count, singular, url) =>
    `${count.toLocaleString()} <a href="${url}" target="_blank" rel="noopener noreferrer">${count === 1 ? singular : `${singular}s`}</a>`;

function avatarUrl(user) {
    if (!user.iconserver || parseInt(user.iconserver) === 0)
        return "https://www.flickr.com/images/buddyicon.gif";
    return `https://farm${user.iconfarm}.staticflickr.com/${user.iconserver}/buddyicons/${user.nsid}.jpg`;
}

const thumbUrl = ps =>
    ps.primary && ps.secret && ps.server && ps.farm
        ? `https://farm${ps.farm}.staticflickr.com/${ps.server}/${ps.primary}_${ps.secret}_q.jpg`
        : null;

// ---------- MAP ----------
function buildMap(list) {
    const m = {};
    list.forEach(ps => {
        m[ps.id] = {
            title: ps.title._content,
            photos: +ps.count_photos,
            videos: +ps.count_videos,
            photoIds: ps.photoIds || [],
            videoIds: ps.videoIds || [],
            primary: ps.primary,
            farm: ps.farm,
            server: ps.server,
            secret: ps.secret
        };
    });
    return m;
}

// ---------- ENRICH ----------
function enrich(col, map) {
    col.id = realId(col.id);

    if (col.set) {
        col.set = col.set.map(s => {
            const m = map[s.id];
            if (!m) return null;
            return {
                id: s.id,
                title: m.title,
                photos: m.photos,
                videos: m.videos,
                photoIds: m.photoIds,
                videoIds: m.videoIds,
                unprocessedVideos: FAST_MODE ? 0 : Math.max(0, m.videos - m.videoIds.length),
                url: albumUrl(s.id),
                thumb: thumbUrl(m)
            };
        }).filter(Boolean);
    }

    if (col.collection) {
        col.collection = col.collection.map(c => enrich(c, map)).filter(Boolean);
    }

    return col;
}

// ---------- PRUNE (for private mode) ----------
function prune(col) {
    if (col.collection) {
        col.collection = col.collection.map(prune).filter(Boolean);
    }
    const hasAlbums = col.set && col.set.length;
    const hasChildren = col.collection && col.collection.length;
    return (hasAlbums || hasChildren) ? col : null;
}

// ---------- STATS ----------
function stats(col) {
    let s = { collections: 0, albums: 0, photos: 0, videos: 0 };
    const photoIds = new Set();
    const videoIds = new Set();
    let unprocessedVideos = 0;

    if (col.set) {
        col.set.forEach(x => {
            s.albums++;
            if (FAST_MODE) {
                s.photos += x.photos;
                s.videos += x.videos;
            } else {
                x.photoIds.forEach(id => photoIds.add(id));
                x.videoIds.forEach(id => videoIds.add(id));
            }
            unprocessedVideos += x.unprocessedVideos;
        });
    }

    if (col.collection) {
        col.collection.forEach(c => {
            s.collections++;
            const sub = stats(c);
            s.collections += sub.collections;
            s.albums += sub.albums;
            if (FAST_MODE) {
                s.photos += sub.photos;
                s.videos += sub.videos;
            } else {
                sub.photoIds.forEach(id => photoIds.add(id));
                sub.videoIds.forEach(id => videoIds.add(id));
            }
            unprocessedVideos += sub.unprocessedVideos;
        });
    }

    if (!FAST_MODE) {
        s.photos = photoIds.size;
        s.videos = videoIds.size + unprocessedVideos;
    }
    s.photoIds = photoIds;
    s.videoIds = videoIds;
    s.unprocessedVideos = unprocessedVideos;
    col._stats = s;
    return s;
}

function countCols(cols) {
    let n = 0;
    (function walk(a) {
        a.forEach(c => {
            n++;
            if (c.collection) walk(c.collection);
        });
    })(cols);
    return n;
}

function findCollection(collections, id) {
    for (const collection of collections) {
        if (realId(String(collection.id)) === id) return collection;
        const match = findCollection(collection.collection || [], id);
        if (match) return match;
    }
    return null;
}

// ---------- COMPUTE FILTERED STATS (server-side, for meta tags) ----------
function computeFilteredStats(collections, preset) {
    const q = (preset.q || "").toLowerCase();
    const min = preset.minPhotos || 0;
    const vid = !!preset.hasVideos;

    let albums = 0, photos = 0, videos = 0, firstThumb = null;
    const photoIds = new Set();
    const videoIds = new Set();
    let unprocessedVideos = 0;

    function walk(list) {
        list.forEach(col => {
            (col.set || []).forEach(s => {
                const matches = (!q || s.title.toLowerCase().includes(q))
                             && (s.photos >= min)
                             && (!vid || s.videos > 0);
                if (matches) {
                    albums++;
                    if (FAST_MODE) {
                        photos += s.photos;
                        videos += s.videos;
                    } else {
                        s.photoIds.forEach(id => photoIds.add(id));
                        s.videoIds.forEach(id => videoIds.add(id));
                    }
                    unprocessedVideos += s.unprocessedVideos;
                    if (!firstThumb && s.thumb) firstThumb = s.thumb;
                }
            });
            if (col.collection) walk(col.collection);
        });
    }
    walk(collections);

    return {
        albums,
        photos: FAST_MODE ? photos : photoIds.size,
        videos: FAST_MODE ? videos : videoIds.size + unprocessedVideos,
        firstThumb
    };
}

// ---------- BUILD HUMAN-READABLE FILTER LABEL ----------
function filterLabel(preset) {
    if (preset.label) return preset.label;

    const parts = [];
    if (preset.q) parts.push(`search: "${preset.q}"`);
    if (preset.minPhotos > 0) parts.push(`min photos: ${preset.minPhotos}`);
    if (preset.hasVideos) parts.push(`has videos`);
    return parts.join(", ");
}

// ---------- HTML ----------
function buildHTML(collections, user, totals, photosets, preset) {
    const name = user.realname || user.username;
    const avatar = avatarUrl(user);

    // Find albums not in any collection
    function getOrphanAlbums(collections, photosets) {
        // Get all album IDs that are in collections
        const inCollections = new Set();
        function collectAlbumIds(col) {
            if (col.set) {
                col.set.forEach(s => inCollections.add(s.id));
            }
            if (col.collection) {
                col.collection.forEach(c => collectAlbumIds(c));
            }
        }
        collections.forEach(c => collectAlbumIds(c));

        // Find photosets not in any collection
        return photosets.filter(ps => !inCollections.has(ps.id));
    }

    // Get orphan albums and add them as a special collection
    const orphanAlbums = getOrphanAlbums(collections, photosets);
    const allCollections = [...collections];
    if (orphanAlbums.length > 0) {
        const uncategorizedCol = {
            id: 'uncategorized',
            title: '📁 Uncategorized Albums',
            set: orphanAlbums.map(ps => ({
                id: ps.id,
                title: ps.title._content,
                photos: +ps.count_photos,
                videos: +ps.count_videos,
                photoIds: ps.photoIds || [],
                videoIds: ps.videoIds || [],
                unprocessedVideos: FAST_MODE ? 0 : Math.max(0, +ps.count_videos - (ps.videoIds || []).length),
                url: albumUrl(ps.id),
                thumb: thumbUrl({
                    primary: ps.primary,
                    farm: ps.farm,
                    server: ps.server,
                    secret: ps.secret
                })
            })),
            _stats: {
                collections: 0,
                albums: orphanAlbums.length,
                photos: FAST_MODE
                    ? orphanAlbums.reduce((sum, ps) => sum + +ps.count_photos, 0)
                    : orphanAlbums.reduce((ids, ps) => {
                        (ps.photoIds || []).forEach(id => ids.add(id));
                        return ids;
                    }, new Set()).size,
                videos: FAST_MODE
                    ? orphanAlbums.reduce((sum, ps) => sum + +ps.count_videos, 0)
                    : orphanAlbums.reduce((ids, ps) => {
                        (ps.videoIds || []).forEach(id => ids.add(id));
                        return ids;
                    }, new Set()).size + orphanAlbums.reduce((sum, ps) => sum +
                        Math.max(0, +ps.count_videos - (ps.videoIds || []).length), 0),
                videoIds: new Set(orphanAlbums.reduce((ids, ps) =>
                    ids.concat(ps.videoIds || []), [])),
                unprocessedVideos: FAST_MODE ? 0 : orphanAlbums.reduce((sum, ps) => sum +
                    Math.max(0, +ps.count_videos - (ps.videoIds || []).length), 0)
            },
            collection: []
        };
        allCollections.push(uncategorizedCol);
    }

    // ---------- Build meta tags from preset (server-side) ----------
    const filtered = computeFilteredStats(allCollections, preset);
    const hasFilters = preset.q || preset.minPhotos > 0 || preset.hasVideos;

    let pageTitle, pageDesc, previewImage;
    if (hasFilters) {
        const label = filterLabel(preset);
        pageTitle = `${name}'s Flickr Sitemap – ${label}`;
        pageDesc = `Showing ${countLabel(filtered.albums, "album")} (${countLabel(filtered.photos, "photo")}) – ${label}`;
        previewImage = filtered.firstThumb || avatar;
    } else {
        pageTitle = `${name} – Flickr Sitemap`;
        pageDesc = `Browse ${countLabel(totals.collections, "collection")}, ${countLabel(totals.albums, "album")}, and ${countLabel(totals.photos, "photo")} from ${name}'s Flickr account`;
        previewImage = avatar;
    }

    // HTML-escape helper for meta attribute values
    function esc(s) {
        return String(s)
            .replace(/&/g, "&amp;")
            .replace(/</g, "&lt;")
            .replace(/>/g, "&gt;")
            .replace(/"/g, "&quot;")
            .replace(/'/g, "&#39;");
    }

    // Serialize preset for the runtime init script
    const presetJSON = JSON.stringify({
        q: preset.q || "",
        minPhotos: preset.minPhotos || 0,
        hasVideos: !!preset.hasVideos,
        hideControls: !!preset.hideControls
    }).replace(/</g, "\\u003c");

    function render(col, depth = 0) {
        // Add level class for styling
        const levelClass = `collection-level-${Math.min(depth, 3)}`;
        const isUncategorized = col.id === 'uncategorized';
        const collectionVideoCount = FAST_MODE ? col._stats.videos : col._stats.videoIds.size;
        const collectionUnprocessedVideoCount = col._stats.unprocessedVideos;

        return `
            <div class="collection ${levelClass}">
                <div class="collection-header" onclick="toggle(this)">
                    <span>
                        <a href="${isUncategorized ? '#' : collectionUrl(col.id, user)}" target="${isUncategorized ? '' : '_blank'}">${col.title}</a>
                        <div class="meta">
                            ${col._stats.collections ? `${countLabel(col._stats.collections, "collection")} •` : ""}
                            ${col._stats.albums ? ` ${countLabel(col._stats.albums, "album")} ` : ""}
                            ${col._stats.photos ? `• ${countLabel(col._stats.photos, "photo")} ` : ""}
                            ${collectionVideoCount ? `• ${countLabel(collectionVideoCount, "video")}` : ""}
                            ${SHOW_UNPROCESSED_VIDEOS && collectionUnprocessedVideoCount ? ` • ${countLabel(collectionUnprocessedVideoCount, "unprocessed video")}` : ""}
                        </div>
                    </span>
                    <span class="toggle">[+]</span>
                </div>

                <div class="children">
                    <div class="albums">
                        ${(col.set || []).map(s => `
                            <a class="album-card" href="${s.url}" target="_blank" data-title="${s.title.toLowerCase()}" data-photos="${s.photos}" data-videos="${s.videos}">
                                ${s.thumb ? `<img src="${s.thumb}" loading="lazy" onerror="this.style.display='none'">` : ""}
                                <div class="album-info">
                                    <div class="album-title">${s.title}</div>
                                    <div class="meta">
                                        ${s.photos ? `${countLabel(s.photos, "photo")} ` : ""} ${(FAST_MODE ? s.videos : s.videoIds.length) ? `• ${countLabel(FAST_MODE ? s.videos : s.videoIds.length, "video")}` : ""}${SHOW_UNPROCESSED_VIDEOS && s.unprocessedVideos ? ` • ${countLabel(s.unprocessedVideos, "unprocessed video")}` : ""}
                                    </div>
                                </div>
                            </a>
                        `).join("")}
                    </div>
                    ${(col.collection || []).map(c => render(c, depth + 1)).join("")}
                </div>
            </div>`;
    }

    return `<!DOCTYPE html>
        <html>
        <head>
            <meta name="viewport" content="width=device-width,initial-scale=1">
            <title>${esc(pageTitle)}</title>
            <meta name="description" content="${esc(pageDesc)}">

            <!-- Open Graph (Facebook, LinkedIn, Slack, Discord, iMessage, etc.) -->
            <meta property="og:title" content="${esc(pageTitle)}">
            <meta property="og:description" content="${esc(pageDesc)}">
            <meta property="og:type" content="website">
            <meta property="og:image" content="${esc(previewImage)}">
            <meta property="og:image:width" content="200">
            <meta property="og:image:height" content="200">

            <!-- Twitter Card -->
            <meta name="twitter:card" content="summary">
            <meta name="twitter:title" content="${esc(pageTitle)}">
            <meta name="twitter:description" content="${esc(pageDesc)}">
            <meta name="twitter:image" content="${esc(previewImage)}">

            <style>
                /* Light mode (default) */
                body {
                    font-family: Arial;
                    background: #f5f5f5;
                    margin: 0;
                    color: #333;
                    transition: background 0.3s, color 0.3s;
                }
                .header{
                    position:sticky;
                    top:0;
                    background:#fff;
                    padding:10px;
                    display:flex;
                    gap:10px;
                    align-items:center;
                    border-bottom:1px solid #ddd;
                    z-index:1000;
                    transition: background 0.3s, border-color 0.3s;
                }
                .header img{width:48px; height:48px; border-radius:50%}
                .header-title {
                    flex: 1;
                    min-width: 0;
                }
                .header-extras {
                    display: flex;
                    flex-wrap: wrap;
                    justify-content: flex-end;
                    gap: 6px 12px;
                    max-width: 40%;
                    font-size: 0.9em;
                    text-align: right;
                }
                .header-about {
                    flex-basis: 100%;
                    margin: 0;
                    white-space: pre-line;
                }
                .header-links,
                .header-socials {
                    display: flex;
                    flex-wrap: wrap;
                    gap: 8px;
                }
                .header-socials .social-icon {
                    width: 1em;
                    height: 1em;
                    object-fit: contain;
                    vertical-align: -0.15em;
                }
                .header-extras a {
                    font-size: 1em;
                    font-weight: normal;
                }
                @media (max-width: 700px) {
                    .header {
                        flex-wrap: wrap;
                    }
                    .header-extras {
                        flex: 1 0 100%;
                        max-width: none;
                        justify-content: flex-start;
                        margin-left: 58px;
                        text-align: left;
                    }
                }
                .controls{
                    display:flex;
                    gap:10px;
                    flex-wrap:wrap;
                    padding:10px;
                    background:#fff;
                    margin:10px;
                    border-radius:8px;
                    align-items:center;
                    transition: background 0.3s, border-color 0.3s, opacity 0.3s, max-height 0.3s ease;
                    overflow: hidden;
                    max-height: 500px;
                    opacity: 1;
                }
                .controls.hidden-controls {
                    max-height: 0;
                    opacity: 0;
                    margin: 0 10px;
                    padding: 0 10px;
                    pointer-events: none;
                }
                .collection{margin:10px}
                .collection-header{
                    background:#fff;
                    padding:10px;
                    border-radius:8px;
                    cursor:pointer;
                    display:flex;
                    justify-content:space-between;
                    border-left: 4px solid transparent;
                    transition: border-color 0.2s, background 0.3s;
                }
                .children{
                    display:block;
                    margin-left:20px;
                    max-height: 0;
                    overflow: hidden;
                    opacity: 0;
                    transform: translateY(-8px);
                    transition: max-height 0.35s cubic-bezier(0.4, 0, 0.2, 1),
                                opacity 0.3s cubic-bezier(0.4, 0, 0.2, 1),
                                transform 0.3s cubic-bezier(0.4, 0, 0.2, 1);
                }
                .collection.open > .children {
                    max-height: 10000px;
                    opacity: 1;
                    transform: translateY(0);
                }

                /* Collection level indicators - color coded borders */
                .collection-level-0 > .collection-header {
                    border-left-color: #1a73e8;
                }
                .collection-level-1 > .collection-header {
                    border-left-color: #34a853;
                }
                .collection-level-2 > .collection-header {
                    border-left-color: #fbbc04;
                }
                .collection-level-3 > .collection-header {
                    border-left-color: #ea4335;
                }

                /* GRID */
                body.grid .albums{
                    display:grid;
                    grid-template-columns:repeat(auto-fill,minmax(180px,1fr));
                    gap:10px
                }

                /* LIST */
                body.list .albums{
                    display:flex;
                    flex-direction:column;
                    gap:6px
                }
                body.list .album-card{
                    display:flex;
                    align-items:center
                }
                body.list .album-card img{
                    width:80px;
                    height:80px;
                    object-fit:cover;
                    margin-right:10px
                }
                body.list .album-title,
                body.list .album-info .meta{
                    display:inline
                }

                /* CARD */
                .album-card{
                    background:#fff;
                    border-radius:8px;
                    overflow:hidden;
                    text-decoration:none;
                    color:black;
                    transition: transform 0.25s cubic-bezier(0.4, 0, 0.2, 1),
                                box-shadow 0.25s cubic-bezier(0.4, 0, 0.2, 1),
                                background 0.3s,
                                color 0.3s;
                    box-shadow: 0 2px 4px rgba(0,0,0,0.06);
                    border: 1px solid #e9ecef;
                    will-change: transform;
                }
                .album-card:hover {
                    transform: translateY(-4px);
                    box-shadow: 0 8px 20px rgba(0,0,0,0.12);
                    border-color: #d0d0d0;
                }
                .album-card img{
                    width:100%;
                    height:140px;
                    object-fit:cover;
                    background: #f0f0f0;
                    transition: transform 0.4s cubic-bezier(0.4, 0, 0.2, 1);
                }
                .album-card:hover img {
                    transform: scale(1.03);
                }
                .album-info{padding:8px}
                .album-title{font-weight:bold}
                .meta{font-size:.8em; color:#555; transition: color 0.3s;}
                .hidden{display:none!important}

                /* Toggle Switch */
                .toggle-switch {
                    position: relative;
                    display: inline-block;
                    width: 50px;
                    height: 28px;
                    flex-shrink: 0;
                }
                .toggle-switch input {
                    opacity: 0;
                    width: 0;
                    height: 0;
                }
                .toggle-slider {
                    position: absolute;
                    cursor: pointer;
                    top: 0;
                    left: 0;
                    right: 0;
                    bottom: 0;
                    background-color: #ccc;
                    transition: .3s;
                    border-radius: 28px;
                }
                .toggle-slider:before {
                    position: absolute;
                    content: "";
                    height: 20px;
                    width: 20px;
                    left: 4px;
                    bottom: 4px;
                    background-color: white;
                    transition: .3s;
                    border-radius: 50%;
                }
                input:checked + .toggle-slider {
                    background-color: #1a73e8;
                }
                input:focus + .toggle-slider {
                    box-shadow: 0 0 0 3px rgba(26,115,232,0.2);
                }
                input:checked + .toggle-slider:before {
                    transform: translateX(22px);
                }

                /* Boxed groups */
                .boxed-group {
                    display: flex;
                    align-items: center;
                    gap: 8px;
                    padding: 4px 10px;
                    border: 1px solid #ddd;
                    border-radius: 6px;
                    background: #f8f9fa;
                    transition: background 0.3s, border-color 0.3s;
                }
                .boxed-group .grid-icon,
                .boxed-group .list-icon {
                    font-size: 18px;
                    line-height: 1;
                    color: #888;
                    transition: color 0.3s;
                }
                .boxed-group .view-label {
                    font-weight: bold;
                    color: #333;
                    min-width: 36px;
                    transition: color 0.3s;
                }
                .boxed-group label {
                    display: flex;
                    align-items: center;
                    gap: 4px;
                    font-size: 14px;
                    color: #555;
                    transition: color 0.3s;
                    cursor: pointer;
                }
                .boxed-group input[type="text"],
                .boxed-group input[type="number"] {
                    border: 1px solid #ddd;
                    border-radius: 4px;
                    padding: 4px 8px;
                    font-size: 14px;
                    background: #fff;
                    color: #333;
                    transition: border-color 0.2s, background 0.3s, color 0.3s;
                }
                .boxed-group input[type="text"]:focus,
                .boxed-group input[type="number"]:focus {
                    border-color: #1a73e8;
                    outline: none;
                }
                .boxed-group button {
                    background: none;
                    border: none;
                    padding: 4px 8px;
                    cursor: pointer;
                    font-size: 14px;
                    color: #333;
                    border-radius: 4px;
                    transition: background 0.2s, color 0.3s;
                }
                .boxed-group button:hover {
                    background: #e9ecef;
                }

                /* Controls toggle button in controls bar */
                .controls-toggle {
                    margin-left: auto;
                    background: none;
                    border: 1px solid #ddd;
                    border-radius: 6px;
                    padding: 6px 10px;
                    cursor: pointer;
                    font-size: 16px;
                    transition: background 0.3s, border-color 0.3s;
                    flex-shrink: 0;
                }
                .controls-toggle:hover {
                    background: #f0f0f0;
                }

                /* Show controls button (visible when controls are hidden) */
                .show-controls-btn {
                    background: none;
                    border: 1px solid #ddd;
                    border-radius: 6px;
                    padding: 6px 10px;
                    cursor: pointer;
                    font-size: 16px;
                    transition: background 0.3s, border-color 0.3s;
                    flex-shrink: 0;
                }
                .show-controls-btn:hover {
                    background: #f0f0f0;
                }
                .show-controls-btn.hidden {
                    display: none;
                }

                /* Clear filters button - initially hidden */
                #clearFilters {
                    display: none;
                }
                #clearFilters.visible {
                    display: inline-block;
                }

                /* Keyboard shortcut hint */
                .shortcut-hint {
                    font-size: 11px;
                    color: #999;
                    margin-left: 4px;
                }

                /* Toast notification */
                .toast {
                    position: fixed;
                    bottom: 30px;
                    right: 30px;
                    background: #333;
                    color: white;
                    padding: 12px 24px;
                    border-radius: 8px;
                    z-index: 9999;
                    animation: slideIn 0.3s ease-out;
                    box-shadow: 0 4px 12px rgba(0,0,0,0.2);
                    font-size: 14px;
                }
                @keyframes slideIn {
                    from {
                        opacity: 0;
                        transform: translateY(20px);
                    }
                    to {
                        opacity: 1;
                        transform: translateY(0);
                    }
                }

                /* ---------- DARK MODE ---------- */
                @media (prefers-color-scheme: dark) {
                    body {
                        background: #1a1a1a;
                        color: #e0e0e0;
                    }

                    .header {
                        background: #2d2d2d;
                        border-bottom-color: #444;
                    }

                    .controls {
                        background: #2d2d2d;
                    }

                    .collection-header {
                        background: #2d2d2d;
                    }
                    .collection-header:hover {
                        background: #383838;
                    }

                    .album-card {
                        background: #2d2d2d;
                        color: #e0e0e0;
                        border-color: #444;
                    }
                    .album-card:hover {
                        border-color: #666;
                        box-shadow: 0 8px 20px rgba(0,0,0,0.4);
                    }
                    .album-card img {
                        background: #3d3d3d;
                    }

                    .meta {
                        color: #aaa;
                    }

                    .boxed-group {
                        background: #3d3d3d;
                        border-color: #555;
                    }
                    .boxed-group .view-label {
                        color: #e0e0e0;
                    }
                    .boxed-group label {
                        color: #aaa;
                    }
                    .boxed-group .grid-icon,
                    .boxed-group .list-icon {
                        color: #888;
                    }
                    .boxed-group input[type="text"],
                    .boxed-group input[type="number"] {
                        background: #3d3d3d;
                        border-color: #555;
                        color: #e0e0e0;
                    }
                    .boxed-group input[type="text"]:focus,
                    .boxed-group input[type="number"]:focus {
                        border-color: #4fc3f7;
                    }
                    .boxed-group button {
                        color: #e0e0e0;
                    }
                    .boxed-group button:hover {
                        background: #4d4d4d;
                    }

                    /* Controls toggle in dark mode */
                    .controls-toggle {
                        border-color: #555;
                        color: #e0e0e0;
                    }
                    .controls-toggle:hover {
                        background: #3d3d3d;
                    }

                    .show-controls-btn {
                        border-color: #555;
                        color: #e0e0e0;
                    }
                    .show-controls-btn:hover {
                        background: #3d3d3d;
                    }

                    /* Collection level indicators - dark mode colors */
                    .collection-level-0 > .collection-header {
                        border-left-color: #4fc3f7;
                    }
                    .collection-level-1 > .collection-header {
                        border-left-color: #81c784;
                    }
                    .collection-level-2 > .collection-header {
                        border-left-color: #ffd54f;
                    }
                    .collection-level-3 > .collection-header {
                        border-left-color: #ef5350;
                    }

                    /* Toggle switch in dark mode */
                    .toggle-slider {
                        background-color: #555;
                    }
                    input:checked + .toggle-slider {
                        background-color: #4fc3f7;
                    }

                    .collection-header a {
                        color: #4fc3f7;
                    }
                    .header a {
                        color: #4fc3f7;
                    }

                    .toast {
                        background: #444;
                        color: #e0e0e0;
                    }
                }
            </style>
        </head>

        <body class="grid">
            <div class="header">
                <a href="https://www.flickr.com/photos/${baseUser(user)}" target="_blank">
                    <img src="${avatar}" alt="avatar">
                </a>
                <div class="header-title">
                    <a href="https://www.flickr.com/photos/${baseUser(user)}" target="_blank">${name}</a>'s
                    <a href="https://www.flickr.com/">Flickr</a> sitemap
                    <div class="meta">
                        ${linkedCountLabel(totals.collections, "collection", collectionsUrl(user))} •
                        ${linkedCountLabel(totals.albums, "album", albumsUrl(user))} •
                        ${linkedCountLabel(totals.photos, "photo", photosUrl(user))}
                        <span class="shortcut-hint">| (Ctrl+F or / to search)</span>
                    </div>
                </div>
                ${renderHeaderExtras(SITEMAP_HEADER)}
                <button class="show-controls-btn hidden" onclick="toggleControls()" id="showControlsBtn" title="Show controls">🔍</button>
            </div>

            <div class="controls" id="controls">
                <!-- Filter inputs group -->
                <div class="boxed-group">
                    <input id="search" placeholder="Search">
                    <input id="minPhotos" type="number" placeholder="Min photos">
                    <label><input type="checkbox" id="hasVideos"> has video</label>
                </div>

                <!-- View toggle group -->
                <div class="boxed-group">
                    <span class="grid-icon">▦</span>
                    <label class="toggle-switch">
                        <input type="checkbox" id="viewToggle">
                        <span class="toggle-slider"></span>
                    </label>
                    <span class="list-icon">☰</span>
                    <span class="view-label" id="viewLabel">Grid</span>
                </div>

                <!-- Action buttons group -->
                <div class="boxed-group">
                    <button onclick="expandAll()">Expand all</button>
                    <button onclick="collapseAll()">Collapse all</button>
                    <button id="clearFilters" onclick="resetFilters()">✕ Clear</button>
                    <button onclick="exportData()">📤 Export</button>
                </div>

                <!-- Controls toggle button -->
                <button class="controls-toggle" onclick="toggleControls()" id="controlsToggle" title="Hide controls">✕</button>
            </div>

            ${allCollections.map(c => render(c, 0)).join("")}

            <script>
                // Preset baked in at generation time. Server has already
                // applied the filter to the meta tags; this just makes the
                // page's UI consistent with the shared link.
                const PRESET = ${presetJSON};
                const EXPANDED_PARAM = "expanded";
                let isInitializing = true;

                function getCollections() {
                    return Array.from(document.querySelectorAll(".collection"));
                }

                function setCollectionExpanded(collection, expanded) {
                    collection.classList.toggle("open", expanded);
                    const indicator = collection.querySelector(":scope > .collection-header span:last-child");
                    if (indicator) indicator.textContent = expanded ? "[-]" : "[+]";
                }

                function encodeExpandedState() {
                    const collections = getCollections();
                    const bytes = new Uint8Array(Math.ceil(collections.length / 8));
                    collections.forEach((collection, index) => {
                        if (collection.classList.contains("open")) {
                            bytes[Math.floor(index / 8)] |= 1 << (index % 8);
                        }
                    });

                    let binary = "";
                    bytes.forEach(byte => binary += String.fromCharCode(byte));
                    return btoa(binary)
                        .split("+").join("-")
                        .split("/").join("_")
                        .replace(/=+$/g, "");
                }

                function applyExpandedState(encoded) {
                    if (!/^[A-Za-z0-9_-]*$/.test(encoded)) return false;

                    try {
                        const base64 = encoded
                            .split("-").join("+")
                            .split("_").join("/");
                        const binary = atob(base64 + "=".repeat((4 - base64.length % 4) % 4));
                        const collections = getCollections();
                        if (binary.length !== Math.ceil(collections.length / 8)) return false;

                        collections.forEach((collection, index) => {
                            const expanded = (binary.charCodeAt(Math.floor(index / 8)) & (1 << (index % 8))) !== 0;
                            setCollectionExpanded(collection, expanded);
                        });
                        return true;
                    } catch (error) {
                        return false;
                    }
                }

                function applyDefaultExpandedState() {
                    getCollections().forEach(collection => {
                        setCollectionExpanded(collection, collection.querySelectorAll(".album-card:not(.hidden)").length > 0);
                    });
                }

                function updateExpandedState(addHistoryEntry) {
                    const url = new URL(window.location.href);
                    url.searchParams.set(EXPANDED_PARAM, encodeExpandedState());
                    const updatedUrl = url.pathname + url.search + url.hash;
                    if (addHistoryEntry) {
                        history.pushState({}, "", updatedUrl);
                    } else {
                        history.replaceState({}, "", updatedUrl);
                    }
                }

                function toggle(header) {
                    const col = header.parentElement;
                    col.classList.toggle("open");
                    const indicator = header.querySelector("span:last-child");
                    if(indicator) indicator.textContent = col.classList.contains("open") ? "[-]" : "[+]";
                    updateExpandedState(true);
                }

                function expandAll() {
                    getCollections().forEach(collection => setCollectionExpanded(collection, true));
                    updateExpandedState(true);
                }

                function collapseAll() {
                    getCollections().forEach(collection => setCollectionExpanded(collection, false));
                    updateExpandedState(true);
                }

                function setView(v) {
                    document.body.classList.remove("grid","list");
                    document.body.classList.add(v);
                    localStorage.setItem("view", v);

                    const toggle = document.getElementById("viewToggle");
                    toggle.checked = (v === "list");
                    document.getElementById("viewLabel").textContent = v === "grid" ? "Grid" : "List";

                    const p = new URLSearchParams(window.location.search);
                    p.set("view", v);
                    history.replaceState(null, "", "?" + p.toString());
                }

                document.getElementById("viewToggle").addEventListener("change", function() {
                    const view = this.checked ? "list" : "grid";
                    setView(view);
                });

                // ---------- Controls Toggle ----------
                function toggleControls() {
                    const controls = document.getElementById('controls');
                    const toggleBtn = document.getElementById('controlsToggle');
                    const showBtn = document.getElementById('showControlsBtn');
                    const isHidden = controls.classList.toggle('hidden-controls');

                    // Update buttons
                    if (isHidden) {
                        toggleBtn.style.display = 'none';
                        showBtn.classList.remove('hidden');
                        showBtn.textContent = '🔍';
                        showBtn.title = 'Show controls';
                    } else {
                        toggleBtn.style.display = 'inline-block';
                        showBtn.classList.add('hidden');
                        toggleBtn.textContent = '✕';
                        toggleBtn.title = 'Hide controls';
                    }

                    // Update URL
                    const p = new URLSearchParams(window.location.search);
                    if (isHidden) {
                        p.set('hideControls', '1');
                    } else {
                        p.delete('hideControls');
                    }
                    history.replaceState({}, '', location.pathname + '?' + p);
                }

                function initControlsToggle() {
                    const controls = document.getElementById('controls');
                    const toggleBtn = document.getElementById('controlsToggle');
                    const showBtn = document.getElementById('showControlsBtn');
                    const p = new URLSearchParams(window.location.search);

                    // Check URL parameter first, then localStorage, then default to visible
                    const hideControls = p.get('hideControls');
                    let shouldHide;

                    if (hideControls !== null) {
                        shouldHide = hideControls === '1';
                    } else {
                        // Fallback to localStorage
                        const saved = localStorage.getItem('controlsVisible');
                        shouldHide = saved === 'false';
                    }

                    if (shouldHide) {
                        controls.classList.add('hidden-controls');
                        toggleBtn.style.display = 'none';
                        showBtn.classList.remove('hidden');
                        showBtn.textContent = '🔍';
                        showBtn.title = 'Show controls';
                    } else {
                        toggleBtn.style.display = 'inline-block';
                        showBtn.classList.add('hidden');
                        toggleBtn.textContent = '✕';
                        toggleBtn.title = 'Hide controls';
                    }
                }

                function resetFilters() {
                    document.getElementById("search").value = "";
                    document.getElementById("minPhotos").value = "";
                    document.getElementById("hasVideos").checked = false;
                    filter();
                    document.getElementById("search").focus();
                }

                function filter() {
                    const q = document.getElementById("search").value.toLowerCase();
                    const min = +document.getElementById("minPhotos").value || 0;
                    const vid = document.getElementById("hasVideos").checked;

                    const p = new URLSearchParams(window.location.search);
                    p.set("q", q);
                    p.set("minPhotos", min);
                    vid ? p.set("hasVideos","1") : p.delete("hasVideos");
                    history.replaceState({}, '', location.pathname + '?' + p);

                    // Find collections whose own title matches the search.
                    // Albums inside a matching collection (including nested
                    // sub-collections) will all be shown, regardless of
                    // their own title.
                    const matchingCollections = new Set();
                    document.querySelectorAll(".collection").forEach(col => {
                        const titleEl = col.querySelector(":scope > .collection-header a");
                        if (!titleEl) return;
                        if (q && titleEl.textContent.toLowerCase().includes(q)) {
                            (function mark(c) {
                                matchingCollections.add(c);
                                c.querySelectorAll(":scope > .children > .collection").forEach(mark);
                            })(col);
                        }
                    });

                    // Filter albums
                    document.querySelectorAll(".album-card").forEach(el => {
                        // Walk up the DOM to see if any ancestor collection matched
                        let ancestorMatch = false;
                        let node = el.closest(".collection");
                        while (node) {
                            if (matchingCollections.has(node)) {
                                ancestorMatch = true;
                                break;
                            }
                            node = node.parentElement
                                ? node.parentElement.closest(".collection")
                                : null;
                        }

                        const matchesAlbumFilters = (+el.dataset.photos) >= min
                            && (!vid || +el.dataset.videos > 0);
                        const matchesSearch = !q
                            || el.dataset.title.includes(q)
                            || ancestorMatch;
                        el.classList.toggle("hidden", !(matchesAlbumFilters && matchesSearch));
                    });

                    // Show/hide collections based on visible albums
                    document.querySelectorAll(".collection").forEach(col => {
                        const visibleAlbums = col.querySelectorAll(".album-card:not(.hidden)");
                        const hasVisible = visibleAlbums.length > 0;

                        col.classList.toggle("hidden", !hasVisible);

                        // Use :scope so we only target this collection's own
                        // header, not nested ones.
                        const i = col.querySelector(":scope > .collection-header span:last-child");
                        if (hasVisible) {
                            col.classList.add("open");
                            if (i) i.textContent = "[-]";
                        } else {
                            col.classList.remove("open");
                            if (i) i.textContent = "[+]";
                        }
                    });

                    if (!isInitializing) updateExpandedState(false);

                    // Show/hide clear filters button
                    const clearBtn = document.getElementById("clearFilters");
                    const hasFilters = q || min > 0 || vid;
                    if (hasFilters) {
                        clearBtn.classList.add("visible");
                    } else {
                        clearBtn.classList.remove("visible");
                    }

                    // handle no albums remaining
                    const visibleAlbums = document.querySelectorAll(".album-card:not(.hidden)");
                    const noResultsMsg = document.getElementById('noResults');
                    if (visibleAlbums.length === 0) {
                        if (!noResultsMsg) {
                            const msg = document.createElement('div');
                            msg.id = 'noResults';
                            msg.style.cssText = 'text-align:center;padding:40px;color:#666;font-size:18px;';
                            msg.textContent = '🔍 No albums match your filters';
                            document.querySelector('.controls').after(msg);
                        }
                    } else if (noResultsMsg) {
                        noResultsMsg.remove();
                    }
                }

                document.getElementById("search").oninput = filter;
                document.getElementById("minPhotos").oninput = filter;
                document.getElementById("hasVideos").onchange = filter;

                // ---------- Toast Notification ----------
                function showToast(message) {
                    const existing = document.querySelector('.toast');
                    if (existing) existing.remove();

                    const toast = document.createElement('div');
                    toast.className = 'toast';
                    toast.textContent = message;
                    document.body.appendChild(toast);
                    setTimeout(() => toast.remove(), 2000);
                }

                // ---------- Export Feature ----------
                function collectData() {
                    function processCollection(col) {
                        // Skip if collection is hidden (no visible albums)
                        if (col.classList.contains('hidden')) return null;

                        const title = col.querySelector(".collection-header a")?.textContent || "Untitled";
                        const result = { title, albums: [], collections: [] };

                        // Get direct albums in this collection
                        col.querySelectorAll(":scope > .children > .albums > .album-card:not(.hidden)").forEach(card => {
                            result.albums.push({
                                title: card.querySelector(".album-title")?.textContent || "Untitled",
                                photos: parseInt(card.dataset.photos) || 0,
                                videos: parseInt(card.dataset.videos) || 0,
                                url: card.href
                            });
                        });

                        // Process child collections recursively
                        col.querySelectorAll(":scope > .children > .collection").forEach(childCol => {
                            const childData = processCollection(childCol);
                            if (childData) {
                                result.collections.push(childData);
                            }
                        });

                        // Only return if it has albums or child collections
                        if (result.albums.length === 0 && result.collections.length === 0) {
                            return null;
                        }
                        return result;
                    }

                    const data = [];
                    document.querySelectorAll("body > .collection").forEach(col => {
                        const result = processCollection(col);
                        if (result) {
                            data.push(result);
                        }
                    });
                    return data;
                }

                function exportData() {
                    const data = {
                        generated: new Date().toISOString(),
                        user: "${name}",
                        totalCollections: ${totals.collections},
                        totalAlbums: ${totals.albums},
                        totalPhotos: ${totals.photos},
                        collections: collectData()
                    };

                    const blob = new Blob([JSON.stringify(data, null, 2)], {type: 'application/json'});
                    const url = URL.createObjectURL(blob);
                    const a = document.createElement('a');
                    a.href = url;
                    a.download = \`flickr-sitemap-\${new Date().toISOString().split('T')[0]}.json\`;
                    document.body.appendChild(a);
                    a.click();
                    document.body.removeChild(a);
                    URL.revokeObjectURL(url);
                    showToast("📤 Export complete!");
                }

                // ---------- Keyboard Shortcuts ----------
                document.addEventListener('keydown', function(e) {
                    // Don't trigger shortcuts if user is typing in an input
                    const tag = e.target.tagName;
                    const isInput = tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT';

                    // Ctrl+F or / to focus search (but not when typing in inputs)
                    if (!isInput && ((e.ctrlKey && e.key === 'f') || e.key === '/')) {
                        e.preventDefault();
                        // If controls are hidden, show them first
                        if (document.getElementById('controls').classList.contains('hidden-controls')) {
                            toggleControls();
                        }
                        const search = document.getElementById('search');
                        search.focus();
                        search.select();
                    }

                    // Escape to clear filters (works anywhere)
                    if (e.key === 'Escape') {
                        const search = document.getElementById('search');
                        // If search has focus and is not empty, clear it
                        if (document.activeElement === search && search.value) {
                            resetFilters();
                            search.blur();
                        } else {
                            resetFilters();
                        }
                    }
                });

                (function() {
                    const p = new URLSearchParams(window.location.search);
                    const expandedState = p.get(EXPANDED_PARAM);
                    const view = p.get("view") || localStorage.getItem("view") || "grid";
                    setView(view);

                    // Apply the baked-in preset, overriding URL if the URL
                    // doesn't already specify these (so shared links keep
                    // working if someone wants to override).
                    const q = p.has("q") ? p.get("q") : PRESET.q;
                    const min = p.has("minPhotos") ? p.get("minPhotos") : String(PRESET.minPhotos);
                    const vid = p.has("hasVideos") ? p.get("hasVideos") === "1" : PRESET.hasVideos;

                    document.getElementById("search").value = q || "";
                    document.getElementById("minPhotos").value = min || "";
                    document.getElementById("hasVideos").checked = !!vid;

                    // If the preset requests hidden controls and the URL
                    // doesn't explicitly say otherwise, hide them on load.
                    if (PRESET.hideControls && !p.has("hideControls")) {
                        const controls = document.getElementById('controls');
                        const toggleBtn = document.getElementById('controlsToggle');
                        const showBtn = document.getElementById('showControlsBtn');
                        controls.classList.add('hidden-controls');
                        toggleBtn.style.display = 'none';
                        showBtn.classList.remove('hidden');
                        showBtn.textContent = '🔍';
                        showBtn.title = 'Show controls';
                    } else {
                        initControlsToggle();
                    }

                    filter();
                    if (expandedState !== null) {
                        applyExpandedState(expandedState);
                    }
                    isInitializing = false;
                })();

                window.addEventListener("popstate", function() {
                    const expandedState = new URLSearchParams(window.location.search).get(EXPANDED_PARAM);
                    if (expandedState === null || !applyExpandedState(expandedState)) {
                        applyDefaultExpandedState();
                    }
                });
            </script>
        </body>
        </html>`;
}

// ---------- MAIN ----------
(async () => {
    try {
        console.log(`🔧 Running in ${mode.toUpperCase()} mode`);
        if (FAST_MODE) console.log("⚡ Fast mode enabled; using Flickr's reported media totals without deduplication");
        console.log(`📁 Cache directory: ${CACHE_DIR}`);
        if (!HAS_COLLECTION_ID) {
            console.log(`📋 Loaded ${PRESETS.length} preset(s) from ../secrets/sitemap-presets.js`);
        }

        const [collections, photosets, user, totalPhotos] = await Promise.all([
            getCollections(),
            getPhotosets(),
            getUserInfo(),
            getTotalPhotoCount()
        ]);

        const selectedCollection = HAS_COLLECTION_ID
            ? findCollection(collections, realId(String(COLLECTION_ID).trim()))
            : null;
        if (HAS_COLLECTION_ID && !selectedCollection) {
            throw new Error(`Collection ${COLLECTION_ID} was not found`);
        }

        if (!FAST_MODE) await addPhotosetMediaIds(photosets);
        const map = buildMap(photosets);

        const collectionsToRender = HAS_COLLECTION_ID ? [selectedCollection] : collections;
        let tree = collectionsToRender.map(c => enrich(JSON.parse(JSON.stringify(c)), map));

        // If private mode, prune empty collections
        if (mode === "private") {
            tree = tree.map(prune).filter(Boolean);
        }

        tree.forEach(stats);

        const totals = {
            albums: HAS_COLLECTION_ID
                ? tree.reduce((sum, collection) => sum + collection._stats.albums, 0)
                : photosets.length,
            collections: countCols(tree),
            photos: HAS_COLLECTION_ID
                ? tree.reduce((sum, collection) => sum + collection._stats.photos, 0)
                : totalPhotos
        };

        // Collection-specific output is a single, unfiltered sitemap.
        const presetsToGenerate = HAS_COLLECTION_ID ? [DEFAULT_PRESET] : PRESETS;
        presetsToGenerate.forEach(preset => {
            const html = buildHTML(tree, user, totals, HAS_COLLECTION_ID ? [] : photosets, preset);
            const outputFile = preset.name === "all"
                ? `sitemap-${suffix}.html`
                : `sitemap-${suffix}-${preset.name}.html`;
            fs.writeFileSync(outputFile, html);
            const generationDetails = HAS_COLLECTION_ID
                ? `for ${user.realname} ${USER_ID}`
                : `preset: ${preset.name} for ${user.realname} ${USER_ID}`;
            console.log(`✅ Generated ${outputFile} (${generationDetails})`);
        });

        console.log(`   ${countLabel(totals.collections, "collection")}, ${countLabel(totals.albums, "album")}, ${countLabel(totals.photos, "photo")}`);
        console.log(`   Cache TTL: ${CACHE_TTL / (1000 * 60 * 60 * 24)} days`);
    } catch (error) {
        console.error("❌ Error:", error.message);
        process.exit(1);
    }
})();
