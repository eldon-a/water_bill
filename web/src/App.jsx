import { useEffect, useState } from 'react';
import {
  clearAdminSession,
  deleteBusiness,
  getDashboard,
  hasAdminSession,
  loginAdmin,
  logoutAdmin,
  saveBill,
  saveBusiness,
  saveReading,
  saveReadingsBulk,
} from './api.js';

const todayMonth = () => new Date().toISOString().slice(0, 7);
const number = (value) => Number(value || 0);
const fmt = (value, digits = 0) => new Intl.NumberFormat('ko-KR', {
  maximumFractionDigits: digits,
}).format(number(value));
const won = (value) => `${fmt(Math.round(number(value)))}원`;
const normalizeId = (value) => String(value ?? '').trim().toUpperCase();
const sameId = (left, right) => normalizeId(left) === normalizeId(right);
const previousMonth = (month) => {
  const [year, value] = month.split('-').map(Number);
  return new Date(year, value - 2, 15).toISOString().slice(0, 7);
};
const currencyText = (value) => {
  const digits = String(value ?? '').replace(/[^0-9]/g, '');
  return digits ? new Intl.NumberFormat('ko-KR').format(Number(digits)) : '';
};

const Icons = {
  water: <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 3.2S6.5 9.4 6.5 14a5.5 5.5 0 0 0 11 0C17.5 9.4 12 3.2 12 3.2Z"/><path d="M9.2 15.2c.4 1.3 1.4 2.1 2.8 2.3"/></svg>,
  bolt: <svg viewBox="0 0 24 24" aria-hidden="true"><path d="m13.2 2-7 11h5.6L10.8 22l7-12h-5.6l1-8Z"/></svg>,
  building: <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 21V5l8-3v19M4 9h8M4 13h8M4 17h8M12 8h8v13M16 12h.01M16 16h.01M8 9h.01M8 13h.01M8 17h.01M2 21h20"/></svg>,
  chart: <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 19V9M10 19V5M16 19v-7M22 19H2"/></svg>,
  edit: <svg viewBox="0 0 24 24" aria-hidden="true"><path d="m4 20 4.2-1 10.5-10.5a2.1 2.1 0 0 0-3-3L5.2 16 4 20ZM14.5 6.5l3 3"/></svg>,
  trash: <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 7h16M9 3h6l1 4H8l1-4ZM7 7l1 14h8l1-14M10 11v6M14 11v6"/></svg>,
  check: <svg viewBox="0 0 24 24" aria-hidden="true"><path d="m5 12 4 4L19 6"/></svg>,
  arrow: <svg viewBox="0 0 24 24" aria-hidden="true"><path d="m9 18 6-6-6-6"/></svg>,
};

function Toast({ toast }) {
  if (!toast) return null;
  return <div className={`toast ${toast.type || 'success'}`}>{toast.message}</div>;
}

function Empty({ children }) {
  return <div className="empty-state"><span>—</span>{children}</div>;
}

function AppHeader({ page, setPage }) {
  return (
    <header className="topbar">
      <button className="brand" onClick={() => setPage('dashboard')} aria-label="대시보드로 이동">
        <span className="brand-mark">W</span>
        <span><strong>WATER<span>&amp;</span>WATT</strong><small>UTILITY MANAGEMENT</small></span>
      </button>
      <nav aria-label="주요 메뉴">
        <button className={page === 'dashboard' ? 'active' : ''} onClick={() => setPage('dashboard')}>{Icons.chart} 대시보드</button>
        <button className={page === 'reading' ? 'active' : ''} onClick={() => setPage('reading')}>{Icons.edit} 검침 입력</button>
        <button className={page === 'admin' ? 'active' : ''} onClick={() => setPage('admin')}>{Icons.building} 관리</button>
      </nav>
    </header>
  );
}

