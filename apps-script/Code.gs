/**
 * WATER&WATT - 상가 수도·전기 검침 및 요금 배분 API
 * Google Spreadsheet에 바인딩한 Apps Script 프로젝트에서 사용합니다.
 */
const CONFIG = {
  BUSINESS_SHEET: '업체목록',
  READING_SHEET: '검침기록',
  BILL_SHEET: '고지서',
  TIMEZONE: 'Asia/Seoul',
  ADMIN_SESSION_SECONDS: 21600
};

const HEADERS = {
  business: ['업체ID', '업체명', '상태', '등록일시', '수정일시'],
  reading: ['기록ID', '대상월', '업체ID', '업체명', '수도전월', '수도당월', '수도사용량', '전기전월', '전기당월', '전기사용량', '입력일시'],
  bill: ['대상월', '수도고지사용량', '수도금액', '전기고지사용량', '전기금액', '메모', '수정일시']
};

function doGet() {
  return json_({ ok: true, data: { service: 'water-watt-api', status: 'ok', now: new Date().toISOString() } });
}

function doPost(e) {
  try {
    const body = JSON.parse((e && e.postData && e.postData.contents) || '{}');
    const actions = {
      loginAdmin: loginAdmin_, logoutAdmin: logoutAdmin_,
      getDashboard: getDashboard_, saveReading: saveReading_, saveReadingsBulk: saveReadingsBulk_, saveBill: saveBill_,
      saveBusiness: saveBusiness_, deleteBusiness: deleteBusiness_
    };
    if (!actions[body.action]) throw new Error('지원하지 않는 요청입니다: ' + body.action);
    if (['saveBill', 'saveBusiness', 'deleteBusiness'].indexOf(body.action) >= 0) requireAdmin_(body.adminToken);
    return json_({ ok: true, data: actions[body.action](body) });
  } catch (error) {
    return json_({ ok: false, code: error.code || 'request_failed', message: error.message });
  }
}

function json_(value) {
  return ContentService.createTextOutput(JSON.stringify(value)).setMimeType(ContentService.MimeType.JSON);
}

function setupSheets() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  ensureSheet_(ss, CONFIG.BUSINESS_SHEET, HEADERS.business, '#dcefe7');
  ensureSheet_(ss, CONFIG.READING_SHEET, HEADERS.reading, '#e4f1f8');
  ensureSheet_(ss, CONFIG.BILL_SHEET, HEADERS.bill, '#fff0d5');
  SpreadsheetApp.getUi().alert('WATER&WATT DB 시트 준비가 완료되었습니다.');
}

function setAdminPassword() {
  const html = HtmlService.createHtmlOutput(`
    <div style="font-family:Arial,sans-serif;padding:20px;color:#16231f">
      <h3 style="margin:0 0 8px">관리자 비밀번호 설정</h3>
      <p style="margin:0 0 16px;color:#718079;font-size:12px">관리 탭에서 사용할 비밀번호를 입력하세요. 8자 이상을 권장합니다.</p>
      <input id="password" type="password" autocomplete="new-password" autofocus
        style="box-sizing:border-box;width:100%;padding:11px;border:1px solid #ccd8d2;border-radius:7px" placeholder="비밀번호 입력">
      <p id="message" style="min-height:16px;margin:8px 0;color:#c94e4e;font-size:11px"></p>
      <div style="display:flex;justify-content:flex-end;gap:8px">
        <button onclick="google.script.host.close()" style="padding:9px 14px;border:1px solid #dfe7e2;border-radius:7px;background:#fff">취소</button>
        <button id="save" onclick="submitPassword()" style="padding:9px 14px;border:0;border-radius:7px;background:#123f34;color:#fff">설정</button>
      </div>
    </div>
    <script>
      function submitPassword() {
        var password = document.getElementById('password').value;
        var message = document.getElementById('message');
        if (password.length < 4) { message.textContent = '비밀번호는 최소 4자 이상이어야 합니다.'; return; }
        document.getElementById('save').disabled = true;
        message.style.color = '#718079'; message.textContent = '저장 중...';
        google.script.run
          .withSuccessHandler(function() { google.script.host.close(); })
          .withFailureHandler(function(error) { document.getElementById('save').disabled = false; message.style.color = '#c94e4e'; message.textContent = error.message; })
          .saveAdminPassword(password);
      }
      document.getElementById('password').addEventListener('keydown', function(event) { if (event.key === 'Enter') submitPassword(); });
    </script>`).setWidth(430).setHeight(285);
  SpreadsheetApp.getUi().showModalDialog(html, 'WATER&WATT');
}

