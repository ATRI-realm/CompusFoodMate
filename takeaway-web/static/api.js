import {createSeed, demoPassword, nowInChina} from './seed.js';
import {AppError, liveRequest} from './live-api.js';

export {AppError} from './live-api.js';
export const demoMode = new URLSearchParams(globalThis.location.search).get('mode') === 'demo';
const dataKey = 'campus-takeaway-demo-v1';
const sessionKey = 'campus-takeaway-user-v1';

export async function request(action, params = {}, body) {
  return demoMode ? mockRequest(action, params, body) : liveRequest(action, params, body);
}

function readData() {
  const previous = localStorage.getItem(dataKey);
  if (previous) {
    const data = JSON.parse(previous);
    if (data.users.some(user => Object.hasOwn(user, 'campus'))) {
      for (const user of data.users) delete user.campus;
      writeData(data);
    }
    return data;
  }
  const seed = createSeed();
  writeData(seed);
  return seed;
}

function writeData(data) {
  try {
    localStorage.setItem(dataKey, JSON.stringify(data));
  } catch {
    throw new AppError('演示存储空间不足，请减少图片数量或使用体积更小的图片。');
  }
}

function sessionUser(db) {
  const id = Number(sessionStorage.getItem(sessionKey));
  return db.users.find(user => user.user_id === id && user.account_status === 0);
}

function publicUser(user) {
  const {user_id, username, nickname, role, account_status, registered_at} = user;
  return {user_id, username, nickname, role, account_status, registered_at};
}

const byId = (values, key, id) => values.find(row => row[key] === Number(id));
const findUser = (db, id) => byId(db.users, 'user_id', id);
const findFood = (db, id) => byId(db.foods, 'food_id', id);
const findMerchant = (db, id) => byId(db.merchants, 'merchant_id', id);
const findPlatform = (db, id) => byId(db.platforms, 'platform_id', id);
const newer = (a, b) => b.created_at.localeCompare(a.created_at) || b.review_id - a.review_id;
const contains = (a, b) => String(a ?? '').toLocaleLowerCase().includes(String(b ?? '').trim().toLocaleLowerCase());
const mean = values => values.length ? values.reduce((sum, x) => sum + x.rating, 0) / values.length : null;
const amount = (value) => Math.round((value + Number.EPSILON) * 100) / 100;
const nextId = (values, key) => Math.max(0, ...values.map(row => row[key])) + 1;

function requireValue(value, message, status) {
  if (!value) throw new AppError(message, status);
  return value;
}

function field(value, label, max, min = 0) {
  const cleaned = String(value ?? '').trim();
  requireValue([...cleaned].length >= min && [...cleaned].length <= max,
    min ? label + '须为 ' + min + '～' + max + ' 个字符。' : label + '最多 ' + max + ' 个字符。');
  return cleaned;
}

function money(value, label, min = 0, max = 999.99) {
  const raw = String(value ?? '');
  const number = Number(raw);
  requireValue(/^\d+(\.\d{1,2})?$/.test(raw) && number >= min && number <= max,
    label + '须在 ' + min + '～' + max + ' 元之间，最多两位小数。');
  return number;
}

function passwordValue(value) {
  const password = String(value ?? '');
  requireValue([...password].length >= 6, '密码至少需要 6 位。');
  return password;
}

async function passwordDigest(password, salt) {
  const buffer = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(salt + ':' + password));
  return [...new Uint8Array(buffer)].map(byte => byte.toString(16).padStart(2, '0')).join('');
}

async function matches(user, password) {
  if (user.demoDigest) return user.demoDigest === await passwordDigest(password, user.demoSalt);
  return password === demoPassword;
}

function pageOf(items, page, page_size = 10) {
  const current = Math.min(Math.max(1, parseInt(page, 10) || 1), Math.max(1, Math.ceil(items.length / page_size)));
  return {items: items.slice((current - 1) * page_size, current * page_size), total: items.length, page: current, page_size};
}

