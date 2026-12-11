(function () {
  'use strict';

  var STORAGE_KEY = 'stitchlabai-analytics-choice-v1';
  var GA_ID = 'G-DMD9RYKV00';
  var CLARITY_ID = 'zguda9ffwj';
  var choice = null;
  var analyticsLoaded = false;
  var banner = null;

  try {
    choice = window.localStorage.getItem(STORAGE_KEY);
  } catch (error) {
    choice = null;
  }

  window.__stitchlabAnalyticsAllowed = choice === 'accepted';

  function injectStyle() {
    if (document.getElementById('stitchlab-consent-style')) return;
    var style = document.createElement('style');
    style.id = 'stitchlab-consent-style';
    style.textContent = [
      '#stitchlab-consent-banner{position:fixed;z-index:10000;left:50%;bottom:18px;transform:translateX(-50%);width:min(760px,calc(100vw - 28px));padding:20px 22px;border:1px solid rgba(34,44,62,.12);border-radius:18px;background:#e8edf4;color:#222c3e;box-shadow:0 16px 48px rgba(24,39,63,.22);font:14px/1.55 Poppins,system-ui,sans-serif}',
      '#stitchlab-consent-banner[hidden]{display:none!important}',
      '#stitchlab-consent-banner .sc-title{font-size:16px;font-weight:700;margin:0 0 5px;color:#222c3e}',
      '#stitchlab-consent-banner .sc-copy{margin:0;color:#596780;max-width:64ch}',
      '#stitchlab-consent-banner .sc-actions{display:flex;gap:10px;flex-wrap:wrap;margin-top:15px}',
      '#stitchlab-consent-banner button,.stitchlab-cookie-settings{appearance:none;border:1px solid #c8d1df;border-radius:10px;padding:10px 15px;font:600 13px Poppins,system-ui,sans-serif;cursor:pointer;background:#e8edf4;color:#222c3e}',
      '#stitchlab-consent-banner button:focus-visible,.stitchlab-cookie-settings:focus-visible{outline:3px solid #2f6fe0;outline-offset:3px}',
      '#stitchlab-consent-banner .sc-accept{background:linear-gradient(100deg,#2f6fe0,#7b5cf0);color:#fff;border-color:transparent}',
      '.site-settings-link{margin-top:8px}',
      '@media(max-width:520px){#stitchlab-consent-banner{bottom:8px;padding:16px;border-radius:14px}#stitchlab-consent-banner .sc-actions{display:grid;grid-template-columns:1fr 1fr}#stitchlab-consent-banner .sc-actions button{width:100%}}'
    ].join('');
    document.head.appendChild(style);
  }

  function getAnalyticsPageContext() {
    var pageUrl = new URL(window.location.href);
    var authKeys = [
      'code', 'state', 'access_token', 'refresh_token',
      'id_token', 'oauth_token', 'authorization_code', 'token'
    ];
    var authCallback = false;
    var keysToRemove = [];

    pageUrl.searchParams.forEach(function (value, key) {
      if (authKeys.indexOf(key.toLowerCase()) !== -1) {
        authCallback = true;
        keysToRemove.push(key);
      }
    });

    for (var i = 0; i < keysToRemove.length; i++) {
      pageUrl.searchParams.delete(keysToRemove[i]);
    }

    if (authCallback) {
      pageUrl.searchParams.delete('accounts-server');
      pageUrl.searchParams.delete('location');
    }

    return {
      pageLocation: pageUrl.toString(),
      isOAuthCallback: authCallback
    };
  }

  function queueGtag() {
    window.dataLayer = window.dataLayer || [];
    window.gtag = window.gtag || function () {
      window.dataLayer.push(arguments);
    };
  }

  function loadGoogleAnalytics() {
    if (window.__stitchlabGaLoaded) return;
    window.__stitchlabGaLoaded = true;
    queueGtag();
    window.gtag('consent', 'default', {
      analytics_storage: 'denied',
      ad_storage: 'denied',
      ad_user_data: 'denied',
      ad_personalization: 'denied'
    });
    window.gtag('consent', 'update', {
      analytics_storage: 'granted',
      ad_storage: 'denied',
      ad_user_data: 'denied',
      ad_personalization: 'denied'
    });
    window.gtag('js', new Date());
    window.gtag('config', GA_ID, { page_location: getAnalyticsPageContext().pageLocation });
    var script = document.createElement('script');
    script.async = true;
    script.src = 'https://www.googletagmanager.com/gtag/js?id=' + encodeURIComponent(GA_ID);
    script.onerror = function () {
      window.__stitchlabGaLoaded = false;
    };
    document.head.appendChild(script);
  }

  function loadClarity() {
    // OAuth callback URLs carry one-time credentials; do not send them to Clarity.
    if (getAnalyticsPageContext().isOAuthCallback) return;
    if (window.__stitchlabClarityLoaded) {
      if (typeof window.clarity === 'function') {
        window.clarity('consentv2', {
          ad_Storage: 'denied',
          analytics_Storage: 'granted'
        });
      }
      return;
    }
    window.__stitchlabClarityLoaded = true;
    window.clarity = window.clarity || function () {
      (window.clarity.q = window.clarity.q || []).push(arguments);
    };
    window.clarity('consentv2', {
      ad_Storage: 'denied',
      analytics_Storage: 'granted'
    });
    var script = document.createElement('script');
    script.async = true;
    script.src = 'https://www.clarity.ms/tag/' + encodeURIComponent(CLARITY_ID);
    script.onerror = function () {
      window.__stitchlabClarityLoaded = false;
    };
    document.head.appendChild(script);
  }

  function enableAnalytics() {
    window.__stitchlabAnalyticsAllowed = true;
    loadGoogleAnalytics();
    loadClarity();
  }

  function disableAnalytics() {
    window.__stitchlabAnalyticsAllowed = false;
    if (typeof window.gtag === 'function') {
      window.gtag('consent', 'update', {
        analytics_storage: 'denied',
        ad_storage: 'denied',
        ad_user_data: 'denied',
        ad_personalization: 'denied'
      });
    }
    if (typeof window.clarity === 'function') {
      window.clarity('consentv2', {
        ad_Storage: 'denied',
        analytics_Storage: 'denied'
      });
    }
  }

  function saveChoice(nextChoice) {
    var previousChoice = choice;
    choice = nextChoice;
    try {
      window.localStorage.setItem(STORAGE_KEY, nextChoice);
    } catch (error) {
      // Keep the choice in memory for this page if local storage is unavailable.
    }
    if (nextChoice === 'accepted') {
      enableAnalytics();
    } else {
      disableAnalytics();
    }
    if (banner) banner.hidden = true;

    // A page reload ensures previously accepted analytics scripts are not
    // kept active after the visitor withdraws consent.
    if (previousChoice === 'accepted' && nextChoice === 'rejected') {
      window.setTimeout(function () {
        window.location.reload();
      }, 80);
    }
  }

  function showBanner() {
    if (!banner) return;
    banner.hidden = false;
    // This is a non-modal notice; do not steal focus on page load.
  }

  function buildBanner() {
    if (banner) return banner;
    injectStyle();
    banner = document.createElement('section');
    banner.id = 'stitchlab-consent-banner';
    banner.setAttribute('role', 'region');
    banner.setAttribute('aria-labelledby', 'stitchlab-consent-title');
    banner.setAttribute('aria-describedby', 'stitchlab-consent-copy');
    banner.hidden = true;
    banner.innerHTML =
      '<p class="sc-title" id="stitchlab-consent-title">Your privacy choices</p>' +
      '<p class="sc-copy" id="stitchlab-consent-copy">StitchLab AI can use Google Analytics and Microsoft Clarity to understand how the site is used. These optional analytics tools load only when you accept. You can reject them and still use the site.</p>' +
      '<div class="sc-actions">' +
      '<button type="button" data-consent-accept class="sc-accept">Accept analytics</button>' +
      '<button type="button" data-consent-reject>Reject optional analytics</button>' +
      '</div>';
    banner.querySelector('[data-consent-accept]').addEventListener('click', function () {
      saveChoice('accepted');
    });
    banner.querySelector('[data-consent-reject]').addEventListener('click', function () {
      saveChoice('rejected');
    });
    document.body.appendChild(banner);
    return banner;
  }

  function bindSettings() {
    var controls = document.querySelectorAll('[data-cookie-settings]');
    for (var i = 0; i < controls.length; i++) {
      controls[i].addEventListener('click', function (event) {
        event.preventDefault();
        showBanner();
      });
    }

    if (!document.querySelector('[data-cookie-settings]')) {
      var footer = document.createElement('footer');
      footer.className = 'site-settings-link';
      var button = document.createElement('button');
      button.type = 'button';
      button.className = 'stitchlab-cookie-settings';
      button.setAttribute('data-cookie-settings', '');
      button.textContent = 'Cookie settings';
      footer.appendChild(button);
      document.body.appendChild(footer);
      button.addEventListener('click', function () {
        showBanner();
      });
    }
  }

  function init() {
    buildBanner();
    bindSettings();
    if (choice === 'accepted') {
      enableAnalytics();
    } else if (choice !== 'rejected') {
      showBanner();
    }
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})();