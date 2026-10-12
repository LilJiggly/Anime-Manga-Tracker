// App entry point: wires auth, Firestore sync, AniList search, and rendering together.

import { login, logout, watchAuth, watchList, upsertEntry, deleteEntry } from "./firebase.js";
import { searchMedia } from "./anilist.js";
import { BACKGROUND_FILES, backgroundLabel } from "./backgrounds.js";

const STATUS_LABELS = {
  ANIME: {
    WATCHING: "Watching",
    COMPLETED: "Completed",
    ON_HOLD: "On hold",
    DROPPED: "Dropped",
    PLANNING: "Plan to watch",
  },
  MANGA: {
    READING: "Reading",
    COMPLETED: "Completed",
    ON_HOLD: "On hold",
    DROPPED: "Dropped",
    PLANNING: "Plan to read",
  },
};
const DEFAULT_STATUS = { ANIME: "PLANNING", MANGA: "PLANNING" };

const els = {
  authStatus: document.getElementById("auth-status"),
  loginBtn: document.getElementById("login-btn"),
  logoutBtn: document.getElementById("logout-btn"),
  app: document.getElementById("app"),
  signedOutMessage: document.getElementById("signed-out-message"),
  searchWrap: document.getElementById("search-wrap"),
  searchInput: document.getElementById("search-input"),
  searchDropdown: document.getElementById("search-dropdown"),
  searchStatus: document.getElementById("search-status"),
  searchResults: document.getElementById("search-results"),
  tabBtns: document.querySelectorAll(".tab-btn"),
  nsfwToggle: document.getElementById("nsfw-toggle"),
  listSearchInput: document.getElementById("list-search-input"),
  bgPickerWrap: document.getElementById("bg-picker-wrap"),
  bgPickerBtn: document.getElementById("bg-picker-btn"),
  bgPicker: document.getElementById("bg-picker"),
  statusFilters: document.getElementById("status-filters"),
  sortSelect: document.getElementById("sort-select"),
  list: document.getElementById("list"),
  confirmDialog: document.getElementById("confirm-dialog"),
  confirmMessage: document.getElementById("confirm-message"),
  confirmCancel: document.getElementById("confirm-cancel"),
  confirmOk: document.getElementById("confirm-ok"),
  toast: document.getElementById("toast"),
};

// Remember the last-used tab/filter/sort across reloads — this is a
// single-user app, so there's no reason to reset the view every time.
function loadPreference(key, fallback) {
  try {
    return localStorage.getItem(key) ?? fallback;
  } catch {
    return fallback;
  }
}
function savePreference(key, value) {
  try {
    localStorage.setItem(key, value);
  } catch {
    // Storage unavailable (private mode, quota, etc.) — preference just won't persist.
  }
}

let currentUser = null;
let currentMedia = loadPreference("media", "ANIME");
let currentFilter = loadPreference("filter", "ALL");
let currentSort = loadPreference("sort", "title-asc");
let showNsfw = loadPreference("nsfw", "false") === "true";
let listSearchTerm = "";
let entries = [];
let unsubscribeList = null;
let searchDebounce = null;
let lastSearchResults = [];

// --- NSFW toggle ---

function updateNsfwToggle() {
  els.nsfwToggle.textContent = `🔞 NSFW: ${showNsfw ? "On" : "Off"}`;
  els.nsfwToggle.className = showNsfw ? "" : "secondary";
}
updateNsfwToggle();

els.nsfwToggle.addEventListener("click", () => {
  showNsfw = !showNsfw;
  savePreference("nsfw", String(showNsfw));
  updateNsfwToggle();
  renderSearchResults(lastSearchResults);
});

// --- Background picker ---

const BACKGROUNDS_PATH = "./images/backgrounds/";
let currentBg = loadPreference("bg", "default");

function renderBgPicker() {
  els.bgPicker.innerHTML = "";

  const defaultBtn = document.createElement("button");
  defaultBtn.className = "bg-option";
  defaultBtn.dataset.bg = "default";
  defaultBtn.title = "Default";
  els.bgPicker.appendChild(defaultBtn);

  BACKGROUND_FILES.forEach((filename) => {
    const btn = document.createElement("button");
    btn.className = "bg-option";
    btn.dataset.bg = filename;
    btn.title = backgroundLabel(filename);
    btn.style.backgroundImage = `url("${BACKGROUNDS_PATH}${filename}")`;
    els.bgPicker.appendChild(btn);
  });

  els.bgPicker.querySelectorAll(".bg-option").forEach((btn) => {
    btn.addEventListener("click", () => {
      currentBg = btn.dataset.bg;
      savePreference("bg", currentBg);
      applyBg();
      els.bgPicker.hidden = true;
    });
  });
}

