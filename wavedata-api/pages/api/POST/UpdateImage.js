let ContractFunctionParameters = null

export default async function handler(req, res) {
  try {
    let FixCors = await import("../../../contract/fixCors.js");
    await FixCors.default(res);
  } catch (error) {}


    let useContract = await import("../../../contract/useContract.ts");
    const { sendTransaction, getUserDetails, ParseBigNum } = await useContract.default();
  
    if (req.method !== 'POST') {
      res.status(405).json({ status: 405, error: "Method must have POST request" })
      return;
    }
  
    const { parseRequestBody } = await import("../../../contract/parseBody.js");
    const body = parseRequestBody(req.body);
    const { userid, image } = body;
    if (!userid) {
      res.status(400).json({ status: 400, error: 'Missing userid' });
      return;
    }
    const safeNormalize = (v) => {
      if (v === null || v === undefined) return v;
      if (typeof v === 'string') {
        try { return JSON.parse(v); } catch (e) { return v; }
      }
      return v;
    };
    let details_element = safeNormalize(await getUserDetails(Number(userid))) || [];

  const parsedBalance = (() => {
    try {
      return Number(ParseBigNum((details_element[1] ?? 0)) * 1e9);
    } catch (e) { return 0 }
  })();

  try {
    const AirtableHelper = await import("../../../lib/airtable_helper.js");
    const imgRecordId = await AirtableHelper.createUserImage(String(userid), String(image));
    const crypto = await import('crypto');
    const anchor = crypto.createHash('sha256').update(String(imgRecordId) + ':' + Date.now()).digest('hex');

    const args = [Number(userid), String(anchor), parsedBalance];
    await sendTransaction("update_user", args);
    res.status(200).json({ status: 200, value: "Updated!", bodies: [Number(userid), imgRecordId, anchor] })
  } catch (e) {
    console.error('update_user failed', e);
    res.status(500).json({ status: 500, error: 'Transaction failed' })
  }
  
  }
  