function reviewRows(db, validOnly = true) {
  const parent = new Map(db.orders.flatMap(order => order.items.map(item => [item.order_item_id, {order, item}])));
  return db.reviews.flatMap(review => {
    const link = parent.get(review.order_item_id);
    if (!link || (validOnly && (review.is_deleted || link.order.is_deleted))) return [];
    const {order, item} = link;
    return [{...review, food_id: item.food_id, order_id: order.order_id, user_id: order.user_id,
      merchant_id: order.merchant_id, platform_id: findMerchant(db, order.merchant_id)?.platform_id,
      order_deleted: order.is_deleted}];
  });
}

function foodInfo(db, food, user, rows) {
  const merchant = findMerchant(db, food.merchant_id);
  const category = byId(db.categories, 'category_id', food.category_id);
  const ratings = rows.filter(review => review.food_id === food.food_id);
  return {...food, merchant_name: merchant.merchant_name, platform_id: merchant.platform_id,
    platform_name: findPlatform(db, merchant.platform_id)?.platform_name, category_name: category?.category_name,
    tags: food.tag_ids.map(id => byId(db.tags, 'tag_id', id)?.tag_name).filter(Boolean),
    average_rating: mean(ratings), review_count: ratings.length,
    is_favorite: db.favorites.some(([uid, fid]) => uid === user.user_id && fid === food.food_id)};
}

function publicReview(db, review, user) {
  const author = review.anonymous_flag === 1 ? findUser(db, review.user_id) : null;
  return {review_id: review.review_id, rating: review.rating, content: review.content, created_at: review.created_at,
    display_name: author?.nickname || '匿名同学', images: review.images,
    like_count: db.likes.filter(([rid]) => rid === review.review_id).length,
    is_liked: db.likes.some(([rid, uid]) => rid === review.review_id && uid === user.user_id)};
}

function distribution(rows) {
  return Array.from({length: 10}, (_, i) => ({rating: i + 1, count: rows.filter(review => review.rating === i + 1).length}));
}

function checkDates({start, end}) {
  requireValue([start, end].every(value => !value || /^\d{4}-\d{2}-\d{2}$/.test(value)), '日期格式无效。');
  requireValue(!start || !end || start <= end, '开始日期不能晚于结束日期。');
}

function within(date, filters) {
  const day = date.slice(0, 10);
  return (!filters.start || day >= filters.start) && (!filters.end || day <= filters.end);
}

function ownedOrder(db, user, id) {
  const order = byId(db.orders, 'order_id', id);
  return requireValue(order && order.user_id === user.user_id && !order.is_deleted && order, '找不到这笔订单。', 404);
}

function orderView(db, order) {
  const merchant = findMerchant(db, order.merchant_id);
  const items = order.items.map(item => {
    const review = db.reviews.find(row => row.order_item_id === item.order_item_id);
    return {...item, food_name: findFood(db, item.food_id)?.food_name,
      review_status: !review ? 'pending' : review.is_deleted ? 'deleted' : 'reviewed'};
  });
  const reviewed = items.filter(item => item.review_status === 'reviewed').length;
  return {...order, items, merchant_name: merchant.merchant_name, platform_id: merchant.platform_id,
    platform_name: findPlatform(db, merchant.platform_id)?.platform_name,
    review_status: reviewed === items.length ? '已评价' : reviewed ? '部分评价' : '未评价'};
}

function findOwnedItem(db, user, id) {
  for (const order of db.orders) {
    if (order.user_id !== user.user_id || order.is_deleted) continue;
    const item = byId(order.items, 'order_item_id', id);
    if (item) return {order, item, review: db.reviews.find(row => row.order_item_id === item.order_item_id)};
  }
  throw new AppError('找不到这条订单明细。', 404);
}

