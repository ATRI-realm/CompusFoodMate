import {demoMode, request} from './api.js';
import {nowInChina} from './seed.js';
import {h, money, datetime, checked, disabled, heading, formError, empty, options, dateFields, dataTable, pagination, reviewImage, num} from './ui.js';

export const reviewImageLimit = demoMode ? '5 MB' : '4 MiB';
const reviewImageTypes = demoMode ? 'JPG、PNG、WebP' : 'JPG、PNG';
const reviewImageAccept = '.jpg,.jpeg,.png' + (demoMode ? ',.webp' : '');

function orderBadge(status) {
  return '<span class="tag status ' + (status === '已评价' ? 'teal' : status === '部分评价' ? 'amber' : '') + '">' + h(status) + '</span>';
}

export async function orders(p) {
  const result = await request('orders', p);
  return heading('我的订单', '查看历史订单、维护菜品明细并提交评价。',
    '<a class="button primary" href="#/orders/new">记一笔订单</a>') +
    '<form class="filter-bar" data-form="orders">' + dateFields(p) +
    '<label class="field">商家<input type="search" name="merchant" maxlength="50" placeholder="搜索商家" value="' + h(p.merchant || '') +
    '"></label><div class="filter-actions"><button class="button primary" type="submit">确认</button><a class="button ghost" data-action="reset-filters" href="#/orders">重置</a></div>' + formError() + '</form>' +
    (result.items.length ? '<div class="order-list">' + result.items.map(order => {
      const pending = order.items.find(item => item.review_status === 'pending');
      return '<article class="panel order-card"><div><p class="order-meta">' + h(order.platform_name) + ' · ' + datetime(order.ordered_at) +
        '</p><h2><a href="#/orders/' + h(order.order_id) + '">' + h(order.merchant_name) + '</a></h2><p class="muted-text">' +
        order.items.map(item => h(item.food_name) + ' ×' + num(item.quantity)).join('、') + '</p><small>' + h(order.order_no) + '</small></div>' +
        '<div class="order-actions">' + orderBadge(order.review_status) + '<strong>' + money(order.paid_amount) + '</strong>' +
        '<div class="actions"><a class="button outline small" href="#/orders/' + h(order.order_id) + '">订单详情</a>' +
        (pending ? '<a class="button primary small" href="#/orders/' + h(order.order_id) + '/review/' + h(pending.order_item_id) + '">去评价</a>' : '') +
        '</div></div></article>';
    }).join('') + '</div>' : empty('没有找到订单', '可以调整时间范围，或记录一次新的外卖消费。')) +
    pagination(result, '/orders', p);
}

export async function orderDetail(id) {
  const {order} = await request('order', {id});
  return '<a class="back-link" href="#/orders">返回我的订单</a>' + heading(order.merchant_name,
    order.platform_name + ' · ' + order.order_no, '<div class="actions"><a class="button outline" href="#/orders/' + h(id) +
    '/edit">编辑订单</a><button type="button" class="button danger-outline" data-action="delete-order" data-id="' + h(id) + '">删除订单</button></div>') +
    '<section class="panel order-detail"><div class="section-heading"><div><h2>订单明细</h2><p>下单时间 ' + datetime(order.ordered_at) + '</p></div>' +
    orderBadge(order.review_status) + '</div>' +
    dataTable(['菜品', '数量', '成交单价', '小计', '评价'], order.items.map(item => [
      '<a class="text-link" href="#/food/' + h(item.food_id) + '">' + h(item.food_name) + '</a>', num(item.quantity), money(item.unit_price),
      money(item.unit_price * item.quantity), item.review_status === 'deleted' ? '<span class="tag">评价已删除</span>' :
        '<a class="button outline small" href="#/orders/' + h(id) + '/review/' + h(item.order_item_id) + '">' +
        (item.review_status === 'reviewed' ? '编辑评价' : '写评价') + '</a>',
    ]), '订单明细') + '<dl class="receipt"><div><dt>配送费</dt><dd>' + money(order.delivery_fee) + '</dd></div><div><dt>优惠金额</dt><dd>' +
    money(order.discount) + '</dd></div><div class="receipt-total"><dt>实付金额</dt><dd>' + money(order.paid_amount) + '</dd></div></dl></section>';
}

