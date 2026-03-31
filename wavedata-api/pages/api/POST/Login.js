
export default async function handler(req, res) {
  try {
    let FixCors = await import("../../../contract/fixCors.js");
    await FixCors.default(res);
  } catch (error) {}

  
  // Use Airtable for authentication (PII/off-chain)
  const AirtableHelper = await import("../../../lib/airtable_helper.js");
    
  console.log("Login request body:", req.body);
  const { parseRequestBody } = await import("../../../contract/parseBody.js");
  const body = parseRequestBody(req.body);
  console.log("Normalized login body:", body);

  let email = body.email;
  let password = body.password;

  // Diagnostics: when fields are missing, log more info to help debugging
  if (!email || !password) {
    try {
      const util = await import('util');
      console.warn('Login diagnostics: typeof req.body =', typeof req.body);
      console.warn('Login diagnostics: Object.keys(req.body) =', Object.keys(req.body || {}));
      console.warn('Login diagnostics: util.inspect(req.body) =', util.inspect(req.body, { showHidden: true, depth: 2 }));
    } catch (e) {
      console.warn('Could not run util.inspect', e);
    }

    // Fallback extraction: try to find email/password among values
    if (!email || !password) {
      const vals = Array.isArray(body) ? body : Object.values(body || {});
      for (const v of vals) {
        if (!email && typeof v === 'string' && /@/.test(v)) { email = v; }
        if (!password && typeof v === 'string' && v.length >= 3 && !/@/.test(v)) { password = v; }
      }
    }

    if (!email || !password) {
      console.warn('Login missing email or password after fallback', { email, hasPassword: !!password });
      res.status(400).json({ status: 400, error: 'Missing email or password', debug: { keys: Object.keys(req.body || {}), typeof: typeof req.body } });
      return;
    }
  }

  if (!email || !password) {
    console.warn('Login missing email or password', { email, hasPassword: !!password });
    res.status(400).json({ status: 400, error: 'Missing email or password' });
    return;
  }

  console.log("Attempting login for email:", email);
  try {
    const rec = await AirtableHelper.getUserByEmail(email);
    if (!rec || !rec.fields) {
      res.status(200).json({ status: 200, value: 9999 });
      return;
    }
    const stored = rec.fields.password || "";
    if (String(stored) === String(password)) {
      res.status(200).json({ status: 200, value: rec.id });
    } else {
      res.status(200).json({ status: 200, value: 9999 });
    }
  } catch (err) {
    console.error('login failed', err);
    res.status(500).json({ status: 500, error: 'Internal authentication error' });
  }

}
