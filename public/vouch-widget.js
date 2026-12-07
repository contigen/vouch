/*!
 * Vouch reputation widget loader.
 *
 *   <div data-vouch-site="YOUR_SITE_KEY" data-vouch-callback="onVouch"></div>
 *   <script src="https://YOUR_VOUCH_HOST/vouch-widget.js" async></script>
 *
 * The page must be served from an origin registered for the site key. The widget posts a
 * signed result token to this page. Send the token to your own server and confirm it with
 * POST /api/widget/verify. Never trust the token in the browser alone.
 */
;(function () {
  'use strict'

  var script = document.currentScript
  if (!script || !script.src) return

  // The only origin whose messages are accepted: where this script was loaded from.
  var vouchOrigin
  try {
    vouchOrigin = new URL(script.src, location.href).origin
  } catch {
    return
  }

  var SITE_KEY = /^[A-Za-z0-9_-]{1,64}$/
  var MIN_HEIGHT = 160
  var MAX_HEIGHT = 900
  var MOUNTED = 'data-vouch-mounted'

  function mount(el) {
    if (!el || el.getAttribute(MOUNTED)) return null
    var site = el.getAttribute('data-vouch-site')
    if (!site || !SITE_KEY.test(site)) return null
    el.setAttribute(MOUNTED, '1')

    var src =
      vouchOrigin +
      '/widget/embed?site=' +
      encodeURIComponent(site) +
      '&origin=' +
      encodeURIComponent(location.origin)

    var frame = document.createElement('iframe')
    frame.src = src
    frame.title = 'Vouch wallet check'
    frame.setAttribute(
      'sandbox',
      'allow-scripts allow-same-origin allow-forms allow-popups',
    )
    frame.setAttribute('referrerpolicy', 'strict-origin')
    frame.style.cssText =
      'width:100%;max-width:440px;border:0;height:' +
      MIN_HEIGHT +
      'px;color-scheme:normal'
    el.appendChild(frame)

    function onMessage(event) {
      // Strict checks: exact origin, the frame we created, and our own message shape.
      if (event.origin !== vouchOrigin) return
      if (event.source !== frame.contentWindow) return
      var data = event.data
      if (!data || typeof data !== 'object') return
      if (data.source !== 'vouch-widget' || data.site !== site) return

      if (data.type === 'height') {
        if (typeof data.height !== 'number' || !isFinite(data.height)) return
        frame.style.height =
          Math.min(Math.max(Math.ceil(data.height), MIN_HEIGHT), MAX_HEIGHT) +
          'px'
        return
      }
      if (
        data.type !== 'result' &&
        data.type !== 'unavailable' &&
        data.type !== 'error'
      )
        return

      var detail = { type: data.type, site: site }
      if (data.type === 'result') {
        if (typeof data.token !== 'string' || data.token.length > 2048) return
        detail.token = data.token
        detail.result = data.result
      }
      el.dispatchEvent(
        new CustomEvent('vouch:result', { detail: detail, bubbles: true }),
      )

      var name = el.getAttribute('data-vouch-callback')
      if (name && /^[A-Za-z_$][\w$]*(\.[A-Za-z_$][\w$]*)*$/.test(name)) {
        var fn = name.split('.').reduce(function (o, k) {
          return o && o[k]
        }, window)
        if (typeof fn === 'function') fn(detail)
      }
    }
    window.addEventListener('message', onMessage)

    return function destroy() {
      window.removeEventListener('message', onMessage)
      if (frame.parentNode) frame.parentNode.removeChild(frame)
      el.removeAttribute(MOUNTED)
    }
  }

  function mountAll() {
    var nodes = document.querySelectorAll('[data-vouch-site]')
    for (var i = 0; i < nodes.length; i++) mount(nodes[i])
  }

  window.Vouch = window.Vouch || {}
  window.Vouch.mount = mount

  if (document.readyState === 'loading')
    document.addEventListener('DOMContentLoaded', mountAll)
  else mountAll()
})()
