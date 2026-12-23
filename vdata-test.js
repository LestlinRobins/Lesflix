const express = require('express');
const https = require('https');
const { URL } = require('url');

const app = express();
const PORT = 3000;

// Your working TeraBox streaming API URL
const PLAYLIST_URL =
    'https://dm.1024terabox.com/api/streaming?path=%2FOther%20Mommy%20(2026)%20%5B1080p%5D%20%5BWEBRip%5D%20%5B5.1%5D%20%5BYTS.GG%20-%20YTS.BZ%5D%2FOther.Mommy.2026.1080p.WEBRip.x264.AAC5.1-%5BYTS.GG%20-%20YTS.BZ%5D.mp4&app_id=250528&clienttype=0&type=M3U8_FLV_264_480&vip=0';

const HEADERS = {
    'User-Agent':
        'Mozilla/5.0 (Windows NT 10.0; Win64; x64; rv:162.0) Gecko/20100101 Firefox/162.0',
    Referer: 'https://www.1024terabox.com/',
    Cookie:
        'ndus=YvzYK3KteHuiXVSwWcGvJx8xMb_Vs910xUOX2bGN; ndut_fmt=E873E5429F8C6760A8100E77E60198F88A109D4851280FB6E9981B5EC234892E',
};

const agent = new https.Agent({ keepAlive: true, maxSockets: 16 });

// Helper to fetch text/redirects using Node's built-in https
function fetchText(targetUrl, redirects = 0) {
    return new Promise((resolve, reject) => {
        if (redirects > 5) return reject(new Error('Too many redirects'));
        https
            .get(targetUrl, { headers: HEADERS, agent }, (res) => {
                if ([301, 302, 303, 307, 308].includes(res.statusCode) && res.headers.location) {
                    const next = new URL(res.headers.location, targetUrl).toString();
                    res.resume();
                    return resolve(fetchText(next, redirects + 1));
                }
                let data = '';
                res.on('data', (chunk) => (data += chunk));
                res.on('end', () => resolve({ status: res.statusCode, body: data }));
            })
            .on('error', reject);
    });
}

// 1. Serve a simple HTML player using hls.js
app.get('/', (req, res) => {
    res.send(`<!DOCTYPE html>
<html>
<head>
  <meta charset="utf-8" />
  <title>Lesflix HLS Stream Test</title>
  <script src="https://cdn.jsdelivr.net/npm/hls.js@latest"></script>
  <style>
    body { margin: 0; background: #0b0b0f; color: #fff; font-family: system-ui, sans-serif; display: flex; flex-direction: column; align-items: center; justify-content: center; min-height: 100vh; }
    video { width: 90%; max-width: 960px; background: #000; border-radius: 10px; box-shadow: 0 12px 40px rgba(0,0,0,0.6); }
    p { color: #aaa; font-size: 14px; margin-top: 12px; }
  </style>
</head>
<body>
  <video id="video" controls autoplay></video>
  <p>Streaming via TeraBox vdata HLS proxy (Lesflix)</p>
  <script>
    const video = document.getElementById('video');
    const src = '/playlist.m3u8';
    if (Hls.isSupported()) {
      const hls = new Hls({ maxBufferLength: 30, maxMaxBufferLength: 60 });
      hls.loadSource(src);
      hls.attachMedia(video);
      hls.on(Hls.Events.ERROR, (event, data) => console.error('HLS error:', data));
    } else if (video.canPlayType('application/vnd.apple.mpegurl')) {
      video.src = src;
    }
  </script>
</body>
</html>`);
});

// 2. Fetch the M3U8 playlist and rewrite every segment URL to go through /segment
app.get('/playlist.m3u8', async (req, res) => {
    try {
        const { status, body } = await fetchText(PLAYLIST_URL);
        if (status !== 200 || !body.includes('#EXTM3U')) {
            console.error('Unexpected playlist response:', status, body.slice(0, 300));
            return res.status(502).send('Failed to load M3U8 playlist from TeraBox');
        }

        const rewritten = body
            .split('\n')
            .map((line) => {
                const trimmed = line.trim();
                if (!trimmed || trimmed.startsWith('#')) return line;
                return `/segment?url=${encodeURIComponent(trimmed)}`;
            })
            .join('\n');

        res.setHeader('Content-Type', 'application/vnd.apple.mpegurl');
        res.setHeader('Cache-Control', 'no-cache');
        res.send(rewritten);
    } catch (err) {
        console.error('Playlist error:', err.message);
        res.status(500).send(err.message);
    }
});

// 3. Stream each .ts segment from kul-vdata with TeraBox headers
app.get('/segment', (req, res) => {
    const segUrl = req.query.url;
    if (!segUrl) return res.status(400).send('Missing url');

    https
        .get(segUrl, { headers: HEADERS, agent }, (upstream) => {
            if (upstream.statusCode !== 200 && upstream.statusCode !== 206) {
                console.error('Segment failed:', upstream.statusCode);
                return res.status(upstream.statusCode).end();
            }
            res.setHeader('Content-Type', 'video/mp2t');
            if (upstream.headers['content-length']) {
                res.setHeader('Content-Length', upstream.headers['content-length']);
            }
            upstream.pipe(res);
        })
        .on('error', (err) => {
            console.error('Segment error:', err.message);
            if (!res.headersSent) res.status(502).send(err.message);
        });
});

app.listen(PORT, () => {
    console.log(`Lesflix HLS server running at http://localhost:${PORT}`);
});