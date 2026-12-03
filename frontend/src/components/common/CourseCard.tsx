import React from 'react';
import { Course } from '../../types';
import { getEducationImageUrl } from '../../utils/images';
import { Star, Clock, Eye, Edit3, Trash2, CheckCircle, ArrowRight, Lock } from 'lucide-react';
import { Link } from 'react-router-dom';
import { Card3D } from './Card3D';
import { CourseThumbnail } from './CourseThumbnail';
import { CountUp, SpotlightCard } from './ReactBitsPrimitives';

interface CourseCardProps {
  course: Course;
  indexNum?: number;
  isTeacher?: boolean;
  onEdit?: (course: Course) => void;
  onDelete?: (course: Course) => void;
  onToggleStatus?: (course: Course) => void;
}

export const CourseCard: React.FC<CourseCardProps> = ({
  course,
  indexNum,
  isTeacher = false,
  onEdit,
  onDelete,
  onToggleStatus,
}) => {
  const imageUrl = getEducationImageUrl(course.thumbnail_url, course.category);
  const isPublished = (course.status || 'published') === 'published';
  const isLocked = Boolean(course.is_premium && !course.is_enrolled);
  const indexStr = indexNum !== undefined ? (indexNum < 9 ? `0${indexNum + 1}` : `${indexNum + 1}`) : null;

  return (
    <Card3D
      perspective={1000}
      maxTiltX={4}
      maxTiltY={5}
      glareMaxOpacity={0.14}
      className="h-full"
    >
      <SpotlightCard
        spotlightColor="rgba(231, 111, 69, 0.10)"
        className="bg-[#FAF6EE] dark:bg-[#1C1F1D] rounded-3xl border border-[#E2D5C1] dark:border-[#2C312E] shadow-[0_8px_24px_-10px_rgba(37,59,53,0.12)] dark:shadow-[0_12px_30px_-12px_rgba(0,0,0,0.75)] hover:border-[#E76F45] dark:hover:border-[#E6A65D]/60 hover:shadow-[0_18px_36px_-12px_rgba(231,111,69,0.22)] transition-all duration-300 group h-full"
      >
        <div className="flex flex-col justify-between h-full">
        {/* Thumbnail Container */}
        <div className="relative aspect-[16/9] bg-[#121413] overflow-hidden">
          <CourseThumbnail
            src={imageUrl}
            alt={course.title}
            category={course.category}
            className="w-full h-full"
            imgClassName="w-full h-full object-cover group-hover:scale-105 transition-transform duration-500"
          />
          <div className="absolute inset-0 bg-gradient-to-t from-[#121413]/85 via-transparent to-transparent pointer-events-none" />

          {/* Top Badges Row (Index / Status + Premium / Category) — never overlaps */}
          <div className="absolute top-3 left-3 right-3 flex items-start justify-between gap-2 pointer-events-none">
            <div className="flex items-center gap-1.5 shrink-0">
              {indexStr && !isTeacher && (
                <span className="font-display font-black text-xl text-[#FAF6EE]/95 drop-shadow-md tracking-tighter leading-none">
                  {indexStr}
                </span>
              )}
              {isTeacher && (
                <span
                  className={`px-2.5 py-1 rounded-xl text-[11px] font-mono font-bold tracking-wider shadow-sm ${
                    isPublished
                      ? 'bg-emerald-500/20 text-emerald-200 border border-emerald-400/40 backdrop-blur-md'
                      : 'bg-amber-500/20 text-amber-200 border border-amber-400/40 backdrop-blur-md'
                  }`}
                >
                  {isPublished ? 'Published' : 'Draft'}
                </span>
              )}
            </div>

            <div className="flex items-center gap-1.5 min-w-0 justify-end flex-wrap">
              {course.is_premium && (
                <span className="px-2 py-1 rounded-xl bg-[#D9A441] text-[#1D2421] text-[11px] font-mono font-bold tracking-wider shadow-sm shrink-0">
                  Premium
                </span>
              )}
              <span className="px-2.5 py-1 rounded-xl bg-[#FAF6EE]/95 dark:bg-[#1C1F1D]/90 text-[#253B35] dark:text-[#E6A65D] border border-[#D5C5AE] dark:border-[#E76F45]/35 text-[11px] font-mono font-bold tracking-wider shadow-sm backdrop-blur-md truncate max-w-[140px]">
                {course.category}
              </span>
            </div>
          </div>

          {/* Rating & Modules Badge */}
          <div className="absolute bottom-3 left-3 right-3 flex items-center justify-between">
            <div className="flex items-center space-x-1 px-2.5 py-1 rounded-xl bg-[#121413]/80 backdrop-blur-md border border-white/15 text-[#D9A441] text-xs font-mono font-bold shadow-sm">
              <Star className="w-3.5 h-3.5 fill-[#D9A441] text-[#D9A441]" />
              <span>{course.rating || 4.8}</span>
            </div>

            <span className="text-xs font-mono text-[#E5DCCD] bg-[#121413]/80 backdrop-blur-md px-2.5 py-1 rounded-xl border border-white/15 shadow-sm">
              <CountUp to={course.module_count ?? course.modules?.length ?? 0} /> Modules
            </span>
          </div>
        </div>

        {/* Card Content Body */}
        <div className="p-6 space-y-4 flex-1 flex flex-col justify-between">
          <div className="space-y-2">
            <h3 className="font-display text-lg font-extrabold text-[#1D2421] dark:text-[#F4EBDD] group-hover:text-[#E76F45] dark:group-hover:text-[#E6A65D] transition-colors line-clamp-1 tracking-tight">
              {course.title}
            </h3>
            <p className="text-xs text-[#2D3632]/80 dark:text-[#E5DCCD]/80 line-clamp-2 leading-relaxed font-sans">
              {course.description}
            </p>
          </div>

          <div className="text-xs text-[#5C6660] dark:text-[#A39B8E] flex items-center justify-between border-t border-[#E2D5C1] dark:border-[#2C312E] pt-3">
            <span>
              Instructor: <strong className="text-[#1D2421] dark:text-[#F4EBDD] font-semibold">{course.instructor_name || 'EduFlow Instructor'}</strong>
            </span>
            <span className="flex items-center space-x-1 font-mono">
              <Clock className="w-3.5 h-3.5 text-[#E76F45] dark:text-[#E6A65D]" />
              <span>{course.duration_hours ? `${course.duration_hours} Hrs` : 'Self-paced'}</span>
            </span>
          </div>

          {/* Card Footer Actions */}
          {isTeacher ? (
            <div className="pt-2 border-t border-[#E2D5C1] dark:border-[#2C312E] flex items-center justify-between gap-2">
              <Link
                to={`/course/${course.id}`}
                className="flex-1 py-2 px-3 rounded-xl bg-[#EFE3D0] dark:bg-[#242825] text-[#1D2421] dark:text-[#E5DCCD] border border-[#D5C5AE] dark:border-[#2C312E] text-xs font-bold hover:bg-[#E2D5C1] dark:hover:bg-[#2C312E] transition-colors flex items-center justify-center space-x-1 interactive-btn"
              >
                <Eye className="w-3.5 h-3.5 text-[#253B35] dark:text-[#E6A65D]" />
                <span>Preview</span>
              </Link>

              {onEdit && (
                <button
                  onClick={() => onEdit(course)}
                  className="flex-1 py-2 px-3 rounded-xl bg-[#E76F45]/10 text-[#E76F45] dark:text-[#F0835A] text-xs font-bold hover:bg-[#E76F45]/20 transition-colors flex items-center justify-center space-x-1 border border-[#E76F45]/30 interactive-btn"
                >
                  <Edit3 className="w-3.5 h-3.5" />
                  <span>Edit</span>
                </button>
              )}

              {onToggleStatus && (
                <button
                  onClick={() => onToggleStatus(course)}
                  title={isPublished ? 'Unpublish to Draft' : 'Publish to Students'}
                  className={`p-2 rounded-xl text-xs font-bold transition-colors interactive-btn ${
                    isPublished
                      ? 'bg-amber-500/10 text-amber-600 dark:text-amber-400 border border-amber-500/30 hover:bg-amber-500/20'
                      : 'bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border border-emerald-500/30 hover:bg-emerald-500/20'
                  }`}
                >
                  <CheckCircle className="w-3.5 h-3.5" />
                </button>
              )}

              {onDelete && (
                <button
                  onClick={() => onDelete(course)}
                  title="Delete Course"
                  className="p-2 rounded-xl bg-rose-500/10 text-rose-600 dark:text-rose-400 border border-rose-500/30 hover:bg-rose-500/20 transition-colors interactive-btn"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              )}
            </div>
          ) : (
            <div className="pt-2 border-t border-[#E2D5C1] dark:border-[#2C312E] flex items-center justify-between gap-2">
              <span className="text-xs font-mono text-[#5C6660] dark:text-[#A39B8E]">
                Opt-In Adaptive
              </span>

              <Link
                to={`/course/${course.id}`}
                className="px-4 py-2 rounded-full bg-[#253B35] hover:bg-[#1D2421] dark:bg-[#E76F45] dark:hover:bg-[#F0835A] text-[#FAF6EE] dark:text-[#121413] font-bold text-xs transition-all flex items-center space-x-1.5 shadow-sm shadow-[#253B35]/20 interactive-btn"
              >
                {isLocked ? (
                  <>
                    <Lock className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>Unlock Course</span>
                  </>
                ) : (
                  <>
                    <span>Explore Course</span>
                    <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
                  </>
                )}
              </Link>
            </div>
          )}
        </div>
      </div>
      </SpotlightCard>
    </Card3D>
  );
};
