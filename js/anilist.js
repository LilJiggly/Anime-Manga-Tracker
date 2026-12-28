// AniList GraphQL API access, called directly from the browser.

const ANILIST_URL = "https://graphql.anilist.co";

const MEDIA_FIELDS = `
  id
  title {
    romaji
    english
    native
  }
  synonyms
  coverImage {
    large
  }
  episodes
  chapters
  volumes
  status
  format
  startDate {
    year
  }
  genres
  nextAiringEpisode {
    episode
  }
`;

const SEARCH_QUERY = `
  query ($search: String, $type: MediaType) {
    Page(perPage: 25) {
      media(search: $search, type: $type) { ${MEDIA_FIELDS} }
    }
  }
`;

// Fallback pool for short/partial queries AniList's own search won't match
// (see matchScore below) — its most popular titles for the media type.
const POPULAR_QUERY = `
  query ($type: MediaType) {
    Page(perPage: 50) {
      media(type: $type, sort: POPULARITY_DESC) { ${MEDIA_FIELDS} }
    }
  }
`;

async function graphql(query, variables) {
  const response = await fetch(ANILIST_URL, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Accept: "application/json",
    },
    body: JSON.stringify({ query, variables }),
  });

  if (!response.ok) {
    throw new Error(`AniList request failed: ${response.status}`);
  }

  const { data } = await response.json();
  return data;
}

const DETAILS_QUERY = `
  query ($ids: [Int]) {
    Page(perPage: 50) {
      media(id_in: $ids) { id averageScore meanScore description(asHtml: false) siteUrl }
    }
  }
`;

// Community score and description for titles already on the list (max 50 per request).
export async function fetchDetails(ids) {
  const data = await graphql(DETAILS_QUERY, { ids });
  return data.Page.media;
}

// 0 = a title/synonym starts with the term, 1 = contains it elsewhere, 2 = no direct match.
function matchScore(media, term) {
  const candidates = [media.title.romaji, media.title.english, media.title.native, ...(media.synonyms ?? [])]
    .filter(Boolean)
    .map((s) => s.toLowerCase());

  let best = 2;
  for (const candidate of candidates) {
    const index = candidate.indexOf(term);
    if (index === 0) return 0;
    if (index > 0) best = Math.min(best, 1);
  }
  return best;
}

export async function searchMedia(search, mediaType) {
  const term = search.trim().toLowerCase();

  const primary = await graphql(SEARCH_QUERY, { search, type: mediaType });
  const pool = primary.Page.media;

  // AniList's own search needs a near-complete word match — a short partial
  // query like "juju" won't find "Jujutsu Kaisen" no matter how it's ranked,
  // because it simply isn't in AniList's result set. When too few of the
  // results we did get are strong matches, broaden the search by checking
  // popular titles directly for a substring match instead.
  const strongMatches = pool.filter((m) => matchScore(m, term) <= 1);
  if (strongMatches.length < 5) {
    const popular = await graphql(POPULAR_QUERY, { type: mediaType });
    const seenIds = new Set(pool.map((m) => m.id));
    for (const media of popular.Page.media) {
      if (!seenIds.has(media.id) && matchScore(media, term) <= 1) {
        pool.push(media);
        seenIds.add(media.id);
      }
    }
  }

  return pool
    .map((media, originalIndex) => ({ media, originalIndex, score: matchScore(media, term) }))
    .sort((a, b) => a.score - b.score || a.originalIndex - b.originalIndex)
    .slice(0, 10)
    .map((r) => r.media);
}
