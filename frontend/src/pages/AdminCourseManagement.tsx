import React, { useState, useEffect } from 'react';
import { useAuth } from '../context/AuthContext';
import { adminApi, buildApiUrl, courseApi } from '../services/api';
import { BookOpen, Search, Users, Trash2, AlertTriangle, Eye } from 'lucide-react';
import { StatePanel } from '../components/common/StatePanel';
import { PageHeader } from '../components/common/PageHeader';
import { Modal } from '../components/common/Modal';
import { BlurText } from '../components/common/ReactBitsPrimitives';

export const AdminCourseManagement: React.FC = () => {
  const { getStoredToken } = useAuth();
  const [courses, setCourses] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<string>('');
  const [enrollmentModal, setEnrollmentModal] = useState<any | null>(null);
  const [enrollmentsLoading, setEnrollmentsLoading] = useState(false);

  const fetchCourses = async () => {
    setLoading(true);
    setError(null);
    try {
      const token = getStoredToken();
      const params = new URLSearchParams();
      if (search) params.append('search', search);
      if (statusFilter) params.append('status', statusFilter);

      const res = await fetch(buildApiUrl(`/api/v1/admin/courses?${params.toString()}`), {
        headers: { Authorization: `Bearer ${token}` }
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}: Failed to fetch courses list.`);
      const data = await res.json();
      setCourses(data);
    } catch (err: any) {
      console.error("Fetch courses error:", err);
      setError(err.message || "Failed to load course catalog");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchCourses();
  }, [search, statusFilter]);

  const handleStatusChange = async (courseId: number, newStatus: 'published' | 'draft' | 'archived') => {
    setActionError(null);
    try {
      await adminApi.updateCourseStatus(courseId, newStatus);
      fetchCourses();
    } catch (err: any) {
      setActionError(err?.response?.data?.detail || err?.message || 'Failed to update course status.');
    }
  };

  const handleDeleteCourse = async (courseId: number, title: string) => {
    if (!window.confirm(`Permanently delete "${title}"? This removes modules and enrollments.`)) return;
    setActionError(null);
    try {
      await courseApi.deleteCourse(courseId);
      fetchCourses();
    } catch (err: any) {
      setActionError(err?.response?.data?.detail || err?.message || 'Failed to delete course.');
    }
  };

  const handleInspectEnrollments = async (courseId: number) => {
    setEnrollmentsLoading(true);
    setActionError(null);
    try {
      const data = await adminApi.getCourseEnrollments(courseId);
      setEnrollmentModal(data);
    } catch (err: any) {
      setActionError(err?.response?.data?.detail || err?.message || 'Failed to load course enrollments.');
    } finally {
      setEnrollmentsLoading(false);
    }
  };

  return (
    <div className="space-y-6 max-w-7xl mx-auto font-sans pb-12">
      <PageHeader
        palette="graphite"
        kicker="EDUFLOW ADMIN • COURSE CATALOG • FACULTY ASSIGNMENT"
        kickerIcon={<BookOpen className="w-3.5 h-3.5 text-[#E76F45] dark:text-[#E6A65D]" />}
        title={<BlurText as="span" text="Course Management" />}
        subtitle="Audit course publication readiness, inspect learner enrollments, and moderate the catalog."
        actions={
          !loading && !error ? (
            <span className="px-3.5 py-1.5 rounded-full bg-[#EFE3D0] dark:bg-[#242825] border border-[#D5C5AE] dark:border-[#2C312E] text-xs font-mono font-bold text-[#253B35] dark:text-[#E6A65D]">
              {courses.length} Course{courses.length === 1 ? '' : 's'}
            </span>
          ) : undefined
        }
      />

      {/* Search & Status Filter Bar */}
      <div className="bg-[#FAF6EE] dark:bg-[#1C1F1D] p-4 rounded-2xl border border-[#D5C5AE] dark:border-[#2C312E] shadow-sm flex flex-col sm:flex-row gap-3 items-center justify-between">
        <div className="relative w-full sm:w-80">
          <Search className="w-4 h-4 text-[#5C6660] dark:text-[#A39B8E] absolute left-3.5 top-3" />
          <input
            type="text"
            placeholder="Search courses by title or description..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            className="w-full pl-10 pr-4 py-2.5 rounded-xl bg-[#EFE3D0] dark:bg-[#242825] border border-[#D5C5AE] dark:border-[#3B423E] text-xs font-mono text-[#1D2421] dark:text-[#F4EBDD] placeholder-[#5C6660] dark:placeholder-[#A39B8E] focus:outline-none focus:border-[#253B35] dark:focus:border-[#E6A65D] transition-colors"
          />
        </div>
        <select
          aria-label="Filter courses by status"
          value={statusFilter}
          onChange={(e) => setStatusFilter(e.target.value)}
          className="w-full sm:w-auto px-4 py-2.5 rounded-xl bg-[#EFE3D0] dark:bg-[#242825] border border-[#D5C5AE] dark:border-[#3B423E] text-xs font-mono font-semibold text-[#1D2421] dark:text-[#F4EBDD] focus:outline-none focus:border-[#253B35] dark:focus:border-[#E6A65D] transition-colors"
        >
          <option value="">All Statuses</option>
          <option value="published">Published</option>
          <option value="draft">Draft</option>
          <option value="archived">Archived</option>
        </select>
      </div>

      {actionError && (
        <div className="p-3.5 rounded-2xl bg-rose-500/10 border border-rose-500/30 text-rose-600 dark:text-rose-400 text-xs font-mono flex items-center justify-between gap-2">
          <span>{actionError}</span>
          <button type="button" onClick={() => setActionError(null)} aria-label="Dismiss error" className="font-bold px-2 py-0.5 rounded hover:bg-rose-500/15">✕</button>
        </div>
      )}

      {/* Course Table */}
      <div className="bg-[#FAF6EE] dark:bg-[#1C1F1D] rounded-3xl border border-[#D5C5AE] dark:border-[#2C312E] overflow-hidden shadow-[0_6px_24px_-10px_rgba(37,59,53,0.12)] dark:shadow-none">
        {loading ? (
          <StatePanel variant="loading" title="Loading course directory" message="Fetching published courses and enrollment counts..." className="border-0 rounded-none" />
        ) : error ? (
          <div className="p-4">
            <StatePanel variant="error" title="Failed to load courses" message={error} actionLabel="Retry" onAction={fetchCourses} />
          </div>
        ) : courses.length === 0 ? (
          <StatePanel variant="empty" title="No courses found" message="No courses matched your search criteria." className="border-0 rounded-none" />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs font-sans">
              <thead className="bg-[#EFE3D0] dark:bg-[#242825] border-b border-[#D5C5AE] dark:border-[#2C312E] font-mono uppercase text-[10px] font-bold text-[#5C6660] dark:text-[#A39B8E] tracking-wider">
                <tr>
                  <th className="py-3.5 px-4">Course Title &amp; ID</th>
                  <th className="py-3.5 px-4">Instructor</th>
                  <th className="py-3.5 px-4">Status &amp; Content</th>
                  <th className="py-3.5 px-4">Enrollments</th>
                  <th className="py-3.5 px-4 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E2D5C1] dark:divide-[#2C312E] font-mono">
                {courses.map((c: any) => (
                  <tr key={c.id} className="hover:bg-[#EFE3D0]/60 dark:hover:bg-[#242825]/80 transition-colors">
                    <td className="py-3.5 px-4">
                      <div className="font-bold text-[#1D2421] dark:text-[#F4EBDD] font-sans text-sm">{c.title}</div>
                      <div className="text-[11px] text-[#5C6660] dark:text-[#A39B8E]">ID: #{c.id} • {c.description ? `${c.description.slice(0, 60)}...` : 'No description'}</div>
                    </td>
                    <td className="py-3.5 px-4">
                      <div className="font-semibold text-[#1D2421] dark:text-[#F4EBDD] font-sans">{c.instructor_name}</div>
                      <div className="text-[11px] text-[#5C6660] dark:text-[#A39B8E]">{c.instructor_email}</div>
                    </td>
                    <td className="py-3.5 px-4 space-y-1.5">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className={`px-2.5 py-0.5 rounded-full text-[10px] font-bold uppercase border ${
                          (c.status || 'published') === 'published'
                            ? 'bg-emerald-500/10 text-emerald-700 dark:text-emerald-400 border-emerald-500/25'
                            : (c.status === 'archived')
                            ? 'bg-[#EFE3D0] text-[#5C6660] dark:bg-[#242825] dark:text-[#A39B8E] border-[#D5C5AE] dark:border-[#3B423E]'
                            : 'bg-[#D9A441]/15 text-[#9A6B16] dark:text-[#E6A65D] border-[#D9A441]/35'
                        }`}>
                          {c.status || 'published'}
                        </span>
                        {!c.is_complete && (
                          <span className="px-2.5 py-0.5 rounded-full text-[10px] font-bold uppercase bg-rose-500/10 text-rose-600 dark:text-rose-400 border border-rose-500/25 inline-flex items-center gap-1">
                            <AlertTriangle className="w-3 h-3" /> Incomplete
                          </span>
                        )}
                      </div>
                      <div className="text-[10px] text-[#5C6660] dark:text-[#A39B8E]">
                        {c.module_count ?? 0} Modules • {c.has_final_assessment ? 'Final Exam' : 'No Final Exam'}
                      </div>
                    </td>
                    <td className="py-3.5 px-4">
                      <button
                        type="button"
                        onClick={() => handleInspectEnrollments(c.id)}
                        disabled={enrollmentsLoading}
                        className="px-2.5 py-1 rounded-full bg-[#253B35]/10 text-[#253B35] dark:bg-emerald-500/12 dark:text-emerald-400 border border-[#253B35]/20 dark:border-emerald-500/25 font-bold hover:bg-[#253B35]/15 dark:hover:bg-emerald-500/20 inline-flex items-center gap-1.5 transition-colors tabular-nums"
                      >
                        <Users className="w-3 h-3" />
                        <span>{c.enrollment_count} Students</span>
                      </button>
                    </td>
                    <td className="py-3.5 px-4 text-right">
                      <div className="inline-flex flex-wrap items-center justify-end gap-1.5">
                        <select
                          aria-label={`Status for ${c.title}`}
                          value={c.status || 'published'}
                          onChange={(e) => handleStatusChange(c.id, e.target.value as 'published' | 'draft' | 'archived')}
                          className="px-2.5 py-1.5 rounded-xl bg-[#EFE3D0] dark:bg-[#242825] border border-[#D5C5AE] dark:border-[#3B423E] text-[11px] font-bold text-[#1D2421] dark:text-[#F4EBDD] focus:outline-none focus:border-[#253B35] dark:focus:border-[#E6A65D]"
                        >
                          <option value="published">Published</option>
                          <option value="draft">Draft</option>
                          <option value="archived">Archived</option>
                        </select>
                        <button
                          type="button"
                          onClick={() => handleInspectEnrollments(c.id)}
                          aria-label={`Inspect enrollments for ${c.title}`}
                          className="interactive-btn p-2 rounded-xl bg-[#EFE3D0] dark:bg-[#242825] border border-[#D5C5AE] dark:border-[#3B423E] text-[#1D2421] dark:text-[#F4EBDD] hover:bg-[#E2D5C1] dark:hover:bg-[#2C312E] transition-colors"
                          title="Inspect Enrollments"
                        >
                          <Eye className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => handleDeleteCourse(c.id, c.title)}
                          aria-label={`Delete ${c.title}`}
                          className="interactive-btn p-2 rounded-xl border border-rose-500/30 text-rose-600 dark:text-rose-400 hover:bg-rose-500/12 transition-colors"
                          title="Delete Course"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      <Modal
        isOpen={!!enrollmentModal}
        onClose={() => setEnrollmentModal(null)}
        titleId="admin-course-enrollments-title"
        title={enrollmentModal ? enrollmentModal.course_title : 'Course Enrollments'}
        subtitle={enrollmentModal ? `${enrollmentModal.total_enrollments} Enrollments` : undefined}
        maxWidthClass="max-w-2xl"
        closeLabel="Close course enrollments modal"
      >
        {enrollmentModal && (
          <div className="max-h-[60vh] overflow-y-auto">
            {enrollmentModal.enrollments.length === 0 ? (
              <StatePanel
                variant="empty"
                title="No students enrolled"
                message="No students enrolled in this course yet."
              />
            ) : (
              <div className="overflow-x-auto rounded-2xl border border-[#E2D5C1] dark:border-[#2C312E] bg-white/70 dark:bg-[#181B19]/60">
                <table className="w-full text-left text-xs font-mono">
                  <thead className="bg-[#EFE3D0] dark:bg-[#242825] text-[10px] uppercase text-[#5C6660] dark:text-[#A39B8E] border-b border-[#E2D5C1] dark:border-[#2C312E]">
                    <tr>
                      <th className="py-2.5 px-3">Student</th>
                      <th className="py-2.5 px-3">Progress</th>
                      <th className="py-2.5 px-3">Final Exam</th>
                      <th className="py-2.5 px-3">Status</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#E2D5C1] dark:divide-[#2C312E]">
                    {enrollmentModal.enrollments.map((en: any) => (
                      <tr key={en.enrollment_id} className="hover:bg-[#EFE3D0]/50 dark:hover:bg-[#242825]/60">
                        <td className="py-2.5 px-3">
                          <div className="font-sans font-semibold text-[#1D2421] dark:text-[#F4EBDD]">{en.full_name}</div>
                          <div className="text-[10px] text-[#5C6660] dark:text-[#A39B8E]">{en.email}</div>
                        </td>
                        <td className="py-2.5 px-3 tabular-nums font-bold">{en.progress_percentage}%</td>
                        <td className="py-2.5 px-3">
                          <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold border ${
                            en.final_assessment_passed
                              ? 'bg-emerald-500/10 text-emerald-700 dark:text-emerald-400 border-emerald-500/25'
                              : 'bg-[#D9A441]/15 text-[#9A6B16] dark:text-[#E6A65D] border-[#D9A441]/35'
                          }`}>
                            {en.final_assessment_passed ? 'Passed' : 'Pending'}
                          </span>
                        </td>
                        <td className="py-2.5 px-3">
                          <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold border ${
                            en.is_completed
                              ? 'bg-[#253B35]/10 text-[#253B35] dark:bg-emerald-500/15 dark:text-emerald-400 border-[#253B35]/20 dark:border-emerald-500/30'
                              : 'bg-[#EFE3D0] text-[#5C6660] dark:bg-[#242825] dark:text-[#A39B8E] border-[#D5C5AE] dark:border-[#3B423E]'
                          }`}>
                            {en.is_completed ? 'Completed' : 'In Progress'}
                          </span>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        )}
      </Modal>
    </div>
  );
};

export default AdminCourseManagement;