function applyBg() {
  document.body.style.backgroundImage = currentBg === "default" ? "" : `url("${BACKGROUNDS_PATH}${currentBg}")`;
  document.body.setAttribute("data-bg", currentBg);
  els.bgPicker.querySelectorAll(".bg-option").forEach((btn) => {
    btn.setAttribute("aria-current", btn.dataset.bg === currentBg ? "true" : "false");
  });
}

renderBgPicker();
applyBg();

els.bgPickerBtn.addEventListener("click", () => {
  els.bgPicker.hidden = !els.bgPicker.hidden;
});

document.addEventListener("click", (e) => {
  if (!els.bgPicker.hidden && !els.bgPickerWrap.contains(e.target)) {
    els.bgPicker.hidden = true;
  }
});

// --- Toast ---

let toastTimeout = null;

function showToast(message) {
  clearTimeout(toastTimeout);
  els.toast.textContent = message;
  els.toast.hidden = false;
  // Force layout so the opacity transition plays even if a toast is already visible.
  void els.toast.offsetWidth;
  els.toast.classList.add("visible");
  toastTimeout = setTimeout(() => {
    els.toast.classList.remove("visible");
    toastTimeout = setTimeout(() => {
      els.toast.hidden = true;
    }, 200);
  }, 2000);
}

// --- Confirm dialog ---

function confirmAction(message) {
  return new Promise((resolve) => {
    els.confirmMessage.textContent = message;
    els.confirmDialog.showModal();

    let result = false;
    const cleanup = () => {
      els.confirmOk.removeEventListener("click", onOk);
      els.confirmCancel.removeEventListener("click", onCancel);
      els.confirmDialog.removeEventListener("close", onClose);
      resolve(result);
    };
    // Esc fires the dialog's native "close" (after a "cancel" event) without
    // going through either button, so that has to resolve the promise too.
    const onOk = () => {
      result = true;
      els.confirmDialog.close();
    };
    const onCancel = () => {
      result = false;
      els.confirmDialog.close();
    };
    const onClose = () => cleanup();

    els.confirmOk.addEventListener("click", onOk);
    els.confirmCancel.addEventListener("click", onCancel);
    els.confirmDialog.addEventListener("close", onClose);
  });
}

// --- List search ---

els.listSearchInput.addEventListener("input", () => {
  listSearchTerm = els.listSearchInput.value.trim().toLowerCase();
  renderList();
});

// --- Sorting ---

els.sortSelect.value = currentSort;
els.sortSelect.addEventListener("change", () => {
  currentSort = els.sortSelect.value;
  savePreference("sort", currentSort);
  renderList();
});

function sortEntries(list) {
  const sorted = [...list];
  switch (currentSort) {
    case "title-asc":
      return sorted.sort((a, b) => a.title.localeCompare(b.title));
    case "title-desc":
      return sorted.sort((a, b) => b.title.localeCompare(a.title));
    case "score-desc":
      return sorted.sort((a, b) => (b.score ?? 0) - (a.score ?? 0));
    case "score-asc":
      return sorted.sort((a, b) => (a.score ?? 0) - (b.score ?? 0));
    case "progress-desc":
      return sorted.sort((a, b) => (b.progress ?? 0) - (a.progress ?? 0));
    case "total-desc":
      return sorted.sort((a, b) => (b.totalUnits ?? 0) - (a.totalUnits ?? 0));
    default:
      return sorted;
  }
}

// --- Auth ---

els.loginBtn.addEventListener("click", () => login().catch(console.error));
els.logoutBtn.addEventListener("click", () => logout().catch(console.error));

watchAuth((user) => {
  currentUser = user;
  const signedIn = Boolean(user);

  els.loginBtn.hidden = signedIn;
  els.logoutBtn.hidden = !signedIn;
  els.app.hidden = !signedIn;
  els.signedOutMessage.hidden = signedIn;
  els.authStatus.textContent = signedIn ? user.displayName ?? user.email : "Not signed in";

  if (signedIn) {
    subscribeToCurrentList();
  } else if (unsubscribeList) {
    unsubscribeList();
    entries = [];
  }
});

// --- Tabs ---

