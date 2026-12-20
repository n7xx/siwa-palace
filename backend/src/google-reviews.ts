import { z } from "zod";

/**
 * Live Google rating and reviews via Places API (New), proxied server-side.
 * The API key never reaches the browser. One upstream call per day is
 * cached in memory, far inside the 1,000 free Enterprise calls per month.
 * Without GOOGLE_PLACES_API_KEY the route reports unavailable and the
 * frontend keeps its last verified static snapshot.
 */
export const GOOGLE_PLACE_ID = "ChIJT5-LFFOvehQRFcbLvtw2lMY";
const UPSTREAM = `https://places.googleapis.com/v1/places/${GOOGLE_PLACE_ID}`;
export const GOOGLE_REVIEWS_CACHE_MS = 24 * 60 * 60 * 1000;

const payloadSchema = z.object({
  rating: z.number().min(0).max(5),
  userRatingCount: z.number().int().nonnegative(),
  reviews: z
    .array(
      z.object({
        rating: z.number().min(0).max(5),
        text: z.object({ text: z.string().max(4000) }).optional(),
        authorAttribution: z.object({ displayName: z.string().max(120) }).optional(),
        relativePublishTimeDescription: z.string().max(80).optional(),
      }),
    )
    .max(5)
    .default([]),
});

export type GoogleReviewsPayload = {
  rating: number;
  reviewCount: number;
  reviews: { name: string; rating: number; text: string; when: string }[];
};

export function parseGoogleReviews(input: unknown): GoogleReviewsPayload {
  const payload = payloadSchema.parse(input);
  return {
    rating: payload.rating,
    reviewCount: payload.userRatingCount,
    reviews: payload.reviews
      .filter((review) => (review.text?.text ?? "").trim().length > 0)
      .map((review) => ({
        name: review.authorAttribution?.displayName ?? "Google guest",
        rating: review.rating,
        text: (review.text?.text ?? "").trim(),
        when: review.relativePublishTimeDescription ?? "",
      })),
  };
}

type FetchFn = (url: string, init: RequestInit) => Promise<Response>;

export class GoogleReviewsCache {
  private cached: { payload: GoogleReviewsPayload; freshUntilMs: number } | null = null;
  private inflight: Promise<GoogleReviewsPayload> | null = null;

  constructor(
    private readonly apiKey: string | undefined = process.env.GOOGLE_PLACES_API_KEY,
    private readonly fetchFn: FetchFn = (url, init) => fetch(url, init),
    private readonly now: () => number = Date.now,
  ) {}

  get configured(): boolean {
    return Boolean(this.apiKey);
  }

  async get(): Promise<GoogleReviewsPayload> {
    if (!this.apiKey) throw new Error("google_reviews_not_configured");
    if (this.cached && this.now() < this.cached.freshUntilMs) return this.cached.payload;
    this.inflight ??= this.fetchUpstream().finally(() => {
      this.inflight = null;
    });
    try {
      const payload = await this.inflight;
      this.cached = { payload, freshUntilMs: this.now() + GOOGLE_REVIEWS_CACHE_MS };
      return payload;
    } catch (error) {
      if (this.cached) return this.cached.payload;
      throw error;
    }
  }

  private async fetchUpstream(): Promise<GoogleReviewsPayload> {
    const response = await this.fetchFn(UPSTREAM, {
      headers: {
        "X-Goog-Api-Key": this.apiKey as string,
        "X-Goog-FieldMask": "rating,userRatingCount,reviews",
      },
      signal: AbortSignal.timeout(10_000),
    });
    if (!response.ok) throw new Error(`google_reviews_upstream_${response.status}`);
    return parseGoogleReviews(await response.json());
  }
}
