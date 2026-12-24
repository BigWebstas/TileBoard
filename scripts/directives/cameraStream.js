import hlsUrl from 'virtual:hls-url';
import { toAbsoluteServerURL } from '../globals/utils';

/** @type {Promise<any> | null} */
let hlsPromise = null;

// hls.js is almost half of the app's code, so it is only loaded once a stream is shown.
// Resolves to null when it can't be loaded; the browser's own HLS support is used then.
function loadHls () {
   if (!hlsPromise) {
      hlsPromise = new Promise(resolve => {
         const script = document.createElement('script');
         script.src = hlsUrl;
         // @ts-ignore
         script.onload = () => resolve(window.Hls);
         script.onerror = () => {
            script.remove();
            hlsPromise = null;
            resolve(null);
         };
         document.head.appendChild(script);
      });
   }

   return hlsPromise;
}

/**
 * @ngInject
 *
 * @type {angular.IDirectiveFactory}
 */
export default function (Api, $timeout) {
   return {
      restrict: 'AE',
      replace: true,
      scope: {
         item: '=item',
         entity: '=entity',
         frozen: '=frozen',
      },
      link: function ($scope, $el, attrs) {
         // Time after which the stream will be stopped entirely (media element will be detached)
         // after the playback was paused due to frozen=true.
         const SUSPEND_TIMEOUT_MS = 5000;
         let suspendPromise = null;
         /** @type {HTMLMediaElement | null} */
         let current = null;
         /** @type {any} */
         let hls = null;
         let destroyed = false;
         let requestId = 0;

         $scope.$watch('frozen', frozen => {
            if (frozen) {
               onFreezed();
            } else {
               onUnfreezed();
            }
         });

         function onFreezed () {
            if (current && !current.paused) {
               current.pause();
               suspendPromise = $timeout(() => {
                  if (hls) {
                     hls.destroy();
                     hls = null;
                     current.remove();
                     current = null;
                  }
               }, SUSPEND_TIMEOUT_MS);
            }
         }

         function onUnfreezed () {
            $timeout.cancel(suspendPromise);
            if (hls) {
               Promise.resolve(current.play()).catch(() => {});
            } else {
               requestStream();
            }
         }

         const appendVideo = function (url, Hls) {
            const el = document.createElement('video');
            el.style.objectFit = $scope.item.objFit || 'fill';
            el.style.width = '100%';
            el.style.height = '100%';
            el.muted = true;

            if (Hls && Hls.isSupported()) {
               const len = $scope.item.bufferLength || 5;

               const config = {
                  maxBufferLength: len,
                  maxMaxBufferLength: len,
               };

               if (hls) {
                  hls.destroy();
               }
               hls = new Hls(config);
               hls.on(Hls.Events.MEDIA_ATTACHED, function () {
                  hls.loadSource(url);
               });
               hls.on(Hls.Events.MANIFEST_PARSED, function () {
                  Promise.resolve(el.play()).catch(() => {});
               });
               hls.attachMedia(el);
            } else {
               el.src = url;
               el.setAttribute('playsinline', 'playsinline');
               el.addEventListener('loadedmetadata', function () {
                  Promise.resolve(el.play()).catch(() => {});
               });
            }

            if (current) {
               $el[0].removeChild(current);
            }
            $el[0].appendChild(el);

            current = el;
         };

         const requestStream = function () {
            if ($scope.entity.state === 'off' || $scope.frozen) {
               return;
            }

            const id = ++requestId;

            Api.send(
               {
                  type: 'camera/stream',
                  entity_id: $scope.entity.entity_id,
               },
               function (res) {
                  if (!res.result) {
                     return;
                  }
                  loadHls().then(Hls => {
                     // Skip if the tile is gone, paused or has requested a newer stream meanwhile.
                     if (destroyed || $scope.frozen || id !== requestId) {
                        return;
                     }
                     appendVideo(toAbsoluteServerURL(res.result.url), Hls);
                  });
               },
            );
         };

         $scope.$watch('entity', requestStream);

         $scope.$on('$destroy', function () {
            destroyed = true;
            $timeout.cancel(suspendPromise);
            if (hls) {
               hls.destroy();
            }
         });
      },
   };
}
