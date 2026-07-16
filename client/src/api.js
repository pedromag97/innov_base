// Cliente HTTP fino para a API. Anexa o JWT de sessão e trata erros.
const BASE = import.meta.env.VITE_API_URL || '';

let authToken = localStorage.getItem('fc_token') || null;

export function setToken(token) {
  authToken = token;
  if (token) localStorage.setItem('fc_token', token);
  else localStorage.removeItem('fc_token');
}

export function getToken() {
  return authToken;
}

async function request(method, path, { body, isForm } = {}) {
  const headers = {};
  if (authToken) headers.Authorization = `Bearer ${authToken}`;
  let payload = body;
  if (body && !isForm) {
    headers['Content-Type'] = 'application/json';
    payload = JSON.stringify(body);
  }
  const res = await fetch(`${BASE}/api${path}`, { method, headers, body: payload });

  if (res.status === 401) {
    setToken(null);
    window.dispatchEvent(new Event('fc-logout'));
  }
  const ct = res.headers.get('content-type') || '';
  const data = ct.includes('application/json') ? await res.json() : await res.text();
  if (!res.ok) {
    const msg = (data && data.error) || `Erro ${res.status}`;
    throw new Error(msg);
  }
  return data;
}

// Upload multipart com progresso (fetch não expõe o progresso de envio).
// onProgress(pct, loadedBytes, totalBytes) é chamado durante o upload.
function xhrUpload(path, formData, onProgress) {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open('POST', `${BASE}/api${path}`);
    if (authToken) xhr.setRequestHeader('Authorization', `Bearer ${authToken}`);
    xhr.upload.onprogress = (e) => {
      if (e.lengthComputable && onProgress) onProgress(Math.round((e.loaded / e.total) * 100), e.loaded, e.total);
    };
    xhr.onload = () => {
      let data = {};
      try { data = JSON.parse(xhr.responseText); } catch { /* resposta nao-JSON */ }
      if (xhr.status === 401) { setToken(null); window.dispatchEvent(new Event('fc-logout')); }
      if (xhr.status >= 200 && xhr.status < 300) resolve(data);
      else reject(new Error(data.error || `Erro ${xhr.status}`));
    };
    xhr.onerror = () => reject(new Error('Falha de rede durante o envio'));
    xhr.timeout = 1800000; // 30 min — ficheiros grandes em redes lentas
    xhr.ontimeout = () => reject(new Error('O envio demorou demasiado — verifica a rede e tenta de novo'));
    xhr.send(formData);
  });
}

