import { createPractice } from './fractions.js';

const byId = id => document.getElementById(id);

// Her çubuk bir bütündür. Dar ekranda ayırt edilemeyecek kadar çok parçayı
// çizmek yerine işlemi ve sayısal açıklamayı göster.
function drawSum({ common, total }) {
  const figure = byId('practice-visual');
  const strips = byId('practice-strips');
  strips.replaceChildren();
  const rows = Math.max(1, Math.ceil(total / common));
  figure.hidden = common > 40 || rows > 4;
  if (figure.hidden) return;

  for (let row = 0; row < rows; row++) {
    const strip = document.createElement('div');
    strip.className = 'practice-strip';
    for (let col = 0; col < common; col++) {
      const part = document.createElement('span');
      if (row * common + col < total) part.className = 'filled';
      strip.append(part);
    }
    strips.append(strip);
  }
  byId('practice-caption').textContent =
    `Her çubuk 1 bütün, her parça 1/${common}. Toplam ${total} parça boyalı.`;
}

export function startPractice(onMaterial) {
  const form = byId('practice-form');
  const input = byId('practice-input');
  const error = byId('practice-error');
  const result = byId('practice-result');
  let current = null;

  byId('practice').hidden = false;

  function clear() {
    current = null;
    result.hidden = true;
    input.removeAttribute('aria-invalid');
    error.textContent = '';
    onMaterial(null);
  }

  function showLevel() {
    if (!current) return;
    const level = form.elements.level.value;
    const material = current.levels[level];
    const label = form.querySelector('input:checked').labels[0].textContent.trim();
    byId('practice-level-title').textContent = label + ' düzey';
    byId('practice-explanation').textContent = material;
    onMaterial({ title: current.expression, level, material });
  }

  form.addEventListener('submit', event => {
    event.preventDefault();
    clear();
    try {
      current = createPractice(input.value);
    } catch (failure) {
      if (!(failure instanceof RangeError)) throw failure;
      input.setAttribute('aria-invalid', 'true');
      error.textContent = failure.message;
      input.focus();
      return;
    }
    byId('practice-equation').textContent = current.expression + ' = ' + current.result;
    drawSum(current);
    showLevel();
    result.hidden = false;
    byId('practice-result-title').focus({ preventScroll: true });
    result.scrollIntoView({ block: 'nearest' });
  });

  form.addEventListener('change', event => {
    if (event.target.name === 'level') showLevel();
  });
  input.addEventListener('input', clear);
  form.addEventListener('reset', () => {
    clear();
    input.focus();
  });
  for (const button of form.querySelectorAll('[data-example]')) {
    button.addEventListener('click', () => {
      input.value = button.textContent.trim();
      form.requestSubmit();
    });
  }
}
