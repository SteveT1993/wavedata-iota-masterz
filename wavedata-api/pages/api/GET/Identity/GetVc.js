export default async function handler(req, res) {
  try {
    const FixCors = await import('../../../../../contract/fixCors.js');
    await FixCors.default(res);
  } catch (e) {}

  const { vcHash, userId } = req.query;
  if (!vcHash && !userId) return res.status(400).json({ status: 400, error: 'Provide vcHash or userId' });
  try {
    const airtable = await import('../../../../../lib/airtable_helper.js');
    if (vcHash) {
      const rec = await airtable.getVcByHash(String(vcHash));
      if (!rec) return res.status(404).json({ status: 404, error: 'Not found' });
      return res.status(200).json({ status: 200, record: rec });
    }
    // fallback: search by userId
    const r = await fetch(`${process.env.NEXT_PUBLIC_API_BASE || ''}/api/GET/Identity/GetVc?userId=${encodeURIComponent(String(userId))}`);
    const json = await r.json();
    return res.status(200).json(json);
  } catch (e) {
    console.error('GetVc error', e);
    return res.status(500).json({ status: 500, error: 'Server error' });
  }
}
