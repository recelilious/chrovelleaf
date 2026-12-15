// Curated observations over the locked S2 package. The generator resolves these anchors.
import actionEvidence from './actions-platforms.json' with {type: 'json'};

export const entries = [];

const add = records => entries.push(...Object.entries(records));
const opts = specs => specs.split(' ');
const states = names => names.split(' ');
const passive = (detail, anchor = null) => ['none', anchor, detail];
const action = (anchor, detail) => ['documented', anchor, detail];
const delegated = (anchor, detail) => ['delegated', anchor, detail];
const spectrum = (anchor, detail) => ['spectrum', anchor, detail];
const context = (anchor, detail) => ['inherited', anchor, detail];
const unstyled = detail => ['none', null, detail];
const contextualSize = (anchor, detail) => ['inherited', anchor, detail];
const intrinsicSize = (anchor, detail) => ['intrinsic', anchor, detail];
const part = (parent, data) => ({kind: 'part', parent, ...data});
const helper = data => ({kind: 'helper', ...data});
const transferVerification = Object.fromEntries(
  ['windows-winit', 'linux-wslg-wayland', 'linux-wslg-xwayland'].map(target => [target, {
    status: 'compared',
    evidence: ['docs/transfer.md#local-platform-evidence', 'docs/transfer.md#per-state-pixel-comparison',
      'docs/transfer.md#known-differences']
  }])
);
const navigationVerification = (standalone = false, details = []) => Object.fromEntries([
  ['windows-winit', 'windows-verification'],
  ['linux-wslg-wayland', 'wslg-verification'],
  ['linux-wslg-xwayland', 'wslg-verification']
].map(([target, anchor]) => [target, {
  status: standalone ? 'behavior-tested' : 'compared',
  evidence: [`docs/navigation-verification.md#${anchor}`, 'docs/navigation-verification.md#known-differences', ...details]
}]));
const sideNavMotionEvidence = ['docs/navigation-verification.md#sidenavpanel-motion'];
const tablesVerification = (status, observation) => Object.fromEntries([
  ['windows-winit', 'windows-evidence'],
  ['linux-wslg-wayland', 'wslg-wayland-evidence'],
  ['linux-wslg-xwayland', 'wslg-xwayland-evidence']
].map(([target, anchor]) => [target, {
    status,
    evidence: ['docs/tables-verification.md#' + anchor, 'research/tables-evidence.json',
      'docs/tables-verification.md#known-differences', observation]
}]));
const actionVerification = name => {
  const {status, observation} = actionEvidence.controls[name];
  const lifecycle = name === 'ActionBar' ? actionEvidence.collectionLifecycle.platforms : {};
  const anchorAndMotion = name === 'ActionBar' ? actionEvidence.collectionAnchorAndMotion.platforms : {};
  const accessibility = name === 'ActionBar' ? actionEvidence.collectionAccessibility.platforms : {};
  const tabEntry = actionEvidence.actionGroupTabEntry;
  const tabPlatforms = tabEntry.controls.includes(name) ? tabEntry.platforms : {};
  const segmentCommit = actionEvidence.segmentSelectionCommit;
  const commitPlatforms = segmentCommit.controls.includes(name) ? segmentCommit.platforms : {};
  const segmentGeometry = actionEvidence.segmentIndicatorGeometry;
  const geometryPlatforms = segmentGeometry.controls.includes(name) ? segmentGeometry.platforms : {};
  const toggleSelection = actionEvidence.toggleGroupSelectionParent;
  const togglePlatforms = toggleSelection.controls.includes(name) ? toggleSelection.platforms : {};
  const standaloneSegment = actionEvidence.standaloneSegmentSelection;
  const standalonePlatforms = standaloneSegment.controls.includes(name) ? standaloneSegment.platforms : {};
  const segmentSelectionParent = actionEvidence.segmentParentSelection;
  const segmentParentPlatforms = segmentSelectionParent.controls.includes(name) ? segmentSelectionParent.platforms : {};
  return Object.fromEntries(Object.entries(actionEvidence.platforms).filter(([, data]) => data.evidence)
    .map(([target, data]) => [target, {
      status,
      evidence: [data.evidence, 'docs/actions.md#known-differences', observation,
        ...(standalonePlatforms[target]?.status === 'passed' ? [standaloneSegment.evidence,
          'Queried the actual checked member of a downstream radio group assembled from standalone items.'] : []),
        ...(segmentParentPlatforms[target]?.status === 'passed' ? [segmentSelectionParent.evidence,
          'Queried the actual selected segment with held and fresh parent handles through host updates and user commits.'] : []),
        ...(togglePlatforms[target]?.status === 'passed' ? [toggleSelection.evidence,
          'Queried selected members through the stock provider and verified real focus after switching selection modes.'] : []),
        ...(geometryPlatforms[target]?.status === 'passed' ? [segmentGeometry.evidence,
          name === 'SegmentedControl' ? 'Compared item and indicator bounds, motion interruption and the live host reduced-motion toggle.'
            : 'Measured the native standalone part against the browser group item metrics.'] : []),
        ...(commitPlatforms[target]?.status === 'passed' ? [segmentCommit.evidence,
          'Verified unchanged and changed commit notifications, host rejection, silent writes and native provider actions.'] : []),
        ...(tabPlatforms[target]?.status === 'passed' ? [tabEntry.evidence,
          'The archived consumer matched initial directional Tab entry, retained focus, exit and immediate child keyboard handling.'] : []),
        ...(lifecycle[target]?.status === 'passed'
          ? ['The archived ListView composition retained its rendered ActionBar label and scroll inset through exit, reversed on reselection, and restored focus after dismissal.'] : []),
        ...(anchorAndMotion[target]?.status === 'passed'
          ? ['The archived Provider fixture verified the standalone 8 px offset, default exit under reduced motion, keyboard activation after the pointer clip, and the explicit host opt-out.'] : []),
        ...(accessibility[target]?.status === 'passed-with-observed-gap'
          ? ['The native provider invoked Copy during early exit, omitted the fully clipped buttons before dismissal, and rejected the stale action after removal. The Chromium Playwright snapshot retained both buttons at the late sample.'] : [])]
    }]));
};
const selectionEvidence = (status, extra = [], byTarget = {}) => Object.fromEntries(
  ['windows-winit', 'linux-wslg-wayland', 'linux-wslg-xwayland'].map(target => [target, {
    status,
    evidence: ['docs/selection-verification.md#observed-on-2026-12-02',
      ...(status === 'compared' ? ['docs/selection-verification.md#indicator-regression-check',
        'docs/selection-rows.md#observed-results'] : []),
      ...extra, ...(byTarget[target] ?? [])]
  }])
);

const collectionVerification = status => Object.fromEntries([
  ['windows-winit', 'windows-evidence'],
  ['linux-wslg-wayland', 'wslg-evidence'],
  ['linux-wslg-xwayland', 'wslg-evidence']
].map(([target, platform]) => [target, {
  status,
  evidence: ['docs/collections.md#' + platform, 'docs/collections.md#virtualization-evidence',
    'docs/collections.md#known-differences']
}]));

const overlayVerification = (status, moreEvidence = []) => ({
  'windows-winit': {
    status,
    evidence: ['docs/overlays.md#local-platform-evidence', 'docs/overlays.md#comparison-scope-and-known-differences',
      'docs/overlays.md#horizontal-overflow-and-focus-recovery', ...moreEvidence]
  },
  'linux-wslg-wayland': {
    status,
    evidence: ['docs/overlays.md#local-platform-evidence', 'docs/overlays.md#projected-wslg-diagnosis',
      'The frameless WSLg Wayland fixture passed. Decorated runs coincided with a Weston/RDP process crash.', ...moreEvidence]
  },
  'linux-wslg-xwayland': {
    status,
    evidence: ['docs/overlays.md#local-platform-evidence', 'docs/overlays.md#projected-wslg-diagnosis', ...moreEvidence]
  }
});
const indicatorVerification = Object.fromEntries(Object.entries({
  'windows-winit': 'windows',
  'linux-wslg-wayland': 'wslg-wayland',
  'linux-wslg-xwayland': 'wslg-xwayland'
}).map(([target, section]) => [target, {
  status: 'compared',
  evidence: [`docs/indicators-verification.md#${section}`, 'docs/indicators-verification.md#known-differences']
}]));

const menuPlatforms = {
  'windows-winit': 'windows-winit',
  'linux-wslg-wayland': 'fedora-wslg',
  'linux-wslg-xwayland': 'fedora-wslg',
};
const menuVerification = (status, observation, additionalEvidence = {}, commonEvidence = []) =>
  Object.fromEntries(Object.entries(menuPlatforms).map(([target, section]) => [target, {
    status,
    evidence: [`docs/menus-verification.md#${section}`, observation, ...(additionalEvidence[target] ?? []), ...commonEvidence],
  }]));
const deepMenuEvidence = ['docs/menus-verification.md#deep-submenu-comparison',
  'Keyboard and pointer paths opened five descendants with matching panel rectangles in LTR and RTL at both densities. Logical back and Escape restored each owning row.'];
const liveMenuOptionsEvidence = ['docs/menus-verification.md#in-place-picker-and-combobox-updates',
  'Enter and Tab left disabled or removed options uncommitted after an in-place model update.'];
const localizedMenuEvidence = ['docs/menus-verification.md#localized-option-matching',
  'Compared locale-sensitive visibility, punctuation, supplementary characters, editor focus, stable key commit and custom filtering in twenty-eight cases.'];
const windowsAsyncMenuEvidence = ['docs/menus-verification.md#editable-menu-loading-comparison',
  'Compared independently completed requests, delayed and empty presentation, active keys, append, and UI Automation loading semantics.'];
const wslgAsyncMenuEvidence = ['docs/menus-verification.md#editable-menu-loading-comparison',
  'Compared independent request completions and paging visibility in the archived client. Verified eleven AT-SPI loading and completed stages.'];
const editableMenuViewportEvidence =
  'Observed bounded native row realization through opening, scrolling and committing distant options, up to 16,384 options with headings and disabled rows.';
const editableMenuModelEvidence =
  'Compared release archive source reads at 2,048 and 16,384 options with default and host matching, same-model edits, stale model notifications and stable selection.';

const publicPartEvidence = (verification, anchor, status) => Object.fromEntries(
  Object.entries(verification).map(([target, cell]) => [target, {
    ...cell,
    status: status ?? cell.status,
    evidence: [...cell.evidence, 'docs/public-part-comparisons.md#' + anchor]
  }])
);
const menuPartVerification = (observation, commonEvidence, additionalEvidence) =>
  publicPartEvidence(menuVerification('compared', observation, additionalEvidence, commonEvidence), 'menu-results');

const cardsVerification = observation => ({
  'windows-winit': {
    status: 'compared',
    evidence: ['docs/cards.md#platform-results', `The Windows winit/software comparison checked ${observation}.`]
  },
  'linux-wslg-wayland': {
    status: 'compared',
    evidence: ['docs/cards.md#platform-results', `The frameless WSLg Wayland winit/software fixture checked ${observation}.`]
  },
  'linux-wslg-xwayland': {
    status: 'compared',
    evidence: ['docs/cards.md#platform-results', `The WSLg XWayland winit/software fixture checked ${observation}.`]
  }
});
const cardViewVerification = cardsVerification('responsive widths, keyboard range, stable selection on reorder and resize, and load-more deduplication');
for (const {evidence} of Object.values(cardViewVerification)) {
  evidence.push('docs/cards.md#measured-reflow-comparison',
    'The measured grid and waterfall trace checked late image and title reflow, retained scroll and key state, and spatial navigation after changing column count.');
}
const numericVerification = observation => Object.fromEntries(Object.entries({
  'windows-winit': 'windows-winit',
  'linux-wslg-wayland': 'wslg-wayland',
  'linux-wslg-xwayland': 'wslg-xwayland'
}).map(([target, section]) => [target, {
  status: 'compared',
  evidence: [`docs/numbers-verification.md#${section}`, 'docs/numbers-verification.md#known-differences',
    'docs/numbers-verification.md#external-archive-acceptance', observation]
}]));

const contentVerification = (windows, wslg, observation, windowsOnly) => ({
  'windows-winit': {
    status: windows,
    evidence: ['docs/content-verification.md#reference-and-windows-comparison', observation, ...(windowsOnly ? [windowsOnly] : [])]
  },
  'linux-wslg-wayland': {
    status: wslg,
    evidence: ['docs/content-verification.md#fedora-wslg', 'docs/content-verification.md#differences-and-platform-evidence',
      'The frameless example launched. The decorated window repeatedly disconnected.', observation]
  },
  'linux-wslg-xwayland': {
    status: wslg,
    evidence: ['docs/content-verification.md#fedora-wslg', 'docs/content-verification.md#differences-and-platform-evidence', observation]
  }
});

const textFieldVerification = (status, observation, windowsOnly = []) => {
  const records = ['docs/text-fields-verification.md#results', 'docs/text-fields-contract.md', observation];
  const pixels = status === 'compared' ? ['research/text-fields-comparison.json'] : [];
  return {
    'windows-winit': {status, evidence: [...records, ...pixels, 'research/text-fields-browser.json', ...windowsOnly]},
    'linux-wslg-wayland': {status, evidence: [...records, ...pixels,
      'Directed input and software-rendered captures passed. One rerun reported a compositor disconnect on exit.']},
    'linux-wslg-xwayland': {status, evidence: [...records, ...pixels,
      'The separate X11 build ran on the WSLg server advertising XWAYLAND.']}
  };
};
const formReaderEvidence = [
  'Isolated NVDA verified the localized Title error, restored help and the Notes error in pinned Chromium and both packaged Windows modes.',
  'docs/form-validation-reader.md#observed-windows-endpoints',
  'The prepared Windows adapter publishes validity and the live description in the real editor focus event and preserves repeat, correction and reset behavior.',
  'docs/form-first-invalid-status.md#observed-focus-and-validity',
];
const formValidationEvidence = (verification, observation) => Object.fromEntries(
  Object.entries(verification).map(([platform, result]) => {
    const section = platform === 'windows-winit' ? 'windows-uia' : 'fedora-wslg-at-spi';
    return [platform, {...result, evidence: [...result.evidence, `docs/form-validation-verification.md#${section}`, observation]}];
  })
);
const identityVerification = (status, observation) => ({
  'windows-winit': {
    status,
    evidence: ['docs/identity.md#locked-evidence', 'docs/identity-verification.md#platform-results', observation]
  },
  'linux-wslg-wayland': {
    status,
    evidence: ['docs/identity-verification.md#fedora-wslg', 'docs/identity-verification.md#platform-results', observation]
  },
  'linux-wslg-xwayland': {
    status,
    evidence: ['docs/identity-verification.md#fedora-wslg', 'docs/identity-verification.md#platform-results', observation]
  }
});

