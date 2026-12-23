import fs from "fs";
import { getBucketUsageBytes, deleteFromB2 } from "./b2-client.js";

const CATALOG_PATH = "./catalog.json";
// Default cap: 8 GB (leaves a 2 GB safety buffer inside B2's 10 GB free tier)
const MAX_HOT_BYTES = Number(process.env.MAX_HOT_BYTES || 8 * 1024 * 1024 * 1024);

function loadCatalog() {
    return JSON.parse(fs.readFileSync(CATALOG_PATH, "utf-8"));
}

function saveCatalog(catalog) {
    fs.writeFileSync(CATALOG_PATH, JSON.stringify(catalog, null, 2));
}

async function runEviction() {
    let usedBytes = await getBucketUsageBytes();
    console.log(`Hot Tier usage: ${usedBytes} / ${MAX_HOT_BYTES} bytes`);

    if (usedBytes <= MAX_HOT_BYTES) {
        console.log("Under threshold. No eviction needed.");
        return;
    }

    const catalog = loadCatalog();

    // Sort hot movies oldest-watched first (LRU: Least Recently Used)
    const hotMovies = catalog
        .filter((m) => m.tier === "hot" && m.b2_key)
        .sort((a, b) => new Date(a.last_watched_at) - new Date(b.last_watched_at));

    for (const movie of hotMovies) {
        if (usedBytes <= MAX_HOT_BYTES) break;

        console.log(`Evicting "${movie.title}" (${movie.b2_key}) -> Cold Tier (TeraBox)...`);

        // Hook for later: ensure file exists in TeraBox before deleting from B2
        await deleteFromB2(movie.b2_key);

        // Update metadata to Cold Tier
        movie.tier = "cold";
        movie.b2_key = null;
        usedBytes -= movie.size_bytes;

        saveCatalog(catalog);
        console.log(`Evicted "${movie.title}". Estimated remaining: ${Math.max(0, usedBytes)} bytes`);
    }
}

runEviction().catch(console.error);