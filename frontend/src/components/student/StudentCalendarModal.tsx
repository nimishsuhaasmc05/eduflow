import React, { useEffect, useMemo, useState } from 'react';
import {
  Bell,
  Calendar as CalendarIcon,
  ChevronLeft,
  ChevronRight,
  Clock,
  Edit3,
  Plus,
  Trash2,
} from 'lucide-react';
import { Modal } from '../common/Modal';
import { CalendarEvent, calendarApi, formatApiError } from '../../services/api';

interface StudentCalendarModalProps {
  isOpen: boolean;
  onClose: () => void;
  onEventsChanged?: () => void;
}

const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const MONTH_NAMES = [
  'January',
  'February',
  'March',
  'April',
  'May',
  'June',
  'July',
  'August',
  'September',
  'October',
  'November',
  'December',
];

const toIsoDate = (year: number, monthIndex: number, day: number): string => {
  const m = String(monthIndex + 1).padStart(2, '0');
  const d = String(day).padStart(2, '0');
  return `${year}-${m}-${d}`;
};

const toMonthParam = (year: number, monthIndex: number): string => {
  return `${year}-${String(monthIndex + 1).padStart(2, '0')}`;
};

const todayIsoDate = (): string => {
  const now = new Date();
  return toIsoDate(now.getFullYear(), now.getMonth(), now.getDate());
};

