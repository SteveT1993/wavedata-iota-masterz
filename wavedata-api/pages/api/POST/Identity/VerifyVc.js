import crypto from 'crypto';

export default async function handler(req, res) {
  try {
    const FixCors = await import('../../../../contract/fixCors.js');
    await FixCors.default(res);
  } catch (e) {}

  if (req.method !== 'POST') return res.status(405).json({ status: 405, error: 'Method must be POST' });
  const { parseRequestBody } = await import('../../../../contract/parseBody.js');
  const body = parseRequestBody(req.body);
  const { vcHash } = body;
  if (!vcHash) return res.status(400).json({ status: 400, error: 'Provide vcHash' });

  try {
    const airtable = await import('../../../../lib/airtable_helper.js');
    const rec = await airtable.getVcByHash(String(vcHash));
    if (!rec) return res.status(404).json({ status: 404, error: 'Not found' });

    // Basic verification: compare sha256(JSON.stringify(payload)) against vcHash suffix
    const payloadJson = rec.payload || '';
    const parsed = typeof payloadJson === 'string' ? payloadJson : JSON.stringify(payloadJson);
    const hash = crypto.createHash('sha256').update(parsed).digest('hex');
    const expected = `vc:${hash}`;
    const ok = expected === String(vcHash);

    // Try identity-wasm verification if available and not a fallback proof
    let identityResult = null;
    try {
      const identity = await import('@iota/identity-wasm');
      if (identity && identity.LinkedDataProof && typeof identity.LinkedDataProof.verify === 'function') {
        try {
          identityResult = await identity.LinkedDataProof.verify(JSON.parse(parsed));
        } catch (e) {
          identityResult = { error: String(e) };
        }
      }
    } catch (e) {}

    return res.status(200).json({ status: 200, ok, expected, vcHash, identityResult });
  } catch (e) {
    console.error('VerifyVc error', e);
    return res.status(500).json({ status: 500, error: 'Server error' });
  }
}
