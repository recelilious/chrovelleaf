// SPDX-License-Identifier: Apache-2.0
import React, {useState} from 'react';
import {Button} from '@react-spectrum/s2/Button';
import {ButtonGroup} from '@react-spectrum/s2/ButtonGroup';
import {Switch} from '@react-spectrum/s2/Switch';
import {Slider} from '@react-spectrum/s2/Slider';

function Save({settings}) {
  const [saved, setSaved] = useState(null);
  const {children='Save changes',variant='accent',staticColor,...props}=settings || {};
  return <ButtonGroup>
    <Button variant="secondary" fillStyle="outline" staticColor={staticColor || undefined}
      onPress={()=>setSaved(null)}>Reset</Button>
    <Button {...props} variant={variant} staticColor={staticColor || undefined}
      aria-label={children?undefined:'Save changes'} onPress={()=>setSaved(children)}>{saved===children?'Saved':children}</Button>
  </ButtonGroup>;
}
function Preferences({settings}) {
  const {children='Auto-update',isEmphasized=true,...props}=settings || {};
  return <div className="stack">
    <Switch isEmphasized defaultSelected>Notifications</Switch>
    <Switch {...props} aria-label={children?undefined:'Auto-update'} isEmphasized={isEmphasized}>{children}</Switch>
  </div>;
}
function Volume() {
  return <Slider label="Volume" defaultValue={65} formatOptions={{style:'unit',unit:'percent'}}/>;
}

export default {Button:Save, ButtonGroup:Save, Switch:Preferences, Slider:Volume};
