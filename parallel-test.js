const axios = require('axios');
const https = require('https');

const URL =
    'https://kul-ddata.1024terabox.com/file/d3e436f15c14f61af24674342e8b7a37?bkt=en-2fb6763f1c8fb101eda3d4691cde6fff0de64d870a783554ea79c4961c94be473a5a3a3ca120445a&fid=4399082066364-250528-663414414160746&time=1798556937&sign=FDTAXUGERLQlBHSKfWapon-DCb740ccc5511e5e8fedcff06b081203-3gz83kOTqvlnB5qGmRcgk5hX5cQ%3D&to=153&size=1864561201&sta_dx=1864561201&sta_cs=1&sta_ft=mp4&sta_ct=1&sta_mt=1&fm2=MH%2Ckul%2CAnywhere%2C%2CS2VyYWxh%2CTmF0aW9uYWwgSW50ZXJuZXQgQmFja2JvbmU%3D&region=kul&ctime=1798443875&mtime=1798443875&resv0=-1&resv1=0&resv2=&resv3=&resv4=1864561201&vuk=4399082066364&iv=0&htype=&randtype=&newver=1&newfm=1&secfm=1&flow_ver=3&pkey=en-d8bc63d8291ed2f1368c6e9aaef07bda27262b3a5d53b9876d4bb52bbb735dd705e0762f938ae75f&sl=79757390&expires=1798585737&rt=pr&r=726077947&fin=Other.Mommy.2026.1080p.WEBRip.x264.AAC5.1-%5BYTS.GG+-+YTS.BZ%5D.mp4&fn=Other.Mommy.2026.1080p.WEBRip.x264.AAC5.1-%5BYTS.GG+-+YTS.BZ%5D.mp4&dp-logid=347722201650042567&dp-callid=0.1&hps=1&tsl=30&csl=30&fsl=-1&csign=uesYtmIrA1Yfqa14Cl%2FvZorRQYA%3D&so=0&ut=6&uter=4&uc=581636094&ti=a89f2c179faf63a9392ebc88edae8f3c6fb551c543bdc7bc305a5e1275657320&tuse=1&raw_appid=0&ogr=0&rregion=VF9V&adg=c_6dae840af9f08f73da9a911e5b4a8666&reqlabel=250528_f_c8dc97e810bbe6aabffe08f88073700f_-1_08d779ee506220019c37b1cac9fad813&ccn=IN&by=themis';

const HEADERS = {
    'User-Agent':
        'Mozilla/5.0 (Windows NT 10.0; Win64; x64; rv:162.0) Gecko/20100101 Firefox/162.0',
    Referer: 'https://www.1024terabox.com/',
    Cookie:
        'ndus=YvzYK3KteHuiXVSwWcGvJx8xMb_Vs910xUOX2bGN; ndut_fmt=E873E5429F8C6760A8100E77E60198F88A109D4851280FB6E9981B5EC234892E',
};

const agent = new https.Agent({ keepAlive: true, maxSockets: 8 });
const TOTAL_BYTES = 2 * 1024 * 1024; // 2 MB test (fast feedback)

async function streamRange(start, end, onBytes) {
    const res = await axios({
        method: 'get',
        url: URL,
        responseType: 'stream',
        headers: { ...HEADERS, Range: `bytes=${start}-${end}` },
        httpsAgent: agent,
        timeout: 15000,
    });

    return new Promise((resolve, reject) => {
        res.data.on('data', (chunk) => onBytes(chunk.length));
        res.data.on('end', resolve);
        res.data.on('error', reject);
    });
}

async function runBenchmark(connections) {
    const chunkSize = Math.floor(TOTAL_BYTES / connections);
    let received = 0;
    const t0 = Date.now();

    const timer = setInterval(() => {
        const elapsed = (Date.now() - t0) / 1000;
        const kbps = received / 1024 / elapsed;
        console.log(
            `  [${connections} conn] ${(received / 1024).toFixed(0)} KB / ${(TOTAL_BYTES / 1024).toFixed(0)} KB (${kbps.toFixed(1)} KB/s)`
        );
    }, 1000);

    try {
        const tasks = [];
        for (let i = 0; i < connections; i++) {
            const start = i * chunkSize;
            const end = i === connections - 1 ? TOTAL_BYTES - 1 : start + chunkSize - 1;
            tasks.push(streamRange(start, end, (n) => (received += n)));
        }
        await Promise.all(tasks);
    } finally {
        clearInterval(timer);
    }

    const elapsedSec = (Date.now() - t0) / 1000;
    const speedKBps = received / 1024 / elapsedSec;
    console.log(
        `=> DONE [${connections} conn]: ${(received / 1024 / 1024).toFixed(2)} MB in ${elapsedSec.toFixed(2)}s -> ${speedKBps.toFixed(1)} KB/s\n`
    );
}

(async () => {
    try {
        console.log('Testing 1 connection (2 MB)...');
        await runBenchmark(1);
        console.log('Testing 4 parallel connections (2 MB total)...');
        await runBenchmark(4);
    } catch (err) {
        console.error('Benchmark error:', err.response?.status || err.message);
    }
})();