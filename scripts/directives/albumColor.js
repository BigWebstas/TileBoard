const SIZE = 24;
const HUES = 12;

/**
 * Finds the most common vivid color of an image.
 *
 * @param {HTMLImageElement} image
 * @return {{hue: number, saturation: number}|null} Null for images without color.
 */
function findColor (image) {
   const canvas = document.createElement('canvas');
   const context = canvas.getContext('2d');
   const groups = [];

   canvas.width = canvas.height = SIZE;
   context.drawImage(image, 0, 0, SIZE, SIZE);

   const { data } = context.getImageData(0, 0, SIZE, SIZE);

   for (let i = 0; i < data.length; i += 4) {
      const red = data[i];
      const green = data[i + 1];
      const blue = data[i + 2];
      const max = Math.max(red, green, blue);
      const range = max - Math.min(red, green, blue);

      // Skip transparent, dark and gray pixels.
      if (data[i + 3] < 128 || max < 40 || range / max < 0.2) {
         continue;
      }

      const sector = max === red ? (green - blue) / range : max === green ? 2 + (blue - red) / range : 4 + (red - green) / range;
      const hue = (sector * 60 + 360) % 360;
      const index = Math.floor(hue / 360 * HUES) % HUES;
      const group = groups[index] || (groups[index] = { weight: 0, hue: 0, saturation: 0 });

      group.weight += range;
      group.hue += hue * range;
      group.saturation += range / max * range;
   }

   const best = groups.reduce((a, b) => !a || b.weight > a.weight ? b : a, null);

   // A few colored pixels do not make a colored image.
   if (!best || best.weight < SIZE * SIZE * 5) {
      return null;
   }

   return { hue: Math.round(best.hue / best.weight), saturation: best.saturation / best.weight };
}

/**
 * Colors a media tile and its controls after the album art. Takes a CSS `url("...")` value.
 *
 * @type {angular.IDirectiveFactory}
 */
export default function () {
   return {
      restrict: 'A',
      link ($scope, $el, attrs) {
         const layer = $el[0];
         const tile = layer.parentNode;
         let current = null;

         const show = function (color) {
            if (!color) {
               layer.style.opacity = '0';
               tile.style.removeProperty('--ha-primary');
               return;
            }

            const saturation = Math.round(Math.min(0.75, Math.max(0.35, color.saturation)) * 100);
            const text = getComputedStyle(document.body).color.match(/\d+/g) || [];
            const isDark = +text[0] > 127;

            layer.style.backgroundColor = `hsl(${color.hue}, ${saturation}%, ${isDark ? 26 : 82}%)`;
            layer.style.opacity = '1';
            tile.style.setProperty('--ha-primary', `hsl(${color.hue}, ${saturation}%, ${isDark ? 76 : 38}%)`);
         };

         $scope.$watch(attrs.albumColor, function (image) {
            current = image;

            if (!image) {
               show(null);
               return;
            }

            const { origin, pathname, search } = new URL(image.replace(/^url\("|"\)$/g, ''), location.href);
            // The board may be opened at another address of the same server, which is then the only readable one.
            const urls = origin === location.origin ? [pathname + search] : [origin + pathname + search, pathname + search];

            const load = function (index) {
               const loader = new Image();

               loader.crossOrigin = 'anonymous';
               loader.onload = function () {
                  if (current === image) {
                     show(findColor(loader));
                  }
               };
               loader.onerror = function () {
                  if (current !== image) {
                     return;
                  }
                  if (index + 1 < urls.length) {
                     load(index + 1);
                  } else {
                     show(null);
                  }
               };
               loader.src = urls[index];
            };

            load(0);
         });

         $scope.$on('$destroy', () => tile.style.removeProperty('--ha-primary'));
      },
   };
}