const disclosurePlatforms = ['windows-winit', 'linux-wslg-wayland', 'linux-wslg-xwayland'];
const disclosureVerification = (observation, {windowsOnly, additionalEvidence = []} = {}) => Object.fromEntries(
  disclosurePlatforms.map(platform => [platform, {
    status: 'compared',
    evidence: ['docs/disclosure-verification.md#named-disclosure-and-tab-parts', observation, ...additionalEvidence,
      ...(platform === 'windows-winit' && windowsOnly ? [windowsOnly] : [])]
  }])
);

const accordionPartsVerification = observation => Object.fromEntries(
  disclosurePlatforms.map(platform => [platform, {
    status: 'compared',
    evidence: ['docs/disclosure-verification.md#accordion-header-and-panel-comparison', observation]
  }])
);

const pickerPopupTimes = 'docs/picker-popup-time-verification.md#desktop-results';
const pickerDateTimeBounds = 'docs/picker-date-time-bounds-verification.md#desktop-results';
const dateVerification = (observation, ...evidence) => ({
  'windows-winit': {
    status: 'compared', evidence: ['docs/dates-verification.md#windows-results',
      'docs/dates-verification.md#known-differences', 'research/dates-windows-comparison.json', observation, ...evidence]
  },
  'linux-wslg-wayland': {
    status: 'compared', evidence: ['docs/dates-verification.md#wslg-results',
      'research/dates-wslg-comparison.json', 'Fedora 44 Wayland client with winit software rendering.', observation, ...evidence]
  },
  'linux-wslg-xwayland': {
    status: 'compared', evidence: ['docs/dates-verification.md#wslg-results',
      'research/dates-wslg-comparison.json', 'Fedora 44 X11 client on the WSLg XWAYLAND server.', observation, ...evidence]
  }
});

add({
  Accordion: {
    verification: disclosureVerification('Compared controlled keys and exact callback payloads in single and multiple modes. Pointer input on disabled B emitted no new keys.'),
    size: 'AccordionProps.size', options: opts('AccordionProps.density AccordionProps.isQuiet AccordionProps.allowsMultipleExpanded'),
    states: states('expandedKeys isDisabled'),
    interaction: action('<DisclosureGroup', 'Tracks expanded item keys and passes single or multiple expansion and disabled state to the group.'),
    uses: ['AccordionItem', 'DisclosureGroup'],
    delegates: [['react-aria-components/DisclosureGroup', 'Group keyboard and focus management, controlled key update timing, and accessibility relationships.', '<DisclosureGroup']],
    theme: context('<DisclosureGroup', 'The group supplies item density, size and quiet styling through Disclosure context.')
  },
  AccordionItem: part('Accordion', {
    verification: disclosureVerification('Compared each named item group and its own body. C replaced A in single mode and kept A open in multiple mode. Disabled B stayed closed.'),
    size: 'AccordionItemProps.size', options: opts('AccordionItemProps.density AccordionItemProps.isQuiet'),
    states: states('isExpanded isDisabled isFocusVisibleWithin'),
    interaction: action('return <Disclosure ', 'Forwards per-item expansion state and changes to Disclosure. The title supplies the activation target within an optional header.'),
    uses: ['Accordion', 'Disclosure', 'AccordionItemHeader', 'AccordionItemPanel'],
    inherits: [['Disclosure', 'Underlying expansion and accessibility semantics for the accordion item.']],
    theme: context('return <Disclosure ', 'Inherits Disclosure chrome, including quiet presentation.')
  }),
  AccordionItemHeader: part('AccordionItem', {
    verification: accordionPartsVerification(
      'Compared centered accessory bounds, painted keyboard focus and disabled ink. Tab and pointer input reached the accessory independently of the title.'),
    size: contextualSize('return <DisclosureHeader', 'Inherits header layout and accessory action size from the disclosure context.'),
    interaction: passive('Wraps the disclosure title and optional trailing actions.', 'return <DisclosureHeader'),
    uses: ['AccordionItem', 'DisclosureHeader', 'AccordionItemTitle'],
    theme: context('return <DisclosureHeader', 'DisclosureHeader supplies layout and sizes for accessory actions.')
  }),
  AccordionItemPanel: part('AccordionItem', {
    verification: accordionPartsVerification(
      'Compared clipped paint through collapse and reversal, exposed and outside pointer hits, focus while closing, and immediate body exclusion on reduced-motion host close.'),
    size: contextualSize('return <DisclosurePanel', 'Inherits item size for panel padding.'),
    options: opts('AccordionItemPanelProps.role'), states: [['isExpanded', ['src/Disclosure.tsx', 'isExpanded']]],
    interaction: action('return <DisclosurePanel', 'Supplies the labelled group or region that follows item expansion and makes its children available.'),
    uses: ['AccordionItem', 'DisclosurePanel'],
    inherits: [['DisclosurePanel', 'Visibility, focusability and accessible relationships as expansion changes.']],
    theme: context('return <DisclosurePanel', 'Uses Disclosure panel geometry and child styling.')
  }),
  AccordionItemTitle: part('AccordionItemHeader', {
    verification: disclosureVerification('Compared each named title button’s enabled and expanded state, Enter and Space, disabled Tab and pointer input, and an arrow that leaves focus in place.'),
    size: contextualSize('return <DisclosureTitle', 'Inherits item size and density for the heading and trigger.'),
    options: opts('AccordionItemTitleProps.level'),
    states: [['isExpanded', ['src/Disclosure.tsx', 'chevronStyles({isExpanded, isRTL})']]],
    interaction: action('return <DisclosureTitle', 'Provides the heading and trigger button that toggles the accordion item.'),
    uses: ['AccordionItemHeader', 'DisclosureTitle'],
    inherits: [['DisclosureTitle', 'Toggle activation, keyboard focus and expansion event ordering.']],
    theme: context('return <DisclosureTitle', 'Inherits the heading, focus ring and chevron styling from DisclosureTitle.')
  }),
  ActionBar: {
    verification: actionVerification('ActionBar'),
    options: opts('ActionBarProps.isEmphasized'), states: states('selectedItemCount isEntering isExiting isOpen'),
    interaction: action('onClearSelection?.()', 'Shows contextual actions while the selection has items. The clear control calls onClearSelection and the previous selection count remains available during dismissal.'),
    uses: ['ActionButtonGroup', 'CloseButton'],
    theme: spectrum('#isEmphasized', 'Selection bar uses emphasized or regular surfaces with transition styles.')
  },
  ActionButton: {
    verification: actionVerification('ActionButton'),
    size: 'ActionButtonStyleProps.size', options: opts('ActionButtonStyleProps.staticColor ActionButtonStyleProps.isQuiet'),
    states: states('isHovered isPressed isFocusVisible isDisabled isPending isProgressVisible'),
    interaction: action('#usePendingState', 'Renders a press transform and shows progress after one second continuously pending.'),
    uses: ['ProgressCircle', 'pressScale', ['Button', "'./Button'"]],
    delegates: [['react-aria-components/Button', 'Press sequence across mouse, touch, keyboard and virtual activation, pending input suppression, and event order.']],
    theme: spectrum('isStaticColor:', 'Regular and quiet treatments use neutral roles with static black, white or auto overlays.')
  },
  ActionButtonGroup: {
    verification: publicPartEvidence(actionVerification('ActionButtonGroup'), 'action-and-selection-groups'),
    size: 'ActionButtonGroupProps.size', options: opts('ActionButtonGroupProps.density ActionButtonGroupProps.isQuiet ActionButtonGroupProps.isJustified ActionButtonGroupProps.staticColor ActionButtonGroupProps.orientation'),
    states: states('isDisabled'),
    interaction: action('ActionButtonGroupContext.Provider', 'Supplies layout, size and disabled context to child action buttons. Their ordinary press behavior remains on the child controls.'),
    uses: [['ActionButton', ['src/ActionButton.tsx', '#ActionButtonGroupContext']]],
    theme: context('ActionButtonGroupContext.Provider', 'Group presentation is applied through child density, quiet mode and static colors.')
  },
  ActionMenu: {
    verification: menuPartVerification('Pointer activation opened the overflow menu, emitted Edit and returned focus to the overflow trigger.'),
    size: 'ActionButton:ActionButtonStyleProps.size',
    options: opts('ActionMenuProps.menuSize Menu:MenuTriggerProps.align Menu:MenuTriggerProps.direction Menu:MenuTriggerProps.shouldFlip ActionButton:ActionButtonStyleProps.isQuiet'),
    states: states('isOpen isDisabled disabledKeys'),
    interaction: action('<MenuTrigger', 'An overflow icon button opens a menu, passing open state, placement and selection policy to menu primitives.'),
    uses: ['ActionButton', 'MenuTrigger', 'Menu'],
    inherits: [['MenuTrigger', 'Open, dismiss and focus order for the overflow trigger.'], ['Menu', 'Menu focus navigation and action ordering.']],
    theme: context('<ActionButton', 'ActionButton supplies trigger treatment and Menu supplies the overlay palette.')
  },
  AlertDialog: {
    verification: overlayVerification('compared', ['docs/modal-provider-isolation.md#observed-results']),
    size: 'AlertDialogProps.size', options: opts('AlertDialogProps.variant AlertDialogProps.autoFocusButton'),
    states: states('isPrimaryActionDisabled isSecondaryActionDisabled'),
    interaction: action('#autoFocusButton', 'Configures which of the displayed actions receives autofocus and wires cancel, primary and optional secondary callbacks.'),
    uses: ['Dialog', 'Button', 'ButtonGroup', 'Heading', 'Content'],
    inherits: [['Dialog', 'Modal focus containment and restoration after choosing an action.'], ['Button', 'Press and callback ordering for the chosen action.']],
    theme: spectrum('#variant', 'Uses a dialog surface, severity-dependent icon and action-button treatment.')
  },
  Avatar: {
    verification: identityVerification('compared', 'Decoded and empty avatar centers, round clipping, and large-avatar paint were sampled.'),
    size: 'AvatarProps.size', options: opts('AvatarProps.isOverBackground'),
    states: states('isOverBackground isLarge isLH'),
    interaction: passive('Displays identity imagery with text alternative and size-derived presentation.'),
    theme: spectrum('#isOverBackground', 'Changes the border treatment over backgrounds and derives geometry from the avatar size.')
  },
  AvatarGroup: {
    verification: identityVerification('compared', 'Avatar centers, overlap and mirrored order passed after aligning the right edge of the RTL group.'),
    size: 'AvatarGroupProps.size',
    states: states('isOverBackground'),
    interaction: passive('Provides a labelled group and shared avatar sizing and background treatment.'),
    uses: ['Avatar'],
    theme: context('AvatarContext', 'Overlapping images get a shared treatment via Avatar context.')
  },
  Badge: {
    verification: identityVerification('compared', 'S through XL, neutral bold, informative outline, cinnamon subtle and transparent named outlines were sampled.'),
    size: 'BadgeStyleProps.size', options: opts('BadgeStyleProps.variant BadgeStyleProps.fillStyle BadgeStyleProps.overflowMode'),
    states: states('isTextOnly'),
    interaction: passive('Displays label and optional icon content with wrapping or truncation.'),
    uses: ['Text'],
    theme: spectrum('backgroundColor:', 'Semantic and named-color variants use bold, subtle or outline palettes.')
  },
  Breadcrumbs: {
    verification: navigationVerification(false, ['docs/navigation-verification.md#breadcrumbs-intrinsic-overflow',
      'Compared the arrow openers, disabled group, Escape focus and Enter after the folder disappears. Measured cold and resized folder keys independently.',
      'The archived consumer matched 88 same-font RTL width samples and 40 keyboard cases.',
      'The archived consumer matched 48 host font lifecycle profiles, including partial and later batches, folder membership, activation and focus, and width, height and collection count invalidation.',
      'Compared 2,542 inline boxes and 376 directed hits per host with the same fonts. Folder hit boundaries and vertical box coordinates matched.',
      'Compared 28 current-caption profiles with visible overflow, host and ancestor clips, adjacent hit targets and Tab traversal. Standalone Breadcrumb retained its width constraint.']),
    size: 'BreadcrumbsStyleProps.size', options: opts('BreadcrumbsStyleProps.isDisabled'),
    states: states('isDisabled isMenu'),
    interaction: action('#useResizeObserver', 'Measures space and collapses ancestor breadcrumbs into an overflow menu while keeping the current item visible.'),
    uses: ['Breadcrumb', 'ActionButton', 'Menu', 'MenuItem', 'MenuTrigger'],
    delegates: [['react-aria-components/Breadcrumbs', 'Navigation semantics, current item constraints and accessible links.']],
    theme: spectrum('#isMenu', 'Separators and overflow use the navigation text and action-button treatment.')
  },
  Breadcrumb: part('Breadcrumbs', {
    verification: navigationVerification(false, ['docs/navigation-verification.md#breadcrumbs-intrinsic-overflow',
      'Compared disabled rows, skipped middle rows in both directions and retained selection across resize.']),
    size: contextualSize('#BreadcrumbsStyleProps', 'Item and separator styling follow the Breadcrumbs size.'),
    states: states('isCurrent isDisabled isHovered isFocusVisible isPressed'),
    interaction: action('#isCurrent', 'Renders the current destination differently from navigable ancestors and participates in overflow rendering.'),
    uses: ['Breadcrumbs', 'Text'],
    delegates: [['react-aria-components/Link', 'Link navigation, keyboard activation and press event sequencing.']],
    theme: spectrum('#isCurrent', 'Current and ancestor items have distinct text treatments with hover and focus styling.')
  }),
  Button: {
    verification: {
      'windows-winit': {status: 'compared', evidence: ['docs/button.md#windows-verification', 'docs/button.md#known-differences']},
      'linux-wslg-wayland': {status: 'compared', evidence: ['docs/button.md#wslg-verification', 'docs/button.md#known-differences']},
      'linux-wslg-xwayland': {status: 'compared', evidence: ['docs/button.md#wslg-verification', 'docs/button.md#known-differences']}
    },
    size: 'ButtonStyleProps.size', options: opts('ButtonStyleProps.variant ButtonStyleProps.fillStyle ButtonStyleProps.staticColor'),
    states: states('isDisabled isHovered isPressed isFocusVisible isPending isProgressVisible'),
    interaction: action('}, 1000);', 'Adds a press transform. The progress indicator appears after one second of continuous pending state and its timer is cleared when pending ends.'),
    uses: ['ProgressCircle', 'pressScale'],
    delegates: [['react-aria-components/Button', 'Pointer cancellation and keyboard or virtual press ordering, pending suppression and accessibility announcements.']],
    theme: spectrum('#isStaticColor', 'Variant and fill style define button colors. A static overlay palette can be opted in.')
  },
  LinkButton: {
    verification: actionVerification('LinkButton'),
    size: 'ButtonStyleProps.size', options: opts('ButtonStyleProps.variant ButtonStyleProps.fillStyle ButtonStyleProps.staticColor'),
    states: [['isHovered', '#isHovered'], ['isPressed', '#isPressed'], ['isFocusVisible', '#isFocusVisible']],
    interaction: action('#LinkButtonProps', 'Uses button presentation with link behavior and an href supplied through the link props.'),
    uses: ['pressScale'],
    delegates: [['react-aria-components/Link', 'Link routing, keyboard activation, pointer sequencing and modifier handling.']],
    theme: spectrum('#ButtonStyleProps', 'Shares button variant, fill style and static overlay palettes.')
  },
  ButtonGroup: {
    verification: actionVerification('ButtonGroup'),
    size: 'ButtonGroupStyleProps.size', options: opts('ButtonGroupStyleProps.orientation ButtonGroupStyleProps.align'),
    states: states('isDisabled isHidden'),
    interaction: action('#useResizeObserver', 'Provides shared disabled and size settings and switches horizontal layout when available width is insufficient.'),
    uses: [['Button', '#ButtonContext'], ['LinkButton', '#LinkButtonContext']],
    theme: context('#ButtonContext', 'Supplies geometry and state defaults to button-family children.')
  },
  Calendar: {
    verification: dateVerification('Matched the sampled leap-day navigation and commit. Compared idle light/dark and unavailable-date keyboard focus.'),
    size: intrinsicSize('visibleMonths?:', 'Layout follows the number of visible months and the fixed cell grid.'),
    options: opts('CalendarProps.visibleMonths'),
    states: states('isSelected isUnavailable isToday isOutsideMonth isDisabled isFocusVisible isInvalid isSelectionStart isSelectionEnd'),
    interaction: action('#CalendarCell', 'Renders date cells, month paging buttons and multi-month layouts. Cell treatment distinguishes current, unavailable and selected dates.'),
    uses: ['ActionButton'],
    delegates: [['react-aria-components/Calendar', 'Locale-dependent calendar navigation, date selection variants, keyboard grid movement and announcements.']],
    theme: spectrum('#selectionBackgroundStyles', 'Distinguishes selection fill, disabled text, focus and range boundaries.')
  },
  Card: {
    verification: cardsVerification('standard preview geometry and pixels, selection stroke, focus ring and separate primary and nested callbacks'),
    size: 'CardProps.size', options: opts('CardProps.variant CardProps.density'),
    states: states('isHovered isFocusVisible isSelected isPressed isDisabled isSkeleton'),
    interaction: action('#isCardView', 'Changes card presentation inside CardView and offers a selection indicator in selectable collections.'),
    uses: [['CardView', '#isCardView'], 'CardPreview', 'Checkbox', ['Content', '#ContentContext'], ['Text', '#TextContext']],
    delegates: [['react-aria-components/GridList', 'Selection toggling, focus movement, link activation and press ordering when used as a collection item.']],
    theme: spectrum('#isQuiet', 'Uses card surface variants with selection, hover, disabled and focus styling.')
  },
  AssetCard: {
    verification: cardsVerification('the square contained preview and letterbox fill'),
    size: 'CardProps.size', options: opts('CardProps.variant'),
    states: states('isHovered isFocusVisible isSelected isDisabled'),
    interaction: action('#AssetCardProps', 'Specializes card slots and layout for asset imagery while retaining Card behavior.'),
    uses: ['Card', 'CardPreview'],
    inherits: [['Card', 'Collection selection, focus and card action semantics.']],
    theme: context('#AssetCardProps', 'Uses the Card palette with asset preview treatment.')
  },
  UserCard: {
    verification: cardsVerification('the 3:1 banner and overlapping 64 px avatar'),
    size: 'CardProps.size', options: opts('UserCardProps.variant'),
    states: states('isHovered isFocusVisible isSelected isDisabled'),
    interaction: action('#UserCardProps', 'Specializes Card presentation for an avatar, preview and user content.'),
    uses: ['Card', 'Avatar', 'CardPreview'],
    inherits: [['Card', 'Collection selection, focus and card action semantics.']],
    theme: context('#UserCardProps', 'Uses Card presentation with the primary, secondary and tertiary variants.')
  },
  ProductCard: {
    verification: cardsVerification('the 5:1 banner and overlapping 40 px thumbnail'),
    size: 'CardProps.size', options: opts('ProductCardProps.variant'),
    states: states('isHovered isFocusVisible isSelected isDisabled'),
    interaction: action('#ProductCardProps', 'Specializes Card layout around a product preview and thumbnail.'),
    uses: ['Card', 'CardPreview', 'Image'],
    inherits: [['Card', 'Collection selection, focus and card action semantics.']],
    theme: context('#ProductCardProps', 'Uses Card presentation with the primary, secondary and tertiary variants.')
  },
  CardPreview: part('Card', {
    verification: cardsVerification('preview height through loading and failure'),
    size: contextualSize('preview({size, isQuiet', 'Derives clipping and preview geometry from Card size.'),
    states: states('isQuiet isHovered isFocusVisible isSelected isPressed isCheckboxSelection'),
    interaction: action('isQuiet && <SelectionIndicator', 'Clips card media and renders selected and press treatments on a quiet card preview. Includes the selection checkbox when applicable.'),
    uses: ['Card', 'Image'],
    theme: context('#CardPreviewProps', 'Preview geometry follows card treatment and its supplied content.')
  }),
  CollectionCardPreview: part('Card', {
    verification: cardsVerification('the four-image lead cell and height changes with three and five images'),
    size: contextualSize('collection({size})', 'The card size sets gap in the preview image grid.'),
    interaction: passive('Arranges preview children as a collection preview in a card.'),
    uses: ['Card', 'CardPreview'],
    theme: context('#CollectionCardPreview', 'Uses preview layout and the parent card surface.')
  }),
  CardView: {
    verification: cardViewVerification,
    size: 'CardViewProps.size', options: opts('CardViewProps.layout CardViewProps.density CardViewProps.variant CardViewProps.selectionStyle'),
    states: states('isLoading loadingState isEmpty isFocusVisible'),
    interaction: action('#renderActionBar', 'Lays out responsive grid or waterfall cards and connects lazy loading and an optional selection action bar.'),
    uses: ['Card', 'ActionBar', 'Collection'],
    delegates: [['react-aria-components/GridList', 'Card focus movement, multiselection, keyboard and drag behavior.'], ['react-aria-components/Virtualizer', 'Stable realized item identity, scrolling and load-more event order.']],
    theme: context('#variant', 'Passes variant, density and size to card children and uses the collection focus treatment.')
  },
  CenterBaseline: helper({
    verification: contentVerification('compared', 'compared', 'Short and tall graphic row geometry, graphic pixels and baseline-offset probes matched.'),
    interaction: passive('Aligns children to the surrounding text baseline using a hidden inline spacer.'),
    theme: unstyled('Layout helper with no palette of its own.')
  }),
  Checkbox: {
    verification: selectionEvidence('compared'),
    size: 'CheckboxStyleProps.size', options: opts('CheckboxStyleProps.isEmphasized'),
    states: states('isSelected isDisabled isInvalid isIndeterminate isNoVisibleLabel'),
    interaction: action('#isIndeterminate', 'Renders separate check and indeterminate marks and connects label, validation and help text.'),
    uses: ['CheckboxGroup', 'CenterBaseline'],
    delegates: [['react-aria-components/Checkbox', 'Form and input semantics, activation, read-only behavior and checked/indeterminate accessible state.']],
    theme: spectrum('#isEmphasized', 'Uses checkmark and selection roles, emphasized accent, disabled and invalid treatments.')
  },
  CheckboxGroup: {
    verification: publicPartEvidence(selectionEvidence('compared'), 'action-and-selection-groups'),
    size: 'CheckboxGroupProps.size', options: opts('CheckboxGroupProps.orientation CheckboxGroupProps.isEmphasized'),
    states: states('isDisabled isInvalid isRequired'),
    interaction: action('#CheckboxContext', 'Propagates shared size and emphasis to the children and associates label and validation text with the group.'),
    uses: ['Checkbox', 'Form'],
    delegates: [['react-aria-components/CheckboxGroup', 'Controlled selection, form reset and required/invalid semantics.']],
    theme: context('#CheckboxContext', 'Checkbox styling follows shared group context and field label styles.')
  },
  CloseButton: {
    verification: actionVerification('CloseButton'),
    size: 'CloseButtonProps.size', options: opts('CloseButtonProps.staticColor'),
    states: states('isDisabled isHovered isFocusVisible isPressed'),
    interaction: action('#onPress', 'Displays a close icon with a localized accessible label and exposes onPress.'),
    uses: ['pressScale'],
    delegates: [['react-aria-components/Button', 'Activation and focus-visible behavior of its backing button.']],
    theme: spectrum('#isStaticColor', 'Uses close icon styling with regular and static overlay palettes.')
  }
});


