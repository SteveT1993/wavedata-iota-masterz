

export default async function handler(req, res) {
  try {
    let FixCors = await import("../../../contract/fixCors.js");
    await FixCors.default(res);
  } catch (error) {}



  let useContract = await import("../../../contract/useContract.ts");
    const { getUserDetails } = await useContract.default();
  let details_element = await getUserDetails(Number(req.query.userid)) ?? [];

  // If helper returned a string (sometimes devInspect returns a serialized tuple), try to parse it.
  if (typeof details_element === 'string') {
    const s = details_element.trim();
    try {
      details_element = JSON.parse(s);
    } catch (e) {
      // fallback: strip surrounding parentheses and split by comma
      let inner = s;
      if (inner.startsWith('(') && inner.endsWith(')')) inner = inner.substring(1, inner.length - 1).trim();
      // split on commas (Move string fields normally don't contain commas)
      details_element = inner === '' ? [] : inner.split(',').map(x => {
        let v = x.trim();
        if (v.startsWith('(') && v.endsWith(')')) v = v.substring(1, v.length - 1).trim();
        if ((v.startsWith('"') && v.endsWith('"')) || (v.startsWith("'") && v.endsWith("'"))) v = v.substring(1, v.length - 1).trim();
        return v;
      });
      // If image field looks wrapped like (https... or "https... ), try to extract the token that looks like a URL
      if (Array.isArray(details_element) && details_element.length > 0) {
        const possible = details_element[0];
        const urlMatch = String(possible).match(/https?:\/\/[^\s)]+/i);
        if (urlMatch) details_element[0] = urlMatch[0];
      }
    }
  }

  const safe = (v, fallback = '') => (v === null || v === undefined ? fallback : v);
  const safeNum = (v, fallback = 0) => {
    if (v === null || v === undefined) return fallback;
    const n = Number(v);
    return Number.isFinite(n) ? n : fallback;
  };
  const stripWrapping = (s) => {
    if (s === null || s === undefined) return '';
    let v = String(s);
    // remove non-printable control chars
    v = v.replace(/[^\x20-\x7E]+/g, '').trim();
    if (v.length >= 2 && ((v[0] === '"' && v[v.length-1] === '"') || (v[0] === "'" && v[v.length-1] === "'"))) v = v.substring(1, v.length-1).trim();
    if (v.length >= 2 && v[0] === '(' && v[v.length-1] === ')') v = v.substring(1, v.length-1).trim();
    // remove unmatched leading or trailing paren
    if (v.startsWith('(') && !v.endsWith(')')) v = v.substring(1).trim();
    if (v.endsWith(')') && !v.startsWith('(')) v = v.substring(0, v.length-1).trim();
    return v;
  };

  const pickUrl = (s) => {
    if (!s) return '';
    const m = String(s).match(/https?:\/\/[^\s)'"]+/i);
    return m ? m[0] : String(s);
  };

  // Map according to Move function: (image, credits, name, email, walletaddress, accesstoken, fhirid)
  const arr = Array.isArray(details_element) ? details_element : [];
  const imageRaw = stripWrapping(arr[0] ?? '');
  const image = pickUrl(imageRaw) || '';
  const credits = safeNum(arr[1] ?? 0, 0);
  const accessToken = stripWrapping(arr[5] ?? '');
  const walletAddress = stripWrapping(arr[4] ?? '');

  var newUser = {
    id: Number(req.query.user_id) || 0,
    image,
    credits,
    accessToken,
    walletAddress
  };

  // Prefer Airtable user record if available (matched by wallet address)
  try {
    const AirtableHelper = await import("../../../lib/airtable_helper.js");
    if (walletAddress) {
      const atUser = await AirtableHelper.getUserByWalletaddress(walletAddress);
      if (atUser && atUser.fields) {
        newUser.image = atUser.fields.image || newUser.image;
        newUser.credits = Number(atUser.fields.credits || newUser.credits);
        newUser.id = newUser.id || atUser.id;
      }
    }
  } catch (e) {
    console.warn('Airtable lookup failed', e);
  }

  res.status(200).json({ value: newUser })
}