function Dashboard({ data, month, setMonth, onRefresh }) {
  const bill = data.bill || {};
  const rows = data.allocations || [];
  const entered = new Set((data.readings || []).map((item) => normalizeId(item.businessId))).size;
  const total = data.businesses?.length || 0;
  const waterGap = number(bill.waterUsage) - number(data.totals?.waterUsage);
  const electricGap = number(bill.electricUsage) - number(data.totals?.electricUsage);

  return (
    <main>
      <section className="page-heading">
        <div><p className="eyebrow">MONTHLY OVERVIEW</p><h1>사용량 배분 대시보드</h1><p>{month.replace('-', '년 ')}월 고지서와 입주 업체별 사용 현황입니다.</p></div>
        <label className="month-picker"><span>조회 월</span><input type="month" value={month} onChange={(e) => setMonth(e.target.value)} /></label>
      </section>

      <section className="kpi-grid">
        <article className="kpi water"><span className="kpi-icon">{Icons.water}</span><div><p>수도 고지 금액</p><strong>{bill.waterAmount ? won(bill.waterAmount) : '미입력'}</strong><small>고지 사용량 {fmt(bill.waterUsage, 2)} m³</small></div></article>
        <article className="kpi electric"><span className="kpi-icon">{Icons.bolt}</span><div><p>전기 고지 금액</p><strong>{bill.electricAmount ? won(bill.electricAmount) : '미입력'}</strong><small>고지 사용량 {fmt(bill.electricUsage, 2)} kWh</small></div></article>
        <article className="kpi"><span className="kpi-icon neutral">{Icons.building}</span><div><p>검침 입력 현황</p><strong>{entered} <em>/ {total}개 업체</em></strong><small>{total ? Math.round(entered / total * 100) : 0}% 입력 완료</small></div></article>
        <article className="kpi"><span className="kpi-icon neutral">{Icons.chart}</span><div><p>총 배분 금액</p><strong>{won(number(bill.waterAmount) + number(bill.electricAmount))}</strong><small>수도 + 전기 합계</small></div></article>
      </section>

      <section className="summary-grid">
        <article className="card reconciliation">
          <div className="card-title"><div><p className="eyebrow">RECONCILIATION</p><h2>고지서 대조</h2></div><span className={waterGap === 0 && electricGap === 0 ? 'status good' : 'status warn'}>{waterGap === 0 && electricGap === 0 ? '일치' : '차이 있음'}</span></div>
          <div className="recon-row"><span className="utility-dot water-dot"/><div><b>수도</b><small>업체 합계 {fmt(data.totals?.waterUsage, 2)} m³</small></div><div className="recon-values"><b>{fmt(bill.waterUsage, 2)} m³</b><small className={waterGap === 0 ? 'ok' : 'diff'}>차이 {waterGap > 0 ? '+' : ''}{fmt(waterGap, 2)} m³</small></div></div>
          <div className="bar"><i style={{ width: `${Math.min(100, bill.waterUsage ? number(data.totals?.waterUsage) / number(bill.waterUsage) * 100 : 0)}%` }}/></div>
          <div className="recon-row"><span className="utility-dot electric-dot"/><div><b>전기</b><small>업체 합계 {fmt(data.totals?.electricUsage, 2)} kWh</small></div><div className="recon-values"><b>{fmt(bill.electricUsage, 2)} kWh</b><small className={electricGap === 0 ? 'ok' : 'diff'}>차이 {electricGap > 0 ? '+' : ''}{fmt(electricGap, 2)} kWh</small></div></div>
          <div className="bar electric-bar"><i style={{ width: `${Math.min(100, bill.electricUsage ? number(data.totals?.electricUsage) / number(bill.electricUsage) * 100 : 0)}%` }}/></div>
        </article>
        <article className="card action-card">
          <p className="eyebrow">QUICK ACTION</p><h2>이번 달 검침을 입력하세요</h2><p>아직 입력하지 않은 업체가 <b>{Math.max(0, total - entered)}곳</b> 있습니다. 계량기 수치를 확인하고 입력을 완료해 주세요.</p>
          <button className="primary" onClick={() => onRefresh('reading')}>검침 입력하기 {Icons.arrow}</button>
        </article>
      </section>

      <section className="card table-card">
        <div className="card-title"><div><p className="eyebrow">ALLOCATION DETAILS</p><h2>업체별 사용량 및 배분</h2></div><span className="subtle">미입력분은 남은 금액을 업체별로 균등 배분합니다</span></div>
        <div className="table-wrap"><table><thead><tr><th>업체</th><th>수도 사용량</th><th>수도 비율</th><th>수도 배분액</th><th>전기 사용량</th><th>전기 비율</th><th>전기 배분액</th><th>청구 합계</th></tr></thead>
          <tbody>{rows.length ? rows.map((row) => <tr key={row.businessId} className={row.isMissing ? 'missing-row' : ''}><td><strong>{row.businessName}</strong><small>{row.isMissing ? `미입력 · ${row.businessId}` : row.businessId}</small></td><td>{row.isMissing ? '—' : `${fmt(row.waterUsage, 2)} m³`}</td><td><span className={`ratio ${row.isMissing ? 'missing-ratio' : ''}`}>{fmt(row.waterRatio * 100, 1)}%</span></td><td>{won(row.waterAmount)}</td><td>{row.isMissing ? '—' : `${fmt(row.electricUsage, 2)} kWh`}</td><td><span className={`ratio electric-ratio ${row.isMissing ? 'missing-ratio' : ''}`}>{fmt(row.electricRatio * 100, 1)}%</span></td><td>{won(row.electricAmount)}</td><td><strong>{won(row.totalAmount)}</strong></td></tr>) : <tr><td colSpan="8"><Empty>등록된 업체가 없습니다.</Empty></td></tr>}</tbody>
          {rows.length > 0 && <tfoot><tr><td>합계</td><td>{fmt(data.totals?.waterUsage, 2)} m³</td><td>100%</td><td>{won(bill.waterAmount)}</td><td>{fmt(data.totals?.electricUsage, 2)} kWh</td><td>100%</td><td>{won(bill.electricAmount)}</td><td>{won(number(bill.waterAmount) + number(bill.electricAmount))}</td></tr></tfoot>}
        </table></div>
      </section>
    </main>
  );
}

