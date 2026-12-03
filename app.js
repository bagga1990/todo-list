/* Список задач: создание, отметка, редактирование, удаление, фильтры.
   Данные живут в localStorage, поэтому переживают перезагрузку страницы. */

const STORAGE_KEY = 'todo-list:v1';
const NBSP = ' ';

const els = {
  form: document.getElementById('new-task'),
  input: document.getElementById('new-task-input'),
  list: document.getElementById('task-list'),
  empty: document.getElementById('empty'),
  emptyTitle: document.getElementById('empty-title'),
  emptyText: document.getElementById('empty-text'),
  footer: document.getElementById('list-footer'),
  counter: document.getElementById('counter'),
  clear: document.getElementById('clear-done'),
  filters: document.querySelectorAll('[data-filter]'),
  date: document.getElementById('today'),
  toast: document.getElementById('toast'),
  toastText: document.getElementById('toast-text'),
  toastUndo: document.getElementById('toast-undo'),
  template: document.getElementById('task-template'),
};

const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)');

/* ---------- Хранилище ---------- */

function load() {
  try {
    const raw = JSON.parse(localStorage.getItem(STORAGE_KEY));
    if (!Array.isArray(raw)) return [];
    return raw.filter(
      (t) => t && typeof t.id === 'string' && typeof t.title === 'string'
    );
  } catch {
    return [];
  }
}

function save() {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(tasks));
  } catch {
    /* приватный режим или переполнение: работаем в памяти */
  }
}

let tasks = load();
let filter = readFilterFromHash();

/* ---------- Утилиты ---------- */

const uid = () =>
  crypto.randomUUID ? crypto.randomUUID() : Date.now().toString(36) + Math.random().toString(36).slice(2);

const plural = new Intl.PluralRules('ru');
function pluralize(n, forms) {
  const map = { one: forms[0], few: forms[1], many: forms[2], other: forms[1] };
  return map[plural.select(n)];
}

