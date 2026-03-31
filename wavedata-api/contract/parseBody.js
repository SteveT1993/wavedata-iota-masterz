export function parseRequestBody(rawBody) {
  if (!rawBody) return {};
  if (typeof rawBody === 'string') {
    // Try JSON first
    try { return JSON.parse(rawBody); } catch (e) {}
    // Fall back to URL-encoded parsing
    try {
      const params = new URLSearchParams(rawBody);
      const parsed = {};
      for (const [k, v] of params.entries()) parsed[k] = v;
      return parsed;
    } catch (e) {
      return {};
    }
  }
  if (Array.isArray(rawBody)) return rawBody.slice();
  if (typeof rawBody === 'object') {
    try {
      return Object.assign({}, rawBody);
    } catch (e) {
      // As a last resort, copy enumerable properties
      const parsed = {};
      for (const k of Object.keys(rawBody || {})) parsed[k] = rawBody[k];
      return parsed;
    }
  }
  return {};
}