export function merchantOptions(catalog, platformId, merchantId) {
  return options(catalog.merchants.filter(merchant => merchant.platform_id === Number(platformId) && !merchant.business_status),
    'merchant_id', 'merchant_name', merchantId, '选择商家');
}

export function orderLine(catalog, merchantId, item = {}) {
  const choices = catalog.foods.filter(food => food.merchant_id === Number(merchantId));
  const reviewed = item.review_status === 'reviewed' || item.review_status === 'deleted';
  return '<div class="item-line" data-line><label class="field">菜品<select name="line_food" required data-line-food' + disabled(reviewed) + '>' +
    options(choices, 'food_id', 'food_name', item.food_id, '选择菜品') +
    '</select></label><label class="field">数量<input name="line_quantity" type="number" min="1" max="99" step="1" value="' + h(item.quantity ?? 1) +
    '" required></label><label class="field">成交单价<input name="line_price" type="number" min="0.01" max="9999.99" step=".01" value="' +
    h(item.unit_price ?? '') + '" required></label><button type="button" class="button ghost remove-line" data-action="remove-line"' +
    disabled(reviewed) + '>移除</button></div>';
}

export async function orderEditor(id, context) {
  const [catalog, detail] = await Promise.all([
    request('catalog', {fields: ['platforms', 'merchants', 'foods']}), id ? request('order', {id}) : null,
  ]);
  const order = detail?.order;
  context.orderCatalog = catalog;
  const platforms = catalog.platforms.filter(platform => !platform.is_disabled || platform.platform_id === order?.platform_id);
  return '<a class="back-link" href="#/orders' + (id ? '/' + h(id) : '') + '">返回' + (id ? '订单详情' : '我的订单') + '</a>' +
    heading(id ? '编辑订单' : '记录外卖订单', id ? '修改时间、配送费、优惠和菜品明细。' : '选择平台和商家后，添加实际购买的菜品。') +
    '<form class="order-editor" data-form="order-save" data-id="' + h(id) + '"><section class="panel"><h2>订单信息</h2>' +
    '<div class="field-grid"><label class="field">平台<select name="platform_id" data-order-platform required' + disabled(id) + '>' +
    options(platforms, 'platform_id', 'platform_name', order?.platform_id, '选择平台') +
    '</select></label><label class="field">商家<select name="merchant_id" data-order-merchant required' + disabled(id || !order) + '>' +
    (order ? options(catalog.merchants.filter(row => row.platform_id === order.platform_id), 'merchant_id', 'merchant_name', order.merchant_id, '选择商家') : '<option value="">先选择平台</option>') +
    '</select></label><label class="field">订单号<input name="order_no" maxlength="32" value="' + h(order?.order_no || '') +
    '" placeholder="填写外卖平台订单号" required' + (id ? ' readonly' : '') + '></label><label class="field">下单时间（东八区）' +
    '<input type="datetime-local" name="ordered_at" value="' + h((order?.ordered_at || nowInChina()).slice(0, 16)) +
    '" max="' + nowInChina().slice(0, 16) + '" required></label></div></section>' +
    '<section class="panel"><div class="section-heading"><h2>菜品明细</h2><button type="button" class="button outline small" data-action="add-line"' +
    disabled(!order) + '>添加菜品</button></div><div id="order-lines">' +
    (order ? order.items.map(item => orderLine(catalog, order.merchant_id, item)).join('') : '<p class="muted-text">选择商家后可添加菜品。</p>') +
    '</div></section><section class="panel"><h2>金额核对</h2><div class="field-grid">' +
    '<label class="field">配送费<input name="delivery_fee" type="number" min="0" max="999.99" step=".01" value="' + h(order?.delivery_fee ?? 0) + '" required></label>' +
    '<label class="field">优惠金额<input name="discount" type="number" min="0" max="999.99" step=".01" value="' + h(order?.discount ?? 0) + '" required></label></div>' +
    '<div class="order-total"><div><span>预计实付</span><small>可通过修改数量、成交单价、配送费或优惠核对总额。</small></div>' +
    '<output id="paid-output" aria-live="polite">' + money(order?.paid_amount ?? 0) + '</output></div></section>' +
    formError() + '<div class="actions"><button class="button primary" type="submit">保存订单</button><a class="button ghost" href="#/orders' +
    (id ? '/' + h(id) : '') + '">取消</a></div></form>';
}

