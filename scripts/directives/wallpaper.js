const FADE_TIME = 1500;
const RETRY_TIME = 5 * 60 * 1000;

/**
 * Shows a full-screen photo with its caption and fades to the next one. Takes the photo from `getWallpaper`.
 * Keeps the last photo while there is no new one, and retries a photo that failed to load.
 *
 * @type {angular.IDirectiveFactory}
 */
export default function () {
   return {
      restrict: 'A',
      link ($scope, $el, attrs) {
         const container = $el[0];
         let current = null;
         let retryTimer = null;

         const addText = function (parent, className, text) {
            if (text) {
               const el = document.createElement('div');

               el.className = className;
               el.textContent = text;
               parent.appendChild(el);
            }
         };

         const show = function (image, photo) {
            const oldLayers = [].slice.call(container.children);
            const layer = document.createElement('div');
            const shade = document.createElement('div');

            layer.className = 'board-wallpaper--layer';
            shade.className = 'board-wallpaper--shade';
            shade.style.opacity = photo.shade;
            layer.appendChild(image);
            layer.appendChild(shade);

            if (photo.title || photo.credit) {
               const caption = document.createElement('div');

               caption.className = 'board-wallpaper--caption';
               addText(caption, 'board-wallpaper--title', photo.title);
               addText(caption, 'board-wallpaper--credit', photo.credit);
               layer.appendChild(caption);
            }

            container.appendChild(layer);
            // The old photo stays below the new one until that covers it.
            setTimeout(() => oldLayers.forEach(old => old.parentNode && container.removeChild(old)), FADE_TIME);
         };

         const load = function (photo) {
            const image = new Image();

            image.referrerPolicy = 'no-referrer';
            image.onload = function () {
               // Ignore a photo that was replaced while it loaded.
               if (current === photo) {
                  show(image, photo);
               }
            };
            image.onerror = function () {
               if (current === photo) {
                  retryTimer = setTimeout(() => load(photo), RETRY_TIME);
               }
            };
            image.src = photo.url;
         };

         $scope.$watch(attrs.wallpaper, function (photo) {
            if (photo) {
               clearTimeout(retryTimer);
               current = photo;
               load(photo);
            }
         }, true);

         $scope.$on('$destroy', function () {
            clearTimeout(retryTimer);
            current = null;
         });
      },
   };
}
