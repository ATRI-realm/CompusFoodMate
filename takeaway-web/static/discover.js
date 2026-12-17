import {demoMode, request} from './api.js';
import {h, hash, checked, selected, money, score, datetime, options, formError, heading, empty, pagination,
  foodCards, favoriteButton, categoryTile, pills, reviewImage, dateFields, dataTable, meters, num} from './ui.js';

function filterMenu(label, fields) {
  return '<details class="filter-menu" name="discover-filters"><summary>' + label + '</summary>' +
    '<div class="filter-menu-panel">' + fields + '</div></details>';
}

function filterChoices(label, name, choices, current) {
  const first = String(choices[0][0]);
  const draft = String(current ?? first);
  const active = choices.some(([value]) => String(value) === draft) ? draft : first;
  return filterMenu(label, '<fieldset class="filter-choices"><legend class="sr-only">' + label + '</legend>' +
    choices.map(([value, text]) => '<label class="check"><input type="radio" name="' + name + '" value="' + h(value) + '"' +
      checked(String(value) === active) + (String(value) === first ? '' : ' data-refines') + '> ' + h(text) + '</label>').join('') + '</fieldset>');
}

export async function discover(p) {
  const [catalog, result] = await Promise.all([request('catalog', {fields: ['categories', 'platforms']}), request('search', p)]);
  const platforms = [['', '全部平台'], ...catalog.platforms.map(row => [row.platform_id, row.platform_name])];
  const sorts = [['rating', '平均分优先'], ['count', '评价数优先']];
  const chips = [{category_name: '全部菜品', category_id: ''}, ...catalog.categories].map(category => {
    const active = String(p.category || '') === String(category.category_id);
    return '<a class="chip' + (active ? ' active' : '') + '" ' + (active ? 'aria-current="true" ' : '') + 'href="' +
      h(hash('/discover', {...p, page: '', category: category.category_id})) + '">' + h(category.category_name) + '</a>';
  }).join('');
  return '<section class="hero" aria-labelledby="discover-title"><div class="hero-content">' +
    '<h1 id="discover-title">今天外卖吃什么？</h1><p>看看同学们怎么评价校园周边的菜品。</p>' +
    '<form class="hero-search" data-form="search"><label class="sr-only" for="search-keyword">搜索关键词</label>' +
    '<span class="search-symbol" aria-hidden="true"></span><input id="search-keyword" name="q" maxlength="100" type="search" value="' +
    h(p.q || '') + '" placeholder="搜菜品、商家或标签"><button class="button dark" type="submit">搜索</button></form></div></section>' +
    '<section class="section discover-results" aria-labelledby="result-title"><div class="section-heading"><div><h2 id="result-title">' +
    (p.q ? '搜索结果' : '发现好菜') + '</h2><p>共 ' + num(result.total) + ' 道菜品' + (p.q ? ' · ' + h(p.q) : '') + '</p></div></div>' +
    '<nav class="chips" aria-label="菜品分类">' + chips + '</nav>' +
    '<form class="filter-bar compact-filters" data-form="filters">' +
    filterChoices('平台', 'platform', platforms, p.platform) +
    filterMenu('参考价', '<fieldset class="range-fields"><legend class="sr-only">参考价</legend>' +
      '<input aria-label="最低参考价" inputmode="decimal" type="number" min="0" max="9999.99" step=".01" name="min" placeholder="最低价" value="' + h(p.min || '') +
      '"><span aria-hidden="true">–</span><input aria-label="最高参考价" inputmode="decimal" type="number" min="0" max="9999.99" step=".01" name="max" placeholder="最高价" value="' + h(p.max || '') + '"></fieldset>') +
    filterChoices('排序', 'sort', sorts, p.sort) +
    '<label class="check filter-check"><input type="checkbox" name="good" value="1"' + checked(p.good) + '> 仅看好评</label>' +
    '<div class="filter-actions"><button class="button primary" type="submit">确认</button><a class="button ghost" data-action="reset-filters" href="#/discover">重置</a></div>' + formError() + '</form>' +
    (result.items.length ? foodCards(result.items) : empty('没有找到符合条件的菜品', '试试其他关键词，或减少筛选条件。', '<a class="button outline" href="#/discover">清除筛选</a>')) +
    pagination(result, '/discover', p) + '</section>';
}

