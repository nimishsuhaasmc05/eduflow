import React, { useState, useEffect } from 'react';
import { BookOpen, Cpu, Code2, Sparkles, GraduationCap } from 'lucide-react';

interface CourseThumbnailProps {
  src?: string | null;
  alt: string;
  category?: string;
  className?: string;
  imgClassName?: string;
  children?: React.ReactNode;
}

const CATEGORY_THEMES: Array<{ match: RegExp; gradient: string; Icon: React.FC<{ className?: string }> }> = [
  { match: /ai|ml|machine|deep|neural|vision|affect/i, gradient: 'from-[#1C1F1D] via-[#253B35] to-[#121413]', Icon: Cpu },
  { match: /web|react|fastapi|code|data|python|algo/i, gradient: 'from-[#1D2421] via-[#2D3632] to-[#121413]', Icon: Code2 },
  { match: /psych|design|cognitive|learning/i, gradient: 'from-[#242825] via-[#253B35] to-[#1C1F1D]', Icon: Sparkles },
];

export const CourseThumbnail: React.FC<CourseThumbnailProps> = ({
  src,
  alt,
  category = '',
  className = '',
  imgClassName = 'w-full h-full object-cover',
  children,
}) => {
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    setFailed(false);
  }, [src]);

  const theme = CATEGORY_THEMES.find((t) => t.match.test(`${category} ${alt}`)) || {
    gradient: 'from-[#1C1F1D] via-[#253B35] to-[#121413]',
    Icon: GraduationCap,
  };
  const FallbackIcon = theme.Icon || BookOpen;

  const showImage = Boolean(src && src.trim() && !failed);

  return (
    <div className={`relative overflow-hidden bg-gradient-to-br ${theme.gradient} ${className}`}>
      {showImage ? (
        <img
          src={src!}
          alt={alt}
          onError={() => setFailed(true)}
          className={imgClassName}
        />
      ) : (
        <div
          aria-hidden="true"
          className="w-full h-full flex flex-col items-center justify-center p-4 select-none relative"
        >
          <div className="absolute inset-0 opacity-25 bg-[radial-gradient(circle_at_30%_20%,#E76F45,transparent_55%)]" />
          <div className="w-11 h-11 rounded-2xl bg-[#E76F45]/15 border border-[#E76F45]/35 flex items-center justify-center text-[#E6A65D] shadow-inner">
            <FallbackIcon className="w-5 h-5" />
          </div>
          {category && (
            <span className="mt-2 text-[10px] font-mono uppercase tracking-widest text-[#F4EBDD]/75 truncate max-w-full px-2">
              {category}
            </span>
          )}
        </div>
      )}
      {children}
    </div>
  );
};
