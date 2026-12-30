import "dotenv/config";
import fs from "fs";
import express from "express";
import cors from "cors";
import { getStreamUrl, deleteFile } from "./b2-client.js";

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
app.get("/proxy/terabox/:id", async (req, res) => {
    try {
        const catalog = loadCatalog();
        const movie = catalog.find((m) => m.id === req.params.id);

        if (!movie || !movie.terabox_path) {
            return res.status(404).send("Movie or TeraBox path not found");
        }

        const playlistUrl =
            `https://dm.1024terabox.com/api/streaming` +
            `?path=${encodeURIComponent(movie.terabox_path)}` +
            `&app_id=250528&clienttype=0&type=M3U8_FLV_264_480&vip=0`;

        const response = await fetch(playlistUrl, {
            headers: {
                Cookie: process.env.TERABOX_COOKIE || "",
                "User-Agent": "Mozilla/5.0",
                Referer: "https://dm.1024terabox.com/",
            },
        });

        if (!response.ok) {
            return res
                .status(response.status)
                .send(`TeraBox responded with ${response.status}`);
        }

        const body = await response.text();

        if (!body.trim().startsWith("#EXTM3U")) {
            res.setHeader("Content-Type", "application/json");
            return res.status(502).send(body);
        }

        // Rewrite every TeraBox segment URL so it goes through our CORS-enabled proxy
        const baseUrl = `${req.protocol}://${req.get("host")}`;
        const rewritten = body.replace(/^(https:\/\/.+)$/gm, (segmentUrl) => {
            return `${baseUrl}/proxy/segment?url=${encodeURIComponent(segmentUrl.trim())}`;
        });

        res.setHeader("Content-Type", "application/vnd.apple.mpegurl");
        res.setHeader("Access-Control-Allow-Origin", "*");
        return res.send(rewritten);
    } catch (err) {
        console.error("TeraBox proxy error:", err);
        res.status(500).send("Failed to fetch TeraBox playlist");
    }
});

// 2. Proxy individual TeraBox .ts video segments with Referer + Cookie + CORS
app.get("/proxy/segment", async (req, res) => {
    try {
        const segmentUrl = req.query.url;
        if (!segmentUrl || !segmentUrl.startsWith("https://")) {
            return res.status(400).send("Invalid segment URL");
        }

        const upstream = await fetch(segmentUrl, {
            headers: {
                Cookie: process.env.TERABOX_COOKIE || "",
                "User-Agent": "Mozilla/5.0",
                Referer: "https://dm.1024terabox.com/",
            },
        });

        if (!upstream.ok) {
            return res.status(upstream.status).send(`Segment fetch failed: ${upstream.status}`);
        }

        res.setHeader("Access-Control-Allow-Origin", "*");
        res.setHeader("Content-Type", upstream.headers.get("content-type") || "video/mp2t");

        const buffer = Buffer.from(await upstream.arrayBuffer());
        return res.send(buffer);
    } catch (err) {
        console.error("Segment proxy error:", err);
        res.status(500).send("Failed to proxy video segment");
    }
});
app.post("/admin/evict", async (req, res) => {
    try {
        const auth = req.headers.authorization;
        if (!process.env.ADMIN_SECRET || auth !== `Bearer ${process.env.ADMIN_SECRET}`) {
            return res.status(401).json({ error: "Unauthorized" });
        }

        const { b2_key } = req.body;
        if (!b2_key) {
            return res.status(400).json({ error: "b2_key is required" });
        }

        await deleteFile(b2_key);
        return res.json({ status: "deleted", b2_key });
    } catch (err) {
        console.error("B2 eviction error:", err);
        return res.status(500).json({ error: "Failed to delete file from B2", detail: err.message });
    }
});
app.listen(PORT, () => {
    console.log(`Lesflix worker listening on http://localhost:${PORT}`);
});