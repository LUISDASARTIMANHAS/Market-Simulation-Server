import { open, readdir } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const DEFAULT_LOG_DIRECTORY = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  '../../data/logs',
);
const LOG_FILE_PATTERN = /^market-(\d{4}-\d{2}-\d{2})\.log$/;
const MAX_LOG_BYTES_PER_FILE = 2 * 1024 * 1024;
const MAX_LOG_ENTRY_CHARS = 16 * 1024;
const MAX_DASHBOARD_DAYS = 7;
const MAX_AVAILABLE_DATES = 90;
const SENSITIVE_FIELD = /authorization|api.?key|key.?hash|password|secret|token|credential/i;
const LOG_TYPES = new Set(['http', 'sync', 'operations']);

function getLogType(event) {
  if (typeof event !== 'string') return 'operations';
  if (event.startsWith('http.') || event.startsWith('api.')) return 'http';
  if (event.startsWith('market_sync.') || event.startsWith('cluster.')) return 'sync';
  return 'operations';
}

function isValidDate(value) {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const parsed = new Date(`${value}T00:00:00.000Z`);
  return !Number.isNaN(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value;
}

function sanitizeLogValue(value, key = '') {
  if (SENSITIVE_FIELD.test(key)) return '[REDACTED]';
  if (typeof value === 'string') {
    return value.replace(/\bBearer\s+[A-Za-z0-9._~+/-]+=*/gi, 'Bearer [REDACTED]');
  }
  if (Array.isArray(value)) return value.slice(0, 50).map((item) => sanitizeLogValue(item));
  if (value && typeof value === 'object') {
    return Object.fromEntries(
      Object.entries(value).map(([field, item]) => [field, sanitizeLogValue(item, field)]),
    );
  }
  return value;
}

function toNonNegativeNumber(value) {
  return Number.isFinite(value) && value >= 0 ? value : 0;
}

function isTrafficEntry(entry) {
  return (typeof entry.event === 'string' && entry.event.startsWith('http.request'))
    || entry.event === 'market_sync.request_completed'
    || entry.event === 'market_sync.request_failed';
}

function createDailyMetrics(date) {
  return {
    date,
    requests: 0,
    errors: 0,
    bytesReceived: 0,
    bytesSent: 0,
    totalDurationMs: 0,
    durationSamples: 0,
  };
}

export class ServerAnalyticsService {
  constructor({ logDirectory = process.env.MARKET_LOG_DIRECTORY || DEFAULT_LOG_DIRECTORY } = {}) {
    this.logDirectory = path.resolve(logDirectory);
  }

  async listLogDates() {
    let files;
    try {
      files = await readdir(this.logDirectory, { withFileTypes: true });
    } catch (error) {
      if (error.code === 'ENOENT') return [];
      throw error;
    }

    return files
      .filter((file) => file.isFile() && LOG_FILE_PATTERN.test(file.name))
      .map((file) => file.name.match(LOG_FILE_PATTERN)[1])
      .filter(isValidDate)
      .sort((left, right) => right.localeCompare(left))
      .slice(0, MAX_AVAILABLE_DATES);
  }

  async readLogFile(date) {
    if (!isValidDate(date)) {
      throw Object.assign(new Error('Data inválida. Use o formato AAAA-MM-DD.'), { statusCode: 400 });
    }
    const filename = `market-${date}.log`;
    const filePath = path.join(this.logDirectory, filename);
    let handle;
    try {
      handle = await open(filePath, 'r');
    } catch (error) {
      if (error.code === 'ENOENT') return { entries: [], truncated: false, invalidLines: 0 };
      throw error;
    }

    try {
      const { size } = await handle.stat();
      const bytesToRead = Math.min(size, MAX_LOG_BYTES_PER_FILE);
      const start = size - bytesToRead;
      const buffer = Buffer.alloc(bytesToRead);
      const { bytesRead } = await handle.read(buffer, 0, bytesToRead, start);
      const lines = buffer.subarray(0, bytesRead).toString('utf8').split(/\r?\n/);
      if (start > 0) lines.shift();
      if (lines.at(-1) === '') lines.pop();

      const entries = [];
      let invalidLines = 0;
      for (const line of lines) {
        if (!line || line.length > MAX_LOG_ENTRY_CHARS) {
          invalidLines += line ? 1 : 0;
          continue;
        }
        try {
          const entry = JSON.parse(line);
          if (!entry || typeof entry !== 'object' || Array.isArray(entry)) {
            invalidLines += 1;
            continue;
          }
          entries.push(sanitizeLogValue(entry));
        } catch {
          invalidLines += 1;
        }
      }

      return {
        entries,
        truncated: start > 0,
        invalidLines,
      };
    } finally {
      await handle.close();
    }
  }

  async getDashboard() {
    const availableDates = (await this.listLogDates()).slice(0, MAX_DASHBOARD_DAYS);
    const daily = [];
    let truncatedFiles = 0;
    const routes = new Map();
    const totals = {
      requests: 0,
      errors: 0,
      bytesReceived: 0,
      bytesSent: 0,
      totalDurationMs: 0,
      durationSamples: 0,
    };

    for (const date of [...availableDates].reverse()) {
      const file = await this.readLogFile(date);
      if (file.truncated) truncatedFiles += 1;
      const metrics = createDailyMetrics(date);

      for (const entry of file.entries) {
        if (!isTrafficEntry(entry)) continue;
        metrics.requests += 1;
        metrics.bytesReceived += toNonNegativeNumber(entry.requestBytes);
        metrics.bytesSent += toNonNegativeNumber(entry.responseBytes);
        if ((typeof entry.level === 'string' && entry.level.toUpperCase() === 'ERROR')
          || Number(entry.statusCode) >= 400) {
          metrics.errors += 1;
        }
        if (Number.isFinite(entry.durationMs) && entry.durationMs >= 0) {
          metrics.totalDurationMs += entry.durationMs;
          metrics.durationSamples += 1;
        }
        const route = entry.path || entry.endpoint;
        if (typeof route === 'string') routes.set(route, (routes.get(route) || 0) + 1);
      }

      for (const key of ['requests', 'errors', 'bytesReceived', 'bytesSent', 'totalDurationMs', 'durationSamples']) {
        totals[key] += metrics[key];
      }
      daily.push({
        date,
        requests: metrics.requests,
        errors: metrics.errors,
        bytesReceived: metrics.bytesReceived,
        bytesSent: metrics.bytesSent,
        averageDurationMs: metrics.durationSamples
          ? Number((metrics.totalDurationMs / metrics.durationSamples).toFixed(2))
          : null,
        truncated: file.truncated,
      });
    }

    return {
      generatedAt: new Date().toISOString(),
      availableDates: await this.listLogDates(),
      sampledDays: availableDates.length,
      truncatedFiles,
      summary: {
        requests: totals.requests,
        errors: totals.errors,
        bytesReceived: totals.bytesReceived,
        bytesSent: totals.bytesSent,
        averageDurationMs: totals.durationSamples
          ? Number((totals.totalDurationMs / totals.durationSamples).toFixed(2))
          : null,
      },
      daily,
      topRoutes: [...routes.entries()]
        .map(([route, requests]) => ({ route, requests }))
        .sort((left, right) => right.requests - left.requests)
        .slice(0, 5),
    };
  }

  async getLogs({ date, level, type, search = '', limit = 50 } = {}) {
    const availableDates = await this.listLogDates();
    const selectedDate = date || availableDates[0] || new Date().toISOString().slice(0, 10);
    if (!isValidDate(selectedDate)) {
      throw Object.assign(new Error('Data inválida. Use o formato AAAA-MM-DD.'), { statusCode: 400 });
    }

    const normalizedLevel = level ? (typeof level === 'string' ? level.toUpperCase() : 'INVALID') : '';
    if (normalizedLevel && !['INFO', 'WARN', 'ERROR'].includes(normalizedLevel)) {
      throw Object.assign(new Error('Nível inválido. Use INFO, WARN ou ERROR.'), { statusCode: 400 });
    }
    const normalizedType = type ? (typeof type === 'string' ? type : 'invalid') : '';
    if (normalizedType && !LOG_TYPES.has(normalizedType)) {
      throw Object.assign(new Error('Tipo inválido. Use http, sync ou operations.'), { statusCode: 400 });
    }
    if (typeof search !== 'string' || search.length > 100) {
      throw Object.assign(new Error('Busca inválida: use no máximo 100 caracteres.'), { statusCode: 400 });
    }
    if (!Number.isInteger(limit) || limit < 1 || limit > 100) {
      throw Object.assign(new Error('O limite deve ser um inteiro entre 1 e 100.'), { statusCode: 400 });
    }

    const file = availableDates.includes(selectedDate)
      ? await this.readLogFile(selectedDate)
      : { entries: [], truncated: false, invalidLines: 0 };
    const normalizedSearch = search.trim().toLocaleLowerCase('pt-BR');
    const matching = file.entries.filter((entry) => {
      if (normalizedLevel && (typeof entry.level !== 'string' || entry.level.toUpperCase() !== normalizedLevel)) return false;
      if (normalizedType && getLogType(entry.event) !== normalizedType) return false;
      return !normalizedSearch || JSON.stringify(entry).toLocaleLowerCase('pt-BR').includes(normalizedSearch);
    }).sort((left, right) => String(right.timestamp || '').localeCompare(String(left.timestamp || '')));

    return {
      date: selectedDate,
      entries: matching.slice(0, limit),
      total: matching.length,
      hasMore: matching.length > limit,
      truncated: file.truncated,
      invalidLines: file.invalidLines,
    };
  }
}

export const serverAnalyticsService = new ServerAnalyticsService();
