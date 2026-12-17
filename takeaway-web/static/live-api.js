const apiBase = (globalThis.TAKEAWAY_CONFIG?.apiBase || '/api').replace(/\/+$/, '');
const tokenKey = 'campus-takeaway-bearer-v1';

export class AppError extends Error {
  constructor(message, status = 400) {
    super(message);
    this.status = status;
  }
}

async function send(method, path, {query = {}, body, raw = false, signal} = {}) {
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(query)) {
    if (value !== '' && value != null) params.set(key, value);
  }
  const token = sessionStorage.getItem(tokenKey);
  const headers = {Accept: raw ? '*/*' : 'application/json'};
  if (token) headers.Authorization = 'Bearer ' + token;
  if (body != null && !(body instanceof FormData)) {
    headers['Content-Type'] = 'application/json';
    body = JSON.stringify(body);
  }
  let response;
  try {
    response = await fetch(apiBase + path + (params.size ? '?' + params : ''), {
      method, headers, body, signal, cache: 'no-store',
    });
  } catch (error) {
    if (error.name === 'AbortError') throw error;
    throw new AppError('无法连接接口，请检查服务是否运行。', 503);
  }
  if (response.ok && raw) return response;
  if (response.status === 204) return {};
  const data = await response.json().catch(() => null);
  if (!response.ok) {
    if (response.status === 401 && sessionStorage.getItem(tokenKey) === token) sessionStorage.removeItem(tokenKey);
    const field = data?.issues?.[0]?.loc?.at(-1);
    const detail = typeof data?.detail === 'string' ? data.detail : '服务器暂时无法处理请求。';
    throw new AppError(field ? detail + '（' + field + '）' : detail, response.status);
  }
  if (data == null) throw new AppError('接口返回了无法读取的数据。', 502);
  return data;
}

const get = (path, query) => send('GET', path, {query});
const write = (method, path, body) => send(method, path, {body});

async function readPage(path, query) {
  const result = await get(path, query);
  const lastPage = Math.max(1, Math.ceil(result.total / result.page_size));
  return result.page > lastPage ? get(path, {...query, page: lastPage}) : result;
}

function dateBounds({start, end}) {
  // 表单包含结束当天，API 排除结束边界。
  const bounds = {start: start ? start + 'T00:00:00+08:00' : undefined};
  if (end && end !== '9999-12-31') {
    const day = new Date(end + 'T00:00:00Z');
    if (Number.isNaN(day.getTime()) || day.toISOString().slice(0, 10) !== end) throw new AppError('请输入有效的结束日期。');
    day.setUTCDate(day.getUTCDate() + 1);
    bounds.end = day.toISOString().slice(0, 10) + 'T00:00:00+08:00';
  }
  return bounds;
}

const itemStatus = item => item.can_review ? 'pending' : item.review_deleted ? 'deleted' : 'reviewed';
const orderStatus = {unreviewed: '未评价', partial: '部分评价', reviewed: '已评价'};
const viewOrder = order => ({...order, review_status: orderStatus[order.review_status],
  items: order.items.map(item => ({...item, review_status: itemStatus(item)}))});
const displayFood = food => ({...food, tags: food.tags.map(tag => tag.tag_name)});
const distributionRow = row => ({rating: row.rating, count: row.review_count});

async function catalog(fields) {
  const sets = await Promise.all(fields.map(key => {
    if (key === 'foods') return get('/food-options');
    return get('/' + key, ['platforms', 'merchants'].includes(key) ? {available_only: false} : {});
  }));
  return Object.fromEntries(fields.map((key, i) => [key, key === 'foods'
    ? sets[i].map(food => ({...food, tag_ids: food.tags.map(tag => tag.tag_id)})) : sets[i]]));
}

async function foodDetail({id, page, sort}) {
  const path = '/foods/' + id;
  const [info, reviews] = await Promise.all([
    get(path), readPage(path + '/reviews', {page, sort: sort === 'rating' ? 'rating' : 'time'}),
  ]);
  return {
    food: {...displayFood(info), average_price: info.average_unit_price},
    distribution: info.rating_distribution.map(distributionRow),
    reviews: {...reviews, items: reviews.items.map(row => ({...row, display_name: row.author_name}))},
  };
}

