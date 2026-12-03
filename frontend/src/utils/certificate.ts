export interface CertificateDisplayData {
  studentName: string;
  courseTitle: string;
  attentionLabel: string;
  recoveryLabel: string;
  certificateCode: string;
}

/**
 * Builds truthful display fields for a claimed certificate without inventing
 * hardcoded attention or adaptive recovery percentages.
 */
export function buildCertificateDisplayData(
  certData: any,
  user?: { full_name?: string; avg_attention_score?: number | null } | null,
  fallbackCourseTitle?: string
): CertificateDisplayData {
  const studentName =
    (typeof certData?.student_name === 'string' && certData.student_name.trim()) ||
    (typeof user?.full_name === 'string' && user.full_name.trim()) ||
    'Enrolled Learner';

  const courseTitle =
    (typeof certData?.course_title === 'string' && certData.course_title.trim()) ||
    (typeof fallbackCourseTitle === 'string' && fallbackCourseTitle.trim()) ||
    'Enrolled Course';

  const rawAttention =
    typeof certData?.avg_attention_score === 'number'
      ? certData.avg_attention_score
      : typeof user?.avg_attention_score === 'number'
      ? user.avg_attention_score
      : null;

  const attentionLabel =
    rawAttention !== null && Number.isFinite(rawAttention) && rawAttention > 0
      ? `${Math.round(rawAttention * 10) / 10}% Verified`
      : 'Local opt-in only';

  let recoveryLabel = 'Not recorded';
  if (typeof certData?.adaptive_recovery_rate === 'number' && Number.isFinite(certData.adaptive_recovery_rate)) {
    recoveryLabel = `${Math.round(certData.adaptive_recovery_rate * 10) / 10}% Verified`;
  } else if (typeof certData?.recovery_status === 'string' && certData.recovery_status.trim()) {
    recoveryLabel = certData.recovery_status.trim();
  }

  const certificateCode =
    (typeof certData?.certificate_code === 'string' && certData.certificate_code.trim()) ||
    'Pending verification';

  return {
    studentName,
    courseTitle,
    attentionLabel,
    recoveryLabel,
    certificateCode,
  };
}
