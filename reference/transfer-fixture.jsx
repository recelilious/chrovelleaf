import React from 'react';
import {createRoot} from 'react-dom/client';
import {DragPreview} from '@react-spectrum/s2/DragPreview';
import {DropZone} from '@react-spectrum/s2/DropZone';
import {FileTrigger} from '@react-spectrum/s2/FileTrigger';
import {Text} from '@react-spectrum/s2/Text';
import {Button} from 'react-aria-components/Button';
import {useDrag} from 'react-aria/useDrag';

const trace = window.transferTrace = [];
const long = 'A descriptive source label with more than one line';
const first = {'text/plain': 'Transfer sample.txt'};
const second = {'text/plain': 'Photo.png'};

function place(x, y, width, height) {
  return {position: 'absolute', left: x, top: y, width, height};
}

function Zone({name, x, y, width = 176, filled, reject}) {
  return <div data-transfer-zone={name} style={place(x, y, width, 112)}><DropZone
    aria-label={name}
    UNSAFE_style={{width: '100%', height: '100%'}}
    isFilled={filled}
    getDropOperation={(types, operations) =>
      !reject && types.has('text/plain') && operations.includes('copy') ? 'copy' : 'cancel'}
    onDropEnter={() => trace.push(`enter:${name}`)}
    onDropMove={() => trace.push(`move:${name}`)}
    onDropExit={() => trace.push(`exit:${name}`)}
    onDrop={event => trace.push(`drop:${name}:${event.dropOperation}:${event.items.map(i => i.kind).join(',')}`)}>
    {null}
  </DropZone></div>;
}

function Source() {
  const {dragProps} = useDrag({
    getItems: () => [{'text/plain': 'Transfer text'}],
    getAllowedDropOperations: () => ['move', 'copy'],
    onDragStart: () => trace.push('start'),
    onDragEnd: event => trace.push(`end:${event.dropOperation}`)
  });
  return <button type="button" style={place(10, 460, 120, 32)} {...dragProps}>Drag source</button>;
}

function Fixture() {
  return <>
    <div style={place(16, 16)}><DragPreview items={[]} /></div>
    <div style={place(16, 72)}><DragPreview items={[first]} /></div>
    <div style={{...place(16, 128), isolation: 'isolate'}}>
      <DragPreview items={[first, second]}><PreviewText /></DragPreview>
    </div>
    <div style={place(16, 204)}><DragPreview items={[{'text/plain': long}]} overflowMode="wrap" /></div>
    <div style={place(16, 294)}><DragPreview items={[{'text/plain': long}]} /></div>
    <Zone name="idle" x={252} y={16} />
    <Zone name="accepted" x={444} y={16} />
    <Zone name="focus" x={252} y={144} />
    <Zone name="rejected" x={444} y={144} reject />
    <Zone name="replacement" x={252} y={272} width={368} filled />
    <div style={place(252, 400, 176, 24)}>
      <FileTrigger acceptedFileTypes={['.txt']} allowsMultiple onSelect={files =>
        trace.push(`selected:${Array.from(files, file => file.name).join(',')}`)}>
        <Button aria-label="Choose files" style={{height: '100%', width: '100%', padding: 0,
          background: '#496570', border: 0, display: 'block'}} />
      </FileTrigger>
    </div>
    <Source />
  </>;
}

function PreviewText() {
  return <>
    <Text slot="label">Transfer sample.txt</Text>
    <Text slot="description">2 selected documents</Text>
  </>;
}

createRoot(document.getElementById('app')).render(<Fixture />);