function ReadingInput({ data, month, setMonth, onSaved, notify }) {
  const [businessId, setBusinessId] = useState('');
  const [form, setForm] = useState({ waterCurrent: '', electricCurrent: '' });
  const [saving, setSaving] = useState(false);
  const [bulkOpen, setBulkOpen] = useState(false);
  const business = data.businesses.find((item) => sameId(item.id, businessId));
  const existing = data.readings.find((item) => sameId(item.businessId, businessId));
  const previous = Object.entries(data.previousReadings || {}).find(([id]) => sameId(id, businessId))?.[1] || { waterCurrent: 0, electricCurrent: 0 };
  const enteredIds = new Set(data.readings.map((item) => normalizeId(item.businessId)));

  useEffect(() => {
    setForm({ waterCurrent: existing?.waterCurrent ?? '', electricCurrent: existing?.electricCurrent ?? '' });
  }, [businessId, existing?.waterCurrent, existing?.electricCurrent]);

  const usage = {
    water: form.waterCurrent === '' ? 0 : number(form.waterCurrent) - number(previous.waterCurrent),
    electric: form.electricCurrent === '' ? 0 : number(form.electricCurrent) - number(previous.electricCurrent),
  };
  const invalid = !businessId || form.waterCurrent === '' || form.electricCurrent === '' || usage.water < 0 || usage.electric < 0;

  const submit = async () => {
    if (invalid) return;
    setSaving(true);
    try {
      const result = await saveReading({ month, businessId, waterCurrent: number(form.waterCurrent), electricCurrent: number(form.electricCurrent) });
      notify(existing ? '검침 기록을 수정했습니다.' : '검침 기록을 저장했습니다.');
      await onSaved(result);
    } catch (error) { notify(error.message, 'error'); } finally { setSaving(false); }
  };

  return <main className="narrow-page">
    <section className="page-heading"><div><p className="eyebrow">METER READING</p><h1>월별 검침 입력</h1><p>업체를 선택하고 계량기에 표시된 현재 수치를 입력하세요.</p></div><div className="heading-actions"><button className="secondary bulk-open" onClick={() => setBulkOpen(true)}>전월 기록 일괄 등록</button><label className="month-picker"><span>검침 월</span><input type="month" value={month} onChange={(e) => setMonth(e.target.value)} /></label></div></section>
    <section className="card form-card">
      <div className="step-label"><span>1</span><div><b>업체 선택</b><small>검침을 입력할 업체를 선택해 주세요.</small></div></div>
      <label className="field"><span>입주 업체</span><select value={businessId} onChange={(e) => setBusinessId(e.target.value)}><option value="">업체를 선택하세요</option>{data.businesses.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}</select></label>
      {business && <>
        <div className="divider"/>
        <div className="step-label"><span>2</span><div><b>계량기 수치 입력</b><small>전월 수치는 최근 검침 기록에서 자동으로 불러옵니다.</small></div></div>
        <div className="meter-grid">
          <MeterBox type="water" title="수도 계량기" unit="m³" icon={Icons.water} previous={previous.waterCurrent} current={form.waterCurrent} usage={usage.water} onChange={(value) => setForm({ ...form, waterCurrent: value })}/>
          <MeterBox type="electric" title="전기 계량기" unit="kWh" icon={Icons.bolt} previous={previous.electricCurrent} current={form.electricCurrent} usage={usage.electric} onChange={(value) => setForm({ ...form, electricCurrent: value })}/>
        </div>
        {(usage.water < 0 || usage.electric < 0) && <p className="validation">현재 수치는 전월 수치보다 작을 수 없습니다.</p>}
        <div className="confirm-summary"><div><span>{Icons.check}</span><p><b>{business.name}</b> · {month.replace('-', '년 ')}월</p></div><strong>수도 {fmt(usage.water, 2)} m³ <i/> 전기 {fmt(usage.electric, 2)} kWh</strong></div>
        <button className="primary submit" disabled={invalid || saving} onClick={submit}>{saving ? '저장 중…' : existing ? '검침 기록 수정' : '검침 기록 확인 및 저장'} {Icons.arrow}</button>
      </>}
    </section>
    <section className="card recent-card"><div className="card-title"><h2>이번 달 입력 현황</h2><span className="subtle">{enteredIds.size} / {data.businesses.length} 완료</span></div><div className="reading-list">{data.businesses.map((item) => { const record = data.readings.find((r) => sameId(r.businessId, item.id)); return <button key={item.id} onClick={() => setBusinessId(item.id)}><span className={record ? 'done' : ''}>{record ? Icons.check : '—'}</span><div><b>{item.name}</b><small>{item.id}</small></div><em>{record ? `수도 ${fmt(record.waterUsage, 2)} · 전기 ${fmt(record.electricUsage, 2)}` : '미입력'}</em></button>; })}</div></section>
    {bulkOpen && <BulkReadingModal businesses={data.businesses} previousReadings={data.previousReadings} targetMonth={previousMonth(month)} onClose={() => setBulkOpen(false)} notify={notify} onSaved={async (result) => { setBulkOpen(false); await onSaved(result); }}/>} 
  </main>;
}

