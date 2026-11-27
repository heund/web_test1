import videoSizes from '../video-sizes.json';

function sliceBody(body, start, end) {
    const reader = body.getReader();
    let offset = 0;
    return new ReadableStream({
        async pull(controller) {
            while (true) {
                const { done, value } = await reader.read();
                if (done) throw new Error('Video asset ended before the requested byte range');
                const chunkStart = offset;
                offset += value.byteLength;
                if (offset <= start) continue;

                controller.enqueue(value.subarray(Math.max(0, start - chunkStart), end - chunkStart + 1));
                if (offset > end) {
                    controller.close();
                    await reader.cancel();
                }
                return;
            }
        },
        cancel(reason) {
            return reader.cancel(reason);
        }
    });
}

export async function onRequestGet(context) {
    const request = context.request;
    const range = /^bytes=(\d*)-(\d*)$/i.exec(request.headers.get('Range') || '');
    if (!range || (!range[1] && !range[2])) return context.next();

    const first = Number(range[1]);
    const last = Number(range[2]);
    if (!Number.isSafeInteger(first) || !Number.isSafeInteger(last)) return context.next();

    const requestHeaders = new Headers(request.headers);
    requestHeaders.delete('Range');
    requestHeaders.delete('If-Range');
    requestHeaders.set('Accept-Encoding', 'identity');
    // Use the project asset binding so the request cannot invoke this Function again.
    const asset = await context.env.ASSETS.fetch(new Request(request, { headers: requestHeaders }));
    const encoding = asset.headers.get('Content-Encoding');
    const size = Number(asset.headers.get('Content-Length') ?? videoSizes[new URL(request.url).pathname]);
    if (asset.status !== 200 || !asset.body || !Number.isSafeInteger(size) || size < 0 ||
        !/^video\/mp4(?:;|$)/i.test(asset.headers.get('Content-Type') || '') ||
        (encoding && encoding.toLowerCase() !== 'identity')) {
        return asset;
    }

    const ifRange = request.headers.get('If-Range');
    if (ifRange && ifRange !== asset.headers.get('Last-Modified') &&
        !(ifRange.startsWith('"') && ifRange === asset.headers.get('ETag'))) {
        return asset;
    }

    const start = range[1] ? first : Math.max(0, size - last);
    const end = range[1] && range[2] ? Math.min(last, size - 1) : size - 1;
    const headers = new Headers(asset.headers);
    headers.set('Accept-Ranges', 'bytes');
    if (start > end) {
        await asset.body.cancel();
        headers.set('Content-Range', `bytes */${size}`);
        headers.set('Content-Length', '0');
        headers.set('Cache-Control', 'no-store');
        return new Response(null, { status: 416, headers });
    }

    const length = end - start + 1;
    headers.set('Content-Range', `bytes ${start}-${end}/${size}`);
    headers.set('Content-Length', String(length));
    const { readable, writable } = new FixedLengthStream(length);
    context.waitUntil(sliceBody(asset.body, start, end).pipeTo(writable));
    return new Response(readable, { status: 206, headers });
}
