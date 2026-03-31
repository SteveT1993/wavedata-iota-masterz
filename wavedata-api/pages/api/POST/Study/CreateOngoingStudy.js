let ContractFunctionParameters = null

export default async function handler(req, res) {
  try {
    let FixCors = await import("../../../../contract/fixCors.js");
    await FixCors.default(res);
  } catch (error) {}


    let useContract = await import("../../../../contract/useContract.ts");
    const { sendTransaction} = await useContract.default();
    
    if (req.method !== 'POST') {
      res.status(405).json({ status: 405, error: "Method must have POST request" })
      return;
    }
  
    const rawBody = req.body;
    const body = (typeof rawBody === 'string') ? (() => {
      try { return JSON.parse(rawBody); } catch (e) {
        const params = new URLSearchParams(rawBody);
        const parsed = {};
        for (const [k, v] of params.entries()) parsed[k] = v;
        return parsed;
      }
    })() : (rawBody && typeof rawBody === 'object' ? Object.assign({}, rawBody) : {});

    const { studyid, userid, given_permission } = body;

    const studyIdNum = Number(studyid);
    const userIdNum = Number(userid);
    if (!Number.isFinite(studyIdNum) || !Number.isInteger(studyIdNum)) {
      res.status(400).json({ status: 400, error: 'Invalid or missing `studyid` (must be integer).' });
      return;
    }
    if (!Number.isFinite(userIdNum) || !Number.isInteger(userIdNum)) {
      res.status(400).json({ status: 400, error: 'Invalid or missing `userid` (must be integer).' });
      return;
    }

    const args = [studyIdNum, userIdNum, String((new Date()).toISOString()), String(given_permission)];
    await sendTransaction("create_ongoing_study", args);
           
    res.status(200).json({ status: 200, value: "Created" })
  
  }
  