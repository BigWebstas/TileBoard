import angular from 'angular';
import { App } from '../app';
import { TOKEN_CACHE_KEY } from '../globals/constants';
import { toAbsoluteServerURL, normalizeUrlSlashes } from '../globals/utils';
import Noty from '../models/noty';
import connectionLog from './connectionLog';

App.provider('Api', function () {
   let wsUrl;
   let authToken;

   this.setInitOptions = function (options) {
      wsUrl = normalizeUrlSlashes(options.wsUrl);
      authToken = options.authToken;
   };

   this.$get = ['$http', '$location', '$q', function ($http, $location, $q) {
      const STATUS_LOADING = 1;
      const STATUS_OPENED = 2;
      const STATUS_READY = 3;
      const STATUS_ERROR = 4;
      const STATUS_CLOSED = 5;

      const CONNECTION_LOST = {
         type: 'result',
         success: false,
         error: { code: 'connection_lost', message: 'Connection lost' },
      };

      const MIN_RECONNECT_DELAY = 1000;
      const MAX_RECONNECT_DELAY = 30000;
      // For opening the connection and logging in together.
      const CONNECT_TIMEOUT = 15000;

      let reconnectTimeout = null;
      let connectTimeout = null;
      let reconnectDelay = MIN_RECONNECT_DELAY;

      function $Api (url, token) {
         this._id = 1;

         this._url = url;

         this._listeners = {
            error: [],
            message: [],
            ready: [],
            unready: [],
         };

         this._callbacks = {};
         this._quietRequests = {};
         this._firstReady = $q.defer();
         this.lastMessageAt = 0;

         if (token) {
            this._configToken = token;
         }

         this._init();

         window.onbeforeunload = event => {
            if (this.socket && this.socket.readyState < WebSocket.CLOSING) {
               this.socket.close();
            }
         };
      }

      $Api.prototype._init = function () {
         const self = this;

         if (!self._url) {
            console.info('Skipping API service initialization since no API URL was provided.');
            this._firstReady.resolve();
            return;
         }

         this._getToken().then(function (token) {
            if (token) {
               self._token = token.access_token;
               self._connect.call(self);

               if (token.expires_in) {
                  setTimeout(
                     self._refreshToken.bind(self),
                     token.expires_in * 900);
               }
            } else {
               Noty.addObject({
                  type: Noty.ERROR,
                  title: 'ACCESS TOKEN',
                  message: 'Error while receiving access token',
                  lifetime: 10,
               });
               // Home Assistant may just be restarting.
               setTimeout(self._init.bind(self), MAX_RECONNECT_DELAY);
            }
         });
      };

      $Api.prototype.on = function (key, callback) {
         const self = this;

         if (this._listeners[key].indexOf(callback) !== -1) {
            return function () {};
         }

         this._listeners[key].push(callback);

         return function () {
            self._listeners[key] = self._listeners[key].filter(function (a) {
               return a !== callback;
            });
         };
      };

      $Api.prototype.onError = function (callback) {
         return this.on('error', callback);
      };
      $Api.prototype.onMessage = function (callback) {
         return this.on('message', callback);
      };
      $Api.prototype.onReady = function (callback) {
         if (this.status === STATUS_READY) {
            try {
               callback({ status: STATUS_READY });
            } catch (e) {
               // Ignore
            }
         }

         return this.on('ready', callback);
      };
      $Api.prototype.onUnready = function (callback) {
         return this.on('unready', callback);
      };

      $Api.prototype.send = function (data, callback, id) {
         id = id !== false;

         if (!data.id && id) {
            data.id = this._id++;
         }

         const wsData = JSON.stringify(data);

         if (callback && data.id) {
            this._callbacks[data.id] = callback;
         }

         // Home Assistant closes the connection when it gets anything else before the login (sent without an id).
         if (!this.socket || this.socket.readyState !== WebSocket.OPEN || (id && !this.isReady())) {
            this._resolveCallback(data.id, CONNECTION_LOST);
            return;
         }

         return this.socket.send(wsData);
      };

      // For requests that may fail without bothering the user. Returns the id of the request.
      $Api.prototype.sendQuietly = function (data, callback) {
         data.id = this._id++;
         this._quietRequests[data.id] = true;
         this.send(data, res => {
            delete this._quietRequests[data.id];

            if (callback) {
               callback(res);
            }
         });

         return data.id;
      };

      $Api.prototype.isReady = function () {
         return this.status === STATUS_READY;
      };

      // Every request is answered once, so its callback is dropped when used.
      $Api.prototype._resolveCallback = function (id, data) {
         const callback = this._callbacks[id];

         if (callback) {
            delete this._callbacks[id];
            setTimeout(function () {
               callback(data);
            }, 0);
         }
      };

      // Requests sent over a lost connection never get a reply, so fail them.
      $Api.prototype._failPendingCallbacks = function () {
         Object.keys(this._callbacks).forEach(id => this._resolveCallback(id, CONNECTION_LOST));
      };

      $Api.prototype.callService = function (domain, service, data, callback) {
         const apiData = {
            type: 'call_service',
            domain: domain,
            service: service,
            service_data: data,
         };

         this.send(apiData, function (res) {
            if (callback) {
               callback(res);
            }
         });
      };

      $Api.prototype.rest = function (requestStub) {
         const request = angular.copy(requestStub);
         request.url = toAbsoluteServerURL(request.url, window.REST_URL_OVERRIDE);
         request.headers = request.headers || {};

         // The board can be on screen before there is a connection and a token.
         return this._firstReady.promise
            .then(() => {
               request.headers.Authorization = 'Bearer ' + this._token;
               return $http(request);
            })
            .then(function (response) {
               return response.data;
            })
            .catch(function (response) {
               switch (response.status) {
                  case 401:
                     redirectOAuth();
                     return;
                  default:
                     window.Noty.add(window.Noty.ERROR, 'Error in REST api', 'Code ' + response.status + ' retrieved for ' + request.url + '.');
                     return null;
               }
            });
      };

      $Api.prototype.getHistory = function (startDate, filterEntityId, endDate, statesOnly) {
         const request = {
            type: 'GET',
            url: '/api/history/period',
         };
         if (startDate) {
            request.url += '/' + startDate;
         }
         if (endDate) {
            request.url += '?end_time=' + endDate;
         } else {
            request.url += '?end_time=' + new Date(Date.now()).toISOString();
         }
         if (filterEntityId) {
            const entityIds = filterEntityId instanceof Array ? filterEntityId.join(',') : filterEntityId;
            request.url += '&filter_entity_id=' + entityIds;
         }
         if (statesOnly) {
            request.url += '&minimal_response&no_attributes';
         }
         return this.rest(request);
      };

      $Api.prototype.subscribeEvents = function (events, callback) {
         const self = this;
         if (events && typeof events === 'object') {
            events.forEach(function (event) {
               self.subscribeEvent(event, callback);
            });
         } else {
            this.subscribeEvent(events, callback);
         }
      };

      $Api.prototype.subscribeEvent = function (event, callback) {
         const data = { type: 'subscribe_events' };

         if (event) {
            data.event_type = event;
         }

         this.send(data, callback);
      };

      // Returns the subscription id; forecast updates arrive as 'event' messages carrying it.
      $Api.prototype.subscribeForecast = function (entityId, forecastType) {
         const id = this._id++;

         this.send({
            id: id,
            type: 'weather/subscribe_forecast',
            entity_id: entityId,
            forecast_type: forecastType,
         });

         return id;
      };

      $Api.prototype.getStates = function (callback) {
         return this.send({ type: 'get_states' }, callback);
      };

      $Api.prototype.getPanels = function (callback) {
         return this.send({ type: 'get_panels' }, callback);
      };

      $Api.prototype.getConfig = function (callback) {
         return this.send({ type: 'get_config' }, callback);
      };

      $Api.prototype.getServices = function (callback) {
         return this.send({ type: 'get_services' }, callback);
      };

      $Api.prototype.getUser = function (callback) {
         return this.send({ type: 'auth/current_user' }, callback);
      };

      $Api.prototype.sendPing = function (callback) {
         return this.send({ type: 'ping' }, callback);
      };

      $Api.prototype._connect = function () {
         const self = this;

         if (this.socket && this.socket.readyState < WebSocket.CLOSING) {
            return;
         } // opened or connecting

         this._failPendingCallbacks();
         connectionLog.attempt();

         this.status = STATUS_LOADING;
         const socket = this.socket = new WebSocket(this._url);

         clearTimeout(connectTimeout);
         connectTimeout = setTimeout(function () {
            if (socket === self.socket && !self.isReady()) {
               self._abandonSocket();
               self._retryLater('No answer while connecting');
            }
         }, CONNECT_TIMEOUT);

         // A replaced socket can still fire events (e.g. a late 'close'); those must be ignored.
         socket.addEventListener('open', function (e) {
            if (socket !== self.socket) {
               return;
            }

            self._setStatus(STATUS_OPENED);
         });

         socket.addEventListener('close', function (e) {
            if (socket !== self.socket) {
               return;
            }

            const wasReady = self._wasReady;

            self._abandonSocket();
            self._retryLater((wasReady ? 'Connection closed' : 'Could not connect') + ' (code ' + e.code + ')');
         });

         // Always followed by 'close', which schedules the reconnect.
         socket.addEventListener('error', function (e) {
            if (socket !== self.socket) {
               return;
            }

            self._setStatus(STATUS_ERROR);
            self._sendError.call(self, 'System error', e);
         });

         socket.addEventListener('message', function (e) {
            if (socket !== self.socket) {
               return;
            }

            self.lastMessageAt = Date.now();

            const data = JSON.parse(e.data);

            self._handleMessage.call(self, data);
         });
      };

      // Closing a dead connection can take long, so don't wait for that: its events are ignored from here on.
      $Api.prototype._abandonSocket = function () {
         const socket = this.socket;

         this.socket = null;
         this._wasReady = false;
         clearTimeout(connectTimeout);
         this._setStatus(STATUS_CLOSED);
         this._failPendingCallbacks();

         if (socket && socket.readyState < WebSocket.CLOSING) {
            socket.close();
         }
      };

      $Api.prototype._retryLater = function (reason) {
         connectionLog.lost(reason);
         this._reconnect(reconnectDelay);
         reconnectDelay = Math.min(reconnectDelay * 2, MAX_RECONNECT_DELAY);
      };

      $Api.prototype.forceReconnect = function (reason) {
         if (!this._token) {
            return; // still waiting for the first token
         }

         reconnectDelay = MIN_RECONNECT_DELAY;
         connectionLog.lost(reason || 'Reconnect requested');
         this._abandonSocket();
         this._reconnect();
      };

      $Api.prototype._reconnect = function (delayBeforeConnect) {
         delayBeforeConnect = delayBeforeConnect || 0;

         this._fire('unready', { status: this.status });

         if (reconnectTimeout) {
            clearTimeout(reconnectTimeout);
         }

         reconnectTimeout = setTimeout(this._connect.bind(this), delayBeforeConnect);
      };

      $Api.prototype._fire = function (key, data) {
         this._listeners[key].forEach(function (cb) {
            setTimeout(function () {
               cb(data);
            }, 0);
         });
      };

      $Api.prototype._handleMessage = function (data) {
         if (data.type === 'auth_required') {
            return this._authenticate();
         }
         if (data.type === 'auth_invalid') {
            return this._authInvalid(data.message);
         }
         if (data.type === 'auth_ok') {
            return this._ready();
         }

         if ((data.type === 'result' || data.type === 'pong') && data.id) {
            this._resolveCallback(data.id, data);
         }

         if (data.error && this._quietRequests[data.id]) {
            return;
         }

         if (data.error) {
            return this._sendError(data.error.message, data);
         }

         this._fire('message', data);
      };

      $Api.prototype._authInvalid = function (message) {
         this._setStatus(STATUS_ERROR);
         this._sendError(message);
         this._refreshToken();
      };

      $Api.prototype._sendError = function (message, data) {
         const msg = { message: message };

         if (data) {
            msg.data = data;
         }

         this._fire('error', msg);
      };

      $Api.prototype._authenticate = function () {
         const data = {
            type: 'auth',
            access_token: this._token,
         };

         this.send(data, null, false);
      };

      $Api.prototype._ready = function () {
         reconnectDelay = MIN_RECONNECT_DELAY;
         clearTimeout(connectTimeout);
         this._wasReady = true;
         this._setStatus(STATUS_READY);
         this.lastOutage = connectionLog.connected();
         this._firstReady.resolve();
         this._fire('ready', { status: STATUS_READY });
      };

      $Api.prototype._setStatus = function (status) {
         this.status = status;
      };

      $Api.prototype._tokenRequest = function (data) {
         const request = {
            method: 'POST',
            url: toAbsoluteServerURL('/auth/token'),
            headers: {
               'Content-Type': 'application/x-www-form-urlencoded',
            },
            data: data + '&client_id=' + getOAuthClientId(),
         };

         return $http(request)
            .then(function (response) {
               return response.data;
            })
            .catch(function (response) {
               if (response.status >= 400 && response.status <= 499) {  // authentication error
                  redirectOAuth();
               } else {
                  return null;
               }
            });
      };

      $Api.prototype._refreshToken = function () {
         const self = this;

         this._getFreshToken().then(function (token) {
            if (token) {
               self._token = token.access_token;

               if (token.expires_in) {
                  setTimeout(
                     self._refreshToken.bind(self),
                     token.expires_in * 900);
               }
            }
         });
      };

      $Api.prototype._getFreshToken = function () {
         const token = readToken();

         // A token from the config cannot be refreshed.
         if (!token) {
            return $q.resolve(null);
         }

         const data = 'grant_type=refresh_token&refresh_token=' + token.refresh_token;

         return this._tokenRequest(data).then(function (data) {
            if (!data) {
               return null;
            }

            data.refresh_token = token.refresh_token;

            saveToken(data);

            return data;
         });
      };

      $Api.prototype._getTokenByCode = function (code) {
         const data = 'grant_type=authorization_code&code=' + code;

         return this._tokenRequest(data).then(function (data) {
            if (!data) {
               return null;
            }

            saveToken(data);

            return data;
         });
      };

      $Api.prototype._getToken = function () {
         if (this._configToken) {
            return $q.resolve({ access_token: this._configToken });
         }

         const token = readToken();

         if (token) {
            return this._getFreshToken();
         }

         const params = $location.search();

         if (params.oauth && params.code) {
            const code = params.code;

            // Remove oauth params to clean up the URL.
            $location.search('oauth', null).search('code', null);

            return this._getTokenByCode(code);
         }

         redirectOAuth();
         return $q.resolve(null);
      };

      function saveToken (token) {
         localStorage.setItem(TOKEN_CACHE_KEY, JSON.stringify(token));
      }

      function readToken () {
         const token = localStorage.getItem(TOKEN_CACHE_KEY);

         return token ? JSON.parse(token) : null;
      }

      function removeToken () {
         localStorage.removeItem(TOKEN_CACHE_KEY);
      }

      function getOAuthClientId () {
         return encodeURIComponent(window.location.origin);
      }

      function getOAuthRedirectUrl () {
         let url = window.location.origin + window.location.pathname;

         if (window.location.search) {
            url += window.location.search + '&oauth=1';
         } else {
            url += '?oauth=1';
         }

         return encodeURIComponent(url);
      }

      function redirectOAuth () {
         removeToken();

         window.location.href = toAbsoluteServerURL(
            '/auth/authorize?client_id=' + getOAuthClientId()
            + '&redirect_uri=' + getOAuthRedirectUrl(),
         );
      }

      return new $Api(wsUrl, authToken);
   }];
});
