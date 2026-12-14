/* FamilyHub Call & Mobile Push Notification Service Worker Handler */
/* Loaded via Workbox importScripts in production and fallback registration in dev */

self.addEventListener('push', function (event) {
  if (!event.data) return;

  let payload = {};
  try {
    payload = event.data.json();
  } catch (e) {
    payload = { title: 'FamilyHub', body: event.data.text() };
  }

  const data = payload.data || payload;
  const isIncomingCall = Boolean(data.callId || data.type === 'incoming_call');
  const title =
    payload.notification?.title ||
    payload.title ||
    (isIncomingCall ? `${data.callerName || 'Family Member'} is calling` : 'FamilyHub');
  const body =
    payload.notification?.body ||
    payload.body ||
    (isIncomingCall
      ? `${data.isGroup ? 'Group ' : ''}${data.callType === 'video' ? 'Video' : 'Voice'} Call on FamilyHub`
      : 'New family update');

  const tag = data.callId ? `call_${data.callId}` : payload.tag || 'familyhub-push';
  const icon = data.callerAvatar || payload.icon || '/pwa-192x192.png';

  const options = {
    body,
    icon,
    badge: '/pwa-192x192.png',
    tag,
    renotify: isIncomingCall,
    requireInteraction: isIncomingCall,
    vibrate: isIncomingCall ? [240, 120, 240, 120, 240] : [140, 80, 140],
    data: {
      ...data,
      url: data.callId ? `/?incomingCall=${encodeURIComponent(data.callId)}` : data.url || '/',
    },
    actions: isIncomingCall
      ? [
          { action: 'accept', title: 'Answer' },
          { action: 'decline', title: 'Decline' },
        ]
      : undefined,
  };

  event.waitUntil(self.registration.showNotification(title, options));
});

self.addEventListener('message', function (event) {
  const msg = event.data;
  if (!msg || typeof msg !== 'object') return;

  if (msg.type === 'SHOW_CALL_NOTIFICATION' && msg.payload) {
    const p = msg.payload;
    const tag = `call_${p.callId}`;
    event.waitUntil(
      self.registration.showNotification(p.title || 'Incoming Call', {
        body: p.body || 'Tap to answer on FamilyHub',
        icon: p.icon || '/pwa-192x192.png',
        badge: '/pwa-192x192.png',
        tag,
        renotify: true,
        requireInteraction: true,
        vibrate: [240, 120, 240, 120, 240],
        data: {
          callId: p.callId,
          url: `/?incomingCall=${encodeURIComponent(p.callId)}`,
        },
        actions: [
          { action: 'accept', title: 'Answer' },
          { action: 'decline', title: 'Decline' },
        ],
      })
    );
  } else if (msg.type === 'CLOSE_CALL_NOTIFICATION' && msg.callId) {
    const targetTag = `call_${msg.callId}`;
    event.waitUntil(
      self.registration.getNotifications({ tag: targetTag }).then(function (list) {
        list.forEach(function (n) {
          n.close();
        });
      })
    );
  }
});

self.addEventListener('notificationclick', function (event) {
  const notification = event.notification;
  const data = notification?.data || {};
  const action = event.action || 'open';
  const callId = data.callId;
  notification.close();

  const targetUrl = callId
    ? `/?incomingCall=${encodeURIComponent(callId)}&callAction=${encodeURIComponent(action)}`
    : data.url || '/';

  event.waitUntil(
    self.clients
      .matchAll({ type: 'window', includeUncontrolled: true })
      .then(function (clientList) {
        for (let i = 0; i < clientList.length; i++) {
          const client = clientList[i];
          if ('focus' in client) {
            return Promise.resolve(client.focus()).then(function (focusedClient) {
              const target = focusedClient || client;
              if (callId && target && typeof target.postMessage === 'function') {
                target.postMessage({
                  type: 'CALL_NOTIFICATION_ACTION',
                  callId,
                  action,
                });
              }
              return target;
            });
          }
        }
        if (self.clients.openWindow) {
          return self.clients.openWindow(targetUrl);
        }
      })
      .catch(function () {
        if (self.clients.openWindow) {
          return self.clients.openWindow(targetUrl);
        }
      })
  );
});
