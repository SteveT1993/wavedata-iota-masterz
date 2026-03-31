let ContractFunctionParameters = null

export default async function handler(req, res) {
  try {
    let FixCors = await import("../../../../../contract/fixCors.js");
    await FixCors.default(res);
  } catch (error) { }


  function sleep(ms) {
    return new Promise(resolve => setTimeout(resolve, ms));
  }
  let useContract = await import("../../../../../contract/useContract.ts");
  const { sendTransaction } = await useContract.default();


  if (req.method !== 'POST') {
    res.status(405).json({ status: 405, error: "Method must have POST request" })
    return;
  }
  // Support both JSON body and form-encoded bodies where the payload is the first key
  let alldata = [];
  try {
    const { parseRequestBody } = await import("../../../../../contract/parseBody.js");
    const body = parseRequestBody(req.body);
    if (Array.isArray(body)) alldata = body;
    else {
      const firstKey = Object.keys(body)[0];
      const maybe = body[firstKey];
      if (typeof maybe === 'string') alldata = JSON.parse(maybe);
      else if (Array.isArray(maybe)) alldata = maybe;
      else if (typeof rawBody === 'string') alldata = JSON.parse(rawBody);
    }
  } catch (e) {
    return res.status(400).json({ status: 400, error: 'Invalid payload' });
  }

  if (!Array.isArray(alldata)) return res.status(400).json({ status: 400, error: 'Expected array payload' });

  for (let i = 0; i < alldata.length; i++) {
    const item = alldata[i];
    const { studyid, userid, surveyid, sectionid, questionid, answer } = item || {};
    const args = [Number(studyid), Number(userid), Number(surveyid), String(sectionid), String(questionid), String(answer)];
    try {
      await sendTransaction("create_question_answer", args);
    } catch (e) {
      console.error('CreateQuestionAnswer failed', e);
    }
    await sleep(250);
  }


  res.status(200).json({ status: 200, value: "Created" })

}
