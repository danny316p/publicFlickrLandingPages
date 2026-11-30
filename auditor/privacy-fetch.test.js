const test = require("node:test");
const assert = require("node:assert/strict");
const { fetchPhotosByPrivacy } = require("./privacy-fetch");

test("requests every privacy-filtered album page and labels the returned photos", async () => {
    const requests = [];
    const flickrCall = async (method, params) => {
        requests.push({ method, ...params });
        const pageCount = params.privacy_filter === 1 ? 2 : 1;
        return {
            photoset: {
                pages: pageCount,
                photo: [{ id: `${params.privacy_filter}-${params.page}` }]
            }
        };
    };

    const photos = await fetchPhotosByPrivacy("album-1", flickrCall);

    assert.deepEqual(requests.map(({ privacy_filter, page }) => [privacy_filter, page]), [
        [1, 1], [1, 2], [2, 1], [3, 1], [4, 1], [5, 1]
    ]);
    assert.ok(requests.every(request =>
        request.method === "flickr.photosets.getPhotos"
        && request.photoset_id === "album-1"
        && request.per_page === 500
    ));
    assert.deepEqual(photos, [
        { id: "1-1", privacy: "public" },
        { id: "1-2", privacy: "public" },
        { id: "2-1", privacy: "friends" },
        { id: "3-1", privacy: "family" },
        { id: "4-1", privacy: "friends_family" },
        { id: "5-1", privacy: "private" }
    ]);
});

test("fails on incomplete Flickr results instead of generating a partial audit", async () => {
    await assert.rejects(
        fetchPhotosByPrivacy("album-1", async () => ({})),
        /no photoset data for album album-1, privacy filter 1/
    );
});