const colorEvidence = (status, additional = {}) => Object.fromEntries([
  ['windows-winit', 'windows-verification'],
  ['linux-wslg-wayland', 'wslg-verification'],
  ['linux-wslg-xwayland', 'wslg-verification'],
].map(([platform, heading]) => [platform, {
  status,
  evidence: [`docs/colors-verification.md#${heading}`,
    ...(additional[platform] ?? []),
    'docs/colors-verification.md#common-test-cases', 'docs/colors-verification.md#known-differences'],
}]));

add({
  ColorArea: {
    verification: colorEvidence('compared', {
      'windows-winit': ['docs/colorarea-gradient-verification.md#packaged-windows-consumer',
        'docs/colorarea-gradient-verification.md#pixel-errors',
        'docs/colorarea-gradient-verification.md#repeated-alpha-and-incompatible-axes'],
      'linux-wslg-wayland': ['docs/colorarea-gradient-verification.md#packaged-wslg-consumers',
        'docs/colorarea-gradient-verification.md#repeated-alpha-and-incompatible-axes'],
      'linux-wslg-xwayland': ['docs/colorarea-gradient-verification.md#packaged-wslg-consumers',
        'docs/colorarea-gradient-verification.md#repeated-alpha-and-incompatible-axes'],
    }),
    size: intrinsicSize('getAllowedOverrides({height:', 'Fixed style sizing with height override and a two-dimensional color surface.'),
    states: states('isDisabled'),
    interaction: action('<AriaColorArea', 'Renders a two-axis color gradient and a ColorHandle driven by the color area state.'),
    uses: ['ColorHandle'],
    delegates: [['react-aria-components/ColorArea', 'Two-axis pointer and keyboard editing, channel mapping, and accessible names and values.']],
    theme: spectrum('#isDisabled', 'Color gradient represents the edited color and has a disabled treatment.')
  },
  ColorField: {
    verification: publicPartEvidence(colorEvidence('compared'), 'color-field'),
    size: 'ColorFieldProps.size', states: states('isDisabled isInvalid isRequired'),
    interaction: delegated('<AriaColorField', 'Provides an input with prefix, label and validation treatment for color values.'),
    uses: ['Form'],
    delegates: [['react-aria-components/ColorField', 'Color notation parsing, editing boundaries, locale, IME and value commit timing.']],
    theme: spectrum('#isInvalid', 'Uses field border and help text roles alongside optional prefix content.')
  },
  ColorSlider: {
    verification: colorEvidence('compared'),
    size: intrinsicSize('#orientation', 'Track and container span are orientation-dependent, with no discrete size property in S2.'),
    states: states('isDisabled'),
    interaction: action('<SliderTrack', 'Uses horizontal or vertical track geometry and positions the color handle from the thumb percentage.'),
    uses: ['ColorHandle', 'SliderTrack', 'SliderOutput'],
    delegates: [['react-aria-components/ColorSlider', 'Channel choice, keyboard step behavior, pointer mapping and accessible value text.']],
    theme: spectrum('#isDisabled', 'Uses the color-channel gradient with a disabled track treatment.')
  },
  ColorSwatch: {
    verification: colorEvidence('compared'),
    size: 'ColorSwatchProps.size', options: opts('ColorSwatchProps.rounding'),
    interaction: passive('Shows a color sample and makes its label available through the underlying swatch.'),
    uses: ['ColorSwatchPicker'],
    delegates: [['react-aria-components/ColorSwatch', 'Accessible color description and transparency rendering supplied by the backing swatch.']],
    theme: spectrum('<AriaColorSwatch', 'Uses the sampled color with S2 rounding, dimensions and border treatment.')
  },
  ColorSwatchPicker: {
    verification: colorEvidence('compared'),
    size: 'ColorSwatchPickerProps.size', options: opts('ColorSwatchPickerProps.density ColorSwatchPickerProps.rounding'),
    states: states('isSelected'),
    interaction: action('#isSelected', 'Uses a color swatch collection with a distinct selected outline and shared density, size and rounding.'),
    uses: ['ColorSwatch'],
    delegates: [['react-aria-components/ColorSwatchPicker', 'Grid keyboard movement, selected value change timing and accessible item naming.']],
    theme: spectrum('#isSelected', 'Selected items get an outline and focus treatment around the sampled color.')
  },
  ColorWheel: {
    verification: colorEvidence('compared', {
      'windows-winit': ['docs/colorwheel-ramp-verification.md#windows-before-and-after',
        'docs/colorwheel-ramp-verification.md#home-end-and-edge-presses'],
      'linux-wslg-wayland': ['docs/colorwheel-ramp-verification.md#packaged-wslg-ramp',
        'docs/colorwheel-ramp-verification.md#home-end-and-edge-presses'],
      'linux-wslg-xwayland': ['docs/colorwheel-ramp-verification.md#packaged-wslg-ramp',
        'docs/colorwheel-ramp-verification.md#home-end-and-edge-presses'],
    }),
    size: 'ColorWheelProps.size', states: states('isDisabled'),
    interaction: action('<AriaColorWheel', 'Renders the color wheel with a ColorHandle and numeric pixel sizing, defaulting to 192.'),
    uses: ['ColorHandle'],
    delegates: [['react-aria-components/ColorWheel', 'Hue keyboard steps, pointer tracking around the wheel and accessible value announcements.']],
    theme: spectrum('#isDisabled', 'Hue gradient uses a separate treatment while disabled.')
  },
  ComboBox: {
    verification: menuVerification('compared', 'The editor filtered a substring and committed the Maple key. Filtered popup bounds and a representative pixel were compared.', {
      'windows-winit': ['docs/native-ime-verification.md#windows-microsoft-pinyin',
        'Microsoft Pinyin delivered marked text and commits without activating a ComboBox option. The native candidate position, cancellation and focus were observed.',
        ...windowsAsyncMenuEvidence, editableMenuViewportEvidence, editableMenuModelEvidence],
      'linux-wslg-wayland': ['docs/native-ime-verification.md#fedora-wslg-wayland-protocol',
        'The Wayland-only client had editor focus and rendered. The compositor exposed text-input v1, so the client could not bind the required v3 protocol.',
        ...wslgAsyncMenuEvidence, editableMenuViewportEvidence, editableMenuModelEvidence],
      'linux-wslg-xwayland': ['docs/native-ime-verification.md#fedora-wslg-x11-protocol',
        'A temporary XIM service delivered preedit, cancellation and a single UTF-8 edit through XWayland without selecting or accepting a ComboBox option. The protocol reported caret spots.',
        ...wslgAsyncMenuEvidence, editableMenuViewportEvidence, editableMenuModelEvidence],
    }, [...liveMenuOptionsEvidence, ...localizedMenuEvidence]),
    size: 'ComboboxStyleProps.size', options: opts('ComboBoxProps.direction ComboBoxProps.align ComboBoxProps.menuWidth'),
    states: states('isOpen isFocused isDisabled isInvalid isRequired isLoadingOrFiltering isLoading'),
    interaction: action('#isLoadingOrFiltering', 'Combines editable input, trigger, popover and async option loading. The input stays visible while options load or filter.'),
    uses: ['ComboBoxItem', 'ComboBoxSection', 'ListBox', 'Popover', 'ProgressCircle'],
    delegates: [['react-aria-components/ComboBox', 'Filtering, text editing and composition, selection commit, popup keyboard navigation and focus return.']],
    theme: spectrum('#isInvalid', 'Field and trigger have input, focus, validation and disabled treatments. The list uses the overlay palette.')
  },
  ComboBoxItem: part('ComboBox', {
    verification: menuPartVerification('Compared the Maple option at virtual focus, its height and sampled fill, and the committed key.'),
    size: contextualSize('#ListBoxItem', 'The item uses the shared listbox size supplied by the ComboBox.'),
    interaction: delegated('#ListBoxItem', 'Registers an option with the shared listbox implementation.'),
    uses: ['ComboBox', 'ListBoxItem'],
    delegates: [['react-aria-components/ComboBox', 'Focused/selected item behavior, selection events and text value matching.']],
    theme: context('#ListBoxItem', 'Option palette and content slots use the shared ListBoxItem.')
  }),
  ComboBoxSection: part('ComboBox', {
    verification: menuPartVerification('Compared the painted Wood section heading height and backing pixel after filtering to Maple.'),
    size: contextualSize('#ListBoxSection', 'The shared listbox section uses ComboBox sizing for section chrome.'),
    interaction: passive('Groups options in a named section through the shared listbox section.'),
    uses: ['ComboBox', 'ListBoxSection'],
    theme: context('#ListBoxSection', 'Uses shared section and heading styles from the list box.')
  }),
  Content: helper({
    verification: publicPartEvidence(contentVerification('compared', 'compared', 'Compared the named body slot, child text and order, and visible and hidden layout.', 'Windows UI Automation verified child order and hidden child removal.'), 'compositions-and-collection'),
    states: states('isHidden'), interaction: passive('Supplies a content slot. Slot context can hide the content completely.'),
    theme: context('#ContentContext', 'Uses layout and text styles supplied by the owning component.')
  }),
  Header: helper({
    verification: publicPartEvidence(contentVerification('compared', 'compared', 'Compared the visible header child and the hidden header layout.', 'Windows UI Automation exposed the named group and excluded it when hidden.'), 'compositions-and-collection'),
    states: states('isHidden'), interaction: passive('Supplies a header slot and allows its owner to suppress it.'),
    theme: context('#HeaderContext', 'Uses header slot layout and inherited content color.')
  }),
  Footer: helper({
    verification: publicPartEvidence(contentVerification('compared', 'compared', 'Compared the visible footer child and the hidden footer layout.', 'Windows UI Automation exposed the named group and excluded it when hidden.'), 'compositions-and-collection'),
    states: states('isHidden'), interaction: passive('Supplies a footer slot and allows its owner to suppress it.'),
    theme: context('#FooterContext', 'Uses the owning component’s footer layout and text color.')
  }),
  Heading: helper({
    verification: contentVerification('compared', 'compared', 'The six font sizes matched the pinned fixture. Slint exposes a text node without heading-level semantics.'),
    options: opts('HeadingProps.level'), states: states('isHidden'),
    interaction: passive('Supplies a heading whose level and visibility are passed to the heading element.'),
    theme: context('#HeadingContext', 'Typography is provided through the applicable heading slot and styles.')
  }),
  Keyboard: helper({
    verification: publicPartEvidence(contentVerification('compared', 'compared', 'Compared the shortcut text and the shown and hidden layout.', 'Windows UI Automation checked the passive label and excluded the hidden shortcut.'), 'compositions-and-collection'),
    states: states('isHidden'),
    interaction: passive('Displays the keyboard shortcut slot. Shortcut handling belongs to the component displaying it.'),
    theme: context('#KeyboardContext', 'Inherits shortcut typography and layout from the slot owner.')
  }),
  Text: helper({
    verification: {
      'windows-winit': {status: 'compared', evidence: ['docs/text-skeleton-lines.md#windows-winit',
        'Compared each loading line box. Windows UI Automation verified the loading and settled states.']},
      'linux-wslg-wayland': {status: 'compared', evidence: ['docs/text-skeleton-lines.md#wslg-wayland',
        'Compared live line geometry and normal and reduced motion using the packaged Wayland consumer.']},
      'linux-wslg-xwayland': {status: 'compared', evidence: ['docs/text-skeleton-lines.md#wslg-xwayland',
        'Compared live line geometry and normal and reduced motion using the packaged XWayland consumer.']},
    },
    states: states('isHidden isSkeleton'),
    interaction: passive('Displays a text slot and makes its contents inert in a skeleton.'),
    uses: ['Skeleton'],
    theme: context('#TextContext', 'Uses inherited slot typography and optional skeleton treatment.')
  }),
  ContextualHelp: {
    verification: overlayVerification('compared'),
    size: 'ContextualHelpProps.size', options: opts('ContextualHelpStyleProps.variant ContextualHelpProps.placement'),
    states: states('isOpen isQuiet'),
    interaction: action('<ActionButton', 'An info or help trigger opens its contextual popover and accepts controlled open state and positioning overrides.'),
    uses: ['ActionButton', 'ContextualHelpPopover', 'DialogTrigger'],
    inherits: [['DialogTrigger', 'Timing and focus around open and close.']],
    theme: context('<ActionButton', 'Uses quiet action button styling for the trigger and a separate help overlay surface.')
  },
  ContextualHelpPopover: part('ContextualHelp', {
    verification: overlayVerification('compared'),
    size: contextualSize('<Popover ', 'Uses the Popover size and disables its outer padding and arrow by default.'),
    interaction: action('<Popover ', 'Provides the title association and content areas within a contextual help overlay.'),
    uses: ['ContextualHelp', 'Popover', 'Heading', 'Content', 'Footer'],
    inherits: [['Popover', 'Overlay placement, dismissal, and focus behavior.']],
    theme: spectrum('#titleId', 'Composes help content with a themed popover and individually padded slots.')
  }),
  CustomDialog: {
    verification: overlayVerification('compared'),
    size: 'CustomDialogProps.size', options: opts('CustomDialogProps.padding CustomDialogProps.isDismissible CustomDialogProps.isKeyboardDismissDisabled'),
    states: states('isDismissible isKeyboardDismissDisabled'),
    interaction: action('#isDismissable', 'Wraps custom content in a modal and passes outside-press and Escape dismissal policy.'),
    uses: ['Modal'],
    delegates: [['react-aria-components/Dialog', 'Modal focus containment, accessible dialog naming and restoration after dismissal.']],
    theme: spectrum('#padding', 'Uses modal chrome with optional padding and full-screen geometries.')
  },
  DateField: {
    verification: dateVerification('Matched typed leap-day commit, two-month page steps and the displayed, accessible and committed hour after spring-forward normalization. Compared idle light/dark and active date entry.'),
    size: 'DateFieldProps.size', states: states('isFocused isDisabled isInvalid isRequired isPunctuation'),
    interaction: action('#DateSegment', 'Renders individually styled date segments, separating editable segments from punctuation.'),
    uses: ['Form', 'DateSegment'],
    delegates: [['react-aria-components/DateField', 'Locale segment order, keyboard numeric entry, increment/decrement, marked text and commit semantics.']],
    theme: spectrum('#isPunctuation', 'Uses field border and focus roles with separate label, segment and validation treatments.')
  },
  DatePicker: {
    verification: dateVerification('Matched date commit, Escape return to the editable segment and the host-resolved DST boundary. Compared the light/dark field, open two-month popover and full date-time bounds.', pickerPopupTimes, pickerDateTimeBounds),
    size: 'DatePickerProps.size', options: opts('DatePickerProps.maxVisibleMonths'),
    states: states('isOpen isDisabled isInvalid isRequired isPressed'),
    interaction: action('#maxVisibleMonths', 'Connects segmented date input to a calendar overlay and constrains the visible month count.'),
    uses: ['Calendar', 'Popover'],
    delegates: [['react-aria-components/DatePicker', 'Segment handling, focus transfer to the calendar, value commit and popup restoration.']],
    theme: spectrum('#isInvalid', 'Uses field and trigger chrome with validation and keyboard focus, plus the popover surface.')
  },
  DateRangePicker: {
    verification: dateVerification('Matched staggered endpoint commit and chronological ordering. Compared the light/dark field, provisional range and complete bounds for both endpoints.', pickerPopupTimes, pickerDateTimeBounds),
    size: 'DateRangePickerProps.size', options: opts('DateRangePickerProps.maxVisibleMonths'),
    states: states('isOpen isDisabled isInvalid isRequired'),
    interaction: action('#RangeCalendar', 'Composes start/end date segments with a range calendar in a popover.'),
    uses: ['RangeCalendar', 'Popover'],
    delegates: [['react-aria-components/DateRangePicker', 'Partial range editing, endpoint ordering, commit, focus movement and announcements.']],
    theme: spectrum('#isInvalid', 'Uses dual field treatments with validation, focus and an overlay surface.')
  },
  Dialog: {
    verification: overlayVerification('compared', ['docs/modal-provider-isolation.md#observed-results']),
    size: 'DialogProps.size', options: opts('DialogProps.isDismissible DialogProps.isKeyboardDismissDisabled'),
    states: states('isDismissible isKeyboardDismissDisabled'),
    interaction: action('<Modal', 'Wraps dialog content in a modal and hands dismissal settings to the modal owner. Provides heading, content and action slots.'),
    uses: ['Modal', ['Heading', '#HeadingContext'], ['Content', '#ContentContext'], ['ButtonGroup', '#ButtonGroupContext']],
    delegates: [['react-aria-components/Dialog', 'Accessible naming, initial focus, nesting and restoration. Modal dismissal event ordering also needs a trace.']],
    theme: spectrum('borderRadius:', 'Applies surface chrome and slot layout for Spectrum dialog sizes.')
  },
  DialogContainer: helper({
    verification: overlayVerification('compared', ['docs/overlay-part-comparisons.md#dialogcontainer']),
    states: states('isOpen'),
    interaction: action('<ModalContext.Provider', 'Opens for the supplied dialog child, retains it for exit, and emits onDismiss when the overlay requests closing.'),
    delegates: [['react-aria-components/Modal', 'Opener-free modal focus ownership, open/close timing and the interaction with overlay exit and focus restoration.']],
    theme: unstyled('The child dialog controls the rendered surface.')
  }),
  DialogTrigger: helper({
    verification: overlayVerification('compared', ['docs/overlay-part-comparisons.md#dialogtrigger']),
    interaction: action('<PressResponder', 'Adapts the backing trigger to clear the trigger’s pressed visual state while the dialog is open.'),
    delegates: [['react-aria-components/Dialog', 'Controlled open state, trigger focus bookkeeping and return after overlay close.']],
    theme: unstyled('Trigger and dialog children supply presentation.')
  }),
  Disclosure: {
    verification: disclosureVerification('Compared pointer cancellation, committed expansion, silent host collapse and keyboard repeats. Both outer layouts measured 34px closed and grew by their own panel height.'),
    size: 'DisclosureProps.size', options: opts('DisclosureProps.density DisclosureProps.isQuiet'),
    states: states('isExpanded isDisabled isInGroup'),
    interaction: action('#DisclosurePanel', 'Links expandable content with a header activation surface, allowing use alone or in a group.'),
    uses: ['DisclosureHeader', 'DisclosurePanel', 'DisclosureTitle'],
    delegates: [['react-aria-components/Disclosure', 'Controlled expansion, disabled behavior, keyboard activation sequence and accessible relationships.']],
    theme: spectrum('#isQuiet', 'Quiet, grouped and standalone treatments affect the separator and layout.')
  },
  DisclosureHeader: part('Disclosure', {
    verification: disclosureVerification('Compared the 4px gap and centered child bounds in light and dark. Independent activation of Help kept the body closed.'),
    size: contextualSize('const shift = density', 'Accessory action buttons step down two sizes in compact density and one size otherwise, with XS as the minimum.'),
    interaction: passive('Wraps the disclosure title and optional additional controls within a shared header.', '#DisclosureHeaderWithForwardRef'),
    uses: ['Disclosure', 'DisclosureTitle', ['ActionButton', '#ActionButtonContext']],
    theme: context('const shift = density', 'Accessory actions inherit scaled sizing and quiet treatment from Disclosure.')
  }),
  DisclosureTitle: part('DisclosureHeader', {
    verification: disclosureVerification('Compared the M regular 32px title height, sampled fills, chevron orientation and expanded state in light and dark.',
      {windowsOnly: 'UI Automation exposed the named Expand operation and state. The adapter did not dispatch Collapse.'}),
    size: contextualSize('buttonStyles({...renderProps, size, density, isQuiet}', 'Trigger typography, spacing and chevron use the Disclosure size and density.'),
    options: opts('DisclosureTitleProps.level'),
    states: states('isExpanded isDisabled isFocusVisible isHovered isPressed isRTL'),
    interaction: action('slot="trigger"', 'Renders the heading and expansion button with an RTL-aware chevron. Uses heading level 3 by default.'),
    uses: ['DisclosureHeader', 'Disclosure', ['Heading', '<Heading'], ['Button', '<Button']],
    inherits: [['Disclosure', 'Backing keyboard activation, focus and expansion event order.']],
    theme: spectrum('chevronStyles({isExpanded, isRTL})', 'Focus ring and chevron treatment follow expanded, disabled and quiet contexts.')
  }),
  DisclosurePanel: part('Disclosure', {
    verification: disclosureVerification('Compared the open named group and focusable Inside descendant, their exclusion after closure, and the open geometry with different body widgets.',
      {windowsOnly: 'UI Automation exposed the open named group and its text input.'}),
    size: contextualSize('panelInner({size})', 'Panel padding follows the parent size. Height follows content and expansion.'),
    states: states('isExpanded'),
    interaction: action('#RACDisclosurePanel', 'Supplies the content panel and its labelling with sizing coordinated with the expanded state.'),
    uses: ['Disclosure'],
    delegates: [['react-aria-components/Disclosure', 'Panel hiding, focusability as it closes, and labelled relationship to the trigger.']],
    theme: context('const panelStyles', 'Uses body typography and a height transition that honors reduced motion.')
  }),
  Divider: {
    verification: Object.fromEntries(['windows-winit', 'linux-wslg-wayland', 'linux-wslg-xwayland'].map(target =>
      [target, {status: 'compared', evidence: ['docs/divider.md#local-platform-evidence', 'docs/divider.md#release-gaps']}])),
    size: 'DividerSpectrumProps.size', options: opts('DividerSpectrumProps.orientation DividerSpectrumProps.staticColor'),
    interaction: passive('Separates content along the configured axis. S, M and L are 1, 2 and 4 CSS pixels on the minor axis.', "default: '[2px]'"),
    delegates: [['react-aria-components/Separator', 'Accessible role and orientation mapping, especially the vertical separator.', '<RACSeparator']],
    theme: spectrum("default: 'gray-200'", 'Uses gray-200 for S/M and gray-800 for L, equivalent transparent overlays for static colors, and ButtonBorder in forced colors.')
  },
  DragPreview: helper({
    options: opts('DragPreviewProps.overflowMode'), states: states('isDraggingMultiple'),
    interaction: passive('Renders a drag image from dragged items and changes its presentation for multiple items. Drag initiation belongs to the collection.'),
    uses: ['CenterBaseline', 'Text'],
    verification: transferVerification,
    theme: spectrum('#isDraggingMultiple', 'Uses preview surface, text and stacking styles for a single or multiple items.')
  }),
  DropZone: {
    size: 'DropZoneProps.size', options: opts('DropZoneProps.isFilled'),
    states: states('isDropTarget isFocusVisible isFilled'),
    interaction: action('renderProps.isDropTarget && props.isFilled', 'Displays the replacement message when an accepted drag targets a filled zone.'),
    uses: ['IllustratedMessage'],
    verification: transferVerification,
    delegates: [['react-aria-components/DropZone', 'Accepted drop target semantics, native transfer types, keyboard dragging and drop event order.']],
    theme: spectrum('#isDropTarget', 'Uses focus and drop affordances, with a different treatment while replacing existing content.')
  }
});

