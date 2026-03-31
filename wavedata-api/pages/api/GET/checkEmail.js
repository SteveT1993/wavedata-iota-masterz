
export default async function handler(req, res) {
  try {
    let FixCors = await import("../../../contract/fixCors.js");
    await FixCors.default(res);
  } catch (error) {}

  const AirtableHelper = await import("../../../lib/airtable_helper.js");
  const email = typeof req.query.email === 'string' ? req.query.email : String(req.query.email ?? '');
  try {
    const rec = await AirtableHelper.getUserByEmail(email);
    const value = rec ? rec.id : "9999";
    res.status(200).json({ value });
  } catch (e) {
    console.error('checkEmail failed', e);
    res.status(500).json({ value: "9999" });
  }
}
