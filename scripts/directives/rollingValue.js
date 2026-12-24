const DURATION = 600;
const NUMBER = /^-?\d+(\.\d+)?$/;

/**
 * Shows a value and counts to the new one when a number changes.
 *
 * @type {angular.IDirectiveFactory}
 */
export default function () {
   return {
      restrict: 'A',
      link ($scope, $el, attrs) {
         let run = 0;

         const show = function (text) {
            $el[0].textContent = text;
         };

         $scope.$watch(attrs.rollingValue, function (value, oldValue) {
            const text = value === null || value === undefined ? '' : String(value);
            const oldText = String(oldValue);
            const current = ++run;
            const animate = value !== oldValue && NUMBER.test(text) && NUMBER.test(oldText)
               && !document.hidden && !window.matchMedia('(prefers-reduced-motion: reduce)').matches;

            if (!animate) {
               show(text);
               return;
            }

            const from = parseFloat(oldText);
            const change = parseFloat(text) - from;
            const decimals = (text.split('.')[1] || '').length;
            const start = Date.now();

            const step = function () {
               // A newer value or a removed tile ends this count.
               if (current !== run) {
                  return;
               }

               const progress = Math.min(1, (Date.now() - start) / DURATION);

               if (progress === 1) {
                  show(text);
                  return;
               }

               show((from + change * (1 - Math.pow(1 - progress, 3))).toFixed(decimals));
               requestAnimationFrame(step);
            };

            step();
         });

         $scope.$on('$destroy', () => run++);
      },
   };
}