function saveAdminPassword(password) {
  password = String(password || '');
  if (password.length < 4) throw new Error('비밀번호는 최소 4자 이상이어야 합니다.');
  PropertiesService.getScriptProperties().setProperty('ADMIN_PASSWORD_HASH', hash_(password));
  clearAdminSessions_();
  return { ok: true };
}

function loginAdmin_(payload) {
  const storedHash = PropertiesService.getScriptProperties().getProperty('ADMIN_PASSWORD_HASH');
  if (!storedHash) adminError_('관리자 비밀번호가 설정되지 않았습니다. 시트 메뉴에서 먼저 설정하세요.', 'admin_not_configured');
  if (hash_(String(payload.password || '')) !== storedHash) adminError_('비밀번호가 올바르지 않습니다.', 'invalid_password');
  const token = Utilities.getUuid().replace(/-/g, '') + Utilities.getUuid().replace(/-/g, '');
  CacheService.getScriptCache().put(adminSessionKey_(token), '1', CONFIG.ADMIN_SESSION_SECONDS);
  return { token: token, expiresIn: CONFIG.ADMIN_SESSION_SECONDS };
}

function logoutAdmin_(payload) {
  const token = clean_(payload.adminToken);
  if (token) CacheService.getScriptCache().remove(adminSessionKey_(token));
  return { loggedOut: true };
}

function requireAdmin_(token) {
  token = clean_(token);
  if (!token || CacheService.getScriptCache().get(adminSessionKey_(token)) !== '1') adminError_('관리자 인증이 필요하거나 로그인 시간이 만료되었습니다.', 'admin_required');
  CacheService.getScriptCache().put(adminSessionKey_(token), '1', CONFIG.ADMIN_SESSION_SECONDS);
}

function adminSessionKey_(token) {
  const version = PropertiesService.getScriptProperties().getProperty('ADMIN_SESSION_VERSION') || 'v1';
  return 'admin_session_' + hash_(version + '|' + token).slice(0, 40);
}
function hash_(value) {
  const bytes = Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, String(value) + '|' + ScriptApp.getScriptId(), Utilities.Charset.UTF_8);
  return bytes.map(function(value) { const normalized = value < 0 ? value + 256 : value; return ('0' + normalized.toString(16)).slice(-2); }).join('');
}
function adminError_(message, code) { const error = new Error(message); error.code = code; throw error; }
function clearAdminSessions_() {
  // CacheService는 키 목록 삭제를 지원하지 않으므로 비밀번호 변경 시 세션 버전을 바꾼다.
  PropertiesService.getScriptProperties().setProperty('ADMIN_SESSION_VERSION', Utilities.getUuid());
}

function onOpen() {
  SpreadsheetApp.getUi().createMenu('WATER&WATT')
    .addItem('DB 시트 초기 설정', 'setupSheets')
    .addItem('관리자 비밀번호 설정/변경', 'setAdminPassword')
    .addItem('웹 API 주소 보기', 'showWebAppUrl')
    .addToUi();
}

function showWebAppUrl() {
  SpreadsheetApp.getUi().alert('배포된 API 주소\n\n' + (ScriptApp.getService().getUrl() || '아직 웹 앱으로 배포되지 않았습니다.'));
}

function ensureSheet_(ss, name, headers, color, format) {
  let sheet = ss.getSheetByName(name);
  if (!sheet) sheet = ss.insertSheet(name);
  if (sheet.getLastRow() === 0) sheet.getRange(1, 1, 1, headers.length).setValues([headers]);
  if (format === false) return sheet;
  sheet.setFrozenRows(1);
  sheet.getRange(1, 1, 1, headers.length).setFontWeight('bold').setBackground(color);
  sheet.autoResizeColumns(1, headers.length);
  return sheet;
}

function sheets_() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  return {
    business: ensureSheet_(ss, CONFIG.BUSINESS_SHEET, HEADERS.business, '#dcefe7', false),
    reading: ensureSheet_(ss, CONFIG.READING_SHEET, HEADERS.reading, '#e4f1f8', false),
    bill: ensureSheet_(ss, CONFIG.BILL_SHEET, HEADERS.bill, '#fff0d5', false)
  };
}

