
export default async function handler(req, res) {
    try {
        let FixCors = await import("../../../../contract/fixCors.js");
        await FixCors.default(res);
    } catch (error) { }

    let useContract = await import("../../../../contract/useContract.ts");
    const { signerAddress, ParseBigNum, sendTransaction, getFhir, getStudy } = await useContract.default();
    const { study_id, user_id } = req.query;

    //Current Age
    let fhir_element = await getFhir(Number(user_id)) || {};
    console.log('fhir_element', fhir_element);
    var bDate = new Date(fhir_element.birth_date);
    var nDate = new Date()
    let currentAge = nDate.getFullYear() - bDate.getFullYear(); //36


    let study_element = await getStudy(Number(study_id)) || {};


    let ages_groups = [];
    try {
        const studyFull = await getStudy(Number(study_id)) || {};
        let ages = studyFull?.ages || studyFull?.studyAges || '';
        if (ages !== '') ages_groups = Array.isArray(ages) ? ages : (typeof ages === 'string' ? JSON.parse(ages) : []);
    } catch (e) { }

    //Elligible Age
    let eligible_age_group = ages_groups.filter((val) => {
        if (!val.older) {
            //20 < 36 && 36 < 25
            if (val.from < currentAge && currentAge < val.to) {
                return true;
            }
        } else {
            // 25 < 36 
            if (val.from < currentAge) return true;
        }
        return false;
    });

    // Defensive: ensure eligible_age_group has at least one entry so frontend
    // code that indexes [0] does not crash. Prefer an actual matching age
    // group; otherwise fall back to the first defined group or a safe default.
    if (!Array.isArray(eligible_age_group) || eligible_age_group.length === 0) {
        if (Array.isArray(ages_groups) && ages_groups.length > 0) {
            eligible_age_group = [ages_groups[0]];
        } else {
            eligible_age_group = [{ id: 0, from: 0, to: 200, older: false }];
        }
    }

    //Load Study Title
    let study_title = {};
    try {
        const studyFull2 = await getStudy(Number(study_id)) || {};
        let titles = studyFull2?.titles || studyFull2?.studyTitles || '';
        if (titles && typeof titles === 'string' && titles !== "") {
            try {
                study_title = JSON.parse(titles);
            } catch (e) { study_title = {} }
        } else if (titles && typeof titles === 'object') {
            study_title = titles;
        }
    } catch (e) { study_title = {} }

    //Eligible study title for the user (if any)
    let study_title_elligible = "";
    if (eligible_age_group.length > 0) {
        study_title_elligible = study_title[eligible_age_group[0]?.id] || "";
    }



    var newStudy = {
        id: Number(study_id),
        title: study_element.title,
        image: study_element.image,
        description: study_element.description,
        contributors: Number(study_element.contributors),
        audience: Number(study_element.audience),
        budget: ParseBigNum(study_element.budget),
        permissions: (study_element.permission),
        study_title: study_title_elligible,
        ages_groups: ages_groups,
        eligible_age_group: eligible_age_group
    };

    
    res.status(200).json({ status: 200, value: JSON.stringify(newStudy) })
    
    return;

}
