const ENTITY_ID = /^[a-z0-9]+(_[a-z0-9]+)*\.[a-z0-9]+(_[a-z0-9]+)*$/;
const ENTITY_IDS = /\b[a-z][a-z0-9_]*\.[a-z0-9_]+\b/g;

// Home Assistant refuses the whole request when one id is malformed.
export const isEntityId = value => typeof value === 'string' && ENTITY_ID.test(value);

/**
 * Finds everything in the config that looks like an entity id, also inside templates and functions.
 * Some matches are not entities (like `item.id`); Home Assistant ignores ids that it does not know.
 */
export function findEntityIds (config) {
   const ids = {};
   const seen = [];

   const visit = function (value) {
      if (typeof value === 'string' || typeof value === 'function') {
         (String(value).match(ENTITY_IDS) || []).filter(isEntityId).forEach(id => {
            ids[id] = true;
         });
      } else if (value && typeof value === 'object' && !(value instanceof Node) && seen.indexOf(value) === -1) {
         seen.push(value);
         Object.keys(value).filter(key => key !== 'authToken').forEach(key => {
            visit(key);
            visit(value[key]);
         });
      }
   };

   visit(config);

   return Object.keys(ids);
}

/**
 * Wraps the states, to learn which entities are used by code that builds their ids.
 * `onUse` gets every id that is looked up, `onList` is called when all the states are listed.
 */
export function trackStates (states, onUse, onList) {
   if (typeof Proxy === 'undefined') {
      return states;
   }

   const use = function (key) {
      if (isEntityId(key)) {
         onUse(key);
      }
   };

   return new Proxy(states, {
      get (target, key) {
         use(key);
         return target[key];
      },
      has (target, key) {
         use(key);
         return key in target;
      },
      ownKeys (target) {
         onList();
         return Reflect.ownKeys(target);
      },
   });
}
