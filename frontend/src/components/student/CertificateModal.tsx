import React, { useEffect, useRef } from 'react';
import { Award, Download, ShieldCheck, Lock, X } from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { courseApi, formatApiError } from '../../services/api';
import { buildCertificateDisplayData } from '../../utils/certificate';
import { useDialogA11y } from '../common/Modal';

export const CertificateModal: React.FC<{
  onClose: () => void;
  courseId?: number;
  courseTitle?: string;
}> = ({ onClose, courseId = 1, courseTitle }) => {
  const { user } = useAuth();
  const dialogRef = useRef<HTMLDivElement | null>(null);

  const [certData, setCertData] = React.useState<any>(null);
  const [loading, setLoading] = React.useState<boolean>(true);
  const [error, setError] = React.useState<string | null>(null);

  useDialogA11y({
    isOpen: true,
    onClose,
    containerRef: dialogRef,
  });

  useEffect(() => {
    let isMounted = true;
    setLoading(true);
    setError(null);

    courseApi
      .claimCertificate(courseId)
      .then((data) => {
        if (isMounted) setCertData(data);
      })
      .catch((err: any) => {
        if (isMounted) {
          const fallback = 'Complete 100% of the course before claiming your certificate.';
          setError(formatApiError(err, fallback));
        }
      })
      .finally(() => {
        if (isMounted) setLoading(false);
      });

    return () => {
      isMounted = false;
    };
  }, [courseId]);

  const handlePrint = () => {
    window.print();
  };

  const display = buildCertificateDisplayData(certData, user, courseTitle);

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="certificate-modal-title"
      className="fixed inset-0 z-50 bg-[#121413]/80 backdrop-blur-md flex items-center justify-center p-4 overflow-y-auto"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        ref={dialogRef}
        tabIndex={-1}
        className="w-full max-w-3xl rounded-3xl bg-[#FAF6EE] dark:bg-[#1C1F1D] border border-[#D5C5AE] dark:border-[#2C312E] p-6 sm:p-8 space-y-6 relative shadow-2xl text-[#1D2421] dark:text-[#F4EBDD] outline-none"
      >
        <button
          type="button"
          onClick={onClose}
          aria-label="Close certificate modal"
          className="absolute top-4 right-4 p-1.5 rounded-xl text-[#5C6660] dark:text-[#A39B8E] hover:text-[#1D2421] dark:hover:text-[#F4EBDD] hover:bg-[#EFE3D0] dark:hover:bg-[#242825] transition-colors print:hidden"
        >
          <X className="w-5 h-5" />
        </button>

        {/* Certificate Content or Locked Error Display */}
        {loading ? (
          <div
            role="status"
            aria-live="polite"
            className="p-12 text-center text-[#5C6660] dark:text-[#A39B8E] font-mono text-xs animate-pulse"
          >
            <h2 id="certificate-modal-title" className="sr-only">
              Loading Certificate
            </h2>
            Verifying 100% course completion &amp; server entitlement...
          </div>
        ) : error ? (
          <div
            role="alert"
            className="p-8 bg-[#EFE3D0]/80 dark:bg-[#121413] border border-[#D9A441]/50 rounded-2xl text-center space-y-4"
          >
            <div className="w-12 h-12 rounded-2xl bg-[#D9A441]/15 border border-[#D9A441]/30 text-[#D9A441] flex items-center justify-center mx-auto">
              <Lock className="w-6 h-6" />
            </div>
            <h3 id="certificate-modal-title" className="text-lg font-display font-extrabold text-[#1D2421] dark:text-[#E6A65D] uppercase tracking-wide">
              Certificate Locked
            </h3>
            <p className="text-xs text-[#5C6660] dark:text-[#A39B8E] max-w-md mx-auto leading-relaxed">
              {error}
            </p>
            <div className="pt-2">
              <button
                type="button"
                onClick={onClose}
                className="px-6 py-2.5 rounded-xl bg-[#253B35] hover:bg-[#1D2421] dark:bg-[#E76F45] dark:hover:bg-[#F0835A] text-[#FAF6EE] dark:text-[#121413] font-sans font-bold text-xs transition-all shadow-sm"
              >
                Return to Course &amp; Complete Lessons
              </button>
            </div>
          </div>
        ) : (
          <div className="border-4 border-double border-[#D9A441]/60 dark:border-[#E6A65D]/40 rounded-2xl p-6 sm:p-8 bg-[#F4EBDD] dark:bg-[#121413] text-center space-y-6 relative overflow-hidden">
            {/* Subtle Warm Editorial Ambient Accent */}
            <div className="absolute -top-24 -left-24 w-64 h-64 bg-[#E76F45]/10 rounded-full blur-3xl pointer-events-none" />
            <div className="absolute -bottom-24 -right-24 w-64 h-64 bg-[#D9A441]/10 rounded-full blur-3xl pointer-events-none" />

            <div className="flex justify-center mb-2">
              <div className="w-16 h-16 rounded-2xl bg-gradient-to-tr from-[#E76F45] to-[#D9A441] p-[1px] shadow-md">
                <div className="w-full h-full bg-[#FAF6EE] dark:bg-[#1C1F1D] rounded-[15px] flex items-center justify-center text-[#E76F45] dark:text-[#E6A65D]">
                  <Award className="w-8 h-8" />
                </div>
              </div>
            </div>

            <div className="space-y-1">
              <h2
                id="certificate-modal-title"
                className="text-2xl font-display font-extrabold uppercase tracking-widest text-[#253B35] dark:text-[#E6A65D]"
              >
                Certificate of Completion
              </h2>
              <p className="text-xs font-medium text-[#5C6660] dark:text-[#A39B8E] uppercase tracking-wider">
                EduFlow Adaptive Learning Platform
              </p>
            </div>

            <p className="text-xs text-[#5C6660] dark:text-[#A39B8E] italic">This is to certify that</p>

            <h3 className="text-3xl font-display font-extrabold text-[#1D2421] dark:text-[#F4EBDD] tracking-tight underline decoration-[#E76F45]/60 dark:decoration-[#E6A65D]/60 underline-offset-8">
              {display.studentName}
            </h3>

            <p className="text-xs text-[#5C6660] dark:text-[#A39B8E] max-w-lg mx-auto leading-relaxed">
              has successfully completed 100% of the curriculum for
            </p>

            <h4 className="text-lg font-bold text-[#253B35] dark:text-[#E6A65D]">
              {display.courseTitle}
            </h4>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 pt-4 border-t border-[#D5C5AE] dark:border-[#2C312E] text-left text-xs max-w-xl mx-auto">
              <div>
                <p className="text-[10px] text-[#5C6660] dark:text-[#A39B8E] uppercase font-semibold">
                  Attention Telemetry
                </p>
                <p className="font-mono font-bold text-[#253B35] dark:text-[#E6A65D]">
                  {display.attentionLabel}
                </p>
              </div>
              <div>
                <p className="text-[10px] text-[#5C6660] dark:text-[#A39B8E] uppercase font-semibold">
                  Adaptive Recovery
                </p>
                <p className="font-mono font-bold text-[#1D2421] dark:text-[#F4EBDD]">
                  {display.recoveryLabel}
                </p>
              </div>
              <div>
                <p className="text-[10px] text-[#5C6660] dark:text-[#A39B8E] uppercase font-semibold">
                  Certificate ID
                </p>
                <p className="font-mono text-[10px] text-[#5C6660] dark:text-[#A39B8E] truncate">
                  {display.certificateCode}
                </p>
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 pt-6 border-t border-[#D5C5AE] dark:border-[#2C312E] max-w-xl mx-auto text-xs text-[#5C6660] dark:text-[#A39B8E]">
              <div className="text-left">
                <p className="font-bold text-[#1D2421] dark:text-[#F4EBDD]">EduFlow Academic Board</p>
                <p className="text-[10px]">Adaptive Curriculum Verification</p>
              </div>
              <div className="flex items-center space-x-1 text-[#253B35] dark:text-[#E6A65D] font-mono text-[10px]">
                <ShieldCheck className="w-4 h-4" />
                <span>Digitally Authenticated Certificate</span>
              </div>
            </div>
          </div>
        )}

        {/* Action Controls */}
        <div className="flex items-center justify-end space-x-3 print:hidden">
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2 rounded-xl border border-[#D5C5AE] dark:border-[#2C312E] text-xs font-semibold text-[#5C6660] dark:text-[#A39B8E] hover:bg-[#EFE3D0] dark:hover:bg-[#242825] transition-colors"
          >
            Close
          </button>
          {!error && !loading && (
            <button
              type="button"
              onClick={handlePrint}
              className="px-5 py-2 rounded-xl bg-[#253B35] hover:bg-[#1D2421] dark:bg-[#E76F45] dark:hover:bg-[#F0835A] text-[#FAF6EE] dark:text-[#121413] font-bold text-xs transition-all flex items-center space-x-2 shadow-sm"
            >
              <Download className="w-4 h-4" />
              <span>Download PDF Certificate</span>
            </button>
          )}
        </div>
      </div>
    </div>
  );
};
