let ContractFunctionParameters = null

export default async function handler(req, res) {
    try {
        let FixCors = await import("../../../../contract/fixCors.js");
        await FixCors.default(res);
    } catch (error) { }



    let useContract = await import("../../../../contract/useContract.ts");
    const { sendTransaction, ReadContractByQuery, anchorVC } = await useContract.default();

    if (req.method !== 'POST') {
        res.status(405).json({ status: 405, error: "Method must have POST request" })
        return;
    }

    const { parseRequestBody } = await import("../../../../contract/parseBody.js");
    const body = parseRequestBody(req.body);
    const { userid, date, studyid } = body;
    if (!userid || !studyid) return res.status(400).json({ status: 400, error: 'Missing userid or studyid' });
    const args = [Number(userid), String(date), Number(studyid)];
    try {
        await sendTransaction("create_completed_informed_consent", args);
    } catch (e) {
        console.error('sendTransaction error', e);
        return res.status(500).json({ status: 500, error: 'Transaction failed' });
    }

    // Issue a VC off-chain and anchor its compact reference on-chain
    try {
        const { issueVc } = await import("../../../../lib/issueVc.js");
        const { vcHash } = await issueVc({ userId: Number(userid), studyId: Number(studyid), date: String(date) });
        // anchor the VC hash on-chain (anchor_vc)
        try {
            await anchorVC(Number(userid), String(vcHash));
        } catch (e) {
            console.error('anchorVC failed', e);
            // do not fail the whole request if anchoring fails; return partial success
            return res.status(200).json({ status: 200, value: 'Created', vcHash, anchorError: String(e) });
        }
        return res.status(200).json({ status: 200, value: "Created", vcHash });
    } catch (e) {
        console.error('issueVc error', e);
        return res.status(500).json({ status: 500, error: 'VC issuance failed' });
    }

}
