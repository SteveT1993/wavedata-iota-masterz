
let ContractFunctionParameters = null

export default async function handler(req, res) {
  try {
    let FixCors = await import("../../../../../contract/fixCors.js");
    await FixCors.default(res);
  } catch (error) {}



  let useContract = await import("../../../../../contract/useContract.ts");
  const contractHelpers = await useContract.default();
  const { sendTransaction, sendNative } = contractHelpers;
    
  if (req.method !== 'POST') {
    res.status(405).json({ status: 405, error: "Method must have POST request" })
    return;
  }

  const { parseRequestBody } = await import("../../../../../contract/parseBody.js");
  const body = parseRequestBody(req.body);
  const { userid, amount, walletAddress } = body;
  if (!userid || !amount) return res.status(400).json({ status: 400, error: 'Missing userid or amount' });

  const sanitizeWalletAddress = (w) => {
    if (w === null || w === undefined) return w;
    const s = String(w).trim();
    const idx = s.toLowerCase().indexOf('0x');
    return idx === -1 ? s : s.substring(idx);
  };
  const sanitizedWallet = sanitizeWalletAddress(walletAddress);

  const atomicAmount = Number(Number(amount) * 1e9);
  const args = [Number(userid), atomicAmount];
  let output = await sendTransaction("withdraw_amount", args);

  // send native IOTA from server signer to user wallet (best-effort)
    try {
    if (sendNative) {
      await sendNative(String(sanitizedWallet), atomicAmount);
    }
  } catch (e) {
    // log but don't include native transfer in response to match Hedera API shape
    console.error('sendNative failed', e);
  }

  res.status(200).json({ status: 200, value: "Updated", output: JSON.stringify(output) });

}
