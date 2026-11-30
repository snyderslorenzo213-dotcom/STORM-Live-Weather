import React from 'react';

/** Small, safe markdown renderer: headings, lists, code, bold, links, inline code. */
function inline(text, keyPrefix) {
  const nodes = [];
  const regex = /(\*\*[^*]+\*\*|`[^`]+`|\[[^\]]+\]\([^)]+\)|https?:\/\/[^\s)]+)/g;
  let last = 0;
  let match;
  let i = 0;
  while ((match = regex.exec(text)) !== null) {
    if (match.index > last) nodes.push(text.slice(last, match.index));
    const token = match[0];
    const key = `${keyPrefix}-${i++}`;
    if (token.startsWith('**')) {
      nodes.push(<strong key={key}>{token.slice(2, -2)}</strong>);
    } else if (token.startsWith('`')) {
      nodes.push(
        <code key={key} style={{ background: 'rgba(255,255,255,.07)', borderRadius: 5, padding: '1px 5px' }}>
          {token.slice(1, -1)}
        </code>,
      );
    } else if (token.startsWith('[')) {
      const m = /\[([^\]]+)\]\(([^)]+)\)/.exec(token);
      nodes.push(
        <a key={key} href={m[2]} target="_blank" rel="noreferrer noopener">
          {m[1]}
        </a>,
      );
    } else {
      nodes.push(
        <a key={key} href={token} target="_blank" rel="noreferrer noopener">
          {token}
        </a>,
      );
    }
    last = match.index + token.length;
  }
  if (last < text.length) nodes.push(text.slice(last));
  return nodes;
}

export default function Markdown({ text }) {
  const lines = String(text || '').split('\n');
  const out = [];
  let codeBlock = null;

  lines.forEach((line, idx) => {
    if (line.trim().startsWith('```')) {
      if (codeBlock === null) {
        codeBlock = [];
      } else {
        out.push(
          <code className="md-code" key={`code-${idx}`}>
            {codeBlock.join('\n')}
          </code>,
        );
        codeBlock = null;
      }
      return;
    }
    if (codeBlock !== null) {
      codeBlock.push(line);
      return;
    }
    if (!line.trim()) {
      out.push(<div key={`gap-${idx}`} style={{ height: 6 }} />);
      return;
    }
    if (/^#{1,4}\s/.test(line)) {
      out.push(
        <div className="md-h" key={`h-${idx}`}>
          {inline(line.replace(/^#{1,4}\s/, ''), `h-${idx}`)}
        </div>,
      );
      return;
    }
    if (/^\s*[-*•]\s+/.test(line)) {
      out.push(
        <div className="md-li" key={`li-${idx}`}>
          {inline(line.replace(/^\s*[-*•]\s+/, ''), `li-${idx}`)}
        </div>,
      );
      return;
    }
    if (/^\s*\d+\.\s+/.test(line)) {
      out.push(
        <div className="md-li" key={`ol-${idx}`}>
          {inline(line.replace(/^\s*/, ''), `ol-${idx}`)}
        </div>,
      );
      return;
    }
    out.push(
      <div key={`p-${idx}`} style={{ margin: '2px 0' }}>
        {inline(line, `p-${idx}`)}
      </div>,
    );
  });

  if (codeBlock !== null) {
    out.push(
      <code className="md-code" key="code-end">
        {codeBlock.join('\n')}
      </code>,
    );
  }
  return <>{out}</>;
}