els.tabBtns.forEach((btn) => {
  btn.setAttribute("aria-current", btn.dataset.media === currentMedia ? "true" : "false");
  btn.addEventListener("click", () => {
    currentMedia = btn.dataset.media;
    currentFilter = "ALL";
    savePreference("media", currentMedia);
    savePreference("filter", currentFilter);
    els.tabBtns.forEach((b) => b.setAttribute("aria-current", b === btn ? "true" : "false"));
    subscribeToCurrentList();
  });
});

function subscribeToCurrentList() {
  if (!currentUser) return;
  if (unsubscribeList) unsubscribeList();
  renderStatusFilters();
  unsubscribeList = watchList(currentUser.uid, currentMedia, (loadedEntries) => {
    entries = loadedEntries;
    renderList();
  });
}

// --- Status filters ---

function renderStatusFilters() {
  const labels = STATUS_LABELS[currentMedia];
  const options = ["ALL", ...Object.keys(labels)];

  els.statusFilters.innerHTML = "";
  options.forEach((status) => {
    const btn = document.createElement("button");
    btn.textContent = status === "ALL" ? "All" : labels[status];
    btn.className = status === currentFilter ? "" : "secondary";
    btn.addEventListener("click", () => {
      currentFilter = status;
      savePreference("filter", currentFilter);
      renderStatusFilters();
      renderList();
    });
    els.statusFilters.appendChild(btn);
  });
}

// --- List rendering ---

const UNIT_LABEL = { ANIME: "episode", MANGA: "chapter" };
const FORMAT_LABEL = {
  TV: "TV",
  TV_SHORT: "TV Short",
  MOVIE: "Movie",
  SPECIAL: "Special",
  OVA: "OVA",
  ONA: "ONA",
  MUSIC: "Music",
  MANGA: "Manga",
  NOVEL: "Novel",
  ONE_SHOT: "One-shot",
};
const WATCHED_LABEL = { ANIME: "watched", MANGA: "read" };
const IN_PROGRESS_STATUS = { ANIME: "WATCHING", MANGA: "READING" };

// Maps every anime/manga status onto the 5 conceptual groups the progress bar is colored by.
const STATUS_GROUP = {
  PLANNING: "planning",
  WATCHING: "progress",
  READING: "progress",
  COMPLETED: "completed",
  ON_HOLD: "onhold",
  DROPPED: "dropped",
};

function capitalize(word) {
  return word.charAt(0).toUpperCase() + word.slice(1);
}

