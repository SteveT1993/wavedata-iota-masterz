let ContractFunctionParameters = null

export default async function handler(req, res) {
	try {
		let FixCors = await import("../../../contract/fixCors.js");
		await FixCors.default(res);
	} catch (error) {}

	let useContract = await import("../../../contract/useContract.ts");
	const {contract, signerAddress, sendTransaction, ReadContractByQuery, base64DecodeUnicode} = await useContract.default();

	if (req.method !== "POST") {
		res.status(405).json({status: 405, error: "Method must have POST request"});
		return;
	}
  const headers = {
		"accept": "application/fhir+json",
		"x-api-key": "FLD8rH3oH574iF4tmRdLo4hUBWEzooD23yr3RxTd"
	};

	const { parseRequestBody } = await import("../../../contract/parseBody.js");
	const body = parseRequestBody(req.body);
	const {userid, givenname, identifier, patientid, walletaddress} = body;
	if (!userid || !patientid) {
		res.status(400).json({status: 400, error: 'Missing userid or patientid'});
		return;
	}
	let patient_details = await (await fetch(`https://fhir.kecqr0ds8j10.workload-prod-fhiraas.isccloud.io/Patient/${Number(patientid)}`, {headers})).json();
	let diagnostic_details = await (await fetch(`https://fhir.kecqr0ds8j10.workload-prod-fhiraas.isccloud.io/DiagnosticReport?patient=${Number(patientid)}`, {headers})).json();
	let allDiagnostic = await diagnostic_details.entry;

	let DiseasesDiagnostic = allDiagnostic[allDiagnostic.length - 1]["resource"]["presentedForm"][0]["data"];
	let decodedDisease = base64DecodeUnicode(DiseasesDiagnostic);

	// Persist full FHIR data to Airtable and anchor only a hash on-chain
	try {
		const AirtableHelper = await import("../../../lib/airtable_helper.js");
		const fhirRecordId = await AirtableHelper.createOrUpdateFhir(String(userid), {
			family_name: patient_details["name"][0]['family'],
			given_name: givenname,
			identifier: identifier,
			phone: patient_details["telecom"][0]["value"].toString(),
			gender: patient_details["gender"],
			birth_date: patient_details["birthDate"],
			about: decodedDisease,
			patient_id: patientid,
			walletaddress: walletaddress
		});

		const crypto = await import('crypto');
		const anchor = crypto.createHash('sha256').update(String(fhirRecordId) + ':' + Date.now()).digest('hex');

		// send only anchor on-chain (no raw PII)
		// Anchor the FHIR record on-chain (anchor string only, no raw PII)
		const args = [Number(userid), String(anchor)];
		await sendTransaction("anchor_vc", args);

		res.status(200).json({status: 200, value: "Updated!", bodies: [Number(userid), fhirRecordId, anchor]});
	} catch (e) {
		console.error('update_fhir error', e);
		res.status(500).json({ status: 500, error: 'Failed to update FHIR' });
	}
}