// Неразрывный пробел после коротких слов: правило типографики проекта
// Lookbehind не съедает пробел перед словом, поэтому цепочки «и в банк» тоже обрабатываются
const SHORT = /(?<=^|[\s\u00A0(«])(в|во|без|до|для|за|из|к|ко|на|над|о|об|от|по|под|при|про|с|со|у|и|а|но|да|или|ни|не|что|как)\s+/giu;
function typograph(str) {
  return str.replace(SHORT, '$1' + NBSP).replace(/\s+—/g, NBSP + '—');
}

function readFilterFromHash() {
  const f = location.hash.replace('#/', '');
  return ['all', 'active', 'done'].includes(f) ? f : 'all';
}

/* ---------- Рендер ---------- */

function visible(task) {
  if (filter === 'active') return !task.done;
  if (filter === 'done') return task.done;
  return true;
}

function createRow(task) {
  const node = els.template.content.firstElementChild.cloneNode(true);
  node.dataset.id = task.id;
  updateRow(node, task);
  return node;
}

function updateRow(node, task) {
  const box = node.querySelector('.task__check');
  const title = node.querySelector('.task__title');
  node.classList.toggle('is-done', task.done);
  box.checked = task.done;
  box.setAttribute('aria-label', `${task.done ? 'Вернуть в работу' : 'Отметить выполненной'}: ${task.title}`);
  node.querySelector('.task__edit-btn').setAttribute('aria-label', `Изменить: ${task.title}`);
  node.querySelector('.task__delete').setAttribute('aria-label', `Удалить: ${task.title}`);
  title.textContent = typograph(task.title);
}

function render({ animate = true } = {}) {
  // Сверяем DOM со списком, не пересоздавая строки: так анимации не перезапускаются
  const root = document.documentElement;
  if (!animate) root.classList.remove('is-ready');
  const shown = tasks.filter(visible);
  const liveRows = () => [...els.list.children].filter((n) => !n.classList.contains('is-leaving'));
  const existing = new Map([...els.list.children].map((li) => [li.dataset.id, li]));

  shown.forEach((task, i) => {
    let li = existing.get(task.id);
    if (li) {
      existing.delete(task.id);
      if (li.classList.contains('is-leaving')) cancelLeave(li);
      updateRow(li, task);
    } else {
      li = createRow(task);
      if (animate) {
        li.classList.add('is-entering');
        setTimeout(() => li.classList.remove('is-entering'), 260);
      }
    }
    const anchor = liveRows()[i];
    if (anchor !== li) els.list.insertBefore(li, anchor || null);
  });
  existing.forEach((li) => removeRow(li, animate));
  if (!animate) {
    void root.offsetHeight;
    requestAnimationFrame(() => root.classList.add('is-ready'));
  }

  renderMeta(shown.length);
  save();
}

function renderMeta(shownCount) {
  const total = tasks.length;
  const left = tasks.filter((t) => !t.done).length;
  const done = total - left;

  els.counter.textContent = total
    ? `${left}${NBSP}${pluralize(left, ['задача', 'задачи', 'задач'])} ${left === 1 ? 'осталась' : 'осталось'}`
    : '';
  els.clear.hidden = done === 0;
  els.footer.hidden = total === 0;

  els.filters.forEach((btn) => {
    const active = btn.dataset.filter === filter;
    btn.setAttribute('aria-pressed', String(active));
    const count = btn.querySelector('.filter__count');
    if (count) {
      count.textContent =
        btn.dataset.filter === 'all' ? total : btn.dataset.filter === 'active' ? left : done;
    }
  });

  const isEmpty = shownCount === 0;
  els.empty.hidden = !isEmpty;
  if (isEmpty) {
    const copy = {
      all: ['Список пуст', 'Запишите первую задачу. Всё сохранится, даже если закрыть вкладку.'],
      active: ['Всё сделано', 'Активных задач нет. Можно выдохнуть или добавить новую.'],
      done: ['Пока ничего не выполнено', 'Отмеченные задачи будут собираться здесь.'],
    }[filter];
    els.emptyTitle.textContent = typograph(copy[0]);
    els.emptyText.textContent = typograph(copy[1]);
  }
}

/* ---------- Анимация удаления строки ---------- */

function removeRow(li, animate = true) {
  if (li.classList.contains('is-leaving')) return;
  if (li.contains(document.activeElement)) focusNeighbor(li);
  if (!animate) {
    li.remove();
    return;
  }
  li.classList.add('is-leaving');
  // Удаляем узел только после схлопывания высоты, иначе соседи дёргаются
  const prop = reduceMotion.matches ? 'opacity' : 'grid-template-rows';
  const ctrl = new AbortController();
  const done = () => {
    ctrl.abort();
    clearTimeout(li._leaveTimer);
    li.remove();
  };
  li.addEventListener(
    'transitionend',
    (e) => e.target === li && e.propertyName === prop && done(),
    { signal: ctrl.signal }
  );
  li._leave = ctrl;
  li._leaveTimer = setTimeout(done, reduceMotion.matches ? 220 : 380); // страховка
}

// Фокус не должен теряться в <body>, когда строка с ним уходит
function focusNeighbor(li) {
  const alive = (n) => n && n !== li && n.classList.contains('task') && !n.classList.contains('is-leaving');
  let next = li.nextElementSibling;
  while (next && !alive(next)) next = next.nextElementSibling;
  let prev = li.previousElementSibling;
  while (prev && !alive(prev)) prev = prev.previousElementSibling;
  const target = next || prev;
  (target ? target.querySelector('.task__check') : els.input).focus({ preventScroll: true });
}

function cancelLeave(li) {
  li._leave?.abort();
  clearTimeout(li._leaveTimer);
  li.classList.remove('is-leaving');
}

/* ---------- Действия ---------- */

function addTask(title) {
  const clean = title.replace(/\s+/g, ' ').trim();
  if (!clean) return false;
  tasks.unshift({ id: uid(), title: clean, done: false, createdAt: Date.now() });
  if (filter === 'done') setFilter('all');
  render();
  return true;
}

function toggleTask(id) {
  const t = tasks.find((x) => x.id === id);
  if (!t) return;
  t.done = !t.done;
  render();
}

let lastRemoved = null;
function deleteTasks(ids) {
  const removed = [];
  tasks = tasks.filter((t, index) => {
    if (ids.includes(t.id)) {
      removed.push({ task: t, index });
      return false;
    }
    return true;
  });
  if (!removed.length) return;
  lastRemoved = removed;
  render();
  showToast(
    removed.length === 1
      ? 'Задача удалена'
      : `Удалено ${removed.length}${NBSP}${pluralize(removed.length, ['задача', 'задачи', 'задач'])}`
  );
}

function undoDelete() {
  if (!lastRemoved) return;
  lastRemoved.forEach(({ task, index }) => tasks.splice(Math.min(index, tasks.length), 0, task));
  lastRemoved = null;
  hideToast();
  render();
}

function renameTask(id, title) {
  const t = tasks.find((x) => x.id === id);
  if (!t) return;
  const clean = title.replace(/\s+/g, ' ').trim();
  if (!clean) {
    deleteTasks([id]);
    return;
  }
  t.title = clean;
  render();
}

function setFilter(next) {
  filter = next;
  if (location.hash !== `#/${next}`) history.replaceState(null, '', `#/${next}`);
  render({ animate: false }); // фильтрация не анимируется: это смена данных
}

/* ---------- Редактирование ---------- */

function startEdit(li) {
  if (li.classList.contains('is-editing')) return;
  const task = tasks.find((t) => t.id === li.dataset.id);
  if (!task) return;
  const title = li.querySelector('.task__title');
  const input = document.createElement('input');
  input.className = 'task__edit';
  input.value = task.title;
  input.maxLength = 200;
  input.setAttribute('aria-label', 'Изменить задачу');
  li.classList.add('is-editing');
  title.after(input);
  input.focus();
  input.setSelectionRange(input.value.length, input.value.length);

  let finished = false;
  const finish = (commit) => {
    if (finished) return;
    finished = true;
    const hadFocus = document.activeElement === input;
    li.classList.remove('is-editing');
    if (hadFocus) li.querySelector('.task__edit-btn').focus({ preventScroll: true });
    input.remove();
    if (commit) renameTask(task.id, input.value);
  };
  input.addEventListener('keydown', (e) => {
    // preventDefault: иначе тот же Enter нажмёт кнопку «изменить», на которую вернулся фокус
    if (e.key === 'Enter') {
      e.preventDefault();
      finish(true);
    }
    if (e.key === 'Escape') {
      e.preventDefault();
      finish(false);
    }
  });
  input.addEventListener('blur', () => finish(true));
}

/* ---------- Тост с отменой ---------- */

let toastTimer;
const TOAST_MS = 6000;
let toastHold = false;
function armToast() {
  clearTimeout(toastTimer);
  if (!toastHold) toastTimer = setTimeout(hideToast, TOAST_MS);
}
// Пока курсор или фокус на тосте, он не исчезает (WCAG 2.2.1)
['mouseenter', 'focusin'].forEach((ev) =>
  els.toast.addEventListener(ev, () => {
    toastHold = true;
    clearTimeout(toastTimer);
  })
);
['mouseleave', 'focusout'].forEach((ev) =>
  els.toast.addEventListener(ev, () => {
    toastHold = els.toast.matches(':hover') || els.toast.contains(document.activeElement);
    if (!toastHold && els.toast.classList.contains('is-visible')) armToast();
  })
);

function showToast(text) {
  els.toastText.textContent = text;
  els.toast.hidden = false;
  void els.toast.offsetWidth; // зафиксировать стартовое состояние перед fade-in
  requestAnimationFrame(() => els.toast.classList.add('is-visible'));
  armToast();
}
function hideToast() {
  clearTimeout(toastTimer);
  toastHold = false;
  if (els.toast.contains(document.activeElement)) els.input.focus({ preventScroll: true });
  els.toast.classList.remove('is-visible');
  setTimeout(() => {
    if (!els.toast.classList.contains('is-visible')) els.toast.hidden = true;
  }, 220);
}

/* ---------- События ---------- */

els.form.addEventListener('submit', (e) => {
  e.preventDefault();
  if (addTask(els.input.value)) {
    els.input.value = '';
  } else {
    els.form.classList.remove('is-shaking');
    void els.form.offsetWidth;
    els.form.classList.add('is-shaking');
  }
  els.input.focus();
});

els.list.addEventListener('change', (e) => {
  if (e.target.matches('.task__check')) toggleTask(e.target.closest('.task').dataset.id);
});

els.list.addEventListener('click', (e) => {
  const li = e.target.closest('.task');
  if (!li) return;
  if (e.target.closest('.task__delete')) deleteTasks([li.dataset.id]);
  if (e.target.closest('.task__edit-btn')) startEdit(li);
});

els.list.addEventListener('dblclick', (e) => {
  const li = e.target.closest('.task');
  if (li && e.target.closest('.task__title')) startEdit(li);
});

els.filters.forEach((btn) => btn.addEventListener('click', () => setFilter(btn.dataset.filter)));

els.clear.addEventListener('click', () => {
  deleteTasks(tasks.filter((t) => t.done).map((t) => t.id));
  if (els.clear.hidden) els.input.focus({ preventScroll: true });
});
els.toastUndo.addEventListener('click', undoDelete);

document.addEventListener('keydown', (e) => {
  if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'z' && lastRemoved && document.activeElement?.tagName !== 'INPUT') {
    e.preventDefault();
    undoDelete();
  }
});

window.addEventListener('hashchange', () => {
  filter = readFilterFromHash();
  render({ animate: false });
});

// Синхронизация между вкладками
window.addEventListener('storage', (e) => {
  if (e.key === STORAGE_KEY) {
    tasks = load();
    render({ animate: false });
  }
});

/* ---------- Старт ---------- */

const today = new Intl.DateTimeFormat('ru-RU', { weekday: 'long', day: 'numeric', month: 'long' }).format(new Date());
els.date.textContent = today.charAt(0).toUpperCase() + today.slice(1).replace(/ /g, NBSP);
render({ animate: false });
void document.body.offsetHeight;
// Анимация входа только для новых строк, не для первой отрисовки
requestAnimationFrame(() => document.documentElement.classList.add('is-ready'));