function renderList() {
  const labels = STATUS_LABELS[currentMedia];
  const visible = sortEntries(
    entries.filter(
      (e) =>
        (currentFilter === "ALL" || e.status === currentFilter) &&
        (!listSearchTerm || e.title.toLowerCase().includes(listSearchTerm))
    )
  );

  els.list.innerHTML = "";
  if (visible.length === 0) {
    els.list.innerHTML = "<p>Nothing here yet.</p>";
    return;
  }

  visible.forEach((entry) => {
    const card = document.createElement("article");
    card.className = "entry-card";

    const total = entry.totalUnits ?? null;
    const progress = entry.progress ?? 0;
    const unitLabel = UNIT_LABEL[entry.mediaType];
    const watchedLabel = WATCHED_LABEL[entry.mediaType];
    const isCompleted = entry.status === "COMPLETED";
    const isEstimatedTotal = Boolean(entry.totalUnitsEstimated);

    card.innerHTML = `
      <img src="${entry.coverImage ?? ""}" alt="" class="cover" />

      <progress
        class="progress-bar"
        value="${progress}"
        max="${total ?? Math.max(progress, 1)}"
        data-status-group="${STATUS_GROUP[entry.status]}"
      ></progress>

      <div class="entry-body">
        <h3>${entry.title}</h3>

        <label>
          Status
          <select class="status-select">
            ${Object.keys(labels)
              .map(
                (s) => `<option value="${s}" ${s === entry.status ? "selected" : ""}>${labels[s]}</option>`
              )
              .join("")}
          </select>
        </label>

        <div class="progress-controls">
          <button class="progress-step secondary" data-delta="-1" ${isCompleted ? "disabled" : ""}>−</button>
          <input
            type="number"
            class="progress-input"
            min="0"
            ${total ? `max="${total}"` : ""}
            value="${progress}"
            aria-label="Current ${unitLabel}"
            ${isCompleted ? "disabled" : ""}
          />
          <button class="progress-step secondary" data-delta="1" ${isCompleted ? "disabled" : ""}>+</button>
          ${total ? `<span class="progress-total">/ ${total}${isEstimatedTotal ? " (est.)" : ""}</span>` : ""}
        </div>

        <div class="total-override">
          ${
            total
              ? `<button class="edit-total-btn secondary">Edit total</button>`
              : `<input type="number" class="total-input" min="1" placeholder="Total ${unitLabel}s?" />
                 <button class="total-save secondary">Set</button>`
          }
        </div>
          <div class="flex aicenter width">
        <button class="watched-toggle ${isCompleted ? "" : "secondary"}">${
          isCompleted ? `✓ ${capitalize(watchedLabel)}` : `Mark as ${watchedLabel}`
        }</button>
        <button class="remove-btn outline contrast">Remove</button>
        </div>
        <div class="stars" data-score="${entry.score ?? 0}">
          ${[1, 2, 3, 4, 5]
            .map((n) => `<span class="star" data-value="${n}">${n <= (entry.score ?? 0) ? "★" : "☆"}</span>`)
            .join("")}
        </div>

        <textarea class="notes" placeholder="Notes…">${entry.notes ?? ""}</textarea>

      </div>
    `;

    function setProgress(value) {
      const clamped = Math.max(0, total ? Math.min(value, total) : value);
      const updates = { progress: clamped };
      // Reaching the last episode/chapter completes the title automatically.
      if (total && clamped >= total) {
        updates.status = "COMPLETED";
      }
      saveEntry({ ...entry, ...updates });
    }

    card.querySelector(".status-select").addEventListener("change", (e) => {
      const status = e.target.value;
      const updates = { status };
      // Completing a title with a known total means you've seen/read all of it.
      if (status === "COMPLETED" && total) {
        updates.progress = total;
      }
      saveEntry({ ...entry, ...updates });
    });

    card.querySelectorAll(".progress-step").forEach((btn) => {
      btn.addEventListener("click", () => {
        setProgress(progress + Number(btn.dataset.delta));
      });
    });

    card.querySelector(".progress-input").addEventListener("change", (e) => {
      setProgress(Number(e.target.value));
    });

    function saveTotal(value) {
      const parsed = Number(value);
      if (!Number.isFinite(parsed) || parsed < 1) return;
      saveEntry({ ...entry, totalUnits: parsed, totalUnitsEstimated: false });
    }

    const totalOverride = card.querySelector(".total-override");
    const totalSaveBtn = totalOverride.querySelector(".total-save");
    if (totalSaveBtn) {
      totalSaveBtn.addEventListener("click", () => {
        saveTotal(totalOverride.querySelector(".total-input").value);
      });
    }
    const editTotalBtn = totalOverride.querySelector(".edit-total-btn");
    if (editTotalBtn) {
      editTotalBtn.addEventListener("click", () => {
        totalOverride.innerHTML = `
          <input type="number" class="total-input" min="1" value="${total}" />
          <button class="total-save secondary">Set</button>
        `;
        totalOverride.querySelector(".total-save").addEventListener("click", () => {
          saveTotal(totalOverride.querySelector(".total-input").value);
        });
      });
    }

    card.querySelector(".watched-toggle").addEventListener("click", () => {
      if (isCompleted) {
        saveEntry({
          ...entry,
          status: IN_PROGRESS_STATUS[entry.mediaType],
          progress: 0,
        });
      } else {
        const updates = { status: "COMPLETED" };
        if (total) updates.progress = total;
        saveEntry({ ...entry, ...updates });
      }
    });

    card.querySelectorAll(".star").forEach((star) => {
      star.addEventListener("click", () => {
        saveEntry({ ...entry, score: Number(star.dataset.value) });
      });
    });

    card.querySelector(".notes").addEventListener("blur", (e) => {
      saveEntry({ ...entry, notes: e.target.value });
    });

    card.querySelector(".remove-btn").addEventListener("click", async () => {
      const confirmed = await confirmAction(`Remove "${entry.title}" from your list?`);
      if (confirmed) {
        deleteEntry(currentUser.uid, entry.mediaType, entry.anilistId)
          .then(() => showToast(`Removed "${entry.title}"`))
          .catch(console.error);
      }
    });

    els.list.appendChild(card);
  });
}

function saveEntry(entry, toastMessage = "Saved") {
  upsertEntry(currentUser.uid, entry)
    .then(() => showToast(toastMessage))
    .catch(console.error);
}

