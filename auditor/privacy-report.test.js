const test = require("node:test");
const assert = require("node:assert/strict");
const {
    combinePrivacyResults,
    summarizePhotos,
    toCsv,
    visibilityLabel
} = require("./privacy-report");

test("labels Flickr's five visibility combinations", () => {
    assert.equal(visibilityLabel({ ispublic: 1 }), "public");
    assert.equal(visibilityLabel({ isfriend: 1 }), "friends");
    assert.equal(visibilityLabel({ isfamily: 1 }), "family");
    assert.equal(visibilityLabel({ isfriend: 1, isfamily: 1 }), "friends_family");
    assert.equal(visibilityLabel({}), "private");
    assert.equal(visibilityLabel({ ispublic: "0", isfriend: "0", isfamily: "0" }), "private");
});

test("summarizes all photos and marks collections containing public and private photos", () => {
    assert.deepEqual(summarizePhotos(["public", "private", "friends_family"]), {
        public: 1,
        friends: 0,
        family: 0,
        friends_family: 1,
        private: 1,
        total: 3,
        mixed: true
    });
});

test("combines photos returned by Flickr privacy filters", () => {
    assert.deepEqual(combinePrivacyResults({
        1: [{ id: "public-1" }],
        2: [{ id: "friend-1" }],
        3: [{ id: "family-1" }],
        4: [{ id: "both-1" }],
        5: [{ id: "private-1" }]
    }), [
        { id: "public-1", privacy: "public" },
        { id: "friend-1", privacy: "friends" },
        { id: "family-1", privacy: "family" },
        { id: "both-1", privacy: "friends_family" },
        { id: "private-1", privacy: "private" }
    ]);
});

test("rejects photos returned in multiple privacy filters", () => {
    assert.throws(() => combinePrivacyResults({
        1: [{ id: "duplicate" }],
        5: [{ id: "duplicate" }]
    }), /appeared in multiple privacy filters/);
});

test("writes falsy values and escapes CSV fields", () => {
    assert.equal(toCsv([["album", "count", "mixed"], ["A, B", 0, false]]),
        'album,count,mixed\r\n"A, B",0,false\r\n');
});

test("rejects unknown privacy labels instead of undercounting", () => {
    assert.throws(() => summarizePhotos(["unknown"]), /Unknown privacy label/);
});
