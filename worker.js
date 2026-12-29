import "dotenv/config";
import fs from "fs";
import express from "express";
import cors from "cors";
import { getStreamUrl } from "./b2-client.js";

const app = express();
const PORT = process.env.PORT || 3001;
const CATALOG_PATH = "./catalog.json";

app.set("trust proxy", true);
app.use(cors());
app.use(express.json());

function loadCatalog() {
    return JSON.parse(fs.readFileSync(CATALOG_PATH, "utf-8"));
}

function saveCatalog(catalog) {
    fs.writeFileSync(CATALOG_PATH, JSON.stringify(catalog, null, 2));
}

// Health check for Cloudflare Worker load balancer & Render
app.get("/health", (req, res) => {
    res.json({
        status: "ok",
        worker: process.env.WORKER_NAME || "worker-1",
        timestamp: new Date().toISOString(),
    });
});

// Get full movie catalog
app.get("/movies", (req, res) => {
    const catalog = loadCatalog();
    res.json(catalog);
});

// Stream a movie based on Hot/Cold tier
app.get("/stream/:id", async (req, res) => {
    try {
        const catalog = loadCatalog();
        const movie = catalog.find((m) => m.id === req.params.id);

        if (!movie) {
            return res.status(404).json({ error: "Movie not found" });
        }

        // Update LRU metadata
        movie.play_count = (movie.play_count || 0) + 1;
        movie.last_watched_at = new Date().toISOString();
        saveCatalog(catalog);

        // Hot Tier -> Backblaze B2 presigned S3 URL
        if (movie.tier === "hot" && movie.b2_key) {
            const url = await getStreamUrl(movie.b2_key, 3600);
            return res.json({
                id: movie.id,
                title: movie.title,
                tier: "hot",
                quality: "1080p",
                stream_url: url,
            });
        }

        // Cold Tier -> built-in TeraBox HLS playlist proxy
        if (movie.terabox_path) {
            const baseUrl = `${req.protocol}://${req.get("host")}`;
            return res.json({
                id: movie.id,
                title: movie.title,
                tier: "cold",
                quality: "480p",
                stream_url: `${baseUrl}/proxy/terabox/${movie.id}`,
            });
        }

        return res.status(404).json({ error: "No stream source configured for this movie" });
    } catch (err) {
        console.error("Stream error:", err);
        res.status(500).json({ error: "Failed to generate stream URL" });
    }
});

// 1. Proxy TeraBox m3u8 playlist and rewrite segment URLs through /proxy/segment
app.get