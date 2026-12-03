/**
 * Candidate E Smoothed Ordinal Expanded (112-Subject DAiSEE) Shadow Inference Service
 *
 * Isolated shadow-only challenger instance loaded from
 * `/models/candidate_e_smooth_ord_expanded_v1_bundle.json`.
 * Never drives learner-facing feedback, adaptive check-ins, or teacher/student reports.
 */

import { CandidateEService } from './candidateEService';

export const CANDIDATE_E_EXPANDED_BUNDLE_URL = '/models/candidate_e_smooth_ord_expanded_v1_bundle.json';

export const candidateEExpandedService = new CandidateEService(CANDIDATE_E_EXPANDED_BUNDLE_URL);
export { CandidateEService };
