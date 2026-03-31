let ContractFunctionParameters = null

export default async function handler(req, res) {
  try {
    let FixCors = await import("../../../../../contract/fixCors.js");
    await FixCors.default(res);
  } catch (error) {}



  let useContract = await import("../../../../../contract/useContract.ts");
  const { ParseBigNum, sendTransaction, getSurvey, getUserDetails } = await useContract.default();
    
  if (req.method !== 'POST') {
    res.status(405).json({ status: 405, error: "Method must have POST request" })
    return;
  }

  const { parseRequestBody } = await import("../../../../../contract/parseBody.js");
  const body = parseRequestBody(req.body);
  const { surveyid, userid, date, studyid } = body;
  if (!surveyid || !userid) return res.status(400).json({ status: 400, error: 'Missing surveyid or userid' });

    let survey_element = await getSurvey(Number(surveyid)) || {};
  
  let details_element = await getUserDetails(Number(userid)) || [];
  const normalize = (v) => {
    if (v === null || v === undefined) return v;
    if (typeof v === 'string') {
      try { return JSON.parse(v); } catch (e) { return v; }
    }
    return v;
  };
  details_element = normalize(details_element) || [];

  let credits = Number(ParseBigNum((details_element[1] ?? 0))) + Number(ParseBigNum(survey_element.reward ?? 0));
  try {
    const AirtableHelper = await import("../../../../../lib/airtable_helper.js");
    const imageUrl = String(details_element[0] ?? '');
    let imgRecordId = null;
    if (imageUrl) {
      imgRecordId = await AirtableHelper.createUserImage(String(userid), imageUrl);
    }
    const crypto = await import('crypto');
    const anchor = imgRecordId ? crypto.createHash('sha256').update(String(imgRecordId) + ':' + Date.now()).digest('hex') : '';
    const args1 = [Number(userid), String(anchor), Number(Number(credits) * 1e9)];
    await sendTransaction("update_user", args1);
  } catch (e) {
    // fallback: send empty image but still update credits
    const args1 = [Number(userid), String(''), Number(Number(credits) * 1e9)];
    await sendTransaction("update_user", args1);
  }
  const args2 = [Number(surveyid), Number(userid), String(date), Number(studyid)];
  await sendTransaction("create_completed_surveys", args2);

  res.status(200).json({ status: 200, value: "Created" })

}
