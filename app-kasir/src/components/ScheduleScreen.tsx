import React, { useEffect, useState } from 'react';
import { CalendarDays, Repeat2 } from 'lucide-react';
import { Cashier } from '../types';
import { POS_UPDATE_EVENT, getSchedule } from '../lib/storage';
import { toLocalDateKey } from '../lib/reports';

interface ScheduleScreenProps {
  activeCashier: Cashier;
}

const DAYS_AHEAD = 14;
const dayFmt = new Intl.DateTimeFormat('id-ID', { weekday: 'long', day: 'numeric', month: 'long' });
const timeFmt = new Intl.DateTimeFormat('id-ID', { dateStyle: 'medium', timeStyle: 'short' });

function addDays(base: Date, n: number): Date {
  const d = new Date(base);
  d.setDate(d.getDate() + n);
  return d;
}

/** Jadwal staff (hanya lihat). Diatur Owner dari dashboard dan ikut tersinkron. */
export const ScheduleScreen: React.FC<ScheduleScreenProps> = ({ activeCashier }) => {
  const [schedule, setSchedule] = useState(() => getSchedule());

  useEffect(() => {
    const refresh = () => setSchedule(getSchedule());
    window.addEventListener(POS_UPDATE_EVENT, refresh);
    return () => window.removeEventListener(POS_UPDATE_EVENT, refresh);
  }, []);

  if (!schedule) {
    return (
      <div className="max-w-3xl mx-auto bg-white border border-[#D7CCC8] rounded-xl p-8 text-center text-[#6D4C41]">
        <CalendarDays className="w-8 h-8 mx-auto mb-2 opacity-60" aria-hidden="true" />
        <p className="font-bold text-[#3E2723]">Jadwal belum tersedia</p>
        <p className="text-sm mt-1">Hubungkan perangkat ke internet agar jadwal dari Owner dimuat. Jadwal diatur lewat dashboard.</p>
      </div>
    );
  }

  const today = new Date();
  const me = activeCashier.name.trim().toLowerCase();
  const dates = Array.from({ length: DAYS_AHEAD }, (_, i) => addDays(today, i));

  return (
    <div className="max-w-3xl mx-auto space-y-3">
      <div>
        <h2 className="text-lg font-black text-[#3E2723] flex items-center gap-2">
          <CalendarDays className="w-5 h-5" aria-hidden="true" /> Jadwal Staff
        </h2>
        <p className="text-xs text-[#6D4C41]">
          Hanya informasi, diatur Owner dari dashboard. Diperbarui {timeFmt.format(new Date(schedule.loadedAt))}.
        </p>
      </div>

      {schedule.shifts.length === 0 ? (
        <p className="bg-white border border-[#D7CCC8] rounded-xl p-6 text-sm text-[#6D4C41]">Owner belum membuat shift.</p>
      ) : (
        dates.map((date, index) => {
          const key = toLocalDateKey(date);
          return (
            <section key={key} className={`bg-white border rounded-xl overflow-hidden ${index === 0 ? 'border-[#3E2723] shadow' : 'border-[#D7CCC8]'}`}>
              <h3 className={`px-4 py-2 text-sm font-bold ${index === 0 ? 'bg-[#3E2723] text-white' : 'bg-[#EFEBE9] text-[#3E2723]'}`}>
                {dayFmt.format(date)}{index === 0 && ' · Hari ini'}
              </h3>
              <ul className="divide-y divide-[#EFEBE9]">
                {schedule.shifts.map((shift) => {
                  const people = schedule.entries
                    .filter((e) => e.date === key && e.shiftId === shift.id)
                    .sort((a, b) => a.employee.localeCompare(b.employee, 'id'));
                  return (
                    <li key={shift.id} className="flex items-start gap-3 px-4 py-2.5">
                      <span className="w-20 shrink-0 text-xs font-bold uppercase tracking-wide text-[#6D4C41] pt-0.5">{shift.name}</span>
                      {people.length === 0 ? (
                        <span className="text-sm text-[#A1887F]">—</span>
                      ) : (
                        <span className="flex flex-wrap gap-1.5">
                          {people.map((p) => (
                            <span
                              key={p.id}
                              title={p.replacedFrom ? `Menggantikan ${p.replacedFrom}` : undefined}
                              className={`px-2 py-0.5 rounded-md text-sm font-medium ${
                                p.employee.trim().toLowerCase() === me ? 'bg-[#3E2723] text-white' : 'bg-[#EFEBE9] text-[#3E2723]'
                              }`}
                            >
                              {p.replacedFrom && <Repeat2 className="inline w-3 h-3 mr-1 align-[-2px]" aria-label="pengganti" />}
                              {p.employee}
                            </span>
                          ))}
                        </span>
                      )}
                    </li>
                  );
                })}
              </ul>
            </section>
          );
        })
      )}
    </div>
  );
};
