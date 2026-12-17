import {request} from './api.js';
import {h, hash, datetime, num, selected, checked, heading, empty, options, dateFields, formError, pagination, dataTable, reviewImage} from './ui.js';

const tabs = {overview: '全站概览', platforms: '平台字典', merchants: '商家字典', categories: '分类字典',
  tags: '标签与关联', reviews: '评价治理', users: '用户管理'};

const meta = {
  platforms: ['平台', 'platform_id', 'platform_name', 20],
  merchants: ['商家', 'merchant_id', 'merchant_name', 50],
  categories: ['分类', 'category_id', 'category_name', 20],
  tags: ['标签', 'tag_id', 'tag_name', 20],
};

const status = (label, style = '') => '<span class="tag status ' + style + '">' + h(label) + '</span>';

function adminOverview(data) {
  return '<section class="panel"><h2>站点数据</h2><div class="metric-grid admin-metrics">' +
    [['users', '用户数'], ['merchants', '商家数'], ['foods', '食品数'], ['orders', '有效订单数'], ['reviews', '有效评价数']]
      .map(([key, label]) => '<div class="metric"><span>' + label + '</span><strong>' + num(data[key]) + '</strong></div>').join('') +
    '</div></section><div class="admin-quick">' +
    [['platforms', '维护平台和停用状态'], ['merchants', '维护商家归属及营业状态'], ['tags', '维护菜品标签'],
      ['reviews', '查看和处理违规评价'], ['users', '管理账号状态与违规记录']].map(([key, label]) =>
      '<a class="panel" href="#/admin/' + key + '"><strong>' + tabs[key] + '</strong><span>' + label + '</span></a>').join('') + '</div>';
}

function tagEditor(catalog, p) {
  const food = catalog.foods.find(entry => String(entry.food_id) === String(p.food || ''));
  return '<section class="panel admin-panel"><h2>菜品标签关联</h2><form data-form="tag-food">' +
    '<label class="field">菜品<select name="food" data-auto-submit>' +
    options(catalog.foods, 'food_id', 'food_name', p.food, '选择要编辑的菜品') + '</select></label></form>' +
    (food ? '<form data-form="food-tags" data-id="' + h(food.food_id) + '"><fieldset><legend>选择标签</legend><div class="check-grid">' +
      catalog.tags.map(tag => '<label class="check"><input type="checkbox" name="tag_ids" value="' + h(tag.tag_id) + '"' +
        checked(food.tag_ids.includes(tag.tag_id)) + '> ' + h(tag.tag_name) + '</label>').join('') +
      '</div></fieldset>' + formError() + '<button class="button primary" type="submit">保存关联</button></form>' : '') + '</section>';
}

async function dictionary(kind, p, context) {
  const fields = [kind];
  if (kind === 'merchants') fields.push('platforms');
  if (kind === 'tags') fields.push('foods');
  const catalog = await request('catalog', {fields});
  const items = catalog[kind];
  const [label, idKey, nameKey] = meta[kind];
  context.dictionary = {kind, items, catalog};
  const columns = kind === 'merchants' ? ['名称', '所属平台', '地址', '电话', '营业状态', '操作'] :
    kind === 'platforms' ? ['名称', '状态', '操作'] : ['名称', '操作'];
  const rows = items.map(item => {
    const edit = '<button class="button outline small" type="button" data-action="dictionary-edit" data-id="' + h(item[idKey]) + '">编辑</button>';
    if (kind === 'platforms') return [h(item[nameKey]), item.is_disabled ? status('停用', 'amber') : status('启用', 'teal'), edit];
    if (kind === 'merchants') return [h(item[nameKey]), h(catalog.platforms.find(platform => platform.platform_id === item.platform_id)?.platform_name),
      h(item.address || '—'), h(item.phone || '—'), item.business_status ? status('歇业', 'amber') : status('营业', 'teal'), edit];
    return [h(item[nameKey]), edit];
  });
  return '<section class="panel admin-panel"><div class="section-heading"><h2>' + h(label) + '列表</h2>' +
    '<button class="button primary" type="button" data-action="dictionary-edit">新增' + h(label) + '</button></div>' +
    (rows.length ? dataTable(columns, rows, label + '列表') : empty('暂无' + label)) + '</section>' +
    (kind === 'tags' ? tagEditor(catalog, p) : '');
}

export function dictionaryDialog(state, id) {
  const {kind, items, catalog} = state;
  const [label, idKey, nameKey, max] = meta[kind];
  const item = items.find(row => String(row[idKey]) === String(id));
  const title = (item ? '编辑' : '新增') + label;
  const name = '<label class="field">' + label + '名称<input name="' + nameKey + '" required maxlength="' + max + '" value="' + h(item?.[nameKey]) + '"></label>';
  let extra = '';
  if (kind === 'platforms') extra = '<label class="field">使用状态<select name="is_disabled"><option value="0"' +
    selected(item?.is_disabled ?? 0, 0) + '>启用</option><option value="1"' + selected(item?.is_disabled, 1) + '>停用</option></select></label>';
  if (kind === 'merchants') extra = '<label class="field">所属平台<select name="platform_id" required>' +
    options(catalog.platforms, 'platform_id', 'platform_name', item?.platform_id, '选择平台') +
    '</select></label><label class="field">地址<input name="address" maxlength="100" value="' + h(item?.address) +
    '"></label><label class="field">电话<input type="tel" name="phone" maxlength="20" value="' + h(item?.phone) +
    '"></label><label class="field">营业状态<select name="business_status"><option value="0"' + selected(item?.business_status ?? 0, 0) +
    '>营业</option><option value="1"' + selected(item?.business_status, 1) + '>歇业</option></select></label>';
  return {title, markup: '<form class="stack" data-form="dictionary-save" data-kind="' + kind + '">' +
    (item ? '<input type="hidden" name="' + idKey + '" value="' + h(item[idKey]) + '">' : '') +
    name + extra + formError() + '<div class="actions"><button type="submit" class="button primary">保存</button>' +
    '<button type="button" class="button ghost" data-action="close-dialog">取消</button></div></form>'};
}

