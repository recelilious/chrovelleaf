// SPDX-License-Identifier: Apache-2.0
import React, {useState} from 'react';
import {Avatar} from '@react-spectrum/s2/Avatar';
import {AvatarGroup} from '@react-spectrum/s2/AvatarGroup';
import {Badge} from '@react-spectrum/s2/Badge';
import {StatusLight} from '@react-spectrum/s2/StatusLight';
import {NotificationBadge, ActionButton} from '@react-spectrum/s2/ActionButton';
import {Provider} from '@react-spectrum/s2/Provider';
import {CenterBaseline} from '@react-spectrum/s2/CenterBaseline';
import {Heading} from '@react-spectrum/s2/Heading';
import {Text} from '@react-spectrum/s2/Text';
import {Header} from '@react-spectrum/s2/Header';
import {Footer} from '@react-spectrum/s2/Footer';
import {Content} from '@react-spectrum/s2/Content';
import {Keyboard} from '@react-spectrum/s2/Keyboard';
import {LabeledValue} from '@react-spectrum/s2/LabeledValue';
import {Image} from '@react-spectrum/s2/Image';
import {ImageCoordinator} from '@react-spectrum/s2/ImageCoordinator';
import {Skeleton} from '@react-spectrum/s2/Skeleton';
import {SkeletonCollection, CardView} from '@react-spectrum/s2/CardView';
import {IllustratedMessage} from '@react-spectrum/s2/IllustratedMessage';
import {FileTrigger} from '@react-spectrum/s2/FileTrigger';
import {Button} from '@react-spectrum/s2/Button';
import {DropZone} from '@react-spectrum/s2/DropZone';
import {DragPreview} from '@react-spectrum/s2/DragPreview';

function Team() {
  return <AvatarGroup label="Design team">
    <Avatar src="../assets/mark.svg" alt="Leaf"/>
    <Avatar src="../assets/flower.svg" alt="Flower"/>
    <Avatar src="../assets/layers.svg" alt="Layers"/>
  </AvatarGroup>;
}
function State() {
  return <div className="row"><Badge variant="informative">Review</Badge>
    <StatusLight variant="positive">Ready</StatusLight></div>;
}
function Inbox() {
  const [count,setCount] = useState(4);
  return <div className="row">
    <NotificationBadge value={count}/>
    <ActionButton onPress={()=>setCount(count ? count-1 : 4)}>{count ? 'Read one' : 'Reset'}</ActionButton>
  </div>;
}
function Artwork() {
  return <ImageCoordinator>
    <div className="row">{['flower','layers'].map(mode=><Image key={mode} src={`../assets/${mode}.svg`}
      alt={mode} UNSAFE_style={{width:92,height:76,objectFit:'contain'}}/>)}</div>
  </ImageCoordinator>;
}
function Empty() {
  return <IllustratedMessage>
    <img style={{gridArea:'illustration',justifySelf:'center'}} width="80" height="64" alt="" src="../assets/leaf.svg"/>
    <Heading>No favorites</Heading>
    <Content>Star a project to find it here.</Content>
  </IllustratedMessage>;
}
function Loading() {
  const [loading,setLoading] = useState(true);
  return <div className="stack">
    <Skeleton isLoading={loading}><Badge variant="positive">Ready for review</Badge></Skeleton>
    <ActionButton onPress={()=>setLoading(!loading)}>{loading ? 'Reveal' : 'Load again'}</ActionButton>
  </div>;
}
function Placeholders() {
  return <CardView aria-label="Loading projects" size="XS" UNSAFE_style={{width:240,height:135}}>
    <SkeletonCollection>{()=><Badge>Project</Badge>}</SkeletonCollection>
  </CardView>;
}
function Summary() {
  return <div className="stack">
    <Header><Heading level={2}>Project summary</Heading></Header>
    <Content><Text>Six files are ready to export.</Text></Content>
    <Footer><Text>Last edited today</Text></Footer>
  </div>;
}
function Preferences() {
  const [dark,setDark] = useState(true);
  return <Provider colorScheme={dark?'dark':'light'} background="base" UNSAFE_style={{padding:18,borderRadius:12}}>
    <div className="stack"><LabeledValue label="Theme" value={dark?'Dark':'Light'}/>
      <ActionButton onPress={()=>setDark(!dark)}>Switch theme</ActionButton></div>
  </Provider>;
}
function Shortcut() {
  return <div>Save document <CenterBaseline><Keyboard>Ctrl + S</Keyboard></CenterBaseline></div>;
}
function FilePicker() {
  const [name,setName] = useState('No file selected');
  return <div className="stack">
    <FileTrigger onSelect={files=>setName(files?.[0]?.name || 'No file selected')}>
      <Button>Select a file</Button>
    </FileTrigger>
    <output>{name}</output>
    <small>Only the name is displayed. No upload.</small>
  </div>;
}
function Drop() {
  const [filled,setFilled] = useState(false);
  return <div className="stack">
    <div draggable onDragStart={event=>event.dataTransfer.setData('text/plain','Palette')}>
      <DragPreview items={[{'text/plain':'Palette'}]}/>
    </div>
    <DropZone aria-label="Drop text" isFilled={filled} UNSAFE_style={{width:220,height:94}}
      getDropOperation={types=>types.has('text/plain') ? 'copy' : 'cancel'} onDrop={()=>setFilled(true)}>
      <Text>{filled ? 'Text received' : 'Drop text here'}</Text>
    </DropZone>
    {filled && <ActionButton onPress={()=>setFilled(false)}>Reset</ActionButton>}
  </div>;
}
export default {
  Avatar:Team, AvatarGroup:Team, Badge:State, StatusLight:State, NotificationBadge:Inbox,
  Image:Artwork, ImageCoordinator:Artwork, IllustratedMessage:Empty, Skeleton:Loading,
  SkeletonCollection:Placeholders, Header:Summary, Content:Summary, Text:Summary, Heading:Summary,
  Footer:Summary, Provider:Preferences, LabeledValue:Preferences, Keyboard:Shortcut,
  CenterBaseline:Shortcut, FileTrigger:FilePicker, DropZone:Drop, DragPreview:Drop
};