function saveOrder(db, user, previous, body) {
  const merchant = findMerchant(db, body.merchant_id);
  const platform = merchant && findPlatform(db, merchant.platform_id);
  requireValue(merchant && (previous || (!merchant.business_status && !platform.is_disabled)), '请选择营业中的商家。');
  const order_no = field(body.order_no, '订单号', 32, 1);
  requireValue(!previous || (previous.merchant_id === merchant.merchant_id && previous.order_no === order_no), '订单商家和订单号不能修改。');
  requireValue(!db.orders.some(row => row.order_no === order_no && row !== previous), '订单号已存在。');
  const ordered_at = String(body.ordered_at || '');
  requireValue(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2})?$/.test(ordered_at)
    && Number.isFinite(Date.parse(ordered_at + '+08:00')) && ordered_at <= nowInChina(), '请输入有效的下单时间，下单时间不能晚于当前。');
  const delivery_fee = money(body.delivery_fee, '配送费');
  const discount = money(body.discount, '优惠金额');
  requireValue(Array.isArray(body.items) && body.items.length, '请至少添加一道菜。');
  const lines = new Map();
  for (const line of body.items) {
    const food = findFood(db, line.food_id);
    requireValue(food && food.merchant_id === merchant.merchant_id, '菜品须属于所选商家。');
    const quantity = Number(line.quantity);
    const unit_price = money(line.unit_price, '成交单价', 0.01, 9999.99);
    requireValue(Number.isInteger(quantity) && quantity >= 1 && quantity <= 99, '每种菜品数量须为 1～99 的整数。');
    const merged = lines.get(food.food_id);
    if (merged) {
      requireValue(merged.unit_price === unit_price && merged.quantity + quantity <= 99, '同一道菜须使用相同成交价，合计不能超过 99 份。');
      merged.quantity += quantity;
    } else {
      const oldLine = previous?.items.find(item => item.food_id === food.food_id);
      lines.set(food.food_id, {food_id: food.food_id, quantity, unit_price, order_item_id: oldLine?.order_item_id || ++db.lastItemId});
    }
  }
  const items = [...lines.values()];
  requireValue(!previous?.items.some(line => !lines.has(line.food_id)
    && db.reviews.some(review => review.order_item_id === line.order_item_id)), '已有评价的菜品不能移出订单。');
  const paid_amount = amount(items.reduce((sum, item) => sum + item.quantity * item.unit_price, 0) + delivery_fee - discount);
  requireValue(paid_amount >= 0 && paid_amount <= 99999.99, '实付金额须在 0～99999.99 元之间，请检查明细、配送费和优惠。');
  const record = {order_id: previous?.order_id || nextId(db.orders, 'order_id'), user_id: user.user_id,
    merchant_id: merchant.merchant_id, order_no, ordered_at, items, delivery_fee, discount, paid_amount, is_deleted: 0};
  if (previous) Object.assign(previous, record);
  else db.orders.push(record);
  writeData(db);
  return {order_id: record.order_id};
}

async function demoImage(file) {
  requireValue(file.size <= 5 * 1024 * 1024 && /\.(jpe?g|png|webp)$/i.test(file.name), '每张图片须为 JPG、PNG 或 WebP，且不超过 5 MB。');
  const signature = new Uint8Array(await file.slice(0, 12).arrayBuffer());
  const jpg = signature[0] === 255 && signature[1] === 216 && signature[2] === 255;
  const png = [137, 80, 78, 71, 13, 10, 26, 10].every((value, i) => signature[i] === value);
  const webp = String.fromCharCode(...signature.slice(0, 4)) === 'RIFF' && String.fromCharCode(...signature.slice(8, 12)) === 'WEBP';
  requireValue(jpg || png || webp, '无法识别图片格式，请选择有效的 JPG、PNG 或 WebP 文件。');
  let image;
  try {
    image = await createImageBitmap(file);
  } catch {
    throw new AppError('无法读取图片，请选择有效的 JPG、PNG 或 WebP 文件。');
  }
  try {
    const scale = Math.min(1, 900 / Math.max(image.width, image.height));
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(image.width * scale));
    canvas.height = Math.max(1, Math.round(image.height * scale));
    canvas.getContext('2d').drawImage(image, 0, 0, canvas.width, canvas.height);
    return {image_id: crypto.randomUUID(), url: canvas.toDataURL('image/webp', 0.77)};
  } finally {
    image.close();
  }
}

