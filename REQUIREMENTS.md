# Anime & Manga Tracker — Requirements & Wishes

Personal single-user web app to track anime watching and manga reading progress,
synced across devices via Firebase.

## Stack

- **Frontend**: Vanilla HTML / CSS / JavaScript (matches this project's existing
  `index.html` / `css/` / `js/` / `data/` / `images/` structure — no framework, no build step)
- **Auth**: Firebase Auth (email/password or Google sign-in), single user
- **Data**: Firestore, live-synced across devices
- **External data**: AniList GraphQL API, called directly from the browser via `fetch()`
- **Hosting**: TBD (Firebase Hosting is the natural fit alongside Firebase Auth/Firestore)

## Folder structure

```
Manga Tracker/
├── index.html
├── css/
│   └── styles.css
├── js/
│   ├── scripts.js       # app entry point
│   ├── firebase.js       # Firebase init + auth + Firestore helpers
│   └── anilist.js        # AniList API calls
├── data/                 # local/dev sample data (not the source of truth once Firestore is live)
└── images/
```

## Core requirements (v1)

### Tracking
- Anime list with status: watching / completed / on-hold / dropped / plan to watch
- Manga list with status: reading / completed / on-hold / dropped / plan to read
- Per-title fields: progress (episode/chapter), score (5-star), start date, finish date, notes (free text)
- Search AniList and add a title with one click — pulls cover art, total episodes/chapters, synopsis

### Sync
- Firebase Auth login (just the one account)
- Firestore stores list data, updates live across logged-in devices

### UI
- Dashboard split by anime / manga, filterable by status
- Detail view per title: progress, notes, 5-star score
- Quick "+1 episode/chapter" button directly from the list view

## Wishes (nice-to-have, not required for v1)

- Stats/charts: episodes watched, chapters read, genre breakdown, time spent
- Custom tags/lists beyond the standard statuses
- Rewatch/reread counter
- Dark mode
- Import existing list from AniList/MAL on first login
- Activity log / history of progress updates
- PWA install support for quick mobile access

## Decisions made

- Hosting/backend: Firebase (Auth + Firestore)
- Score scale: 5 stars
- Notes: free-text personal comments per title

## Open decisions

- Firebase Hosting vs. something else for deployment
- Whether notes support markdown or plain text only
