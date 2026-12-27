// SPDX-License-Identifier: Apache-2.0
import React, {useEffect, useRef, useState} from 'react';
import {ActionButton} from '@react-spectrum/s2/ActionButton';
import {LinkButton} from '@react-spectrum/s2/LinkButton';
import {Button} from '@react-spectrum/s2/Button';
import {Link} from '@react-spectrum/s2/Link';
import {Heading} from '@react-spectrum/s2/Heading';
import {Text} from '@react-spectrum/s2/Text';
import {LabeledValue} from '@react-spectrum/s2/LabeledValue';
import {Picker, PickerItem} from '@react-spectrum/s2/Picker';
import {Switch} from '@react-spectrum/s2/Switch';
import {TextField} from '@react-spectrum/s2/TextField';
import {Tooltip, TooltipTrigger} from '@react-spectrum/s2/Tooltip';
import {ToastQueue} from '@react-spectrum/s2/Toast';
import CheckmarkCircle from '@react-spectrum/s2/icons/CheckmarkCircle';
import Copy from '@react-spectrum/s2/icons/Copy';
import Refresh from '@react-spectrum/s2/icons/Refresh';
import LinkIcon from '@react-spectrum/s2/icons/Link';
import Download from '@react-spectrum/s2/icons/Download';
import {s} from 'site-styles';
import {icon} from './graphics.mjs';
import {configureMessage, exampleSettings, playgrounds} from './playground.mjs';
import './article.css';

function Mark({name}) {
  return <span aria-hidden="true" dangerouslySetInnerHTML={{__html:icon(name,16)}}/>;
}

// Adapted from s2-docs/src/{CodePlatter,CopyButton}.tsx (Apache-2.0).
function CopyCode({code,label,prompt}) {
  const timer=useRef(null);
  const [copied,setCopied]=useState(false);
  useEffect(()=>()=>clearTimeout(timer.current),[]);
  async function copy() {
    const source=code.current;
    try {
      await navigator.clipboard.writeText(source.textContent);
      if(!source.isConnected) return;
      clearTimeout(timer.current);
      setCopied(true);
      timer.current=setTimeout(()=>setCopied(false),2000);
    } catch {
      if(!source.isConnected) return;
      window.getSelection().selectAllChildren(source);
      ToastQueue.neutral('Code selected. Use your device’s Copy command.',{timeout:5000});
    }
  }
  const action=prompt?'Copy prompt':'Copy '+label;
  return <>
    <TooltipTrigger placement="end">
      <ActionButton UNSAFE_className="copy js-only" size="S" isQuiet onPress={copy} aria-label={action}>
        {copied?<CheckmarkCircle/>:<Copy/>}
        {prompt&&<Text>Copy prompt</Text>}
      </ActionButton>
      <Tooltip>{copied?'Copied':action}</Tooltip>
    </TooltipTrigger>
    <span className="article-status" role="status">{copied?'Copied to clipboard':''}</span>
  </>;
}

function Platter({label,prompt,web,children}) {
  const code=useRef(null);
  const classes=web?'web-example-code':'code';
  return <div className={classes+' article-code '+s.panel+(prompt?' prompt':'')}>
    <div className={'file article-code-header '+s.file}>
      <span className={s.row}><Mark name={prompt?'agent':'code'}/>{label}</span>
      <CopyCode code={code} label={label} prompt={prompt}/>
    </div>
    <pre tabIndex={0} aria-label={label} className="article-code-listing">{children(code)}</pre>
  </div>;
}

function Snippet({label,body,prompt}) {
  return <Platter label={label} prompt={prompt}>{ref=><code ref={ref} className={prompt?s.body:s.code}
    dangerouslySetInnerHTML={{__html:body}}/>}</Platter>;
}

function ExampleControls({name,settings,onChange}) {
  return <div className="example-controls" role="group" aria-label="Web example controls">
    {Object.entries(playgrounds[name]).map(([key,{label,options}])=>{
      const value=settings[key];
      const change=next=>onChange(current=>({...current,[key]:next}));
      if(options) return <Picker key={key} size="S" label={label} selectedKey={value || 'none'}
        onSelectionChange={selected=>change(selected==='none'?'':selected)} UNSAFE_style={{width:'100%'}}>
        {Object.entries(options).map(([id,text])=><PickerItem key={id || 'none'} id={id || 'none'}>{text}</PickerItem>)}
      </Picker>;
      if(typeof value==='boolean') return <Switch key={key} size="S" isSelected={value}
        onChange={change}>{label}</Switch>;
      return <TextField key={key} size="S" label={label} value={value} onChange={change}
        maxLength={96} UNSAFE_style={{width:'100%'}}/>;
    })}
  </div>;
}

