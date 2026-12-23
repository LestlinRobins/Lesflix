const express = require('express');
const axios = require('axios');

const app = express();
const PORT = 3000;

const REMOTE_VIDEO_URL =
    'https://kul-ddata.1024terabox.com/file/d3e436f15c14f61af24674342e8b7a37?bkt=en-2fb6763f1c8fb101eda3d4691cde6fff0de64d870a783554ea79c4961c94be473a5a3a3ca120445a&fid=4399082066364-250528-663414414160746&time=1798556937&sign=FDTAXUGERLQlBHSKfWapon-DCb740ccc5511e5e8fedcff06b081203-3gz83kOTqvlnB5qGmRcgk5hX5cQ%3D&to=153&size=1864561201&sta_dx=1864561201&sta_cs=1&sta_ft=mp4&sta_ct=1&sta_mt=1&fm2=MH%2Ckul%2CAnywhere%2C%2CS2VyYWxh%2CTmF0aW9uYWwgSW50ZXJuZXQgQmFja2JvbmU%3D&region=kul&ctime=1798443875&mtime=1798443875&resv0=-1&resv1=0&resv2=&resv3=&resv4=1864561201&vuk=4399082066364&iv=0&htype=&randtype=&newver=1&newfm=1&secfm=1&flow_ver=3&pkey=en-d8bc63d8291ed2f1368c6e9aaef07bda27262b3a5d53b9876d4bb52bbb735dd705e0762f938ae75f&sl=79757390&expires=1798585737&rt=pr&r=726077947&fin=Other.Mommy.2026.1080p.WEBRip.x264.AAC5.1-%5BYTS.GG+-+YTS.BZ%5D.mp4&fn=Other.Mommy.2026.1080p.WEBRip.x264.AAC5.1-%5BYTS.GG+-+YTS.BZ%5D.mp4&dp-logid=347722201650042567&dp-callid=0.1&hps=1&tsl=30&csl=30&fsl=-1&csign=uesYtmIrA1Yfqa14Cl%2FvZorRQYA%3D&so=0&ut=6&uter=4&uc=581636094&ti=a89f2c179faf63a9392ebc88edae8f3c6fb551c543bdc7bc305a5e1275657320&tuse=1&raw_appid=0&ogr=0&rregion=VF9V&adg=c_6dae840af9f08f73da9a911e5b4a8666&reqlabel=250528_f_c8dc97e810bbe6aabffe08f88073700f_-1_08d779ee506220019c37b1cac9fad813&ccn=IN&by=themis';

const TERABOX_COOKIE =
    'ndus=YvzYK3KteHuiXVSwWcGvJx8xMb_Vs910xUOX2bGN; ndut_fmt=E873E5429F8C6760A8100E77E60198F88A109D4851280FB6E9981B5EC234892E';

app.get('/', (req, res) => {
    res.send(`
    <!DOCTYPE html>
    <html>
      <body style="background:#111; display:flex; justify-content:center; padding-top:50px;">
        <video width="800" controls autoplay muted>
          <source src="/video" type="video/mp4" />
        </video>
      </body>
    </html>
  `);
});

app.get('/video', async (req, res) => {
    const headers = {
        'User-Agent':
            'Mozilla/5.0 (Windows NT 10.0; Win64; x64; rv:162.0) Gecko/20100101 Firefox/162.0',
        Referer: 'https://www.1024terabox.com/',
        Cookie: TERABOX_COOKIE,
    };

    const CHUNK_SIZE = 2 * 1024 * 1024; // 2 MB per request
    let start = 0;
    let end = CHUNK_SIZE - 1;

    if (req.headers.range) {
        const match = req.headers.range.match(/bytes=(\d+)-(\d*)/);
        if (match) {
            start = Number(match[1]);
            end = match[2] ? Number(match[2]) : start + CHUNK_SIZE - 1;
        }
    }

    headers.Range = `bytes=${start}-${end}`;

    try {
        const response = await axios({
            method: 'get',
            url: REMOTE_VIDEO_URL,
            responseType: 'stream',
            headers,
            maxRedirects: 5,
            validateStatus: () => true,
        });

        const upstreamType = response.headers['content-type'] || 'unknown';
        console.log(
            `[UPSTREAM] status=${response.status} type=${upstreamType} range=${response.headers['content-range'] || 'none'} len=${response.headers['content-length'] || 'none'}`
        );

        if (
            response.status >= 400 ||
            upstreamType.includes('text/html') ||
            upstreamType.includes('application/json')
        ) {
            let body = '';
            for await (const chunk of response.data) {
                body += chunk.toString();
                if (body.length > 300) break;
            }
            response.data.destroy();
            console.log('[UPSTREAM BODY]', body.slice(0, 300));
            return res
                .status(response.status >= 400 ? response.status : 502)
                .send('Upstream did not return video');
        }

        const outHeaders = {
            'Accept-Ranges': 'bytes',
            'Content-Type': upstreamType.startsWith('video/')
                ? upstreamType
                : 'video/mp4',
        };
        if (response.headers['content-range']) {
            outHeaders['Content-Range'] = response.headers['content-range'];
        }
        if (response.headers['content-length']) {
            outHeaders['Content-Length'] = response.headers['content-length'];
        }

        res.writeHead(response.status, outHeaders);
        response.data.pipe(res);

        res.on('close', () => {
            if (!res.writableEnded) response.data.destroy();
        });
    } catch (err) {
        console.error('[STREAM ERROR]', err.message);
        if (!res.headersSent) {
            res.status(500).send('Failed to stream video');
        }
    }
});

app.listen(PORT, () => {
    console.log(`Proxy media server running at http://localhost:${PORT}`);
});