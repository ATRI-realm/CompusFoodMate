import {request, demoMode, AppError} from './api.js';
import {demoPassword, nowInChina} from './seed.js';
import {h, hash, formError, heading, empty, imageSource} from './ui.js';
import {discover, foodDetail, favorites, statistics, drawTrend} from './discover.js';
import {orders, orderDetail, orderEditor, orderLine, merchantOptions, orderPayload, updateOrderTotal, reviewEditor, reviewImageLimit} from './orders.js';
import {admin, dictionaryDialog, userHistory} from './admin.js';

const root = document.querySelector('#app');
const toast = document.querySelector('#toast');
const dialog = document.querySelector('#dialog');
let person = null;
let context = {};
let revision = 0;
let toastTimer;
let trendObserver;
let imageRequests;
const imageUrls = new Set();

const brand = '<span class="brand-mark" aria-hidden="true"><i></i></span><span>校园饭搭子</span>';

function route() {
  const [path, query = ''] = (location.hash.slice(1) || '/').split('?', 2);
  return {path, params: Object.fromEntries(new URLSearchParams(query)), routes: path.split('/').slice(1)};
}

function go(path, params) {
  const target = hash(path, params);
  if (location.hash === target) render(true);
  else location.hash = target;
}

function notify(message, error = false) {
  clearTimeout(toastTimer);
  toast.textContent = message;
  toast.className = error ? 'visible danger' : 'visible';
  toastTimer = setTimeout(() => { toast.className = ''; }, 4000);
}

function shell(path, markup) {
  if (!person || path === '/login' || path === '/register') {
    return '<main id="main" class="auth-shell" tabindex="-1">' + markup + '</main>';
  }
  const links = [['/discover', '找外卖'], ['/orders', '我的订单'], ['/favorites', '我的收藏'], ['/stats', '外卖统计'], ['/admin', '管理后台']]
    .filter(([link]) => (link !== '/orders' || person.role === 0) && (link !== '/admin' || person.role === 1));
  const nav = links.map(([link, text]) => {
    const active = path.startsWith(link) || (link === '/discover' && path.startsWith('/food'));
    return '<a href="#' + link + '"' + (active ? ' class="active" aria-current="page"' : '') + '>' + text + '</a>';
  }).join('');
  return '<header class="site-header"><div class="header-inner"><a class="brand" href="#/discover">' + brand +
    '</a><nav aria-label="主导航">' + nav + '</nav><div class="header-actions">' +
    (person.role === 0 ? '<a class="button primary header-create" href="#/orders/new"><span aria-hidden="true">＋</span> 记一笔</a>' : '') +
    '<a class="account-link" href="#/account" aria-label="个人资料"><span class="avatar" aria-hidden="true">' + h(person.nickname.slice(0, 1)) +
    '</span><span class="account-name">' + h(person.nickname) + '</span></a></div></div></header>' +
    '<main class="container" id="main" tabindex="-1">' + markup + '</main>' +
    '<footer class="site-footer"><div>校园饭搭子</div><span>第 11 组数据库系统课程设计' + (demoMode ? ' · 本地演示' : '') + '</span></footer>';
}