add({
  Form: {
    verification: publicPartEvidence(formValidationEvidence(
      textFieldVerification('behavior-tested', 'Compared first-invalid focus, both ordered submissions with duplicate names, and reset. The native fixture also exercises ARIA submission.', formReaderEvidence),
      'Both packaged modes focused the first eligible editor, exposed the visible error and help, and passed correction, reset and ARIA submission.'), 'form', 'compared'),
    size: 'FormStyleProps.size', options: opts('FormStyleProps.isDisabled FormStyleProps.isEmphasized'),
    states: states('isDisabled isRequired isSkeleton'),
    interaction: action('#FormContext', 'Provides field label, size, validation presentation and disabled/emphasized context to compatible inputs.'),
    uses: ['Skeleton'],
    delegates: [['react-aria-components/Form', 'Submit and reset semantics, native validation and associated errors.']],
    theme: context('#FormContext', 'Form context sets child control styling and the form applies a skeleton treatment.')
  },
  FullscreenDialog: {
    verification: overlayVerification('compared'),
    options: opts('FullscreenDialogProps.variant FullscreenDialogProps.isKeyboardDismissDisabled'),
    size: intrinsicSize('#variant', 'Follows the window bounds using the fullscreen or fullscreenTakeover variant.'),
    states: states('isKeyboardDismissDisabled'),
    interaction: action('#isKeyboardDismissDisabled', 'Supplies a fullscreen modal presentation and forwards Escape dismissal policy.'),
    uses: ['Modal', ['Heading', '#HeadingContext'], ['Content', '#ContentContext'], ['ButtonGroup', '#ButtonGroupContext']],
    delegates: [['react-aria-components/Dialog', 'Initial focus, focus containment, nested overlay handling and return focus.']],
    theme: spectrum('#variant', 'Variant changes edge and surface treatment in the fullscreen chrome.')
  },
  IllustratedMessage: {
    verification: identityVerification('compared', 'The default vertical and explicit horizontal illustration colors were sampled. Native caller-action keyboard activation passed.'),
    size: 'IllustratedMessageStyleProps.size', options: opts('IllustratedMessageStyleProps.orientation'),
    states: states('isInDropZone isDropTarget'),
    interaction: passive('Lays out an illustration and text or action slots. DropZone context supplies drop-target treatment.'),
    uses: [['ButtonGroup', '#ButtonGroupContext'], ['Heading', '#HeadingContext'], ['Content', '#ContentContext']],
    theme: spectrum('#isDropTarget', 'Typography, illustration color and drop-target treatment come from the surrounding context.')
  },
  Image: helper({
    verification: identityVerification('compared', 'Ready, coordinated, failed and timed-out presentation passed. Five simulated opacity samples matched Chromium.'),
    size: intrinsicSize('#ImageProps', 'Accepts numeric width and height, responsive source information and negotiated slot geometry.'),
    options: opts('ImageProps.decoding ImageProps.fetchPriority ImageProps.loading'),
    states: states('isRevealed isTransitioning isSkeleton isAnimating'),
    interaction: action('#renderError', 'Chooses image sources, coordinates reveal on loading and supplies an error-rendering path.'),
    uses: ['ImageCoordinator', 'Skeleton'],
    theme: context('#isSkeleton', 'Caller and slot own imagery, clipping and skeleton styling.')
  }),
  ImageCoordinator: helper({
    verification: identityVerification('compared', 'Success, failure, cancellation and late reveal followed the reference trace. The native application supplies the outstanding count.'),
    options: opts('ImageCoordinatorProps.timeout'),
    states: states('loadedAll timedOut'),
    interaction: action('case \'register\'', 'Registers image groups and coordinates reveal when all images load or the group timeout elapses.'),
    uses: [['Image', ['src/Image.tsx', "'./ImageCoordinator'"]]],
    theme: unstyled('State provider for a group of images.')
  }),
  InlineAlert: {
    verification: {
      'windows-winit': {status: 'compared', evidence: ['docs/notifications.md#windows-winit', 'docs/notifications.md#known-differences']},
      'linux-wslg-wayland': {status: 'compared', evidence: ['docs/notifications.md#wslg-wayland', 'docs/notifications.md#known-differences']},
      'linux-wslg-xwayland': {status: 'compared', evidence: ['docs/notifications.md#wslg-xwayland', 'docs/notifications.md#known-differences']}
    },
    options: opts('InlineStylesProps.variant InlineStylesProps.fillStyle'),
    states: states('isFocusVisible'),
    interaction: action('#autoFocus', 'Displays an inline status message with heading and content slots and an optional autofocus target.'),
    uses: [['Heading', '#HeadingContext'], ['Content', '#ContentContext']],
    delegates: [['react-aria/useFocusRing', 'Focus visibility and keyboard traversal around alert content.']],
    theme: spectrum('#fillStyle', 'Severity and fill style select border, surface and icon roles.')
  },
  LabeledValue: {
    verification: contentVerification('compared', 'compared', 'Field heights for all sizes and densities and the nested formatted value matched.', 'Windows UI Automation checked side-label geometry and reading order.'),
    size: 'LabeledValueStyleProps.size',
    interaction: passive('Displays a field label with a value, list or formatted children.'),
    uses: ['Form', 'FieldLabel'],
    theme: spectrum('#LabeledValueStyleProps', 'Applies label and value typography, using field context alignment and sizing.')
  },
  Link: {
    verification: actionVerification('Link'),
    options: opts('LinkStyleProps.variant LinkStyleProps.staticColor LinkStyleProps.isStandalone LinkStyleProps.isQuiet'),
    states: states('isHovered isFocusVisible isSkeleton'),
    interaction: action('#isStandalone', 'Provides inline or standalone link styling and switches to inert text in a skeleton.'),
    uses: ['Skeleton'],
    delegates: [['react-aria-components/Link', 'Navigation, keyboard and virtual activation, routing and modifier semantics.']],
    theme: spectrum('#isStaticColor', 'Uses primary or secondary link and underline treatment with static palette overrides.')
  },
  ListView: {
    options: opts('ListViewStylesProps.isQuiet ListViewStylesProps.selectionStyle ListViewStylesProps.overflowMode'),
    size: intrinsicSize('#overflowMode', 'List layout measures rows, using wrap/truncate and the available height.'),
    states: states('isDropTarget isLoading loadingState'),
    interaction: action('#renderActionBar', 'Provides a scrolling collection with an optional selection action bar, drag/drop and asynchronous loading.'),
    uses: ['ListViewItem', 'Collection', 'ActionBar', 'DragPreview', 'ProgressCircle'],
    delegates: [['react-aria-components/GridList', 'Arrow navigation, selection and drag/drop semantics.'], ['react-aria-components/Virtualizer', 'Scrolling, realization and load-more timing.']],
    theme: spectrum('#isQuiet', 'Quiet treatment changes separators and surface styling, with collection focus and drop treatment.'),
    verification: collectionVerification('compared')
  },
  ListViewItem: part('ListView', {
    size: contextualSize('#overflowMode', 'Row geometry derives from ListView layout and its overflow setting.'),
    options: opts('ListViewItemProps.hasChildItems'),
    states: states('isSelected isDisabled isHovered isPressed isFocusVisible isFocusVisibleWithin allowsDragging isLinkOut'),
    interaction: action('#hasChildItems', 'Renders row content, selection affordance, drag state and optional link or child indication.'),
    uses: ['ListView', 'Checkbox', 'ActionButtonGroup', 'Text'],
    delegates: [['react-aria-components/GridList', 'Row action vs selection, focus changes and pointer/keyboard drag.']],
    theme: spectrum('#isNextSelected', 'Uses list row surface and state colors, with contiguous selected rows sharing boundaries.'),
    verification: collectionVerification('compared')
  }),
  Menu: {
    verification: menuVerification('compared', 'Directed Down skipped Archive. Root popup bounds and a representative pixel matched.', {}, [
      ...deepMenuEvidence, 'Compared localized initial and append progress, scroll thresholds, live updates and native accessibility provider focus. Verified the progress cycle through live system preference changes and an explicit stationary policy.'
    ]),
    size: 'MenuProps.size', options: opts('MenuProps.isVirtualized MenuProps.hideLinkOutIcon'),
    states: states('isPopover isLoading isParentVirtualized isFocused'),
    interaction: action('#isVirtualized', 'Renders a scrollable menu with optional virtualization and lazy loading, within a popover when a trigger supplies one.'),
    uses: ['MenuItem', 'MenuSection', 'Popover', 'ProgressCircle'],
    delegates: [['react-aria-components/Menu', 'Arrow and typeahead navigation, selection, item action ordering and close-on-select.'], ['react-aria-components/Virtualizer', 'Focus across realized items and loading sentinel timing.']],
    theme: spectrum('#isPopover', 'Uses menu, scroll area and popover styling in the relevant context.')
  },
  MenuItem: part('Menu', {
    verification: menuPartVerification('Compared the focused Edit row height and sampled fill. Directed navigation skipped a disabled row.'),
    size: contextualSize('#MenuItemProps', 'Item typography and spacing follow Menu size.'),
    states: states('isDisabled isSelected isHovered isFocusVisible isSubmenu isLinkOut'),
    interaction: action('#isSubmenu', 'Displays selection, submenu and outbound-link affordances based on the menu item state and slots.'),
    uses: ['Menu', 'Text', ['Keyboard', '#KeyboardContext'], 'SubmenuTrigger'],
    delegates: [['react-aria-components/Menu', 'Pointer and keyboard activation, focus changes, disabled actions and close sequencing.']],
    theme: spectrum('#isSelected', 'Uses selected, hover, disabled and focus roles for the option and its accessory icons.')
  }),
  MenuSection: part('Menu', {
    verification: menuPartVerification('Compared the painted Tools section heading height and backing pixel.'),
    size: contextualSize('#MenuSectionProps', 'Uses the enclosing menu size for collection content.'),
    interaction: passive('Groups items with a section heading and separator treatment.'),
    uses: ['Menu', 'MenuItem', ['Header', '#HeaderContext']],
    theme: context('#MenuSectionProps', 'Gets heading typography and separators from the menu.')
  }),
  MenuTrigger: helper({
    verification: menuPartVerification('Compared Down opening at Edit and Escape restoring focus to Actions.', [
      ...deepMenuEvidence, 'Compared empty opening, append while open, command activation and trigger focus restoration with named progress. Verified the progress cycle on reopening and both motion preferences.'
    ]),
    options: opts('MenuTriggerProps.align MenuTriggerProps.direction MenuTriggerProps.shouldFlip'),
    states: states('isOpen'),
    interaction: action('#shouldFlip', 'Provides menu popup positioning and open state to the backing trigger and overlay.'),
    uses: ['Menu', 'Popover'],
    delegates: [['react-aria-components/Menu', 'Trigger activation, initial focus, Escape handling and focus restoration.']],
    theme: context('#MenuTrigger', 'Trigger and Menu descendants provide visible chrome.')
  }),
  SubmenuTrigger: part('Menu', {
    verification: menuPartVerification('Compared the Move to delegate height and sampled fill, both child destinations and each Escape restoration.', deepMenuEvidence),
    states: states('isSubmenu'),
    interaction: action('#AriaSubmenuTrigger', 'Connects a menu item to a nested menu and supplies Spectrum submenu positioning behavior.'),
    uses: ['Menu', 'MenuItem', 'Popover'],
    delegates: [['react-aria-components/Menu', 'Hover delay, pointer movement between menus, directional navigation and focus restoration.']],
    theme: context('#AriaSubmenuTrigger', 'Nested Menu and the submenu item apply their own styling.')
  }),
  UnavailableMenuItemTrigger: part('MenuItem', {
    verification: menuPartVerification('Compared the Export delegate, explanatory child, outside dismissal and suppressed command. The browser uses a dialog and the native model uses a menu list.'),
    options: opts('UnavailableMenuItemTriggerProps.isUnavailable'),
    states: states('isUnavailable'),
    interaction: action('#isUnavailable', 'Provides an explanation overlay for an unavailable item through its trigger wrapper.'),
    uses: ['MenuItem', 'Popover'],
    delegates: [['react-aria-components/Menu', 'Keyboard and pointer behavior for the wrapped unavailable item, and focus movement to explanatory content.']],
    theme: context('#isUnavailable', 'Inherits MenuItem and explanatory overlay presentation.')
  }),
  Meter: {
    verification: indicatorVerification,
    size: 'MeterStyleProps.size', options: opts('MeterStyleProps.variant MeterStyleProps.staticColor MeterStyleProps.labelPosition'),
    interaction: passive('Displays a bounded measurement and optional formatted value or label.'),
    uses: ['Skeleton'],
    delegates: [['react-aria-components/Meter', 'Accessible range representation, value formatting and announcement policy.']],
    theme: spectrum('#isStaticColor', 'Uses severity colors and a static overlay option for its track and fill.')
  },
  NotificationBadge: {
    verification: identityVerification('compared', 'Indicator and counts at 1, 99 and 100 were sampled. Arabic digits and invalid zero handling passed.'),
    size: 'NotificationBadgeStyleProps.size',
    states: states('isDisabled isIndicatorOnly isSingleDigit isDoubleDigit'),
    interaction: passive('Shows an indicator or numeric text with localized accessible content.'),
    theme: spectrum('#isIndicatorOnly', 'Has indicator, count and disabled treatments. Static colors can be supplied through context.')
  },
  NumberField: {
    verification: numericVerification('Localized draft and commit, focus, stepper repeat, wheel and read-only behavior passed.'),
    size: 'NumberFieldProps.size', options: opts('NumberFieldProps.hideStepper'),
    states: states('isDisabled isFocused isFocusVisible isInvalid isRequired isPressed isStepperHidden'),
    interaction: action('#hideStepper', 'Adds optional increment/decrement buttons, prefix and field validation treatment.'),
    uses: ['Form'],
    delegates: [['react-aria-components/NumberField', 'Locale-sensitive parsing, steps and bounds, key repeat, invalid input, IME and commit semantics.']],
    theme: spectrum('#isStepperHidden', 'Uses input and stepper roles for focus, hover, press, disabled and invalid states.')
  },
  Picker: {
    verification: menuVerification('compared', 'Selecting Maple committed its key and closed the popup. Popup bounds and a representative pixel were compared.', {}, liveMenuOptionsEvidence),
    size: 'PickerStyleProps.size', options: opts('PickerStyleProps.isQuiet PickerProps.direction PickerProps.align PickerProps.menuWidth'),
    states: states('isDisabled isOpen isLoading isInvalid isRequired isFocusVisible isPressed'),
    interaction: action('#renderValue', 'Uses a trigger to select from a popup list, supports custom selected value rendering and async loading.'),
    uses: ['PickerItem', 'PickerSection', 'ListBox', 'Popover', 'ProgressCircle'],
    delegates: [['react-aria-components/Select', 'Selection modes, keyboard movement and typeahead, native form integration, dismiss and focus behavior.']],
    theme: spectrum('#isQuiet', 'Applies quiet or filled field treatment, focus and invalid state styling, and popover chrome.')
  },
  PickerItem: part('Picker', {
    verification: menuPartVerification('Compared the selected Maple option height and paint and the committed key.'),
    size: contextualSize('#ListBoxItem', 'The item inherits the Picker listbox size.'),
    interaction: delegated('#ListBoxItem', 'Creates an option using the shared listbox item.'),
    uses: ['Picker', 'ListBoxItem'],
    delegates: [['react-aria-components/Select', 'Option selection, activation, disabled state and keyboard focus or active descendant behavior.']],
    theme: context('#ListBoxItem', 'Uses shared listbox option and selection roles.')
  }),
  PickerSection: part('Picker', {
    verification: menuPartVerification('Compared the painted Wood section heading height and backing pixel in the two-section Picker.'),
    size: contextualSize('#ListBoxSection', 'The shared listbox section uses the Picker sizing.'),
    interaction: passive('Supplies a named section of picker options through the shared ListBoxSection.'),
    uses: ['Picker', 'ListBoxSection'],
    theme: context('#ListBoxSection', 'Uses shared listbox section heading and separator treatment.')
  }),
  Popover: {
    verification: overlayVerification('compared', ['docs/overlays.md#popover-arrow-comparison']),
    size: 'PopoverProps.size', options: opts('PopoverProps.hideArrow'),
    states: states('isArrowShown isEntering isExiting isSubmenu isMobile'),
    interaction: action('#isMobile', 'Renders a positioned overlay and arrow where applicable, with separate mobile treatment and entering/exiting styles.'),
    delegates: [['react-aria-components/Popover', 'Collision, fallback and flip, anchor movement, dismissal, portal stacking and focus restoration.']],
    theme: spectrum('#isArrowShown', 'Uses popover surface, border and shadow roles, with arrow and transition styling.')
  },
  ProgressBar: {
    verification: indicatorVerification,
    size: 'ProgressBarStyleProps.size', options: opts('ProgressBarStyleProps.staticColor ProgressBarStyleProps.labelPosition'),
    states: states('isIndeterminate'),
    interaction: passive('Displays determinate progress or animates the indeterminate indicator with optional label and value text.'),
    delegates: [['react-aria-components/ProgressBar', 'Accessible value bounds, formatting and omission of the determinate value in indeterminate mode.']],
    theme: spectrum('#isStaticColor', 'Uses progress track and fill, with optional static overlay colors.')
  },
  ProgressCircle: {
    verification: indicatorVerification,
    size: 'ProgressCircleStyleProps.size', options: opts('ProgressCircleStyleProps.staticColor'),
    states: states('isIndeterminate'),
    interaction: passive('Displays a circular value indicator or indeterminate motion.'),
    delegates: [['react-aria-components/ProgressBar', 'Progress semantics, accessibility values and indeterminate representation.']],
    theme: spectrum('#isStaticColor', 'Uses progress track and arc colors, with optional static palette.')
  },
  Provider: helper({
    verification: contentVerification('compared', 'compared', 'Both schemes matched surface pixels. Nested locale, transparent backdrop, sibling scope and host routing were exercised.'),
    options: opts('ProviderProps.colorScheme ProviderProps.background ProviderProps.elementType'),
    interaction: passive('Supplies application color scheme, background layer, locale and optionally routing context to descendant controls.'),
    uses: ['Fonts'],
    delegates: [['react-aria/private/utils/openLink', 'Routing integration for links and modifier-dependent navigation.']],
    theme: ['provider', 'export type ColorScheme', 'Explicit light and dark schemes or automatic page defaults. Provides base, layer-1 and layer-2 backgrounds.']
  }),
  RadioGroup: {
    verification: publicPartEvidence(selectionEvidence('compared', ['Down moves focus from selected D to A and preserves D in all four read-only direction and orientation profiles.']), 'action-and-selection-groups'),
    size: 'RadioGroupProps.size', options: opts('RadioGroupProps.orientation RadioGroupProps.isEmphasized'),
    states: states('isDisabled isInvalid isRequired'),
    interaction: action('<FormContext.Provider', 'Associates group labels and validation with the radios, and supplies orientation, disabled and styling context.'),
    uses: ['Radio', 'Form'],
    delegates: [['react-aria-components/RadioGroup', 'Exclusive selection, controlled update behavior, arrow focus and form validity.']],
    theme: context('<FormContext.Provider', 'Supplies radio size and emphasis and renders shared label and help text styling.')
  },
  Radio: part('RadioGroup', {
    verification: selectionEvidence('compared'),
    size: contextualSize('#ContextProps', 'Size is supplied through RadioGroup context.'),
    states: states('isSelected isDisabled isInvalid isNoVisibleLabel'),
    interaction: action('#isSelected', 'Displays an option and selected indicator and accepts optional descriptive text.'),
    uses: ['RadioGroup', 'CenterBaseline', 'pressScale'],
    delegates: [['react-aria-components/RadioGroup', 'Activation, focus order and selected/disabled access semantics for an individual radio.']],
    theme: spectrum('#isEmphasized', 'Uses state-dependent indicator, selected accent, focus and validation treatment.')
  }),
  RangeCalendar: {
    verification: dateVerification('Matched provisional range cancellation and reverse keyboard commit. Compared idle light/dark and anchored preview. Exercised contiguous and noncontiguous selection.'),
    size: intrinsicSize('visibleMonths?:', 'Uses Calendar cell geometry with a configurable visible month count.'),
    options: opts('RangeCalendarProps.visibleMonths'),
    states: states('isMultiMonth isDisabled isInvalid'),
    interaction: action('#isMultiMonth', 'Renders a calendar header and one or more grids for selection of a date range.'),
    uses: ['CalendarGrid', ['Calendar', "'./Calendar'"]],
    delegates: [['react-aria-components/RangeCalendar', 'Range anchoring, provisional and committed dates, unavailable-date rules and keyboard movement.']],
    theme: spectrum('#isInvalid', 'Uses shared Calendar state treatment and separate handling of range dates and validation.')
  }
});

