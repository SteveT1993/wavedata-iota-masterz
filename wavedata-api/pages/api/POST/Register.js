
let ContractFunctionParameters = null

export async function GenerateAccessToken(fullname) {
	return "daf69cba6bb256a687c8c73e229f54d3";
}
export default async function handler(req, res) {
	try {
		let FixCors = await import("../../../contract/fixCors.js");
		await FixCors.default(res);
	} catch (error) {}

	let useContract = await import("../../../contract/useContract.ts");
	const { sendTransaction, checkEmail } = await useContract.default();
	if (req.method !== "POST") {
		res.status(405).json({status: 405, error: "Register must have POST request"});
		return;
	}
	const { parseRequestBody } = await import("../../../contract/parseBody.js");
	const body = parseRequestBody(req.body);
	const {fullname, email, birth_date, password} = body;
	const safeNormalize = (v) => {
		if (v === null || v === undefined) return v;
		if (typeof v === 'string') {
			try { return JSON.parse(v); } catch (e) { return v; }
		}
		return v;
	};
		try {
			const AirtableHelper = await import("../../../lib/airtable_helper.js");

			// First check Airtable for existing email
			const existing = await AirtableHelper.getUserByEmail(email);
			if (existing) {
				res.status(403).json({ status: 403, error: "Account already exists" });
				return;
			}

			const recordId = await AirtableHelper.createUser({ name: fullname, email, password, image: "https://i.postimg.cc/SsxGw5cZ/person.jpg", credits: 0 });

			// compute anchor hash of Airtable record id + timestamp
			const crypto = await import('crypto');
			const anchor = crypto.createHash('sha256').update(String(recordId) + ':' + Date.now()).digest('hex');

			// send only the anchor on-chain instead of raw PII (walletaddress empty from server)
			const args = [String(anchor), String("")];
			await sendTransaction("create_account", args);
			res.status(200).json({status: 200, value: "Registered!"});
		} catch (e) {
			console.error('register error', e);
			res.status(500).json({ status: 500, error: 'Registration failed' });
		}
}

