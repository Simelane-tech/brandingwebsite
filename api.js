// ============================================
// BENTOKS INVESTMENTS - API Helper (v2 Fixed)
// ============================================
(function () {
  // Determine the correct API base URL for wherever this site is hosted.
  // Previously this guessed `http://${host}:3000/api` for any unrecognized
  // host/port — which breaks completely once deployed anywhere but the
  // original localhost:3000 setup (wrong protocol, nothing listening on
  // :3000, and mixed-content blocking on an https site). Fixed to:
  //   1. Use an explicit override from config.js if one is set (for split
  //      hosting, e.g. static frontend on Vercel + API on Render/Railway).
  //   2. Otherwise default to a same-origin relative path ("/api"), which
  //      works automatically on any domain/protocol/port as long as the
  //      Express server (which also serves these static files) is what's
  //      handling the request — no hardcoded host or port needed.
  function getApiBaseUrl() {
    const override = (typeof window !== 'undefined' && window.BENTOKS_API_BASE_URL) ? String(window.BENTOKS_API_BASE_URL).trim() : '';
    if (override) return override.replace(/\/+$/, '') + '/api';
    if (window.location.protocol === 'file:') return 'http://localhost:3000/api';
    return '/api';
  }
  const API_BASE_URL = getApiBaseUrl();
  const TURNSTILE_SITE_KEY = typeof window.BENTOKS_TURNSTILE_SITE_KEY === 'string'
    ? window.BENTOKS_TURNSTILE_SITE_KEY.trim()
    : '';
  let turnstileScriptPromise;
  let initialTurnstileWidgets = 0;
  let initialTurnstileWidgetsReady = 0;

  function markInitialTurnstileReady(container) {
    if (container.dataset.turnstileInitialReady) return;
    container.dataset.turnstileInitialReady = 'true';
    initialTurnstileWidgetsReady++;
    if (initialTurnstileWidgetsReady === initialTurnstileWidgets) {
      window.dispatchEvent(new Event('bentoks:turnstile-ready'));
    }
  }

  function loadTurnstile() {
    if (turnstileScriptPromise) return turnstileScriptPromise;
    turnstileScriptPromise = new Promise((resolve, reject) => {
      let script = document.querySelector('script[data-bentoks-turnstile]');
      const onLoad = () => window.turnstile
        ? resolve(window.turnstile)
        : reject(new Error('Turnstile failed to initialize.'));
      const onError = () => reject(new Error('Turnstile could not be loaded.'));
      if (!script) {
        script = document.createElement('script');
        script.src = 'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit';
        script.async = true;
        script.defer = true;
        script.dataset.bentoksTurnstile = 'true';
      }
      script.addEventListener('load', onLoad, { once: true });
      script.addEventListener('error', onError, { once: true });
      if (!script.isConnected) document.head.appendChild(script);
    });
    return turnstileScriptPromise;
  }

  function setupTurnstile(container, action, insertBeforeSelector) {
    if (!container || !TURNSTILE_SITE_KEY || container.dataset.turnstileStarted) return;
    container.dataset.turnstileStarted = 'true';
    initialTurnstileWidgets++;
    const widget = document.createElement('div');
    widget.setAttribute('aria-label', 'Security verification');
    const anchor = insertBeforeSelector
      ? container.querySelector(insertBeforeSelector)
      : container.querySelector('button[type="submit"]') || container.lastElementChild;
    if (anchor) container.insertBefore(widget, anchor);
    else container.appendChild(widget);

    loadTurnstile().then(turnstile => {
      container.dataset.turnstileWidgetId = turnstile.render(widget, {
        sitekey: TURNSTILE_SITE_KEY,
        action,
        execution: 'render',
        appearance: 'interaction-only',
        callback: token => {
          delete container.dataset.turnstileFailed;
          container.dataset.turnstileToken = token;
          markInitialTurnstileReady(container);
          const waiters = container._turnstileTokenWaiters || [];
          container._turnstileTokenWaiters = [];
          waiters.forEach(resolve => resolve(token));
        },
        'expired-callback': () => { delete container.dataset.turnstileToken; },
        'error-callback': () => {
          delete container.dataset.turnstileToken;
          container.dataset.turnstileFailed = 'true';
          markInitialTurnstileReady(container);
          const waiters = container._turnstileTokenWaiters || [];
          container._turnstileTokenWaiters = [];
          waiters.forEach(resolve => resolve(''));
          showToast('Security verification could not load. Please refresh and try again.', 'error');
        }
      });
    }).catch(() => {
      container.dataset.turnstileFailed = 'true';
      markInitialTurnstileReady(container);
      const waiters = container._turnstileTokenWaiters || [];
      container._turnstileTokenWaiters = [];
      waiters.forEach(resolve => resolve(''));
      showToast('Security verification could not load. Please refresh and try again.', 'error');
    });
  }

  async function getTurnstileToken(container) {
    if (!TURNSTILE_SITE_KEY) {
      showToast('Security verification is not configured yet. Please contact the site administrator.', 'error');
      return '';
    }
    if (!container || container.dataset.turnstileFailed) {
      showToast('Security verification could not load. Please refresh and try again.', 'error');
      return '';
    }
    if (container.dataset.turnstileToken) return container.dataset.turnstileToken;

    const token = await new Promise(resolve => {
      const waiters = container._turnstileTokenWaiters || (container._turnstileTokenWaiters = []);
      const timeout = setTimeout(() => {
        container._turnstileTokenWaiters = waiters.filter(waiter => waiter !== onToken);
        resolve('');
      }, 30000);
      const onToken = value => {
        clearTimeout(timeout);
        resolve(value);
      };
      waiters.push(onToken);
    });
    if (!token) showToast('Security check is taking too long. Please try again or refresh the page.', 'error');
    return token;
  }

  function resetTurnstile(container) {
    if (!container) return;
    delete container.dataset.turnstileToken;
    if (container.dataset.turnstileWidgetId && window.turnstile) {
      window.turnstile.reset(container.dataset.turnstileWidgetId);
    }
  }

  // =============================================
  // TOAST NOTIFICATIONS
  // =============================================
  function showToast(message, type) {
    type = type || 'success';
    let toast = document.getElementById('bentoks-toast');
    if (!toast) {
      toast = document.createElement('div');
      toast.id = 'bentoks-toast';
      document.body.appendChild(toast);
    }
    const colors = {
      success: 'linear-gradient(135deg,#003399,#0047AB)',
      error:   'linear-gradient(135deg,#CC0000,#B00020)',
      info:    'linear-gradient(135deg,#475569,#334155)',
      warn:    'linear-gradient(135deg,#D97706,#B45309)'
    };
    const icon = { success: '✅', error: '❌', info: 'ℹ️', warn: '⚠️' };
    toast.style.cssText = `
      position:fixed; top:95px; right:18px; z-index:999999;
      max-width:420px; min-width:280px;
      padding:18px 22px; border-radius:12px;
      color:white; font-family:'DM Sans',Arial,sans-serif;
      font-size:14px; font-weight:500; line-height:1.55;
      box-shadow:0 16px 48px rgba(0,0,0,.22);
      background:${colors[type]||colors.success};
      transform:translateX(450px); opacity:0;
      transition:all .4s cubic-bezier(.2,.9,.3,1.2);
      white-space:pre-wrap; word-wrap:break-word;`;
    const iconNode = document.createElement('div');
    iconNode.style.cssText = 'font-size:20px;line-height:1.2;flex-shrink:0;margin-top:1px;';
    iconNode.textContent = icon[type] || '';
    const messageNode = document.createElement('div');
    messageNode.style.flex = '1';
    messageNode.textContent = message;
    const content = document.createElement('div');
    content.style.cssText = 'display:flex;align-items:flex-start;gap:12px;';
    content.append(iconNode, messageNode);
    toast.replaceChildren(content);
    requestAnimationFrame(() => { toast.style.transform = 'translateX(0)'; toast.style.opacity = '1'; });
    clearTimeout(toast._hideTimer);
    toast._hideTimer = setTimeout(() => {
      toast.style.transform = 'translateX(450px)'; toast.style.opacity = '0';
    }, 9000);
  }

  // =============================================
  // BUTTON LOADING STATE
  // =============================================
  function setButtonLoading(button, loading, customLabel) {
    if (!button) return;
    if (loading) {
      if (!button.dataset.originalContent) button.dataset.originalContent = button.innerHTML;
      button.disabled = true;
      button.style.pointerEvents = 'none';
      button.style.opacity = '.72';
      const label = customLabel || 'Sending...';
      button.innerHTML = `<span style="display:inline-flex; align-items:center; gap:8px;">
        <span style="display:inline-block;width:14px;height:14px;border:2px solid rgba(255,255,255,.45);
          border-top-color:#fff;border-radius:50%;animation:bentoksSpin .8s linear infinite;"></span>${label}</span>
        <style>@keyframes bentoksSpin{to{transform:rotate(360deg)}}</style>`;
    } else {
      if (button.dataset.originalContent) {
        button.innerHTML = button.dataset.originalContent;
        delete button.dataset.originalContent;
      }
      button.disabled = false;
      button.style.pointerEvents = '';
      button.style.opacity = '';
    }
  }

  // =============================================
  // FETCH HELPER
  // =============================================
  async function callApi(endpoint, payload, formDescription) {
    let response, result;
    try {
      response = await fetch(`${API_BASE_URL}${endpoint}`, {
        method: 'POST',
        mode: 'cors',
        credentials: 'omit',
        headers: {
          'Accept': 'application/json',
          'Content-Type': 'application/json'
        },
        body: JSON.stringify(payload)
      });
    } catch (netErr) {
      // Network-level failure (CORS / server not running / no internet)
      const isOnline = typeof navigator !== 'undefined' && navigator.onLine;
      const help = !isOnline
        ? 'You are offline. Reconnect to the internet and try again.'
        : 'The website could not reach its email API. Please try again shortly or contact the website administrator.';
      showToast(`${help}\n\nIf the problem continues, call +268 7632 0436.`, 'error');
      return { ok: false };
    }
    try { result = await response.json(); }
    catch (parseErr) {
      showToast(`Server error (HTTP ${response.status}).\nThe server responded but didn't return valid data.\n\nIf this persists, call +268 7632 0436.`, 'error');
      return { ok: false };
    }
    if (response.ok && result && result.success) return { ok: true, data: result };
    // Server returned an error message
    showToast((result && result.message) ||
      `${formDescription} failed (HTTP ${response.status}). Please try again or call +268 7632 0436.`, 'error');
    return { ok: false, data: result };
  }

  // =============================================
  // CONTACT FORM SUBMIT
  // =============================================
  async function submitContactForm(e) {
    if (e && e.preventDefault) e.preventDefault();
    const form = (e && e.target) || document.getElementById('contact-form');
    if (!form) return;
    const btn = form.querySelector('button[type="submit"]') || form.querySelector('button');
    const name    = document.getElementById('contact-name')    ? document.getElementById('contact-name').value.trim()    : '';
    const email   = document.getElementById('contact-email')   ? document.getElementById('contact-email').value.trim()   : '';
    const phone   = document.getElementById('contact-phone')   ? document.getElementById('contact-phone').value.trim()   : '';
    const service = document.getElementById('contact-service') ? document.getElementById('contact-service').value       : '';
    const message = document.getElementById('contact-message') ? document.getElementById('contact-message').value.trim() : '';
    const website = form.querySelector('[name="website"]') ? form.querySelector('[name="website"]').value : '';
    if (!name || !email || !message) { showToast('Please fill in NAME, EMAIL, and MESSAGE first.', 'warn'); return; }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) { showToast('Please enter a valid EMAIL address.', 'warn'); return; }
    setButtonLoading(btn, true, 'Sending message...');
    const turnstileToken = await getTurnstileToken(form);
    if (!turnstileToken) { setButtonLoading(btn, false); return; }
    const r = await callApi('/contact', { name, email, phone, service, message, website, turnstileToken }, 'Contact form');
    setButtonLoading(btn, false);
    resetTurnstile(form);
    if (r.ok) {
      form.classList.add('hidden');
      const ok = document.getElementById('contact-success');
      if (ok) ok.classList.remove('hidden');
      showToast('✅ Message sent successfully!\n\nWe will reply to your email within 24 hours.', 'success');
    }
  }
  window.submitContactForm = submitContactForm;

  // =============================================
  // QUOTE FORM SUBMIT
  // =============================================
  async function submitQuoteForm() {
    const btn = document.querySelector('#quote-step-2 button[onclick="submitQuoteForm()"]') ||
                document.querySelector('#quote-step-2 button:last-child');
    const name     = document.getElementById('quote-name')     ? document.getElementById('quote-name').value.trim()     : '';
    const company  = document.getElementById('quote-company')  ? document.getElementById('quote-company').value.trim()  : '';
    const email    = document.getElementById('quote-email')    ? document.getElementById('quote-email').value.trim()    : '';
    const phone    = document.getElementById('quote-phone')    ? document.getElementById('quote-phone').value.trim()    : '';
    const service  = document.getElementById('quote-service')  ? document.getElementById('quote-service').value         : '';
    const quantity = document.getElementById('quote-quantity') ? document.getElementById('quote-quantity').value.trim() : '';
    const deadline = document.getElementById('quote-deadline') ? document.getElementById('quote-deadline').value.trim() : '';
    const budget   = document.getElementById('quote-budget')   ? document.getElementById('quote-budget').value.trim()   : '';
    const details  = document.getElementById('quote-details')  ? document.getElementById('quote-details').value.trim()  : '';
    const website  = document.getElementById('quote-website')  ? document.getElementById('quote-website').value : '';
    if (!name || !email || !phone || !service || !details) {
      showToast('Please fill in all REQUIRED fields:\n\n• Name\n• Email\n• Phone / WhatsApp\n• Service Required\n• Project Description', 'warn');
      if (typeof goToQuoteStep === 'function') goToQuoteStep(2);
      return;
    }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) { showToast('Please enter a valid EMAIL address.', 'warn'); return; }
    const quoteTurnstile = document.getElementById('quote-turnstile');
    setButtonLoading(btn, true, 'Submitting request...');
    const turnstileToken = await getTurnstileToken(quoteTurnstile);
    if (!turnstileToken) { setButtonLoading(btn, false); return; }
    const r = await callApi('/quote', { name, company, email, phone, service, quantity, deadline, budget, details, website, turnstileToken }, 'Quote request');
    setButtonLoading(btn, false);
    resetTurnstile(quoteTurnstile);
    if (r.ok) {
      const ref = (r.data && r.data.reference) || ('BNT-' + Date.now().toString().slice(-6));
      const thankNameEl = document.getElementById('quote-thank-name');
      if (thankNameEl) thankNameEl.textContent = name || 'valued client';
      const refEl = document.getElementById('quote-ref');
      if (refEl) refEl.textContent = ref;
      if (typeof goToQuoteStep === 'function') goToQuoteStep(3);
      showToast(`✅ Quote request submitted!\n\nYour reference: ${ref}\nWe'll email your detailed quote within 24 hours.`, 'success');
    } else if (typeof goToQuoteStep === 'function') {
      goToQuoteStep(2);
    }
  }
  window.submitQuoteForm = submitQuoteForm;

  // =============================================
  // NEWSLETTER SUBSCRIBE
  // =============================================
  async function submitNewsletterSubscribe(e, form) {
    if (e && e.preventDefault) e.preventDefault();
    form = form || (e && e.target);
    if (!form) return;
    const emailInput = form.querySelector('input[type="email"]');
    const btn = form.querySelector('button[type="submit"]') || form.querySelector('button');
    const email = emailInput ? emailInput.value.trim() : '';
    const website = form.querySelector('[name="website"]') ? form.querySelector('[name="website"]').value : '';
    if (!email) { showToast('Please enter your email address.', 'warn'); return; }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) { showToast('Please enter a valid EMAIL address.', 'warn'); return; }
    setButtonLoading(btn, true, 'Subscribing...');
    const turnstileToken = await getTurnstileToken(form);
    if (!turnstileToken) { setButtonLoading(btn, false); return; }
    const r = await callApi('/subscribe', { email, website, turnstileToken }, 'Newsletter subscription');
    setButtonLoading(btn, false);
    resetTurnstile(form);
    if (r.ok) {
      form.classList.add('hidden');
      const parent = form.parentElement;
      if (parent) {
        let successDiv = parent.querySelector('[id$="success"]') || document.getElementById('newsletter-success');
        if (successDiv) successDiv.classList.remove('hidden');
      }
      showToast('✅ Subscribed successfully!\n\nThank you for joining our newsletter.', 'success');
    }
  }
  window.submitNewsletterSubscribe = submitNewsletterSubscribe;

  // =============================================
  // AUTO-ATTACH TO FOOTER NEWSLETTER FORMS
  // =============================================
  function addHoneypot(form) {
    if (form.querySelector('[name="website"]')) return;
    const input = document.createElement('input');
    input.type = 'text';
    input.name = 'website';
    input.autocomplete = 'off';
    input.tabIndex = -1;
    input.setAttribute('aria-hidden', 'true');
    input.style.cssText = 'position:absolute;left:-10000px;width:1px;height:1px;';
    form.appendChild(input);
  }
  function attachListeners() {
    const contactForm = document.getElementById('contact-form');
    if (contactForm) setupTurnstile(contactForm, 'contact');
    if (typeof window.setupQuoteTurnstile === 'function') window.setupQuoteTurnstile();
    document.querySelectorAll('footer form, [data-newsletter-form]').forEach(f => {
      addHoneypot(f);
      setupTurnstile(f, 'subscribe');
      if (!f._apiBound) { f._apiBound = true; f.addEventListener('submit', (e) => submitNewsletterSubscribe(e, f)); }
    });
  }
  window.setupQuoteTurnstile = () => setupTurnstile(document.getElementById('quote-turnstile'), 'quote');
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', attachListeners);
  else attachListeners();
  // Also attach again a bit later for dynamic content
  setTimeout(attachListeners, 1200);
})();
