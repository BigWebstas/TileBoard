/**
 * @ngInject
 *
 * Exposes the position of a range input as the `--slider-fill` CSS variable, so themes can color
 * the track up to the current value.
 *
 * @type {angular.IDirectiveFactory}
 */
export default function () {
   return {
      restrict: 'A',
      link ($scope, $el) {
         const input = /** @type {HTMLInputElement} */ ($el[0]);

         $scope.$watch(function () {
            const min = +input.min || 0;
            const max = input.max === '' ? 100 : +input.max;

            return max > min ? Math.round((+input.value - min) / (max - min) * 100) : 0;
         }, function (percentage) {
            input.style.setProperty('--slider-fill', percentage + '%');
         });
      },
   };
}
