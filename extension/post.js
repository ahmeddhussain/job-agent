// Reads the post the user chose (D55): only after they pick "Send this post to Job Agent",
// and only that post. On LinkedIn it finds the whole post around the selected words, its own
// link and its author; elsewhere it takes the selected text. It changes nothing on the page
// except a short notice of the result.
(() => {
  if (window.__jobAgentPost) return;
  // LinkedIn marks each post with its id ("urn:li:activity:…") on the post's outer box.
  const POST =
    '[data-urn*="urn:li:activity:"],[data-urn*="urn:li:share:"],[data-urn*="urn:li:ugcPost:"],' +
    '[data-id*="urn:li:activity:"],[data-id*="urn:li:share:"],[data-id*="urn:li:ugcPost:"]';
  const BODY =
    '.update-components-text,.feed-shared-update-v2__description,.feed-shared-inline-show-more-text,.feed-shared-text';
  const ACTOR =
    '.update-components-actor__title,.update-components-actor__name,.feed-shared-actor__name';
  const URN = /urn:li:(activity|share|ugcPost):\d+/;

  const clean = (s) =>
    (s || '')
      .replace(/\u00a0/g, ' ')
      .replace(/[ \t]+\n/g, '\n')
      .replace(/\n{3,}/g, '\n\n')
      .replace(/…\s*(see more|more)\s*$/i, '')
      .trim();
  // All of the element's text, the hidden part too, with its line breaks.
  const textOf = (el) => {
    const c = el.cloneNode(true);
    c.querySelectorAll('button, .visually-hidden').forEach((x) => x.remove());
    c.querySelectorAll('br').forEach((x) => x.replaceWith('\n'));
    c.querySelectorAll('p, div, li').forEach((x) => x.append('\n'));
    return clean(c.textContent);
  };

  function read() {
    const sel = window.getSelection();
    const picked = sel && !sel.isCollapsed ? clean(sel.toString()) : '';
    const node = sel && sel.rangeCount ? sel.getRangeAt(0).commonAncestorContainer : null;
    const start = node ? (node.nodeType === 1 ? node : node.parentElement) : null;
    let post = start ? start.closest(POST) : null;
    // A post opened on its own page needs no selection.
    if (
      !post &&
      /(^|\.)linkedin\.com$/.test(location.hostname) &&
      /^\/(posts|feed\/update)\//.test(location.pathname)
    )
      post = document.querySelector(POST);
    let text = picked;
    let url = null;
    let author = null;
    if (post) {
      // The post's own text, even the part behind "…more" (it is on the page, only hidden).
      const body = post.querySelector(BODY);
      const whole = body ? textOf(body) : '';
      if (whole.length > text.length) text = whole;
      const urn = URN.exec(
        `${post.getAttribute('data-urn') || ''} ${post.getAttribute('data-id') || ''}`,
      );
      if (urn) url = `https://www.linkedin.com/feed/update/${urn[0]}/`;
      const actor = post.querySelector(ACTOR);
      const name = actor && (actor.querySelector('[aria-hidden="true"]') || actor);
      author = name ? textOf(name).split('\n')[0].trim() || null : null;
    }
    if (text.length < 40)
      return {
        error: post
          ? 'This post has too little text to be a job.'
          : 'Select the post first: double-click a word in it (or select all of it), then right-click → Send this post to Job Agent.',
      };
    return { page: location.href, url, text: text.slice(0, 20000), author };
  }

  function notice(message, error) {
    document.getElementById('__jobAgentNotice')?.remove();
    const n = document.createElement('div');
    n.id = '__jobAgentNotice';
    n.setAttribute('role', 'status');
    n.textContent = message;
    Object.assign(n.style, {
      position: 'fixed',
      right: '16px',
      bottom: '16px',
      zIndex: '2147483647',
      maxWidth: '360px',
      padding: '10px 14px',
      borderRadius: '8px',
      font: '14px/1.4 system-ui, sans-serif',
      color: '#fff',
      background: error ? '#b00020' : '#111',
      boxShadow: '0 4px 16px rgba(0,0,0,.25)',
    });
    document.body.append(n);
    setTimeout(() => n.remove(), error ? 9000 : 6000);
  }

  window.__jobAgentPost = { read, notice };
})();