export function orderPayload(form) {
  return {merchant_id: form.elements.merchant_id.value, order_no: form.elements.order_no.value,
    ordered_at: form.elements.ordered_at.value, delivery_fee: form.elements.delivery_fee.value, discount: form.elements.discount.value,
    items: [...form.querySelectorAll('[data-line]')].map(line => ({
      food_id: line.querySelector('[name=line_food]').value,
      quantity: line.querySelector('[name=line_quantity]').value,
      unit_price: line.querySelector('[name=line_price]').value,
    }))};
}

export function updateOrderTotal(form) {
  const data = orderPayload(form);
  const total = data.items.reduce((sum, item) => sum + Number(item.quantity) * Number(item.unit_price), 0)
    + Number(data.delivery_fee) - Number(data.discount);
  const output = form.querySelector('#paid-output');
  output.value = money(total);
  output.classList.toggle('negative', total < 0);
}

export async function reviewEditor(orderId, itemId) {
  const {order_id, item, review} = await request('review', {id: itemId, orderId});
  const path = '#/orders/' + h(order_id);
  const intro = '<a class="back-link" href="' + path + '">返回订单详情</a>' + heading(review ? '编辑评价' : '写菜品评价', item.food_name);
  if (review?.is_deleted) return intro + empty('这条评价已删除', '每条订单明细只可提交一条评价。');
  const ratings = Array.from({length: 10}, (_, index) => index + 1).map(rating =>
    '<label><input type="radio" name="rating" value="' + rating + '"' + checked(review?.rating === rating) + ' required><span>' + rating +
    '</span></label>').join('');
  return intro + '<form class="panel review-editor" data-form="review-save" data-id="' + h(itemId) +
    '" data-order="' + h(order_id) + '" data-review="' + h(review?.review_id) + '">' +
    '<fieldset class="rating-field"><legend>菜品评分</legend><div class="rating-choice">' + ratings + '</div></fieldset>' +
    '<label class="field">评价文字（选填）<textarea name="content" rows="5" maxlength="300" placeholder="说说口味、分量或送达时的状态。">' +
    h(review?.content || '') + '</textarea><span class="help"><span id="review-count">' + (review?.content?.length || 0) + '</span>/300</span></label>' +
    '<fieldset class="upload-field"><legend>评价图片（选填）</legend>' +
    (review?.images?.length ? '<div class="review-photos keep-photos">' + review.images.map(image => '<label class="check keep-photo">' +
      reviewImage(image, '已上传的评价图片') + '<span><input type="checkbox" name="keep_image_ids" value="' +
      h(image.image_id) + '" checked> 保留图片</span></label>').join('') + '</div>' : '') +
    '<label class="file-picker"><span>选择图片</span><input type="file" accept="' + reviewImageAccept + '" name="images" multiple></label>' +
    '<p class="help" id="file-count">最多 3 张，支持 ' + reviewImageTypes + '，每张不超过 ' + reviewImageLimit + '。</p></fieldset>' +
    '<label class="check inline-check"><input type="checkbox" name="public" value="1"' + checked(review?.anonymous_flag === 1) +
    '> 公开我的昵称</label>' + formError() +
    '<div class="actions"><button type="submit" class="button primary">' + (review ? '保存评价' : '发布评价') + '</button>' +
    '<a class="button ghost" href="' + path + '">取消</a>' +
    (review ? '<button type="button" class="button danger-outline" data-action="delete-review" data-id="' + h(itemId) +
      '" data-order="' + h(order_id) + '" data-review="' + h(review.review_id) + '">删除评价</button>' : '') + '</div></form>';
}

