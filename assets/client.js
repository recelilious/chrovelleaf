// SPDX-License-Identifier: Apache-2.0
'use strict';
const $ = selector => document.querySelector(selector);
const all = selector => [...document.querySelectorAll(selector)];
const base = document.body.dataset.base;
const root = document.documentElement;
const theme = $('.theme');
function themeLabel() {
  theme.setAttribute('aria-label', 'Switch to ' + (root.dataset.theme === 'dark' ? 'light' : 'dark') + ' theme');
}
themeLabel();
theme.onclick = () => {
  root.dataset.theme = root.dataset.theme === 'dark' ? 'light' : 'dark';
  themeLabel();
  try { localStorage.setItem('chrovelleaf.theme',root.dataset.theme); } catch {}
};
function menu(open) {
  $('#nav').classList.toggle('open',open);
  $('.hamburger').setAttribute('aria-expanded',String(open));
}
$('.hamburger').onclick = () => menu(!$('#nav').classList.contains('open'));
document.addEventListener('click', e => {
  if (!e.target.closest('.hamburger')) menu(false);
});
document.addEventListener('focusin',e => {
  if (!e.target.closest('header')) menu(false);
});

const dialog = $('dialog');
const query = $('.query input');
const results = $('#results');
let active;
function matches(name, category, text) {
  const words = text.toLowerCase().trim().split(/\s+/);
  const terms = (name + ' ' + category).toLowerCase();
  return words.every(word => terms.includes(word));
}
function select(i) {
  const links = [...results.querySelectorAll('a')];
  if (!links.length) return;
  active = (i + links.length) % links.length;
  links.forEach((link,n) => link.classList.toggle('active', n === active));
  links[active].scrollIntoView({block:'nearest'});
  query.setAttribute('aria-activedescendant',links[active].id);
}
function showResults() {
  results.replaceChildren();
  query.removeAttribute('aria-activedescendant');
  const term = query.value.trim().toLowerCase();
  const rank = entry => {
    const name = entry.name.toLowerCase();
    return name === term ? 0 : name.startsWith(term) ? 1 : name.includes(term) ? 2 : 3;
  };
  const found = window.docIndex.filter(e => matches(e.name,e.category,term))
    .sort((a,b) => rank(a) - rank(b));
  for (const {name,path,category} of found) {
    const link = document.createElement('a');
    link.id = 'result-' + results.childElementCount;
    link.textContent = name;
    link.href = base + path;
    const label = document.createElement('span');
    label.textContent = category;
    link.append(label);
    results.append(link);
  }
  if (found.length) select(0);
  else {
    const message = document.createElement('p');
    message.textContent = 'No results. Try a component name or a guide title.';
    message.role = 'status';
    results.append(message);
  }
}
function search() {
  menu(false);
  dialog.showModal();
  query.value = '';
  query.focus();
  showResults();
}
$('.search').onclick = search;
$('.query button').onclick = () => dialog.close();
dialog.addEventListener('click',e => {
  if (e.target === dialog || e.target.closest('a')) dialog.close();
});
document.addEventListener('keydown',e => {
  if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
    e.preventDefault();
    if (dialog.open) dialog.close();
    else search();
  }
  if (e.key === 'Escape' && $('#nav').classList.contains('open')) {
    menu(false);
    $('.hamburger').focus();
  }
});
query.oninput = showResults;
query.setAttribute('aria-controls','results');
query.onkeydown = event => {
  if (event.key === 'Enter') {
    event.preventDefault();
    $('#results a.active')?.click();
  }
  if (event.key === 'ArrowUp' || event.key === 'ArrowDown') {
    event.preventDefault();
    select(active + (event.key === 'ArrowUp' ? -1 : 1));
  }
};

let toast;
function announce(message) {
  clearTimeout(toast);
  $('#announcement').textContent = message;
  toast = setTimeout(() => $('#announcement').textContent = '',2600);
}
for (const copy of all('.copy')) {
  copy.onclick = async () => {
    const code = copy.closest('.code').querySelector('code');
    try {
      await navigator.clipboard.writeText(code.textContent);
      announce('Copied to clipboard');
    } catch {
      const selection = getSelection();
      selection.selectAllChildren(code);
      announce('Code selected. Use your device’s Copy command.');
    }
  };
}
const filter = $('.filter input');
if (filter) filter.oninput = () => {
  let count = 0;
  for (const section of all('.catalog section')) {
    const family = section.querySelector('h2').textContent;
    const before = count;
    for (const link of section.querySelectorAll('a')) {
      link.hidden = !matches(link.textContent,family,filter.value);
      if (!link.hidden) count++;
    }
    section.hidden = before === count;
  }
  $('.filter output').textContent = count + (count === 1 ? ' import' : ' imports');
  $('#empty').hidden = count !== 0;
};

const art = $('#art');
if (art) {
  for (const button of all('[data-mode]')) button.onclick = () => {
    for (const item of all('[data-mode]')) item.setAttribute('aria-pressed',String(item === button));
    art.src = base + 'assets/' + button.dataset.mode + '.svg';
    art.alt = button.getAttribute('aria-label');
  };
  for (const button of all('[data-hue]')) button.onclick = () => {
    for (const item of all('[data-hue]')) item.setAttribute('aria-pressed',String(item === button));
    const color = button.style.getPropertyValue('--swatch');
    $('.studio').style.setProperty('--tint',color);
    art.style.setProperty('--hue',button.dataset.hue + 'deg');
    $('#hex').textContent = color;
  };
  for (const range of all('input[type=range]')) range.oninput = () => {
    const value = range.value + '%';
    range.style.setProperty('--value',value);
    $('output[for=' + range.id + ']').textContent = value;
    if (range.id === 'opacity') art.style.opacity = range.value / 100;
  };
  $('#save').onclick = () => {
    $('#save').textContent = 'Saved ✓';
    announce('Preview saved');
  };
  $('#discard').onclick = () => {
    $('#save').textContent = 'Save changes';
    announce('Button preview reset');
  };
}
const replay = $('#replay');
if (replay) {
  const label = replay.innerHTML;
  replay.setAttribute('aria-pressed','false');
  replay.onclick = () => {
    const play = replay.getAttribute('aria-pressed') !== 'true';
    replay.setAttribute('aria-pressed',String(play));
    $('#recording').src = base + 'assets/' + (play ? 'interaction.gif' : 'preview.png');
    replay.innerHTML = play ? 'Stop interaction' : label;
  };
}
