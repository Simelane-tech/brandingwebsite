const {
  ADMIN_EMAIL, FROM_EMAIL,
  applyCors, isTrustedOrigin, isValidFormRequest, isValidPayload, isRateLimited, getBody, sendMailSafe,
  sanitizeField, isValidEmail, getSiteUrl, verifyTurnstileToken,
  newsletterAdminHtml, newsletterAutoReplyHtml
} = require('./_lib/mail-core');

module.exports = async (req, res) => {
  applyCors(req, res);
  if (req.method === 'OPTIONS') return isTrustedOrigin(req) ? res.status(204).end() : res.status(403).end();
  if (req.method !== 'POST') return res.status(405).json({ success: false, message: 'Method not allowed.' });
  if (!isValidFormRequest(req)) return res.status(403).json({ success: false, message: 'Request not allowed.' });
  if (isRateLimited(req)) return res.status(429).json({ success: false, message: 'Too many requests. Please try again later.' });

  try {
    const body = getBody(req);
    if (!isValidPayload(body, { email: 254, website: 200, turnstileToken: 2048 })) {
      return res.status(400).json({ success: false, message: 'Invalid form data.' });
    }
    if (body.website.trim()) return res.status(200).json({ success: true, message: 'Subscribed! Thank you for joining our newsletter.' });
    let email = sanitizeField(body.email, 254);

    if (!email || !isValidEmail(email)) {
      return res.status(400).json({ success: false, message: 'Valid email address is required.' });
    }
    if (!(await verifyTurnstileToken(body.turnstileToken, req, 'subscribe'))) {
      return res.status(403).json({ success: false, message: 'Security check failed. Please try again.' });
    }

    const [toAdmin, toClient] = await Promise.all([
      sendMailSafe({
        from: FROM_EMAIL, to: ADMIN_EMAIL,
        subject: `New Subscriber: ${email}`,
        html: newsletterAdminHtml(email)
      }, 'News->Admin'),
      // The "Request a Quote" button inside this email is built from the real
      // request host (getSiteUrl), so it always points to wherever this site
      // is actually deployed — the Vercel production domain, a preview URL,
      // or a custom domain — never a stale/hardcoded address.
      sendMailSafe({
        from: FROM_EMAIL, to: email,
        subject: `Welcome to Bentoks Newsletter!`,
        html: newsletterAutoReplyHtml(getSiteUrl(req))
      }, 'News->Client')
    ]);

    if (!toAdmin || !toClient) {
      return res.status(500).json({ success: false, message: 'Subscription could not be processed. Please try again later.' });
    }
    res.status(200).json({ success: true, message: 'Subscribed! Thank you for joining our newsletter.' });
  } catch (err) {
    console.log('FATAL /api/subscribe:', err && err.message);
    res.status(500).json({ success: false, message: 'Server error. Please try again.' });
  }
};
