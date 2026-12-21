#!/usr/bin/env node
import fs from "node:fs";
import path from "node:path";
import vm from "node:vm";

const ROOT = process.cwd();
const OUT_DIR = path.join(ROOT, "_site");
const CHECK_DIST = process.argv.includes("--check-dist");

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

const errors = [];
const passes = [];

function pass(msg) {
  passes.push(msg);
}

function fail(msg) {
  errors.push(msg);
}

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

function checkRobotsTxt(filePath, label) {
  if (!fs.existsSync(filePath)) {
    fail(`${label}: missing robots.txt`);
    return;
  }
  const content = fs.readFileSync(filePath, "utf8");
  const hasAgent = /^User-agent:\s*\*\s*$/m.test(content);
  const hasDisallow = /^Disallow:\s*\/\s*$/m.test(content);
  if (hasAgent && hasDisallow) {
    pass(`${label}: robots.txt blocks all crawlers`);
  } else {
    fail(`${label}: robots.txt must contain "User-agent: *" and "Disallow: /"`);
  }
}

function checkHtmlPrivacyAndOffline(html, label) {
  if (/<meta\s+name=["']robots["']\s+content=["']noindex,\s*nofollow["']\s*\/?>/i.test(html)) {
    pass(`${label}: has <meta name="robots" content="noindex, nofollow" />`);
  } else {
    fail(`${label}: missing <meta name="robots" content="noindex, nofollow" />`);
  }

  if (/<meta\s+name=["']referrer["']\s+content=["']no-referrer["']\s*\/?>/i.test(html)) {
    pass(`${label}: has <meta name="referrer" content="no-referrer" />`);
  } else {
    fail(`${label}: missing <meta name="referrer" content="no-referrer" />`);
  }

  if (/<script[^>]+src=["'](?:https?:)?\/\//i.test(html)) {
    fail(`${label}: external <script src> detected (breaks offline-first rule)`);
  }
  if (/<link[^>]+href=["'](?:https?:)?\/\//i.test(html)) {
    fail(`${label}: external <link href> detected (breaks offline-first rule)`);
  }
  if (/@import\s+url\(["']?(?:https?:)?\/\//i.test(html)) {
    fail(`${label}: external CSS @import detected (breaks offline-first rule)`);
  }

  const targetBlankLinks = html.match(/<a\b[^>]*target=["']_blank["'][^>]*>/gi) || [];
  for (const tag of targetBlankLinks) {
    const relMatch = tag.match(/rel=["']([^"']+)["']/i);
    const relTokens = relMatch ? relMatch[1].toLowerCase().split(/\s+/) : [];
    if (!relTokens.includes("noopener") || !relTokens.includes("noreferrer")) {
      fail(`${label}: external link ${tag} must include rel="noopener noreferrer"`);
    }
  }
}

function checkPiiGuardrails(content, label) {
  const checks = [
    { name: "email address", regex: /[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}/ },
    { name: "Indian mobile number", regex: /\b(?:\+91[\s-]?)?[6-9]\d{9}\b/ },
    {
      name: "vehicle registration plate",
      regex:
        /\b(?:AN|AP|AR|AS|BR|CG|CH|DD|DL|DN|GA|GJ|HP|HR|JH|JK|KA|KL|LA|LD|MH|ML|MN|MP|MZ|NL|OD|PB|PY|RJ|SK|TN|TR|TS|UK|UP|WB)[\s-]?\d{2}[\s-]?[A-Z]{1,2}[\s-]?\d{4}\b/,
    },
    { name: "IRCTC PNR number", regex: /\bPNR\s*[:#-]?\s*\d{10}\b/i },
    { name: "Aadhaar-like 12-digit ID", regex: /\b\d{4}[\s-]\d{4}[\s-]\d{4}\b/ },
    { name: "PAN-like identifier", regex: /\b[A-Z]{5}\d{4}[A-Z]\b/ },
    { name: "private key block", regex: /-----BEGIN [A-Z ]*PRIVATE KEY-----/ },
  ];

  let foundAny = false;
  for (const { name, regex } of checks) {
    const match = content.match(regex);
    if (match) {
      foundAny = true;
      fail(`${label}: potential PII/secret detected (${name}: "${match[0]}")`);
    }
  }

  if (!foundAny) {
    pass(`${label}: passed PII/secrets guardrail scan`);
  }
}

function extractInlineScripts(html) {
  const scripts = [];
  const regex = /<script(?![^>]*\bsrc=)[^>]*>([\s\S]*?)<\/script>/gi;
  let match;
  while ((match = regex.exec(html)) !== null) {
    scripts.push(match[1]);
  }
  return scripts;
}

function makeMockElement() {
  return {
    textContent: "",
    innerHTML: "",
    href: "",
    checked: false,
    dataset: {},
    style: {},
    classList: {
      add() {},
      remove() {},
      toggle() {},
    },
    addEventListener() {},
    querySelectorAll() {
      return [];
    },
  };
}

function verifyItineraryScript(scriptCode, label) {
  try {
    // eslint-disable-next-line no-new-func
    new Function(scriptCode);
    pass(`${label}: inline <script> compiled with zero syntax errors`);
  } catch (err) {
    fail(`${label}: inline <script> syntax error: ${err.message}`);
    return;
  }

  const hasItineraryMarkers =
    /\bPRESETS\b/.test(scriptCode) &&
    /\bITINERARY\b/.test(scriptCode) &&
    /\bbuildPlanHash\b/.test(scriptCode) &&
    /\breadHashPlan\b/.test(scriptCode);

  if (!hasItineraryMarkers) return;

  const mockWindow = {
    location: {
      hash: "",
      origin: "https://example.github.io",
      pathname: "/trips/test/",
      href: "https://example.github.io/trips/test/",
    },
    prompt() {
      return null;
    },
    print() {},
  };

  const storage = new Map();
  const sandbox = {
    window: mockWindow,
    document: {
      getElementById() {
        return makeMockElement();
      },
      querySelectorAll() {
        return [];
      },
    },
    localStorage: {
      getItem(k) {
        return storage.has(k) ? storage.get(k) : null;
      },
      setItem(k, v) {
        storage.set(k, String(v));
      },
    },
    history: {
      replaceState(_state, _title, url) {
        if (typeof url === "string" && url.startsWith("#")) {
          mockWindow.location.hash = url;
        }
      },
    },
    navigator: {
      clipboard: {
        async writeText() {},
      },
    },
    URLSearchParams,
    structuredClone,
    setTimeout,
    clearTimeout,
    console,
  };

  const wrapped = `${scriptCode}\n;globalThis.__verifyExports = { PRESETS, ITINERARY, buildPlanHash, readHashPlan };`;
  const context = vm.createContext(sandbox);

  try {
    vm.runInContext(wrapped, context, { timeout: 2000 });
  } catch (err) {
    fail(`${label}: inline <script> runtime error in verification sandbox: ${err.message}`);
    return;
  }

  const { PRESETS, ITINERARY, buildPlanHash, readHashPlan } = sandbox.__verifyExports || {};
  if (!Array.isArray(PRESETS) || !ITINERARY || typeof buildPlanHash !== "function" || typeof readHashPlan !== "function") {
    fail(`${label}: expected PRESETS, ITINERARY, buildPlanHash, and readHashPlan`);
    return;
  }

  // 1. Validate all PRESETS reference valid ITINERARY day option keys
  for (const preset of PRESETS) {
    if (!preset || typeof preset.config !== "object") {
      fail(`${label}: invalid preset entry`);
      continue;
    }
    for (const [key, val] of Object.entries(preset.config)) {
      if (!/^day\d+$/.test(key)) continue;
      const dayObj = ITINERARY[key];
      if (!dayObj || !dayObj.options || !Object.prototype.hasOwnProperty.call(dayObj.options, val)) {
        fail(`${label}: preset "${preset.id}" references invalid option "${val}" for ${key}`);
      }
    }
  }
  pass(`${label}: all ${PRESETS.length} PRESETS reference valid ITINERARY option keys`);

  // 2. Round-trip buildPlanHash / readHashPlan for every preset
  for (const preset of PRESETS) {
    const hash = buildPlanHash(preset.config);
    mockWindow.location.hash = hash;
    const decoded = readHashPlan();
    if (!decoded) {
      fail(`${label}: readHashPlan returned null for preset "${preset.id}" hash "${hash}"`);
      continue;
    }
    for (const [key, expected] of Object.entries(preset.config)) {
      if (decoded[key] !== expected) {
        fail(
          `${label}: hash round-trip mismatch for preset "${preset.id}" key "${key}" (expected ${JSON.stringify(expected)}, got ${JSON.stringify(decoded[key])})`
        );
      }
    }
  }
  pass(`${label}: buildPlanHash / readHashPlan round-trip verified across all presets`);

  // 3. Invalid hash handling
  mockWindow.location.hash = "";
  if (readHashPlan() !== null) {
    fail(`${label}: readHashPlan should return null for empty hash`);
  }

  mockWindow.location.hash = "#d1=nonexistent&d2=__proto__&d3=invalid&d4=bad&foo=bar";
  if (readHashPlan() !== null) {
    fail(`${label}: readHashPlan should ignore invalid keys/values and return null`);
  }

  mockWindow.location.hash = "#d1=invalid&g=1&d2=primary";
  const partial = readHashPlan();
  if (!partial || "day1" in partial || partial.day1Gudalur !== true || partial.day2 !== "primary") {
    fail(`${label}: readHashPlan failed partial valid/invalid hash check`);
  } else {
    pass(`${label}: readHashPlan safely ignores invalid hash values`);
  }
}

function walkFiles(dir, baseDir = dir) {
  const results = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    const rel = path.relative(baseDir, full);
    if (entry.isDirectory()) {
      results.push(...walkFiles(full, baseDir));
    } else {
      results.push(rel);
    }
  }
  return results;
}

// --- Root checks ---
checkRobotsTxt(path.join(ROOT, "robots.txt"), "root");

if (fs.existsSync(path.join(ROOT, ".nojekyll"))) {
  pass("root: .nojekyll present");
} else {
  fail("root: missing .nojekyll");
}

for (const rootPage of ["index.html", "404.html"]) {
  const pagePath = path.join(ROOT, rootPage);
  if (!fs.existsSync(pagePath)) {
    fail(`root: missing ${rootPage}`);
    continue;
  }
  const html = fs.readFileSync(pagePath, "utf8");
  checkHtmlPrivacyAndOffline(html, rootPage);
  checkPiiGuardrails(html, rootPage);
  for (const script of extractInlineScripts(html)) {
    verifyItineraryScript(script, rootPage);
  }
}

// --- Trip directory checks ---
const tripDirs = findTripDirs();
if (tripDirs.length === 0) {
  fail("root: no trip directories with index.html found");
}

for (const trip of tripDirs) {
  const tripPath = path.join(ROOT, trip);
  const indexPath = path.join(tripPath, "index.html");
  const html = fs.readFileSync(indexPath, "utf8");

  checkRobotsTxt(path.join(tripPath, "robots.txt"), trip);
  checkHtmlPrivacyAndOffline(html, `${trip}/index.html`);
  checkPiiGuardrails(html, `${trip}/index.html`);

  const scripts = extractInlineScripts(html);
  for (const script of scripts) {
    verifyItineraryScript(script, `${trip}/index.html`);
  }
}

// --- Optional _site/ artifact audit ---
if (CHECK_DIST) {
  if (!fs.existsSync(OUT_DIR)) {
    fail("_site/: build output directory does not exist (run node scripts/build-site.mjs first)");
  } else {
    const distFiles = walkFiles(OUT_DIR);
    for (const rel of distFiles) {
      const lower = rel.toLowerCase();
      if (lower.endsWith(".md") || lower.endsWith(".pdf") || lower.endsWith(".pkpass")) {
        fail(`_site/: forbidden file leaked into build output: ${rel}`);
      }
      if (rel.startsWith("scripts" + path.sep) || rel.startsWith(".github" + path.sep)) {
        fail(`_site/: internal directory leaked into build output: ${rel}`);
      }
    }

    const requiredDist = [
      ".nojekyll",
      "robots.txt",
      "index.html",
      "404.html",
      ...tripDirs.flatMap((t) => [path.join(t, "index.html"), path.join(t, "robots.txt")]),
    ];

    for (const req of requiredDist) {
      if (!fs.existsSync(path.join(OUT_DIR, req))) {
        fail(`_site/: missing required published file: ${req}`);
      }
    }

    if (errors.length === 0) {
      pass(`_site/: verified ${distFiles.length} publishable files with zero leaked docs/secrets`);
    }
  }
}

// --- Report ---
for (const msg of passes) {
  console.log(`PASS  ${msg}`);
}
for (const msg of errors) {
  console.error(`FAIL  ${msg}`);
}

console.log(`\nSummary: ${passes.length} passed, ${errors.length} failed.`);
if (errors.length > 0) {
  process.exit(1);
}
