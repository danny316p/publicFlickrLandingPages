const { combinePrivacyResults, PRIVACY_FILTERS } = require("./privacy-report");

async function fetchPhotosByPrivacy(setId, flickrCall) {
    const resultsByFilter = {};
    for (const { value } of PRIVACY_FILTERS) {
        const photos = [];
        let pages = 1;
        for (let page = 1; page <= pages; page++) {
            const data = await flickrCall("flickr.photosets.getPhotos", {
                photoset_id: setId,
                privacy_filter: value,
                page,
                per_page: 500
            });
            if (!data.photoset) {
                throw new Error(`Flickr returned no photoset data for album ${setId}, privacy filter ${value}`);
            }
            pages = Number(data.photoset.pages) || 1;
            photos.push(...(data.photoset.photo || []));
        }
        resultsByFilter[value] = photos;
    }
    return combinePrivacyResults(resultsByFilter);
}

module.exports = { fetchPhotosByPrivacy };
