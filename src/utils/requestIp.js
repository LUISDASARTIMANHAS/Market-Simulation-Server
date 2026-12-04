function normalizeIp(value) {
  if (typeof value !== 'string' || value.length === 0) return null;
  return value.startsWith('::ffff:') ? value.slice('::ffff:'.length) : value;
}

export function getRequestIpDetails(req) {
  const socketIp = normalizeIp(req.socket?.remoteAddress);
  const resolvedIp = normalizeIp(req.ip);
  const ip = resolvedIp || socketIp;
  return {
    ip,
    socketIp,
    ipSource: resolvedIp && socketIp && resolvedIp !== socketIp ? 'trusted-proxy' : 'connection',
  };
}
