// SPDX-License-Identifier: Apache-2.0
// Project the same static article into Markdown, preserving the native source
// verbatim. Never copy live form values or React preview output to an agent.
export function pageMarkdown(title,url,fragment,releaseLabel,preview=false) {
  const href = target => preview ? target : new URL(target,url).href;
  if (preview) url = './';
  const raw=node=>node.value??node.childNodes?.map(raw).join('')??'';
  function render(node) {
    if (node.nodeName==='#text') return node.value.replace(/\s+/g,' ');
    const attrs=Object.fromEntries((node.attrs||[]).map(a=>[a.name,a.value]));
    const children=node.childNodes||[];
    if (attrs['data-snippet']) {
      const fence='`'.repeat(Math.max(3,...[...raw(node).matchAll(/`+/g)].map(m=>m[0].length+1)));
      return '\n\n'+attrs['data-snippet']+'\n\n'+fence+(attrs['data-language']||'')+'\n'+raw(node).trimEnd()+'\n'+fence+'\n\n';
    }
    if (attrs['data-example']) return '\n\n[Interactive Adobe Spectrum 2 example]('+url+') (browser only). Use the Slint import below in native applications.\n\n';
    if (attrs.class==='evidence') return children.filter(c=>c.tagName==='div').map(c=>
      '- '+c.childNodes.map(raw).join(' — ')+'\n').join('');
    if (attrs.class==='related') return children.filter(c=>c.tagName==='a').map(c=>'- '+render(c)+'\n').join('');
    if (node.tagName==='tr') {
      const cells=children.filter(c=>['th','td'].includes(c.tagName));
      return '| '+cells.map(c=>render(c).trim().replaceAll('|','\\|')).join(' | ')+' |\n'+
        (cells.every(c=>c.tagName==='th')?'| '+cells.map(()=>'---').join(' | ')+' |\n':'');
    }
    const text=children.map(render).join('');
    switch (node.tagName) {
      case 'figure': return '\n\n[Native recording]('+href('../assets/interaction.gif')+')\n\n';
      case 'h2': case 'h3': return '\n\n'+(node.tagName==='h2'?'## ':'### ')+text.trim()+'\n\n';
      case 'a': return attrs.href ? '['+text.trim()+']('+href(attrs.href)+')' : text;
      case 'p': case 'div': case 'section': case 'table': return '\n\n'+text.trim()+'\n\n';
      case 'ul': case 'ol': return '\n\n'+children.filter(c=>c.tagName==='li').map(render).join('').trim()+'\n\n';
      case 'li': return '\n- '+text.trim();
      case 'br': return '\n';
      case 'blockquote': return '\n\n> '+text.trim()+'\n\n';
      case 'code': return '`'+raw(node)+'`';
      case 'strong': return '**'+text+'**';
      case 'svg': return '';
      default: return text;
    }
  }
  return '# '+title+' · Chrovelleaf '+releaseLabel+'\n\n'+url+'\n\n'+
    fragment.childNodes.map(render).join('').trim().replace(/\n(?: *\n){2,}/g,'\n\n')+'\n';
}