function authForm(register, params) {
  const title = register ? '注册学生账号' : '登录校园饭搭子';
  const fields = register ? '<label class="field">昵称<input name="nickname" minlength="2" maxlength="20" autocomplete="nickname" required></label>' : '';
  const demo = !register && demoMode ? '<aside class="demo-panel"><strong>体验演示账号</strong><p>选择身份可填入账号和演示口令。</p>' +
    '<div class="actions"><button type="button" class="button outline small" data-action="demo-fill" data-user="demo_wang">学生</button>' +
    '<button type="button" class="button outline small" data-action="demo-fill" data-user="demo_admin">管理员</button>' +
    '<button type="button" class="button outline small" data-action="demo-fill" data-user="demo_disabled">禁用账号</button></div></aside>' : '';
  return '<div class="auth-layout"><section class="auth-cover"><div><h1>今天外卖<br>吃什么？</h1><p>查菜品、记订单，分享校园周边的外卖体验。</p></div></section>' +
    '<section class="auth-content"><div class="brand">' + brand + '</div><h2>' + title + '</h2>' +
    '<form class="stack" data-form="' + (register ? 'register' : 'login') + '">' +
    '<label class="field">用户名<input name="username" placeholder="输入用户名" ' +
    (register ? 'pattern="[A-Za-z0-9_]{4,20}" title="4～20 位字母、数字或下划线" ' : '') +
    'autocomplete="username" maxlength="20" value="' + h(params.username || '') + '" required></label>' + fields +
    '<label class="field">密码<input name="password" type="password" autocomplete="' + (register ? 'new-password' : 'current-password') +
    '" placeholder="' + (register ? '至少 6 位' : '输入密码') + '" ' + (register ? 'minlength="6" ' : '') + 'required></label>' +
    (register ? '<label class="field">确认密码<input name="confirm_password" type="password" autocomplete="new-password" minlength="6" required></label>' : '') +
    (register && demoMode ? '<p class="help">当前是本地演示，请使用临时口令。</p>' : '') + formError() +
    '<button class="button primary wide" type="submit">' + (register ? '创建账号' : '登录') + '</button></form>' +
    '<p class="auth-switch">' + (register ? '已有账号？ <a href="#/login">返回登录</a>' : '第一次使用？ <a href="#/register">注册账号</a>') +
    '</p>' + demo + '</section></div>';
}

function account() {
  return heading('个人资料', '查看账号信息，修改昵称或密码。',
    '<button type="button" data-action="logout" class="button outline">退出登录</button>') +
    '<div class="account-grid"><section class="panel"><h2>基本信息</h2><form class="stack" data-form="profile">' +
    '<label class="field">用户名<input value="' + h(person.username) + '" readonly></label>' +
    '<label class="field">昵称<input name="nickname" value="' + h(person.nickname) + '" minlength="2" maxlength="20" required></label>' +
    formError() + '<button class="button primary" type="submit">保存资料</button></form></section>' +
    '<section class="panel"><h2>修改密码</h2><form class="stack" data-form="password">' +
    '<label class="field">原密码<input type="password" name="current_password" autocomplete="current-password" required></label>' +
    '<label class="field">新密码<input type="password" name="password" minlength="6" autocomplete="new-password" required></label>' +
    '<label class="field">确认新密码<input type="password" name="confirm_password" minlength="6" autocomplete="new-password" required></label>' +
    formError() + '<button class="button primary" type="submit">更新密码</button></form></section></div>';
}

async function markupFor(path, p, pieces, viewContext) {
  const [main, id, sub, itemId] = pieces;
  if (path === '/discover') return discover(p);
  if (main === 'food' && /^\d+$/.test(id) && pieces.length === 2) return foodDetail(id, p);
  if (path === '/favorites') return favorites(p);
  if (path === '/stats') return statistics(p, viewContext);
  if (path === '/account') return account();
  if (main === 'orders' && person.role !== 0) throw new AppError('仅学生可以管理订单和评价。', 403);
  if (path === '/orders') return orders(p);
  if (path === '/orders/new') return orderEditor(null, viewContext);
  if (main === 'orders' && /^\d+$/.test(id)) {
    if (pieces.length === 2) return orderDetail(id);
    if (sub === 'edit' && pieces.length === 3) return orderEditor(id, viewContext);
    if (sub === 'review' && /^\d+$/.test(itemId) && pieces.length === 4) return reviewEditor(id, itemId);
  }
  if (main === 'admin') {
    if (person.role !== 1) throw new AppError('仅管理员可以进入后台。', 403);
    return admin(id, p, person, viewContext);
  }
  throw new AppError('没有找到这个页面。', 404);
}

