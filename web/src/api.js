const API_URL = (import.meta.env.VITE_API_URL || '').trim();
const DEMO_KEY = 'water-watt-demo-v1';
const ADMIN_TOKEN_KEY = 'water-watt-admin-session';

const seed = {
  businesses: [
    { id: 'SHOP-001', name: '카페 모먼트', active: true },
    { id: 'SHOP-002', name: '한결 부동산', active: true },
    { id: 'SHOP-003', name: '오브제 스튜디오', active: true },
    { id: 'SHOP-004', name: '우리 약국', active: true },
    { id: 'SHOP-005', name: '미소 세탁소', active: true },
  ],
  readings: {}, bills: {},
};

function readStore() {
  try { return JSON.parse(localStorage.getItem(DEMO_KEY)) || structuredClone(seed); }
  catch { return structuredClone(seed); }
}
function writeStore(store) { localStorage.setItem(DEMO_KEY, JSON.stringify(store)); }
function previousMonth(month) { const [y, m] = month.split('-').map(Number); return new Date(y, m - 2, 1).toISOString().slice(0, 7); }
function normalizedId(value) { return String(value ?? '').trim().toUpperCase(); }
function enteredPool(amount, billedUsage, enteredUsage, missingCount) {
  if (!missingCount) return Number(amount || 0);
  if (Number(billedUsage || 0) <= 0 || enteredUsage <= 0) return 0;
  return Number(amount || 0) * Math.min(1, enteredUsage / Number(billedUsage));
}
function demoSeedMonth(store, month) {
  if (Object.keys(store.readings).length) return;
  const prev = previousMonth(month);
  const waterBase = [126, 86, 214, 163, 72], electricBase = [8420, 5180, 12340, 9240, 4730];
  store.readings[prev] = store.businesses.map((b, i) => ({ businessId: b.id, businessName: b.name, waterPrevious: waterBase[i] - 18, waterCurrent: waterBase[i], waterUsage: 18 + i * 4, electricPrevious: electricBase[i] - 410, electricCurrent: electricBase[i], electricUsage: 410 + i * 65 }));
  store.readings[month] = store.businesses.slice(0, 4).map((b, i) => ({ businessId: b.id, businessName: b.name, waterPrevious: waterBase[i], waterCurrent: waterBase[i] + [32, 18, 41, 27][i], waterUsage: [32, 18, 41, 27][i], electricPrevious: electricBase[i], electricCurrent: electricBase[i] + [860, 520, 1240, 680][i], electricUsage: [860, 520, 1240, 680][i] }));
  store.bills[month] = { month, waterUsage: 125, waterAmount: 287500, electricUsage: 3500, electricAmount: 682000, memo: '공용부 사용량 포함', updatedAt: '2026. 7. 10. 오후 3:20' };
  writeStore(store);
}

async function call(action, payload = {}) {
  if (!API_URL) return demo(action, payload);
  let response;
  try { response = await fetch(API_URL, { method: 'POST', body: JSON.stringify({ action, ...payload }) }); }
  catch { throw new Error('서버에 연결할 수 없습니다. 네트워크 상태를 확인하세요.'); }
  if (!response.ok) throw new Error(`서버 오류 (HTTP ${response.status})`);
  const result = await response.json();
  if (!result.ok) {
    if (result.code === 'admin_required') clearAdminSession();
    const error = new Error(result.message || '요청 처리에 실패했습니다.');
    error.code = result.code;
    throw error;
  }
  return result.data;
}

function getAdminToken() {
  try { return sessionStorage.getItem(ADMIN_TOKEN_KEY) || ''; } catch { return ''; }
}
function setAdminToken(token) {
  try { sessionStorage.setItem(ADMIN_TOKEN_KEY, token); } catch { /* ignore */ }
}
export function clearAdminSession() {
  try { sessionStorage.removeItem(ADMIN_TOKEN_KEY); } catch { /* ignore */ }
}
export function hasAdminSession() { return Boolean(getAdminToken()); }
function adminPayload(payload = {}) {
  const adminToken = getAdminToken();
  if (!adminToken) { const error = new Error('관리자 로그인이 필요합니다.'); error.code = 'admin_required'; throw error; }
  return { ...payload, adminToken };
}

