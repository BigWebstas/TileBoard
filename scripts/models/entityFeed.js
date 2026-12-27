import { findEntityIds, isEntityId } from '../globals/entityIds';

const ALARM_PANELS = '{{ states.alarm_control_panel | map(attribute="entity_id") | join(",") }}';

const toISO = seconds => new Date(seconds * 1000).toISOString();

// Home Assistant sends these states in a compressed form: s = state, a = attributes, c = context,
// lc = last changed, lu = last updated (left out when it equals lc).
function expandState (entityId, data, previous) {
   const state = {
      entity_id: entityId,
      state: 's' in data ? data.s : previous.state,
      attributes: data.a || {},
      context: data.c || previous.context,
      last_changed: previous.last_changed,
      last_updated: previous.last_updated,
   };

   if ('lc' in data) {
      state.last_changed = state.last_updated = toISO(data.lc);
   }
   if ('lu' in data) {
      state.last_updated = toISO(data.lu);
   }

   return state;
}

function applyDiff (entityId, diff, previous) {
   const added = diff['+'] || {};
   const state = expandState(entityId, added, previous);

   state.attributes = Object.assign({}, previous.attributes, added.a);
   ((diff['-'] || {}).a || []).forEach(name => delete state.attributes[name]);

   return state;
}

/**
 * Keeps the states up to date. Only follows the entities that the board uses, because following a whole
 * Home Assistant can mean megabytes per connection and many messages per second.
 *
 * Follows everything when the config asks for it, when code in the config lists all the states and when
 * Home Assistant is too old for a filtered subscription.
 *
 * `onLoaded` gets all the followed states after connecting (`isFirst`) and after a reload.
 */
export function createEntityFeed ({ api, config, states, remembered, onLoaded, onChange }) {
   const wanted = {};
   const inConfig = {};
   const pending = {};
   let subscriptions = {};
   let followAll = config.loadAllEntities === true;
   let listsStates = false;
   let alarmRequest = null;
   let flushTimer = null;

   findEntityIds(config).concat((config.extraEntities || []).filter(isEntityId)).forEach(id => {
      wanted[id] = inConfig[id] = true;
   });
   (remembered.ids || []).filter(isEntityId).forEach(id => {
      wanted[id] = true;
   });
   followAll = followAll || remembered.all === true;

   const used = {};

   function unsubscribe (ids) {
      ids.forEach(id => {
         delete subscriptions[id];
         api.sendQuietly({ type: 'unsubscribe_events', subscription: +id });
      });
   }

   function subscribe (entityIds, options) {
      const request = { type: 'subscribe_entities', entity_ids: entityIds };

      const id = api.sendQuietly(request, function (res) {
         if (res.success || res.error.code === 'connection_lost' || !subscriptions[id]) {
            return;
         }

         console.warn('Following only the used entities failed, following all of them', res.error);
         followAll = true;
         start();
      });

      subscriptions[id] = Object.assign({ entityIds: entityIds, isNew: true }, options);
   }

   function loadAll (isFirst, callback) {
      api.getStates(function (res) {
         if (res.success) {
            entriesLoaded(Object.keys(pending));
            onLoaded(res.result, isFirst);
         }
         if (callback) {
            callback();
         }
      });
   }

   function entriesLoaded (entityIds) {
      entityIds.forEach(id => delete pending[id]);
   }

   function start () {
      const old = Object.keys(subscriptions);

      if (old.length) {
         unsubscribe(old);
      }

      if (followAll) {
         api.subscribeEvents('state_changed');
         loadAll(true);
         return;
      }

      subscribe(Object.keys(wanted), { isFirst: true });

      // The status glow follows every alarm, also those without a tile.
      if (config.statusGlow) {
         alarmRequest = api.sendQuietly({ type: 'render_template', template: ALARM_PANELS });
      }
   }

   function flush () {
      flushTimer = null;

      const ids = Object.keys(pending);

      if (ids.length && !followAll && api.isReady()) {
         subscribe(ids);
      }
   }

   function want (entityId) {
      if (wanted[entityId]) {
         return;
      }

      wanted[entityId] = true;

      if (!followAll) {
         pending[entityId] = true;
         flushTimer = flushTimer || setTimeout(flush, 50);
      }
   }

   return {
      // Call when a connection is ready. Subscriptions do not survive a lost connection.
      start () {
         subscriptions = {};
         start();
      },

      // A live connection can still have missed changes. `callback` is only called when this succeeds.
      reload (callback) {
         if (followAll) {
            loadAll(false, callback);
         } else {
            subscribe(Object.keys(wanted), { replaces: Object.keys(subscriptions), callback: callback });
         }
      },

      use (entityId) {
         used[entityId] = true;
         want(entityId);
      },

      useAll () {
         listsStates = true;

         if (!followAll) {
            followAll = true;
            // Lookups happen while rendering, so don't change the states right now.
            setTimeout(() => api.isReady() && start(), 0);
         }
      },

      // True while it is not known yet whether the entity exists.
      isPending (entityId) {
         return entityId in pending;
      },

      // What to follow from the start next time, on top of what the config text shows.
      getRemembered () {
         return { ids: Object.keys(used).filter(id => !inConfig[id]), all: listsStates };
      },

      getWanted () {
         return Object.keys(wanted);
      },

      // Returns whether the message was meant for this feed.
      handleMessage (data) {
         if (alarmRequest !== null && data.id === alarmRequest) {
            alarmRequest = null;
            String(data.event.result).split(',').filter(isEntityId).forEach(want);
            api.sendQuietly({ type: 'unsubscribe_events', subscription: data.id });
            return true;
         }

         const subscription = subscriptions[data.id];

         if (!subscription) {
            return false;
         }

         const added = data.event.a || {};
         const changed = data.event.c || {};
         const addedStates = Object.keys(added).map(id => expandState(id, added[id], {}));

         if (subscription.isNew) {
            subscription.isNew = false;
            entriesLoaded(subscription.entityIds);
            unsubscribe(subscription.replaces || []);
            onLoaded(addedStates, !!subscription.isFirst);

            if (subscription.callback) {
               subscription.callback();
            }
         } else {
            addedStates.forEach(state => onChange(state.entity_id, state));
         }

         Object.keys(changed).filter(id => states[id]).forEach(id => {
            onChange(id, applyDiff(id, changed[id], states[id]));
         });

         return true;
      },
   };
}