function BulkReadingModal({ businesses, previousReadings, targetMonth, onClose, onSaved, notify }) {
  const [rows, setRows] = useState(() => businesses.map((business) => {
    const record = Object.entries(previousReadings || {}).find(([id]) => sameId(id, business.id))?.[1];
    return { businessId: business.id, businessName: business.name, waterCurrent: record?.waterCurrent ?? '', electricCurrent: record?.electricCurrent ?? '' };
  }));
  const [saving, setSaving] = useState(false);
  const update = (index, key, value) => setRows(rows.map((row, rowIndex) => rowIndex === index ? { ...row, [key]: value } : row));
  const validRows = rows.filter((row) => row.waterCurrent !== '' && row.electricCurrent !== '');
  const submit = async () => {
    if (!validRows.length) return;
    setSaving(true);
    try {
      const result = await saveReadingsBulk({ month: targetMonth, readings: validRows.map((row) => ({ businessId: row.businessId, waterCurrent: number(row.waterCurrent), electricCurrent: number(row.electricCurrent) })) });
      notify(`${targetMonth.replace('-', '년 ')}월 검침 기록 ${validRows.length}건을 저장했습니다.`);
      await onSaved(result);
    } catch (error) { notify(error.message, 'error'); } finally { setSaving(false); }
  };
  return <div className="modal-backdrop" onMouseDown={onClose}><div className="modal bulk-modal" onMouseDown={(event) => event.stopPropagation()}><div className="card-title"><div><p className="eyebrow">PREVIOUS MONTH READINGS</p><h2>전월 검침 기록 일괄 등록</h2></div><span className="status good">{targetMonth.replace('-', '년 ')}월</span></div><p className="helper">각 업체의 전월 말 계량기 수치를 입력하세요. 값이 비어 있는 업체는 저장에서 제외됩니다.</p><div className="bulk-table"><div className="bulk-head"><span>업체명</span><span>수도 계량값 (m³)</span><span>전기 계량값 (kWh)</span></div>{rows.map((row, index) => <div className="bulk-row" key={row.businessId}><div><b>{row.businessName}</b><small>{row.businessId}</small></div><input type="number" min="0" step="0.01" value={row.waterCurrent} onChange={(event) => update(index, 'waterCurrent', event.target.value)} placeholder="0"/><input type="number" min="0" step="0.01" value={row.electricCurrent} onChange={(event) => update(index, 'electricCurrent', event.target.value)} placeholder="0"/></div>)}</div><div className="modal-actions bulk-actions"><small>{validRows.length} / {businesses.length}건 저장 예정</small><button className="secondary" onClick={onClose}>취소</button><button className="primary" disabled={!validRows.length || saving} onClick={submit}>{saving ? '저장 중…' : '일괄 저장'}</button></div></div></div>;
}

