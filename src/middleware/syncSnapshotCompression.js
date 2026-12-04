import { gzip } from 'node:zlib';
import { promisify } from 'node:util';
import { logger } from '../utils/logger.js';

const SNAPSHOT_PATH = /^\/(?:api\/)?sync\/snapshot\/?$/i;
const gzipAsync = promisify(gzip);

export function compressSyncSnapshot(req, res, next) {
  if (
    req.method !== 'GET' ||
    !SNAPSHOT_PATH.test(req.path) ||
    req.acceptsEncodings('gzip') !== 'gzip'
  ) {
    return next();
  }

  const send = res.send.bind(res);
  res.send = (body) => {
    if (!/^application\/json\b/i.test(String(res.getHeader('Content-Type') || ''))) {
      return send(body);
    }

    res.vary('Accept-Encoding');
    res.setHeader('Content-Encoding', 'gzip');
    res.removeHeader('Content-Length');
    res.removeHeader('ETag');

    const source = Buffer.isBuffer(body) ? body : Buffer.from(String(body));
    gzipAsync(source).then((compressed) => {
      if (res.destroyed) return;
      res.locals.compressedResponseBytes = compressed.length;
      res.setHeader('Content-Length', String(compressed.length));
      send(compressed);
    }).catch((error) => {
      logger.error('market_sync.snapshot_compression_failed', {
        path: req.path,
        message: error.message,
      });
      if (res.headersSent || res.destroyed) {
        res.destroy(error);
        return;
      }
      res.removeHeader('Content-Encoding');
      res.setHeader('Content-Type', 'text/plain; charset=utf-8');
      res.statusCode = 500;
      send('Falha ao comprimir o snapshot de sincronização.');
    });
    return res;
  };

  return next();
}