function dashboard(store, month) {
  demoSeedMonth(store, month);
  const allBusinesses = store.businesses;
  const businesses = allBusinesses.filter((b) => b.active !== false);
  const activeIds = new Set(businesses.map((b) => normalizedId(b.id)));
  const prevRecords = store.readings[previousMonth(month)] || [];
  const previousReadings = Object.fromEntries(businesses.map((b) => {
    const previous = prevRecords.find((r) => normalizedId(r.businessId) === normalizedId(b.id));
    return [b.id, previous || { waterCurrent: 0, electricCurrent: 0 }];
  }));
  const readings = (store.readings[month] || []).filter((r) => activeIds.has(normalizedId(r.businessId))).map((r) => {
    const previous = previousReadings[normalizedId(r.businessId)] || { waterCurrent: 0, electricCurrent: 0 };
    const waterPrevious = Number(previous.waterCurrent || 0), waterCurrent = Number(r.waterCurrent || 0);
    const electricPrevious = Number(previous.electricCurrent || 0), electricCurrent = Number(r.electricCurrent || 0);
    return { ...r, businessId: normalizedId(r.businessId), waterPrevious, waterUsage: Math.max(0, waterCurrent - waterPrevious), electricPrevious, electricUsage: Math.max(0, electricCurrent - electricPrevious) };
  });
  const bill = store.bills[month] || {};
  const totals = readings.reduce((sum, r) => ({ waterUsage: sum.waterUsage + Number(r.waterUsage || 0), electricUsage: sum.electricUsage + Number(r.electricUsage || 0) }), { waterUsage: 0, electricUsage: 0 });
  const readingMap = Object.fromEntries(readings.map((r) => [normalizedId(r.businessId), r]));
  const missingCount = businesses.filter((b) => !readingMap[normalizedId(b.id)]).length;
  const waterBillAmount = Number(bill.waterAmount || 0), electricBillAmount = Number(bill.electricAmount || 0);
  const waterEnteredPool = enteredPool(waterBillAmount, bill.waterUsage, totals.waterUsage, missingCount);
  const electricEnteredPool = enteredPool(electricBillAmount, bill.electricUsage, totals.electricUsage, missingCount);
  const allocations = businesses.map((business) => {
    const reading = readingMap[normalizedId(business.id)];
    const isMissing = !reading;
    const waterAmount = isMissing ? (missingCount ? (waterBillAmount - waterEnteredPool) / missingCount : 0) : (totals.waterUsage ? waterEnteredPool * reading.waterUsage / totals.waterUsage : 0);
    const electricAmount = isMissing ? (missingCount ? (electricBillAmount - electricEnteredPool) / missingCount : 0) : (totals.electricUsage ? electricEnteredPool * reading.electricUsage / totals.electricUsage : 0);
    return { businessId: business.id, businessName: business.name, waterUsage: 0, electricUsage: 0, ...(reading || {}), businessId: business.id, businessName: business.name, isMissing, waterRatio: waterBillAmount ? waterAmount / waterBillAmount : 0, electricRatio: electricBillAmount ? electricAmount / electricBillAmount : 0, waterAmount, electricAmount, totalAmount: waterAmount + electricAmount };
  });
  return { month, businesses, allBusinesses, readings, previousReadings, bill, totals, allocations, missingCount };
}