async function render(keepPosition = false) {
  const current = ++revision;
  const {path, params, routes} = route();
  if (!person && !['/login', '/register'].includes(path)) {
    go('/login');
    return;
  }
  if (person && path === '/') {
    go('/discover');
    return;
  }
  const viewContext = {};
  const scroll = window.scrollY;
  const focusAction = keepPosition ? document.activeElement?.dataset.action : null;
  const focusId = document.activeElement?.dataset.id;
  if (dialog.open) dialog.close();
  const pending = setTimeout(() => {
    if (current === revision) root.setAttribute('aria-busy', 'true');
  }, 180);
  let markup;
  try {
    markup = path === '/login' || path === '/register' ? authForm(path === '/register', params) :
      await markupFor(path, params, routes, viewContext);
  } catch (error) {
    if (current !== revision) return;
    if (error.status === 401 && person) {
      person = null;
      notify('会话已失效，请重新登录。', true);
      go('/login');
      return;
    }
    markup = empty(error.message || '页面加载失败，请重试。', '',
      '<a class="button outline" href="#/discover">返回找外卖</a>');
  } finally {
    clearTimeout(pending);
    if (current === revision) root.removeAttribute('aria-busy');
  }
  if (current !== revision) return;
  context = viewContext;
  root.innerHTML = shell(path, markup);
  loadReviewImages();
  const title = root.querySelector('main h1, main h2')?.textContent;
  document.title = title ? title + ' · 校园饭搭子' : '校园饭搭子';
  trendObserver?.disconnect();
  const canvas = root.querySelector('#trend');
  if (canvas && context.stats) {
    const rows = context.stats.rows;
    trendObserver = new ResizeObserver(() => drawTrend(canvas, rows));
    trendObserver.observe(canvas);
  }
  if (keepPosition) {
    window.scrollTo(0, scroll);
    if (focusAction) {
      const target = [...root.querySelectorAll('[data-action]')].find(el => el.dataset.action === focusAction && el.dataset.id === focusId);
      target?.focus({preventScroll: true});
    }
  } else {
    window.scrollTo(0, 0);
    root.querySelector('#main')?.focus({preventScroll: true});
  }
}

function loadReviewImages() {
  imageRequests?.abort();
  for (const url of imageUrls) URL.revokeObjectURL(url);
  imageUrls.clear();
  imageRequests = new AbortController();
  const {signal} = imageRequests;
  for (const img of root.querySelectorAll('[data-review-image]')) {
    request('reviewImage', {id: img.dataset.reviewImage, signal}).then(blob => {
      if (signal.aborted) return;
      const url = URL.createObjectURL(blob);
      imageUrls.add(url);
      img.src = url;
      if (img.parentElement.matches('[data-action=image]')) img.parentElement.href = url;
    }).catch(error => {
      if (signal.aborted) return;
      img.alt = '图片暂不可用';
      if (error.status === 401) handleRequestError(error);
    });
  }
}

function openDialog(title, markup, extraClass = '') {
  dialog.className = extraClass;
  dialog.innerHTML = '<header class="dialog-head"><h2 id="dialog-title">' + h(title) +
    '</h2><button type="button" class="icon-button" aria-label="关闭" data-action="close-dialog">×</button></header>' + markup;
  if (!dialog.open) dialog.showModal();
}

function confirmDialog(title, description, action, data = {}) {
  const hidden = Object.entries(data).map(([key, value]) =>
    '<input type="hidden" name="' + h(key) + '" value="' + h(value) + '">').join('');
  openDialog(title, '<p>' + h(description) + '</p><form data-form="' + h(action) + '">' + hidden +
    formError() + '<div class="actions"><button class="button danger" type="submit">确认</button>' +
    '<button type="button" class="button ghost" data-action="close-dialog">取消</button></div></form>');
}

