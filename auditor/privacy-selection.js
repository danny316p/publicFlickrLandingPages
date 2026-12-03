function parseArgs(args) {
    let collectionName = null;
    let albumName = null;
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
        if (arg === "--collection" || arg === "--album") {
            const value = args[++index];
            if (!value || value.startsWith("--")) {
                const itemType = arg === "--album" ? "album" : "collection";
                throw new Error(`${arg} requires ${itemType === "album" ? "an" : "a"} ${itemType} name`);
            }
            if (arg === "--album") {
                albumName = value;
            } else {
                collectionName = value;
            }
            continue;
        }
        throw new Error(`Unknown argument: ${arg}`);
    }

    return { collectionName, albumName, refresh, help: false };
}

function listCollectionAlbums(collection, collectionPath = collection.title) {
    const albums = (collection.set || []).map(set => ({ set, collectionPath }));
    for (const nested of collection.collection || []) {
        albums.push(...listCollectionAlbums(nested, `${collectionPath} / ${nested.title}`));
    }
    return albums;
}

function selectAlbums(collection, albumNames, albumName) {
    const albums = listCollectionAlbums(collection);
    if (!albumName) return albums;

    const selected = albums.filter(({ set }) => albumNames.get(set.id) === albumName);
    if (selected.length === 0) {
        throw new Error(`Album not found in collection "${collection.title}": ${albumName}`);
    }
    return selected;
}

function selectAlbumFromPhotosets(photosets, albumName) {
    const matches = photosets.filter(photoset => (photoset.title?._content || photoset.id) === albumName);
    if (matches.length === 0) {
        throw new Error(`Album not found: ${albumName}`);
    }
    if (matches.length > 1) {
        throw new Error(`Multiple albums named "${albumName}" found; use --collection to disambiguate`);
    }
    return [{ set: matches[0], collectionPath: "" }];
}

function selectAllPhotosets(photosets) {
    return photosets.map(set => ({ set, collectionPath: "" }));
}

module.exports = {
    listCollectionAlbums,
    parseArgs,
    selectAlbumFromPhotosets,
    selectAlbums,
    selectAllPhotosets
};
