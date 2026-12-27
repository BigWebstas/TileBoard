// Boards with different configs can share a browser, so each has its own storage.
export const boardName = new URL(document.location.href).searchParams.get('config') || 'config';

const getKey = name => `tileboard_${name}_${boardName}`;

export function readBoardItem (name) {
   try {
      return JSON.parse(localStorage.getItem(getKey(name)));
   } catch (e) {
      return null;
   }
}

// The storage can be full or blocked. Nothing in it is essential.
export function saveBoardItem (name, value) {
   try {
      localStorage.setItem(getKey(name), JSON.stringify(value));
   } catch (e) {
      console.warn('Could not save', name, e);
   }
}