// --- Search ---

function openSearchDropdown() {
  els.searchDropdown.hidden = false;
}
function closeSearchDropdown() {
  els.searchDropdown.hidden = true;
}

els.searchInput.addEventListener("input", () => {
  clearTimeout(searchDebounce);
  const term = els.searchInput.value.trim();
  if (!term) {
    closeSearchDropdown();
    els.searchStatus.hidden = true;
    els.searchResults.innerHTML = "";
    return;
  }
  searchDebounce = setTimeout(() => runSearch(term), 350);
});

// Re-open the dropdown when refocusing a search that already has something to show.
els.searchInput.addEventListener("focus", () => {
  if (els.searchResults.children.length > 0 || !els.searchStatus.hidden) {
    openSearchDropdown();
  }
});

// Click anywhere outside the search box closes the dropdown without losing the results.
document.addEventListener("click", (e) => {
  if (!els.searchDropdown.hidden && !els.searchWrap.contains(e.target)) {
    closeSearchDropdown();
  }
});

async function runSearch(term) {
  openSearchDropdown();
  els.searchStatus.hidden = false;
  els.searchStatus.textContent = "Searching…";
  els.searchResults.innerHTML = "";

  let results;
  try {
    results = await searchMedia(term, currentMedia);
  } catch (err) {
    console.error(err);
    els.searchStatus.textContent = "Search failed — try again.";
    return;
  }

  if (results.length === 0) {
    els.searchStatus.textContent = "No results.";
    return;
  }
  els.searchStatus.hidden = true;
  lastSearchResults = results;
  renderSearchResults(results);
}

function renderSearchResults(results) {
  els.searchResults.innerHTML = "";
  results.forEach((media) => {
    const title = media.title.english ?? media.title.romaji;
    const alreadyAdded = entries.some((e) => e.anilistId === media.id);

    const finalizedTotal = currentMedia === "ANIME" ? media.episodes ?? null : media.chapters ?? null;
    // AniList leaves episodes/chapters null until a title finishes — for anime still
    // airing, fall back to how many episodes have aired so far as a live estimate.
    const airedEpisodes = media.nextAiringEpisode?.episode ? media.nextAiringEpisode.episode - 1 : null;
    const isEstimatedTotal = currentMedia === "ANIME" && finalizedTotal == null && airedEpisodes > 0;
    const addTotal = finalizedTotal ?? (isEstimatedTotal ? airedEpisodes : null);

    const unitLabel = UNIT_LABEL[currentMedia];
    const metaParts = [
      FORMAT_LABEL[media.format] ?? null,
      media.startDate?.year ?? null,
      finalizedTotal ? `${finalizedTotal} ${unitLabel}${finalizedTotal === 1 ? "" : "s"}` : null,
    ].filter(Boolean);
    const genres = (media.genres ?? []).filter((g) => showNsfw || g !== "Hentai").slice(0, 3);

    const card = document.createElement("article");
    card.className = `result-card${alreadyAdded ? " already-added" : ""}`;
    card.innerHTML = `
      <img src="${media.coverImage.large}" alt="" class="cover" />
      <div>
        <h5>${title}</h5>
        ${metaParts.length ? `<p class="result-meta text-muted">${metaParts.join(" · ")}</p>` : ""}
        ${
          genres.length
            ? `<div class="result-genres">${genres.map((g) => `<span class="genre-tag">${g}</span>`).join("")}</div>`
            : ""
        }
        <button class="add-btn" ${alreadyAdded ? "disabled" : ""}>
          ${alreadyAdded ? "✓ In your list" : "Add to list"}
        </button>
      </div>
    `;
    if (!alreadyAdded) {
      card.querySelector(".add-btn").addEventListener("click", (e) => {
        saveEntry(
          {
            anilistId: media.id,
            mediaType: currentMedia,
            title,
            coverImage: media.coverImage.large,
            totalUnits: addTotal,
            totalUnitsEstimated: isEstimatedTotal,
            status: DEFAULT_STATUS[currentMedia],
            progress: 0,
            score: 0,
            notes: "",
          },
          `Added "${title}" to your list`
        );
        // Update this one card in place instead of closing the dropdown —
        // lets you keep adding several titles from the same search.
        card.classList.add("already-added");
        const btn = e.currentTarget;
        btn.disabled = true;
        btn.textContent = "✓ In your list";
      });
    }
    els.searchResults.appendChild(card);
  });
}
