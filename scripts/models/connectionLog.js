import { readBoardItem, saveBoardItem } from '../globals/boardStorage';

const MAX_ENTRIES = 100;
const TICK = 5000;
const STORAGE_KEY = 'connection_log';
const STORAGE_KEY_OPEN = 'connection_log_open';

const entries = readBoardItem(STORAGE_KEY) || [];

// The outage that is going on, or null while connected.
let current = null;
let lastTick = Date.now();
let wokeAt = 0;

function add (entry) {
   entries.unshift(entry);
   entries.length = Math.min(entries.length, MAX_ENTRIES);
   saveBoardItem(STORAGE_KEY, entries);
}

function begin (reason) {
   current = {
      at: Date.now(),
      reason: reason,
      attempts: 0,
      // Timers stop while the tablet sleeps.
      asleep: Date.now() - Math.max(lastTick, wokeAt) > TICK * 3 || Date.now() - wokeAt < 30000,
      offline: navigator.onLine === false,
   };
   saveBoardItem(STORAGE_KEY_OPEN, current);
}

const unfinished = readBoardItem(STORAGE_KEY_OPEN);

if (unfinished) {
   unfinished.restarted = true;
   add(unfinished);
}

begin('Board started');
current.isStart = true;

setInterval(function () {
   const now = Date.now();

   if (now - lastTick > TICK * 3) {
      wokeAt = now;
   }

   lastTick = now;
}, TICK);

export default {
   entries: entries,

   attempt () {
      if (current) {
         current.attempts++;
         current.offline = current.offline || navigator.onLine === false;
      }
   },

   lost (reason) {
      if (!current) {
         begin(reason);
      } else {
         current.lastError = reason;
      }
   },

   // Returns the outage that just ended.
   connected () {
      const entry = current;

      if (!entry) {
         return null;
      }

      entry.duration = Date.now() - entry.at;
      current = null;
      add(entry);
      saveBoardItem(STORAGE_KEY_OPEN, null);

      return entry;
   },

   describe (entry) {
      const details = [entry.reason];

      if (entry.duration) {
         details.push(`${entry.isStart ? 'connected after' : 'back after'} ${(entry.duration / 1000).toFixed(1)} s`);
      }
      if (entry.restarted) {
         details.push('board was restarted before it reconnected');
      }
      if (entry.attempts > 1) {
         details.push(`${entry.attempts} attempts`);
      }
      if (entry.lastError) {
         details.push(`last error: ${entry.lastError}`);
      }
      if (entry.offline) {
         details.push('the device had no network');
      }
      if (entry.asleep) {
         details.push('the device had been asleep');
      }

      return details.join(', ');
   },
};