function orderBody(data) {
  return {
    ordered_at: data.ordered_at, delivery_fee: data.delivery_fee, discount: data.discount,
    items: data.items.map(item => ({...item, quantity: Number(item.quantity)})),
  };
}

async function orderReview({orderId, id}) {
  const order = await get('/orders/' + orderId);
  const item = order.items.find(line => line.order_item_id === Number(id));
  if (!item) throw new AppError('找不到这条订单明细。', 404);
  const review = item.review_deleted ? {is_deleted: true} :
    item.review_id ? await get('/reviews/' + item.review_id) : null;
  return {order_id: order.order_id, item, review};
}

function saveReview({id, orderId, reviewId}, values) {
  const form = new FormData();
  form.set('rating', values.get('rating'));
  form.set('anonymous_flag', values.has('public') ? '1' : '0');
  const content = values.get('content');
  if (content) form.set('content', content);
  else if (reviewId) form.set('clear_content', 'true');
  if (reviewId) form.set('keep_image_ids', JSON.stringify(values.getAll('keep_image_ids').map(Number)));
  for (const file of values.getAll('images')) if (file.name) form.append('images', file);
  return reviewId ? write('PATCH', '/reviews/' + reviewId, form) :
    write('POST', '/orders/' + orderId + '/items/' + id + '/review', form);
}

const ranks = [['name', '名称'], ['context', '所属平台'], ['rating', '平均分'], ['count', '有效评价数']];
const stats = {
  top: ['top-foods', [['name', '菜品'], ['context', '商家与平台'], ...ranks.slice(2)],
    row => ({name: row.food_name, context: row.merchant_name + ' · ' + row.platform_name,
      rating: row.average_rating, count: row.review_count})],
  monthly: ['monthly', [['month', '月份'], ['orders', '订单量'], ['reviews', '评价量']],
    row => ({month: row.month, orders: row.order_count, reviews: row.review_count})],
  merchant: ['merchants', ranks,
    row => ({name: row.merchant_name, context: row.platform_name, rating: row.average_rating, count: row.review_count})],
  platform: ['platforms', [['name', '平台'], ['positive', '好评数'], ['count', '评价数'], ['rate', '好评率']],
    row => ({name: row.platform_name, positive: row.positive_count, count: row.review_count, rate: row.positive_rate})],
  distribution: ['ratings', [['rating', '评分'], ['count', '评价数']], distributionRow],
  personal: ['personal', [['name', '指标'], ['value', '数值'], ['unit', '单位']]],
};

function statQuery(p) {
  return {...dateBounds(p), food_id: p.type === 'distribution' ? p.food : undefined};
}

async function statistics(p) {
  const [kind, columns, rowView] = stats[p.type];
  const {items} = await get('/stats/' + kind, statQuery(p));
  const rows = p.type === 'personal' ? [
    {name: '有效订单', value: items[0].order_count, unit: '笔'},
    {name: '有效评价', value: items[0].review_count, unit: '条'},
    {name: '消费总额', value: items[0].total_spend, unit: '元'},
  ] : items.map(rowView);
  return {columns, rows};
}

async function exportStats(p) {
  const [kind] = stats[p.type];
  const response = await send('GET', '/stats/' + kind + '/export', {
    query: {...statQuery(p), format: p.format}, raw: true,
  });
  const filename = response.headers.get('Content-Disposition')?.match(/filename\*=UTF-8''([^;]+)/i)?.[1];
  return {blob: await response.blob(), filename: filename ? decodeURIComponent(filename) : ''};
}

function saveDictionary(kind, data) {
  const idKey = {platforms: 'platform_id', merchants: 'merchant_id', categories: 'category_id', tags: 'tag_id'}[kind];
  const {[idKey]: id, ...fields} = data;
  if (kind === 'platforms') fields.is_disabled = Number(fields.is_disabled);
  if (kind === 'merchants') fields.business_status = Number(fields.business_status);
  const path = '/admin/' + kind;
  return id ? write('PATCH', path + '/' + id, fields) : write('POST', path, fields);
}

