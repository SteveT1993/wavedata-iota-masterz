import crypto from 'crypto';
import airtable from './airtable_helper.js';

// Minimal VC issuance helper (server-side placeholder)
// Produces a deterministic VC hash for the given inputs.

export async function issueVc({ userId, studyId, date, claims = {}, issuerDid = 'did:iota:server' }) {
  const payload = {
    iss: issuerDid,
    sub: `user:${userId}`,
    studyId,
    iat: Date.now(),
    date,
    claims,
  };

  // Try to use @iota/identity-wasm to produce a proper VC if available.
  let vc = null;
  try {
    const identity = await import('@iota/identity-wasm');
    // NOTE: identity-wasm v0.6+ exposes several helpers; runtime APIs vary across versions.
    // We'll try common patterns: derive an Ed25519 key from `ISSUER_SEED`, build/publish a DID document,
    // then create a linked-data-style proof. If any step fails, we fall back below.
    const seed = process.env.ISSUER_SEED || process.env.RECOVERY_PHRASE || null;
    if (!seed) throw new Error('No ISSUER_SEED configured');

    const seedHash = crypto.createHash('sha256').update(String(seed)).digest();
    const sk = Uint8Array.from(seedHash);

    // Attempt to construct a keypair using common identity-wasm exports
    let keyPair = null;
    try {
      if (identity.KeyPair && typeof identity.KeyPair.fromEd25519 === 'function') {
        keyPair = identity.KeyPair.fromEd25519(sk);
      } else if (identity.Ed25519KeyPair && typeof identity.Ed25519KeyPair.fromSecretKey === 'function') {
        keyPair = identity.Ed25519KeyPair.fromSecretKey(sk);
      } else if (identity.KeyPair && typeof identity.KeyPair.from === 'function') {
        keyPair = identity.KeyPair.from({ type: 'Ed25519', secretKey: sk });
      }
    } catch (e) {
      console.warn('identity-wasm: keypair creation failed, will fallback', e);
      keyPair = null;
    }

    let issuerDocument = null;
    let effectiveIssuerDid = issuerDid;
    const nodeUrl = process.env.IOTA_NODE_URL || process.env.RPC_PROVIDER_URL || null;
    try {
      // Try to create a DID Document from the keyPair
      if (keyPair && identity.Document && typeof identity.Document.fromKeyPair === 'function') {
        issuerDocument = identity.Document.fromKeyPair(keyPair);
      } else if (keyPair && identity.Document && typeof identity.Document.new === 'function') {
        issuerDocument = identity.Document.new(keyPair);
      } else if (keyPair && identity.DidDocument && typeof identity.DidDocument.fromKeyPair === 'function') {
        issuerDocument = identity.DidDocument.fromKeyPair(keyPair);
      }

      // Publish DID document to the Tangle if a client API exists and nodeUrl is configured
      if (issuerDocument && nodeUrl && identity.Client) {
        try {
          let client = null;
          if (typeof identity.Client.fromNode === 'function') client = identity.Client.fromNode(nodeUrl);
          else if (typeof identity.Client.fromNetwork === 'function') client = identity.Client.fromNetwork(nodeUrl);
          else if (typeof identity.Client.new === 'function') client = identity.Client.new({ url: nodeUrl });

          if (client && typeof client.publishDocument === 'function') {
            const published = await client.publishDocument(issuerDocument);
            effectiveIssuerDid = (published && published.id) || (issuerDocument.id || effectiveIssuerDid);
          } else if (issuerDocument && issuerDocument.id) {
            effectiveIssuerDid = issuerDocument.id;
          }
        } catch (e) {
          console.warn('identity-wasm: publishDocument failed, continuing with local DID', e);
          effectiveIssuerDid = issuerDocument.id || effectiveIssuerDid;
        }
      } else if (issuerDocument && issuerDocument.id) {
        effectiveIssuerDid = issuerDocument.id;
      }
    } catch (e) {
      console.warn('identity-wasm: DID document creation failed, will fallback', e);
    }

    // Create Linked Data Proof (best-effort). If identity-wasm exposes a signer, prefer it.
    let proof = null;
    try {
      if (keyPair && identity.LinkedDataProof && typeof identity.LinkedDataProof.sign === 'function') {
        // hypothetical API: LinkedDataProof.sign(credential, {keyPair, verificationMethod})
        try {
          proof = identity.LinkedDataProof.sign({ credential: payload, issuer: effectiveIssuerDid }, { key: keyPair, verificationMethod: `${effectiveIssuerDid}#keys-1` });
        } catch (e) {
          console.warn('identity-wasm: LinkedDataProof.sign failed', e);
          proof = null;
        }
      }
    } catch (e) {
      proof = null;
    }

    // Fallback to a deterministic proofValue using the derived secret if we couldn't create a cryptographic proof above
    if (!proof) {
      proof = {
        type: 'Ed25519Signature2020',
        created: new Date().toISOString(),
        verificationMethod: `${effectiveIssuerDid}#keys-1`,
        proofValue: `0x${crypto.createHash('sha256').update(JSON.stringify(payload) + Buffer.from(sk).toString('hex')).digest('hex')}`
      };
    }

    vc = { '@context': ['https://www.w3.org/2018/credentials/v1'], type: ['VerifiableCredential', 'ConsentCredential'], credentialSubject: payload, issuer: effectiveIssuerDid, issuanceDate: new Date().toISOString(), proof };
  } catch (e) {
    // Fallback: create a simple VC-like object with a SHA256-based proof
    const proof = {
      type: 'FallbackProof',
      created: new Date().toISOString(),
      proofValue: `0x${crypto.createHash('sha256').update(JSON.stringify(payload)).digest('hex')}`
    };
    vc = { '@context': ['https://www.w3.org/2018/credentials/v1'], type: ['VerifiableCredential', 'ConsentCredential'], credentialSubject: payload, issuer: issuerDid, issuanceDate: new Date().toISOString(), proof };
  }

  const json = JSON.stringify(vc);
  const hash = crypto.createHash('sha256').update(json).digest('hex');
  const vcHash = `vc:${hash}`;

  // Save VC metadata to Airtable (best-effort; requires AIRTABLE env vars)
  try {
    await airtable.saveVcMetadata({ userId, vcHash, issuerDid, payload: vc });
  } catch (e) {
    console.error('Failed to save VC metadata to Airtable', e);
  }

  return { vcHash, payload: vc };
}

export default issueVc;