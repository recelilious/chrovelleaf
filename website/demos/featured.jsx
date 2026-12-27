// SPDX-License-Identifier: Apache-2.0
import React, {useState} from 'react';
import {Button} from '@react-spectrum/s2/Button';
import {ButtonGroup} from '@react-spectrum/s2/ButtonGroup';
import {Switch} from '@react-spectrum/s2/Switch';
import {Slider} from '@react-spectrum/s2/Slider';

function Save() {
  const [saved, setSaved] = useState(false);
  return <ButtonGroup>
    <Button variant="secondary" fillStyle="outline" onPress={()=>setSaved(false)}>Reset</Button>
    <Button variant="accent" onPress={()=>setSaved(true)}>{saved ? 'Saved' : 'Save changes'}</Button>
  </ButtonGroup>;
}
function Preferences() {
  return <div className="stack">
    <Switch isEmphasized defaultSelected>Notifications</Switch>
    <Switch isEmphasized>Auto-update</Switch>
  </div>;
}
function Volume() {
  return <Slider label="Volume" defaultValue={65} formatOptions={{style:'unit',unit:'percent'}}/>;
}

export default {Button:Save, ButtonGroup:Save, Switch:Preferences, Slider:Volume};