async function userHistory(id) {
  const path = '/admin/users/' + id + '/violations';
  const first = await get(path, {page_size: 20});
  const violations = first.items;
  for (let page = 2; page <= Math.ceil(first.total / first.page_size); page++) {
    violations.push(...(await get(path, {page, page_size: 20})).items);
  }
  return {user: first.user, review_count: first.review_count, violations};
}

export async function liveRequest(action, p, body) {
  switch (action) {
    case 'session': {
      if (!sessionStorage.getItem(tokenKey)) return {user: null};
      try {
        return {user: await get('/users/me')};
      } catch (error) {
        if (![401, 403].includes(error.status)) throw error;
        sessionStorage.removeItem(tokenKey);
        return {user: null};
      }
    }
    case 'login': {
      const result = await write('POST', '/auth/login', body);
      sessionStorage.setItem(tokenKey, result.access_token);
      return {user: result.user};
    }
    case 'logout':
      try {
        await write('POST', '/auth/logout');
      } catch (error) {
        if (error.status !== 401) throw error;
      }
      sessionStorage.removeItem(tokenKey);
      return {};
    case 'register': return write('POST', '/auth/register', body);
    case 'profile': return {user: await write('PATCH', '/users/me', body)};
    case 'password':
      await write('PUT', '/users/me/password', {old_password: body.current_password, new_password: body.password});
      sessionStorage.removeItem(tokenKey);
      return {};
    case 'catalog': return catalog(p.fields);
    case 'search': {
      const result = await readPage('/foods', {
        q: p.q, category_id: p.category, platform_id: p.platform, min_price: p.min, max_price: p.max,
        good_only: p.good === '1', sort: p.sort === 'count' ? 'reviews' : 'rating', page: p.page,
      });
      return {...result, items: result.items.map(displayFood)};
    }
    case 'food': return foodDetail(p);
    case 'favorites': {
      const result = await readPage('/favorites', {page: p.page});
      return {...result, items: result.items.map(food => ({...displayFood(food), is_favorite: true}))};
    }
    case 'favorite': return write(body.active ? 'PUT' : 'DELETE', '/favorites/' + p.id);
    case 'like': return write(body.active ? 'PUT' : 'DELETE', '/reviews/' + p.id + '/like');
    case 'orders': {
      const result = await readPage('/orders', {...dateBounds(p), merchant: p.merchant, page: p.page});
      return {...result, items: result.items.map(viewOrder)};
    }
    case 'order': return {order: viewOrder(await get('/orders/' + p.id))};
    case 'orderCreate': return write('POST', '/orders', {...orderBody(body), merchant_id: body.merchant_id, order_no: body.order_no});
    case 'orderUpdate': return write('PUT', '/orders/' + p.id, orderBody(body));
    case 'orderDelete': return write('DELETE', '/orders/' + p.id);
    case 'review': return orderReview(p);
    case 'reviewSave': return saveReview(p, body);
    case 'reviewDelete': return write('DELETE', '/reviews/' + p.reviewId);
    case 'reviewImage': {
      const response = await send('GET', '/reviews/images/' + p.id, {raw: true, signal: p.signal});
      return response.blob();
    }
    case 'statistics': return statistics(p);
    case 'exportStats': return exportStats(p);
    case 'overview': {
      const result = await get('/admin/overview');
      return {users: result.user_count, merchants: result.merchant_count, foods: result.food_count,
        orders: result.order_count, reviews: result.review_count};
    }
    case 'dictionarySave': return saveDictionary(p.kind, body);
    case 'foodTags': return write('PUT', '/admin/foods/' + p.id + '/tags', body);
    case 'moderation': return readPage('/admin/reviews', {...dateBounds(p), rating: p.rating, page: p.page,
      has_images: p.image ? p.image === 'yes' : undefined});
    case 'moderate': return write('POST', '/admin/reviews/' + p.id + '/moderation', body);
    case 'adminUsers': return readPage('/admin/users', {q: p.q, page: p.page});
    case 'userStatus': return write('PATCH', '/admin/users/' + p.id + '/status', {account_status: Number(body.disabled)});
    case 'userHistory': return userHistory(p.id);
    default: throw new AppError('未找到此功能。', 404);
  }
}
