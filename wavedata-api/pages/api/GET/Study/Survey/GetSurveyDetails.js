export default async function handler(req, res) {
	try {
		let FixCors = await import("../../../../../contract/fixCors.js");
		await FixCors.default(res);
	} catch (error) {}

	let useContract = await import("../../../../../contract/useContract.ts");
	const { signerAddress, sendTransaction, ParseBigNum, ReadContractByQuery, getSurvey, viewAllCategories, getSections } = await useContract.default();

	let survey_element = await getSurvey(Number(req.query.surveyid)) || {};
	var new_survey = {
		id: Number(survey_element.survey_id),
		study_id: Number(survey_element.study_id),
		user_id: Number(survey_element.user_id),
		name: survey_element.name,
		description: survey_element.description,
		date: survey_element.date,
		image: survey_element.image,
		reward: ParseBigNum(survey_element.reward),
		submission: Number(survey_element?.submission)
	};
	// Fetch categories via contract view
	let allCategory = [];
	try {
		const cats = await viewAllCategories() || [];
		if (Array.isArray(cats)) {
			for (let ci = 0; ci < cats.length; ci++) {
				const c = cats[ci] || {};
				allCategory.push({ name: c.name, image: c.image });
			}
		}
	} catch (e) { allCategory = [] }
	let secionElement = await getSections(Number(req.query.surveyid)) || '[]';
	let sectionsParsed = [];
	try {
		if (typeof secionElement === 'string') sectionsParsed = JSON.parse(secionElement) || [];
		else if (Array.isArray(secionElement)) sectionsParsed = secionElement;
	} catch (e) { sectionsParsed = [] }

	let final = {
		Survey: new_survey,
		Sections: sectionsParsed,
		Categories: allCategory
	};


	res.status(200).json({status: 200, value: final});
	return;
}

