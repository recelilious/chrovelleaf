import React from 'react';
import {createRoot} from 'react-dom/client';
import {Form} from '@react-spectrum/s2/Form';
import {SearchField} from '@react-spectrum/s2/SearchField';
import {TextArea} from '@react-spectrum/s2/TextArea';
import {TextField} from '@react-spectrum/s2/TextField';
import '@react-spectrum/s2/page.css';

const callbacks = [];
const native = [];
const app = document.getElementById('app');
const search = app.hasAttribute('data-search');
const clearSelector = '.reference-query button[aria-label="Clear search"]';
const watched = ['keydown', 'keyup', 'compositionstart', 'compositionupdate', 'compositionend', 'beforeinput', 'input'];

for (const type of watched) {
  document.addEventListener(type, event => {
    if (!event.target?.matches('input[name=title], textarea[name=notes], input[name=query]')) return;
    native.push({
      type, editor: event.target.name, isTrusted: event.isTrusted, data: event.data ?? null,
      inputType: event.inputType ?? null, isComposing: event.isComposing ?? null,
      key: event.key ?? null, keyCode: event.keyCode ?? null, value: event.target.value,
      offset: [event.target.selectionStart, event.target.selectionEnd],
    });
  }, true);
}

for (const type of ['pointerdown', 'pointerup']) {
  document.addEventListener(type, event => {
    if (!event.target?.closest(clearSelector)) return;
    native.push({
      type, editor: 'query', target: 'clear', isTrusted: event.isTrusted, pointerType: event.pointerType,
      button: event.button, point: [event.clientX, event.clientY],
    });
  }, true);
}

function Fixture() {
  return <>
    <Form aria-label="IME reference" onSubmit={event => {
      event.preventDefault();
      callbacks.push({type: 'submit', title: new FormData(event.currentTarget).get('title')});
    }}>
      {search ? <div className="reference-query">
        <SearchField label="Query" name="query"
          onChange={value => callbacks.push({type: 'edit', editor: 'query', value})}
          onSubmit={value => callbacks.push({type: 'search', editor: 'query', value})}
          onClear={() => callbacks.push({type: 'clear', editor: 'query'})}/>
      </div> : <>
      <div className="reference-title">
        <TextField label="Title" name="title" onChange={value => callbacks.push({type: 'edit', editor: 'title', value})}/>
      </div>
      <div className="reference-notes">
        <TextArea label="Notes" name="notes" onChange={value => callbacks.push({type: 'edit', editor: 'notes', value})}/>
      </div>
      </>}
      <button type="submit" hidden>Submit</button>
    </Form>
    <div id="reference-origin" aria-hidden="true"/>
    <div id="reference-scale" aria-hidden="true"/>
  </>;
}

function bounds(element) {
  const rect = element.getBoundingClientRect();
  return [rect.left, rect.top, rect.right, rect.bottom];
}

function mirrorCaret(editor) {
  const style = getComputedStyle(editor);
  const mirror = document.createElement('div');
  mirror.style.cssText = 'position:fixed;top:0;left:0;visibility:hidden;pointer-events:none;overflow:hidden;';
  mirror.style.width = editor.clientWidth + 'px';
  mirror.style.whiteSpace = editor.tagName === 'TEXTAREA' ? 'pre-wrap' : 'pre';
  mirror.style.overflowWrap = style.overflowWrap;
  for (const key of ['fontFamily', 'fontSize', 'fontWeight', 'letterSpacing', 'wordSpacing', 'lineHeight', 'tabSize']) {
    mirror.style[key] = style[key];
  }
  const text = document.createTextNode(editor.value + '\u200b');
  mirror.append(text);
  document.body.append(mirror);
  try {
    const range = document.createRange();
    range.setStart(text, editor.selectionStart);
    range.collapse(true);
    const caret = range.getBoundingClientRect();
    const box = mirror.getBoundingClientRect();
    const edit = editor.getBoundingClientRect();
    const inset = editor.tagName === 'TEXTAREA' ? 0 : (editor.clientHeight - parseFloat(style.lineHeight)) / 2;
    const dx = edit.left - box.left - editor.scrollLeft;
    const dy = edit.top - box.top - editor.scrollTop + inset;
    return [caret.left + dx, caret.top + dy, caret.right + dx, caret.bottom + dy];
  } finally {
    mirror.remove();
  }
}

window.imeReference = {
  reset() {
    callbacks.length = native.length = 0;
  },
  snapshot(name) {
    const editor = document.querySelector('[name=' + name + ']');
    const style = getComputedStyle(editor);
    const clear = search ? document.querySelector(clearSelector) : null;
    return {
      name, value: editor.value, selection: [editor.selectionStart, editor.selectionEnd],
      focused: document.hasFocus() && document.activeElement === editor,
      scroll: [editor.scrollLeft, editor.scrollTop], editor: bounds(editor), caret: mirrorCaret(editor),
      font: style.fontFamily, size: style.fontSize, lineHeight: style.lineHeight,
      deviceScale: window.devicePixelRatio, viewport: [window.innerWidth, window.innerHeight],
      markers: [bounds(document.querySelector('#reference-origin')), bounds(document.querySelector('#reference-scale'))],
      dom: [...native], callbacks: [...callbacks],
      ...(search ? {clearButton: clear ? bounds(clear) : null} : {}),
    };
  },
};

createRoot(app).render(<Fixture/>);
