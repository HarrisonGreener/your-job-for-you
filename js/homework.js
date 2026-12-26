// Works out which subject sets homework on which night. It's plain arithmetic, so it's done here and not by ChatGPT.
const DAYS = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday'];
const dayOf = t => DAYS.findIndex(d => t && d.toLowerCase().startsWith(String(t).trim().toLowerCase().slice(0, 3)));
/** Gives every subject a night, keeping any day the school has fixed. A subject set every two weeks goes in week A or B. */
export function homeworkPlan(rows = []) {
  const clean = rows.filter(r => r.year && r.subject).map(r => ({ year: /^\d+$/.test(r.year) ? `Year ${r.year}` : r.year, subject: r.subject, minutes: Math.max(5, Math.min(180, Math.round(Number(r.minutes)) || 30)), two: /fortnight|two|2|other|alternate/i.test(r.how_often ?? ''), fixed: dayOf(r.day) }));
  return [...Map.groupBy(clean, r => r.year)].map(([year, all]) => {
    const load = { A: [0, 0, 0, 0, 0], B: [0, 0, 0, 0, 0] }, nights = DAYS.map(day => ({ day, items: [] }));
    const put = r => {
      // Fixed days go first, then the longest pieces, so that what's left can fill the lighter nights.
      const weeks = r.two ? ['A', 'B'] : ['AB'], cost = (w, d) => Math.max(...[...w].map(x => load[x][d]));
      const [w, d] = weeks.flatMap(w => DAYS.map((_, d) => [w, d])).filter(([, d]) => r.fixed < 0 || d === r.fixed).sort((a, b) => cost(...a) - cost(...b) || nights[a[1]].items.length - nights[b[1]].items.length || a[1] - b[1])[0];
      for (const x of w) load[x][d] += r.minutes;
      nights[d].items.push({ subject: r.subject, minutes: r.minutes, week: r.two ? w : '' });
    };
    [...all].sort((a, b) => (b.fixed >= 0) - (a.fixed >= 0) || a.two - b.two || b.minutes - a.minutes).forEach(put);
    return { year, nights: nights.map((n, d) => ({ ...n, most: Math.max(load.A[d], load.B[d]) })) };
  });
}