async function demo(action, payload) {
  await new Promise((resolve) => setTimeout(resolve, 140));
  const store = readStore();
  if (action === 'loginAdmin') {
    if (payload.password !== 'admin') { const error = new Error('비밀번호가 올바르지 않습니다.'); error.code = 'invalid_password'; throw error; }
    return { token: 'demo-admin', expiresIn: 21600 };
  }
  if (action === 'logoutAdmin') return { loggedOut: true };
  if (['saveBill', 'saveBusiness', 'deleteBusiness'].includes(action) && payload.adminToken !== 'demo-admin') {
    const error = new Error('관리자 인증이 필요하거나 로그인 시간이 만료되었습니다.'); error.code = 'admin_required'; throw error;
  }
  if (action === 'getDashboard') return dashboard(store, payload.month);
  if (action === 'saveReading') {
    const info = dashboard(store, payload.month); const business = info.allBusinesses.find((b) => normalizedId(b.id) === normalizedId(payload.businessId));
    if (!business) throw new Error('업체를 찾을 수 없습니다.');
    const previous = info.previousReadings[business.id] || {};
    const record = { businessId: business.id, businessName: business.name, waterPrevious: Number(previous.waterCurrent || 0), waterCurrent: Number(payload.waterCurrent), waterUsage: Number(payload.waterCurrent) - Number(previous.waterCurrent || 0), electricPrevious: Number(previous.electricCurrent || 0), electricCurrent: Number(payload.electricCurrent), electricUsage: Number(payload.electricCurrent) - Number(previous.electricCurrent || 0), updatedAt: new Date().toISOString() };
    store.readings[payload.month] = [...(store.readings[payload.month] || []).filter((r) => normalizedId(r.businessId) !== normalizedId(business.id)), record];
    writeStore(store);
    return { reading: record, dashboard: dashboard(store, payload.month) };
  }
  if (action === 'saveReadingsBulk') {
    const monthRows = [...(store.readings[payload.month] || [])];
    for (const item of payload.readings || []) {
      const info = dashboard(store, payload.month);
      const business = info.allBusinesses.find((b) => normalizedId(b.id) === normalizedId(item.businessId));
      if (!business) continue;
      const previous = info.previousReadings[business.id] || {};
      const record = { businessId: business.id, businessName: business.name, waterPrevious: Number(previous.waterCurrent || 0), waterCurrent: Number(item.waterCurrent), waterUsage: Number(item.waterCurrent) - Number(previous.waterCurrent || 0), electricPrevious: Number(previous.electricCurrent || 0), electricCurrent: Number(item.electricCurrent), electricUsage: Number(item.electricCurrent) - Number(previous.electricCurrent || 0), updatedAt: new Date().toISOString() };
      const index = monthRows.findIndex((row) => normalizedId(row.businessId) === normalizedId(business.id));
      if (index >= 0) monthRows[index] = record; else monthRows.push(record);
    }
    store.readings[payload.month] = monthRows; writeStore(store); return { count: (payload.readings || []).length, dashboard: dashboard(store, payload.month) };
  }
  if (action === 'saveBill') { store.bills[payload.month] = { ...payload, updatedAt: new Date().toLocaleString('ko-KR') }; writeStore(store); return { bill: store.bills[payload.month], dashboard: dashboard(store, payload.month) }; }
  if (action === 'saveBusiness') {
    const record = { id: normalizedId(payload.id), name: String(payload.name || '').trim(), active: payload.active !== false };
    const index = store.businesses.findIndex((b) => normalizedId(b.id) === record.id);
    if (index >= 0) store.businesses[index] = record; else store.businesses.push(record);
    writeStore(store);
    return { business: record, dashboard: payload.month ? dashboard(store, payload.month) : undefined };
  }
  if (action === 'deleteBusiness') { const item = store.businesses.find((b) => normalizedId(b.id) === normalizedId(payload.id)); if (item) item.active = false; writeStore(store); return { id: payload.id, dashboard: payload.month ? dashboard(store, payload.month) : undefined }; }
  throw new Error('지원하지 않는 요청입니다.');
}

export const getDashboard = (month) => call('getDashboard', { month });
export const saveReading = (payload) => call('saveReading', payload);
export const saveReadingsBulk = (payload) => call('saveReadingsBulk', payload);
export async function loginAdmin(password) {
  const result = await call('loginAdmin', { password });
  setAdminToken(result.token);
  return result;
}
export async function logoutAdmin() {
  const adminToken = getAdminToken();
  try { if (adminToken) await call('logoutAdmin', { adminToken }); } finally { clearAdminSession(); }
}
export const saveBill = (payload) => call('saveBill', adminPayload(payload));
export const saveBusiness = (payload) => call('saveBusiness', adminPayload(payload));
export const deleteBusiness = (id, month) => call('deleteBusiness', adminPayload({ id, month }));