const statisticColumns = {
  top: [['name', '菜品'], ['context', '商家与平台'], ['rating', '平均分'], ['count', '评价数']],
  monthly: [['month', '月份'], ['orders', '订单量'], ['reviews', '评价量']],
  merchant: [['name', '商家'], ['context', '平台'], ['rating', '平均分'], ['count', '评价数']],
  platform: [['name', '平台'], ['positive', '好评数'], ['count', '评价数'], ['rate', '好评率']],
  distribution: [['rating', '评分'], ['count', '评价数']],
  personal: [['name', '指标'], ['value', '数值'], ['unit', '单位']],
};

function stats(db, user, p, valid) {
  checkDates(p);
  const type = p.type || 'top';
  const columns = requireValue(statisticColumns[type], '统计类型不存在。', 404);
  const validOrders = db.orders.filter(o => !o.is_deleted && within(o.ordered_at, p));
  const rated = valid.filter(review => within(review.created_at, p));
  let rows;
  switch (type) {
    case 'top':
      rows = db.foods.map(food => {
        const foodReviews = rated.filter(review => review.food_id === food.food_id);
        const merchant = findMerchant(db, food.merchant_id);
        return {name: food.food_name, context: merchant.merchant_name + ' · ' + findPlatform(db, merchant.platform_id).platform_name,
          food_id: food.food_id, rating: mean(foodReviews), count: foodReviews.length};
      }).filter(row => row.count >= 3).sort((a, b) => b.rating - a.rating || b.count - a.count || a.food_id - b.food_id).slice(0, 10);
      break;
    case 'monthly': {
      const [year, month] = nowInChina().split('-').map(Number);
      rows = Array.from({length: 12}, (_, i) => {
        const monthKey = new Date(Date.UTC(year, month - 12 + i, 1)).toISOString().slice(0, 7);
        return {month: monthKey, orders: validOrders.filter(order => order.ordered_at.startsWith(monthKey)).length,
          reviews: rated.filter(review => review.created_at.startsWith(monthKey)).length};
      });
      break;
    }
    case 'merchant':
      rows = db.merchants.map(merchant => {
        const all = rated.filter(review => review.merchant_id === merchant.merchant_id);
        return {name: merchant.merchant_name, context: findPlatform(db, merchant.platform_id).platform_name,
          rating: mean(all), count: all.length};
      }).filter(row => row.count).sort((a, b) => b.rating - a.rating || b.count - a.count);
      break;
    case 'platform':
      rows = db.platforms.map(platform => {
        const all = rated.filter(review => review.platform_id === platform.platform_id);
        const positive = all.filter(review => review.rating >= 8).length;
        return {name: platform.platform_name, count: all.length, positive, rate: all.length ? positive / all.length : null};
      });
      break;
    case 'distribution':
      rows = distribution(p.food ? rated.filter(review => review.food_id === Number(p.food)) : rated);
      break;
    case 'personal': {
      const mine = validOrders.filter(order => order.user_id === user.user_id);
      rows = [
        {name: '有效订单', value: mine.length, unit: '笔'},
        {name: '有效评价', value: rated.filter(review => review.user_id === user.user_id).length, unit: '条'},
        {name: '消费总额', value: amount(mine.reduce((sum, order) => sum + order.paid_amount, 0)), unit: '元'},
      ];
      break;
    }
  }
  return {type, columns, rows};
}

const dictionaries = {
  platforms: ['platform_id', 'platform_name', '平台', 20],
  merchants: ['merchant_id', 'merchant_name', '商家', 50],
  categories: ['category_id', 'category_name', '分类', 20],
  tags: ['tag_id', 'tag_name', '标签', 20],
};

