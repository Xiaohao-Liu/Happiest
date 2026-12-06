// These functions run inside web pages through chrome.scripting, so each one must be self-contained.

export function extractPage(format, selector, max) {
  const root = selector ? document.querySelector(selector) : document.body ?? document.documentElement;
  if (!root) return { error: 'selector', title: document.title, url: location.href };
  let content = format === 'html' ? root.outerHTML
    : format === 'text' ? root.innerText ?? root.textContent ?? ''
    : tidy(markdown(root));
  content = content.replace(/\n{3,}/g, '\n\n').trim();
  const length = content.length;
  return { title: document.title, url: location.href, content: content.slice(0, max), length, truncated: length > max };

  function tidy(text) {
    let fenced = false;
    return text.split('\n').map(line => {
      if (line.trim().startsWith('```')) fenced = !fenced;
      return fenced ? line.replace(/\s+$/, '') : line.trim();
    }).join('\n');
  }

  function markdown(start) {
    const skip = new Set(['SCRIPT', 'STYLE', 'NOSCRIPT', 'TEMPLATE', 'SVG', 'CANVAS', 'IFRAME', 'HEAD', 'META', 'LINK', 'INPUT', 'SELECT', 'OPTION']);
    const blocks = new Set(['P', 'DIV', 'SECTION', 'ARTICLE', 'MAIN', 'HEADER', 'FOOTER', 'NAV', 'ASIDE', 'FIGURE', 'FIGCAPTION',
      'FORM', 'FIELDSET', 'DL', 'DT', 'DD', 'DETAILS', 'SUMMARY', 'ADDRESS', 'CAPTION', 'TEXTAREA']);
    const inline = text => text.replace(/\s+/g, ' ').trim();
    const block = text => text.trim() ? `\n\n${text.trim()}\n\n` : '';
    const children = node => [...(node.shadowRoot?.childNodes ?? node.childNodes)];
    const visible = node => !node.hidden && (typeof node.checkVisibility !== 'function' || node.checkVisibility({ checkVisibilityCSS: true }));
    const walk = node => {
      if (node.nodeType === Node.TEXT_NODE) return node.textContent.replace(/\s+/g, ' ');
      if (node.nodeType !== Node.ELEMENT_NODE) return '';
      const tag = node.tagName.toUpperCase();
      if (skip.has(tag) || !visible(node)) return '';
      const inner = () => children(node).map(walk).join('');
      if (/^H[1-6]$/.test(tag)) return block('#'.repeat(Number(tag[1])) + ' ' + inline(inner()));
      if (blocks.has(tag)) return block(inner());
      switch (tag) {
        case 'BR': return '\n';
        case 'HR': return block('---');
        case 'A': {
          const text = inline(inner());
          return text && /^https?:/.test(node.href) ? `[${text}](${node.href})` : text;
        }
        case 'IMG': {
          const alt = inline(node.alt ?? '');
          return alt ? `![${alt}](${node.currentSrc || node.src})` : '';
        }
        case 'STRONG': case 'B': { const text = inline(inner()); return text ? `**${text}**` : ''; }
        case 'EM': case 'I': { const text = inline(inner()); return text ? `*${text}*` : ''; }
        case 'CODE': return '`' + node.textContent + '`';
        case 'PRE': return block('```\n' + (node.innerText ?? node.textContent).replace(/\n$/, '') + '\n```');
        case 'BLOCKQUOTE': return block(inner().trim().split('\n').map(line => '> ' + line).join('\n'));
        case 'UL': case 'OL': {
          const items = [...node.children].filter(child => child.tagName === 'LI' && visible(child)).map((item, index) => (
            (tag === 'OL' ? `${index + 1}. ` : '- ') + tidy(children(item).map(walk).join('')).replace(/\n{2,}/g, '\n').trim().replace(/\n/g, '\n   ')
          ));
          return block(items.join('\n'));
        }
        case 'TABLE': {
          const rows = [...node.rows].filter(visible).map(row => (
            '| ' + [...row.cells].map(cell => inline(children(cell).map(walk).join('')).replace(/\|/g, '\\|')).join(' | ') + ' |'
          ));
          if (rows.length) rows.splice(1, 0, '|' + ' --- |'.repeat(node.rows[0].cells.length));
          return block(rows.join('\n'));
        }
        default: return inner();
      }
    };
    return walk(start);
  }
}

export async function fetchInPage(url, max) {
  try {
    const response = await fetch(url, { credentials: 'include', redirect: 'follow' });
    const declared = Number(response.headers.get('content-length') || 0);
    if (declared > max) return { error: 'too-large', size: declared };
    const reader = response.body?.getReader();
    const parts = [];
    let size = 0;
    while (reader) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.length;
      if (size > max) {
        await reader.cancel();
        return { error: 'too-large', size };
      }
      parts.push(value);
    }
    let binary = '';
    for (const part of parts) {
      for (let index = 0; index < part.length; index += 0x8000) {
        binary += String.fromCharCode.apply(null, part.subarray(index, index + 0x8000));
      }
    }
    return { status: response.status, url: response.url, type: response.headers.get('content-type') || '', size, body: btoa(binary) };
  } catch (error) {
    return { error: 'network', message: String(error?.message || error) };
  }
}