function demoCsv(stat) {
  const cell = (key, raw) => {
    let value = raw == null ? '暂无' : String(raw);
    if (raw != null && key === 'rate') value = (Number(raw) * 100).toFixed(1) + '%';
    if (typeof raw === 'string' && /^\s*[=+\-@\t\r]/.test(raw)) value = "'" + value;
    return '"' + value.replace(/"/g, '""') + '"';
  };
  const lines = [stat.columns.map(([, label]) => cell('', label)).join(','),
    ...stat.rows.map(row => stat.columns.map(([key]) => cell(key, row[key])).join(','))];
  return {blob: new Blob(['\uFEFF' + lines.join('\r\n') + '\r\n'], {type: 'text/csv;charset=utf-8'})};
}

async function exportStats(format) {
  const stat = context.stats;
  if (!stat) return;
  const {blob, filename} = demoMode ? demoCsv(stat) : await request('exportStats', {...stat.filters, format});
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename || stat.name + '_' + nowInChina().slice(0, 10) + '.' + format;
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
  notify('已导出当前统计结果。');
}

function addLine(form) {
  const lines = form.querySelector('#order-lines');
  if (!lines.querySelector('[data-line]')) lines.innerHTML = '';
  lines.insertAdjacentHTML('beforeend', orderLine(context.orderCatalog, form.elements.merchant_id.value));
  updateOrderTotal(form);
}

async function handleAction(button) {
  const {action, id, active} = button.dataset;
  switch (action) {
    case 'demo-fill': {
      const form = root.querySelector('[data-form=login]');
      form.elements.username.value = button.dataset.user;
      form.elements.password.value = demoPassword;
      form.querySelector('[type=submit]').focus();
      break;
    }
    case 'reset-filters':
      if (location.hash === button.hash) await render(true);
      else location.hash = button.hash;
      break;
    case 'favorite':
    case 'like': {
      const value = active !== '1';
      await request(action, {id}, {active: value});
      notify(action === 'favorite' ? (value ? '已加入收藏。' : '已取消收藏。') : (value ? '已点赞。' : '已取消点赞。'));
      await render(true);
      break;
    }
    case 'logout':
      await request('logout');
      person = null;
      go('/login');
      notify('已退出登录。');
      break;
    case 'add-line':
      addLine(button.form);
      button.form.querySelector('#order-lines [data-line]:last-child select').focus();
      break;
    case 'remove-line':
      button.closest('[data-line]').remove();
      updateOrderTotal(root.querySelector('[data-form=order-save]'));
      break;
    case 'delete-order':
      confirmDialog('删除这笔订单？', '删除后，该订单及其评价将从常规列表和统计中移除。', 'order-delete', {id});
      break;
    case 'delete-review':
      confirmDialog('删除这条评价？', '删除后该评价将从详情和统计中移除。每条明细只可评价一次。', 'review-delete',
        {id, order: button.dataset.order, review: button.dataset.review});
      break;
    case 'close-dialog': dialog.close(); break;
    case 'image': {
      const url = imageSource(button.querySelector('img')?.getAttribute('src'));
      if (url) openDialog('评价图片', '<img class="enlarged-image" src="' + url + '" alt="评价配图的大图">', 'image-dialog');
      break;
    }
    case 'export': await exportStats(button.dataset.format); break;
    case 'dictionary-edit': {
      const form = dictionaryDialog(context.dictionary, id);
      openDialog(form.title, form.markup);
      break;
    }
    case 'moderate':
      openDialog('删除违规评价', '<p>删除后将记录当前处理人和处理时间。</p><form class="stack" data-form="moderate" data-id="' + h(id) +
        '"><label class="field">处理说明' + (demoMode ? '（选填）' : '') + '<textarea name="reason" rows="3" maxlength="300"' +
        (demoMode ? '' : ' required') + '></textarea></label>' +
        formError() + '<div class="actions"><button type="submit" class="button danger">确认删除</button><button type="button" class="button ghost" data-action="close-dialog">取消</button></div></form>');
      break;
    case 'user-status': {
      const enabling = active === '1';
      confirmDialog(enabling ? '解禁该账号？' : '禁用该账号？',
        enabling ? '账号恢复登录和新增数据的权限。' : '被禁用账号将无法登录或新增数据。', 'user-status',
        {id, active: enabling ? '0' : '1'});
      break;
    }
    case 'user-history': {
      const details = await userHistory(id);
      openDialog(details.title, details.markup);
      break;
    }
  }
}

function validateDates(values) {
  if (values.start && values.end && values.start > values.end) throw new AppError('开始日期不能晚于结束日期。');
}

function verifyConfirmation(values) {
  if (values.password !== values.confirm_password) throw new AppError('两次输入的密码不一致。');
}

async function handleForm(form, values, data) {
  const {path, params} = route();
  const {id, kind} = form.dataset;
  switch (form.dataset.form) {
    case 'login': {
      const result = await request('login', {}, values);
      person = result.user;
      go(person.role === 1 ? '/admin' : '/discover');
      notify('登录成功。');
      break;
    }
    case 'register':
      verifyConfirmation(values);
      await request('register', {}, {username: values.username, nickname: values.nickname, password: values.password});
      go('/login', {username: values.username});
      notify('账号已创建，可以登录了。');
      break;
    case 'profile': {
      const result = await request('profile', {}, values);
      person = result.user;
      notify('资料已保存。');
      await render(true);
      break;
    }
    case 'password':
      verifyConfirmation(values);
      await request('password', {}, {current_password: values.current_password, password: values.password});
      form.reset();
      if (demoMode) notify('密码已更新。');
      else {
        const {username} = person;
        person = null;
        go('/login', {username});
        notify('密码已更新，请重新登录。');
      }
      break;
    case 'search': go('/discover', {...params, q: values.q.trim(), page: ''}); break;
    case 'filters':
      if (values.min && values.max && Number(values.min) > Number(values.max)) throw new AppError('最低价不能高于最高价。');
      go('/discover', {...params, ...values, good: values.good || '', page: ''});
      break;
    case 'review-sort': go(path, {sort: values.sort}); break;
    case 'orders':
      validateDates(values);
      go('/orders', values);
      break;
    case 'order-save': {
      const order = orderPayload(form);
      if (!order.items.length) throw new AppError('请至少添加一道菜。');
      const result = await request(id ? 'orderUpdate' : 'orderCreate', {id}, order);
      go('/orders/' + result.order_id);
      notify('订单已保存。');
      break;
    }
    case 'order-delete':
      await request('orderDelete', {id: values.id});
      dialog.close();
      go('/orders');
      notify('订单已删除。');
      break;
    case 'review-save': {
      const result = await request('reviewSave', {id, orderId: form.dataset.order, reviewId: form.dataset.review}, data);
      go('/orders/' + result.order_id);
      notify('评价已保存。');
      break;
    }
    case 'review-delete':
      await request('reviewDelete', {id: values.id, reviewId: values.review});
      dialog.close();
      go('/orders/' + values.order);
      notify('评价已删除。');
      break;
    case 'stats':
      validateDates(values);
      go('/stats', {type: context.stats.type, ...values});
      break;
    case 'dictionary-save':
      await request('dictionarySave', {kind}, values);
      dialog.close();
      notify('字典记录已保存。');
      await render(true);
      break;
    case 'tag-food': go('/admin/tags', {food: values.food}); break;
    case 'food-tags':
      await request('foodTags', {id}, {tag_ids: data.getAll('tag_ids').map(Number)});
      notify('标签关联已保存。');
      await render(true);
      break;
    case 'moderation':
      validateDates(values);
      go('/admin/reviews', values);
      break;
    case 'moderate':
      await request('moderate', {id}, values);
      dialog.close();
      notify('评价已处理。');
      await render(true);
      break;
    case 'admin-users': go('/admin/users', values); break;
    case 'user-status':
      await request('userStatus', {id: values.id}, {disabled: values.active === '1'});
      dialog.close();
      notify(values.active === '1' ? '账号已禁用。' : '账号已解禁。');
      await render(true);
      break;
  }
}

function showFormError(form, error) {
  const line = form.querySelector('.form-error');
  if (line) {
    line.textContent = error.message;
    line.hidden = false;
  } else notify(error.message, true);
}

function handleRequestError(error, form) {
  if (error.status === 401 && person) {
    person = null;
    go('/login');
    notify('会话已失效，请重新登录。', true);
  } else if (form) showFormError(form, error);
  else notify(error.message || '操作失败，请重试。', true);
}

document.addEventListener('submit', async event => {
  const form = event.target.closest('[data-form]');
  if (!form) return;
  event.preventDefault();
  if (form.dataset.pending) return;
  form.dataset.pending = 'true';
  const data = new FormData(form);
  const submitter = event.submitter;
  if (submitter) submitter.disabled = true;
  const line = form.querySelector('.form-error');
  if (line) line.hidden = true;
  try {
    await handleForm(form, Object.fromEntries(data), data);
  } catch (error) {
    handleRequestError(error, form);
  } finally {
    delete form.dataset.pending;
    if (submitter) submitter.disabled = false;
  }
});

document.addEventListener('click', async event => {
  const menu = root.querySelector('.filter-menu[open]');
  if (menu && !menu.contains(event.target)) menu.open = false;
  if (event.target.closest('.skip-link')) {
    event.preventDefault();
    document.querySelector('#main')?.focus();
    return;
  }
  const button = event.target.closest('[data-action]');
  if (!button) return;
  if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
  event.preventDefault();
  if (button.dataset.pending) return;
  button.dataset.pending = 'true';
  try {
    await handleAction(button);
  } catch (error) {
    handleRequestError(error);
  } finally {
    delete button.dataset.pending;
  }
});

document.addEventListener('keydown', event => {
  if (event.key !== 'Escape') return;
  const menu = root.querySelector('.filter-menu[open]');
  if (!menu) return;
  menu.open = false;
  if (menu.contains(event.target)) menu.querySelector('summary').focus();
});

document.addEventListener('invalid', event => {
  const menu = event.target.closest('.filter-menu');
  if (menu) menu.open = true;
}, true);

document.addEventListener('change', event => {
  const input = event.target;
  if (input.matches('[data-auto-submit]')) {
    input.form.requestSubmit();
    return;
  }
  if (input.matches('[data-order-platform]')) {
    const form = input.form;
    const merchant = form.elements.merchant_id;
    merchant.innerHTML = merchantOptions(context.orderCatalog, input.value);
    merchant.disabled = !input.value;
    merchant.dispatchEvent(new Event('change', {bubbles: true}));
  }
  if (input.matches('[data-order-merchant]')) {
    const form = input.form;
    form.querySelector('#order-lines').innerHTML = '<p class="muted-text">选择商家后可添加菜品。</p>';
    form.querySelector('[data-action=add-line]').disabled = !input.value;
    if (input.value) addLine(form);
    else updateOrderTotal(form);
  }
  if (input.matches('[data-line-food]')) {
    const price = input.closest('[data-line]').querySelector('[name=line_price]');
    const food = context.orderCatalog.foods.find(row => String(row.food_id) === input.value);
    price.value = food ? Number(food.reference_price).toFixed(2) : '';
    updateOrderTotal(input.form);
  }
  if (input.matches('[type=file][name=images], [name=keep_image_ids]')) {
    const count = input.form.elements.images.files.length + input.form.querySelectorAll('[name=keep_image_ids]:checked').length;
    const hint = document.querySelector('#file-count');
    hint.textContent = '共选择 ' + count + ' 张图片。最多 3 张，每张不超过 ' + reviewImageLimit + '。';
    input.form.elements.images.setCustomValidity(count > 3 ? '每条评价最多保留或上传 3 张图片。' : '');
  }
});

document.addEventListener('input', event => {
  const input = event.target;
  if (input.matches('[data-date-empty]')) input.dataset.dateEmpty = String(!input.value);
  if (input.form?.dataset.form === 'order-save') updateOrderTotal(input.form);
  if (input.matches('[data-form=review-save] textarea[name=content]')) {
    document.querySelector('#review-count').textContent = String(input.value.length);
  }
});

window.addEventListener('hashchange', () => render());
try {
  ({user: person} = await request('session'));
  render();
} catch (error) {
  root.innerHTML = '<main class="container" id="main">' + empty(error.message || '初始化失败。', '', '<button class="button primary" id="reload-page" type="button">重新加载</button>') + '</main>';
  document.querySelector('#reload-page').addEventListener('click', () => location.reload());
}

