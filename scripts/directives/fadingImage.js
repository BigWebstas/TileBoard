const FADE_TIME = 800;

/**
 * Crossfades to a new background image once it has loaded. Takes a CSS `url("...")` value.
 *
 * @type {angular.IDirectiveFactory}
 */
export default function () {
   return {
      restrict: 'A',
      link ($scope, $el, attrs) {
         const container = $el[0];
         let current = null;

         const show = function (image) {
            const layers = [].slice.call(container.children);

            if (image) {
               const layer = document.createElement('div');

               layer.className = 'item-background--layer';
               layer.style.backgroundImage = image;
               container.appendChild(layer);
            } else {
               layers.forEach(layer => layer.classList.add('-hidden'));
            }

            // The old image stays below the new one until that covers it.
            setTimeout(() => layers.forEach(layer => layer.parentNode && container.removeChild(layer)), FADE_TIME);
         };

         $scope.$watch(attrs.fadingImage, function (image) {
            current = image;

            if (!image) {
               show(null);
               return;
            }

            const loader = new Image();

            loader.onload = loader.onerror = function () {
               // Ignore an image that was replaced while it loaded.
               if (current === image) {
                  show(image);
               }
            };
            loader.src = image.replace(/^url\("|"\)$/g, '');
         });
      },
   };
}
