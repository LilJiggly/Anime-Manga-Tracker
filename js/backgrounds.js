// Background picker options.
//
// To add a new background: drop the image file into images/backgrounds/,
// then add its filename to this list. The picker label is generated
// automatically from the filename — use dashes or underscores between
// words (e.g. "cherry-blossoms.jpg" becomes "Cherry Blossoms").

export const BACKGROUND_FILES = [
  "background0.png",
  "background1.png",
  "background2.jpg",
  "background3.png",
  "background4.jpg",
  "background5.jpg",
  "background6.jpg",
  "background7.jpg",
  "background8.jpg",
  "background9.jpg",
  "background10.jpg",
  "background11.jpg",
  // "background12.jpg",
];

export function backgroundLabel(filename) {
  const name = filename.replace(/\.[^.]+$/, "");
  return name.replace(/[-_]+/g, " ").replace(/\b\w/g, (c) => c.toUpperCase());
}