function MeterBox({ type, title, unit, icon, previous, current, usage, onChange }) {
  return <article className={`meter-box ${type}`}><div className="meter-title"><span>{icon}</span><div><b>{title}</b><small>단위: {unit}</small></div></div><div className="meter-fields"><label><span>전월 수치</span><div className="number-input readonly"><input value={fmt(previous, 2)} readOnly/><i>{unit}</i></div></label><span className="meter-arrow">→</span><label><span>현재 수치</span><div className="number-input"><input type="number" min={previous} step="0.01" value={current} onChange={(e) => onChange(e.target.value)} placeholder="0"/><i>{unit}</i></div></label></div><div className="usage-result"><span>이번 달 사용량</span><strong>{fmt(usage, 2)} <small>{unit}</small></strong></div></article>;
}

function Admin({ data, month, setMonth, onSaved, notify, onLogout, onAuthExpired }) {
  const [tab, setTab] = useState('bill');
  const [editing, setEditing] = useState(null);
  const bill = data.bill || {};
  const [billForm, setBillForm] = useState({ waterUsage: '', waterAmount: '', electricUsage: '', electricAmount: '', memo: '' });
  useEffect(() => setBillForm({ waterUsage: bill.waterUsage ?? '', waterAmount: bill.waterAmount ?? '', electricUsage: bill.electricUsage ?? '', electricAmount: bill.electricAmount ?? '', memo: bill.memo ?? '' }), [month, bill.updatedAt]);

  const saveBillForm = async () => {
    try { const result = await saveBill({ month, ...billForm }); notify('고지서 정보를 저장했습니다.'); await onSaved(result); } catch (error) { if (error.code === 'admin_required') onAuthExpired(); notify(error.message, 'error'); }
  };
  const saveCompany = async (form) => {
    try { const result = await saveBusiness({ ...form, month }); setEditing(null); notify('업체 정보를 저장했습니다.'); await onSaved(result); } catch (error) { if (error.code === 'admin_required') onAuthExpired(); notify(error.message, 'error'); }
  };
  const remove = async (business) => {
    if (!window.confirm(`${business.name} 업체를 삭제하시겠습니까? 기존 검침 이력은 보존됩니다.`)) return;
    try { const result = await deleteBusiness(business.id, month); notify('업체를 삭제했습니다.'); await onSaved(result); } catch (error) { if (error.code === 'admin_required') onAuthExpired(); notify(error.message, 'error'); }
  };

  return <main>
    <section className="page-heading"><div><p className="eyebrow">ADMINISTRATION</p><h1>운영 관리</h1><p>월별 고지서와 입주 업체 정보를 관리합니다.</p></div><button className="secondary admin-logout" onClick={onLogout}>관리자 로그아웃</button></section>
    <div className="admin-tabs"><button className={tab === 'bill' ? 'active' : ''} onClick={() => setTab('bill')}>{Icons.chart} 고지서 관리</button><button className={tab === 'business' ? 'active' : ''} onClick={() => setTab('business')}>{Icons.building} 업체 관리</button></div>
    {tab === 'bill' ? <section className="card admin-card"><div className="card-title"><div><p className="eyebrow">MONTHLY BILL</p><h2>전체 고지서 입력</h2></div><label className="month-picker compact"><span>대상 월</span><input type="month" value={month} onChange={(e) => setMonth(e.target.value)}/></label></div><p className="helper">관리 업체에서 납부한 전체 수도·전기 고지서의 사용량과 금액을 입력하세요.</p><div className="bill-grid"><BillFields type="water" title="수도 고지서" icon={Icons.water} usageUnit="m³" form={billForm} setForm={setBillForm}/><BillFields type="electric" title="전기 고지서" icon={Icons.bolt} usageUnit="kWh" form={billForm} setForm={setBillForm}/></div><label className="field"><span>관리 메모 <em>선택</em></span><textarea value={billForm.memo} onChange={(e) => setBillForm({ ...billForm, memo: e.target.value })} placeholder="고지서 특이사항을 입력하세요"/></label><div className="form-actions"><small>{bill.updatedAt ? `마지막 수정 ${bill.updatedAt}` : '아직 저장된 고지서가 없습니다.'}</small><button className="primary" onClick={saveBillForm}>고지서 저장 {Icons.arrow}</button></div></section>
      : <section className="card admin-card"><div className="card-title"><div><p className="eyebrow">TENANT DATABASE</p><h2>입주 업체 목록</h2></div><button className="primary small" onClick={() => setEditing({ id: '', name: '' })}>+ 업체 추가</button></div><div className="business-table"><div className="business-head"><span>업체 ID</span><span>업체명</span><span>상태</span><span>관리</span></div>{data.allBusinesses.map((item) => <div className="business-row" key={item.id}><b>{item.id}</b><strong>{item.name}</strong><span className={`status ${item.active === false ? 'inactive' : 'good'}`}>{item.active === false ? '비활성' : '운영 중'}</span><div><button className="icon-button" onClick={() => setEditing(item)} aria-label="수정">{Icons.edit}</button><button className="icon-button danger" onClick={() => remove(item)} aria-label="삭제">{Icons.trash}</button></div></div>)}</div>{editing && <BusinessModal business={editing} onClose={() => setEditing(null)} onSave={saveCompany}/>}</section>}
  </main>;
}

