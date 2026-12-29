// The pop-up's part for a carousel: its slides, their order, and its name.
import { plural } from '../../core/platforms.js';
import { editGroup, moveSlide, takeOut } from './carousels.js';
import { h } from './dom.js';
import { startSlideDrag } from './drag.js';
import { picture } from './parts.js';
import { find, redrawDetail, redrawLeftField, ui } from './state.js';

function showSlide(index) {
  ui.slideIndex = index;
  redrawDetail();
}

const slideButton = (item, slide, i) => h('button', {
  type: 'button', class: 'slide', 'data-index': i, 'data-key': `slide-${i}`, 'aria-current': i === ui.slideIndex ? 'true' : null,
  'aria-label': `Slide ${i + 1}, ${slide.name}`, onclick: () => showSlide(i), onpointerdown: (e) => startSlideDrag(e, item, i),
}, picture(`slide-${slide.id}`, slide, { draggable: 'false' }), h('span', { class: 'order' }, String(i + 1)));

export function slidesPart(item) {
  const at = ui.slideIndex;
  const last = item.slides.length - 1;
  const move = (label, to) => h('button', {
    type: 'button', class: 'btn', disabled: to < 0 || to > last, 'data-key': `slide-${label}`, onclick: () => moveSlide(item, at, to),
  }, label);
  return [
    h('p', { class: 'slide-name' }, `Slide ${at + 1} of ${last + 1}: ${item.slides[at].name}`),
    h('ol', { class: 'slides' }, item.slides.map((slide, i) => h('li', {}, slideButton(item, slide, i)))),
    h('p', { class: 'slide-hint' }, 'Drag slides to reorder them.',
      item.missing > 0 && ` ${plural(item.missing, 'file')} can’t be found right now.`),
    h('div', { class: 'slide-tools' }, move('Move earlier', at - 1), move('Move later', at + 1),
      h('button', { type: 'button', class: 'btn', 'data-key': 'slide-out', onclick: () => takeOut(item, at) }, 'Take out slide')),
  ];
}

export const carouselName = (item) => h('label', { class: 'group-name' }, 'Carousel name', h('input', {
  type: 'text', value: item.name, maxlength: 120, 'data-key': 'group-name', onblur: redrawLeftField,
  onchange: (e) => { const name = e.target.value.trim(); if (name && name !== item.name) editGroup(find(item.id), { name }, `Renamed to ${name}`); },
}));
