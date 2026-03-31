const fetch = globalThis.fetch || require('node-fetch');
const AIRTABLE_BASE = process.env.AIRTABLE_BASE_ID || process.env.AIRTABLE_BASE || 'appdP1KvBGkbsess3';
const AIRTABLE_KEY = process.env.AIRTABLE_API_KEY || process.env.AIRTABLE_API_KEY || '';
const API_ROOT = `https://api.airtable.com/v0/${AIRTABLE_BASE}`;

async function request(path, method = 'GET', body = null) {
  const headers = {
    Authorization: `Bearer ${AIRTABLE_KEY}`,
    'Content-Type': 'application/json'
  };
  const res = await fetch(`${API_ROOT}/${encodeURIComponent(path)}`, {
    method,
    headers,
    body: body ? JSON.stringify(body) : null
  });
  const json = await res.json();
  if (!res.ok) throw new Error(JSON.stringify(json));
  return json;
}

module.exports = {
  async createUser({ name, email, password, image = 'https://i.postimg.cc/SsxGw5cZ/person.jpg', credits = 0 }) {
    const payload = { fields: { name, email, password, image, credits } };
    const r = await request('users', 'POST', payload);
    return r && r.id ? r.id : (r.records && r.records[0] && r.records[0].id) || null;
  },

  async getUserByEmail(email) {
    const res = await request(`users?filterByFormula=${encodeURIComponent(`{email}='${email}'`)}`);
    const rec = (res.records && res.records[0]) || null;
    return rec;
  },
  async getUserByWalletaddress(wallet) {
    const res = await request(`users?filterByFormula=${encodeURIComponent(`{walletaddress}='${wallet}'`)}`);
    const rec = (res.records && res.records[0]) || null;
    return rec;
  },

  async createOrUpdateFhir(userId, fields) {
    // Try to find existing fhir record by user_id
    const res = await request(`fhir?filterByFormula=${encodeURIComponent(`{user_id}='${userId}'`)}`);
    if (res.records && res.records.length > 0) {
      const id = res.records[0].id;
      await request(`fhir/${id}`, 'PATCH', { fields });
      return id;
    } else {
      const payload = { fields: Object.assign({ user_id: userId }, fields) };
      const r = await request('fhir', 'POST', payload);
      return r && r.id ? r.id : (r.records && r.records[0] && r.records[0].id) || null;
    }
  },

  async getFhirByUserId(userId) {
    const res = await request(`fhir?filterByFormula=${encodeURIComponent(`{user_id}='${userId}'`)}`);
    const rec = (res.records && res.records[0]) || null;
    return rec ? rec.fields : null;
  },

  async updateUserImage(userRecordId, image) {
    // userRecordId is Airtable record id
    const payload = { fields: { image } };
    const r = await request(`users/${userRecordId}`, 'PATCH', payload);
    return r;
  },

  async createUserImage(userId, image) {
    const payload = { fields: { user_id: userId, image } };
    const r = await request('user_images', 'POST', payload);
    return r && r.id ? r.id : (r.records && r.records[0] && r.records[0].id) || null;
  },

  async getUserById(recordId) {
    const r = await request(`users/${recordId}`);
    return r;
  }
,
  async saveVcMetadata({ userId, vcHash, issuerDid, payload }) {
    const fields = {
      user_id: String(userId || ''),
      vc_hash: vcHash || '',
      issuer_did: issuerDid || '',
      issued_at: new Date().toISOString(),
      vc_status: 'active',
      payload: payload ? JSON.stringify(payload) : ''
    };
    const r = await request('vcs', 'POST', { fields });
    return r && r.id ? r.id : (r.records && r.records[0] && r.records[0].id) || null;
  }
,
  async getVcByHash(vcHash) {
    const res = await request(`vcs?filterByFormula=${encodeURIComponent(`{vc_hash}='${vcHash}'`)}`);
    const rec = (res.records && res.records[0]) || null;
    return rec ? rec.fields : null;
  },

  async updateVcStatus(vcHash, status = 'revoked') {
    const res = await request(`vcs?filterByFormula=${encodeURIComponent(`{vc_hash}='${vcHash}'`)}`);
    const rec = (res.records && res.records[0]) || null;
    if (!rec) throw new Error('VC record not found');
    const id = rec.id;
    const payload = { fields: { vc_status: status } };
    const r = await request(`vcs/${id}`, 'PATCH', payload);
    return r;
  }
};
