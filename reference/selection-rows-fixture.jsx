import React from 'react';
import {Checkbox} from '@react-spectrum/s2/Checkbox';
import {CheckboxGroup} from '@react-spectrum/s2/CheckboxGroup';
import {Radio, RadioGroup} from '@react-spectrum/s2/RadioGroup';
import {Switch} from '@react-spectrum/s2/Switch';

export function SelectionRows({width, theme}) {
  const fill = {UNSAFE_style: {width: '100%'}};
  return <main style={{width, background: theme === 'dark' ? '#111111' : '#ffffff'}}>
    <div data-row="checkbox">
      <Checkbox {...fill} defaultSelected description={<span data-part="help">Only applies to devices on this account.</span>}>
        <span data-part="label">Keep preferences on every device</span>
      </Checkbox>
    </div>
    <div data-row="switch">
      <Switch {...fill} defaultSelected isInvalid errorMessage={<span data-part="help">Choose a channel to continue setup.</span>}>
        <span data-part="label">Pause all notifications during meetings</span>
      </Switch>
    </div>
    <div data-row="radio">
      <RadioGroup {...fill} aria-label="Delivery" defaultValue="digest">
        <Radio {...fill} value="digest" description={<span data-part="help">One message arrives each morning.</span>}>
          <span data-part="label">Send a daily summary by email</span>
        </Radio>
      </RadioGroup>
    </div>
    <div data-row="checkbox-group">
      <CheckboxGroup {...fill} isRequired defaultValue={['email']}
        label={<span data-part="caption">Notification channels for this account</span>}
        description={<span data-part="group-help">Choose channels that work on all of your devices.</span>}>
        <Checkbox value="email" description={<span data-part="item-help">Uses the address in your profile.</span>}>
          <span data-part="label">Send notifications by email</span>
        </Checkbox>
        <Checkbox value="text" isDisabled><span data-part="second">Send text messages</span></Checkbox>
      </CheckboxGroup>
    </div>
    <div data-row="radio-group">
      <RadioGroup {...fill} isInvalid defaultValue="daily"
        label={<span data-part="caption">Delivery frequency for grouped summaries</span>}
        errorMessage={<span data-part="group-help">Pick an available schedule before continuing.</span>}>
        <Radio value="daily" description={<span data-part="item-help">One message arrives each morning.</span>}>
          <span data-part="label">Send the daily email summary</span>
        </Radio>
        <Radio value="weekly"><span data-part="second">Send the weekly email summary</span></Radio>
      </RadioGroup>
    </div>
  </main>;
}
