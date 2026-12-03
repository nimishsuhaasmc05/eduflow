import React, { useState, useMemo, useEffect } from 'react';
import { LibraryResource, LibraryFilter, GeminiTopicBreakdown } from '../types/library';
import { INITIAL_LIBRARY_RESOURCES } from '../utils/libraryData';
import { DocumentReaderModal } from '../components/library/DocumentReaderModal';
import { libraryApi } from '../services/api';
import { ThemeToggle } from '../components/common/ThemeToggle';
import { CourseThumbnail } from '../components/common/CourseThumbnail';
import { StatePanel } from '../components/common/StatePanel';
import { 
  BookOpen, Search, Bookmark, Sparkles, ArrowRight, 
  RefreshCw, AlertTriangle, X, RotateCcw 
} from 'lucide-react';

export const DigitalLibraryPage: React.FC = () => {
  useEffect(() => {
    document.title = 'EduFlow | Digital Library';
  }, []);
  const [resources, setResources] = useState<LibraryResource[]>(() => {
    try {
      const savedRaw = localStorage.getItem('eduflow_library_saved_ids');
      const savedIds = savedRaw ? new Set<string>(JSON.parse(savedRaw)) : null;
      if (savedIds) {
        return INITIAL_LIBRARY_RESOURCES.map(r => ({ ...r, is_saved: savedIds.has(r.id) }));
      }
    } catch {
      // ignore storage errors
    }
    return INITIAL_LIBRARY_RESOURCES;
  });
  const [inputQuery, setInputQuery] = useState<string>('');
  const [activeSearchTerm, setActiveSearchTerm] = useState<string>('');
  const [isSearching, setIsSearching] = useState<boolean>(false);
  const [showSuggestions, setShowSuggestions] = useState<boolean>(false);

  const [activeFilter, setActiveFilter] = useState<LibraryFilter>('All');
  const [activeTab, setActiveTab] = useState<'home' | 'my_library' | 'research'>('home');
  const [selectedResource, setSelectedResource] = useState<LibraryResource | null>(null);

  // Gemini Topic Breakdown State
  const [geminiLoading, setGeminiLoading] = useState<boolean>(false);
  const [geminiResult, setGeminiResult] = useState<GeminiTopicBreakdown | null>(null);
  const [geminiError, setGeminiError] = useState<string | null>(null);
  const [lastGeminiQuery, setLastGeminiQuery] = useState<string>('');
  const [topicActionLoading, setTopicActionLoading] = useState<string | null>(null);
  const [topicActionResult, setTopicActionResult] = useState<{ title: string; content: string } | null>(null);

  const filters: LibraryFilter[] = ['All', 'Course Resources', 'PDFs', 'Research Papers', 'Notes', 'Books', 'Saved'];

  const toggleSave = (id: string, e: React.MouseEvent) => {
    e.stopPropagation();
    setResources(prev => {
      const next = prev.map(r => r.id === id ? { ...r, is_saved: !r.is_saved } : r);
      try {
        localStorage.setItem('eduflow_library_saved_ids', JSON.stringify(next.filter(r => r.is_saved).map(r => r.id)));
      } catch {
        // ignore storage errors
      }
      return next;
    });
  };

  // Query normalization helper
  const normalize = (str: string) => str.toLowerCase().replace(/[^a-z0-9]/g, '');

  // Live Auto-suggestions dropdown while typing
  const suggestions = useMemo(() => {
    const q = normalize(inputQuery);
    if (!q || q.length < 2) return [];
    return resources.filter(r => {
      const titleNorm = normalize(r.title);
      const catNorm = normalize(r.category);
      const tagsNorm = r.tags ? r.tags.map(normalize) : [];
      return titleNorm.includes(q) || catNorm.includes(q) || tagsNorm.some(t => t.includes(q));
    }).slice(0, 4);
  }, [inputQuery, resources]);

  // Execute Local Search - Immediately reset stale Gemini state
  const handleExecuteSearch = (queryToSearch?: string) => {
    const term = (queryToSearch !== undefined ? queryToSearch : inputQuery).trim();
    setIsSearching(true);
    setShowSuggestions(false);
    
    // Clear stale Gemini breakdown immediately upon new search
    setGeminiResult(null);
    setGeminiError(null);

    setTimeout(() => {
      setActiveSearchTerm(term);
      setIsSearching(false);
    }, 150);
  };

  const handleFormSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    handleExecuteSearch();
  };

  const handleClearSearch = () => {
    setInputQuery('');
    setActiveSearchTerm('');
    setShowSuggestions(false);
    setGeminiResult(null);
    setGeminiError(null);
  };

  // Main Filtering Engine: Search Query + Category Filter
  const filteredResources = useMemo(() => {
    return resources.filter(r => {
      if (activeSearchTerm.trim()) {
        const rawQ = activeSearchTerm.toLowerCase();
        const normQ = normalize(activeSearchTerm);

        const titleMatch = r.title.toLowerCase().includes(rawQ) || normalize(r.title).includes(normQ);
        const excerptMatch = r.excerpt.toLowerCase().includes(rawQ) || normalize(r.excerpt).includes(normQ);
        const authorMatch = r.author.toLowerCase().includes(rawQ) || normalize(r.author).includes(normQ);
        const categoryMatch = r.category.toLowerCase().includes(rawQ) || normalize(r.category).includes(normQ);
        const courseMatch = r.course_association ? (r.course_association.toLowerCase().includes(rawQ) || normalize(r.course_association).includes(normQ)) : false;
        const tagMatch = r.tags ? r.tags.some(t => t.toLowerCase().includes(rawQ) || normalize(t).includes(normQ)) : false;

        const isDSAMatch = (normQ.includes('datastructure') || normQ.includes('dsa') || normQ.includes('data')) &&
                           (normalize(r.title).includes('datastructure') || normalize(r.title).includes('dsa') || (r.tags && r.tags.some(t => t.includes('dsa') || t.includes('data structures'))));

        const isCNNMatch = (normQ.includes('cnn') || normQ.includes('deeplearning')) && 
                           (normalize(r.title).includes('cnn') || normalize(r.title).includes('deeplearning') || (r.tags && r.tags.some(t => t.includes('cnn') || t.includes('deep learning'))));

        const isPostgresMatch = (normQ.includes('postgres') || normQ.includes('sql')) && 
                                (normalize(r.title).includes('postgres') || normalize(r.title).includes('sql'));

        const isLandmarkMatch = (normQ.includes('landmark') || normQ.includes('facial')) && 
                                (normalize(r.title).includes('landmark') || normalize(r.title).includes('facial'));

        const matches = titleMatch || excerptMatch || authorMatch || categoryMatch || courseMatch || tagMatch || isDSAMatch || isCNNMatch || isPostgresMatch || isLandmarkMatch;

        if (!matches) return false;
      }

      if (activeTab === 'my_library' && !r.is_saved) return false;
      if (activeTab === 'research' && r.resource_type !== 'Research Paper') return false;

      if (activeFilter === 'Saved') return r.is_saved;
      if (activeFilter === 'PDFs') return r.resource_type === 'PDF';
      if (activeFilter === 'Research Papers') return r.resource_type === 'Research Paper';
      if (activeFilter === 'Notes') return r.resource_type === 'Notes';
      if (activeFilter === 'Books') return r.resource_type === 'Book';
      if (activeFilter === 'Course Resources') return !!r.course_association;

      return true;
    });
  }, [resources, activeSearchTerm, activeFilter, activeTab]);

  // REAL GEMINI TOPIC BREAKDOWN CALL WITH EXACT QUERY GROUNDING & BLUE THEME
  const handleAskGeminiTopic = async (overrideQuery?: string) => {
    const q = overrideQuery || activeSearchTerm || inputQuery || "Data Structures";
    setLastGeminiQuery(q);
    setGeminiLoading(true);
    setGeminiError(null);
    
    // Clear stale state immediately before sending request
    setGeminiResult(null);

    try {
      const data = await libraryApi.askGeminiTopic(q);
      if (data.error_code || data.error_message) {
        setGeminiError(data.error_message || "AI service is temporarily unavailable.");
      } else {
        setGeminiResult(data);
      }
    } catch (err: any) {
      console.error("Gemini Topic Breakdown API Error:", err);
      const status = err?.response?.status;
      if (status === 400) {
        setGeminiError("Invalid request. Please refine your query.");
      } else if (status === 401 || status === 403) {
        setGeminiError("AI service is not configured correctly.");
      } else if (status === 404) {
        setGeminiError("Gemini model configuration problem.");
      } else if (status === 429) {
        setGeminiError("Gemini rate limit reached. Please try again shortly.");
      } else {
        setGeminiError("GEMINI TEMPORARILY UNAVAILABLE. Please try again.");
      }
    } finally {
      setGeminiLoading(false);
    }
  };

  return (
    <div className="space-y-6 font-sans text-[#1D2421] dark:text-[#F4EBDD] min-h-screen transition-colors duration-200">
      
      {/* Digital Library Header */}
      <div className="bg-white dark:bg-[#1C1F1D] text-[#1D2421] dark:text-[#F4EBDD] rounded-3xl border border-[#E2D5C1] dark:border-[#2C312E] p-6 md:p-8 space-y-4 shadow-sm">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div className="space-y-2 min-w-0">
            <div className="inline-flex items-center space-x-2 px-3 py-1 rounded-full bg-[#EFE3D0] dark:bg-[#242825] border border-[#E2D5C1] dark:border-[#2C312E] text-[#E76F45] dark:text-[#E6A65D] text-[10px] font-mono font-bold uppercase tracking-wider">
              <BookOpen className="w-3.5 h-3.5" />
              <span>STUDY ARCHIVE • RESEARCH & STUDY ASSISTANT</span>
            </div>
            <h1 className="font-display text-3xl font-extrabold text-[#1D2421] dark:text-[#F4EBDD] tracking-tight">
              Digital Library
            </h1>
            <p className="text-xs text-[#5C6660] dark:text-[#F4EBDD]/85 font-sans">
              Explore, understand and learn from your study resources with document-grounded Gemini AI.
            </p>
          </div>

          {/* Controls Right: Tabs + Theme Switcher */}
          <div className="flex flex-wrap items-center gap-3">
            <ThemeToggle />

            <div className="flex flex-wrap items-center gap-1 font-mono text-xs font-bold bg-[#EFE3D0] dark:bg-[#242825] p-1.5 rounded-2xl border border-[#E2D5C1] dark:border-[#2C312E]">
              <button
                onClick={() => { setActiveTab('home'); handleClearSearch(); }}
                className={`px-3 py-1.5 rounded-xl transition-all interactive-btn ${
                  activeTab === 'home' 
                    ? 'bg-[#253B35] dark:bg-[#E76F45] text-white font-bold shadow-sm' 
                    : 'text-[#5C6660] dark:text-[#F4EBDD]/85 hover:text-[#1D2421] dark:hover:text-white'
                }`}
              >
                LIBRARY HOME
              </button>

              <button
                onClick={() => setActiveTab('my_library')}
                className={`px-3 py-1.5 rounded-xl transition-all interactive-btn ${
                  activeTab === 'my_library' 
                    ? 'bg-[#253B35] dark:bg-[#E76F45] text-white font-bold shadow-sm' 
                    : 'text-[#5C6660] dark:text-[#F4EBDD]/85 hover:text-[#1D2421] dark:hover:text-white'
                }`}
              >
                MY LIBRARY
              </button>

              <button
                onClick={() => setActiveTab('research')}
                className={`px-3 py-1.5 rounded-xl transition-all interactive-btn ${
                  activeTab === 'research' 
                    ? 'bg-[#253B35] dark:bg-[#E76F45] text-white font-bold shadow-sm' 
                    : 'text-[#5C6660] dark:text-[#F4EBDD]/85 hover:text-[#1D2421] dark:hover:text-white'
                }`}
              >
                RESEARCH MODE
              </button>
            </div>
          </div>
        </div>

        {/* SEARCH BAR — LIGHT-BLUE VISUAL IDENTITY */}
        <div className="relative pt-2">
          <form onSubmit={handleFormSubmit} className="relative flex items-center">
            <input
              type="text"
              placeholder="Search books, notes, papers, or try 'India', 'Data Structures', 'Photosynthesis'..."
              value={inputQuery}
              onChange={(e) => {
                setInputQuery(e.target.value);
                setShowSuggestions(true);
              }}
              onFocus={() => setShowSuggestions(true)}
              className="w-full bg-[#EFE3D0] dark:bg-[#242825] border border-[#E2D5C1] dark:border-[#2C312E] rounded-2xl pl-4 pr-28 py-3 text-xs text-[#1D2421] dark:text-[#F4EBDD] placeholder-[#5C6660] dark:placeholder-[#A39B8E] focus:outline-none focus:border-[#253B35] dark:focus:border-[#E6A65D] font-sans transition-colors"
            />

            {inputQuery && (
              <button
                type="button"
                onClick={handleClearSearch}
                className="absolute right-24 text-[#5C6660] hover:text-[#1D2421] dark:text-[#A39B8E] dark:hover:text-white p-1"
                title="Clear Search"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            )}

            <button
              type="submit"
              className="absolute right-1.5 px-4 py-2 rounded-xl bg-[#253B35] hover:bg-[#1D2F2A] dark:bg-[#E76F45] dark:hover:bg-[#D45E34] text-white font-mono font-extrabold text-xs transition-all flex items-center space-x-1.5 shadow-sm interactive-btn"
            >
              <Search className="w-3.5 h-3.5 text-white" />
              <span>SEARCH</span>
            </button>
          </form>

          {/* Search Suggestions Dropdown */}
          {showSuggestions && suggestions.length > 0 && (
            <div className="absolute left-0 right-0 top-full mt-1.5 z-30 bg-white dark:bg-[#1C1F1D] border border-[#E2D5C1] dark:border-[#2C312E] rounded-2xl shadow-xl font-sans overflow-hidden">
              <div className="px-3 py-1.5 border-b border-[#E2D5C1] dark:border-[#2C312E] text-[10px] font-mono text-[#5C6660] dark:text-[#A39B8E] uppercase">
                SUGGESTED LIBRARY RESOURCES
              </div>
              {suggestions.map(s => (
                <div
                  key={s.id}
                  onClick={() => {
                    setInputQuery(s.title);
                    handleExecuteSearch(s.title);
                  }}
                  className="px-3 py-2.5 hover:bg-[#EFE3D0] dark:hover:bg-[#242825] cursor-pointer flex items-center justify-between text-xs transition-colors"
                >
                  <div className="flex items-center space-x-2">
                    <BookOpen className="w-3.5 h-3.5 text-[#E76F45] dark:text-[#E6A65D]" />
                    <span className="font-bold text-[#1D2421] dark:text-[#F4EBDD]">{s.title}</span>
                  </div>
                  <span className="text-[10px] font-mono text-[#5C6660] dark:text-[#A39B8E]">{s.resource_type}</span>
                </div>
              ))}
            </div>
          )}
        </div>

        {/* Category Filters Pill Row */}
        <div className="flex flex-wrap items-center gap-2 pt-1 font-mono text-xs">
          {filters.map(filter => (
            <button
              key={filter}
              onClick={() => setActiveFilter(filter)}
              className={`px-3 py-1.5 rounded-xl whitespace-nowrap transition-all border interactive-btn ${
                activeFilter === filter
                  ? 'bg-[#253B35] dark:bg-[#E76F45] text-white font-bold border-[#253B35] shadow-sm'
                  : 'bg-[#EFE3D0] dark:bg-[#242825] text-[#1D2421] dark:text-[#F4EBDD]/85 border-[#E2D5C1] dark:border-[#2C312E] hover:border-[#E76F45]/60'
              }`}
            >
              {filter}
            </button>
          ))}
        </div>
      </div>

      {/* ADAPTIVE RECOMMENDATION BANNER */}
      {!activeSearchTerm && (
        <div className="bg-white dark:bg-[#1C1F1D] border-l-4 border-l-[#E76F45] dark:border-l-[#E6A65D] border border-[#E2D5C1] dark:border-[#2C312E] p-5 rounded-3xl flex flex-col sm:flex-row sm:items-center justify-between gap-3 font-mono text-xs shadow-sm hover-lift">
          <div className="flex items-center space-x-3">
            <div className="w-9 h-9 rounded-xl bg-[#EFE3D0] dark:bg-[#242825] text-[#E76F45] dark:text-[#E6A65D] font-bold flex items-center justify-center shrink-0 border border-[#E2D5C1] dark:border-[#2C312E]">
              <Sparkles className="w-4 h-4 text-[#E76F45] dark:text-[#E6A65D]" />
            </div>
            <div>
              <div className="font-bold text-[#E76F45] dark:text-[#E6A65D]">ADAPTIVE RECOMMENDATION • NEED A QUICK REVIEW?</div>
              <p className="text-[#5C6660] dark:text-[#F4EBDD]/85 text-xs font-sans">
                "Facial Landmark Detection & Mesh Geometry (Page 18–21)" — Related to your current attention signals.
              </p>
            </div>
          </div>

          <button
            onClick={() => setSelectedResource(resources[0])}
            className="px-4 py-2 rounded-xl bg-[#253B35] hover:bg-[#1D2F2A] dark:bg-[#E76F45] dark:hover:bg-[#D45E34] text-white font-bold text-xs shrink-0 transition-all shadow-sm interactive-btn hover-lift"
          >
            REVIEW NOW →
          </button>
        </div>
      )}

      {/* DEDICATED SEARCH RESULTS HEADER WITH MONOSPACE COUNT */}
      {activeSearchTerm && (
        <div className="flex items-center justify-between border-b border-[#E2D5C1] dark:border-[#2C312E] pb-3">
          <div className="space-y-0.5">
            <h2 className="text-xs font-mono font-bold uppercase text-[#1D2421] dark:text-[#F4EBDD] tracking-wider flex items-center space-x-2">
              <Search className="w-4 h-4 text-[#E76F45] dark:text-[#E6A65D]" />
              <span>SEARCH RESULTS</span>
            </h2>
            <p className="text-xs font-mono text-[#5C6660] dark:text-[#A39B8E]">
              <strong className="text-[#E76F45] dark:text-[#E6A65D] font-extrabold">{filteredResources.length}</strong> {filteredResources.length === 1 ? 'RESOURCE' : 'RESOURCES'} FOUND FOR "{activeSearchTerm}"
            </p>
          </div>

          <button
            onClick={handleClearSearch}
            className="text-xs font-mono font-bold text-[#5C6660] dark:text-[#A39B8E] hover:text-[#E76F45] dark:hover:text-[#E6A65D] underline"
          >
            CLEAR SEARCH
          </button>
        </div>
      )}

      {/* SEARCHING LOADING INDICATOR */}
      {isSearching ? (
        <StatePanel variant="loading" title="Searching Digital Library" message="Filtering study resources, research papers, and notes..." />
      ) : filteredResources.length > 0 ? (
        /* STACKED RESOURCE CARDS GROUP */
        <div className="space-y-6">
          {filteredResources.map((res, idx) => (
            <div
              key={res.id}
              onClick={() => setSelectedResource(res)}
              className="bg-white dark:bg-[#1C1F1D] rounded-3xl border border-[#E2D5C1] dark:border-[#2C312E] overflow-hidden hover:border-[#E76F45]/60 transition-all duration-300 cursor-pointer grid grid-cols-1 md:grid-cols-12 gap-6 p-6 md:p-8 group shadow-sm hover-lift"
            >
              {/* Cover Image */}
              <div className="md:col-span-4 relative aspect-video md:aspect-[4/3] bg-[#121413] rounded-2xl overflow-hidden shadow-inner">
                <CourseThumbnail
                  src={res.cover_image}
                  alt={res.title}
                  category={res.category}
                  className="w-full h-full"
                  imgClassName="w-full h-full object-cover group-hover:scale-105 transition-transform duration-500"
                />
                <div className="absolute inset-0 bg-gradient-to-t from-[#121413]/90 via-transparent to-transparent pointer-events-none" />

                {/* Index Number Badge */}
                <div className="absolute top-3 left-3 font-mono font-black text-xl text-white/90 drop-shadow">
                  {idx < 9 ? `0${idx + 1}` : `${idx + 1}`}
                </div>

                <div className="absolute bottom-3 left-3 flex items-center space-x-2 font-mono text-[10px]">
                  <span className="px-2.5 py-1 rounded-xl bg-[#253B35] dark:bg-[#E76F45]/80 text-white border border-[#E76F45]/40 font-bold uppercase backdrop-blur-md">
                    {res.resource_type}
                  </span>
                  <span className="px-2.5 py-1 rounded-xl bg-[#121413]/80 text-white font-bold border border-white/10 backdrop-blur-md">
                    {res.page_count} PAGES
                  </span>
                </div>

                <button
                  type="button"
                  onClick={(e) => toggleSave(res.id, e)}
                  className={`absolute top-3 right-3 p-2 rounded-xl backdrop-blur-md transition-all interactive-btn ${
                    res.is_saved ? 'bg-[#253B35] dark:bg-[#E76F45] text-white shadow-sm' : 'bg-[#121413]/80 text-white hover:bg-[#1C1F1D]'
                  }`}
                  title={res.is_saved ? "Saved" : "Save Resource"}
                  aria-label={res.is_saved ? `Remove ${res.title} from saved` : `Save ${res.title}`}
                >
                  <Bookmark className="w-4 h-4 fill-current" aria-hidden="true" />
                </button>
              </div>

              {/* Card Content Body */}
              <div className="md:col-span-8 flex flex-col justify-between space-y-4">
                <div className="space-y-2">
                  <div className="flex items-center justify-between">
                    <span className="text-[11px] font-mono font-bold text-[#E76F45] dark:text-[#E6A65D] uppercase tracking-widest">
                      {res.category}
                    </span>
                    <span className="text-[11px] font-mono text-[#5C6660] dark:text-[#A39B8E]">
                      AUTHOR: {res.author}
                    </span>
                  </div>
                  <h3 className="text-xl font-extrabold text-[#1D2421] dark:text-[#F4EBDD] group-hover:text-[#E76F45] dark:group-hover:text-[#E6A65D] transition-colors line-clamp-1">
                    {res.title}
                  </h3>
                  <p className="text-xs text-[#5C6660] dark:text-[#F4EBDD]/85 line-clamp-2 leading-relaxed font-sans">
                    {res.excerpt}
                  </p>
                </div>

                {/* Progress bar line */}
                <div className="space-y-1.5 font-mono text-xs pt-3 border-t border-[#E2D5C1]/60 dark:border-[#2C312E]">
                  <div className="flex justify-between text-[#5C6660] dark:text-[#A39B8E]">
                    <span>READING PROGRESS</span>
                    <span className="text-[#E76F45] dark:text-[#E6A65D] font-bold">{res.reading_progress_percent}% COMPLETED</span>
                  </div>
                  <div className="w-full bg-[#EFE3D0] dark:bg-[#242825] rounded-full h-2 overflow-hidden border border-[#E2D5C1] dark:border-[#2C312E]">
                    <div className="bg-[#253B35] dark:bg-[#E76F45] dark:bg-[#E6A65D] h-full rounded-full transition-all duration-300" style={{ width: `${res.reading_progress_percent}%` }} />
                  </div>
                </div>

                <div className="pt-2 flex items-center justify-between gap-2 flex-wrap">
                  <div className="flex flex-wrap gap-1.5">
                    {res.tags?.slice(0, 3).map(tag => (
                      <span key={tag} className="px-2 py-0.5 rounded bg-[#EFE3D0] dark:bg-[#242825] border border-[#E2D5C1]/60 dark:border-[#2C312E] text-[10px] font-mono text-[#5C6660] dark:text-[#F4EBDD]/85">
                        #{tag}
                      </span>
                    ))}
                  </div>

                  <button
                    onClick={() => setSelectedResource(res)}
                    className="px-5 py-2 rounded-xl bg-[#253B35] hover:bg-[#1D2F2A] dark:bg-[#E76F45] dark:hover:bg-[#D45E34] text-white font-mono font-bold text-xs transition-colors flex items-center space-x-1.5 shadow-sm"
                  >
                    <span>READ RESOURCE</span>
                    <ArrowRight className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
            </div>
          ))}
        </div>
      ) : (
        /* EMPTY RESULT SCREEN & REAL GEMINI TOPIC EXECUTION */
        <div className="space-y-6">
          <div className="bg-white dark:bg-[#1C1F1D] rounded-3xl border border-[#E2D5C1] dark:border-[#2C312E] p-8 md:p-12 text-center space-y-6 shadow-sm">
            <div className="w-12 h-12 rounded-full bg-[#EFE3D0] dark:bg-[#242825] border border-[#E2D5C1] dark:border-[#2C312E] text-[#E76F45] dark:text-[#E6A65D] flex items-center justify-center mx-auto font-mono font-bold text-xl">
              ◉
            </div>

            <div className="space-y-2 max-w-md mx-auto">
              <span className="font-mono text-xs font-bold text-[#E76F45] dark:text-[#E6A65D] uppercase tracking-wider">
                NO LIBRARY RESOURCES FOUND
              </span>
              <h2 className="text-xl font-extrabold text-[#1D2421] dark:text-[#F4EBDD]">
                No library resources match "{activeSearchTerm || inputQuery || 'your query'}"
              </h2>
              <p className="text-xs text-[#5C6660] dark:text-[#A39B8E]">
                Ask Gemini Study Assistant to explain this topic using general knowledge.
              </p>
            </div>

            {/* PRIMARY BUTTON: ASK GEMINI ABOUT THIS TOPIC */}
            <div className="pt-2">
              <button
                type="button"
                onClick={() => handleAskGeminiTopic()}
                disabled={geminiLoading}
                className="px-6 py-3 rounded-xl bg-[#253B35] hover:bg-[#1D2F2A] dark:bg-[#E76F45] dark:hover:bg-[#D45E34] text-white font-mono font-extrabold text-xs transition-colors inline-flex items-center space-x-2 shadow-sm disabled:opacity-50"
              >
                {geminiLoading ? (
                  <RefreshCw className="w-4 h-4 animate-spin text-white" />
                ) : (
                  <Sparkles className="w-4 h-4 text-white" />
                )}
                <span>ASK GEMINI ABOUT THIS TOPIC</span>
              </button>
            </div>
          </div>

          {/* LOADING STATE: ASKING GEMINI... */}
          {geminiLoading && (
            <StatePanel
              variant="loading"
              title="Gemini Study Assistant"
              message={`Analyzing "${lastGeminiQuery || activeSearchTerm || inputQuery}"...`}
            />
          )}

          {/* ERROR HANDLING: GEMINI TEMPORARILY UNAVAILABLE + TRY AGAIN BUTTON */}
          {geminiError && !geminiLoading && (
            <StatePanel
              variant="unavailable"
              title="Gemini Temporarily Unavailable"
              message={geminiError}
              actionLabel="Try Again"
              onAction={() => handleAskGeminiTopic(lastGeminiQuery)}
            />
          )}

          {/* STRUCTURED GEMINI RESULT CARD — LIGHT-BLUE VISUAL IDENTITY */}
          {geminiResult && !geminiLoading && (
            <div className="bg-white dark:bg-[#1C1F1D] rounded-3xl border border-[#E2D5C1] dark:border-[#2C312E] p-6 md:p-8 space-y-6 shadow-sm font-sans">
              
              {/* Header */}
              <div className="border-b border-[#E2D5C1] dark:border-[#2C312E] pb-4 flex items-center justify-between">
                <div className="space-y-1">
                  <div className="flex items-center space-x-2">
                    <Sparkles className="w-4 h-4 text-[#E76F45] dark:text-[#E6A65D]" />
                    <span className="text-xs font-mono font-extrabold text-[#E76F45] dark:text-[#E6A65D] uppercase tracking-wider">
                      ✦ GEMINI STUDY ASSISTANT
                    </span>
                  </div>
                  <h2 className="text-xl font-extrabold text-[#1D2421] dark:text-[#F4EBDD]">
                    {geminiResult.topic}
                  </h2>
                  <span className="text-[11px] font-mono text-[#5C6660] dark:text-[#A39B8E]">
                    AI-generated educational overview
                  </span>
                </div>
              </div>

              {/* OVERVIEW SECTION */}
              <div className="space-y-2">
                <h3 className="text-xs font-mono font-bold uppercase text-[#E76F45] dark:text-[#E6A65D]">OVERVIEW</h3>
                <p className="text-xs text-[#1D2421] dark:text-[#F4EBDD] leading-relaxed font-sans font-medium">
                  {geminiResult.overview}
                </p>
              </div>

              {/* KEY CONCEPTS SECTION */}
              {geminiResult.key_concepts && geminiResult.key_concepts.length > 0 && (
                <div className="space-y-2">
                  <h3 className="text-xs font-mono font-bold uppercase text-[#E76F45] dark:text-[#E6A65D]">KEY CONCEPTS</h3>
                  <ul className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-xs font-sans">
                    {geminiResult.key_concepts.map((kc, i) => (
                      <li key={i} className="p-2.5 rounded-xl bg-[#EFE3D0] dark:bg-[#242825] border border-[#E2D5C1] dark:border-[#2C312E] text-[#1D2421] dark:text-[#F4EBDD] font-medium flex items-center space-x-2">
                        <span className="w-1.5 h-1.5 rounded-full bg-[#E76F45] dark:bg-[#E6A65D]" />
                        <span>{kc}</span>
                      </li>
                    ))}
                  </ul>
                </div>
              )}

              {/* ALGORITHMS / MECHANISMS SECTION */}
              {geminiResult.algorithms && geminiResult.algorithms.length > 0 && (
                <div className="space-y-2">
                  <h3 className="text-xs font-mono font-bold uppercase text-[#E76F45] dark:text-[#E6A65D]">KEY MECHANISMS & MILESTONES</h3>
                  <div className="flex flex-wrap gap-2 font-mono text-xs">
                    {geminiResult.algorithms.map((alg, i) => (
                      <span key={i} className="px-3 py-1.5 rounded-xl bg-[#EFE3D0] dark:bg-[#242825] border border-[#E2D5C1] dark:border-[#2C312E] text-[#1D2421] dark:text-[#F4EBDD] font-bold">
                        • {alg}
                      </span>
                    ))}
                  </div>
                </div>
              )}

              {/* COMPLEXITY / METRICS SECTION - MONOSPACE METRICS */}
              {geminiResult.complexity && geminiResult.complexity.length > 0 && (
                <div className="space-y-2">
                  <h3 className="text-xs font-mono font-bold uppercase text-[#E76F45] dark:text-[#E6A65D]">METRICS & SPECIFICATIONS</h3>
                  <div className="flex flex-wrap gap-2 font-mono text-xs">
                    {geminiResult.complexity.map((cx, i) => (
                      <span key={i} className="px-3 py-1.5 rounded-xl bg-[#EFE3D0] dark:bg-[#242825] border border-[#E2D5C1] dark:border-[#2C312E] text-[#E76F45] dark:text-[#E6A65D] font-extrabold">
                        {cx}
                      </span>
                    ))}
                  </div>
                </div>
              )}

              {/* ACTION BUTTONS */}
              <div className="pt-2 flex flex-wrap gap-3 border-t border-[#E2D5C1] dark:border-[#2C312E]">
                <button
                  type="button"
                  disabled={topicActionLoading !== null}
                  onClick={async () => {
                    setTopicActionLoading('mcqs');
                    try {
                      const res = await libraryApi.performAction({
                        resource_id: 'gemini_topic',
                        resource_title: lastGeminiQuery || geminiResult.topic,
                        action: 'generate_mcqs',
                        document_content: (geminiResult as any).overview || (geminiResult as any).summary || geminiResult.topic,
                      });
                      setTopicActionResult({
                        title: `Practice MCQs: ${lastGeminiQuery || geminiResult.topic}`,
                        content: res.response || res.answer || JSON.stringify(res, null, 2),
                      });
                    } catch {
                      setTopicActionResult({
                        title: `Practice MCQs: ${lastGeminiQuery || geminiResult.topic}`,
                        content: 'Unable to generate MCQs right now. Please try again.',
                      });
                    } finally {
                      setTopicActionLoading(null);
                    }
                  }}
                  className="px-4 py-2 rounded-xl bg-[#253B35] hover:bg-[#1D2F2A] dark:bg-[#E76F45] dark:hover:bg-[#D45E34] disabled:opacity-50 text-white font-mono font-bold text-xs transition-colors"
                >
                  {topicActionLoading === 'mcqs' ? '[ GENERATING MCQS... ]' : '[ GENERATE MCQS ]'}
                </button>
                <button
                  type="button"
                  disabled={topicActionLoading !== null}
                  onClick={async () => {
                    setTopicActionLoading('flashcards');
                    try {
                      const res = await libraryApi.performAction({
                        resource_id: 'gemini_topic',
                        resource_title: lastGeminiQuery || geminiResult.topic,
                        action: 'create_flashcards',
                        document_content: (geminiResult as any).overview || (geminiResult as any).summary || geminiResult.topic,
                      });
                      setTopicActionResult({
                        title: `Flashcards: ${lastGeminiQuery || geminiResult.topic}`,
                        content: res.response || res.answer || JSON.stringify(res, null, 2),
                      });
                    } catch {
                      setTopicActionResult({
                        title: `Flashcards: ${lastGeminiQuery || geminiResult.topic}`,
                        content: 'Unable to generate flashcards right now. Please try again.',
                      });
                    } finally {
                      setTopicActionLoading(null);
                    }
                  }}
                  className="px-4 py-2 rounded-xl bg-[#EFE3D0] dark:bg-[#242825] border border-[#E2D5C1] dark:border-[#2C312E] disabled:opacity-50 text-[#1D2421] dark:text-[#F4EBDD] font-mono font-bold text-xs hover:border-[#E76F45] transition-colors"
                >
                  {topicActionLoading === 'flashcards' ? '[ CREATING FLASHCARDS... ]' : '[ CREATE FLASHCARDS ]'}
                </button>
              </div>

              {topicActionResult && (
                <div className="p-4 rounded-xl bg-[#EFE3D0] dark:bg-[#242825] border border-[#E2D5C1] dark:border-[#2C312E] space-y-2 text-xs">
                  <div className="flex items-center justify-between font-mono font-bold text-[#E76F45] dark:text-[#E6A65D]">
                    <span>{topicActionResult.title}</span>
                    <button type="button" onClick={() => setTopicActionResult(null)} className="text-[#5C6660] hover:text-[#1D2421] dark:hover:text-[#F4EBDD]">
                      Close
                    </button>
                  </div>
                  <pre className="whitespace-pre-wrap font-sans text-[#2D3632] dark:text-[#E5DCCD] leading-relaxed">{topicActionResult.content}</pre>
                </div>
              )}

              {/* FURTHER STUDY SECTION */}
              {geminiResult.next_steps && geminiResult.next_steps.length > 0 && (
                <div className="space-y-2 pt-2 border-t border-[#E2D5C1] dark:border-[#2C312E]">
                  <h3 className="text-xs font-mono font-bold uppercase text-[#E76F45] dark:text-[#E6A65D]">FURTHER STUDY</h3>
                  <div className="flex flex-wrap gap-2 font-mono text-xs">
                    {geminiResult.next_steps.map((ns, i) => (
                      <span key={i} className="px-3 py-1 rounded-lg bg-[#EFE3D0] dark:bg-[#242825] border border-[#E2D5C1]/60 dark:border-[#2C312E] text-[#5C6660] dark:text-[#F4EBDD]/85">
                        → {ns}
                      </span>
                    ))}
                  </div>
                </div>
              )}

              {/* SOURCES & CITATIONS SECTION */}
              {geminiResult.sources && geminiResult.sources.length > 0 && (
                <div className="pt-4 border-t border-[#E2D5C1] dark:border-[#2C312E] space-y-1.5 font-mono text-[11px]">
                  <span className="font-bold text-[#5C6660] dark:text-[#A39B8E] uppercase">SOURCES & ACADEMIC CITATIONS:</span>
                  {geminiResult.sources.map((src, i) => (
                    <div key={i} className="text-[#E76F45] dark:text-[#E6A65D] font-bold flex items-center space-x-1.5">
                      <span>✓</span>
                      <span>{src}</span>
                    </div>
                  ))}
                </div>
              )}

            </div>
          )}
        </div>
      )}

      {/* 3-COLUMN DOCUMENT READER MODAL */}
      {selectedResource && (
        <DocumentReaderModal
          resource={selectedResource}
          onClose={() => setSelectedResource(null)}
        />
      )}

    </div>
  );
};