add({
  RangeSlider: {
    verification: numericVerification('Equidistant selection, coincident thumbs, captured release and two named accessible values passed.'),
    size: 'Slider:SliderBaseProps.size', options: opts('Slider:SliderBaseProps.trackStyle Slider:SliderBaseProps.thumbStyle Slider:SliderBaseProps.isEmphasized'),
    states: states('isDisabled isDragging isPressed'),
    interaction: action('#startName', 'Maps the two endpoints onto slider thumbs and allows separate form names for start and end.'),
    uses: ['SliderBase'],
    delegates: [['react-aria-components/Slider', 'Thumb selection and crossing, key steps, pointer dragging and range value change/commit order.', ['src/Slider.tsx', "'react-aria-components/Slider'"]]],
    theme: context('#SliderBase', 'Shares size, track, thumb and emphasis styling with the slider primitives.')
  },
  SearchField: {
    verification: formValidationEvidence(
      textFieldVerification('compared', 'The pill field and read-only decoration were sampled. Clear order, focus and marked-text delivery were checked.', ['Directed and browser fixtures checked all delivered modifier combinations for Enter and Escape. Windows UI Automation invoked the clear button.', 'Packaged SearchField and pinned visible Chromium matched Microsoft Pinyin placement, selection, cancel, IME-owned Return, ordinary search and keyboard and pointer clear at both window origins.', 'docs/searchfield-windows-ime.md#observed-windows-endpoints', 'docs/text-fields-verification.md#windows-microsoft-pinyin-desktop-check']),
      'The extended provider exposed the optional search editor and its description target.'),
    size: 'SearchFieldProps.size', states: states('isDisabled isInvalid isEmpty isRequired isReadOnly'),
    interaction: action('#isEmpty', 'Combines a search input and a clear affordance with visual treatment that depends on emptiness and read-only state.'),
    uses: ['ClearButton', 'Form'],
    delegates: [['react-aria-components/SearchField', 'Submit, clear and Escape semantics, IME composition and editing callbacks.']],
    theme: spectrum('#isInvalid', 'Uses field focus and validation roles with search and clear accessory treatments.')
  },
  SegmentedControl: {
    verification: actionVerification('SegmentedControl'),
    options: opts('SegmentedControlProps.isJustified'), states: states('isDisabled isSelected isRegistered'),
    interaction: action('onSelectionChange(firstKey)', 'Registers segment IDs and selects the first when appropriate. Synchronizes the selection indicator with the selected segment.'),
    uses: ['SegmentedControlItem'],
    delegates: [['react-aria-components/ToggleButtonGroup', 'Keyboard group navigation, control roles and selection events.']],
    theme: spectrum('#isSelected', 'Styles the group track and uses a distinct selection indicator.')
  },
  SegmentedControlItem: part('SegmentedControl', {
    verification: publicPartEvidence(actionVerification('SegmentedControlItem'), 'action-and-selection-groups'),
    states: states('isDisabled isSelected isPressed'),
    interaction: action('#isPressed', 'Displays a labelled segment with selected and pressed treatments and reports selection through the group.'),
    uses: ['SegmentedControl'],
    delegates: [['react-aria-components/ToggleButton', 'Button activation and interactive focus/disabled semantics.']],
    theme: spectrum('#isSelected', 'Selection and focus styling depend on the owning group and item state.')
  }),
  SelectBoxGroup: {
    verification: cardsVerification('single and multiple selection, disabled skips, Space, Enter, typeahead and select-all'),
    options: opts('SelectBoxGroupProps.orientation SelectBoxGroupProps.selectionMode'),
    states: states('isDisabled'),
    interaction: action('<ListBox', 'Uses listbox selection with single or multiple modes and configurable layout orientation.'),
    uses: ['SelectBox', 'ListBox'],
    delegates: [['react-aria-components/ListBox', 'Keyboard navigation, grouping, selection change order and focus behavior.']],
    theme: context('<ListBox', 'Layout depends on the chosen orientation, with visible selection styled by SelectBox items.')
  },
  SelectBox: part('SelectBoxGroup', {
    verification: cardsVerification('vertical and horizontal geometry, pressed and disabled surfaces, selected border and focus ring'),
    states: states('isSelected isHovered isDisabled isFocusVisible'),
    interaction: action('<ListBoxItem', 'Renders a selectable box and adds a checkbox affordance for enabled rows in multiple selection mode.'),
    uses: ['SelectBoxGroup', 'ListBoxItem'],
    delegates: [['react-aria-components/ListBox', 'Item roles, keyboard activation and listbox selection policy.']],
    theme: spectrum('#isSelected', 'Uses selected border and elevation with separate hover, disabled and focus treatments.')
  }),
  SideNav: {
    verification: navigationVerification(false, [...sideNavMotionEvidence,
      'Compared printable-key isolation on linked focus, prefix search on route-less rows in en-US, sv-SE and de-DE, disabled skips and the next route activation.']),
    states: states('isInSideNavPanel isCollapsed isSelected'),
    interaction: action('#NavigationTree', 'Builds a navigation tree of sections and items and adapts its presentation when housed inside a collapsed panel.'),
    uses: ['SideNavItem', 'SideNavSection', 'SideNavHeader', 'SideNavPanel'],
    delegates: [['react-aria-components/NavigationTree', 'Key navigation, current/selected semantics, focus and expansion behavior.']],
    theme: spectrum('#isInSideNavPanel', 'Navigation layout and text treatment adapt to the containing panel and collapsed presentation.')
  },
  SideNavItem: part('SideNav', {
    verification: navigationVerification(),
    states: states('isExpanded isSelected isDisabled isCurrent isCurrentAncestor isLinkPressed isFocusVisible'),
    interaction: action('#isExpanded', 'Renders a navigation node with distinct active trail and disclosure treatment for nested content.'),
    uses: ['SideNav', 'SideNavItemContent', 'SideNavItemLink'],
    delegates: [['react-aria-components/NavigationTree', 'Link versus expansion actions, keyboard focus, semantics and event ordering.']],
    theme: spectrum('#isCurrentAncestor', 'Styles current and ancestor items with distinct focus, press and selected indicators.')
  }),
  SideNavItemContent: part('SideNavItem', {
    verification: navigationVerification(),
    interaction: passive('Supplies the content slot for a navigation item.'),
    uses: ['SideNavItem'],
    theme: context('#SideNavItemContentProps', 'Inherits item text and layout.')
  }),
  SideNavItemLink: part('SideNavItem', {
    verification: publicPartEvidence(navigationVerification(true, ['Compared the exact one-click callback sequence and the 32 px link height.']), 'side-navigation-table-and-tree-parts', 'compared'),
    interaction: action('#SideNavItemLinkProps', 'Supplies the content of the item’s navigation link.'),
    uses: ['SideNavItem'],
    delegates: [['react-aria-components/NavigationTree', 'Link destination, keyboard activation and interaction between link and expand affordance.']],
    theme: context('#SideNavItemLinkProps', 'Inherits link treatment from the owning nav item.')
  }),
  SideNavSection: part('SideNav', {
    verification: publicPartEvidence(navigationVerification(true, sideNavMotionEvidence), 'side-navigation-table-and-tree-parts', 'compared'),
    interaction: passive('Registers a named navigation group with the shared tree.'),
    uses: ['SideNav', 'SideNavHeader'],
    theme: context('#SideNavSectionProps', 'Uses nav section spacing and section labels.')
  }),
  SideNavHeader: part('SideNavSection', {
    verification: navigationVerification(false, sideNavMotionEvidence),
    states: states('isCollapsed'), interaction: passive('Labels a navigation section and adapts to collapsed presentation.'),
    uses: ['SideNavSection'],
    theme: spectrum('#SideNavHeaderProps', 'Uses section heading typography and collapsed layout styles.')
  }),
  SideNavPanel: {
    verification: navigationVerification(false, sideNavMotionEvidence),
    size: intrinsicSize('--collapsedWidth', 'Panel width follows the collapsed setting and measured expanded width.'),
    states: states('isCollapsed isHovered'),
    interaction: action('#onCollapsedChange', 'Supports controlled and default collapsed state, toggles from an action button and coordinates content visibility with width transitions.'),
    uses: ['SideNav', 'ActionButton'],
    theme: spectrum('transitionDuration: ANIMATION_DURATION', 'Panel surface and width transition follow collapsed and expanded presentation.')
  },
  Skeleton: helper({
    verification: identityVerification('compared', 'Reduced-motion samples and equal-width peer phase synchronization passed.'),
    states: states('isLoading isAnimating'),
    interaction: action('prefers-reduced-motion: reduce', 'Supplies loading context and suppresses loading shimmer under reduced motion. Placeholder support depends on the child.'),
    theme: spectrum('#useLoadingAnimation', 'Uses a shared skeleton shimmer and placeholder treatment when supported by descendants.')
  }),
  SkeletonCollection: helper({
    verification: publicPartEvidence(identityVerification('compared', 'Compared the absence of a focusable or activatable pending child and the live action receiving Tab and one click.'), 'skeleton-collection'),
    states: states('isLoading'), interaction: passive('Registers and caches loading placeholders as collection content.'),
    uses: ['Skeleton'],
    delegates: [['react-aria/CollectionBuilder', 'Collection placeholder identity and how placeholders affect focus and semantics.']],
    theme: context('<Skeleton isLoading>', 'The skeleton and realized child own the rendered placeholder.')
  }),
  Slider: {
    verification: numericVerification('Track and thumb paint, key increments, RTL and change-ended ordering were compared.'),
    size: 'SliderBaseProps.size', options: opts('SliderBaseProps.trackStyle SliderBaseProps.thumbStyle SliderBaseProps.isEmphasized SliderProps.fillOffset'),
    states: states('isDisabled isHovered isDragging isPressed'),
    interaction: action('#fillOffset', 'Uses one thumb, optional fill origin, value output and themed press/drag styling.'),
    uses: ['SliderBase', 'pressScale'],
    delegates: [['react-aria-components/Slider', 'Track click and drag behavior, keyboard steps, range boundaries, change and commit ordering.']],
    theme: spectrum('#thumbStyle', 'Uses size-dependent track and thumb treatments with optional emphasis.')
  },
  StatusLight: {
    verification: identityVerification('compared', 'Positive dots in S through XL, neutral paint and native polite liveness passed.'),
    size: 'StatusLightStyleProps.size', options: opts('StatusLightStyleProps.variant StatusLightProps.role'),
    states: states('isSkeleton'),
    interaction: passive('Displays a status dot and optional text. The optional status role supplies live-region semantics.'),
    uses: ['CenterBaseline', 'Skeleton'],
    theme: spectrum('#variant', 'Maps semantic and named status variants to dot and text roles.')
  },
  Switch: {
    verification: selectionEvidence('compared', ['docs/selection-verification.md#switch-motion'], {
      'windows-winit': ['docs/switch-live-reversal.md#observed-on-windows'],
      'linux-wslg-wayland': ['docs/switch-live-reversal.md#wslg-wayland'],
      'linux-wslg-xwayland': ['docs/switch-live-reversal.md#wslg-xwayland']
    }),
    size: 'SwitchStyleProps.size', options: opts('SwitchStyleProps.isEmphasized'),
    states: states('isSelected isDisabled isInvalid isNoVisibleLabel'),
    interaction: action('#isSelected', 'Provides an on/off indicator with label, help text and form state treatment.'),
    uses: ['Form', 'CenterBaseline'],
    delegates: [['react-aria-components/Switch', 'Keyboard and pointer toggle, read-only behavior, form association and accessible value.']],
    theme: spectrum('#isEmphasized', 'Uses selected and unselected thumb/background styling and emphasis, disabled and validation colors.')
  },
  TableView: {
    verification: tablesVerification('compared', 'Compared density, theme and pointer states. Directed input verified keyed sorting, resize, editing, loading, bounded scrolling, drag release and cancellation.'),
    options: opts('S2TableProps.isQuiet S2TableProps.density S2TableProps.overflowMode S2TableProps.selectionStyle'),
    size: intrinsicSize('#density', 'Row geometry follows density, overflow mode and calculated column widths.'),
    states: states('isFocusWithin isEmptyOrLoading isDropTarget isInResizeMode loadingState'),
    interaction: action('#onResizeStart', 'Composes scrolling table sections with optional selection action bar, column resizing, lazy loading and drag/drop.'),
    uses: ['TableHeader', 'TableBody', 'TableFooter', 'Column', 'Row', 'Cell', 'ActionBar', 'DragPreview'],
    delegates: [['react-aria-components/Table', 'Grid key navigation, column sizing constraints, selection, expansion and drag/drop effects.'], ['react-aria-components/Virtualizer', 'Realized cell identity and focus persistence during scrolling.']],
    theme: spectrum('#isQuiet', 'Quiet or regular table surface with separators, selection, drop and focus styling.')
  },
  TableHeader: part('TableView', {
    verification: tablesVerification('compared', 'Compared header geometry, fill and the selection gutter. The native fixture verifies logical select-all and mixed states, including disabled rows and an empty model.'),
    size: contextualSize('width={scale ===', 'Column layout follows TableView. The extra drag and selection columns have scale-specific widths.'),
    states: states('allowsDragging isFocusVisible selectionMode'),
    interaction: action('<Checkbox styles={selectAllCheckbox}', 'Registers columns and supplies header selection controls based on the table mode, including select all for checkbox multiselection.'),
    uses: ['TableView', 'Column', ['Checkbox', '<Checkbox styles={selectAllCheckbox}']],
    delegates: [['react-aria-components/Table', 'Keyboard focus and select-all wiring for the header selection column.']],
    theme: context('<RACTableHeader', 'Header layout follows the table and applies focus treatment to extra columns.')
  }),
  TableBody: part('TableView', {
    verification: tablesVerification('compared', 'Compared body row state regions and verified the load request during tail scrolling in the native fixture.'),
    size: contextualSize('#RACTableBody', 'Data rows follow the containing table layout.'),
    states: states('isLoading'),
    interaction: action('#RACTableBody', 'Registers data rows and participates in rendering the empty and asynchronous-loading treatments.'),
    uses: ['TableView', 'Row'],
    theme: context('#RACTableBody', 'The table owns row spacing, empty and loading styling.')
  }),
  TableFooter: part('TableView', {
    verification: publicPartEvidence(tablesVerification('compared', 'Compared the Summary cell label and 40 px height. Labelled and empty screenshots verify visible text paint within the measured cell on both renderers.'), 'side-navigation-table-and-tree-parts'),
    size: contextualSize('<FooterContext.Provider', 'Summary rows use the table’s column layout and footer context.'),
    interaction: passive('Registers optional footer rows and provides footer context for their cells.'),
    uses: ['TableView', 'Row'],
    theme: spectrum('#isInFooter', 'Footer row treatment is separate from the body rows.')
  }),
  Column: part('TableHeader', {
    verification: tablesVerification('compared', 'Compared header height and sorting events. Native resize clamped at the maximum and canceled without retaining the temporary width.'),
    options: opts('ColumnProps.align ColumnProps.showDivider ColumnProps.allowsResizing'),
    size: intrinsicSize('#allowsResizing', 'Column bounds follow measured or configured widths and may be resizeable.'),
    states: states('isResizing isColumnResizable allowsSorting isFocusVisible'),
    interaction: action('#menuItems', 'Adds optional sorting and column actions and renders resize affordances for resizable columns.'),
    uses: ['TableHeader', 'ActionButton', 'Menu'],
    delegates: [['react-aria-components/Table', 'Sorting and resizing events, keyboard interactions and accessibility semantics.']],
    theme: spectrum('#isResizing', 'Uses header, divider, hover and active resize roles.')
  }),
  Row: part('TableBody', {
    verification: tablesVerification('compared', 'Compared idle, hover, pressed and selected pixels and checked selection retention when rows reordered.'),
    size: contextualSize('#density', 'The table layout decides row sizing, density and spacing.'),
    states: states('isSelected isDisabled isDropTarget isPressed isFocusVisibleWithin isInFooter'),
    interaction: action('#RACRow', 'Registers a table row and adapts it for action, selection, links and drag/drop.'),
    uses: ['TableBody', 'Cell', 'Checkbox'],
    delegates: [['react-aria-components/Table', 'Row action versus selection, keyboard navigation, link activation and focus.']],
    theme: spectrum('#isNextSelected', 'Body or footer context and neighboring selected rows affect row surface and boundaries.')
  }),
  Cell: part('Row', {
    verification: tablesVerification('compared', 'Rendered realized cells in the table region on both themes and pointer profiles. Native horizontal jumps exercised distant cell delegates.'),
    options: opts('CellProps.isSticky'),
    size: contextualSize('#ColumnProps', 'The parent column and row determine cell size and overflow.'),
    states: states('isSticky isExpanded isDisabled'),
    interaction: action('#RACCell', 'Registers grid cell content and applies sticky position, alignment and divider settings. Tree cells can include an expansion affordance.'),
    uses: ['Row', 'Column'],
    delegates: [['react-aria-components/Table', 'Cell navigation, accessible cell addressing and node focus.']],
    theme: spectrum('#isSticky', 'Sticky and tree cell treatments depend on the owning table and row.')
  }),
  EditableCell: part('Row', {
    verification: tablesVerification('compared', 'Compared open editing and keyed save events. Native checks exercised cancel and row reorder during editing.'),
    size: contextualSize('[cellRef, density, isOpen]', 'Editing surface position and dimensions depend on the underlying cell and density.'),
    states: states('isSaving isOpen isMobile isFocusVisible'),
    interaction: action("e.key === 'Escape'", 'Opens inline editing in a desktop popover or a mobile dialog. Wires submit and cancel callbacks and shows saving progress.'),
    uses: ['Row', 'Cell', 'ActionButton', 'CustomDialog', 'DialogContainer'],
    delegates: [['react-aria-components/Popover', 'Desktop editor placement, outside interactions and restoration of cell focus.'], ['react-aria-components/Dialog', 'Mobile editing containment, focus, submit and dismiss sequencing.']],
    theme: spectrum('#isSaving', 'Uses editable cell and overlay styles and keeps the action visible while saving.')
  })
});