async function moderation(p) {
  const result = await request('moderation', p);
  const ratings = Array.from({length: 10}, (_, i) => '<option value="' + (i + 1) + '"' + selected(p.rating, i + 1) + '>' + (i + 1) + ' 分</option>').join('');
  return '<section class="panel admin-panel"><h2>评价列表</h2><form class="filter-bar inset" data-form="moderation">' +
    dateFields(p) + '<label class="field">评分<select name="rating"><option value="">全部评分</option>' + ratings +
    '</select></label><label class="field">图片<select name="image"><option value="">全部评价</option><option value="yes"' + selected(p.image, 'yes') +
    '>含图片</option><option value="no"' + selected(p.image, 'no') + '>无图片</option></select></label><div class="filter-actions">' +
    '<button class="button primary" type="submit">筛选</button><a class="button ghost" href="#/admin/reviews">重置</a></div>' + formError() +
    '</form>' + (result.items.length ? '<div class="admin-review-list">' + result.items.map(review =>
      '<article class="review"><div class="section-heading"><div><h3>' + h(review.food_name) + ' · ' + num(review.rating) +
      ' 分</h3><p>' + h(review.username) + ' · ' + datetime(review.created_at) + '</p></div>' +
      (review.is_deleted ? status('评价已删除', 'amber') : review.order_deleted ? status('关联订单已删除', 'amber') : status('正常', 'teal')) +
      '</div><p class="review-text">' + h(review.content || '仅评分') + '</p><div class="review-photos">' +
      review.images.map(image => reviewImage(image, '评价配图', true)).join('') + '</div>' +
      (review.moderated_name ? '<p class="moderation-note">处理人 ' + h(review.moderated_name) + ' · ' + datetime(review.moderated_at) +
        (review.moderation_reason ? ' · ' + h(review.moderation_reason) : '') + '</p>' : '') +
      (review.is_deleted ? '' : '<button class="button danger-outline small" type="button" data-action="moderate" data-id="' +
        h(review.review_id) + '">删除违规评价</button>') + '</article>').join('') + '</div>' : empty('未找到符合条件的评价')) +
    pagination(result, '/admin/reviews', p) + '</section>';
}

async function users(p, currentUser) {
  const result = await request('adminUsers', p);
  return '<section class="panel admin-panel"><h2>账号列表</h2><form class="filter-bar inset" data-form="admin-users">' +
    '<label class="field">搜索用户<input type="search" name="q" value="' + h(p.q || '') + '" placeholder="用户名或昵称"></label>' +
    '<div class="filter-actions"><button class="button primary" type="submit">搜索</button><a class="button ghost" href="#/admin/users">重置</a></div>' +
    formError() + '</form>' + (result.items.length ? dataTable(['用户', '角色', '状态', '有效评价', '违规', '操作'], result.items.map(entry => [
      '<strong>' + h(entry.nickname) + '</strong><br><small>' + h(entry.username) + '</small>',
      entry.role === 1 ? '管理员' : '学生',
      entry.account_status ? status('禁用', 'amber') : status('正常', 'teal'), num(entry.review_count), num(entry.violation_count),
      '<div class="actions"><button class="button outline small" type="button" data-action="user-history" data-id="' +
      h(entry.user_id) + '">违规记录</button>' + (entry.user_id === currentUser.user_id ? '' : '<button class="button outline small" type="button" data-action="user-status" data-id="' +
        h(entry.user_id) + '" data-active="' + Number(Boolean(entry.account_status)) + '">' + (entry.account_status ? '解禁' : '禁用') + '</button>') + '</div>',
    ]), '用户列表') : empty('未找到匹配的用户')) + pagination(result, '/admin/users', p) + '</section>';
}

export async function userHistory(id) {
  const {user, review_count, violations} = await request('userHistory', {id});
  return {title: user.nickname + '的记录', markup: '<p>有效评价 ' + num(review_count) + ' 条 · 违规记录 ' + num(violations.length) + ' 条</p>' +
    (violations.length ? '<div class="history-list">' + violations.map(row => '<article><strong>' + h(row.food_name) +
      '</strong><p>' + h(row.moderation_reason || '未填写说明') + '</p><small>' + h(row.moderated_name) + ' · ' +
      datetime(row.moderated_at) + '</small></article>').join('') + '</div>' : '<p class="muted-text">暂无违规记录。</p>')};
}

export async function admin(tab, p, user, context) {
  const active = Object.hasOwn(tabs, tab) ? tab : 'overview';
  const nav = Object.entries(tabs).map(([key, label]) => '<a class="chip' + (key === active ? ' active' : '') + '" ' +
    (key === active ? 'aria-current="page" ' : '') + 'href="' + h(hash('/admin/' + key)) + '">' + h(label) + '</a>').join('');
  let content;
  if (active === 'overview') content = adminOverview(await request('overview'));
  else if (active === 'reviews') content = await moderation(p);
  else if (active === 'users') content = await users(p, user);
  else content = await dictionary(active, p, context);
  return heading('管理后台', '维护字典，管理账号和评价内容。') +
    '<nav class="chips admin-tabs" aria-label="后台模块">' + nav + '</nav>' + content;
}

