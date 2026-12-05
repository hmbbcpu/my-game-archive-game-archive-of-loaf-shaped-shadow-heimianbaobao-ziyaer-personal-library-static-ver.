// Small Markdown subset for reviews. Everything is escaped first; only http(s)
// links are produced. A short first line written wholly in *italics* becomes the review headline.
function reviewHtml(source) {
  const code = [];
  const text = esc(source).replace(/```([^\n`]*)\n([\s\S]*?)```/g, (_, lang, body) => {
    code.push(`<pre><code${lang.trim() ? ` class="language-${lang.trim()}"` : ''}>${body.replace(/\n$/, '')}</code></pre>`);
    return `\n\n@@CODE${code.length - 1}@@\n\n`;
  });
  const emphasis = value => value.replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>').replace(/\*([^*]+)\*/g, '<em>$1</em>');
  const inline = value => {
    // Links and inline code are complete tokens, so Markdown punctuation inside a
    // name or URL is never interpreted as emphasis.
    const tokens = /`([^`]+)`|\[((?:\\.|[^\]\\])+)\]\((https?:\/\/)([^\s)]+)\)/g;
    let output = '', cursor = 0;
    for (const match of value.matchAll(tokens)) {
      output += emphasis(value.slice(cursor, match.index));
      cursor = match.index + match[0].length;
      if (match[1] !== undefined) {output += `<code>${match[1]}</code>`; continue;}
      const label = match[2].replace(/\\([\[\]\\])/g, '$1'), prefix = match[3], target = match[4];
      output += `<a href="${prefix}${target}" target="_blank" rel="noopener noreferrer">${label} ↗</a>`;
    }
    return output + emphasis(value.slice(cursor));
  };
  const blocks = text.trim().split(/\n\s*\n/).map((block, index) => {
    const value = block.trim();
    if (!value) return '';
    if (/^@@CODE\d+@@$/.test(value)) return value;
    const heading = value.match(/^(#{1,4})\s+(.+)$/);
    if (heading) return `<h${heading[1].length + 2}>${inline(heading[2])}</h${heading[1].length + 2}>`;
    if (/^[-*]\s/m.test(value)) return `<ul>${value.split('\n').map(line => `<li>${inline(line.replace(/^[-*]\s+/, ''))}</li>`).join('')}</ul>`;
    if (/^\d+\.\s/m.test(value)) return `<ol>${value.split('\n').map(line => `<li>${inline(line.replace(/^\d+\.\s+/, ''))}</li>`).join('')}</ol>`;
    if (/^&gt;\s?/.test(value)) return `<blockquote>${value.split('\n').map(line => inline(line.replace(/^&gt;\s?/, ''))).join('<br>')}</blockquote>`;
    const html = inline(value);
    if (index === 0 && !value.includes('\n') && value.length <= 120 && /^<em>[^<]+<\/em>(\s*[（(][^<]*[)）])?$/.test(html)) {
      return `<p class="review-headline">${html}</p>`;
    }
    return `<p>${value.split('\n').map(inline).join('<br>')}</p>`;
  }).join('');
  return blocks.replace(/@@CODE(\d+)@@/g, (_, index) => code[Number(index)] || '');
}