function BillFields({ type, title, icon, usageUnit, form, setForm }) {
  const usageKey = `${type}Usage`, amountKey = `${type}Amount`;
  return <article className={`bill-box ${type}`}><div className="meter-title"><span>{icon}</span><b>{title}</b></div><label className="field"><span>고지 사용량</span><div className="number-input"><input type="number" min="0" step="0.01" value={form[usageKey]} onChange={(e) => setForm({ ...form, [usageKey]: e.target.value })} placeholder="0"/><i>{usageUnit}</i></div></label><label className="field"><span>청구 금액</span><div className="number-input"><input className="currency-input" type="text" inputMode="numeric" value={currencyText(form[amountKey])} onChange={(e) => setForm({ ...form, [amountKey]: e.target.value.replace(/[^0-9]/g, '') })} placeholder="0"/><i>원</i></div></label></article>;
}

function BusinessModal({ business, onClose, onSave }) {
  const isNew = !business.id;
  const [form, setForm] = useState({ id: business.id || '', name: business.name || '', active: business.active !== false });
  return <div className="modal-backdrop" onMouseDown={onClose}><div className="modal" onMouseDown={(e) => e.stopPropagation()}><p className="eyebrow">TENANT</p><h2>{isNew ? '업체 추가' : '업체 정보 수정'}</h2><label className="field"><span>업체 ID</span><input value={form.id} disabled={!isNew} onChange={(e) => setForm({ ...form, id: e.target.value.toUpperCase() })} placeholder="예: SHOP-006"/></label><label className="field"><span>업체명</span><input value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} placeholder="업체명을 입력하세요"/></label><label className="toggle"><input type="checkbox" checked={form.active} onChange={(e) => setForm({ ...form, active: e.target.checked })}/><i/><span>운영 중인 업체</span></label><div className="modal-actions"><button className="secondary" onClick={onClose}>취소</button><button className="primary" disabled={!form.id.trim() || !form.name.trim()} onClick={() => onSave(form)}>저장</button></div></div></div>;
}

