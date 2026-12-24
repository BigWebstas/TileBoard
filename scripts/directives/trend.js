const DAY = 24 * 60 * 60 * 1000;
const REFRESH_INTERVAL = 10 * 60 * 1000;
const POINTS = 48;

/**
 * Averages the history into evenly spaced points. Empty slots keep the last known value.
 *
 * @param {Array<{state: string, last_changed: string}>} states
 * @param {number} start
 * @return {Array<number>}
 */
function toPoints (states, start) {
   const sums = [];
   const counts = [];
   let previous = null;

   states.forEach(function (state) {
      const value = parseFloat(state.state);
      const time = new Date(state.last_changed).getTime();
      const slot = Math.min(POINTS - 1, Math.max(0, Math.floor((time - start) / DAY * POINTS)));

      if (!isNaN(value)) {
         sums[slot] = (sums[slot] || 0) + value;
         counts[slot] = (counts[slot] || 0) + 1;
      }
   });

   const points = [];

   for (let i = 0; i < POINTS; i++) {
      if (counts[i]) {
         previous = sums[i] / counts[i];
      }
      if (previous !== null) {
         points.push(previous);
      }
   }

   return points;
}

/**
 * @ngInject
 *
 * Draws the last 24 hours of a numeric sensor as a faint line.
 *
 * @type {angular.IDirectiveFactory}
 */
export default function (Api) {
   return {
      restrict: 'A',
      scope: {
         trend: '=',
      },
      template: '<svg class="item-trend" viewBox="0 0 100 100" preserveAspectRatio="none"><path></path></svg>',
      link ($scope, $el) {
         const path = $el[0].querySelector('path');

         const draw = function (points) {
            const min = Math.min.apply(null, points);
            const range = Math.max.apply(null, points) - min;

            path.setAttribute('d', points.map(function (point, index) {
               const x = 100 - (points.length - 1 - index) / (POINTS - 1) * 100;
               const y = range ? 95 - (point - min) / range * 90 : 95;
               return (index ? 'L' : 'M') + x.toFixed(1) + ' ' + y.toFixed(1);
            }).join(''));
         };

         const refresh = function () {
            const start = Date.now() - DAY;

            Api.getHistory(new Date(start).toISOString(), $scope.trend, null, true)
               .then(function (data) {
                  // Keep the old line when the request fails.
                  if (data && data[0]) {
                     draw(toPoints(data[0], start));
                  }
               });
         };

         const timer = setInterval(refresh, REFRESH_INTERVAL);

         $scope.$on('$destroy', () => clearInterval(timer));
         refresh();
      },
   };
}
