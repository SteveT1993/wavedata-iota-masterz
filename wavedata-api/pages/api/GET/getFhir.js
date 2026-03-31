export default async function handler(req, res) {
	try {
		let FixCors = await import("../../../contract/fixCors.js");
		await FixCors.default(res);
	} catch (error) {}

	let useContract = await import("../../../contract/useContract.ts");
	const { getUserDetails, getFhir } = await useContract.default();
    
	let userdetails = await getUserDetails(Number(req.query.userid)) || [];
	// Defensive normalization: devInspect may return a stringified tuple or an array
	const normalize = (v) => {
		if (v === null || v === undefined) return v;
		if (typeof v === 'string') {
			try { return JSON.parse(v); } catch (e) { return v; }
		}
		return v;
	};
	userdetails = normalize(userdetails) || [];
	let fhir_element = normalize(await getFhir(Number(req.query.userid))) || {};

	var bDate = new Date(fhir_element.birth_date);
	var nDate =new Date()
	let currentAge = nDate.getFullYear()- bDate.getFullYear();

	var newFhir = {
		id: Number(req.query.userid),
		family_name: fhir_element.family_name,
		given_name: fhir_element.given_name,
		identifier: fhir_element.identifier,
		phone: fhir_element.phone,
		gender: fhir_element.gender,
		birth_date: fhir_element.birth_date,
		age:currentAge,
		about: fhir_element.about,
		patient_id: fhir_element.patient_id,
		walletaddress: userdetails[4] || '',
		image: fhir_element.image,
		credits: fhir_element.credits
	};
	

	res.status(200).json({value: newFhir});
}

