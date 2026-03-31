
export default async function handler(req, res) {
  try {
    let FixCors = await import("../../../../contract/fixCors.js");
    await FixCors.default(res);
  } catch (error) {}

  let useContract = await import("../../../../contract/useContract.ts");
    const { signerAddress, ParseBigNum, sendTransaction, getAllStudies, getOngoingStudy, getStudy } = await useContract.default();
  const normalize = (v) => {
    if (v === null || v === undefined) return v;
    if (typeof v === 'string') {
      try { return JSON.parse(v); } catch (e) { return v; }
    }
    return v;
  };

  // Use helper functions that extract emitted events for reliable shapes
  let study_id = normalize(await getOngoingStudy(Number(req.query.userid))) || "9999";
    let all_available_studies = [];
    const allStudies = normalize(await getAllStudies()) || [];
    if (Array.isArray(allStudies)) {
      for (let si = 0; si < allStudies.length; si++) {
        const study_element = allStudies[si] || {};
        let ages_groups = [];
        try {
          const studyFull = await getStudy(Number(study_element.study_id)) || {};
          const ages = studyFull?.ages || studyFull?.studyAges || '';
          if (ages && typeof ages === 'string' && ages !== '') ages_groups = JSON.parse(ages);
          else if (Array.isArray(ages)) ages_groups = ages;
        } catch (e) { ages_groups = [] }

        // load study titles (per-age titles)
        let parsedTitles = {};
        try {
          const studyFull2 = await getStudy(Number(study_element.study_id)) || {};
          const titles = studyFull2?.titles || studyFull2?.studyTitles || '';
          if (titles && typeof titles === 'string' && titles !== '') parsedTitles = JSON.parse(titles);
          else if (typeof titles === 'object') parsedTitles = titles;
        } catch (e) { parsedTitles = {} }

        var newStudy = {
          id: Number(study_element.study_id),
        title: study_element.title,
          image: study_element.image,
          description: study_element.description,
          contributors: Number(study_element.contributors),
          audience: Number(study_element.audience),
          budget: ParseBigNum(study_element.budget),
          permissions: (study_element.permission),
          study_title: study_element.title,
          ages_groups: ages_groups,
          study_titles: parsedTitles
        };

        if (study_id != "9999" ) {
          if (Number(study_id) !== newStudy.id) all_available_studies.push(newStudy);
        } else {
          all_available_studies.push(newStudy);
        }
      }
    }

    res.status(200).json({ status: 200, value: JSON.stringify(all_available_studies) })
    return;
}