export const StudentCalendarModal: React.FC<StudentCalendarModalProps> = ({
  isOpen,
  onClose,
  onEventsChanged,
}) => {
  const now = new Date();
  const [viewYear, setViewYear] = useState<number>(now.getFullYear());
  const [viewMonth, setViewMonth] = useState<number>(now.getMonth());
  const [selectedDate, setSelectedDate] = useState<string>(todayIsoDate());

  const [monthEvents, setMonthEvents] = useState<CalendarEvent[]>([]);
  const [upcomingEvents, setUpcomingEvents] = useState<CalendarEvent[]>([]);
  const [loading, setLoading] = useState<boolean>(false);
  const [error, setError] = useState<string | null>(null);

  // Add / Edit form state
  const [editingId, setEditingId] = useState<number | null>(null);
  const [title, setTitle] = useState<string>('');
  const [eventDate, setEventDate] = useState<string>(todayIsoDate());
  const [eventTime, setEventTime] = useState<string>('09:00');
  const [description, setDescription] = useState<string>('');
  const [formError, setFormError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState<boolean>(false);

  // Inline delete confirmation state
  const [confirmDeleteId, setConfirmDeleteId] = useState<number | null>(null);
  const [deletingId, setDeletingId] = useState<number | null>(null);

  const loadCalendarData = async (year: number, monthIdx: number) => {
    setLoading(true);
    setError(null);
    try {
      const [mEvents, uEvents] = await Promise.all([
        calendarApi.getEvents(toMonthParam(year, monthIdx)),
        calendarApi.getUpcomingEvents(12),
      ]);
      setMonthEvents(mEvents);
      setUpcomingEvents(uEvents);
    } catch (err) {
      setError(formatApiError(err, 'Failed to load your calendar events.'));
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (isOpen) {
      loadCalendarData(viewYear, viewMonth);
    }
  }, [isOpen, viewYear, viewMonth]);

  const eventsByDate = useMemo(() => {
    const map: Record<string, CalendarEvent[]> = {};
    for (const ev of monthEvents) {
      if (!map[ev.event_date]) map[ev.event_date] = [];
      map[ev.event_date].push(ev);
    }
    return map;
  }, [monthEvents]);

  const selectedDayEvents = useMemo(() => {
    return eventsByDate[selectedDate] || [];
  }, [eventsByDate, selectedDate]);

  const calendarCells = useMemo(() => {
    const firstDayOfMonth = new Date(viewYear, viewMonth, 1).getDay();
    const daysInMonth = new Date(viewYear, viewMonth + 1, 0).getDate();
    const cells: Array<{ day: number | null; iso: string | null }> = [];

    for (let i = 0; i < firstDayOfMonth; i++) {
      cells.push({ day: null, iso: null });
    }
    for (let day = 1; day <= daysInMonth; day++) {
      cells.push({ day, iso: toIsoDate(viewYear, viewMonth, day) });
    }
    return cells;
  }, [viewYear, viewMonth]);

  const resetForm = (targetDate = selectedDate) => {
    setEditingId(null);
    setTitle('');
    setEventDate(targetDate);
    setEventTime('09:00');
    setDescription('');
    setFormError(null);
  };

  const handleSelectDate = (iso: string) => {
    setSelectedDate(iso);
    if (editingId === null) {
      setEventDate(iso);
    }
    setConfirmDeleteId(null);
  };

  const handlePrevMonth = () => {
    if (viewMonth === 0) {
      setViewYear((y) => y - 1);
      setViewMonth(11);
    } else {
      setViewMonth((m) => m - 1);
    }
  };

  const handleNextMonth = () => {
    if (viewMonth === 11) {
      setViewYear((y) => y + 1);
      setViewMonth(0);
    } else {
      setViewMonth((m) => m + 1);
    }
  };

  const handleJumpToday = () => {
    const t = new Date();
    const tIso = todayIsoDate();
    setViewYear(t.getFullYear());
    setViewMonth(t.getMonth());
    setSelectedDate(tIso);
    if (editingId === null) {
      setEventDate(tIso);
    }
  };

  const handleStartEdit = (ev: CalendarEvent) => {
    setEditingId(ev.id);
    setTitle(ev.title);
    setEventDate(ev.event_date);
    setEventTime(ev.event_time);
    setDescription(ev.description || '');
    setFormError(null);
    setConfirmDeleteId(null);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);

    const trimmedTitle = title.trim();
    if (!trimmedTitle) {
      setFormError('Please enter an event title.');
      return;
    }
    if (trimmedTitle.length > 120) {
      setFormError('Title must be 120 characters or fewer.');
      return;
    }
    if (!/^\d{4}-\d{2}-\d{2}$/.test(eventDate)) {
      setFormError('Please select a valid date.');
      return;
    }
    if (!/^(?:[01]\d|2[0-3]):[0-5]\d$/.test(eventTime)) {
      setFormError('Please enter a valid 24-hour time (HH:MM).');
      return;
    }
    if (description.trim().length > 500) {
      setFormError('Description must be 500 characters or fewer.');
      return;
    }

    setSubmitting(true);
    try {
      const payload = {
        title: trimmedTitle,
        event_date: eventDate,
        event_time: eventTime,
        description: description.trim() ? description.trim() : null,
      };
      if (editingId !== null) {
        await calendarApi.updateEvent(editingId, payload);
      } else {
        await calendarApi.createEvent(payload);
      }

      const [yStr, mStr] = eventDate.split('-');
      const targetYear = Number(yStr);
      const targetMonthIdx = Number(mStr) - 1;
      setSelectedDate(eventDate);
      if (targetYear !== viewYear || targetMonthIdx !== viewMonth) {
        setViewYear(targetYear);
        setViewMonth(targetMonthIdx);
      } else {
        await loadCalendarData(viewYear, viewMonth);
      }
      resetForm(eventDate);
      onEventsChanged?.();
    } catch (err) {
      setFormError(formatApiError(err, 'Could not save calendar event.'));
    } finally {
      setSubmitting(false);
    }
  };

  const handleConfirmDelete = async (eventId: number) => {
    setDeletingId(eventId);
    try {
      await calendarApi.deleteEvent(eventId);
      if (editingId === eventId) {
        resetForm(selectedDate);
      }
      setConfirmDeleteId(null);
      await loadCalendarData(viewYear, viewMonth);
      onEventsChanged?.();
    } catch (err) {
      setError(formatApiError(err, 'Could not delete calendar event.'));
    } finally {
      setDeletingId(null);
    }
  };

  const today = todayIsoDate();

  return (
    <Modal
      isOpen={isOpen}
      onClose={onClose}
      titleId="student-calendar-modal-title"
      title="Personal Study Calendar & Reminders"
      subtitle="Plan study blocks, revision checkpoints, and assignment deadlines with automatic in-app reminders."
      maxWidthClass="max-w-4xl"
      className="!p-4 sm:!p-6 max-h-[90vh] flex flex-col"
    >
      <div className="space-y-5 max-h-[70vh] overflow-y-auto pr-1">
        {error && (
          <div className="p-3 rounded-xl bg-rose-500/10 border border-rose-500/30 text-xs font-medium text-rose-700 dark:text-rose-300">
            {error}
          </div>
        )}

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
          {/* Left: Monthly Calendar Grid */}
          <div className="lg:col-span-7 space-y-4">
            <div className="rounded-2xl bg-[#EFE3D0]/70 dark:bg-[#242825] border border-[#E2D5C1] dark:border-[#2C312E] p-4">
              <div className="flex items-center justify-between mb-4">
                <div className="flex items-center gap-2">
                  <CalendarIcon className="w-4 h-4 text-[#E76F45]" aria-hidden="true" />
                  <h3 className="font-display font-bold text-sm text-[#1D2421] dark:text-[#F4EBDD]">
                    {MONTH_NAMES[viewMonth]} {viewYear}
                  </h3>
                </div>
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={handleJumpToday}
                    className="px-2.5 py-1 rounded-lg text-[11px] font-bold bg-[#FAF6EE] dark:bg-[#1C1F1D] border border-[#E2D5C1] dark:border-[#2C312E] text-[#253B35] dark:text-[#F4EBDD] hover:border-[#E76F45] transition-colors"
                  >
                    Today
                  </button>
                  <button
                    type="button"
                    onClick={handlePrevMonth}
                    aria-label="Previous month"
                    className="p-1.5 rounded-lg bg-[#FAF6EE] dark:bg-[#1C1F1D] border border-[#E2D5C1] dark:border-[#2C312E] text-[#1D2421] dark:text-[#F4EBDD] hover:border-[#E76F45] transition-colors"
                  >
                    <ChevronLeft className="w-4 h-4" />
                  </button>
                  <button
                    type="button"
                    onClick={handleNextMonth}
                    aria-label="Next month"
                    className="p-1.5 rounded-lg bg-[#FAF6EE] dark:bg-[#1C1F1D] border border-[#E2D5C1] dark:border-[#2C312E] text-[#1D2421] dark:text-[#F4EBDD] hover:border-[#E76F45] transition-colors"
                  >
                    <ChevronRight className="w-4 h-4" />
                  </button>
                </div>
              </div>

              <div className="grid grid-cols-7 gap-1 mb-1">
                {WEEKDAYS.map((wd) => (
                  <div
                    key={wd}
                    className="text-center font-mono text-[10px] font-bold uppercase tracking-wider text-[#5C6660] dark:text-[#A39B8E] py-1"
                  >
                    {wd}
                  </div>
                ))}
              </div>

              <div className="grid grid-cols-7 gap-1">
                {calendarCells.map((cell, idx) => {
                  if (!cell.day || !cell.iso) {
                    return <div key={`empty-${idx}`} className="h-10 rounded-xl" />;
                  }
                  const dayEvents = eventsByDate[cell.iso] || [];
                  const isSelected = cell.iso === selectedDate;
                  const isToday = cell.iso === today;

                  return (
                    <button
                      key={cell.iso}
                      type="button"
                      onClick={() => handleSelectDate(cell.iso!)}
                      className={`h-10 rounded-xl flex flex-col items-center justify-center relative text-xs font-semibold transition-all border ${
                        isSelected
                          ? 'bg-[#253B35] text-[#FAF6EE] border-[#253B35] shadow-sm'
                          : isToday
                          ? 'bg-[#FAF6EE] dark:bg-[#1C1F1D] text-[#E76F45] border-[#E76F45] font-bold'
                          : 'bg-[#FAF6EE]/80 dark:bg-[#1C1F1D]/80 text-[#1D2421] dark:text-[#F4EBDD] border-transparent hover:border-[#E2D5C1] dark:hover:border-[#3A403C]'
                      }`}
                    >
                      <span>{cell.day}</span>
                      {dayEvents.length > 0 && (
                        <span className="flex items-center gap-0.5 mt-0.5">
                          {dayEvents.slice(0, 3).map((ev) => (
                            <span
                              key={ev.id}
                              className={`w-1.5 h-1.5 rounded-full ${
                                isSelected ? 'bg-[#D9A441]' : 'bg-[#E76F45]'
                              }`}
                            />
                          ))}
                        </span>
                      )}
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Selected Day Events */}
            <div className="rounded-2xl bg-[#FAF6EE] dark:bg-[#1C1F1D] border border-[#E2D5C1] dark:border-[#2C312E] p-4 space-y-3">
              <div className="flex items-center justify-between">
                <h4 className="font-mono text-[11px] font-bold uppercase tracking-wider text-[#253B35] dark:text-[#E6A65D]">
                  Events on {selectedDate}
                </h4>
                {loading && (
                  <span className="text-[11px] text-[#5C6660] dark:text-[#A39B8E]">Syncing...</span>
                )}
              </div>

              {selectedDayEvents.length === 0 ? (
                <p className="text-xs text-[#5C6660] dark:text-[#A39B8E] py-2">
                  No events scheduled for this date. Use the form to add one.
                </p>
              ) : (
                <div className="space-y-2">
                  {selectedDayEvents.map((ev) => (
                    <div
                      key={ev.id}
                      className="p-3 rounded-xl bg-[#EFE3D0]/60 dark:bg-[#242825] border border-[#E2D5C1] dark:border-[#2C312E] flex items-start justify-between gap-3"
                    >
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-2 flex-wrap">
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-[#FAF6EE] dark:bg-[#1C1F1D] border border-[#E2D5C1] dark:border-[#2C312E] font-mono text-[10px] font-bold text-[#E76F45]">
                            <Clock className="w-3 h-3" aria-hidden="true" />
                            {ev.event_time}
                          </span>
                          <span className="text-xs font-bold text-[#1D2421] dark:text-[#F4EBDD] truncate">
                            {ev.title}
                          </span>
                          {ev.reminded_at && (
                            <span className="text-[10px] font-mono text-[#5C6660] dark:text-[#A39B8E]">
                              • Reminded
                            </span>
                          )}
                        </div>
                        {ev.description && (
                          <p className="text-[11px] text-[#5C6660] dark:text-[#A39B8E] mt-1 break-words">
                            {ev.description}
                          </p>
                        )}
                      </div>

                      <div className="flex items-center gap-1 shrink-0">
                        {confirmDeleteId === ev.id ? (
                          <div className="flex items-center gap-1">
                            <button
                              type="button"
                              disabled={deletingId === ev.id}
                              onClick={() => handleConfirmDelete(ev.id)}
                              className="px-2 py-1 rounded-lg text-[10px] font-bold bg-rose-600 text-white hover:bg-rose-700 disabled:opacity-50"
                            >
                              {deletingId === ev.id ? '...' : 'Confirm'}
                            </button>
                            <button
                              type="button"
                              onClick={() => setConfirmDeleteId(null)}
                              className="px-2 py-1 rounded-lg text-[10px] font-bold bg-[#FAF6EE] dark:bg-[#1C1F1D] border border-[#E2D5C1] dark:border-[#2C312E] text-[#5C6660] dark:text-[#A39B8E]"
                            >
                              Cancel
                            </button>
                          </div>
                        ) : (
                          <>
                            <button
                              type="button"
                              onClick={() => handleStartEdit(ev)}
                              aria-label={`Edit ${ev.title}`}
                              className="p-1.5 rounded-lg text-[#5C6660] dark:text-[#A39B8E] hover:text-[#253B35] dark:hover:text-[#F4EBDD] hover:bg-[#FAF6EE] dark:hover:bg-[#1C1F1D] transition-colors"
                            >
                              <Edit3 className="w-3.5 h-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() => setConfirmDeleteId(ev.id)}
                              aria-label={`Delete ${ev.title}`}
                              className="p-1.5 rounded-lg text-[#5C6660] dark:text-[#A39B8E] hover:text-rose-600 hover:bg-[#FAF6EE] dark:hover:bg-[#1C1F1D] transition-colors"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>

          {/* Right: Add/Edit Form + Upcoming Events */}
          <div className="lg:col-span-5 space-y-4">
            <form
              onSubmit={handleSubmit}
              className="rounded-2xl bg-[#EFE3D0]/70 dark:bg-[#242825] border border-[#E2D5C1] dark:border-[#2C312E] p-4 space-y-3"
            >
              <div className="flex items-center justify-between">
                <h4 className="font-display font-bold text-sm text-[#1D2421] dark:text-[#F4EBDD] flex items-center gap-1.5">
                  <Plus className="w-4 h-4 text-[#E76F45]" aria-hidden="true" />
                  {editingId !== null ? 'Edit Event' : 'Add Study Event'}
                </h4>
                {editingId !== null && (
                  <button
                    type="button"
                    onClick={() => resetForm(selectedDate)}
                    className="text-[11px] font-bold text-[#E76F45] hover:underline"
                  >
                    Cancel Edit
                  </button>
                )}
              </div>

              {formError && (
                <div className="p-2.5 rounded-xl bg-rose-500/10 border border-rose-500/30 text-[11px] font-medium text-rose-700 dark:text-rose-300">
                  {formError}
                </div>
              )}

              <div>
                <label
                  htmlFor="calendar-event-title"
                  className="block font-mono text-[10px] font-bold uppercase tracking-wider text-[#5C6660] dark:text-[#A39B8E] mb-1"
                >
                  Title *
                </label>
                <input
                  id="calendar-event-title"
                  type="text"
                  maxLength={120}
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  placeholder="e.g., Revise Neural Networks"
                  className="w-full px-3 py-2 rounded-xl bg-[#FAF6EE] dark:bg-[#1C1F1D] border border-[#E2D5C1] dark:border-[#2C312E] text-xs text-[#1D2421] dark:text-[#F4EBDD] focus:outline-none focus:border-[#253B35] dark:focus:border-[#D9A441]"
                />
              </div>

              <div className="grid grid-cols-2 gap-2.5">
                <div>
                  <label
                    htmlFor="calendar-event-date"
                    className="block font-mono text-[10px] font-bold uppercase tracking-wider text-[#5C6660] dark:text-[#A39B8E] mb-1"
                  >
                    Date *
                  </label>
                  <input
                    id="calendar-event-date"
                    type="date"
                    value={eventDate}
                    onChange={(e) => setEventDate(e.target.value)}
                    className="w-full px-2.5 py-2 rounded-xl bg-[#FAF6EE] dark:bg-[#1C1F1D] border border-[#E2D5C1] dark:border-[#2C312E] text-xs text-[#1D2421] dark:text-[#F4EBDD] focus:outline-none focus:border-[#253B35] dark:focus:border-[#D9A441]"
                  />
                </div>
                <div>
                  <label
                    htmlFor="calendar-event-time"
                    className="block font-mono text-[10px] font-bold uppercase tracking-wider text-[#5C6660] dark:text-[#A39B8E] mb-1"
                  >
                    Time *
                  </label>
                  <input
                    id="calendar-event-time"
                    type="time"
                    value={eventTime}
                    onChange={(e) => setEventTime(e.target.value)}
                    className="w-full px-2.5 py-2 rounded-xl bg-[#FAF6EE] dark:bg-[#1C1F1D] border border-[#E2D5C1] dark:border-[#2C312E] text-xs text-[#1D2421] dark:text-[#F4EBDD] focus:outline-none focus:border-[#253B35] dark:focus:border-[#D9A441]"
                  />
                </div>
              </div>

              <div>
                <label
                  htmlFor="calendar-event-description"
                  className="block font-mono text-[10px] font-bold uppercase tracking-wider text-[#5C6660] dark:text-[#A39B8E] mb-1"
                >
                  Notes (Optional)
                </label>
                <textarea
                  id="calendar-event-description"
                  rows={2}
                  maxLength={500}
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  placeholder="Optional topic or reminder details..."
                  className="w-full px-3 py-2 rounded-xl bg-[#FAF6EE] dark:bg-[#1C1F1D] border border-[#E2D5C1] dark:border-[#2C312E] text-xs text-[#1D2421] dark:text-[#F4EBDD] focus:outline-none focus:border-[#253B35] dark:focus:border-[#D9A441] resize-none"
                />
              </div>

              <button
                type="submit"
                disabled={submitting}
                className="w-full py-2.5 px-4 rounded-xl bg-[#253B35] hover:bg-[#1D2F2A] text-[#FAF6EE] text-xs font-bold transition-colors disabled:opacity-60"
              >
                {submitting
                  ? 'Saving...'
                  : editingId !== null
                  ? 'Save Changes'
                  : 'Add to Calendar'}
              </button>
            </form>

            {/* Upcoming Events List */}
            <div className="rounded-2xl bg-[#FAF6EE] dark:bg-[#1C1F1D] border border-[#E2D5C1] dark:border-[#2C312E] p-4 space-y-2.5">
              <h4 className="font-mono text-[11px] font-bold uppercase tracking-wider text-[#253B35] dark:text-[#E6A65D] flex items-center gap-1.5">
                <Bell className="w-3.5 h-3.5 text-[#D9A441]" aria-hidden="true" />
                Upcoming Events ({upcomingEvents.length})
              </h4>
              {upcomingEvents.length === 0 ? (
                <p className="text-xs text-[#5C6660] dark:text-[#A39B8E]">
                  No upcoming events scheduled yet.
                </p>
              ) : (
                <div className="space-y-2 max-h-48 overflow-y-auto pr-1">
                  {upcomingEvents.map((ev) => (
                    <button
                      key={`upcoming-${ev.id}`}
                      type="button"
                      onClick={() => {
                        const [yStr, mStr] = ev.event_date.split('-');
                        setViewYear(Number(yStr));
                        setViewMonth(Number(mStr) - 1);
                        handleSelectDate(ev.event_date);
                      }}
                      className="w-full text-left p-2.5 rounded-xl bg-[#EFE3D0]/50 dark:bg-[#242825] border border-[#E2D5C1] dark:border-[#2C312E] hover:border-[#E76F45] transition-colors"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-xs font-bold text-[#1D2421] dark:text-[#F4EBDD] truncate">
                          {ev.title}
                        </span>
                        <span className="font-mono text-[10px] font-bold text-[#E76F45] shrink-0">
                          {ev.event_date} • {ev.event_time}
                        </span>
                      </div>
                    </button>
                  ))}
                </div>
              )}
            </div>
          </div>
        </div>
      </div>
    </Modal>
  );
};
