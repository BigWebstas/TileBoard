const HOLD_TIME = 800; // Also in main.less.
const MAX_MOVE = 25;
const RING = '<svg viewBox="0 0 36 36"><circle cx="18" cy="18" r="15.9155"></circle>'
   + '<circle class="-value" cx="18" cy="18" r="15.9155"></circle></svg>';

/**
 * Runs the action of a tile with `holdToConfirm` only after it was held until a ring is full.
 *
 * @ngInject
 *
 * @type {angular.IDirectiveFactory}
 */
export default function () {
   return {
      restrict: 'A',
      link ($scope, $el) {
         const { item } = $scope;

         if (!item.holdToConfirm || item.action === false) {
            return;
         }

         const tile = $el[0];
         const usesPointer = 'onpointerdown' in window;
         let hold = null;

         const showLayer = function (className, content) {
            const layer = document.createElement('div');

            layer.className = 'item-overlay ' + className;
            layer.innerHTML = content;
            tile.appendChild(layer);
            return layer;
         };

         const remove = layer => layer.parentNode && layer.parentNode.removeChild(layer);

         const getPoint = event => event.changedTouches ? event.changedTouches[0] : event;

         const end = function () {
            if (hold) {
               clearTimeout(hold.timer);
               remove(hold.layer);
               hold = null;
            }
         };

         const start = function (event) {
            // A second finger cancels.
            if (hold || event.button > 0 || event.touches && event.touches.length > 1) {
               end();
               return;
            }

            // Buttons in the tile have their own actions.
            if (event.target.closest && event.target.closest('.item-button, .item-cover--button, .item-select, input')) {
               return;
            }

            const { clientX, clientY } = getPoint(event);
            const state = $scope.entity.state;

            hold = {
               x: clientX,
               y: clientY,
               layer: showLayer('item-hold', RING),
               timer: setTimeout(function () {
                  end();

                  // The action often depends on the state, so it may no longer be what the user saw.
                  if ($scope.entity.state === state) {
                     $scope.$apply(() => $scope.entityClick($scope.page, item, $scope.entity, true));
                  }
               }, HOLD_TIME),
            };
         };

         const move = function (event) {
            const { clientX, clientY } = getPoint(event);

            if (hold && Math.max(Math.abs(clientX - hold.x), Math.abs(clientY - hold.y)) > MAX_MOVE) {
               end();
            }
         };

         const release = function () {
            if (hold) {
               end();

               const hint = showLayer('item-hold-hint', '<span>Hold</span>');

               setTimeout(() => remove(hint), 1000);
            }
         };

         tile.addEventListener(usesPointer ? 'pointerdown' : 'touchstart', start);
         tile.addEventListener(usesPointer ? 'pointermove' : 'touchmove', move);
         tile.addEventListener(usesPointer ? 'pointerup' : 'touchend', release);
         tile.addEventListener(usesPointer ? 'pointercancel' : 'touchcancel', end);
         tile.addEventListener('pointerleave', end);
         tile.addEventListener('contextmenu', event => event.preventDefault());

         $scope.$on('$destroy', end);
      },
   };
}
