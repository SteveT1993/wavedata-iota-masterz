import { Buffer } from "buffer";
import { IotaClient, getFullnodeUrl } from '@iota/iota-sdk/client';
import { Transaction } from '@iota/iota-sdk/transactions';
import { Ed25519Keypair } from '@iota/iota-sdk/keypairs/ed25519';
import { toSerializedSignature } from '@iota/iota-sdk/cryptography';
import { PACKAGE_ID, STATE_OBJECT, MODULE, recoveryPhrase } from './networkConfig';

// This server-side helper provides similar methods to the client-side IOTAContext
// It derives a signer from `recoveryPhrase` and exposes:
// - contract: the IOTA client
// - signerAddress: derived address
// - sendTransaction(method, args): submits a signed transaction calling the Move entry function
// - ReadContractByQuery(query, args): uses devInspectTransactionBlock to read view functions
// - ParseBigNum, base64DecodeUnicode helpers

export default async function useContract() {
  const env: any = (globalThis as any).process?.env ?? {};
  const nodeUrl = env.IOTA_NODE_URL || env.RPC_PROVIDER_URL || getFullnodeUrl('testnet');
  const hrp = env.IOTA_HRP || 'atoi';
  const client = new IotaClient({ url: nodeUrl });

  // Derive a signer from mnemonic (recoveryPhrase). The iota-sdk expects a signer object with a sign method.
  let signer: any = null;
  let signerAddress: string | null = null;
  if (recoveryPhrase) {
    try {
      // Derive Ed25519 keypair from mnemonic
      const keypair = Ed25519Keypair.deriveKeypair(recoveryPhrase);
      signer = keypair;
      // derive the normalized IOTA address from public key
      signerAddress = keypair.getPublicKey().toIotaAddress();
    } catch (e) {
      signer = null;
      signerAddress = null;
    }
  }

  // Helper: Read-only devInspectTransactionBlock
  async function ReadContractByQuery(query: string, args: any[] = []) {
    const tx = new Transaction();
    const mapArg = (a: any, idx: number) => {
      if (typeof a === 'bigint') return tx.pure.u64(a);
      if (typeof a === 'number') {
         return tx.pure.u64((a));
      }
      if (typeof a === 'string') {
  
        return tx.pure.string(a);
      }
      return tx.pure.string(String(a));
    };
    const mapped = (args || []).map((a, i) => mapArg(a, i));
    tx.moveCall({ target: `${PACKAGE_ID}::${MODULE}::${query}`, arguments: [tx.object(STATE_OBJECT), ...mapped] });
    try {
      const sender: string = signerAddress ?? '';
      const result: any = await client.devInspectTransactionBlock({ transactionBlock: tx, sender });
  
      // try to extract value similar to client-side helper
      const returnValues = result.returnValues ?? result.results?.[0]?.returnValues;
      if (!returnValues) return null;
      const first = returnValues[0];
      if (first === undefined) return null;

      let output = extractDevInspectValue(result);
      // Normalize: if extractor returned a single-element array (e.g. ["0"]),
      // unwrap to return the scalar value to match Hedera API shape.
      if (Array.isArray(output) && output.length === 1) return output[0];
      return output;
    } catch (e) {
      console.error('ReadContractByQuery error', e);
      return null;
    }
  }

    // Extract a readable JS value from a devInspect result
    function extractDevInspectValue(result: any): any {
      if (!result) return null;
      let returnValues = result.returnValues ?? result.results?.[0]?.returnValues;
      if (!returnValues || returnValues.length === 0) return null;
      const first = returnValues[0];
      if (first === undefined) return null;

      const decodeSingle = (valueCandidate: any): any => {
        if (valueCandidate === null || valueCandidate === undefined) return null;
        const cleanDecodedString = (raw: string) => {
          if (typeof raw !== 'string') return raw;
          let s = String(raw);
          // Remove common non-printable/control characters that can appear as
          // length or metadata prefixes in devInspect byte arrays
          s = s.replace(/[\x00-\x1F\x7F-\x9F]+/g, '').trim();

          // Extract JSON substring if present: take from first '{' or '[' to the
          // last matching '}' or ']' to avoid leading bytes breaking JSON.parse.
          const firstOpen = Math.min(
            ...( [s.indexOf('{') === -1 ? Infinity : s.indexOf('{'), s.indexOf('[') === -1 ? Infinity : s.indexOf('[')] )
          );
          if (firstOpen !== Infinity) {
            const lastClose = Math.max(s.lastIndexOf('}'), s.lastIndexOf(']'));
            if (lastClose >= firstOpen) {
              s = s.substring(firstOpen, lastClose + 1);
            } else {
              s = s.substring(firstOpen);
            }
          }

          // remove wrapping quotes
          if (s.length >= 2 && ((s[0] === '"' && s[s.length-1] === '"') || (s[0] === "'" && s[s.length-1] === "'"))) {
            s = s.substring(1, s.length-1).trim();
          }
          // remove single surrounding parentheses when they wrap the whole value
          if (s.length >= 2 && s[0] === '(' && s[s.length-1] === ')') {
            const inner = s.substring(1, s.length-1).trim();
            if (inner.startsWith('http') || inner.startsWith('{') || inner.startsWith('[') || inner.startsWith('"')) {
              s = inner;
            }
          }
          if (s.length >= 1 && s[0] === '(' && !s.endsWith(')')) {
            const inner = s.substring(1).trim();
            if (inner.startsWith('http') || inner.startsWith('{') || inner.startsWith('[') || inner.startsWith('"')) {
              s = inner;
            }
          }
          if (s.length >= 1 && s[s.length-1] === ')' && !s.startsWith('(')) {
            const inner = s.substring(0, s.length-1).trim();
            if (inner.startsWith('http') || inner.startsWith('{') || inner.startsWith('[') || inner.startsWith('"')) {
              s = inner;
            }
          }
          return s;
        };

        if (typeof valueCandidate === 'string') {
          const s = cleanDecodedString(valueCandidate);
          if (s === '' || s.toLowerCase() === 'none' || s.toLowerCase() === 'null') return null;
          // if looks like an integer string, coerce to Number
          if (/^[+-]?\d+$/.test(s)) return Number(s);
          try { return JSON.parse(s); } catch (e) { return s; }
        }

        if (Array.isArray(valueCandidate) && valueCandidate.every((n: any) => typeof n === 'number')) {
          try {
            const numArr = valueCandidate as number[];
            if (numArr.length > 0 && numArr.length <= 8 && numArr.every(n => Number.isInteger(n) && n >= 0 && n <= 255)) {
              let value = 0n;
              for (let i = 0; i < numArr.length; i++) {
                value |= BigInt(numArr[i]) << (BigInt(8) * BigInt(i));
              }
              return value.toString();
            }
            const decoded = new TextDecoder().decode(Uint8Array.from(numArr));
            const trimmed = cleanDecodedString(decoded);
            if (trimmed === '' || trimmed.toLowerCase() === 'none' || trimmed.toLowerCase() === 'null') return null;
            try { return JSON.parse(trimmed); } catch (e) { return trimmed; }
          } catch (e) {
            return valueCandidate;
          }
        }

        if (typeof valueCandidate === 'object') {
          const maybeBytes = (valueCandidate.bytes || valueCandidate.value || valueCandidate.data || null);
          if (Array.isArray(maybeBytes) && maybeBytes.every((n:any) => typeof n === 'number')) {
            return extractDevInspectValue({ returnValues: [ [ maybeBytes ] ] });
          }
          return valueCandidate;
        }

        return valueCandidate;
      };

      // If returnValues is an array of entries like [[valueBytes], 'type'], [[...], 'type'], ...
      const isEntryArray = Array.isArray(returnValues) && returnValues.every((it:any) => Array.isArray(it) && it.length >= 2 && typeof it[1] === 'string');
      if (isEntryArray) {
        return returnValues.map((entry: any) => {
          const raw = entry[0];
          const candidate = Array.isArray(raw) && raw.length === 1 ? raw[0] : raw;
          return decodeSingle(candidate);
        });
      }

      // If the first element is an array, it can be either:
      // - a wrapper like [value, "u64"] -> unwrap and decode value
      // - a tuple of multiple returned fields -> decode each element
      if (Array.isArray(first)) {
        if (first.length === 2 && typeof first[1] === 'string') {
          // common pattern: [value, type]
          return decodeSingle(Array.isArray(first[0]) && first[0].length === 1 ? first[0][0] : first[0]);
        }
        if (first.length > 1) {
          return first.map((v: any) => decodeSingle(Array.isArray(v) && v.length === 1 ? v[0] : v));
        }
      }

      // If it's a one-element array, decode its single member
      const valueCandidate = Array.isArray(first) && first.length === 1 ? first[0] : first;
      return decodeSingle(valueCandidate);
    }

    // Extract event payload parsed JSON by event type from a devInspect result
    function extractEventFromInspect(result: any, eventType: string) {
      if (!result || !eventType) return null;
      const event = result.events?.find((e: any) => e.type === eventType);
      if (!event) return null;
      // Some runtimes expose a parsedJson property (client-side). If present, prefer it.
      if (event.parsedJson) return event.parsedJson;
      // Otherwise, try to parse the event.data or event.fields if available
      const dataCandidate = event.data ?? event.fields ?? event.arguments ?? null;
      if (!dataCandidate) return null;
      // If it's already an object, return it
      if (typeof dataCandidate === 'object') return dataCandidate;
      // If it's a string, try JSON.parse
      if (typeof dataCandidate === 'string') {
        try { return JSON.parse(dataCandidate); } catch (e) { return dataCandidate; }
      }
      return null;
    }

    // Server-side helpers that call view/entry functions and extract emitted events (like client-side IOTAContext)
    async function getAllStudies() {
      try {
        const tx = new Transaction();
        tx.moveCall({ target: `${PACKAGE_ID}::${MODULE}::view_all_studies`, arguments: [tx.object(STATE_OBJECT)] });
        const sender = signerAddress ?? '';
        const result: any = await client.devInspectTransactionBlock({ transactionBlock: tx, sender });
        const evt = extractEventFromInspect(result, `${PACKAGE_ID}::${MODULE}::AllStudiesRetrieved`);
        if (evt) return (evt as any)?.studies || [];
        const val = extractDevInspectValue(result);
        if (!val) return [];
        if (Array.isArray(val)) return val;
        if (typeof val === 'string') {
          try { const parsed = JSON.parse(val); if (Array.isArray(parsed)) return parsed; } catch (e) {}
        }
        return [];
      } catch (e) {
        console.error('getAllStudies error', e);
        return [];
      }
    }

    async function getStudy(id: number) {
      try {
        const tx = new Transaction();
        tx.moveCall({ target: `${PACKAGE_ID}::${MODULE}::get_study`, arguments: [tx.object(STATE_OBJECT), tx.pure.u64(id)] });
        const sender = signerAddress ?? '';
        const result: any = await client.devInspectTransactionBlock({ transactionBlock: tx, sender });
        const evt = extractEventFromInspect(result, `${PACKAGE_ID}::${MODULE}::StudyRetrieved`);
        if (evt) return (evt as any) || null;
        const val = extractDevInspectValue(result);
        return val ?? null;
      } catch (e) {
        console.error('getStudy error', e);
        return null;
      }
    }

    async function getFhir(id: number) {
          try {
            const AirtableHelper = require('../lib/airtable_helper');
            const rec = await AirtableHelper.getFhirByUserId(String(id));
            return rec || null;
          } catch (e) {
            console.error('getFhir error', e);
            return null;
          }
    }

    async function getSurvey(id: number) {
      try {
        const tx = new Transaction();
        tx.moveCall({ target: `${PACKAGE_ID}::${MODULE}::get_survey`, arguments: [tx.object(STATE_OBJECT), tx.pure.u64(id)] });
        const sender = signerAddress ?? '';
        const result: any = await client.devInspectTransactionBlock({ transactionBlock: tx, sender });
        const evt = extractEventFromInspect(result, `${PACKAGE_ID}::${MODULE}::SurveyRetrieved`);
        if (evt) return (evt as any) || null;
        const val = extractDevInspectValue(result);
        return val ?? null;
      } catch (e) {
        console.error('getSurvey error', e);
        return null;
      }
    }

    async function viewAllSurveys() {
      try {
        const tx = new Transaction();
        tx.moveCall({ target: `${PACKAGE_ID}::${MODULE}::view_all_surveys`, arguments: [tx.object(STATE_OBJECT)] });
        const sender = signerAddress ?? '';
        const result: any = await client.devInspectTransactionBlock({ transactionBlock: tx, sender });
        const evt = extractEventFromInspect(result, `${PACKAGE_ID}::${MODULE}::AllSurveysRetrieved`);
        if (evt) return (evt as any)?.surveys || [];
        const val = extractDevInspectValue(result);
        if (!val) return [];
        if (Array.isArray(val)) return val;
        if (typeof val === 'string') {
          try { const parsed = JSON.parse(val); if (Array.isArray(parsed)) return parsed; } catch (e) {}
        }
        return [];
      } catch (e) {
        console.error('viewAllSurveys error', e);
        return [];
      }
    }

    async function viewAllCategories() {
      try {
        const tx = new Transaction();
        tx.moveCall({ target: `${PACKAGE_ID}::${MODULE}::view_all_categories`, arguments: [tx.object(STATE_OBJECT)] });
        const sender = signerAddress ?? '';
        const result: any = await client.devInspectTransactionBlock({ transactionBlock: tx, sender });
        const evt = extractEventFromInspect(result, `${PACKAGE_ID}::${MODULE}::AllCategoriesRetrieved`);
        if (evt) return (evt as any)?.categories || [];
        const val = extractDevInspectValue(result);
        if (!val) return [];
        if (Array.isArray(val)) return val;
        if (typeof val === 'string') {
          try { const parsed = JSON.parse(val); if (Array.isArray(parsed)) return parsed; } catch (e) {}
        }
        return [];
      } catch (e) {
        console.error('viewAllCategories error', e);
        return [];
      }
    }

    async function getSections(surveyId: number) {
      try {
        const tx = new Transaction();
        tx.moveCall({ target: `${PACKAGE_ID}::${MODULE}::get_sections`, arguments: [tx.object(STATE_OBJECT), tx.pure.u64(surveyId)] });
        const sender = signerAddress ?? '';
        const result: any = await client.devInspectTransactionBlock({ transactionBlock: tx, sender });
        const evt = extractEventFromInspect(result, `${PACKAGE_ID}::${MODULE}::SectionsRetrieved`);
        if (evt) return (evt as any)?.sections || '';
        const val = extractDevInspectValue(result);
        if (val === null || val === undefined) return '';
        if (typeof val === 'string') {
          try { return JSON.parse(val); } catch (e) { return val; }
        }
        return val;
      } catch (e) {
        console.error('getSections error', e);
        return '';
      }
    }

    async function getAllSurveysIdByStudy(id: number) {
      try {
        const tx = new Transaction();
        tx.moveCall({ target: `${PACKAGE_ID}::${MODULE}::get_all_surveys_id_by_study`, arguments: [tx.object(STATE_OBJECT), tx.pure.u64(id)] });
        const sender = signerAddress ?? '';
        const result: any = await client.devInspectTransactionBlock({ transactionBlock: tx, sender });
        const val = extractDevInspectValue(result);
        if (Array.isArray(val)) return val.map((x: any) => Number(x));
        if (typeof val === 'string') {
          try { const parsed = JSON.parse(val); if (Array.isArray(parsed)) return parsed.map((x:any)=>Number(x)); } catch (e) {}
        }
        return [];
      } catch (e) {
        console.error('getAllSurveysIdByStudy error', e);
        return [];
      }
    }

    async function getUserDetails(id: number) {
      try {
        const tx = new Transaction();
        tx.moveCall({ target: `${PACKAGE_ID}::${MODULE}::get_user_details`, arguments: [tx.object(STATE_OBJECT), tx.pure.u64(id)] });
        const sender = signerAddress ?? '';
        const result: any = await client.devInspectTransactionBlock({ transactionBlock: tx, sender });
        const val = extractDevInspectValue(result);
        return val;
      } catch (e) {
        console.error('getUserDetails error', e);
        return null;
      }
    }

    async function getOngoingStudy(userId: number) {
      try {
        const tx = new Transaction();
        tx.moveCall({ target: `${PACKAGE_ID}::${MODULE}::get_ongoing_study`, arguments: [tx.object(STATE_OBJECT), tx.pure.u64(userId)] });
        const sender = signerAddress ?? '';
        const result: any = await client.devInspectTransactionBlock({ transactionBlock: tx, sender });
        const val = extractDevInspectValue(result);
        return Number(val ?? "9999");
      } catch (e) {
        console.error('getOngoingStudy error', e);
        return Number("9999");
      }
    }

    async function getAllCompletedSurveysIdByUser(userId: number) {
      try {
        const tx = new Transaction();
        tx.moveCall({ target: `${PACKAGE_ID}::${MODULE}::get_all_completed_surveys_id_by_user`, arguments: [tx.object(STATE_OBJECT), tx.pure.u64(userId)] });
        const sender = signerAddress ?? '';
        const result: any = await client.devInspectTransactionBlock({ transactionBlock: tx, sender });
        const val = extractDevInspectValue(result);
        if (Array.isArray(val)) return val.map((x:any)=>Number(x));
        return [];
      } catch (e) {
        console.error('getAllCompletedSurveysIdByUser error', e);
        return [];
      }
    }

    async function getCompletedSurveyById(id: number) {
      try {
        const tx = new Transaction();
        tx.moveCall({ target: `${PACKAGE_ID}::${MODULE}::get_completed_survey`, arguments: [tx.object(STATE_OBJECT), tx.pure.u64(id)] });
        const sender = signerAddress ?? '';
        const result: any = await client.devInspectTransactionBlock({ transactionBlock: tx, sender });
        const val = extractDevInspectValue(result);
        if (Array.isArray(val)) return val;
        return val ?? null;
      } catch (e) {
        console.error('getCompletedSurveyById error', e);
        return null;
      }
    }

    async function getCompletedInformedConsentId(userId: number, studyId: number) {
      try {
        const tx = new Transaction();
        tx.moveCall({ target: `${PACKAGE_ID}::${MODULE}::get_completed_informed_consent_id`, arguments: [tx.object(STATE_OBJECT), tx.pure.u64(userId), tx.pure.u64(studyId)] });
        const sender = signerAddress ?? '';
        const result: any = await client.devInspectTransactionBlock({ transactionBlock: tx, sender });
        const val = extractDevInspectValue(result);
        return Number(val ?? "9999");
      } catch (e) {
        console.error('getCompletedInformedConsentId error', e);
        return Number("9999");
      }
    }

    async function getCompletedInformedById(id: number) {
      try {
        const tx = new Transaction();
        tx.moveCall({ target: `${PACKAGE_ID}::${MODULE}::get_completed_informed_consent_by_id`, arguments: [tx.object(STATE_OBJECT), tx.pure.u64(id)] });
        const sender = signerAddress ?? '';
        const result: any = await client.devInspectTransactionBlock({ transactionBlock: tx, sender });
        const val = extractDevInspectValue(result);
        if (Array.isArray(val)) return val;
        return val ?? null;
      } catch (e) {
        console.error('getCompletedInformedById error', e);
        return null;
      }
    }
     // Simple wrappers for view functions that are commonly used by APIs
      async function checkEmail(email: string) {
        try {
          return await ReadContractByQuery("check_email", [String(email)]);
        } catch (e) {
          console.error('checkEmail error', e);
          return null;
        }
      }

      async function login(email: string, password: string) {
        try {
          return await ReadContractByQuery("login", [String(email), String(password)]);
        } catch (e) {
          console.error('login error', e);
          return null;
        }
      }
    

  // Helper: send transaction (move call) signed by server signer
  async function sendTransaction(method: string, args: any[] = []) {
    if (!signer) throw new Error('Server signer not configured. Set recoveryPhrase in networkConfig.');
    const keypair: any = signer;
    const tx = new Transaction();
    const mapArg = (a: any, idx: number) => {
      if (typeof a === 'bigint') return tx.pure.u64(a);
      if (typeof a === 'number') {
        if (!Number.isFinite(a) || !Number.isInteger(a)) throw new Error(`Invalid integer argument at index ${idx}: ${a}`);
        if (a < 0) throw new Error(`Invalid negative u64 argument at index ${idx}: ${a}`);
        return tx.pure.u64((a));
      }
      if (typeof a === 'string') {
   
        return tx.pure.string(a);
      }
      return tx.pure.string(String(a));
    };
    const mapped = (args || []).map((a, i) => mapArg(a, i));
    tx.moveCall({ target: `${PACKAGE_ID}::${MODULE}::${method}`, arguments: [tx.object(STATE_OBJECT), ...mapped] });

    try {
      tx.setSenderIfNotSet(signerAddress ?? '');
      // Use the Transaction.sign helper which applies the proper intent
      // and returns a serialized signature and base64 bytes suitable for the client
      const { signature, bytes } = await tx.sign({ signer: keypair, client });
      const resp = await client.executeTransactionBlock({ transactionBlock: bytes, signature });
      return resp;
    } catch (e) {
      console.error('sendTransaction error', e);
      throw e;
    }
  }

  // Send native IOTA tokens from the server signer to `to`.
  // `amount` should be expressed in the atomic unit (i.e. integer number of IOTA base units).
  async function sendNative(to: string, amount: any) {
    if (!signer) throw new Error('Server signer not configured. Set recoveryPhrase in networkConfig.');
    const keypair: any = signer;
    const tx = new Transaction();
    try {
      const amountStr = String(amount);
      const splitResults = tx.splitCoins(tx.gas, [amountStr]);
      const coinToTransfer = Array.isArray(splitResults) ? splitResults[0] : splitResults;
      tx.transferObjects([coinToTransfer], to);

      tx.setSenderIfNotSet(signerAddress ?? '');
      const { signature, bytes } = await tx.sign({ signer: keypair, client });
      const resp = await client.executeTransactionBlock({ transactionBlock: bytes, signature });
      return resp;
    } catch (e) {
      console.error('sendNative error', e);
      throw e;
    }
  }

  const instance = {
    ParseBigNum: (num: any) => Number(num) / 1e9,
    base64DecodeUnicode: (s: any) => Buffer.from(s, 'base64').toString('utf8'),
    contract: client,
    signer: signer,
    signerAddress: signerAddress,
    sendTransaction,
    ReadContractByQuery,
    // event extractor: (result, eventType) => parsed event payload
    ExtractEvent: extractEventFromInspect,
    // devInspect helpers mirroring client IOTAContext
    getAllStudies,
    getStudy,
    getSurvey,
    viewAllSurveys,
    viewAllCategories,
    getSections,
    getFhir,
    checkEmail,
    login,
    getAllSurveysIdByStudy,
    getUserDetails,
    getOngoingStudy,
    getAllCompletedSurveysIdByUser,
    getCompletedInformedConsentId,
    getCompletedSurveyById,
    getCompletedInformedById,
    // convenience wrapper to anchor a DID/VC reference on-chain
    anchorVC: async (userId: number, anchor: string) => {
      try {
        return await sendTransaction('anchor_vc', [Number(userId), String(anchor)]);
      } catch (e) {
        console.error('anchorVC error', e);
        throw e;
      }
    },
  };
  // expose sendNative as part of public API
  (instance as any).sendNative = sendNative;

  return instance;
}

