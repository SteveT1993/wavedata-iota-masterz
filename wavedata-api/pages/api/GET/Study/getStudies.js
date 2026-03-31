
export default async function handler(req, res) {
  try {
    let FixCors = await import("../../../../contract/fixCors.js");
    await FixCors.default(res);
  } catch (error) {}
  
  let useContract = await import("../../../../contract/useContract.ts");
  const { signerAddress, ParseBigNum, sendTransaction, getAllStudies, getStudy } = await useContract.default();

  let Studies = [];
  const normalize = (v) => {
    if (v === null || v === undefined) return v;
    if (typeof v === 'string') {
      try { return JSON.parse(v); } catch (e) { return v; }
    }
    return v;
  };
  // Use the contract view function that returns all studies
  let allStudies = normalize(await getAllStudies()) || [];
  if (Array.isArray(allStudies) && allStudies.length > 0) {
    for (let si = 0; si < allStudies.length; si++) {
      const study_element = allStudies[si] || {};
      let study_title = {};
      try {
        const rawTitles = study_element.titles || study_element.study_titles || '';
        if (rawTitles && typeof rawTitles === 'string') study_title = JSON.parse(rawTitles) || {};
        else if (rawTitles && typeof rawTitles === 'object') study_title = rawTitles;
      } catch (e) { study_title = {} }
      // try to obtain study titles from contract (studyTitles is a view function)
      let draft_subjects = [];
      try {
        const studyFull = await getStudy(Number(study_element.study_id)) || {};
        const titles = studyFull?.titles || studyFull?.studyTitles || '';
        if (titles && typeof titles === 'string') {
          try { study_title = JSON.parse(titles); } catch (e) { study_title = {} }
        } else if (titles && typeof titles === 'object') study_title = titles;
      } catch (e) { /* ignore */ }

    var newStudy = {
      id: Number(study_element.study_id),
      title: study_element.title,
      image: study_element.image,
      description: study_element.description,
      contributors: Number(study_element.contributors),
      audience: Number(study_element.audience),
      budget: ParseBigNum(study_element.budget) ,
      permissions: study_element.permission,
      study_title:study_title,
      subjects:draft_subjects
    };
    Studies.push(newStudy);
    }
  }
  res.status(200).json({ value: JSON.stringify(Studies) })
}