function getDashboard_(payload) {
  const month = validMonth_(payload.month);
  const sheets = sheets_();
  const allBusinesses = readBusinesses_(sheets.business);
  const businesses = allBusinesses.filter(function(item) { return item.active; });
  const activeIds = {};
  businesses.forEach(function(item) { activeIds[normalizeId_(item.id)] = true; });
  const allReadings = readReadingRows_(sheets.reading);
  const storedReadings = allReadings.filter(function(item) { return item.month === month && activeIds[normalizeId_(item.businessId)]; });
  const previousReadings = previousReadingsByBusiness_(allReadings, businesses, month);
  // 전월 기록이 나중에 일괄 등록된 경우에도 기존 당월 행의 저장된 전월값을 사용하지 않고
  // 현재 DB의 실제 직전 기록을 기준으로 사용량을 다시 계산한다.
  const readings = storedReadings.map(function(item) {
    const previous = previousReadings[normalizeId_(item.businessId)] || { waterCurrent: 0, electricCurrent: 0 };
    return Object.assign({}, item, {
      waterPrevious: num_(previous.waterCurrent),
      waterUsage: Math.max(0, num_(item.waterCurrent) - num_(previous.waterCurrent)),
      electricPrevious: num_(previous.electricCurrent),
      electricUsage: Math.max(0, num_(item.electricCurrent) - num_(previous.electricCurrent))
    });
  });
  const bill = readBill_(sheets.bill, month);
  const totals = readings.reduce(function(sum, item) {
    sum.waterUsage += item.waterUsage;
    sum.electricUsage += item.electricUsage;
    return sum;
  }, { waterUsage: 0, electricUsage: 0 });
  const allocations = allocateBills_(businesses, readings, bill, totals);
  return { month: month, businesses: businesses, allBusinesses: allBusinesses, readings: readings, previousReadings: previousReadings, bill: bill, totals: totals, allocations: allocations, missingCount: businesses.length - readings.length };
}

function allocateBills_(businesses, readings, bill, totals) {
  const readingMap = {};
  readings.forEach(function(item) { readingMap[normalizeId_(item.businessId)] = item; });
  const missingCount = businesses.filter(function(item) { return !readingMap[normalizeId_(item.id)]; }).length;
  const waterBillAmount = num_(bill.waterAmount), electricBillAmount = num_(bill.electricAmount);
  const waterEnteredPool = enteredPool_(waterBillAmount, num_(bill.waterUsage), totals.waterUsage, missingCount);
  const electricEnteredPool = enteredPool_(electricBillAmount, num_(bill.electricUsage), totals.electricUsage, missingCount);
  const waterMissingShare = missingCount ? (waterBillAmount - waterEnteredPool) / missingCount : 0;
  const electricMissingShare = missingCount ? (electricBillAmount - electricEnteredPool) / missingCount : 0;
  return businesses.map(function(business) {
    const reading = readingMap[normalizeId_(business.id)];
    const isMissing = !reading;
    const waterAmount = isMissing ? waterMissingShare : (totals.waterUsage ? waterEnteredPool * reading.waterUsage / totals.waterUsage : 0);
    const electricAmount = isMissing ? electricMissingShare : (totals.electricUsage ? electricEnteredPool * reading.electricUsage / totals.electricUsage : 0);
    return Object.assign({ businessId: business.id, businessName: business.name, waterUsage: 0, electricUsage: 0 }, reading || {}, {
      businessId: business.id, businessName: business.name, isMissing: isMissing,
      waterRatio: waterBillAmount ? waterAmount / waterBillAmount : 0,
      electricRatio: electricBillAmount ? electricAmount / electricBillAmount : 0,
      waterAmount: waterAmount, electricAmount: electricAmount, totalAmount: waterAmount + electricAmount
    });
  });
}

function enteredPool_(billAmount, billUsage, enteredUsage, missingCount) {
  if (!missingCount) return billAmount;
  if (billUsage <= 0 || enteredUsage <= 0) return 0;
  return billAmount * Math.min(1, enteredUsage / billUsage);
}