function AdminLoginModal({ onClose, onSuccess }) {
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  const submit = async (event) => {
    event.preventDefault();
    if (!password || loading) return;
    setLoading(true); setError('');
    try { await loginAdmin(password); onSuccess(); }
    catch (loginError) { setError(loginError.message); }
    finally { setLoading(false); }
  };
  return <div className="modal-backdrop" onMouseDown={onClose}><form className="modal login-modal" onMouseDown={(event) => event.stopPropagation()} onSubmit={submit}><span className="login-icon">{Icons.building}</span><p className="eyebrow">ADMIN ACCESS</p><h2>관리자 인증</h2><p className="helper">관리 기능을 사용하려면 비밀번호를 입력하세요.</p><label className="field"><span>관리자 비밀번호</span><input type="password" autoFocus autoComplete="current-password" value={password} onChange={(event) => setPassword(event.target.value)} placeholder="비밀번호 입력"/></label>{error && <p className="login-error">{error}</p>}<div className="modal-actions"><button type="button" className="secondary" onClick={onClose}>취소</button><button type="submit" className="primary" disabled={!password || loading}>{loading ? '확인 중…' : '관리 화면 열기'}</button></div>{!import.meta.env.VITE_API_URL && <small className="demo-password">데모 모드 비밀번호: admin</small>}</form></div>;
}

export default function App() {
  const [page, setPage] = useState('dashboard');
  const [month, setMonth] = useState(todayMonth());
  const [data, setData] = useState({ businesses: [], allBusinesses: [], readings: [], previousReadings: {}, allocations: [], totals: {} });
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [toast, setToast] = useState(null);
  const [adminUnlocked, setAdminUnlocked] = useState(() => hasAdminSession());
  const [loginOpen, setLoginOpen] = useState(false);

  const notify = (message, type = 'success') => { setToast({ message, type }); window.setTimeout(() => setToast(null), 2800); };
  const load = async () => { setLoading(true); try { setData(await getDashboard(month)); setError(''); } catch (e) { setError(e.message); } finally { setLoading(false); } };
  const refreshAfterSave = async (result) => {
    if (result?.dashboard) { setData(result.dashboard); setError(''); return; }
    await load();
  };
  useEffect(() => { load(); }, [month]);
  const go = (nextPage) => {
    if (nextPage === 'admin' && !adminUnlocked) { setLoginOpen(true); return; }
    setPage(nextPage); window.scrollTo({ top: 0, behavior: 'smooth' });
  };
  const lockAdmin = () => { clearAdminSession(); setAdminUnlocked(false); setPage('dashboard'); };
  const handleLogout = async () => { try { await logoutAdmin(); } catch { /* 로컬 세션은 항상 종료 */ } finally { lockAdmin(); notify('관리자 로그아웃되었습니다.'); } };
  let content;
  if (page === 'reading') content = <ReadingInput data={data} month={month} setMonth={setMonth} onSaved={refreshAfterSave} notify={notify}/>;
  else if (page === 'admin' && adminUnlocked) content = <Admin data={data} month={month} setMonth={setMonth} onSaved={refreshAfterSave} notify={notify} onLogout={handleLogout} onAuthExpired={lockAdmin}/>;
  else content = <Dashboard data={data} month={month} setMonth={setMonth} onRefresh={(target) => go(target)}/>;

  return <div className="app-shell"><AppHeader page={page} setPage={go}/>{error && <div className="error-banner">{error} <button onClick={load}>다시 시도</button></div>}{loading ? <div className="loading"><span/><p>데이터를 불러오는 중입니다</p></div> : content}<footer><span className="brand-mark mini">W</span><p>WATER&amp;WATT <small>상가 유틸리티 배분 관리</small></p><em>Google Sheets 연동</em></footer>{loginOpen && <AdminLoginModal onClose={() => setLoginOpen(false)} onSuccess={() => { setAdminUnlocked(true); setLoginOpen(false); setPage('admin'); }}/>}<Toast toast={toast}/></div>;
}
