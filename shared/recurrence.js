// Local calendar dates. Keep the original clock/day through snoozes, DST and short months.
(function(root, factory) {
  if (typeof module === 'object') module.exports = factory();
  else Object.assign(root, { Recurrence: factory() });
})(globalThis, function() {
  const kinds = ['daily','weekdays','weekly','monthly','interval'];
  function valid(r) {
    return !!r && kinds.includes(r.repeat) && Number.isFinite(Date.parse(r.anchor)) &&
      (r.repeat !== 'interval' || (Number.isInteger(r.every) && r.every >= 1 && r.every <= 365)) &&
      (r.repeat !== 'weekly' || (Number.isInteger(r.days) && r.days > 0 && r.days <= 127));
  }
  const dayNumber = d => Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()) / 86400000;

  // Return the first occurrence strictly later than after, without replaying a backlog.
  function next(r, after) {
    if (!valid(r) || !Number.isFinite(after)) return null;
    const anchor = new Date(r.anchor);
    const date = new Date(Math.max(after, +anchor));
    const at = (year, month, day) => new Date(year, month, day, anchor.getHours(), anchor.getMinutes(), anchor.getSeconds(), anchor.getMilliseconds());
    const y = date.getFullYear(), m = date.getMonth();
    if (r.repeat === 'monthly') {
      for (let i = 0; i <= 1; i++) {
        const d = at(y,m+i,Math.min(anchor.getDate(), new Date(y,m+i+1,0).getDate()));
        if (+d > after) return d.toISOString();
      }
      return null;
    }
    const interval = r.repeat === 'interval' ? r.every : 1;
    const offset = (interval - (dayNumber(date)-dayNumber(anchor)) % interval) % interval;
    for (let i = 0; i <= 7; i++) {
      const d = at(y,m,date.getDate()+offset+i*interval);
      if (r.repeat === 'weekdays' && [0,6].includes(d.getDay())) continue;
      if (r.repeat === 'weekly' && !(r.days & (1 << d.getDay()))) continue;
      if (+d > after) return d.toISOString();
    }
    return null;
  }

  function matches(mode, note, done, now) {
    if (mode === 'all') return true;
    if (done || mode === 'done') return !!done && mode === 'done';
    const r = note.reminder;
    if (!r?.enabled || !r.time) return false;
    const at = +new Date(r.time);
    const tomorrow = new Date(now);
    tomorrow.setHours(24,0,0,0);
    if (mode === 'late') return at < now;
    if (mode === 'today') return at >= now && at < +tomorrow;
    return at >= +tomorrow;
  }
  return { valid, next, matches };
});