function readBusinesses_(sheet) {
  if (sheet.getLastRow() < 2) return [];
  return sheet.getRange(2, 1, sheet.getLastRow() - 1, HEADERS.business.length).getValues().filter(function(row) { return String(row[0]).trim(); }).map(function(row) {
    return { id: normalizeId_(row[0]), name: String(row[1]).trim(), active: String(row[2] || '운영중') !== '비활성', createdAt: displayDate_(row[3]), updatedAt: displayDate_(row[4]) };
  });
}

function readReadings_(sheet, month) {
  if (sheet.getLastRow() < 2) return [];
  return sheet.getRange(2, 1, sheet.getLastRow() - 1, HEADERS.reading.length).getValues().filter(function(row) { return normalizeMonthCell_(row[1]) === month; }).map(readingFromRow_);
}

function readReadingRows_(sheet) {
  const lastRow = sheet.getLastRow();
  if (lastRow < 2) return [];
  return sheet.getRange(2, 1, lastRow - 1, HEADERS.reading.length).getValues()
    .filter(function(row) { return String(row[0]).trim(); })
    .map(readingFromRow_);
}

function readingFromRow_(row) {
  const waterPrevious = num_(row[4]), waterCurrent = num_(row[5]);
  const electricPrevious = num_(row[7]), electricCurrent = num_(row[8]);
  return { id: String(row[0]), month: normalizeMonthCell_(row[1]), businessId: normalizeId_(row[2]), businessName: String(row[3]).trim(), waterPrevious: waterPrevious, waterCurrent: waterCurrent, waterUsage: Math.max(0, waterCurrent - waterPrevious), electricPrevious: electricPrevious, electricCurrent: electricCurrent, electricUsage: Math.max(0, electricCurrent - electricPrevious), updatedAt: displayDate_(row[10]) };
}

function previousReadingsByBusiness_(readings, businesses, month) {
  const activeIds = {};
  businesses.forEach(function(business) { activeIds[normalizeId_(business.id)] = business.id; });
  const latestById = {};
  readings.forEach(function(item) {
    const businessId = normalizeId_(item.businessId);
    if (!activeIds[businessId] || !item.month || item.month >= month) return;
    if (!latestById[businessId] || item.month > latestById[businessId].month) latestById[businessId] = item;
  });
  const result = {};
  businesses.forEach(function(business) {
    result[business.id] = latestById[normalizeId_(business.id)] || { waterCurrent: 0, electricCurrent: 0 };
  });
  return result;
}

function previousReadingFromRows_(readings, businessId, month) {
  businessId = normalizeId_(businessId);
  let latest = null;
  readings.forEach(function(item) {
    if (normalizeId_(item.businessId) === businessId && item.month && item.month < month && (!latest || item.month > latest.month)) latest = item;
  });
  return latest;
}

function findPreviousReading_(sheet, businessId, month) {
  if (sheet.getLastRow() < 2) return null;
  const rows = sheet.getRange(2, 1, sheet.getLastRow() - 1, HEADERS.reading.length).getValues();
  let latest = null;
  rows.forEach(function(row) {
    const rowMonth = normalizeMonthCell_(row[1]);
    if (normalizeId_(row[2]) === normalizeId_(businessId) && rowMonth && rowMonth < month && (!latest || rowMonth > latest.month)) latest = readingFromRow_(row);
  });
  return latest;
}

function readBill_(sheet, month) {
  if (sheet.getLastRow() < 2) return {};
  const rows = sheet.getRange(2, 1, sheet.getLastRow() - 1, HEADERS.bill.length).getValues();
  for (let i = rows.length - 1; i >= 0; i--) if (normalizeMonthCell_(rows[i][0]) === month) return { month: month, waterUsage: num_(rows[i][1]), waterAmount: num_(rows[i][2]), electricUsage: num_(rows[i][3]), electricAmount: num_(rows[i][4]), memo: String(rows[i][5] || ''), updatedAt: displayDate_(rows[i][6]) };
  return {};
}

