// SPDX-License-Identifier: Apache-2.0
import React, {useCallback, useEffect, useId, useLayoutEffect, useMemo, useRef, useState} from 'react';
import {ActionButton} from '@react-spectrum/s2/ActionButton';
import {pressScale} from '@react-spectrum/s2/pressScale';
import {Autocomplete} from '@react-spectrum/s2/Autocomplete';
import {SearchField} from '@react-spectrum/s2/SearchField';
import {Tag, TagGroup} from '@react-spectrum/s2/TagGroup';
import AppsIcon from '@react-spectrum/s2/icons/Apps';
import BellIcon from '@react-spectrum/s2/icons/Bell';
import CalendarIcon from '@react-spectrum/s2/icons/Calendar';
import CheckmarkIcon from '@react-spectrum/s2/icons/Checkmark';
import ChevronDownIcon from '@react-spectrum/s2/icons/ChevronDown';
import CloseIcon from '@react-spectrum/s2/icons/Close';
import ColorIcon from '@react-spectrum/s2/icons/Color';
import CursorClickIcon from '@react-spectrum/s2/icons/CursorClick';
import FileAddIcon from '@react-spectrum/s2/icons/FileAdd';
import FileTextIcon from '@react-spectrum/s2/icons/FileText';
import LayersIcon from '@react-spectrum/s2/icons/Layers';
import ListBulletedIcon from '@react-spectrum/s2/icons/ListBulleted';
import MenuIcon from '@react-spectrum/s2/icons/MenuHamburger';
import RectangleIcon from '@react-spectrum/s2/icons/RectangleHoriz';
import SearchIcon from '@react-spectrum/s2/icons/Search';
import StarIcon from '@react-spectrum/s2/icons/Star';
import SwitchIcon from '@react-spectrum/s2/icons/Switch';
import TableIcon from '@react-spectrum/s2/icons/Table';
import TagIcon from '@react-spectrum/s2/icons/Tag';
import TextIcon from '@react-spectrum/s2/icons/Text';
import NumbersIcon from '@react-spectrum/s2/icons/TextNumbers';
import UserAvatarIcon from '@react-spectrum/s2/icons/UserAvatar';
import GridIcon from '@react-spectrum/s2/icons/ViewGrid';
import {Button} from 'react-aria-components/Button';
import {Dialog} from 'react-aria-components/Dialog';
import {ListBox, ListBoxItem, Text} from 'react-aria-components/ListBox';
import {Modal, ModalOverlay} from 'react-aria-components/Modal';
import {s} from 'site-styles';
import './search.css';

const sections = [['all', 'All'], ['components', 'Components'], ['guides', 'Guides']];
const familyIcons = {
  actions: SwitchIcon,
  button: CursorClickIcon,
  cards: GridIcon,
  collections: ListBulletedIcon,
  colors: ColorIcon,
  content: TextIcon,
  dates: CalendarIcon,
  disclosure: ChevronDownIcon,
  divider: RectangleIcon,
  guide: FileTextIcon,
  identity: UserAvatarIcon,
  indicators: StarIcon,
  menus: MenuIcon,
  navigation: TagIcon,
  notifications: BellIcon,
  numbers: NumbersIcon,
  overlays: LayersIcon,
  selection: CheckmarkIcon,
  tables: TableIcon,
  'text-fields': TextIcon,
  transfer: FileAddIcon
};

function searchEntries(search, query, section) {
  const term = query.trim().toLowerCase();
  const words = term.split(/\s+/);
  function rank({name}) {
    const match = name.toLowerCase();
    if (match === term) return 0;
    if (match.startsWith(term)) return 1;
    return match.includes(term) ? 2 : 3;
  }
  return search.filter(({name, category}) => {
    const scope = category === 'Guide' ? 'guides' : 'components';
    const text = `${name} ${category}`.toLowerCase();
    return (section === 'all' || section === scope) && words.every(word => text.includes(word));
  }).sort((a, b) => rank(a) - rank(b));
}

