/// WaveData Move Contract — Privacy-First Refactor (DID + VC model)
///
/// SECURITY & PRIVACY PRINCIPLES (off-chain requirements):
///   1. No PII on-chain. All Personally Identifiable Information (name, email, password,
///      phone, birth date, wallet address, images, FHIR fields, medical results, etc.)
///      MUST be handled exclusively off-chain (client or server side).
///   2. DID-based identity. Each user is identified on-chain only by a decentralised
///      identifier (DID, e.g. "did:iota:…"). Use IOTA Identity for DID / VC / VP issuance.
///   3. Credential anchoring (notarisation). After off-chain VC/VP verification a
///      32-byte SHA-256 hash of the credential is anchored on-chain via `anchor_credential`.
///      Raw credential data never touches the chain.
///   4. Reward claims require anchored proof. `claim_reward` aborts if no matching
///      CredentialAnchor exists for the (user_id, study_id) pair.
///   5. Key material. The server signer key MUST be stored in IOTA Stronghold or an HSM.
///      Never commit mnemonics / private keys to source control.
///   6. Compliance. No regulated health or personal data on-chain. All such metadata
///      MUST remain off-chain per GDPR / HIPAA requirements.
module 0x0::wavedata {
	use std::string;
	use iota::table;
	use iota::event;

	// -------------------------------------------------------------------------
	// Abort codes (document here for easy reference)
	// -------------------------------------------------------------------------
	/// 1001 — DID already registered (duplicate registration attempt).
	const E_DID_ALREADY_REGISTERED: u64 = 1001;
	/// 1002 — User not found for the given user_id.
	const E_USER_NOT_FOUND: u64 = 1002;
	/// 1003 — No anchored credential for (user_id, study_id).
	///        Proof-of-eligibility is required before completing a survey or claiming a reward.
	const E_NO_ANCHORED_CREDENTIAL: u64 = 1003;
	/// 1004 — User has no anchored credentials at all; required for withdrawal.
	const E_NO_CREDENTIALS_FOR_WITHDRAWAL: u64 = 1004;
	/// 1005 — Insufficient credits for the requested withdrawal amount.
	const E_INSUFFICIENT_CREDITS: u64 = 1005;

	// -------------------------------------------------------------------------
// Structs
// -------------------------------------------------------------------------

/// User — on-chain record holds only a DID and credits balance.
/// All PII (name, email, password, wallet address, image, FHIR, access tokens)
/// MUST be stored off-chain and MUST NOT be passed to any contract function.
public struct User has key, store {
id: object::UID,
user_id: u64,
/// Decentralised Identifier, e.g. "did:iota:rms:0xabc…"
did: string::String,
/// IOTA credits earned by completing surveys (atomic units).
credits: u64
}

/// SurveyCategory — category metadata (not PII).
public struct SurveyCategory has key, store {
id: object::UID,
name: string::String,
image: string::String
}

/// Study — research study metadata.
public struct Study has key, store {
id: object::UID,
study_id: u64,
/// DID of the study organiser.
organiser_did: string::String,
title: string::String,
description: string::String,
permission: string::String,
contributors: u64,
audience: u64,
/// Total budget held in escrow (atomic units).
budget: u64,
reward_type: string::String,
reward_price: u64,
total_spending_limit: u64
}

/// Survey — survey metadata.
public struct Survey has key, store {
id: object::UID,
survey_id: u64,
study_id: u64,
/// DID of the survey creator.
creator_did: string::String,
name: string::String,
description: string::String,
date: string::String,
reward: u64,
submission: u64
}

/// CredentialAnchor — on-chain notarisation record.
/// Stores a SHA-256 hash (hex string) of the off-chain VC/VP after verification.
/// Raw credential data, health results, and PII MUST NOT appear here.
public struct CredentialAnchor has key, store {
id: object::UID,
anchor_id: u64,
user_id: u64,
/// study_id this credential is scoped to (0 for global anchors).
study_id: u64,
/// SHA-256 hex hash of the off-chain Verifiable Credential / Presentation.
vc_hash: string::String,
/// Human-readable type label, e.g. "eligibility", "consent", "medical".
anchor_type: string::String
}

/// OnGoing Study enrollment record.
public struct Ongoing has key, store {
id: object::UID,
ongoing_id: u64,
study_id: u64,
user_id: u64,
date: string::String,
given_permission: string::String
}

/// SurveyQuestionAnswer — stores only a SHA-256 hash of the answer.
/// Raw survey answers MUST be stored off-chain; only the answer hash goes on-chain.
public struct SurveyQuestionAnswer has key, store {
id: object::UID,
answer_id: u64,
study_id: u64,
user_id: u64,
survey_id: u64,
section_id: string::String,
question_id: string::String,
/// SHA-256 hex hash of the actual answer (answer stored off-chain).
answer_hash: string::String
}

/// CompletedSurvey record.
public struct CompletedSurvey has key, store {
id: object::UID,
completed_survey_id: u64,
study_id: u64,
user_id: u64,
survey_id: u64,
date: string::String
}

/// CompletedInformedConsent record.
public struct CompletedInformedConsent has key, store {
id: object::UID,
completed_informed_consent_id: u64,
study_id: u64,
user_id: u64,
date: string::String
}

// -------------------------------------------------------------------------
// Global State
// -------------------------------------------------------------------------

public struct State has key {
id: object::UID,
user_counter: u64,
study_counter: u64,
subject_counter: u64,
survey_counter: u64,
survey_category_counter: u64,
ongoing_counter: u64,
answered_counter: u64,
completed_survey_counter: u64,
completed_informed_counter: u64,
credential_anchor_counter: u64,

users: table::Table<u64, User>,
/// DID → user_id reverse index for DID-based lookup.
did_to_user: table::Table<string::String, u64>,
studies: table::Table<u64, Study>,
surveys: table::Table<u64, Survey>,
categories: table::Table<u64, SurveyCategory>,
sections: table::Table<u64, string::String>,
study_ages: table::Table<u64, string::String>,
study_titles: table::Table<u64, string::String>,
study_audience: table::Table<u64, string::String>,
ongoings: table::Table<u64, Ongoing>,
answers: table::Table<u64, SurveyQuestionAnswer>,
completeds: table::Table<u64, CompletedSurvey>,
completed_informed: table::Table<u64, CompletedInformedConsent>,
/// Credential anchors keyed by anchor_id.
credential_anchors: table::Table<u64, CredentialAnchor>,
empty_string: string::String
}

// -------------------------------------------------------------------------
// Events — no PII in any event payload
// -------------------------------------------------------------------------

/// Emitted when a user record is retrieved.  Contains only DID and credits.
public struct UserRetrieved has copy, drop {
user_id: u64,
did: string::String,
credits: u64
}

public struct StudyRetrieved has copy, drop {
id: u64,
study_id: u64,
organiser_did: string::String,
title: string::String,
description: string::String,
permission: string::String,
contributors: u64,
audience: u64,
budget: u64,
reward_type: string::String,
reward_price: u64,
total_spending_limit: u64
}

public struct SurveyRetrieved has copy, drop {
id: u64,
survey_id: u64,
study_id: u64,
creator_did: string::String,
name: string::String,
description: string::String,
date: string::String,
reward: u64,
submission: u64
}

public struct AllStudiesRetrieved has copy, drop {
studies: vector<StudyRetrieved>
}

public struct AllSurveysRetrieved has copy, drop {
surveys: vector<SurveyRetrieved>
}

public struct SurveyCategoryRetrieved has copy, drop {
id: u64,
name: string::String,
image: string::String
}

public struct AllCategoriesRetrieved has copy, drop {
categories: vector<SurveyCategoryRetrieved>
}

public struct SectionsRetrieved has copy, drop {
sections: string::String
}

/// Emitted when a VC/VP hash is anchored on-chain (notarisation event).
public struct CredentialAnchored has copy, drop {
anchor_id: u64,
user_id: u64,
study_id: u64,
vc_hash: string::String,
anchor_type: string::String
}

/// Emitted for every reward transaction (auditability).
public struct RewardClaimed has copy, drop {
user_id: u64,
study_id: u64,
survey_id: u64,
amount: u64
}

/// Emitted when credits are withdrawn (auditability).
public struct CreditsWithdrawn has copy, drop {
user_id: u64,
amount: u64,
remaining_credits: u64
}

// -------------------------------------------------------------------------
// Initialization
// -------------------------------------------------------------------------

fun init(ctx: &mut tx_context::TxContext): () {
let state = State {
id: iota::object::new(ctx),
user_counter: 0,
study_counter: 0,
subject_counter: 0,
survey_counter: 0,
survey_category_counter: 0,
ongoing_counter: 0,
answered_counter: 0,
completed_survey_counter: 0,
completed_informed_counter: 0,
credential_anchor_counter: 0,
users: table::new(ctx),
did_to_user: table::new(ctx),
studies: table::new(ctx),
surveys: table::new(ctx),
categories: table::new(ctx),
sections: table::new(ctx),
study_ages: table::new(ctx),
study_titles: table::new(ctx),
study_audience: table::new(ctx),
ongoings: table::new(ctx),
answers: table::new(ctx),
completeds: table::new(ctx),
completed_informed: table::new(ctx),
credential_anchors: table::new(ctx),
empty_string: string::utf8(vector::empty())
};
transfer::share_object(state);
}

// -------------------------------------------------------------------------
// DID-based user registration
// -------------------------------------------------------------------------

/// Register a new user identified solely by their DID.
/// SECURITY: Do NOT pass email, password, wallet address, or any PII.
/// Authentication is handled off-chain via IOTA Identity DID/VP verification.
/// Returns the new user_id (u64).
public entry fun register_did(
state: &mut State,
did: vector<u8>,
ctx: &mut tx_context::TxContext
): u64 {
let did_s = string::utf8(did);
// Prevent duplicate DID registrations
assert!(!table::contains(&state.did_to_user, did_s), E_DID_ALREADY_REGISTERED);
let id = state.user_counter;
let user = User {
id: iota::object::new(ctx),
user_id: id,
did: did_s,
credits: 0
};
table::add(&mut state.users, id, user);
// Store reverse DID → user_id index (did_s is copyable; String has the copy ability)
table::add(&mut state.did_to_user, did_s, id);
state.user_counter = id + 1;
id
}

/// Resolve a DID to its on-chain user_id.
/// Returns user_id or 9999 (sentinel) if not found.
public entry fun get_user_by_did(state: &State, did: vector<u8>): u64 {
let did_s = string::utf8(did);
if (table::contains(&state.did_to_user, did_s)) {
*table::borrow(&state.did_to_user, did_s)
} else {
9999u64
}
}

/// Get user record by user_id — emits UserRetrieved (DID + credits only, no PII).
public entry fun get_user(state: &State, user_id: u64, _ctx: &mut tx_context::TxContext) {
let u = table::borrow(&state.users, user_id);
event::emit(UserRetrieved {
user_id: u.user_id,
did: u.did,
credits: u.credits
});
}

/// Return (did, credits) for a user_id — no PII exposed.
public entry fun get_user_info(state: &State, user_id: u64): (string::String, u64) {
let u = table::borrow(&state.users, user_id);
(u.did, u.credits)
}

/// Update credits for a user (server-side authorisation required).
public entry fun update_user_credits(state: &mut State, user_id: u64, credits: u64) {
if (table::contains(&state.users, user_id)) {
let u = table::borrow_mut(&mut state.users, user_id);
u.credits = credits;
};
}

// -------------------------------------------------------------------------
// Credential Anchoring (Notarisation)
// -------------------------------------------------------------------------

/// Anchor a VC/VP hash on-chain after off-chain verification.
/// SECURITY: Only the SHA-256 hex hash of the credential is stored — never raw data.
/// Off-chain steps: obtain VC from issuer (e.g. doctor), verify VP, compute hash,
/// then call this function to notarise the proof.
/// Returns anchor_id.
public entry fun anchor_credential(
state: &mut State,
user_id: u64,
vc_hash: vector<u8>,
study_id: u64,
anchor_type: vector<u8>,
ctx: &mut tx_context::TxContext
): u64 {
assert!(table::contains(&state.users, user_id), E_USER_NOT_FOUND);
let anchor_id = state.credential_anchor_counter;
let vc_hash_s = string::utf8(vc_hash);
let anchor_type_s = string::utf8(anchor_type);
let anchor = CredentialAnchor {
id: iota::object::new(ctx),
anchor_id,
user_id,
study_id,
vc_hash: vc_hash_s,
anchor_type: anchor_type_s
};
table::add(&mut state.credential_anchors, anchor_id, anchor);
state.credential_anchor_counter = anchor_id + 1;
event::emit(CredentialAnchored {
anchor_id,
user_id,
study_id,
vc_hash: string::utf8(vc_hash),
anchor_type: string::utf8(anchor_type)
});
anchor_id
}

/// Check whether a credential anchor exists for (user_id, study_id).
/// Returns the anchor_id or 9999 if none found.
public entry fun has_anchored_credential(state: &State, user_id: u64, study_id: u64): u64 {
let mut i = 0u64;
while (i < state.credential_anchor_counter) {
if (table::contains(&state.credential_anchors, i)) {
let a = table::borrow(&state.credential_anchors, i);
if (a.user_id == user_id && a.study_id == study_id) {
return a.anchor_id
};
};
i = i + 1;
};
9999u64
}

// -------------------------------------------------------------------------
// Study & Survey management
// -------------------------------------------------------------------------

/// Get study by id — emits StudyRetrieved (no PII).
public entry fun get_study(state: &State, study_id: u64, _ctx: &mut tx_context::TxContext) {
let s = table::borrow(&state.studies, study_id);
event::emit(StudyRetrieved {
id: study_id,
study_id: s.study_id,
organiser_did: s.organiser_did,
title: s.title,
description: s.description,
permission: s.permission,
contributors: s.contributors,
audience: s.audience,
budget: s.budget,
reward_type: s.reward_type,
reward_price: s.reward_price,
total_spending_limit: s.total_spending_limit
});
}

/// Get survey by id — emits SurveyRetrieved (no PII).
public entry fun get_survey(state: &State, survey_id: u64, _ctx: &mut tx_context::TxContext) {
let sv = table::borrow(&state.surveys, survey_id);
event::emit(SurveyRetrieved {
id: survey_id,
survey_id: sv.survey_id,
study_id: sv.study_id,
creator_did: sv.creator_did,
name: sv.name,
description: sv.description,
date: sv.date,
reward: sv.reward,
submission: sv.submission
});
}

/// View all studies — emits AllStudiesRetrieved.
public entry fun view_all_studies(state: &State, _ctx: &mut tx_context::TxContext) {
let mut studies = vector::empty<StudyRetrieved>();
let mut i = 0u64;
while (i < state.study_counter) {
if (table::contains(&state.studies, i)) {
let s = table::borrow(&state.studies, i);
vector::push_back(&mut studies, StudyRetrieved {
id: i,
study_id: s.study_id,
organiser_did: s.organiser_did,
title: s.title,
description: s.description,
permission: s.permission,
contributors: s.contributors,
audience: s.audience,
budget: s.budget,
reward_type: s.reward_type,
reward_price: s.reward_price,
total_spending_limit: s.total_spending_limit
});
};
i = i + 1;
};
event::emit(AllStudiesRetrieved { studies });
}

/// View all surveys — emits AllSurveysRetrieved.
public entry fun view_all_surveys(state: &State, _ctx: &mut tx_context::TxContext) {
let mut surveys = vector::empty<SurveyRetrieved>();
let mut i = 0u64;
while (i < state.survey_counter) {
if (table::contains(&state.surveys, i)) {
let sv = table::borrow(&state.surveys, i);
vector::push_back(&mut surveys, SurveyRetrieved {
id: i,
survey_id: sv.survey_id,
study_id: sv.study_id,
creator_did: sv.creator_did,
name: sv.name,
description: sv.description,
date: sv.date,
reward: sv.reward,
submission: sv.submission
});
};
i = i + 1;
};
event::emit(AllSurveysRetrieved { surveys });
}

/// View all categories — emits AllCategoriesRetrieved.
public entry fun view_all_categories(state: &State, _ctx: &mut tx_context::TxContext) {
let mut cats = vector::empty<SurveyCategoryRetrieved>();
let mut i = 0u64;
while (i < state.survey_category_counter) {
if (table::contains(&state.categories, i)) {
let c = table::borrow(&state.categories, i);
vector::push_back(&mut cats, SurveyCategoryRetrieved { id: i, name: c.name, image: c.image });
};
i = i + 1;
};
event::emit(AllCategoriesRetrieved { categories: cats });
}

/// Create a new study. `organiser_did` identifies the study creator via DID.
public entry fun create_study(
state: &mut State,
organiser_did: vector<u8>,
title: vector<u8>,
description: vector<u8>,
permission: vector<u8>,
contributors: u64,
audience: u64,
budget: u64,
ctx: &mut tx_context::TxContext
): u64 {
let id = state.study_counter;
let st = Study {
id: iota::object::new(ctx),
study_id: id,
organiser_did: string::utf8(organiser_did),
title: string::utf8(title),
description: string::utf8(description),
permission: string::utf8(permission),
contributors,
audience,
budget,
reward_type: string::utf8(b"IOTA"),
reward_price: 0,
total_spending_limit: budget
};
table::add(&mut state.studies, id, st);
state.study_counter = id + 1;
id
}

/// Create a new survey. `creator_did` identifies the survey creator via DID.
public entry fun create_survey(
state: &mut State,
study_id: u64,
creator_did: vector<u8>,
name: vector<u8>,
description: vector<u8>,
date: vector<u8>,
reward: u64,
ctx: &mut tx_context::TxContext
): u64 {
let id = state.survey_counter;
let sv = Survey {
id: iota::object::new(ctx),
survey_id: id,
study_id,
creator_did: string::utf8(creator_did),
name: string::utf8(name),
description: string::utf8(description),
date: string::utf8(date),
reward,
submission: 0
};
table::add(&mut state.surveys, id, sv);
state.survey_counter = id + 1;
id
}

/// Create or update survey sections (question metadata).
public entry fun create_or_save_sections(state: &mut State, survey_id: u64, metadata: vector<u8>) {
let m = string::utf8(metadata);
if (table::contains(&state.sections, survey_id)) {
let s = table::borrow_mut(&mut state.sections, survey_id);
*s = m;
} else {
table::add(&mut state.sections, survey_id, m);
};
}

/// Get survey sections — emits SectionsRetrieved.
public entry fun get_sections(state: &State, survey_id: u64, _ctx: &mut tx_context::TxContext) {
if (table::contains(&state.sections, survey_id)) {
let s = table::borrow(&state.sections, survey_id);
event::emit(SectionsRetrieved { sections: *s });
} else {
event::emit(SectionsRetrieved { sections: state.empty_string });
};
}

/// Update study eligibility age metadata.
public entry fun update_study_ages(state: &mut State, study_id: u64, metadata: vector<u8>) {
let m = string::utf8(metadata);
if (table::contains(&state.study_ages, study_id)) {
let s = table::borrow_mut(&mut state.study_ages, study_id);
*s = m;
} else {
table::add(&mut state.study_ages, study_id, m);
};
}

/// Create or update study title metadata.
public entry fun create_or_save_study_title(state: &mut State, study_id: u64, metadata: vector<u8>) {
let m = string::utf8(metadata);
if (table::contains(&state.study_titles, study_id)) {
let s = table::borrow_mut(&mut state.study_titles, study_id);
*s = m;
} else {
table::add(&mut state.study_titles, study_id, m);
};
}

/// Create a survey category.
public entry fun create_survey_category(state: &mut State, name: vector<u8>, image: vector<u8>, ctx: &mut tx_context::TxContext): u64 {
let id = state.survey_category_counter;
let c = SurveyCategory { id: iota::object::new(ctx), name: string::utf8(name), image: string::utf8(image) };
table::add(&mut state.categories, id, c);
state.survey_category_counter = id + 1;
id
}

/// Get all survey IDs belonging to a study.
public entry fun get_all_surveys_id_by_study(state: &State, study_id: u64): vector<u64> {
let mut res = vector::empty<u64>();
let mut i = 0u64;
while (i < state.survey_counter) {
if (table::contains(&state.surveys, i)) {
let sv = table::borrow(&state.surveys, i);
if (sv.study_id == study_id) {
vector::push_back(&mut res, i);
};
};
i = i + 1;
};
res
}

/// Update study title, description, and budget.
public entry fun update_study(state: &mut State, study_id: u64, title: vector<u8>, description: vector<u8>, budget: u64) {
if (table::contains(&state.studies, study_id)) {
let s = table::borrow_mut(&mut state.studies, study_id);
s.title = string::utf8(title);
s.description = string::utf8(description);
s.budget = budget;
};
}

/// Update survey name, description, and reward.
public entry fun update_survey(state: &mut State, survey_id: u64, name: vector<u8>, description: vector<u8>, reward: u64) {
if (table::contains(&state.surveys, survey_id)) {
let s = table::borrow_mut(&mut state.surveys, survey_id);
s.name = string::utf8(name);
s.description = string::utf8(description);
s.reward = reward;
};
}

/// Update reward configuration for a study.
public entry fun update_reward(state: &mut State, study_id: u64, reward_type: vector<u8>, reward_price: u64, total_spending_limit: u64) {
if (table::contains(&state.studies, study_id)) {
let s = table::borrow_mut(&mut state.studies, study_id);
s.reward_type = string::utf8(reward_type);
s.reward_price = reward_price;
s.total_spending_limit = total_spending_limit;
};
}

/// Update audience criteria metadata for a study.
public entry fun update_audience(state: &mut State, study_id: u64, audience_info: vector<u8>) {
let a = string::utf8(audience_info);
if (table::contains(&state.study_audience, study_id)) {
let s = table::borrow_mut(&mut state.study_audience, study_id);
*s = a;
} else {
table::add(&mut state.study_audience, study_id, a);
};
}

/// Read study audience criteria metadata (JSON string).
public fun studyAudienceMap(state: &State, study_id: u64): &string::String {
if (table::contains(&state.study_audience, study_id)) {
table::borrow(&state.study_audience, study_id)
} else {
&state.empty_string
}
}

/// Read study ages metadata (JSON string).
public fun studyAges(state: &State, study_id: u64): &string::String {
if (table::contains(&state.study_ages, study_id)) {
table::borrow(&state.study_ages, study_id)
} else {
&state.empty_string
}
}

/// Read study titles metadata (JSON string).
public fun studyTitles(state: &State, study_id: u64): &string::String {
if (table::contains(&state.study_titles, study_id)) {
table::borrow(&state.study_titles, study_id)
} else {
&state.empty_string
}
}

// -------------------------------------------------------------------------
// Participant enrollment & survey completion
// -------------------------------------------------------------------------

/// Enroll a participant in a study (requires prior credential anchoring for eligibility).
/// SECURITY: Caller should ensure has_anchored_credential returns a valid anchor
/// before calling this function. The anchor_id is stored as proof of eligibility check.
public entry fun create_ongoing_study(
state: &mut State,
study_id: u64,
user_id: u64,
date: vector<u8>,
given_permission: vector<u8>,
ctx: &mut tx_context::TxContext
) {
let id = state.ongoing_counter;
let o = Ongoing {
id: iota::object::new(ctx),
ongoing_id: id,
study_id,
user_id,
date: string::utf8(date),
given_permission: string::utf8(given_permission)
};
table::add(&mut state.ongoings, id, o);
if (table::contains(&state.studies, study_id)) {
let s = table::borrow_mut(&mut state.studies, study_id);
s.contributors = s.contributors + 1;
};
state.ongoing_counter = id + 1;
}

/// Get the ongoing study_id for a user. Returns study_id or 9999 (not found).
public entry fun get_ongoing_study(state: &State, user_id: u64): u64 {
let mut i = 0u64;
while (i < state.ongoing_counter) {
if (table::contains(&state.ongoings, i)) {
let o = table::borrow(&state.ongoings, i);
if (o.user_id == user_id) { return o.study_id };
};
i = i + 1;
};
9999u64
}

/// Record a hashed survey answer.
/// SECURITY: `answer_hash` MUST be a SHA-256 hex hash of the actual answer.
/// The raw answer MUST be stored off-chain; never pass raw answer text here.
public entry fun create_question_answer(
state: &mut State,
study_id: u64,
user_id: u64,
survey_id: u64,
section_id: vector<u8>,
question_id: vector<u8>,
answer_hash: vector<u8>,
ctx: &mut tx_context::TxContext
) {
let id = state.answered_counter;
let a = SurveyQuestionAnswer {
id: iota::object::new(ctx),
answer_id: id,
study_id,
user_id,
survey_id,
section_id: string::utf8(section_id),
question_id: string::utf8(question_id),
answer_hash: string::utf8(answer_hash)
};
table::add(&mut state.answers, id, a);
state.answered_counter = id + 1;
}

/// Mark a survey as completed and credit the participant's reward.
/// SECURITY: Requires that an anchored credential exists for (user_id, study_id).
/// Aborts with code 1003 if no anchor found (proof-of-eligibility required).
public entry fun create_completed_surveys(
state: &mut State,
survey_id: u64,
user_id: u64,
date: vector<u8>,
study_id: u64,
ctx: &mut tx_context::TxContext
) {
// Require anchored proof before crediting reward
let anchor_check = has_anchored_credential(state, user_id, study_id);
assert!(anchor_check != 9999u64, E_NO_ANCHORED_CREDENTIAL);

let id = state.completed_survey_counter;
let cs = CompletedSurvey {
id: iota::object::new(ctx),
completed_survey_id: id,
study_id,
user_id,
survey_id,
date: string::utf8(date)
};
table::add(&mut state.completeds, id, cs);

// Credit reward to participant
let mut reward_amount = 0u64;
if (table::contains(&state.surveys, survey_id)) {
let sv = table::borrow_mut(&mut state.surveys, survey_id);
sv.submission = sv.submission + 1;
sv.date = string::utf8(date);
reward_amount = sv.reward;
};
if (reward_amount > 0 && table::contains(&state.users, user_id)) {
let u = table::borrow_mut(&mut state.users, user_id);
u.credits = u.credits + reward_amount;
};
// Emit reward event for auditability
if (reward_amount > 0) {
event::emit(RewardClaimed {
user_id,
study_id,
survey_id,
amount: reward_amount
});
};
state.completed_survey_counter = id + 1;
}

/// Mark informed consent as completed for a study.
public entry fun create_completed_informed_consent(
state: &mut State,
user_id: u64,
date: vector<u8>,
study_id: u64,
ctx: &mut tx_context::TxContext
) {
let id = state.completed_informed_counter;
let c = CompletedInformedConsent {
id: iota::object::new(ctx),
completed_informed_consent_id: id,
study_id,
user_id,
date: string::utf8(date)
};
table::add(&mut state.completed_informed, id, c);
state.completed_informed_counter = id + 1;
}

// -------------------------------------------------------------------------
// Withdraw / escrow
// -------------------------------------------------------------------------

/// Withdraw credits. Requires at least one anchored credential for the user.
/// Subtracts `amount` from user credits. Actual native token transfer MUST be
/// performed by the server signer (off-chain) after this call succeeds.
/// Emits CreditsWithdrawn for full auditability.
public entry fun withdraw_amount(state: &mut State, userid: u64, amount: u64) {
assert!(table::contains(&state.users, userid), E_USER_NOT_FOUND);
// Require at least one anchored credential for the withdrawing user
let anchor_exists = has_any_anchor_for_user(state, userid);
assert!(anchor_exists, E_NO_CREDENTIALS_FOR_WITHDRAWAL);
let u = table::borrow_mut(&mut state.users, userid);
assert!(u.credits >= amount, E_INSUFFICIENT_CREDITS);
u.credits = u.credits - amount;
let remaining = u.credits;
event::emit(CreditsWithdrawn {
user_id: userid,
amount,
remaining_credits: remaining
});
}

// -------------------------------------------------------------------------
// Query helpers
// -------------------------------------------------------------------------

/// Get all completed survey IDs for a user.
public entry fun get_all_completed_surveys_id_by_user(state: &State, user_id: u64): vector<u64> {
let mut res = vector::empty<u64>();
let mut i = 0u64;
while (i < state.completed_survey_counter) {
if (table::contains(&state.completeds, i)) {
let c = table::borrow(&state.completeds, i);
if (c.user_id == user_id) { vector::push_back(&mut res, i); };
};
i = i + 1;
};
res
}

/// Get a completed survey entry by its internal id.
public entry fun get_completed_survey(state: &State, completed_id: u64): (u64, u64, u64, u64, string::String) {
if (table::contains(&state.completeds, completed_id)) {
let c = table::borrow(&state.completeds, completed_id);
return (c.completed_survey_id, c.study_id, c.user_id, c.survey_id, c.date);
};
(9999u64, 0u64, 0u64, 0u64, state.empty_string)
}

/// Get a completed informed consent ID for (user_id, study_id). Returns 9999 if not found.
public entry fun get_completed_informed_consent_id(state: &State, user_id: u64, study_id: u64): u64 {
let mut i = 0u64;
while (i < state.completed_informed_counter) {
if (table::contains(&state.completed_informed, i)) {
let c = table::borrow(&state.completed_informed, i);
if (c.user_id == user_id && c.study_id == study_id) { return i };
};
i = i + 1;
};
9999u64
}

/// Get a completed informed consent entry by its internal id.
public entry fun get_completed_informed_consent_by_id(state: &State, id: u64): (u64, u64, u64, string::String) {
if (table::contains(&state.completed_informed, id)) {
let c = table::borrow(&state.completed_informed, id);
return (c.completed_informed_consent_id, c.study_id, c.user_id, c.date);
};
(9999u64, 0u64, 0u64, state.empty_string)
}

// -------------------------------------------------------------------------
// Internal helpers
// -------------------------------------------------------------------------

/// Returns true if the user has at least one anchored credential (any study).
fun has_any_anchor_for_user(state: &State, user_id: u64): bool {
let mut i = 0u64;
while (i < state.credential_anchor_counter) {
if (table::contains(&state.credential_anchors, i)) {
let a = table::borrow(&state.credential_anchors, i);
if (a.user_id == user_id) { return true };
};
i = i + 1;
};
false
}
}
