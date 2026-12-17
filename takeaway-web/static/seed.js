export const demoPassword = 'TakeawayDemo11!';

export function nowInChina(date = new Date()) {
  return new Date(date.getTime() + 8 * 3600000).toISOString().slice(0, 19);
}

export function createSeed() {
  const reference = Date.now();
  const ago = (days, hours = 0) => nowInChina(new Date(reference - days * 86400000 + hours * 3600000));
  const users = [
    [1, 'demo_admin', '演示管理员', 1, 0],
    [2, 'demo_wang', '小王同学', 0, 0],
    [3, 'demo_jiang', '小江同学', 0, 0],
    [4, 'demo_hua', '小华同学', 0, 0],
    [5, 'demo_lin', '午餐记录员', 0, 0],
    [6, 'demo_disabled', '停用测试员', 0, 1],
  ].map(([user_id, username, nickname, role, account_status]) => ({user_id, username, nickname, role, account_status, registered_at: ago(150)}));
  const platforms = [[1, '美团', 0], [2, '饿了么', 0], [3, '京东外卖', 0], [4, '演示停用平台', 1]]
    .map(([platform_id, platform_name, is_disabled]) => ({platform_id, platform_name, is_disabled}));
  const merchants = [
    [1, 1, '汉堡小铺', 0], [2, 2, '汉堡小铺', 0], [3, 1, '小碗饭堂', 0], [4, 2, '鲜汤面铺', 0],
    [5, 3, '校园轻食', 0], [6, 4, '停用平台测试店', 0], [7, 1, '歇业测试店', 1],
  ].map(([merchant_id, platform_id, merchant_name, business_status]) => ({merchant_id, platform_id, merchant_name, address: '', phone: '', business_status}));
  const categories = ['汉堡', '小食', '饮品', '米饭', '面食', '轻食'].map((category_name, i) => ({category_id: i + 1, category_name}));
  const tags = ['高性价比', '出餐快', '分量足', '微辣', '清爽'].map((tag_name, i) => ({tag_id: i + 1, tag_name}));
  const foods = [
    [1, 1, 1, '香辣鸡腿堡', 18.90, [1, 2, 4], '微辣鸡腿排'], [2, 1, 2, '粗薯条', 8, [2]],
    [3, 2, 1, '双层牛肉汉堡', 24.90, [3], '双层牛肉饼'], [4, 2, 3, '冰柠檬茶', 9, [5]],
    [5, 3, 4, '宫保鸡丁饭', 17.50, [1, 3]], [6, 3, 4, '番茄鸡蛋饭', 14.50, [1]],
    [7, 4, 5, '红烧牛肉面', 19.90, [3]], [8, 4, 5, '酸辣粉', 13.90, [4]],
    [9, 5, 6, '香煎鸡胸轻食碗', 27, [5]], [10, 5, 6, '燕麦酸奶杯', 12, [5]],
  ].map(([food_id, merchant_id, category_id, food_name, reference_price, tag_ids, description = '']) => ({food_id, merchant_id, category_id, food_name, reference_price, tag_ids, description}));
  let itemId = 0;
  const orders = [
    [2, 1, 2, 2, 4, [[1, 2, 16.9], [2, 1, 7.5]]], [3, 1, 5, 1, 2, [[1, 3, 17.9]]],
    [4, 1, 42, 2, 0, [[1, 1, 18.9]]], [5, 1, 9, 2, 0, [[1, 1, 18.5]]],
    [2, 1, 15, 2, 1, [[1, 1, 17.5]]], [3, 2, 3, 2.5, 3, [[3, 1, 23.9], [4, 1, 8.5]]],
    [4, 2, 21, 2.5, 0, [[3, 1, 24.5]]], [5, 2, 74, 2.5, 4, [[3, 1, 22.5]]],
    [2, 3, 10, 1.5, 2, [[5, 1, 17], [6, 1, 14]]], [6, 3, 36, 1.5, 0, [[5, 2, 16.5]]],
    [3, 3, 16, 1.5, 0, [[6, 1, 14.5]]], [4, 4, 63, 2, 3, [[7, 1, 19]]],
    [5, 4, 97, 2, 0, [[8, 1, 13.5]]], [2, 5, 7, 3, 2, [[9, 1, 25.5]]],
    [3, 5, 11, 3, 0, [[10, 1, 11.5]]], [4, 4, 100, 2, 0, [[7, 1, 18.5]]],
  ].map(([user_id, merchant_id, days, delivery_fee, discount, lines], i) => ({
    order_id: i + 1, order_no: `G11-DEMO-${String(i + 1).padStart(3, '0')}`, user_id, merchant_id,
    ordered_at: ago(days), delivery_fee, discount, is_deleted: Number(i === 3),
    paid_amount: Number((lines.reduce((sum, [, quantity, price]) => sum + quantity * price, 0) + delivery_fee - discount).toFixed(2)),
    items: lines.map(([food_id, quantity, unit_price]) => ({order_item_id: ++itemId, food_id, quantity, unit_price})),
  }));
  const reviews = [
    [1, 1, 9, 1, 3, '鸡腿排刚送到时还很脆，辣度适中。'], [1, 2, 7, 0, 3, '分量够，送到时略软。'],
    [2, 1, 8, 0, 6, '加热后口感不错。'], [3, 1, 10, 1, 28, '外皮酥脆，放了半小时也好吃。'],
    [4, 1, 2, 0, 2, '用于验证已删除订单的评价排除规则。'], [5, 1, 1, 0, 5, '用于验证管理员删除评价后的统计口径。'],
    [6, 3, 8, 1, 3, '牛肉味明显，分量足。'], [6, 4, 6, 0, 3, ''],
    [7, 3, 9, 1, 2, '肉饼和面包比例合适。'], [8, 3, 7, 0, 12, '口味偏咸。'],
    [9, 5, 8, 0, 4, '鸡丁嫩，配饭合适。'], [10, 5, 5, 0, 6, '菜和米饭送到时都偏凉。'],
    [12, 7, 10, 1, 1, '牛肉软烂，面和汤分装。'], [13, 8, 4, 0, 2, '粉有些坨，酸味偏重。'],
    [14, 9, 3, 0, 2, '鸡胸肉偏干。'], [16, 7, 2, 0, 1, '用于验证学生自行删除评价。'],
  ].map(([order_id, food_id, rating, anonymous_flag, offset, content], i) => {
    const order = orders[order_id - 1];
    const created_at = nowInChina(new Date(Date.parse(`${order.ordered_at}+08:00`) + offset * 3600000));
    return {
      review_id: i + 1, order_item_id: order.items.find(item => item.food_id === food_id).order_item_id,
      rating, anonymous_flag, created_at, updated_at: created_at, content,
      is_deleted: Number(i === 5 || i === 15), moderated_by: i === 5 ? 1 : null,
      moderated_at: i === 5 ? ago(0) : null, moderation_reason: i === 5 ? '演示用治理记录' : null,
      images: i === 0 ? [1, 2, 3].map(image_id => ({image_id: `demo-${image_id}`, url: `static/demo/review-01-${image_id}.png`})) : [],
    };
  });
  return {users, platforms, merchants, categories, tags, foods, orders, reviews,
    favorites: [[2, 1], [2, 7], [3, 1], [3, 10], [4, 3], [5, 5], [1, 7]],
    likes: [[1, 3], [1, 4], [1, 1], [4, 2], [7, 4], [9, 2], [13, 3]],
    lastItemId: itemId,
  };
}
