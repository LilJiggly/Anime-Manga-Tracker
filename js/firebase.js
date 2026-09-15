// Firebase init, auth, and Firestore data access for the tracker.
// Fill in firebaseConfig below with your own project's values
// (Firebase Console → Project settings → General → Your apps → SDK setup and configuration).

import { initializeApp } from "https://www.gstatic.com/firebasejs/10.13.2/firebase-app.js";
import {
  getAuth,
  GoogleAuthProvider,
  signInWithPopup,
  signOut,
  onAuthStateChanged,
} from "https://www.gstatic.com/firebasejs/10.13.2/firebase-auth.js";
import {
  getFirestore,
  collection,
  doc,
  setDoc,
  deleteDoc,
  onSnapshot,
  query,
  where,
} from "https://www.gstatic.com/firebasejs/10.13.2/firebase-firestore.js";

const firebaseConfig = {
  apiKey: "AIzaSyCUpw9_QTXz4ydZ8RSiWiicZDyItzjIJ08",
  authDomain: "anime-manga-tracker-30fdb.firebaseapp.com",
  projectId: "anime-manga-tracker-30fdb",
  storageBucket: "anime-manga-tracker-30fdb.firebasestorage.app",
  messagingSenderId: "782355167613",
  appId: "1:782355167613:web:d827dcceb081578edcb414",
};

const app = initializeApp(firebaseConfig);
const auth = getAuth(app);
const db = getFirestore(app);

export function login() {
  return signInWithPopup(auth, new GoogleAuthProvider());
}

export function logout() {
  return signOut(auth);
}

export function watchAuth(callback) {
  return onAuthStateChanged(auth, callback);
}

// Entries live at users/{uid}/entries/{entryId}, where entryId is the
// AniList media id prefixed with its media type so an anime and a manga
// can never collide (e.g. "ANIME-101922").
function entryId(mediaType, anilistId) {
  return `${mediaType}-${anilistId}`;
}

export function watchList(uid, mediaType, callback) {
  const entriesRef = collection(db, "users", uid, "entries");
  const q = query(entriesRef, where("mediaType", "==", mediaType));
  return onSnapshot(q, (snapshot) => {
    const entries = snapshot.docs.map((d) => d.data());
    callback(entries);
  });
}

export function upsertEntry(uid, entry) {
  const id = entryId(entry.mediaType, entry.anilistId);
  const ref = doc(db, "users", uid, "entries", id);
  return setDoc(ref, entry, { merge: true });
}

export function deleteEntry(uid, mediaType, anilistId) {
  const id = entryId(mediaType, anilistId);
  const ref = doc(db, "users", uid, "entries", id);
  return deleteDoc(ref);
}
