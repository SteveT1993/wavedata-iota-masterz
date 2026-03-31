export default async function handler(req, res) {
  try {
    const FixCors = await import('../../../../contract/fixCors.js');
    await FixCors.default(res);
  } catch (e) {}

  if (req.method !== 'POST') return res.status(405).json({ status: 405, error: 'Method must be POST' });

  const { parseRequestBody } = await import('../../../../contract/parseBody.js');
  const body = parseRequestBody(req.body);
  const { userId, studyId, date, claims } = body;
  if (!userId || !studyId) return res.status(400).json({ status: 400, error: 'Missing userId or studyId' });

  try {
    const useContract = await import('../../../../contract/useContract.ts');
    const { anchorVC } = await useContract.default();
    const { issueVc } = await import('../../../../lib/issueVc.js');

    const { vcHash, payload } = await issueVc({ userId: Number(userId), studyId: Number(studyId), date: String(date), claims });

    try {
      await anchorVC(Number(userId), String(vcHash));
    } catch (e) {
      console.error('anchorVC failed', e);
      return res.status(200).json({ status: 200, vcHash, payload, anchorError: String(e) });
    }

    return res.status(200).json({ status: 200, vcHash, payload });
  } catch (e) {
    console.error('issueVc endpoint error', e);
    return res.status(500).json({ status: 500, error: 'Server error' });
  }
}