add({
  Tabs: {
    verification: disclosureVerification('Compared controlled selected keys and commits in automatic and manual modes, a silent host write, and key preservation after reorder.', {
      additionalEvidence: ['docs/disclosure-verification.md#responsive-horizontal-tabs',
        'Compared picker thresholds and rounding, fixed-width label edits, Tab traversal, disabled key and row precedence, and keyed focus across model changes. The native accessibility tree confirmed owned options, disabled precedence and delegated focus.']
    }),
    options: opts('TabsProps.density TabsProps.labelBehavior'),
    states: states('isDisabled disabledKeys isEveryTabDisabled'),
    interaction: action('#CollapsedTabPanel', 'Coordinates tab IDs and panels and switches to a picker presentation when the layout collapses.'),
    uses: ['Tab', 'TabList', 'TabPanel', ['TabsPicker', "'./TabsPicker'"]],
    delegates: [['react-aria-components/Tabs', 'Arrow focus navigation, manual and automatic activation, disabled keys and focus transfer.']],
    theme: spectrum('#labelBehavior', 'Uses density, orientation and label visibility to choose the tab layout.')
  },
  TabList: part('Tabs', {
    verification: disclosureVerification('Compared the named list’s orientation, count, and item order, along with wrapping arrows, disabled skips, Home, End, RTL and vertical traversal.',
      {windowsOnly: 'UI Automation exposed the named TabList.'}),
    size: contextualSize('#InternalTabsContext', 'Tab list layout follows the orientation, density and available area of Tabs.'),
    states: [['expanded', '#TabListInner'], ['collapsed', '<TabsMenu']],
    interaction: action('#InternalTabsContext', 'Renders the normal tab collection or its collapsed presentation.'),
    uses: ['Tabs', 'Tab'],
    delegates: [['react-aria-components/Tabs', 'Tab traversal, scrolling a focused tab into view and collection semantics.']],
    theme: context('#InternalTabsContext', 'Uses Tabs context for density, orientation and label treatment.')
  }),
  Tab: part('TabList', {
    verification: disclosureVerification('Compared named tab enabled and selected state, keyboard activation, mouse-down selection through drag-out release, and the selected 2px underline thickness and ink.',
      {windowsOnly: 'UI Automation exposed the TabItem role, selected Overview and disabled Details.'}),
    size: contextualSize('#InternalTabsContext', 'Tab geometry follows parent density, orientation and visible content.'),
    states: states('isSelected isDisabled'),
    interaction: action('#SelectionIndicator', 'Shows the active tab indicator and supplies slot content for the normal and collapsed presentations.'),
    uses: ['TabList', 'Text'],
    delegates: [['react-aria-components/Tabs', 'Keyboard and pointer activation, selected/focused state and accessible relationship to the panel.']],
    theme: spectrum('#selectedIndicator', 'Applies selected, disabled, orientation and keyboard focus treatments.')
  }),
  TabPanel: part('Tabs', {
    verification: disclosureVerification('Only the selected tab exposed its named panel and own child. Tab reached the Overview panel or the History action. The inactive panel and child stayed absent.', {
      additionalEvidence: ['docs/disclosure-verification.md#responsive-horizontal-tabs',
        'The independent public composition compared the wide tab panel and narrow named group with their own children and verified the corresponding native accessibility roles.',
        'docs/disclosure-verification.md#stateful-responsive-tabpanel',
        'A single public TabPanel preserves the focused child across resize in stock and in the optional native semantics overlay. The overlay changes the same panel to a group.',
        'The runnable responsive example preserves its draft, caret, local edit count and focus at both widths, and its stock native panel keeps the role and scoped content.']
    }),
    size: intrinsicSize('#TabPanelProps', 'Panel follows available space, supplied content and optional height styles.'),
    states: states('isInert shouldForceMount'),
    interaction: action('#CollapsedTabPanel', 'Uses the backing tab panel normally and coordinates selected/force-mounted panel content with the collapsed presentation.'),
    uses: ['Tabs', 'Tab'],
    delegates: [['react-aria-components/Tabs', 'Panel focusability and accessible associations in the normal presentation.']],
    theme: context('#TabPanelProps', 'The selected panel applies its supplied content styles.')
  }),
  TagGroup: {
    verification: navigationVerification(false, [
      'Compared printable keys reaching the host without moving row focus in en-US, sv-SE and de-DE, then verified selection or route activation, arrows and disabled skips.']),
    size: 'TagGroupProps.size',
    options: opts('TagGroupProps.isEmphasized TagGroupProps.maxRows'),
    states: states('isCollapsed isEmpty isInvalid allowsRemoving'),
    interaction: action('#maxRows', 'Measures rows for collapsed overflow, supplies expand/collapse controls and supports a custom group action.'),
    uses: ['Tag', 'Form', 'ActionButton'],
    delegates: [['react-aria-components/TagGroup', 'Keyboard traversal, selection, removal and focus placement after removal.']],
    theme: spectrum('#isEmphasized', 'Uses field and tag roles, with emphasized selection, truncation controls and validation styles.')
  },
  Tag: part('TagGroup', {
    verification: navigationVerification(),
    size: contextualSize('#InternalTagGroupContext', 'Tag size inherits the TagGroup size.'),
    states: states('isHovered isFocusVisible isSelected isPressed isDisabled allowsRemoving'),
    interaction: action('#allowsRemoving', 'Renders selectable or navigable tag content and a removal affordance when the group allows it.'),
    uses: ['TagGroup', 'Text'],
    delegates: [['react-aria-components/TagGroup', 'Item keyboard action, deletion, selection, focus and link semantics.']],
    theme: spectrum('#isSelected', 'Uses selected, pressed, disabled and focus treatments, with contextual removal styles.')
  }),
  TextField: {
    verification: formValidationEvidence(
      textFieldVerification('compared', 'Sampled idle, focus, invalid, disabled and size states. Directed caret, selection, clipboard and error/help checks passed.', ['Windows UI Automation exposed the label and placeholder. Held Enter submitted a valid form twice in the directed and browser fixtures.', 'The archived editor and visible pinned Chromium matched live Microsoft Pinyin candidate placement and IME-owned Return before and after a window move.', 'docs/windows-ime-editor-reference.md#observed-windows-endpoints', ...formReaderEvidence]),
      'The extended provider reported typed required and invalid states and switched the description target between help, missing value and server error.'),
    size: 'TextFieldProps.size', states: states('isDisabled isInvalid isRequired'),
    interaction: action('#prefix', 'Composes a single-line input with optional prefix, field label and validation messages.'),
    uses: ['Form'],
    delegates: [['react-aria-components/TextField', 'Editing, selection, composition, platform shortcuts, form submission and validation.']],
    theme: spectrum('#isInvalid', 'Uses shared input, focus, invalid and disabled roles.')
  },
  TextArea: {
    verification: formValidationEvidence(
      textFieldVerification('compared', 'Sampled multiline height and field paint. Directed capped wheel and caret scrolling, line breaks and CJK editing were exercised.', ['The archived editor and visible pinned Chromium matched live Microsoft Pinyin placement and commit on an explicit later row, a soft wrap and a scrolled caret. The first Return committed preedit. The next inserted a line break.', 'docs/windows-ime-editor-reference.md#observed-windows-endpoints', ...formReaderEvidence]),
      'The extended provider reported the required multiline editor, switched its description target after failed submit and correction, and exposed it as the next eligible failure.'),
    size: 'TextFieldProps.size', states: states('isDisabled isInvalid isRequired'),
    interaction: action('#isFirefox', 'Composes the multiline editor with field semantics, label and validation and applies browser-specific textarea sizing treatment.'),
    uses: ['Form'],
    delegates: [['react-aria-components/TextField', 'Multiline edits, composition and selection, vertical scrolling and form validation.']],
    theme: spectrum('#TextAreaProps', 'Uses the shared input palette and multi-line text layout.')
  },
  TimeField: {
    verification: dateVerification('Matched minute wrapping, two-hour page steps and both hour-cycle transitions for filled and empty values. Compared idle light/dark.'),
    size: 'TimeFieldProps.size', states: states('isDisabled isInvalid isRequired'),
    interaction: action('<DateInput />', 'Displays editable time segments using shared date-segment styling.'),
    uses: ['Form', 'DateInput'],
    delegates: [['react-aria-components/TimeField', 'Locale hour cycle, segment entry and navigation, keyboard increments, validation and commit semantics.']],
    theme: spectrum('#isInvalid', 'Uses segmented field, label, disabled and validation roles.')
  },
  ToastContainer: {
    verification: {
      'windows-winit': {status: 'compared', evidence: ['docs/notifications.md#windows-winit', 'docs/notifications.md#show-all-motion-and-interruption', 'docs/notifications.md#known-differences']},
      'linux-wslg-wayland': {status: 'compared', evidence: ['docs/notifications.md#wslg-wayland', 'docs/notifications.md#show-all-motion-and-interruption', 'docs/notifications.md#known-differences']},
      'linux-wslg-xwayland': {status: 'compared', evidence: ['docs/notifications.md#wslg-xwayland', 'docs/notifications.md#show-all-motion-and-interruption', 'docs/notifications.md#known-differences']}
    },
    options: opts('ToastContainerProps.placement SpectrumToastValue.variant'),
    states: states('isExpanded isSingle isOpen isHovered'),
    interaction: action('startViewTransition(() => toggle()', 'Groups queued toasts into a stack with expand/collapse, close and optional action controls. Honors reduced motion for transitions.'),
    uses: ['ToastQueue', 'ActionButton', 'CloseButton'],
    delegates: [['react-aria-components/Toast', 'Announcement timing, auto-dismiss, focus management and interaction between queue and overlay.'], ['react-stately/useToastState', 'Queue progression and timer pause/resume behavior.']],
    theme: spectrum('#isExpanded', 'Uses toast surface, severity icons, stack chrome and enter/exit treatment.')
  },
  ToggleButton: {
    verification: actionVerification('ToggleButton'),
    size: 'ActionButton:ActionButtonStyleProps.size',
    options: opts('ToggleButtonProps.isEmphasized ActionButton:ActionButtonStyleProps.isQuiet ActionButton:ActionButtonStyleProps.staticColor'),
    states: states('isDisabled isPending isInGroup'),
    interaction: action('#RACToggleButton', 'Renders a toggle control with group-layout and selection/emphasis support via shared action button styles.'),
    uses: ['ToggleButtonGroup', ['ActionButton', "'./ActionButton'"]],
    delegates: [['react-aria-components/ToggleButton', 'Toggle state and press sequencing, keyboard activation and accessible pressed state.']],
    theme: spectrum('#isStaticColor', 'Shares regular, quiet, emphasized and static overlay treatment with action buttons.')
  },
  ToggleButtonGroup: {
    verification: publicPartEvidence(actionVerification('ToggleButtonGroup'), 'action-and-selection-groups'),
    size: 'ActionButtonGroup:ActionButtonGroupProps.size',
    options: opts('ToggleButtonGroupProps.isEmphasized ActionButtonGroup:ActionButtonGroupProps.orientation ActionButtonGroup:ActionButtonGroupProps.density ActionButtonGroup:ActionButtonGroupProps.isJustified ActionButtonGroup:ActionButtonGroupProps.isQuiet ActionButtonGroup:ActionButtonGroupProps.staticColor'),
    states: states('isEmphasized isJustified'),
    interaction: action('#RACToggleButtonGroup', 'Applies shared button geometry and layout to a toggle selection group.'),
    uses: [['ToggleButton', ['src/ToggleButton.tsx', '#ToggleButtonGroupContext']]],
    delegates: [['react-aria-components/ToggleButtonGroup', 'Selection mode and ordering, focus traversal between children and accessible semantics.']],
    theme: context('<ToggleButtonGroupContext.Provider', 'Toggle children receive group density, orientation, and palette options.')
  },
  Tooltip: {
    verification: overlayVerification('compared'),
    states: states('isEntering isExiting'),
    interaction: action('<AriaTooltip', 'Renders an anchored tooltip with a directional arrow and placement-specific entering/exiting motion.'),
    uses: ['TooltipTrigger', 'Provider'],
    delegates: [['react-aria-components/Tooltip', 'Collision and flipping policy, overlay positioning and accessible trigger association.']],
    theme: spectrum('#isEntering', 'Uses tooltip surface and arrow colors with placement-dependent motion.')
  },
  TooltipTrigger: helper({
    verification: overlayVerification('compared', ['docs/overlay-part-comparisons.md#tooltiptrigger']),
    options: opts('TooltipTriggerProps.placement'),
    states: states('isOpen'),
    interaction: delegated('<AriaTooltipTrigger', 'Supplies anchor configuration and open state to the backing trigger, with placement and flip settings forwarded by S2.'),
    uses: ['Tooltip'],
    delegates: [['react-aria-components/Tooltip', 'Hover and focus delays, Escape, dismissal and warm-up policy across tooltips.']],
    theme: context('<AriaTooltipTrigger', 'Trigger child owns chrome and Tooltip owns the surface.')
  }),
  TreeView: {
    verification: tablesVerification('compared', 'Compared expanded branches and selection treatment. Native checks exercised RTL, pointer and keyboard moves, loading and bounded realization.'),
    options: opts('TreeViewStyleProps.selectionStyle'),
    states: states('isEmpty isDropTarget isSelected'),
    interaction: action('#renderActionBar', 'Composes nested rows with optional selection action bar, selection affordances and drag/drop.'),
    uses: ['TreeViewItem', 'TreeViewLoadMoreItem', 'ActionBar', 'DragPreview'],
    delegates: [['react-aria-components/Tree', 'Directional navigation, expanded keys, hierarchy semantics, selection, drag/drop and focus persistence.']],
    theme: spectrum('#selectionStyle', 'Uses tree row selection, focus, checkbox and drop treatments.')
  },
  TreeViewItem: part('TreeView', {
    verification: tablesVerification('compared', 'Compared collapsed, expanded, leaf and disabled rows in the tree region and checked ancestry navigation.'),
    states: states('isExpanded isSelected isDisabled isHovered isPressed isFocusVisibleWithin allowsDragging'),
    interaction: action('<TreeItem', 'Renders a nested row with expansion, selection, action and optional drag treatments.'),
    uses: ['TreeView', 'TreeViewItemContent', 'Checkbox'],
    delegates: [['react-aria-components/Tree', 'Selection and expansion ordering, focus traversal and drag/drop event semantics.']],
    theme: spectrum('#isExpanded', 'Uses depth-dependent indentation, stateful row chrome and expansion styling.')
  }),
  TreeViewItemContent: part('TreeViewItem', {
    verification: tablesVerification('compared', 'Compared the realized folder labels and depth-dependent placement in the tree region.'),
    interaction: passive('Supplies row content and its context within a tree item.'),
    uses: ['TreeViewItem', 'Text'],
    theme: context('#TreeViewItemContentProps', 'Inherits text, geometry and accessory roles from the owning row.')
  }),
  TreeViewLoadMoreItem: part('TreeView', {
    verification: publicPartEvidence(tablesVerification('compared', 'Compared accepted load requests and the replacement child. The browser sentinel calls its host while pending, and the native model suppresses pending callbacks.'), 'side-navigation-table-and-tree-parts'),
    options: opts('TreeViewLoadMoreItemProps.loadingState'),
    states: states('isLoading isIndeterminate'),
    interaction: action('#onLoadMore', 'Registers an asynchronous load-more row and displays a progress indicator while loading.'),
    uses: ['TreeView', 'ProgressCircle'],
    delegates: [['react-aria-components/Tree', 'When the load-more row calls back and how focus interacts with newly loaded children.']],
    theme: context('#ProgressCircle', 'Loading affordance uses the progress indicator within the tree layout.')
  }),
  Autocomplete: helper({
    verification: menuPartVerification('Compared editor focus, the Granite option highlighted with Down and the key emitted by Enter.',
      localizedMenuEvidence, {
        'windows-winit': [...windowsAsyncMenuEvidence, editableMenuViewportEvidence, editableMenuModelEvidence],
        'linux-wslg-wayland': [...wslgAsyncMenuEvidence, editableMenuViewportEvidence, editableMenuModelEvidence],
        'linux-wslg-xwayland': [...wslgAsyncMenuEvidence, editableMenuViewportEvidence, editableMenuModelEvidence],
      }),
    interaction: delegated(null, 'S2 re-exports React Aria Autocomplete.'),
    delegates: [['react-aria-components/Autocomplete', 'Local options, collection filtering, keyboard focus/active-descendant behavior, text composition, selection and announcements.']],
    theme: unstyled('The S2 re-export supplies no styling. Child styling and any delegated theme behavior need review.')
  }),
  Collection: helper({
    interaction: delegated(null, 'S2 re-exports the React Aria collection builder for collection children.'),
    delegates: [['react-aria/Collection', 'Item identity, dynamic rebuild and caching, child relationships and how collection consumers observe changes.']],
    theme: unstyled('The S2 re-export supplies no palette. Collection consumers render their items.'),
    verification: publicPartEvidence(collectionVerification('compared'), 'compositions-and-collection')
  }),
  FileTrigger: helper({
    interaction: delegated(null, 'S2 re-exports the React Aria file trigger.'),
    delegates: [['react-aria-components/FileTrigger', 'File and directory selection options, filter policy, activation, cancellation and emitted file payload.']],
    theme: unstyled('The S2 re-export supplies no styling. Trigger children and the file picker supply presentation.'),
    verification: transferVerification
  })
});
