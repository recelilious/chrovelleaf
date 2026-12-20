// SPDX-License-Identifier: Apache-2.0
export function compareTarget(phase, key, chromium, native) {
  if (chromium !== 'Document boundary') return chromium === native ? 'matched' : 'different';

  if (phase === 'second' && key !== 'ArrowDown') {
    const wrapTarget = key === 'Tab' ? 'Before' : 'After';
    return native === wrapTarget ? 'native window wrap' : 'different';
  }

  return native === 'No focused child' ? 'boundary' : 'different';
}
