// SPDX-License-Identifier: Apache-2.0
import React, {useEffect, useRef, useState} from 'react';
import {ActionButton} from '@react-spectrum/s2/ActionButton';
import {LinkButton} from '@react-spectrum/s2/LinkButton';
import {Button} from '@react-spectrum/s2/Button';
import {Link} from '@react-spectrum/s2/Link';
import {Heading} from '@react-spectrum/s2/Heading';
import {Text} from '@react-spectrum/s2/Text';
import {LabeledValue} from '@react-spectrum/s2/LabeledValue';
import {TableView, TableHeader, Column, TableBody, Row, Cell} from '@react-spectrum/s2/TableView';
import {ToastQueue} from '@react-spectrum/s2/Toast';
import Copy from '@react-spectrum/s2/icons/Copy';
import Refresh from '@react-spectrum/s2/icons/Refresh';
import Download from '@react-spectrum/s2/icons/Download';
import {s} from 'site-styles';
import {icon} from './graphics.mjs';

function Mark({name}) {
  return <span aria-hidden="true" dangerouslySetInnerHTML={{__html:icon(name,16)}}/>;
}

function Snippet({label,body,prompt}) {
  const ref=useRef(null);
  async function copy() {
    try {
      await navigator.clipboard.writeText(ref.current.textContent);
      ToastQueue.positive('Copied to clipboard',{timeout:5000});
    } catch {
      window.getSelection().selectAllChildren(ref.current);
      ToastQueue.neutral('Code selected. Use your device’s Copy command.',{timeout:5000});
    }
  }
  return <div className={'code '+s.border+' '+s.panel+(prompt?' prompt':'')}>
    <div className={'file '+s.file}>
      <span className={s.row}><Mark name={prompt?'agent':'code'}/>{label}</span>
      <ActionButton UNSAFE_className="copy js-only" size="S" isQuiet onPress={copy}
        aria-label={prompt?'Copy prompt':'Copy '+label}>
        <Copy/><Text>{prompt?'Copy prompt':'Copy'}</Text>
      </ActionButton>
    </div>
    <pre tabIndex={0} className={s.scroll}><code ref={ref} className={prompt?s.body:s.code}
      dangerouslySetInnerHTML={{__html:body}}/></pre>
  </div>;
}

function Example({base,name,height}) {
  const [revision,reset]=useState(0);
  return <section className={'reference js-only '+s.panel+' '+s.border} aria-label="Web reference">
    <div className={'file '+s.file}>
      <span className={s.row}><Mark name="monitor"/><span><span className="reference-label">Adobe Spectrum 2 · </span>Web reference</span></span>
      <ActionButton UNSAFE_className="restart" aria-label="Reset demo" size="S" isQuiet
        onPress={()=>reset(n=>n+1)}><Refresh/><Text>Reset</Text></ActionButton>
    </div>
    <div className={s.layer1}>
      <iframe key={revision} title={name+' · Adobe Spectrum 2 web reference'} loading="lazy"
        src={base+'web/demo.html?control='+name} height={height}/>
    </div>
    <p className={s.small}>Try the original behavior in <Link href={base+'examples/#web-reference'}>React Spectrum 2</Link>. This demo runs in your browser. Chrovelleaf uses native Rust and Slint controls.</p>
  </section>;
}

function Recording({base}) {
  const [play,setPlay]=useState(false);
  return <figure>
    <img id="recording" width="1600" height="1120" alt="Native export settings in Slint on Windows"
      src={base+'assets/'+(play?'interaction.gif':'preview.png')}/>
    <figcaption className={s.row}>
      <Button id="replay" variant="secondary" fillStyle="outline" UNSAFE_className="js-only"
        onPress={()=>setPlay(!play)}>{play?'Stop interaction':'Play interaction'}</Button>
      <Link href={base+'assets/interaction.gif'}>Open GIF · 7.5 s</Link>
    </figcaption>
  </figure>;
}

// Keep the full semantic table in static HTML for offline readers and tools.
// TableView measures column and row heights after it has a browser viewport.
function ReferenceTable({node,title,render}) {
  const [interactive,setInteractive]=useState(false);
  useEffect(()=>setInteractive(true),[]);
  const find=(el,tag)=>el.children.filter(c=>c.tag===tag);
  const headers = find(find(find(node,'thead')[0],'tr')[0],'th');
  const rows = find(find(node,'tbody')[0],'tr');
  if (!interactive || !rows.length) {
    return <table className={s.small}>{node.children.map(render)}</table>;
  }
  return <TableView aria-label={title+' reference'} overflowMode="wrap" density="regular"
    UNSAFE_style={{height:Math.min(490,65+rows.length*54),width:'100%'}}>
    <TableHeader>{headers.map((h,i)=>
      <Column key={i} id={'col'+i} isRowHeader={i===0} minWidth={i===0?150:110}>{h.children.map(render)}</Column>
    )}</TableHeader>
    <TableBody>{rows.map((row,i)=><Row key={i} id={'row'+i}>
      {find(row,'td').map((cell,j)=><Cell key={j}>{cell.children.map(render)}</Cell>)}
    </Row>)}</TableBody>
  </TableView>;
}

export function Article({blocks,base,title}) {
  function render(node,key) {
    if(typeof node==='string') return node;
    const {tag,attrs,children}=node;
    if(tag==='snippet') return <Snippet key={key} {...node}/>;
    if(tag==='svg') return <span key={key} aria-hidden="true" dangerouslySetInnerHTML={{__html:node.body}}/>;
    const cls=attrs.class||'';
    if(attrs['data-example']) return <Example key={key} base={base} name={attrs['data-example']} height={attrs['data-height']}/>;
    if(cls==='evidence') return <div key={key} className={'evidence '+s.grid}>
      {children.filter(c=>c.tag==='div').map((item,i)=><div key={i} className={s.note}>
        <LabeledValue label={item.children[0]} value={item.children[1].children[0]}/>
      </div>)}
    </div>;
    if(tag==='table') return <ReferenceTable key={key} node={node} title={title} render={render}/>;
    if(tag==='figure') return <Recording key={key} base={base}/>;
    const content=children.map(render);
    if(tag==='a'){
      const href=attrs.href;
      if(cls==='primary') return <LinkButton key={key} href={href} download={attrs.download}
        variant="accent" UNSAFE_className={cls}><Download/><Text>{content}</Text></LinkButton>;
      if(cls==='next-page') return <div key={key} className="next-guide">
        <LinkButton UNSAFE_className={cls} variant="accent" href={href}>Next · {content}</LinkButton>
      </div>;
      return <Link key={key} href={href}>{content}</Link>;
    }
    if(tag==='h2'||tag==='h3') return <div key={key} className="section-heading" id={attrs.id}>
      <Heading level={Number(tag[1])} UNSAFE_className={s[tag]}>{content}</Heading>
    </div>;
    const style={
      p:key===0?s.lead:s.body, code:s.code,blockquote:s.note,th:s.layer1
    }[tag]||'';
    const extra={related:s.row,'agent-files':s.note}[cls]||'';
    return React.createElement(tag,{key,className:[cls,style,extra].filter(Boolean).join(' ')||undefined},content);
  }
  return blocks.map(render);
}
