export default async function handler(req, res) {
  try {
    const FixCors = await import('../../../../contract/fixCors.js');
    await FixCors.default(res);
  } catch (e) {}

  if (req.method !== 'POST') return res.status(405).json({ status: 405, error: 'Method must be POST' });
  const { parseRequestBody } = await import('../../../../contract/parseBody.js');
  const body = parseRequestBody(req.body);
  const { vcHash, anchorId } = body;
  if (!vcHash) return res.status(400).json({ status: 400, error: 'Provide vcHash' });

  try {
    const airtable = await import('../../../../lib/airtable_helper.js');
    await airtable.updateVcStatus(String(vcHash), 'revoked');

    // Optionally revoke on-chain if anchorId provided
    if (anchorId) {
      try {
        const useContract = await import('../../../../contract/useContract.ts');
        const { sendTransaction } = await useContract.default();
        await sendTransaction('revoke_anchor', [Number(anchorId)]);
      } catch (e) {
        console.warn('on-chain revoke failed', e);
      }
    }

    return res.status(200).json({ status: 200, vcHash, revoked: true });
  } catch (e) {
    console.error('RevokeVc error', e);
    return res.status(500).json({ status: 500, error: 'Server error' });
  }
}
