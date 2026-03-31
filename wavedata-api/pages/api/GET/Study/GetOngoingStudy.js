
export default async function handler(req, res) {
  try {
    let FixCors = await import("../../../../contract/fixCors.js");
    await FixCors.default(res);
  } catch (error) {}

  let useContract = await import("../../../../contract/useContract.ts");
    const { signerAddress, ParseBigNum, sendTransaction, ReadContractByQuery, getStudy, getSurvey, getAllSurveysIdByStudy, getAllCompletedSurveysIdByUser, getCompletedInformedConsentId, getOngoingStudy, getCompletedSurveyById, getCompletedInformedById } = await useContract.default();

  // normalize helper to parse possible JSON-string returns
  const normalize = (v) => {
    if (v === null || v === undefined) return v;
    if (typeof v === 'string') {
      try { return JSON.parse(v); } catch (e) { return v; }
    }
    return v;
  };

  // getOngoingStudy returns numeric 9999 when not found; map to "False" to match Hedera API
  const rawStudyId = await getOngoingStudy(Number(req.query.userid));
  let study_id = (rawStudyId === 9999 || rawStudyId == "9999"  || rawStudyId === null || rawStudyId === undefined) ? "False" : String(rawStudyId);
  if (study_id !== "False") {
    
    let study_element = normalize(await getStudy(Number(study_id))) || {};
    var newStudy = {
      id: Number(study_element.study_id),
      title: study_element.title,
      image: study_element.image,
      description: study_element.description,
      contributors: Number(study_element.contributors),
      audience: Number(study_element.audience),
      budget: ParseBigNum(study_element.total_spending_limit) 
    };
    let all_surveys = normalize(await getAllSurveysIdByStudy(Number(study_id))) || [];

    let all_study_surveys = [];
    for (let i = 0; i < all_surveys.length; i++) {
      let survey_element = await getSurvey(Number(all_surveys[i])) || {};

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
      all_study_surveys.push(new_survey);
    }

    let all_completed_surveys = await getAllCompletedSurveysIdByUser(Number(req.query.userid)) || [];
    // The contract exposes the list of completed survey ids; fetch full entries to match Hedera
    let all_study_completed_surveys = [];
    for (let ci = 0; ci < all_completed_surveys.length; ci++) {
      const cid = Number(all_completed_surveys[ci]);
      const completed_entry = await getCompletedSurveyById(Number(cid));
      if (completed_entry) {
        // completed_entry can be an array [id, study_id, user_id, survey_id, date]
        const completed_obj = {
          id: Number(completed_entry[0] ?? completed_entry.completed_survey_id ?? cid),
          study_id: Number(completed_entry[1] ?? completed_entry.study_id ?? 0),
          user_id: Number(completed_entry[2] ?? completed_entry.user_id ?? 0),
          survey_id: Number(completed_entry[3] ?? completed_entry.survey_id ?? 0),
          date: completed_entry[4] ?? completed_entry.date ?? ""
        };
        
        if (completed_obj.study_id === Number(study_id) && completed_obj.id != "9999") {
          all_study_completed_surveys.push(completed_obj);
        }
      }
    }



    let completed_informed_consent_raw = await getCompletedInformedConsentId(Number(req.query.userid), Number(study_id));
    let completed_informed_consent = (completed_informed_consent_raw === 9999 || completed_informed_consent_raw == "9999" ) ? "False" : Number(completed_informed_consent_raw);
    if (completed_informed_consent !== "False") {
      const ci = await getCompletedInformedById(Number(completed_informed_consent));
      if (ci) {
        completed_informed_consent = {
          id: Number(ci[0] ?? ci.completed_informed_consent_id ?? completed_informed_consent),
          study_id: Number(ci[1] ?? ci.study_id ?? 0),
          user_id: Number(ci[2] ?? ci.user_id ?? 0),
          date: ci[3] ?? ci.date ?? ""
        };
      } else {
        console.warn('GetOngoingStudy: completed informed consent details not found for id', completed_informed_consent);
        // keep numeric id as fallback (existing behavior)
      }

    }

    let finalObject={
      Study:newStudy,
      Survey: all_study_surveys,
      Completed: all_study_completed_surveys,
      CompletedInformed: completed_informed_consent
    }
    res.status(200).json({ status:200,value: JSON.stringify(finalObject) })
    return;
  }
  
  res.status(200).json({ status:400, value: "None" })

}
