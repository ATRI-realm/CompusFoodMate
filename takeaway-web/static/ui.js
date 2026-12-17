import {demoMode} from './api.js';

export const h = value => String(value ?? '').replace(/[&<>"']/g, char =>
  ({'&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'})[char]);

export const money = value => value == null ? '暂无' : '¥' + Number(value).toFixed(2);
export const score = value => value == null ? '暂无' : Number(value).toFixed(2);
export const datetime = value => h(String(value ?? '').replace('T', ' ').slice(0, 16) || '—');
export const num = value => Number(value || 0).toLocaleString('zh-CN');
export const selected = (a, b) => String(a ?? '') === String(b ?? '') ? ' selected' : '';
export const checked = value => value ? ' checked' : '';
export const disabled = value => value ? ' disabled' : '';

export function hash(path, filters = {}) {
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(filters)) if (value != null && value !== '' && value !== false) params.set(key, value);
  return '#' + path + (params.size ? '?' + params : '');
}

export function heading(title, description, right = '') {
  return '<div class="page-heading"><div><h1>' + h(title) + '</h1>' +
    (description ? '<p>' + h(description) + '</p>' : '') + '</div>' + right + '</div>';
}

export function empty(title, description = '', link = '') {
  return '<div class="empty"><span class="empty-mark" aria-hidden="true">◎</span><h2>' + h(title) + '</h2>' +
    (description ? '<p>' + h(description) + '</p>' : '') + link + '</div>';
}

export function options(values, id, label, current, first = '全部') {
  return '<option value="">' + h(first) + '</option>' + values.map(value =>
    '<option value="' + h(value[id]) + '"' + selected(value[id], current) + '>' + h(value[label]) + '</option>').join('');
}

export function pagination(data, path, filters) {
  const pages = Math.ceil(data.total / data.page_size);
  if (pages <= 1) return '';
  const link = (n, label) => '<a class="button outline small" href="' + h(hash(path, {...filters, page: n})) + '">' + label + '</a>';
  return '<nav class="pagination" aria-label="分页">' + (data.page > 1 ? link(data.page - 1, '上一页') : '') +
    '<span>第 ' + data.page + ' / ' + pages + ' 页</span>' + (data.page < pages ? link(data.page + 1, '下一页') : '') + '</nav>';
}

export function formError() {
  return '<p class="form-error" role="alert" hidden></p>';
}

export function dateFields(p = {}) {
  return [['start', '开始日期'], ['end', '结束日期']].map(([name, label]) =>
    '<label class="field">' + label + '<input type="date" name="' + name + '" data-date-empty="' + !p[name] +
    '" value="' + h(p[name] || '') + '"></label>').join('');
}

export function imageSource(url) {
  const value = String(url || '').trim();
  if (/^data:image\/(?:png|jpeg|webp);base64,[a-z0-9+/=]+$/i.test(value)) return h(value);
  if (/^(?:\.\/)?(?:static|uploads)\/[a-z0-9._/-]+$/i.test(value) || /^\/(?!\/)/.test(value) || /^https?:\/\//i.test(value)) return h(value);
  if (value.startsWith('blob:' + location.origin + '/')) return h(value);
  return '';
}

export function reviewImage(image, alt, preview = false) {
  const src = demoMode ? imageSource(image.url) : '';
  if (demoMode && !src) return '';
  const source = src ? ' src="' + src + '"' : ' data-review-image="' + h(image.image_id) + '"';
  const img = '<img alt="' + h(alt) + '"' + source + (preview ? ' loading="lazy"' : '') + '>';
  return preview ? '<a class="review-photo" href="' + (src || '#') + '" data-action="image">' + img + '</a>' : img;
}

export const categoryStyle = {'汉堡': ['堡', 'peach'], '小食': ['点', 'gold'], '饮品': ['饮', 'mint'],
  '米饭': ['饭', 'gold'], '面食': ['面', 'lilac'], '轻食': ['蔬', 'mint']};

export function categoryTile(category) {
  const [symbol, theme] = categoryStyle[category] || ['食', 'peach'];
  return '<span class="category-tile ' + theme + '" aria-hidden="true">' + symbol + '</span>';
}

export function pills(tags = []) {
  return tags.map(tag => '<span class="tag">' + h(tag) + '</span>').join('');
}

export function favoriteButton(food, full = false) {
  return '<button type="button" class="' + (full ? 'button outline' : 'icon-button') + (food.is_favorite ? ' is-active' : '') +
    '" data-action="favorite" data-id="' + h(food.food_id) + '" data-active="' + Number(Boolean(food.is_favorite)) +
    '" aria-pressed="' + Boolean(food.is_favorite) + '" aria-label="' + (food.is_favorite ? '取消收藏' : '收藏') + h(food.food_name) + '">' +
    '<span aria-hidden="true">' + (food.is_favorite ? '♥' : '♡') + '</span>' +
    (full ? (food.is_favorite ? ' 已收藏' : ' 收藏菜品') : '') + '</button>';
}

export function foodCards(items) {
  return '<div class="food-grid">' + items.map(food => '<article class="food-card">' +
    '<div class="card-top">' + categoryTile(food.category_name) + '<div class="card-top-actions">' +
    '<span class="rating-pill' + (food.average_rating == null ? ' muted' : '') + '">' +
    (food.average_rating == null ? '暂无评分' : '★ ' + score(food.average_rating)) + '</span>' + favoriteButton(food) + '</div></div>' +
    '<h3><a href="#/food/' + h(food.food_id) + '">' + h(food.food_name) + '</a></h3>' +
    '<p class="muted-text">' + h(food.merchant_name) + ' · ' + h(food.platform_name) + '</p>' +
    '<div class="tag-list">' + pills(food.tags) + '</div><div class="card-foot"><strong>' + money(food.reference_price) +
    '</strong><span>' + num(food.review_count) + ' 条评价</span></div></article>').join('') + '</div>';
}

export function dataTable(columns, rows, caption = '') {
  return '<div class="table-wrap"><table>' + (caption ? '<caption class="sr-only">' + h(caption) + '</caption>' : '') +
    '<thead><tr>' + columns.map(column => '<th scope="col">' + h(column) + '</th>').join('') + '</tr></thead><tbody>' +
    rows.map(row => '<tr>' + row.map(value => '<td>' + value + '</td>').join('') + '</tr>').join('') + '</tbody></table></div>';
}

export function meters(rows, caption, unit = '', maxCount) {
  const max = maxCount || Math.max(1, ...rows.map(row => Number(row.value ?? 0)));
  return '<div class="meters" role="group" aria-label="' + h(caption) + '">' + rows.map(row =>
    '<div class="meter"><span class="meter-label">' + h(row.label) + '</span><span class="meter-track" aria-hidden="true">' +
    '<span style="width:' + Math.max(0, Math.min(100, Number(row.value ?? 0) / max * 100)) + '%"></span></span>' +
    '<strong>' + h(row.display ?? (row.value == null ? '暂无' : row.value + unit)) + '</strong></div>').join('') + '</div>';
}