function saveReading_(payload) {
  return locked_(function() {
    const month = validMonth_(payload.month);
    const businessId = normalizeId_(payload.businessId);
    if (!businessId) throw new Error('업체를 선택하세요.');
    const sheets = sheets_();
    const business = readBusinesses_(sheets.business).filter(function(item) { return normalizeId_(item.id) === businessId && item.active; })[0];
    if (!business) throw new Error('운영 중인 업체를 찾을 수 없습니다.');
    const previous = previousReadingFromRows_(readReadingRows_(sheets.reading), businessId, month) || { waterCurrent: 0, electricCurrent: 0 };
    const waterCurrent = num_(payload.waterCurrent), electricCurrent = num_(payload.electricCurrent);
    if (waterCurrent < previous.waterCurrent || electricCurrent < previous.electricCurrent) throw new Error('현재 계량기 수치는 전월 수치보다 작을 수 없습니다.');
    const row = [month + '_' + businessId, month, businessId, business.name, previous.waterCurrent, waterCurrent, waterCurrent - previous.waterCurrent, previous.electricCurrent, electricCurrent, electricCurrent - previous.electricCurrent, new Date()];
    upsert_(sheets.reading, 1, row[0], row);
    return withDashboard_(month, { reading: readingFromRow_(row) });
  });
}

function saveReadingsBulk_(payload) {
  return locked_(function() {
    const month = validMonth_(payload.month);
    const readings = payload.readings;
    if (!Array.isArray(readings) || !readings.length) throw new Error('일괄 저장할 검침 기록이 없습니다.');
    const sheets = sheets_();
    const businessMap = {};
    readBusinesses_(sheets.business).filter(function(item) { return item.active; }).forEach(function(item) { businessMap[normalizeId_(item.id)] = item; });
    const allReadings = readReadingRows_(sheets.reading);
    const seen = {};
    const prepared = readings.map(function(item) {
      const businessId = normalizeId_(item.businessId);
      const business = businessMap[businessId];
      if (!business) throw new Error('운영 중인 업체를 찾을 수 없습니다: ' + businessId);
      if (seen[businessId]) throw new Error('중복된 업체가 있습니다: ' + business.name);
      seen[businessId] = true;
      const previous = previousReadingFromRows_(allReadings, businessId, month) || { waterCurrent: 0, electricCurrent: 0 };
      const waterCurrent = nonNegative_(item.waterCurrent, business.name + ' 수도 계량값');
      const electricCurrent = nonNegative_(item.electricCurrent, business.name + ' 전기 계량값');
      if (waterCurrent < previous.waterCurrent || electricCurrent < previous.electricCurrent) throw new Error(business.name + '의 계량값이 이전 기록보다 작습니다.');
      return [month + '_' + businessId, month, businessId, business.name, previous.waterCurrent, waterCurrent, waterCurrent - previous.waterCurrent, previous.electricCurrent, electricCurrent, electricCurrent - previous.electricCurrent, new Date()];
    });
    upsertRows_(sheets.reading, 1, prepared);
    return withDashboard_(month, { count: prepared.length, month: month });
  });
}

function saveBill_(payload) {
  return locked_(function() {
    const month = validMonth_(payload.month);
    const row = [month, nonNegative_(payload.waterUsage, '수도 사용량'), nonNegative_(payload.waterAmount, '수도 금액'), nonNegative_(payload.electricUsage, '전기 사용량'), nonNegative_(payload.electricAmount, '전기 금액'), clean_(payload.memo), new Date()];
    upsertMonth_(sheets_().bill, month, row);
    return withDashboard_(month, { bill: { month: month, waterUsage: row[1], waterAmount: row[2], electricUsage: row[3], electricAmount: row[4], memo: row[5], updatedAt: displayDate_(row[6]) } });
  });
}

function saveBusiness_(payload) {
  return locked_(function() {
    const month = payload.month ? validMonth_(payload.month) : '';
    const id = clean_(payload.id).toUpperCase(), name = clean_(payload.name);
    if (!id || !name) throw new Error('업체 ID와 업체명을 모두 입력하세요.');
    if (!/^[A-Z0-9_-]+$/.test(id)) throw new Error('업체 ID는 영문 대문자, 숫자, -, _만 사용할 수 있습니다.');
    const sheet = sheets_().business;
    const rows = sheet.getLastRow() < 2 ? [] : sheet.getRange(2, 1, sheet.getLastRow() - 1, HEADERS.business.length).getValues();
    let targetRow = -1, createdAt = new Date();
    rows.forEach(function(row, index) { if (normalizeId_(row[0]) === id) { targetRow = index + 2; createdAt = row[3] || createdAt; } });
    const record = [id, name, payload.active === false ? '비활성' : '운영중', createdAt, new Date()];
    if (targetRow > 0) sheet.getRange(targetRow, 1, 1, record.length).setValues([record]); else sheet.appendRow(record);
    const business = { id: id, name: name, active: payload.active !== false };
    return month ? withDashboard_(month, { business: business }) : business;
  });
}

