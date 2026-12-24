/**
 * Shows the value of a slider above the finger while it is dragged.
 * The text comes from the `data-bubble` attribute, which includes the unit and the format of the tile.
 */
export function initSliderBubble () {
   let bubble = null;
   let input = null;

   const setText = function () {
      bubble.textContent = input.getAttribute('data-bubble') || input.value;
   };

   const move = function (event) {
      if (bubble) {
         const point = event.touches ? event.touches[0] : event;
         const x = Math.min(window.innerWidth - 40, Math.max(40, point.clientX));

         bubble.style.transform = `translate(${x}px, ${Math.max(60, point.clientY - 34)}px) translate(-50%, -100%)`;
      }
   };

   const end = function () {
      if (bubble) {
         document.body.removeChild(bubble);
         bubble = input = null;
      }
   };

   const start = function (event) {
      end();

      if (event.target.type !== 'range') {
         return;
      }

      input = event.target;
      bubble = document.createElement('div');
      bubble.className = 'slider-bubble';
      document.body.appendChild(bubble);
      setText();
      move(event);
   };

   // Capturing, because the sliders keep these events from reaching the page.
   const listen = (names, listener) => names.forEach(name => document.addEventListener(name, listener, { capture: true, passive: true }));

   listen(['onpointerdown' in window ? 'pointerdown' : 'touchstart'], start);
   listen(['pointermove', 'touchmove'], move);
   listen(['pointerup', 'pointercancel', 'touchend', 'touchcancel'], end);

   // Not capturing, so that the attribute has already been updated.
   document.addEventListener('input', function (event) {
      if (bubble && event.target === input) {
         setText();
      }
   });
}
