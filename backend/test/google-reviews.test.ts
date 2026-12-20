import assert from "node:assert/strict";
import test from "node:test";
import { GoogleReviewsCache, parseGoogleReviews } from "../src/google-reviews.js";

test("parses Places payload into public reviews", () => {
  const parsed = parseGoogleReviews({
    rating: 4.9,
    userRatingCount: 235,
    reviews: [
      {
        rating: 5,
        text: { text: "Great stay" },
        authorAttribution: { displayName: "Mona" },
        relativePublishTimeDescription: "a week ago",
      },
      { rating: 4, authorAttribution: { displayName: "No text" } },
    ],
  });
  assert.equal(parsed.rating, 4.9);
  assert.equal(parsed.reviewCount, 235);
  assert.deepEqual(parsed.reviews, [
    { name: "Mona", rating: 5, text: "Great stay", when: "a week ago" },
  ]);
});

test("cache calls upstream once per day and needs a key", async () => {
  let calls = 0;
  const cache = new GoogleReviewsCache("test-key", async () => {
    calls += 1;
    return new Response(
      JSON.stringify({ rating: 5, userRatingCount: 10, reviews: [] }),
      { status: 200, headers: { "content-type": "application/json" } },
    );
  });
  await cache.get();
  await cache.get();
  assert.equal(calls, 1);
  assert.equal(new GoogleReviewsCache(undefined).configured, false);
});
