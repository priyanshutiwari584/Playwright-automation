import { chromium } from "playwright";
import fs from "fs";
import path from "path";
import dotenv from "dotenv";

dotenv.config();

const MAX_RETRIES = 3;
const DOWNLOAD_DIR = process.env.DOWNLOAD_DIR || "./downloads";

// 👉 Add repos here
const REPOS = [
  "https://github.com/priyanshutiwari584/Nest-Microservice",
  "https://github.com/aniket-kumar-ramteke/optimotion",
  "https://github.com/warlock1729/optimotion-ionic",
];

// -------------------- UTIL --------------------

async function retry(fn, retries = MAX_RETRIES, label = "Task") {
  for (let attempt = 1; attempt <= retries; attempt++) {
    try {
      console.log(`🔁 ${label} (Attempt ${attempt})`);
      return await fn();
    } catch (err) {
      console.error(`❌ ${label} failed (Attempt ${attempt}): ${err.message}`);
      if (attempt === retries) throw err;
      await new Promise((res) => setTimeout(res, 2000));
    }
  }
}

// -------------------- SETUP --------------------

function ensureDownloadDir() {
  if (!fs.existsSync(DOWNLOAD_DIR)) {
    fs.mkdirSync(DOWNLOAD_DIR);
  }
}

// -------------------- LOGIN CHECK --------------------

async function ensureLoggedIn(page) {
  await page.goto("https://github.com/", { waitUntil: "domcontentloaded" });

  const isLoggedIn = await page
    .locator('img[alt*="Priyanshutiwari"]')
    .isVisible()
    .catch(() => false);

  if (!isLoggedIn) {
    console.log("🔐 Not logged in. Please login (2FA)...");

    await page.goto("https://github.com/login", {
      waitUntil: "domcontentloaded",
    });

    await page.pause({ timeout: 60000 }); // 👈 YOU login manually

    // 🔥 WAIT until login actually completes
    await page.waitForSelector('img[alt*="Priyanshutiwari"]');

    console.log("✅ Login successful & session stored");
  } else {
    console.log("✅ Already logged in");
  }
}

// -------------------- SESSION WARMUP --------------------

async function warmUpSession(page) {
  await page.goto("https://github.com/", { waitUntil: "domcontentloaded" });

  // Wait for avatar (indicates logged in)
  await page.waitForSelector('img[alt*="Priyanshutiwari"]', { timeout: 15000 });

  console.log("🔥 Session warmed up");
}

// -------------------- ENSURE REPO ACCESS --------------------

async function ensureRepoAccess(page, repoUrl) {
  await page.goto(repoUrl);

  await page.waitForTimeout(5000);

  // If redirected → not authenticated
  if (page.url().includes("login")) {
    console.log("⚠️ Not authenticated. Re-login required");

    await ensureLoggedIn(page);

    await page.goto(repoUrl);
  }

  // Ensure repo actually loaded
  await page.waitForSelector('button[id="_R_3idajal1d_"]', {
    timeout: 15000,
  });
}

// -------------------- DOWNLOAD --------------------

async function downloadRepoZip(page, repoUrl) {
  await ensureRepoAccess(page, repoUrl);

  // Wait until repo UI loads
  await page.waitForSelector('button[id="_R_3idajal1d_"]', {
    timeout: 15000,
  });

  await page.click('button[id="_R_3idajal1d_"]');

  const [download] = await Promise.all([
    page.waitForEvent("download"),
    page.click("text=Download ZIP"),
  ]);

  const filePath = path.join(DOWNLOAD_DIR, download.suggestedFilename());

  await download.saveAs(filePath);

  console.log(`✅ Downloaded: ${filePath}`);
}

// -------------------- PROCESS --------------------

async function processRepo(page, repoUrl) {
  return retry(
    async () => {
      console.log(`📦 Processing: ${repoUrl}`);
      await downloadRepoZip(page, repoUrl);
    },
    MAX_RETRIES,
    `Download ${repoUrl}`,
  );
}

// -------------------- MAIN --------------------

async function main() {
  ensureDownloadDir();

  // ✅ Persistent session (best for 2FA)
  const context = await chromium.launchPersistentContext("./user-data", {
    headless: false,
    acceptDownloads: true,
  });

  try {
    const page = await context.newPage();

    // Step 1: Ensure login
    await ensureLoggedIn(page);

    // Step 2: Warm session (VERY IMPORTANT)
    await warmUpSession(page);

    // Step 3: Process repos
    for (const repo of REPOS) {
      try {
        await processRepo(page, repo);
      } catch (err) {
        console.error(`🚫 Skipping repo after retries: ${repo}`);
      }
    }
  } catch (err) {
    console.error("🔥 Fatal Error:", err);
  } finally {
    await context.close();
    console.log("🛑 Browser closed");
  }
}

main();
