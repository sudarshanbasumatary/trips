#!/usr/bin/env node
import fs from "node:fs";
import path from "node:path";

const ROOT = process.cwd();
const OUT_DIR = path.join(ROOT, "_site");

const IGNORED_DIRS = new Set([
  ".git",
  ".github",
  "_site",
  "dist",
  "node_modules",
  "scripts",
  "secrets",
  "private",
  "bookings",
  "tickets",
]);

const ROOT_ALLOWLIST = [
  "index.html",
  "404.html",
  "robots.txt",
  ".nojekyll",
  "CNAME",
  "favicon.ico",
  "favicon.svg",
];

const TRIP_ALLOWED_EXTENSIONS = new Set([
  ".html",
  ".css",
  ".js",
  ".svg",
  ".png",
  ".jpg",
  ".jpeg",
  ".webp",
  ".ico",
  ".json",
]);

const TRIP_ALLOWED_FILENAMES = new Set(["index.html", "robots.txt"]);

function findTripDirs() {
  return fs
    .readdirSync(ROOT, { withFileTypes: true })
    .filter((entry) => {
      if (!entry.isDirectory()) return false;
      if (entry.name.startsWith(".") || IGNORED_DIRS.has(entry.name)) return false;
      return fs.existsSync(path.join(ROOT, entry.name, "index.html"));
    })
    .map((entry) => entry.name)
    .sort();
}

function copyTripDir(srcDir, destDir) {
  fs.mkdirSync(destDir, { recursive: true });
  let copied = 0;

  for (const entry of fs.readdirSync(srcDir, { withFileTypes: true })) {
    if (entry.name.startsWith(".")) continue;
    const srcPath = path.join(srcDir, entry.name);
    const destPath = path.join(destDir, entry.name);

    if (entry.isDirectory()) {
      copied += copyTripDir(srcPath, destPath);
      continue;
    }

    const ext = path.extname(entry.name).toLowerCase();
    if (TRIP_ALLOWED_FILENAMES.has(entry.name) || TRIP_ALLOWED_EXTENSIONS.has(ext)) {
      fs.copyFileSync(srcPath, destPath);
      copied++;
    }
  }

  return copied;
}

fs.rmSync(OUT_DIR, { recursive: true, force: true });
fs.mkdirSync(OUT_DIR, { recursive: true });

const copiedFiles = [];

for (const filename of ROOT_ALLOWLIST) {
  const src = path.join(ROOT, filename);
  if (fs.existsSync(src)) {
    fs.copyFileSync(src, path.join(OUT_DIR, filename));
    copiedFiles.push(filename);
  }
}

const tripDirs = findTripDirs();
if (tripDirs.length === 0) {
  console.error("ERROR: No trip directories containing index.html were found.");
  process.exit(1);
}

for (const trip of tripDirs) {
  const count = copyTripDir(path.join(ROOT, trip), path.join(OUT_DIR, trip));
  copiedFiles.push(`${trip}/ (${count} files)`);
}

console.log(`Built _site/ with allowlisted static assets: ${copiedFiles.join(", ")}`);
