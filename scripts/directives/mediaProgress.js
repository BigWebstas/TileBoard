/**
 * Shows how much of the current track has played, as the width of a bar.
 * Home Assistant only reports the position when it jumps, so the time since then is added.
 *
 * @type {angular.IDirectiveFactory}
 */
export default function () {
   return {
      restrict: 'A',
      scope: {
         mediaProgress: '=',
      },
      link ($scope, $el) {
         const bar = $el[0];

         const update = function () {
            const { state, attributes } = $scope.mediaProgress;
            const { media_duration: duration, media_position: position, media_position_updated_at: updatedAt } = attributes;
            const isKnown = duration > 0 && typeof position === 'number' && ['playing', 'paused'].indexOf(state) !== -1;

            bar.style.display = isKnown ? '' : 'none';

            if (isKnown) {
               const played = state === 'playing' && updatedAt ? Math.max(0, Date.now() - new Date(updatedAt).getTime()) / 1000 : 0;

               bar.style.transform = `scaleX(${Math.min(1, (position + played) / duration).toFixed(4)})`;
            }
         };

         const timer = setInterval(function () {
            if (!document.hidden) {
               update();
            }
         }, 1000);

         $scope.$watchGroup([
            'mediaProgress.state',
            'mediaProgress.attributes.media_duration',
            'mediaProgress.attributes.media_position',
            'mediaProgress.attributes.media_position_updated_at',
         ], update);
         $scope.$on('$destroy', () => clearInterval(timer));
      },
   };
}