function isEditable(element) {
  return element instanceof HTMLElement && (element.isContentEditable ||
    element.closest('input,textarea,select,[role="textbox"],[role="searchbox"]'));
}

function SearchCard({entry, base, current, family}) {
  const ref=useRef(null);
  const {name, path, category} = entry;
  const Icon = familyIcons[family] ?? AppsIcon;
  return <ListBoxItem ref={ref} id={path} href={base + path} textValue={name} style={pressScale(ref)}
    aria-current={current ? 'page' : undefined} className={'ch-search-card '+s.transition}>
    <div aria-hidden="true" className="ch-search-art" data-family={family}><Icon/></div>
    <div className="ch-search-card-label">
      <Text slot="label" className={s.ui}>{name}</Text>
      <Text slot="description" className={s.detail}>{category === name ? 'Component' : category}</Text>
    </div>
  </ListBoxItem>;
}

// Adobe React Spectrum 064154814f6de5cd96968947b982431f8e6ff605,
// packages/dev/s2-docs/src/{Header,SearchMenuTrigger,SearchMenu,MobileSearchMenu,ComponentCardView}.tsx.
// Check typing from the trigger, / and Ctrl/Cmd+K, grid navigation, dismissal and focus at desktop and phone widths.
export function DocumentationSearch({base, search, groups, path}) {
  const [isOpen, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [section, setSection] = useState('all');
  const [shortcutLabel, setShortcutLabel] = useState('Ctrl K');
  const triggerRef = useRef(null);
  const requestedOpen = useRef(false);
  const viewTransition = useRef(null);
  const committed = useRef(null);
  useLayoutEffect(() => {
    committed.current?.();
    committed.current = null;
  }, [isOpen]);
  const previousPath = useRef(path);
  const dialogId = useId();
  const results = useMemo(() => searchEntries(search, query, section), [search, query, section]);
  const families = useMemo(() => new Map(groups.map(({id, title}) => [title, id])), [groups]);

  const changeOpen = useCallback((open, initialQuery = '') => {
    if (requestedOpen.current === open) return;
    requestedOpen.current = open;
    if (open) triggerRef.current?.focus({preventScroll: true});
    const update = () => {
      if (open) {
        setQuery(initialQuery);
        setSection('all');
      }
      setOpen(open);
    };
    const html = document.documentElement;
    committed.current?.();
    committed.current = null;
    viewTransition.current?.skipTransition();
    viewTransition.current = null;
    if (!document.startViewTransition || matchMedia('(prefers-reduced-motion: reduce)').matches) {
      html.classList.remove('ch-search-transition');
      update();
      return;
    }

    html.classList.add('ch-search-transition');
    const transition = document.startViewTransition(() => {
      if (viewTransition.current !== transition || triggerRef.current?.getAttribute('aria-expanded')===String(open)) return;
      return new Promise(resolve => {
        committed.current = resolve;
        update();
      });
    });
    viewTransition.current = transition;
    function done() {
      if (viewTransition.current !== transition) return;
      viewTransition.current = null;
      html.classList.remove('ch-search-transition');
    }
    transition.finished.then(done, done);
  }, []);

  useEffect(() => {
    if (previousPath.current !== path) changeOpen(false);
    previousPath.current = path;
  }, [changeOpen, path]);

  useEffect(() => {
    setShortcutLabel(/Mac|iP(?:hone|ad|od)/.test(navigator.platform) ? '⌘K' : 'Ctrl K');
    function onShortcut(event) {
      if (event.isComposing) return;
      const open = requestedOpen.current;
      // A different dialog can temporarily hide the header from the accessibility tree.
      if (!open && triggerRef.current?.closest('[aria-hidden="true"],[inert]')) return;
      const find = !event.altKey && !event.shiftKey && (event.ctrlKey || event.metaKey) &&
        event.key.toLowerCase() === 'k';
      const slash = !open && event.key === '/' && !event.ctrlKey && !event.metaKey &&
        !event.altKey && !isEditable(event.target) && !isEditable(document.activeElement);
      if (!(find || slash || (open && event.key === 'Escape'))) return;
      event.preventDefault();
      event.stopPropagation();
      if (!event.repeat) changeOpen(!open);
    }
    document.addEventListener('keydown', onShortcut, true);
    return () => document.removeEventListener('keydown', onShortcut, true);
  }, [changeOpen]);

  return <>
    <Button ref={triggerRef} aria-label="Search documentation" aria-haspopup="dialog"
      aria-expanded={isOpen} aria-controls={isOpen ? dialogId : undefined}
      aria-keyshortcuts="Control+K Meta+K /"
      className={state => 'search js-only ' + s.searchButton(state)}
      onPress={() => changeOpen(true)}
      onKeyDown={event => {
        if (!event.nativeEvent.isComposing && !event.ctrlKey && !event.metaKey && !event.altKey &&
            (event.key === 'ArrowDown' || (event.key.length === 1 && event.key !== ' '))) {
          event.preventDefault();
          changeOpen(true, event.key === 'ArrowDown' ? '' : event.key);
        } else {
          event.continuePropagation();
        }
      }}>
      <SearchIcon/>
      <span className="ch-search-label">Search docs</span>
      <kbd className={'ch-shortcut ' + s.shortcut} aria-hidden="true">{shortcutLabel}</kbd>
    </Button>
    <ModalOverlay className={'ch-search-underlay '+s.searchOverlay} isOpen={isOpen} isDismissable isKeyboardDismissDisabled
      onOpenChange={open => changeOpen(open)}>
      <Modal className={'ch-search-panel ' + s.searchPanel}>
        <Dialog id={dialogId} className="ch-search-dialog" aria-label="Search documentation">
          <div className="ch-search-content" onKeyDownCapture={event => {
            if (event.key !== 'Enter' || event.nativeEvent.isComposing ||
                !event.target.matches('input') || event.target.getAttribute('aria-activedescendant')) return;
            const first = event.currentTarget.querySelector('[role="option"][href]');
            if (!first) return;
            event.preventDefault();
            event.stopPropagation();
            first.click();
          }}>
            <div className="ch-search-identity">
              <img alt="" width="34" height="34" src={base + 'assets/mark.svg'}/>
              <span className={'ch-search-brand ' + s.brand}>Chrovelleaf</span>
              <span className={'ch-search-description ' + s.small}>Rust + Slint</span>
            </div>
            <ActionButton isQuiet aria-label="Close search" UNSAFE_className="ch-search-close "
              onPress={() => changeOpen(false)}><CloseIcon/></ActionButton>
            <TagGroup aria-label="Sections" selectionMode="single" disallowEmptySelection
              escapeKeyBehavior="none" selectedKeys={[section]} UNSAFE_className="ch-search-sections "
              onSelectionChange={keys => setSection([...keys][0])}>
              {sections.map(([id, label]) => <Tag key={id} id={id}>{label}</Tag>)}
            </TagGroup>
            <Autocomplete inputValue={query} onInputChange={setQuery}>
              <SearchField aria-label="Search guides and components" placeholder="Search guides and components…"
                size="L" autoFocus UNSAFE_className="ch-search-field "/>
              <ListBox aria-label="Search results" layout="grid" className="ch-search-results"
                selectionMode="single" selectionBehavior="replace" escapeKeyBehavior="none" linkBehavior="override"
                selectedKeys={path ? [path] : []} disallowEmptySelection onAction={key => {
                  if (key === path) changeOpen(false);
                }}
                items={results}
                renderEmptyState={() => <p role="status" className={s.note}>
                  No matches. Try a guide title or a component name.
                </p>}>
                {entry => <SearchCard entry={entry} base={base} current={entry.path === path}
                  family={entry.category === 'Guide' ? 'guide' : families.get(entry.category)}/>}
              </ListBox>
            </Autocomplete>
          </div>
        </Dialog>
      </Modal>
    </ModalOverlay>
  </>;
}
