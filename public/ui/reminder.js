// The daily reminder’s settings.
import { $, toast } from './dom.js';
import { timeField } from './picker.js';
import { ui } from './state.js';
import { api, apply } from './sync.js';

const clock = timeField($('reminder-time'));

function reminderSays(message, isError) {
  $('reminder-error').textContent = isError ? message : '';
  $('reminder-error').hidden = !isError;
  $('reminder-note').textContent = isError ? '' : message || '';
}
export function openReminder() {
  const { time, error } = ui.state.reminder;
  $('reminder-on').checked = Boolean(time);
  clock.show(time || '09:00');
  $('reminder-time').disabled = !time;
  reminderSays(error, Boolean(error));
  $('reminder').showModal();
}
$('reminder-on').addEventListener('change', (e) => { $('reminder-time').disabled = !e.target.checked; });
$('reminder-close').addEventListener('click', () => $('reminder').close());
$('reminder-form').addEventListener('submit', async (e) => {
  e.preventDefault();
  if ($('reminder-on').checked && !clock.read()) { reminderSays('Type a time, like 9:00 or 18:30.', true); $('reminder-time').focus(); return; }
  try {
    apply(await api('POST', '/api/reminder', { time: $('reminder-on').checked ? clock.read() : null }));
    $('reminder').close();
    toast($('reminder-on').checked ? 'Reminder saved' : 'Reminder turned off');
  } catch (err) { reminderSays(err.message, true); }
});
$('reminder-test').addEventListener('click', async () => {
  reminderSays('Sending…');
  try { apply(await api('POST', '/api/reminder/test', {})); reminderSays('Sent. It should be on your desktop now.'); } catch (err) { reminderSays(err.message, true); }
});