function ExampleCode({name,settings}) {
  const {children,...values}=settings;
  const props=Object.entries(values).filter(([,value])=>value);
  return <Platter label={'React Spectrum · '+name} web>{ref=><code ref={ref} className={s.code}>
    <span className="hljs-keyword">import</span>{' { '+name+' } '}<span className="hljs-keyword">from</span>{' '}
    <span className="hljs-string">{"'@react-spectrum/s2/"+name+"'"}</span>{';\n\n<'}
    <span className="hljs-title">{name}</span>
    {props.map(([key,value])=><React.Fragment key={key}>{'\n  '}<span className="hljs-attr">{key}</span>
      {value!==true&&<>{'={'}<span className="hljs-string">{JSON.stringify(value)}</span>{'}'}</>}
    </React.Fragment>)}
    {props.length?'\n':' '}
    {children==null?'/>' : <>{'>\n  {'}<span className="hljs-string">{JSON.stringify(children)}</span>
      {'}\n</'}<span className="hljs-title">{name}</span>{'>'}</>}
  </code>}</Platter>;
}

// The isolated frame keeps overlay and keyboard handling in the pinned web
// control. Only playground settings travel through the same-origin channel.
function Example({base,name,height}) {
  const frame=useRef(null);
  const configurable=Object.hasOwn(playgrounds,name);
  const [settings,setSettings]=useState(()=>exampleSettings(name));
  const [revision,reset]=useState(0);
  function configure() {
    if(configurable) frame.current?.contentWindow?.postMessage({type:configureMessage,name,settings},window.location.origin);
  }
  useEffect(configure,[name,settings]);
  return <>
    <section className={'reference article-example js-only '+s.layer1} aria-label="Web reference">
      <div className="example-header">
        <span className={s.ui}>Adobe Spectrum 2 · Web reference</span>
        <ActionButton UNSAFE_className="restart" aria-label="Reset demo" size="S" isQuiet onPress={()=>{
          setSettings(exampleSettings(name));
          reset(n=>n+1);
        }}><Refresh/><Text>Reset</Text></ActionButton>
      </div>
      <div className="example-layout">
        <div className="example-preview">
          <iframe key={revision} ref={frame} onLoad={configure} title={name+' · Adobe Spectrum 2 web reference'}
            loading="lazy" src={base+'web/demo.html?control='+name+'&v='+DEMO_VERSION} height={height}/>
        </div>
        {configurable&&<ExampleControls name={name} settings={settings} onChange={setSettings}/>}
      </div>
      {configurable&&<ExampleCode name={name} settings={settings}/>}
      <p className={s.small}>This demo runs in your browser with <Link href={base+'examples/#web-reference'}>React Spectrum 2</Link>.</p>
    </section>
    <p className={'example-static '+s.small}>The <Link href={base+'examples/#web-reference'}>React Spectrum 2 web reference</Link> requires JavaScript.</p>
  </>;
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
    if(tag==='table') return <table key={key} aria-label={cls==='slint-api'?title+' reference':undefined}
      className={['article-table',cls,s.ui].join(' ')}>{children.map(render)}</table>;
    if(tag==='figure') return <Recording key={key} base={base}/>;
    const content=children.map(render);
    if(tag==='a'){
      const href=attrs.href;
      if(!href && attrs.id) return <a key={key} id={attrs.id}>{content}</a>;
      if(cls==='primary') return <LinkButton key={key} href={href} download={attrs.download}
        variant="accent" UNSAFE_className={cls}><Download/><Text>{content}</Text></LinkButton>;
      if(cls==='next-page') return <div key={key} className="next-guide">
        <LinkButton UNSAFE_className={cls} variant="accent" href={href}>Next · {content}</LinkButton>
      </div>;
      return <Link key={key} href={href}>{content}</Link>;
    }
    if(tag==='h2'||tag==='h3') return <div key={key} className="section-heading" id={attrs.id}>
      <Heading level={Number(tag[1])} UNSAFE_className={s[tag]}>
        {content}
        {attrs.id && <Link href={'#'+attrs.id} aria-label={'Link to '+children.join('')} UNSAFE_className="heading-anchor "><LinkIcon/></Link>}
      </Heading>
    </div>;
    const style={
      p:key===0?s.lead:s.body, code:s.code,blockquote:s.note
    }[tag]||'';
    const extra={related:s.row,'agent-files':s.note}[cls]||'';
    return React.createElement(tag,{key,scope:tag==='th'?(attrs.scope||'col'):undefined,
      className:[cls,style,extra].filter(Boolean).join(' ')||undefined},content);
  }
  return blocks.map(render);
}