export async function foodDetail(id, p) {
  const {food, distribution, reviews} = await request('food', {...p, id});
  const bars = distribution.map(row => ({label: row.rating + ' 分', value: row.count, display: row.count + ' 条' +
    (food.review_count ? ' · ' + (row.count / food.review_count * 100).toFixed(0) + '%' : '')}));
  return '<a class="back-link" href="#/discover">返回找外卖</a>' +
    '<section class="detail-head panel"><div class="detail-info">' + categoryTile(food.category_name) + '<div><h1>' + h(food.food_name) +
    '</h1><p>' + h(food.merchant_name) + ' · ' + h(food.platform_name) + ' · ' + h(food.category_name) + '</p>' +
    (food.description ? '<p>' + h(food.description) + '</p>' : '') +
    '<div class="tag-list">' + pills(food.tags) + '</div></div></div>' + favoriteButton(food, true) +
    '<dl class="detail-metrics"><div><dt>平均分</dt><dd>' + score(food.average_rating) + '</dd></div><div><dt>有效评价</dt><dd>' + num(food.review_count) +
    '</dd></div><div><dt>参考价</dt><dd>' + money(food.reference_price) + '</dd></div><div><dt>成交均价</dt><dd>' + money(food.average_price) +
    '</dd></div></dl></section><div class="detail-grid">' +
    '<section class="panel distribution-panel"><h2>评分分布</h2>' + meters(bars, '各评分档评价数量和占比') + '</section>' +
    '<section class="panel review-panel"><div class="section-heading"><div><h2>同学评价</h2><p>共 ' + num(reviews.total) + ' 条</p></div>' +
    '<form data-form="review-sort"><label class="sr-only" for="review-sort">评价排序</label><select id="review-sort" name="sort" data-auto-submit>' +
    '<option value="recent"' + selected(p.sort || 'recent', 'recent') + '>最新发布</option><option value="rating"' + selected(p.sort, 'rating') +
    '>评分优先</option></select></form></div>' +
    (reviews.items.length ? reviews.items.map(review => '<article class="review"><div class="review-head"><span class="avatar" aria-hidden="true">' +
      h(String(review.display_name).slice(0, 1)) + '</span><div><strong>' + h(review.display_name) + '</strong><p>' +
      datetime(review.created_at) + '</p></div><span class="rating-pill">★ ' +
      num(review.rating) + ' 分</span></div>' + (review.content ? '<p class="review-text">' + h(review.content) + '</p>' : '') +
      '<div class="review-photos">' + review.images.map(image => reviewImage(image, '评价配图', true)).join('') + '</div><button type="button" class="button outline small like-button' +
      (review.is_liked ? ' is-active' : '') + '" data-action="like" data-id="' + h(review.review_id) + '" data-active="' +
      Number(Boolean(review.is_liked)) + '" aria-pressed="' + Boolean(review.is_liked) + '">' + (review.is_liked ? '已点赞' : '点赞') +
      ' <span>' + num(review.like_count) + '</span></button></article>').join('') : empty('还没有有效评价')) +
    pagination(reviews, '/food/' + id, p) + '</section></div>';
}

export async function favorites(p) {
  const result = await request('favorites', p);
  return heading('我的收藏', '已收藏 ' + num(result.total) + ' 道菜品') +
    (result.items.length ? foodCards(result.items) : empty('还没有收藏的菜品', '在检索结果或食品详情页收藏想尝试的菜品。', '<a class="button primary" href="#/discover">去找外卖</a>')) +
    pagination(result, '/favorites', p);
}

const statTabs = {
  top: ['菜品 Top10', '菜品平均分排行', '至少收到 3 条有效评价的菜品，按平均分排名。'],
  monthly: ['月度趋势', '近 12 个月订单与评价', '订单按下单月统计，评价按发布月统计。'],
  merchant: ['商家排行', '商家评分排行', '按商家聚合其全部菜品的有效评价，同名商家通过平台区分。'],
  platform: ['平台好评率', '平台好评率对比', '8 分及以上的有效评价占该平台有效评价的比例。'],
  distribution: ['评分分布', '评分分布', '显示 1～10 分各档的有效评价数。'],
  personal: ['个人数据', '我的外卖数据', '按当前登录账号统计有效订单、评价和实付金额。'],
};

const statValue = (key, value) => {
  if (value == null) return '暂无';
  if (key === 'rate') return (Number(value) * 100).toFixed(1) + '%';
  if (key === 'rating' && !Number.isInteger(value)) return Number(value).toFixed(2);
  return value;
};

function statChart(type, rows) {
  if (!rows.length) return empty('当前条件下暂无统计数据');
  if (type === 'monthly') {
    return '<div class="trend-key"><span class="legend-orange">订单量</span><span class="legend-teal">评价量</span></div>' +
      '<canvas class="trend" id="trend" aria-hidden="true"></canvas>';
  }
  if (type === 'personal') {
    return '<div class="metric-grid">' + rows.map(row => '<div class="metric"><span>' + h(row.name) + '</span><strong>' +
      (row.unit === '元' ? money(row.value) : num(row.value)) + '</strong><small>' + h(row.unit) + '</small></div>').join('') + '</div>';
  }
  if (type === 'distribution') return meters(rows.map(row => ({label: row.rating + ' 分', value: row.count})), '评分分布', ' 条');
  if (type === 'platform') return meters(rows.map(row => ({label: row.name, value: Number(row.rate) * 100,
    display: statValue('rate', row.rate)})), '平台好评率', '', 100);
  return meters(rows.map(row => ({label: row.name + (type === 'merchant' && row.context ? ' · ' + row.context : ''),
    value: row.rating, display: score(row.rating)})), '平均分排行', '', 10);
}

