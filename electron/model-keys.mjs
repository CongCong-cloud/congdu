// 按「服务 + 地址」保存 API 密钥，切换服务时不再互相覆盖。
export function keyId(config = {}) {
  const provider = String(config.provider ?? '').trim().toLowerCase();
  const base = String(config.baseUrl ?? '').trim().replace(/\/+$/, '').toLowerCase();
  return `${provider}|${base}`;
}

export function parseKeys(raw) {
  try {
    const parsed = JSON.parse(raw || '{}');
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return {};
    const out = {};
    for (const [id, value] of Object.entries(parsed)) {
      if (typeof id !== 'string' || id.length === 0 || id.length >= 400) continue;
      if (id === '__proto__' || id === 'constructor' || id === 'prototype') continue;
      if (typeof value === 'string' && value.length > 0 && value.length < 20000) out[id] = value;
    }
    return out;
  } catch {
    return {};
  }
}

export function withKey(map, id, secret) {
  if (typeof id !== 'string' || !id || typeof secret !== 'string' || !secret) return {...map};
  return {...map, [id]: secret};
}

export function withoutKey(map, id) {
  const next = {...map};
  if (typeof id === 'string') delete next[id];
  return next;
}

/** 每个服务上次用的模型与地址，切换服务时用来回填。 */
export function parseMemory(raw) {
  try {
    const parsed = JSON.parse(raw || '{}');
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return {};
    const out = {};
    for (const [provider, value] of Object.entries(parsed)) {
      if (!value || typeof value !== 'object') continue;
      out[provider] = {
        model: typeof value.model === 'string' ? value.model.slice(0, 200) : '',
        baseUrl: typeof value.baseUrl === 'string' ? value.baseUrl.slice(0, 500) : '',
        apiMode: value.apiMode === 'responses' ? 'responses' : 'chat',
        hasKey: !!value.hasKey,
      };
    }
    return out;
  } catch {
    return {};
  }
}

export function rememberProvider(memory, config = {}, hasKey = false) {
  const provider = String(config.provider ?? '');
  if (!provider) return {...memory};
  return {
    ...memory,
    [provider]: {
      model: String(config.model ?? '').slice(0, 200),
      baseUrl: String(config.baseUrl ?? '').slice(0, 500),
      apiMode: config.apiMode === 'responses' ? 'responses' : 'chat',
      hasKey: !!hasKey,
    },
  };
}