function deleteBusiness_(payload) {
  return locked_(function() {
    const month = payload.month ? validMonth_(payload.month) : '';
    const id = normalizeId_(payload.id), sheet = sheets_().business;
    if (sheet.getLastRow() < 2) throw new Error('업체를 찾을 수 없습니다.');
    const rows = sheet.getRange(2, 1, sheet.getLastRow() - 1, HEADERS.business.length).getValues();
    for (let i = 0; i < rows.length; i++) if (normalizeId_(rows[i][0]) === id) {
      sheet.getRange(i + 2, 3).setValue('비활성');
      sheet.getRange(i + 2, 5).setValue(new Date());
      return month ? withDashboard_(month, { id: id }) : { id: id };
    }
    throw new Error('업체를 찾을 수 없습니다.');
  });
}

function withDashboard_(month, result) {
  SpreadsheetApp.flush();
  return Object.assign({}, result, { dashboard: getDashboard_({ month: month }) });
}

function upsert_(sheet, keyColumn, key, row) {
  const lastRow = sheet.getLastRow();
  if (lastRow >= 2) {
    const keys = sheet.getRange(2, keyColumn, lastRow - 1, 1).getDisplayValues();
    for (let i = 0; i < keys.length; i++) if (String(keys[i][0]) === String(key)) { sheet.getRange(i + 2, 1, 1, row.length).setValues([row]); return; }
  }
  sheet.appendRow(row);
}

function upsertRows_(sheet, keyColumn, rows) {
  if (!rows.length) return;
  const lastRow = sheet.getLastRow();
  const existing = {};
  if (lastRow >= 2) {
    const keys = sheet.getRange(2, keyColumn, lastRow - 1, 1).getDisplayValues();
    for (let i = 0; i < keys.length; i++) existing[String(keys[i][0])] = i + 2;
  }
  const inserts = [];
  rows.forEach(function(row) {
    const key = String(row[keyColumn - 1]);
    const targetRow = existing[key];
    if (targetRow) sheet.getRange(targetRow, 1, 1, row.length).setValues([row]);
    else inserts.push(row);
  });
  if (inserts.length) sheet.getRange(sheet.getLastRow() + 1, 1, inserts.length, inserts[0].length).setValues(inserts);
}

function upsertMonth_(sheet, month, row) {
  const lastRow = sheet.getLastRow();
  if (lastRow >= 2) {
    const values = sheet.getRange(2, 1, lastRow - 1, 1).getValues();
    for (let i = 0; i < values.length; i++) if (normalizeMonthCell_(values[i][0]) === month) { sheet.getRange(i + 2, 1, 1, row.length).setValues([row]); return; }
  }
  sheet.appendRow(row);
}

function locked_(callback) {
  const lock = LockService.getScriptLock();
  if (!lock.tryLock(15000)) throw new Error('다른 저장 요청을 처리 중입니다. 잠시 후 다시 시도하세요.');
  try { return callback(); } finally { lock.releaseLock(); }
}

function validMonth_(value) { const month = clean_(value); if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(month)) throw new Error('대상 월 형식이 올바르지 않습니다.'); return month; }
function normalizeId_(value) { return clean_(value).toUpperCase(); }
function normalizeMonthCell_(value) {
  if (value instanceof Date && !isNaN(value.getTime())) return Utilities.formatDate(value, CONFIG.TIMEZONE, 'yyyy-MM');
  const text = clean_(value);
  const match = text.match(/^(\d{4})[-./]\s*(\d{1,2})/);
  return match ? match[1] + '-' + ('0' + match[2]).slice(-2) : text;
}
function clean_(value) { return String(value == null ? '' : value).trim(); }
function num_(value) { const result = Number(value || 0); return isFinite(result) ? result : 0; }
function nonNegative_(value, label) { const result = Number(value); if (!isFinite(result) || result < 0) throw new Error(label + '은(는) 0 이상의 숫자로 입력하세요.'); return result; }
function displayDate_(value) { return value instanceof Date ? Utilities.formatDate(value, CONFIG.TIMEZONE, 'yyyy. M. d. HH:mm') : String(value || ''); }
