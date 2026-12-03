import React, { useState, useEffect } from 'react';
import { courseApi } from '../services/api';
import { Course } from '../types';
import { CourseCard } from '../components/common/CourseCard';
import { PageHeader } from '../components/common/PageHeader';
import { StatePanel } from '../components/common/StatePanel';
import { StaggerGrid, StaggerItem } from '../components/common/MotionPrimitives';
import { Search, Compass } from 'lucide-react';

export const ExploreCoursesPage: React.FC = () => {
  const [courses, setCourses] = useState<Course[]>([]);
  const [loading, setLoading] = useState(true);
  const [searchTerm, setSearchTerm] = useState('');
  const [selectedCategory, setSelectedCategory] = useState<string>('All');
  const [selectedDifficulty, setSelectedDifficulty] = useState<string>('All');

  useEffect(() => {
    document.title = 'EduFlow | Explore Courses';
    courseApi.getCourses()
      .then(setCourses)
      .catch(err => console.error("Failed to load course library:", err))
      .finally(() => setLoading(false));
  }, []);

  const categories = ['All', 'Computer Science', 'Artificial Intelligence', 'Data Science', 'Programming'];
  const difficulties = ['All', 'Beginner', 'Intermediate', 'Advanced'];

  const filteredCourses = courses.filter(c => {
    const matchesSearch = c.title.toLowerCase().includes(searchTerm.toLowerCase()) || 
                          c.description.toLowerCase().includes(searchTerm.toLowerCase());
    const matchesCat = selectedCategory === 'All' || c.category?.toLowerCase() === selectedCategory.toLowerCase();
    const matchesDiff = selectedDifficulty === 'All' || c.difficulty?.toLowerCase() === selectedDifficulty.toLowerCase();
    return matchesSearch && matchesCat && matchesDiff;
  });

  return (
    <div className="space-y-8 pb-12 font-sans">
      <PageHeader
        palette="playful"
        kicker="CURRICULUM CATALOG • ADAPTIVE COURSES"
        kickerIcon={<Compass className="w-3.5 h-3.5 text-[#E76F45] dark:text-[#E6A65D]" />}
        title="Explore Courses"
        subtitle="Discover adaptive curriculums in Artificial Intelligence, Data Science, and Computer Science with opt-in pacing support."
      >
        {/* Search & Filter Bar */}
        <div className="grid grid-cols-1 md:grid-cols-12 gap-3 pt-2">
          <div className="md:col-span-6 relative">
            <Search className="w-4 h-4 text-[#5C6660] dark:text-[#A39B8E] absolute left-3.5 top-3.5" />
            <input
              type="text"
              placeholder="Search courses by topic, title, or keywords..."
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              className="w-full bg-[#EFE3D0] dark:bg-[#242825] border border-[#E2D5C1] dark:border-[#2C312E] rounded-2xl pl-10 pr-4 py-2.5 text-xs text-[#1D2421] dark:text-[#F4EBDD] placeholder-[#5C6660] dark:placeholder-[#A39B8E] focus:border-[#253B35] dark:focus:border-[#E6A65D] focus:outline-none transition-colors font-sans"
            />
          </div>

          <div className="md:col-span-3">
            <select
              value={selectedCategory}
              onChange={(e) => setSelectedCategory(e.target.value)}
              className="w-full bg-[#EFE3D0] dark:bg-[#242825] border border-[#E2D5C1] dark:border-[#2C312E] rounded-2xl px-3.5 py-2.5 text-xs text-[#1D2421] dark:text-[#F4EBDD] font-mono font-bold focus:border-[#253B35] dark:focus:border-[#E6A65D] focus:outline-none cursor-pointer transition-colors"
            >
              {categories.map(cat => (
                <option key={cat} value={cat}>Category: {cat}</option>
              ))}
            </select>
          </div>

          <div className="md:col-span-3">
            <select
              value={selectedDifficulty}
              onChange={(e) => setSelectedDifficulty(e.target.value)}
              className="w-full bg-[#EFE3D0] dark:bg-[#242825] border border-[#E2D5C1] dark:border-[#2C312E] rounded-2xl px-3.5 py-2.5 text-xs text-[#1D2421] dark:text-[#F4EBDD] font-mono font-bold focus:border-[#253B35] dark:focus:border-[#E6A65D] focus:outline-none cursor-pointer transition-colors"
            >
              {difficulties.map(diff => (
                <option key={diff} value={diff}>Difficulty: {diff}</option>
              ))}
            </select>
          </div>
        </div>
      </PageHeader>

      {/* Courses Grid */}
      {loading ? (
        <StatePanel variant="loading" title="Loading curriculum catalog" message="Fetching available courses and adaptive telemetry..." />
      ) : filteredCourses.length === 0 ? (
        <StatePanel
          variant="empty"
          title="No courses match your filter"
          message="Try searching for a different keyword or reset filters."
          actionLabel={searchTerm || selectedCategory !== 'All' || selectedDifficulty !== 'All' ? 'Reset Filters' : undefined}
          onAction={() => {
            setSearchTerm('');
            setSelectedCategory('All');
            setSelectedDifficulty('All');
          }}
        />
      ) : (
        <StaggerGrid className="grid grid-cols-1 lg:grid-cols-2 xl:grid-cols-3 gap-6">
          {filteredCourses.map((course, idx) => (
            <StaggerItem key={course.id}>
              <CourseCard course={course} indexNum={idx} />
            </StaggerItem>
          ))}
        </StaggerGrid>
      )}
    </div>
  );
};