async function mockRequest(action, p, body) {
  const db = readData();
  const current = sessionUser(db);
  if (action === 'session') return {user: current ? publicUser(current) : null};
  if (action === 'login') {
    const user = db.users.find(entry => entry.username === String(body.username || '').trim());
    requireValue(user && await matches(user, String(body.password || '')), '用户名或密码错误。', 401);
    requireValue(!user.account_status, '账号已被禁用。', 403);
    sessionStorage.setItem(sessionKey, String(user.user_id));
    return {user: publicUser(user)};
  }
  if (action === 'logout') {
    sessionStorage.removeItem(sessionKey);
    return {};
  }
  if (action === 'register') {
    const username = String(body.username || '').trim();
    requireValue(/^[A-Za-z0-9_]{4,20}$/.test(username), '用户名须为 4～20 位字母、数字或下划线。');
    requireValue(!db.users.some(user => user.username === username), '用户名已被使用。', 409);
    const demoSalt = crypto.randomUUID();
    const demoDigest = await passwordDigest(passwordValue(body.password), demoSalt);
    db.users.push({nickname: field(body.nickname, '昵称', 20, 2), username, demoSalt, demoDigest, role: 0, account_status: 0,
      user_id: nextId(db.users, 'user_id'), registered_at: nowInChina()});
    writeData(db);
    return {};
  }
  const user = requireValue(current, '请重新登录。', 401);
  if (['orders', 'order', 'orderCreate', 'orderUpdate', 'orderDelete', 'review', 'reviewSave', 'reviewDelete'].includes(action)) {
    requireValue(user.role === 0, '仅学生可管理自己的订单和评价。', 403);
  }
  if (['overview', 'dictionary', 'dictionarySave', 'foodTags', 'moderation', 'moderate', 'adminUsers', 'userStatus', 'userHistory'].includes(action)) {
    requireValue(user.role === 1, '仅管理员可以访问。', 403);
  }
  const valid = reviewRows(db);
  switch (action) {
    case 'profile':
      user.nickname = field(body.nickname, '昵称', 20, 2);
      writeData(db);
      return {user: publicUser(user)};
    case 'password': {
      requireValue(await matches(user, String(body.current_password || '')), '原密码不正确。');
      const next = passwordValue(body.password);
      requireValue(next !== body.current_password, '新密码须与原密码不同。');
      user.demoSalt = crypto.randomUUID();
      user.demoDigest = await passwordDigest(next, user.demoSalt);
      writeData(db);
      return {};
    }
    case 'catalog':
      return {categories: db.categories, platforms: db.platforms, merchants: db.merchants, foods: db.foods, tags: db.tags};
    case 'search': {
      const low = p.min ? money(p.min, '最低价', 0, 9999.99) : 0;
      const high = p.max ? money(p.max, '最高价', 0, 9999.99) : 9999.99;
      requireValue(low <= high, '最低价不能高于最高价。');
      const foods = db.foods.map(food => foodInfo(db, food, user, valid)).filter(food =>
        (!p.q || [food.food_name, food.merchant_name, ...food.tags].some(value => contains(value, p.q)))
        && (!p.category || food.category_id === Number(p.category))
        && (!p.platform || food.platform_id === Number(p.platform))
        && (!p.good || food.average_rating >= 8) && food.reference_price >= low && food.reference_price <= high);
      foods.sort((a, b) => (p.sort === 'count' ? b.review_count - a.review_count : 0)
        || (b.average_rating ?? -1) - (a.average_rating ?? -1) || b.review_count - a.review_count || a.food_id - b.food_id);
      return pageOf(foods, p.page, 12);
    }
    case 'food': {
      const food = requireValue(findFood(db, p.id), '找不到这道菜。', 404);
      const reviews = valid.filter(review => review.food_id === food.food_id);
      const lines = db.orders.filter(order => !order.is_deleted).flatMap(order => order.items).filter(item => item.food_id === food.food_id);
      const quantity = lines.reduce((total, line) => total + line.quantity, 0);
      const price = quantity ? lines.reduce((total, line) => total + line.quantity * line.unit_price, 0) / quantity : null;
      reviews.sort((a, b) => (p.sort === 'rating' ? b.rating - a.rating : 0) || newer(a, b));
      return {food: {...foodInfo(db, food, user, valid), average_price: price},
        distribution: distribution(reviews), reviews: pageOf(reviews.map(review => publicReview(db, review, user)), p.page)};
    }
    case 'favorites':
      return pageOf(db.favorites.filter(([uid]) => uid === user.user_id).map(([, fid]) => foodInfo(db, findFood(db, fid), user, valid)).reverse(), p.page, 12);
    case 'favorite':
    case 'like': {
      const id = Number(p.id);
      const favorite = action === 'favorite';
      requireValue(favorite ? findFood(db, id) : valid.some(review => review.review_id === id), '操作对象已不存在。', 404);
      const key = favorite ? 'favorites' : 'likes';
      const pair = favorite ? [user.user_id, id] : [id, user.user_id];
      const index = db[key].findIndex(([first, second]) => first === pair[0] && second === pair[1]);
      if (index < 0 && body.active) db[key].push(pair);
      if (index >= 0 && !body.active) db[key].splice(index, 1);
      writeData(db);
      return {active: Boolean(body.active), count: favorite ? undefined : db.likes.filter(([review_id]) => review_id === id).length};
    }
    case 'orders': {
      checkDates(p);
      const orders = db.orders.filter(order => !order.is_deleted && order.user_id === user.user_id && within(order.ordered_at, p))
        .map(order => orderView(db, order)).filter(order => contains(order.merchant_name, p.merchant));
      orders.sort((a, b) => b.ordered_at.localeCompare(a.ordered_at) || b.order_id - a.order_id);
      return pageOf(orders, p.page);
    }
    case 'order': return {order: orderView(db, ownedOrder(db, user, p.id))};
    case 'orderCreate': return saveOrder(db, user, null, body);
    case 'orderUpdate': return saveOrder(db, user, ownedOrder(db, user, p.id), body);
    case 'orderDelete':
      ownedOrder(db, user, p.id).is_deleted = 1;
      writeData(db);
      return {};
    case 'review':
    case 'reviewSave':
    case 'reviewDelete': {
      const {order, item, review} = findOwnedItem(db, user, p.id);
      const context = {order_id: order.order_id, item: {...item, food_name: findFood(db, item.food_id)?.food_name}, review: review || null};
      if (action === 'review') return context;
      requireValue(!review?.is_deleted, '这条评价已删除，每条明细仅可评价一次。');
      if (action === 'reviewDelete') {
        requireValue(review, '找不到这条评价。', 404).is_deleted = 1;
      } else {
        const rating = Number(body.get('rating'));
        requireValue(Number.isInteger(rating) && rating >= 1 && rating <= 10, '评分须为 1～10 的整数。');
        const content = field(body.get('content'), '评价文字', 300);
        const keep = new Set(body.getAll('keep_image_ids').map(String));
        const images = (review?.images || []).filter(image => keep.has(String(image.image_id)));
        const files = body.getAll('images').filter(file => file instanceof File && file.size > 0);
        requireValue(images.length + files.length <= 3, '每条评价最多保留或上传 3 张图片。');
        images.push(...await Promise.all(files.map(demoImage)));
        const record = {rating, content, anonymous_flag: Number(body.get('public') === '1'), images, updated_at: nowInChina()};
        if (review) Object.assign(review, record);
        else db.reviews.push({...record, review_id: nextId(db.reviews, 'review_id'), order_item_id: item.order_item_id,
          created_at: record.updated_at, is_deleted: 0, moderated_by: null, moderated_at: null, moderation_reason: null});
      }
      writeData(db);
      return {order_id: order.order_id};
    }
    case 'statistics': return stats(db, user, p, valid);
    case 'overview':
      return {users: db.users.length, merchants: db.merchants.length, foods: db.foods.length,
        orders: db.orders.filter(order => !order.is_deleted).length, reviews: valid.length};
    case 'dictionary':
      requireValue(Object.hasOwn(dictionaries, p.kind), '字典不存在。', 404);
      return {items: db[p.kind]};
    case 'dictionarySave': {
      const [idKey, nameKey, label, max] = requireValue(Object.hasOwn(dictionaries, p.kind) && dictionaries[p.kind], '字典不存在。', 404);
      const item = body[idKey] ? requireValue(byId(db[p.kind], idKey, body[idKey]), '找不到这条字典记录。', 404) : null;
      const update = {[nameKey]: field(body[nameKey], label + '名称', max, 1)};
      if (p.kind === 'platforms') update.is_disabled = Number(Boolean(Number(body.is_disabled)));
      if (p.kind === 'merchants') {
        update.platform_id = requireValue(findPlatform(db, body.platform_id), '请选择所属平台。').platform_id;
        update.address = field(body.address, '地址', 100);
        update.phone = field(body.phone, '电话', 20);
        update.business_status = Number(Boolean(Number(body.business_status)));
      }
      if (item) Object.assign(item, update);
      else db[p.kind].push({...update, [idKey]: nextId(db[p.kind], idKey)});
      writeData(db);
      return {};
    }
    case 'foodTags': {
      const food = requireValue(findFood(db, p.id), '找不到指定菜品。', 404);
      requireValue(Array.isArray(body.tag_ids), '标签格式有误。');
      food.tag_ids = [...new Set(body.tag_ids.map(id => requireValue(byId(db.tags, 'tag_id', id), '找不到指定标签。').tag_id))];
      writeData(db);
      return {};
    }
    case 'moderation': {
      checkDates(p);
      const rows = reviewRows(db, false).filter(review => within(review.created_at, p)
        && (!p.rating || review.rating === Number(p.rating))
        && (!p.image || Boolean(review.images.length) === (p.image === 'yes'))).sort(newer);
      return pageOf(rows.map(review => ({...review, food_name: findFood(db, review.food_id)?.food_name,
        username: findUser(db, review.user_id)?.username, moderated_name: findUser(db, review.moderated_by)?.nickname})), p.page);
    }
    case 'moderate': {
      const review = requireValue(byId(db.reviews, 'review_id', p.id), '找不到这条评价。', 404);
      requireValue(!review.is_deleted, '这条评价已删除。');
      Object.assign(review, {is_deleted: 1, moderated_by: user.user_id, moderated_at: nowInChina(),
        updated_at: nowInChina(), moderation_reason: field(body.reason, '处理说明', 300)});
      writeData(db);
      return {};
    }
    case 'adminUsers': {
      const list = db.users.filter(entry => contains(entry.username + ' ' + entry.nickname, p.q));
      const reviews = reviewRows(db, false);
      return pageOf(list.map(entry => ({...publicUser(entry), review_count: valid.filter(review => review.user_id === entry.user_id).length,
        violation_count: reviews.filter(review => review.user_id === entry.user_id && review.moderated_by).length})), p.page);
    }
    case 'userStatus': {
      const target = requireValue(findUser(db, p.id), '找不到这个用户。', 404);
      requireValue(target.user_id !== user.user_id, '不能禁用当前登录的管理员。');
      target.account_status = Number(Boolean(body.disabled));
      writeData(db);
      return {};
    }
    case 'userHistory': {
      const target = requireValue(findUser(db, p.id), '找不到这个用户。', 404);
      const all = reviewRows(db, false).filter(review => review.user_id === target.user_id);
      return {user: publicUser(target), review_count: all.filter(review => !review.is_deleted && !review.order_deleted).length,
        violations: all.filter(review => review.moderated_by).map(review => ({
          moderated_at: review.moderated_at, moderation_reason: review.moderation_reason,
          moderated_name: findUser(db, review.moderated_by)?.nickname, food_name: findFood(db, review.food_id)?.food_name,
        }))};
    }
    default: throw new AppError('未找到此功能。', 404);
  }
}