export async function statistics(p, context) {
  const type = Object.hasOwn(statTabs, p.type) ? p.type : 'top';
  const filters = {...p, type};
  const [{rows, columns}, catalog] = await Promise.all([
    request('statistics', filters), type === 'distribution' ? request('catalog', {fields: ['foods']}) : null,
  ]);
  const [name, title, description] = statTabs[type];
  context.stats = {type, name, rows, columns, filters};
  const nav = Object.entries(statTabs).map(([key, [label]]) =>
    '<a class="chip' + (key === type ? ' active' : '') + '" ' + (key === type ? 'aria-current="page" ' : '') +
    'href="' + h(hash('/stats', {type: key, start: p.start, end: p.end})) + '">' + label + '</a>').join('');
  return heading('外卖统计', '按菜品、商家、平台和时间查看评价数据。',
    '<div class="actions"><button type="button" class="button outline" data-action="export" data-format="csv">导出 CSV</button>' +
    (demoMode ? '' : '<button type="button" class="button outline" data-action="export" data-format="xlsx">导出 Excel</button>') + '</div>') +
    '<nav class="chips stats-tabs" aria-label="统计类型">' + nav + '</nav>' +
    '<form class="filter-bar" data-form="stats">' + dateFields(p) +
    (catalog ? '<label class="field">菜品<select name="food">' + options(catalog.foods, 'food_id', 'food_name', p.food, '全站菜品') + '</select></label>' : '') +
    '<div class="filter-actions"><button class="button primary" type="submit">应用筛选</button><a class="button ghost" href="' + h(hash('/stats', {type})) + '">重置</a></div>' + formError() + '</form>' +
    '<section class="panel chart-panel"><h2>' + h(title) + '</h2><p class="muted-text">' + h(description) + '</p>' + statChart(type, rows) + '</section>' +
    (rows.length ? '<section class="panel stats-table"><h2>统计明细</h2>' + dataTable(columns.map(([, column]) => column),
      rows.map(row => columns.map(([key]) => h(statValue(key, row[key])))), name + '统计明细') + '</section>' : '');
}

export function drawTrend(canvas, rows) {
  if (!canvas || !rows.length) return;
  const width = Math.max(260, canvas.clientWidth);
  const height = 285;
  const ratio = window.devicePixelRatio || 1;
  canvas.width = width * ratio;
  canvas.height = height * ratio;
  const ctx = canvas.getContext('2d');
  ctx.scale(ratio, ratio);
  const left = 35, right = width - 18, top = 15, bottom = height - 29;
  const maxValue = Math.max(4, ...rows.flatMap(row => [row.orders, row.reviews]));
  const tick = Math.ceil(maxValue / 4);
  const x = i => left + (right - left) * i / Math.max(1, rows.length - 1);
  const y = n => bottom - (bottom - top) * n / (tick * 4);
  ctx.font = '12px system-ui';
  ctx.textBaseline = 'middle';
  for (let i = 0; i <= 4; i++) {
    const line = y(i * tick);
    ctx.strokeStyle = '#ebe3d9';
    ctx.beginPath();
    ctx.moveTo(left, line);
    ctx.lineTo(right, line);
    ctx.stroke();
    ctx.fillStyle = '#645b55';
    ctx.textAlign = 'right';
    ctx.fillText(String(i * tick), left - 8, line);
  }
  ctx.textAlign = 'center';
  rows.forEach((row, i) => {
    if (width < 620 && i % 2 && i !== rows.length - 1) return;
    const month = String(row.month).split('-');
    ctx.fillText((i === 0 || month[1] === '01' ? month[0].slice(2) + '/' : '') + Number(month[1]) + '月', x(i), height - 11);
  });
  for (const [key, color] of [['orders', '#bd432a'], ['reviews', '#1b766c']]) {
    ctx.lineWidth = 2.5;
    ctx.strokeStyle = color;
    ctx.fillStyle = color;
    ctx.beginPath();
    rows.forEach((row, i) => i ? ctx.lineTo(x(i), y(row[key])) : ctx.moveTo(x(i), y(row[key])));
    ctx.stroke();
    rows.forEach((row, i) => {
      ctx.beginPath();
      ctx.arc(x(i), y(row[key]), 3.5, 0, Math.PI * 2);
      ctx.fill();
    });
  }
}