const realApi = {
  // auth
  login: (email, password) => request('POST', '/auth/login', { body: { email, password } }),
  changePassword: (current, next) => request('POST', '/auth/password', { body: { current, next } }),
  listLogins: (limit = 200) => request('GET', `/auth/logins?limit=${limit}`),

  // works
  listWorks: (params = {}) => {
    const qs = new URLSearchParams(Object.entries(params).filter(([, v]) => v != null && v !== ''));
    return request('GET', `/works${qs.toString() ? '?' + qs : ''}`);
  },
  getWork: (id) => request('GET', `/works/${id}`),
  getWorkHistory: (id) => request('GET', `/works/${id}/history`),
  getWorkReturns: (id) => request('GET', `/works/${id}/returns`),
  createWork: (body) => request('POST', '/works', { body }),
  createAvenca: (body) => request('POST', '/works/avenca', { body }),
  updateWork: (id, body) => request('PUT', `/works/${id}`, { body }),
  deleteWork: (id) => request('DELETE', `/works/${id}`),

  // returns (multipart) — XHR para reportar o progresso do upload (%).
  submitReturn: (id, formData, onProgress) => xhrUpload(`/works/${id}/returns`, formData, onProgress),

  // anexos do trabalho (ficheiros no servidor)
  listAttachments: (workId) => request('GET', `/works/${workId}/attachments`),
  uploadAttachments: (workId, formData, onProgress) => xhrUpload(`/works/${workId}/attachments`, formData, onProgress),
  deleteAttachment: (workId, attId) => request('DELETE', `/works/${workId}/attachments/${attId}`),
  getAttachmentLink: (workId, attId) => request('GET', `/works/${workId}/attachments/${attId}/link`),
  getReturnZipLink: (workId) => request('GET', `/works/${workId}/attachments/link-retorno`),
  downloadAttachment: async (workId, attId) => {
    const res = await fetch(`${BASE}/api/works/${workId}/attachments/${attId}/download`, {
      headers: authToken ? { Authorization: `Bearer ${authToken}` } : {},
    });
    if (!res.ok) throw new Error(`Download falhou (${res.status})`);
    return res.blob();
  },

  // teams / users
  listTeams: (department_id) => request('GET', `/teams${department_id ? `?department_id=${department_id}` : ''}`),
  createTeam: (body) => request('POST', '/teams', { body }),
  updateTeam: (id, body) => request('PATCH', `/teams/${id}`, { body }),
  listUsers: () => request('GET', '/teams/users'),
  createUser: (body) => request('POST', '/teams/users', { body }),
  updateUser: (id, body) => request('PATCH', `/teams/users/${id}`, { body }),

  // geocodificação (morada/commune -> coordenadas)
  geocode: (q, country) => {
    const qs = new URLSearchParams({ q, ...(country ? { country } : {}) });
    return request('GET', `/geocode?${qs}`);
  },

  // países (geridos por gerente/admin)
  listCountries: (all) => request('GET', `/countries${all ? '?all=1' : ''}`),
  createCountry: (body) => request('POST', '/countries', { body }),
  updateCountry: (code, body) => request('PATCH', `/countries/${code}`, { body }),

  // departments
  listDepartments: () => request('GET', '/departments'),
  createDepartment: (body) => request('POST', '/departments', { body }),
  updateDepartment: (id, body) => request('PATCH', `/departments/${id}`, { body }),
  clearDepartmentWorks: (id) => request('DELETE', `/departments/${id}/works`),

  // catálogos por departamento (tipos de trabalho + CDTs)
  listWorkTypes: (department_id, all) => {
    const qs = new URLSearchParams({ ...(department_id ? { department_id } : {}), ...(all ? { all: '1' } : {}) });
    return request('GET', `/work-types${qs.toString() ? '?' + qs : ''}`);
  },
  createWorkType: (body) => request('POST', '/work-types', { body }),
  updateWorkType: (id, body) => request('PATCH', `/work-types/${id}`, { body }),
  listCdts: (department_id, all) => {
    const qs = new URLSearchParams({ ...(department_id ? { department_id } : {}), ...(all ? { all: '1' } : {}) });
    return request('GET', `/cdts${qs.toString() ? '?' + qs : ''}`);
  },
  createCdt: (body) => request('POST', '/cdts', { body }),
  updateCdt: (id, body) => request('PATCH', `/cdts/${id}`, { body }),

  // faturação (entregues + valor + attachement + fecho mensal)
  getBilling: (params = {}) => {
    const qs = new URLSearchParams(Object.entries(params).filter(([, v]) => v != null && v !== ''));
    return request('GET', `/billing${qs.toString() ? '?' + qs : ''}`);
  },
  closeBillingMonth: (work_ids, mes) => request('POST', '/billing/close', { body: { work_ids, mes } }),
  reopenBilling: (work_ids) => request('POST', '/billing/reopen', { body: { work_ids } }),
  exportBilling: async (params = {}) => {
    const qs = new URLSearchParams(Object.entries(params).filter(([, v]) => v != null && v !== ''));
    const res = await fetch(`${BASE}/api/billing/export${qs.toString() ? '?' + qs : ''}`, {
      headers: authToken ? { Authorization: `Bearer ${authToken}` } : {},
    });
    if (!res.ok) throw new Error(`Exportação falhou (${res.status})`);
    return res.blob();
  },

  // estatísticas de produção (admin/gerente)
  getStats: () => request('GET', '/stats'),

  // deliveries (fila de entrega ao operador)
  listDeliveries: () => request('GET', '/deliveries'),
  deliverWork: (id) => request('POST', `/deliveries/${id}/deliver`),
  dismissDelivery: (id, comentario) => request('POST', `/deliveries/${id}/dismiss`, { body: { comentario } }),

  // export — fetch autenticado + download do blob (anchor não envia o header).
  downloadExport: async (fmt, params = {}) => {
    const qs = new URLSearchParams(Object.entries(params).filter(([, v]) => v != null && v !== ''));
    const url = `${BASE}/api/export/${fmt}${qs.toString() ? '?' + qs : ''}`;
    const res = await fetch(url, { headers: authToken ? { Authorization: `Bearer ${authToken}` } : {} });
    if (!res.ok) throw new Error(`Export falhou (${res.status})`);
    const blob = await res.blob();
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `trabalhos.${fmt}`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(a.href);
  },
};

export const api = realApi;
