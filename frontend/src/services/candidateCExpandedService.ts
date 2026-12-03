/**
 * Candidate C v2a Expanded (112-Subject DAiSEE) Shadow Inference Service
 *
 * Isolated shadow-only challenger instance loaded from
 * `/models/candidate_c_v2a_expanded_v1_bundle.json`.
 * Never drives learner-facing feedback, adaptive check-ins, or teacher/student reports.
 */

import { CandidateCService } from './candidateCService';

export const CANDIDATE_C_EXPANDED_BUNDLE_URL = '/models/candidate_c_v2a_expanded_v1_bundle.json';

export const candidateCExpandedService = new CandidateCService(CANDIDATE_C_EXPANDED_BUNDLE_URL);
export { CandidateCService };
