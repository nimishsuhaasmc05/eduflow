import React, { useState, useEffect } from 'react';

interface ScrollStackGroupProps {
  children: React.ReactNode[];
  className?: string;
  topOffsetStepPx?: number;
  baseTopPx?: number;
}

export const ScrollStackGroup: React.FC<ScrollStackGroupProps> = ({
  children,
  className = '',
  topOffsetStepPx = 36,
  baseTopPx = 84
}) => {
  const [isMobile, setIsMobile] = useState<boolean>(false);

  useEffect(() => {
    const checkMobile = () => {
      setIsMobile(window.innerWidth < 768);
    };
    checkMobile();
    window.addEventListener('resize', checkMobile);
    return () => window.removeEventListener('resize', checkMobile);
  }, []);

  const actualBaseTop = isMobile ? 68 : baseTopPx;
  const actualStep = isMobile ? 20 : topOffsetStepPx;

  return (
    <div className={`story-stack-container relative pb-10 sm:pb-14 ${className}`}>
      {React.Children.map(children, (child, index) => {
        const topPx = actualBaseTop + index * actualStep;
        return (
          <div
            key={index}
            className="sticky sticky-stack-card rounded-3xl mb-8 sm:mb-12 last:mb-0 transition-all duration-300"
            style={{
              position: 'sticky',
              top: `${topPx}px`,
              zIndex: (index + 1) * 10
            }}
          >
            {child}
          </div>
        );
      })}
    </div>
  );
};
