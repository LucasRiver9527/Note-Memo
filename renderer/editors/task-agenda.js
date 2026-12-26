// A planned day is local calendar time, independent of a note's notification.
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.TaskAgenda = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';
  function dayKey(date, offset = 0) {
    const d = new Date(date);
    d.setHours(12,0,0,0);
    d.setDate(d.getDate() + offset);
    const pad = value => String(value).padStart(2, '0');
    return String(d.getFullYear()).padStart(4,'0') + '-' + pad(d.getMonth()+1) + '-' + pad(d.getDate());
  }

  function plan(item) {
    const value = item?.plannedDay;
    return typeof value === 'string' && /^\d{4}-\d\d-\d\d$/.test(value) &&
      dayKey(value + 'T12:00') === value ? value : '';
  }

  // Missing dates in old saves inherit the note bell's grouping. An explicit
  // empty date lets one item opt out without changing that bell or its peers.
  function canPlan(item, day, reminder) {
    if (typeof day !== 'string' || (day && !plan({plannedDay:day}))) return false;
    return day !== plan(item) || (!day && item.plannedDay !== '' &&
      !!reminder?.enabled && Number.isFinite(Date.parse(reminder.time)));
  }

  function group(entries, when, kind, now = Date.now()) {
    const today = dayKey(now), tomorrow = dayKey(now, 1);
    const order = ['late','today','tomorrow','later','undated','done'];
    if (when === 'tomorrowFirst') order.unshift(...order.splice(2,1));
    const periods = new Map(order.map(key => [key, []]));
    const period = day => !day ? 'undated' : day < today ? 'late' :
      day === today ? 'today' : day === tomorrow ? 'tomorrow' : 'later';
    const matches = key => when === 'all' || when === 'tomorrowFirst' || when === key ||
      (when === 'future' && (key === 'later' || key === 'tomorrow'));
    for (const {note, items, includeReminder} of entries) {
      const r = note.reminder;
      const at = r?.enabled && r.time ? +new Date(r.time) : NaN;
      const due = Number.isFinite(at) ? dayKey(at) : '';
      const reminderPeriod = at < now ? 'late' : period(due);
      let linked = false;
      if (kind !== 'reminders') for (const item of items) {
        const day = plan(item);
        const unscheduled = item.plannedDay === '';
        const key = item.done ? 'done' : unscheduled ? 'undated' : day ? period(day) : reminderPeriod;
        if (!matches(key)) continue;
        // Show the note bell once next to the first matching task. Completing
        // the last item leaves the independent reminder visible and editable.
        const bell = !unscheduled && !linked && includeReminder && key === reminderPeriod &&
          (!day || day === due) && kind === 'all';
        if (bell) linked = true;
        periods.get(key).push({note, item, bell, day:unscheduled ? '' : day || due, time: unscheduled || (day && !bell) ? NaN : at});
      }
      if (includeReminder && !linked && kind !== 'tasks' && matches(reminderPeriod)) {
        periods.get(reminderPeriod).push({note, bell:true, day:due, time:at});
      }
    }
    for (const [key, rows] of periods) {
      if (!rows.length) periods.delete(key);
      else if (key !== 'done') rows.sort((a,b) =>
        a.day.localeCompare(b.day) || (a.time || 0) - (b.time || 0));
    }
    return periods;
  }
  return {dayKey, plan, canPlan, group};
});
