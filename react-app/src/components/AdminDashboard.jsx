import { useState, useEffect, useCallback, useMemo } from 'react';
import { useTranslation } from 'react-i18next';
import { Activity, AlertTriangle, Archive, CheckCircle2, ChevronRight, Clock3, CreditCard, KeyRound, Monitor, Pencil, RefreshCw, Route, ShieldCheck, ShieldOff, Trash2, UserRound, Users, WashingMachine, X } from 'lucide-react';
import { Link } from 'react-router-dom';
import { DragDropContext, Droppable, Draggable } from '@hello-pangea/dnd';
import { Switch } from '@holakirr/snow-ui';
import { supabase } from '../lib/supabaseClient';
import { toastError, toastSuccess } from '../lib/toast';
import { useAuth } from '../context/AuthContext';
import { createPasswordSetupLink } from '../lib/passwordSetupLink';
import { VEHICLES, vehicleEndColumn } from '../lib/vehicles';
import { archiveAdminUser, getAdminKioskDevices, getAdminUserModulePermissions, pruneUserSessions, renameAdminKioskDevice, revokeAdminKioskDevice, revokeUserSession, saveAdminUserModulePermissions, saveDriverCardSettings, saveLaundryTrolleyCount, updateAdminUserProfile } from '../lib/adminRpc';
import { getLogsPage } from '../lib/logsRpc';
import {
  getAdminEmployeesData,
  getAdminGroupEmployeeCount,
  getAdminGroups,
  getAdminRoles,
  getAdminSessionDetails,
  getAdminSessionOverview,
  getAdminUsersData,
  getDriverAppSettings,
  getDriverTripsData,
} from '../lib/readRpc';
import { currentLocale, monthNames, operationalYmd } from '../lib/dateUtils';
import { calendarTodayYmd } from '../lib/workTime';
import { withRetry } from '../lib/fetchRetry';
import { getLaundryWorkflow } from '../lib/laundryRpc';
import DataError from './DataError';
import BarcodeGenerator from './BarcodeGenerator';
import { APP_MODULES } from '../lib/modulePermissions';
const LABEL_STYLE = { fontSize: '11px', fontWeight: 600, color: 'rgba(60,60,67,0.5)', textTransform: 'uppercase', letterSpacing: '0.4px', marginBottom: '6px' };

const roleLabel = (t, role) => ({
  viewer: t('admin.roleViewer'),
  admin_viewer: t('admin.roleAdminViewer'),
  admin_viewer_driver: t('admin.roleAdminViewerDriver'),
  driver: t('admin.roleDriver'),
  tunnel: t('admin.roleTunnel'),
  packer: t('admin.rolePacker'),
  admin: t('admin.roleAdmin'),
}[role] || role);

const canAssignDriverSettings = (role) => ['admin', 'driver', 'admin_viewer_driver'].includes(role);
const SESSION_KEEP_ACTIVE = 10;
const ACCESS_LEVELS = [0, 1, 2];

const todayKey = () => operationalYmd();

const APPLE_THEME = {
  cardBg: 'var(--bg-card-solid, #FFFFFF)',
  border: 'rgba(0, 0, 0, 0.06)',
  borderHover: 'rgba(0, 0, 0, 0.12)',
  radiusCard: '18px',
  radiusItem: '12px',
  radiusPill: '999px',
  shadowCard: '0 1px 3px rgba(0, 0, 0, 0.02), 0 8px 24px rgba(0, 0, 0, 0.04)',
};

function AdminStatCard({ icon: Icon, label, value, detail, tone = 'neutral', urgent = false, urgentLabel = 'Pilne', to, onClick }) {
  const tones = {
    neutral: { bg: 'rgba(0,122,255,0.09)', color: '#007AFF' },
    good: { bg: 'rgba(52,199,89,0.12)', color: '#186A31' },
    warn: { bg: 'rgba(255,149,0,0.12)', color: '#B45309' },
    danger: { bg: 'rgba(255,59,48,0.12)', color: '#D70015' },
  };
  const conf = tones[tone] || tones.neutral;
  const isInteractive = Boolean(to || onClick);

  const inner = (
    <>
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '10px', marginBottom: '14px' }}>
        <div style={{ width: '38px', height: '38px', borderRadius: '11px', background: conf.bg, color: conf.color, display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0 }}>
          <Icon size={19} strokeWidth={2.2} />
        </div>
        <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
          {urgent && (
            <span style={{ fontSize: '10px', fontWeight: 800, letterSpacing: '0.04em', textTransform: 'uppercase', color: '#D70015', background: 'rgba(255,59,48,0.12)', border: '1px solid rgba(255,59,48,0.22)', borderRadius: '999px', padding: '2px 8px', fontVariantNumeric: 'tabular-nums' }}>
              {urgentLabel}
            </span>
          )}
          {isInteractive && !urgent && (
            <ChevronRight size={15} style={{ color: 'rgba(60,60,67,0.3)', opacity: 0.8 }} />
          )}
        </div>
      </div>
      <div>
        <div style={{ fontSize: '30px', lineHeight: 1.1, fontWeight: 700, color: 'var(--text-primary)', fontVariantNumeric: 'tabular-nums', letterSpacing: '-0.03em', marginBottom: '5px' }}>{value}</div>
        <div style={{ fontSize: '13px', fontWeight: 600, color: 'var(--text-secondary)', letterSpacing: '-0.01em', textWrap: 'balance' }}>{label}</div>
        {detail && <div style={{ fontSize: '12px', color: 'var(--text-tertiary)', marginTop: '3px', lineHeight: 1.35, letterSpacing: '-0.005em', textWrap: 'pretty' }}>{detail}</div>}
      </div>
    </>
  );

  const cardStyle = {
    background: APPLE_THEME.cardBg,
    border: `1px solid ${APPLE_THEME.border}`,
    borderRadius: APPLE_THEME.radiusCard,
    boxShadow: APPLE_THEME.shadowCard,
    padding: '16px 18px',
    minHeight: '124px',
    display: 'flex',
    flexDirection: 'column',
    justifyContent: 'space-between',
    textDecoration: 'none',
    color: 'inherit',
    cursor: isInteractive ? 'pointer' : 'default',
    width: '100%',
    boxSizing: 'border-box',
    fontFamily: 'var(--font)',
    textAlign: 'left',
  };

  if (to) {
    return (
      <Link to={to} className="admin-apple-kpi-card" style={cardStyle}>
        {inner}
      </Link>
    );
  }
  if (onClick) {
    return (
      <button type="button" onClick={onClick} className="admin-apple-kpi-card" style={cardStyle}>
        {inner}
      </button>
    );
  }
  return (
    <div className="admin-apple-kpi-card" style={cardStyle}>
      {inner}
    </div>
  );
}

function AdminActionRow({ icon: Icon, title, detail, tone = 'neutral', to, onClick }) {
  const tones = {
    neutral: { bg: 'rgba(0,122,255,0.09)', color: '#007AFF' },
    good: { bg: 'rgba(52,199,89,0.12)', color: '#186A31' },
    warn: { bg: 'rgba(255,149,0,0.12)', color: '#B45309' },
    danger: { bg: 'rgba(255,59,48,0.12)', color: '#D70015' },
  };
  const conf = tones[tone] || tones.neutral;
  const content = (
    <>
      <div style={{ width: '38px', height: '38px', borderRadius: '10px', background: conf.bg, color: conf.color, display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0 }}>
        <Icon size={18} strokeWidth={2.1} />
      </div>
      <div style={{ minWidth: 0, flex: 1 }}>
        <div style={{ fontSize: '14px', fontWeight: 600, color: 'var(--text-primary)', letterSpacing: '-0.01em', textWrap: 'balance' }}>{title}</div>
        {detail && <div style={{ fontSize: '12px', color: 'var(--text-secondary)', marginTop: '2px', lineHeight: 1.35, letterSpacing: '-0.005em', textWrap: 'pretty' }}>{detail}</div>}
      </div>
      <ChevronRight size={16} className="admin-action-row-chevron" style={{ color: 'rgba(60,60,67,0.32)', flexShrink: 0 }} />
    </>
  );
  const style = {
    minHeight: '52px',
    width: '100%',
    padding: '10px 12px',
    display: 'flex',
    alignItems: 'center',
    gap: '12px',
    textDecoration: 'none',
    cursor: 'pointer',
    background: 'rgba(0,0,0,0.015)',
    border: '1px solid rgba(0,0,0,0.03)',
    borderRadius: '12px',
    color: 'inherit',
    boxSizing: 'border-box',
    fontFamily: 'var(--font)',
    textAlign: 'left',
  };
  if (to) return <Link to={to} className="admin-apple-action-row" style={style}>{content}</Link>;
  return <button type="button" onClick={onClick} className="admin-apple-action-row" style={style}>{content}</button>;
}

function AdminOverview({ users, driverCars, onOpenTab }) {
  const { t } = useTranslation();
  const { sessionToken } = useAuth();
  const [loading, setLoading] = useState(true);
  const [data, setData] = useState({
    sessionOverview: null,
    trips: [],
    dailyCosts: [],
    kmResolvedIds: [],
    trolleys: [],
    trolleyCount: 0,
  });
  const [issues, setIssues] = useState([]);

  const fetchOverview = useCallback(async () => {
    if (!sessionToken) return;
    setLoading(true);
    const nextIssues = [];
    const [sessionsRes, tripsRes, settingsRes, laundryRes] = await Promise.allSettled([
      getAdminSessionOverview(sessionToken),
      getDriverTripsData(sessionToken),
      getDriverAppSettings(sessionToken),
      getLaundryWorkflow(sessionToken),
    ]);

    if (sessionsRes.status === 'rejected') nextIssues.push(t('admin.overviewErrSessions'));
    if (tripsRes.status === 'rejected') nextIssues.push(t('admin.overviewErrTrips'));
    if (settingsRes.status === 'rejected') nextIssues.push(t('admin.overviewErrSettings'));
    if (laundryRes.status === 'rejected') nextIssues.push(t('admin.overviewErrLaundry'));

    setData({
      sessionOverview: sessionsRes.status === 'fulfilled' ? sessionsRes.value : null,
      trips: tripsRes.status === 'fulfilled' ? (tripsRes.value?.trips || []) : [],
      dailyCosts: tripsRes.status === 'fulfilled' ? (tripsRes.value?.daily_costs || []) : [],
      kmResolvedIds: settingsRes.status === 'fulfilled' && Array.isArray(settingsRes.value?.km_resolved_ids) ? settingsRes.value.km_resolved_ids : [],
      trolleys: laundryRes.status === 'fulfilled' ? (laundryRes.value?.trolleys || []) : [],
      trolleyCount: laundryRes.status === 'fulfilled' ? Number(laundryRes.value?.trolley_count || 0) : 0,
    });
    setIssues(nextIssues);
    setLoading(false);
  }, [sessionToken, t]);

  useEffect(() => { fetchOverview(); }, [fetchOverview]);

  const today = todayKey();
  const tripsToday = data.trips.filter(trip => trip.trip_date === today);
  const activeTrips = data.trips.filter(trip => trip.status === 'active');
  const plannedToday = tripsToday.filter(trip => trip.status === 'planned');
  const finishedToday = tripsToday.filter(trip => trip.status === 'finished');
  const activeTrolleys = data.trolleys.filter(cycle => !cycle.returned_at && !['returned', 'canceled'].includes(cycle.status));
  const trolleysAtClient = activeTrolleys.filter(cycle => cycle.status === 'at_client');
  const noPasswordUsers = users.filter(user => !user.is_archived && !user.has_password);
  const rodoMissingUsers = users.filter(user => !user.is_archived && !user.privacy_notice_ack_version);
  const driversWithoutCar = users.filter(user => !user.is_archived && canAssignDriverSettings(user.role) && !driverCars[user.id]);
  const pendingKmTrips = data.trips.filter(trip => {
    if (trip.status !== 'finished' || !trip.end_km) return false;
    if (trip.km_approval_status === 'approved') return false;
    if (data.kmResolvedIds.map(String).includes(String(trip.id))) return false;
    const field = vehicleEndColumn(trip.car);
    const row = data.dailyCosts.find(cost => cost.entry_date === trip.trip_date);
    return String(row?.[field] ?? '').trim() !== String(trip.end_km ?? '').trim();
  });

  const actionRows = [
    pendingKmTrips.length > 0 && {
      icon: Clock3,
      tone: 'warn',
      title: t('admin.overviewActionKm', { count: pendingKmTrips.length }),
      detail: t('admin.overviewActionKmDetail'),
      to: '/routes',
    },
    activeTrips.length > 0 && {
      icon: Route,
      title: t('admin.overviewActionLiveRoutes', { count: activeTrips.length }),
      detail: t('admin.overviewActionLiveRoutesDetail'),
      to: '/routes',
    },
    activeTrolleys.length >= data.trolleyCount && data.trolleyCount > 0 && {
      icon: WashingMachine,
      tone: 'warn',
      title: t('admin.overviewActionTrolleyFull'),
      detail: t('admin.overviewActionTrolleyFullDetail', { active: activeTrolleys.length, total: data.trolleyCount }),
      to: '/wash',
    },
    trolleysAtClient.length > 0 && {
      icon: WashingMachine,
      title: t('admin.overviewActionTrolleysAtClient', { count: trolleysAtClient.length }),
      detail: t('admin.overviewActionTrolleysAtClientDetail'),
      to: '/wash',
    },
    noPasswordUsers.length > 0 && {
      icon: KeyRound,
      tone: 'danger',
      title: t('admin.overviewActionPasswords', { count: noPasswordUsers.length }),
      detail: t('admin.overviewActionPasswordsDetail'),
      onClick: () => onOpenTab('users'),
    },
    rodoMissingUsers.length > 0 && {
      icon: ShieldCheck,
      tone: 'warn',
      title: t('admin.overviewActionRodo', { count: rodoMissingUsers.length }),
      detail: t('admin.overviewActionRodoDetail'),
      onClick: () => onOpenTab('users'),
    },
  ].filter(Boolean);

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '18px' }}>
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '12px', flexWrap: 'wrap' }}>
        <div>
          <div style={{ fontSize: '22px', fontWeight: 700, color: 'var(--text-primary)', letterSpacing: '-0.025em' }}>{t('admin.overviewTitle')}</div>
          <div style={{ fontSize: '13px', color: 'var(--text-tertiary)', marginTop: '4px', letterSpacing: '-0.01em' }}>{t('admin.overviewSubtitle')}</div>
        </div>
        <button
          type="button"
          onClick={fetchOverview}
          disabled={loading}
          className="admin-apple-refresh-btn"
          style={{
            minHeight: '38px',
            display: 'inline-flex',
            alignItems: 'center',
            gap: '8px',
            background: 'rgba(255, 255, 255, 0.85)',
            backdropFilter: 'blur(12px)',
            color: 'var(--text-primary)',
            border: '1px solid rgba(0, 0, 0, 0.08)',
            borderRadius: '999px',
            padding: '8px 16px',
            fontSize: '13px',
            fontWeight: 600,
            cursor: loading ? 'not-allowed' : 'pointer',
            opacity: loading ? 0.65 : 1,
            boxShadow: '0 1px 3px rgba(0, 0, 0, 0.04)',
          }}
        >
          <RefreshCw size={14} className={loading ? 'spin' : ''} />
          {t('common.refresh', 'Odśwież')}
        </button>
      </div>

      {issues.length > 0 && (
        <div style={{
          padding: '12px 16px',
          display: 'flex',
          gap: '12px',
          alignItems: 'flex-start',
          border: '1px solid rgba(255,149,0,0.28)',
          background: 'rgba(255,149,0,0.08)',
          borderRadius: '14px',
        }}>
          <div style={{
            width: '28px',
            height: '28px',
            borderRadius: '8px',
            background: 'rgba(255,149,0,0.18)',
            color: '#B45309',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            flexShrink: 0,
            marginTop: '1px',
          }}>
            <AlertTriangle size={16} />
          </div>
          <div style={{ fontSize: '13px', color: 'var(--text-secondary)', lineHeight: 1.45 }}>
            <strong style={{ color: 'var(--text-primary)' }}>{t('admin.overviewPartialData')}</strong> {issues.join(' · ')}
          </div>
        </div>
      )}

      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(230px, 1fr))', gap: '14px' }}>
        <AdminStatCard icon={Route} label={t('admin.overviewLiveRoutes')} value={activeTrips.length} detail={t('admin.overviewRoutesDetail', { planned: plannedToday.length, finished: finishedToday.length })} tone={activeTrips.length ? 'neutral' : 'good'} to="/routes" />
        <AdminStatCard icon={Clock3} label={t('admin.overviewPendingKm')} value={pendingKmTrips.length} detail={t('admin.overviewPendingKmDetail')} tone={pendingKmTrips.length ? 'warn' : 'good'} urgent={pendingKmTrips.length > 0} urgentLabel={t('admin.overviewUrgent')} to="/routes" />
        <AdminStatCard icon={WashingMachine} label={t('admin.overviewTrolleys')} value={`${activeTrolleys.length}/${data.trolleyCount || '—'}`} detail={t('admin.overviewTrolleysDetail', { count: trolleysAtClient.length })} tone={activeTrolleys.length >= data.trolleyCount && data.trolleyCount > 0 ? 'warn' : 'neutral'} to="/wash" />
        <AdminStatCard icon={Users} label={t('admin.overviewAccess')} value={data.sessionOverview?.active_total ?? '—'} detail={t('admin.overviewAccessDetail', { count: noPasswordUsers.length })} tone={noPasswordUsers.length ? 'danger' : 'good'} urgent={noPasswordUsers.length > 0} urgentLabel={t('admin.overviewUrgent')} onClick={() => onOpenTab('sessions')} />
      </div>

      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(420px, 100%), 1fr))', gap: '16px' }}>
        <section style={{
          background: APPLE_THEME.cardBg,
          border: `1px solid ${APPLE_THEME.border}`,
          borderRadius: APPLE_THEME.radiusCard,
          boxShadow: APPLE_THEME.shadowCard,
          padding: '18px',
          display: 'flex',
          flexDirection: 'column',
        }}>
          <div style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: '10px',
            marginBottom: '14px',
            paddingBottom: '12px',
            borderBottom: '1px solid rgba(0, 0, 0, 0.05)',
          }}>
            <div style={{ fontSize: '16px', fontWeight: 700, color: 'var(--text-primary)', letterSpacing: '-0.02em' }}>{t('admin.overviewNextActions')}</div>
            <span style={{
              fontSize: '11px',
              fontWeight: 700,
              color: actionRows.length ? '#9A4D00' : '#186A31',
              background: actionRows.length ? 'rgba(255, 149, 0, 0.12)' : 'rgba(52, 199, 89, 0.12)',
              border: `1px solid ${actionRows.length ? 'rgba(255, 149, 0, 0.22)' : 'rgba(52, 199, 89, 0.22)'}`,
              borderRadius: '999px',
              padding: '3px 10px',
              fontVariantNumeric: 'tabular-nums',
            }}>
              {actionRows.length ? t('admin.overviewActionsCount', { count: actionRows.length }) : t('admin.overviewAllClear')}
            </span>
          </div>
          <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
            {actionRows.length ? actionRows.map((row, index) => (
              <AdminActionRow key={`${row.title}-${index}`} {...row} />
            )) : (
              <div style={{ padding: '36px 16px', textAlign: 'center', color: 'var(--text-tertiary)' }}>
                <div style={{
                  width: '44px',
                  height: '44px',
                  borderRadius: '50%',
                  background: 'rgba(52, 199, 89, 0.12)',
                  color: '#248A3D',
                  display: 'inline-flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  marginBottom: '10px',
                }}>
                  <CheckCircle2 size={24} />
                </div>
                <div style={{ fontWeight: 600, fontSize: '15px', color: 'var(--text-primary)', letterSpacing: '-0.01em' }}>{t('admin.overviewNoActionsTitle')}</div>
                <div style={{ marginTop: '4px', fontSize: '13px', color: 'var(--text-secondary)' }}>{t('admin.overviewNoActionsDetail')}</div>
              </div>
            )}
          </div>
        </section>

        <section style={{
          background: APPLE_THEME.cardBg,
          border: `1px solid ${APPLE_THEME.border}`,
          borderRadius: APPLE_THEME.radiusCard,
          boxShadow: APPLE_THEME.shadowCard,
          padding: '18px',
          display: 'flex',
          flexDirection: 'column',
        }}>
          <div style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: '10px',
            marginBottom: '14px',
            paddingBottom: '12px',
            borderBottom: '1px solid rgba(0, 0, 0, 0.05)',
          }}>
            <div style={{ fontSize: '16px', fontWeight: 700, color: 'var(--text-primary)', letterSpacing: '-0.02em' }}>{t('admin.overviewShortcuts')}</div>
          </div>
          <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
            <AdminActionRow icon={Activity} title={t('admin.overviewShortcutSessions')} detail={t('admin.overviewShortcutSessionsDetail')} onClick={() => onOpenTab('sessions')} />
            <AdminActionRow icon={Users} title={t('admin.overviewShortcutUsers')} detail={t('admin.overviewShortcutUsersDetail', { count: driversWithoutCar.length })} onClick={() => onOpenTab('users')} tone={driversWithoutCar.length ? 'warn' : 'neutral'} />
            <AdminActionRow icon={CreditCard} title={t('admin.overviewShortcutCosts')} detail={t('admin.overviewShortcutCostsDetail')} to="/costs" />
          </div>
        </section>
      </div>
    </div>
  );
}

function AddUserModal({ onClose, onSave }) {
  const { t } = useTranslation();
  const [username, setUsername] = useState('');
  const [name, setName] = useState('');
  const [role, setRole] = useState('driver');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  const handleSave = async () => {
    if (!username.trim() || !name.trim()) return;
    setSaving(true);
    setError('');
    const result = await onSave(username.trim(), name.trim(), role);
    setSaving(false);
    if (result?.error) setError(result.error);
  };

  return (
    <div className="ap-overlay" style={{ display: 'flex' }} onClick={onClose}>
      <div className="ap-sheet" onClick={e => e.stopPropagation()}>
        <div className="ap-handle" />
        <div className="ap-content">
          <div style={{ display: 'flex', alignItems: 'center', gap: '12px', marginBottom: '20px' }}>
            <div style={{ width: '44px', height: '44px', borderRadius: '12px', background: 'linear-gradient(145deg,#34C759,#25A244)', display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: '20px', flexShrink: 0, boxShadow: '0 3px 10px rgba(52,199,89,0.3)' }}>👤</div>
            <div className="ap-title" style={{ textAlign: 'left', fontSize: '19px' }}>{t('admin.newUser')}</div>
          </div>

          {error && <div className="ap-error" style={{ marginBottom: '12px' }}>{error}</div>}

          <div style={LABEL_STYLE}>{t('auth.login')}</div>
          <input
            className="ap-input"
            aria-label={t('auth.login')}
            value={username}
            onChange={e => setUsername(e.target.value)}
            placeholder={t('auth.loginPlaceholder')}
            style={{ marginBottom: '12px' }}
            autoFocus
            autoComplete="off"
          />

          <div style={LABEL_STYLE}>{t('auth.fullName')}</div>
          <input
            className="ap-input"
            aria-label={t('auth.fullName')}
            value={name}
            onChange={e => setName(e.target.value)}
            placeholder={t('auth.fullNamePlaceholder')}
            style={{ marginBottom: '12px' }}
          />

          <div style={LABEL_STYLE}>{t('admin.role')}</div>
          <select className="ap-input" aria-label={t('admin.role')} value={role} onChange={e => setRole(e.target.value)} style={{ marginBottom: '12px' }}>
            <option value="viewer">{t('admin.roleViewer')}</option>
            <option value="admin_viewer">{t('admin.roleAdminViewer')}</option>
            <option value="admin_viewer_driver">{t('admin.roleAdminViewerDriver')}</option>
            <option value="driver">{t('admin.roleDriver')}</option>
            <option value="tunnel">{t('admin.roleTunnel')}</option>
            <option value="packer">{t('admin.rolePacker')}</option>
            <option value="admin">{t('admin.roleAdmin')}</option>
          </select>

          <div className="ap-btn-group">
            <button className="ap-btn ap-btn-primary" onClick={handleSave} disabled={saving || !username.trim() || !name.trim()}>
              {saving ? t('admin.creating') : t('admin.createUser')}
            </button>
            <button className="ap-btn ap-btn-secondary" onClick={onClose}>{t('common.cancel')}</button>
          </div>
        </div>
      </div>
    </div>
  );
}

function EditUserModal({ user, employees, defaultCar, isCurrentUser, onClose, onSave, onOpenFirstPassword, onIssuePasswordCode, onDelete, onArchive, onImpersonate }) {
  const { t } = useTranslation();
  const [name, setName] = useState(user.name);
  const [role, setRole] = useState(user.role);
  const [car, setCar] = useState(defaultCar || '');
  const [employeeId, setEmployeeId] = useState(user.employee_id || '');
  const [saving, setSaving] = useState(false);
  const [issuingCode, setIssuingCode] = useState(false);
  const [passwordSetupLink, setPasswordSetupLink] = useState('');
  const [copyStatus, setCopyStatus] = useState('');
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [confirmArchive, setConfirmArchive] = useState(false);
  const [archiving, setArchiving] = useState(false);
  const canOpenFirstPassword = !user.has_password && ['viewer', 'driver', 'tunnel', 'packer'].includes(user.role);

  const handleSave = async () => {
    setSaving(true);
    await onSave(user.id, name.trim(), role, car, canAssignDriverSettings(role) ? employeeId : '');
    setSaving(false);
  };

  const handlePasswordSetup = async () => {
    setIssuingCode(true);
    setPasswordSetupLink('');
    setCopyStatus('');
    try {
      if (canOpenFirstPassword) {
        await onOpenFirstPassword(user.id);
        return;
      }
      const code = await onIssuePasswordCode(user.id);
      if (code) setPasswordSetupLink(createPasswordSetupLink(window.location.origin, user.username, code));
    } finally {
      setIssuingCode(false);
    }
  };

  const copyPasswordSetupLink = async () => {
    try {
      await navigator.clipboard.writeText(passwordSetupLink);
      setCopyStatus('copied');
    } catch {
      setCopyStatus('manual');
    }
  };

  const handleDelete = async () => {
    if (!confirmDelete) { setConfirmDelete(true); return; }
    setSaving(true);
    await onDelete(user.id);
    setSaving(false);
  };

  const handleToggleArchive = async () => {
    if (!user.is_archived && !confirmArchive) {
      setConfirmArchive(true);
      return;
    }
    setArchiving(true);
    await onArchive(user.id, !user.is_archived);
    setArchiving(false);
  };

  return (
    <div className="ap-overlay" style={{ display: 'flex' }} onClick={onClose}>
      <div className="ap-sheet" onClick={e => e.stopPropagation()}>
        <div className="ap-handle" />
        <div className="ap-content">
          <div style={{ display: 'flex', alignItems: 'center', gap: '12px', marginBottom: '20px' }}>
            <div style={{
              width: '44px', height: '44px', borderRadius: '12px',
              background: user.is_archived
                ? 'linear-gradient(145deg, #8E8E93, #636366)'
                : 'linear-gradient(145deg,#FF9500,#CC6600)',
              display: 'flex', alignItems: 'center', justifyContent: 'center',
              fontSize: '20px', flexShrink: 0,
              boxShadow: user.is_archived ? '0 3px 10px rgba(142,142,147,0.3)' : '0 3px 10px rgba(255,149,0,0.3)',
            }}>
              {user.is_archived ? '🔒' : '✏️'}
            </div>
            <div>
              <div className="ap-title" style={{ textAlign: 'left', fontSize: '19px', marginBottom: '1px' }}>{t('admin.editUser')}</div>
              <div style={{ fontSize: '12px', color: 'rgba(60,60,67,0.5)' }}>@{user.username}</div>
            </div>
          </div>

          {user.is_archived && (
            <div style={{
              padding: '10px 14px', borderRadius: '12px',
              background: 'rgba(142, 142, 147, 0.12)', color: '#636366',
              fontSize: '12px', fontWeight: 500, marginBottom: '16px',
              display: 'flex', alignItems: 'center', gap: '8px',
            }}>
              <span style={{ fontSize: '15px' }}>🔒</span>
              <div>
                <strong>{t('admin.archived')}:</strong> {t('admin.archivedNotice')}
                {user.archived_at && (
                  <div style={{ fontSize: '11px', marginTop: '2px', color: 'var(--text-tertiary)' }}>
                    {t('admin.archivedAt', { date: new Date(user.archived_at).toLocaleDateString('pl-PL') })}
                    {user.archived_by ? ` (${user.archived_by})` : ''}
                  </div>
                )}
              </div>
            </div>
          )}

          <div style={LABEL_STYLE}>{t('auth.fullName')}</div>
          <input className="ap-input" aria-label={t('auth.fullName')} value={name} onChange={e => setName(e.target.value)} style={{ marginBottom: '12px' }} autoFocus />

          <div style={LABEL_STYLE}>{t('admin.role')}</div>
          <select className="ap-input" aria-label={t('admin.role')} value={role} onChange={e => setRole(e.target.value)} style={{ marginBottom: '12px' }}>
            <option value="viewer">{t('admin.roleViewer')}</option>
            <option value="admin_viewer">{t('admin.roleAdminViewer')}</option>
            <option value="admin_viewer_driver">{t('admin.roleAdminViewerDriver')}</option>
            <option value="driver">{t('admin.roleDriver')}</option>
            <option value="tunnel">{t('admin.roleTunnel')}</option>
            <option value="packer">{t('admin.rolePacker')}</option>
            <option value="admin">{t('admin.roleAdmin')}</option>
          </select>

          {canAssignDriverSettings(role) && (
            <>
              <div style={LABEL_STYLE}>{t('admin.linkedEmployee')}</div>
              <select className="ap-input" aria-label={t('admin.linkedEmployee')} value={employeeId} onChange={e => setEmployeeId(e.target.value)} style={{ marginBottom: '12px' }}>
                <option value="">{t('admin.noLinkedEmployee')}</option>
                {employees.map(employee => (
                  <option key={employee.id} value={employee.id}>
                    {employee.name}{employee.active === false ? ` (${t('admin.inactive')})` : ''}
                  </option>
                ))}
              </select>

              <div style={LABEL_STYLE}>{t('admin.defaultCar')}</div>
              <select className="ap-input" aria-label={t('admin.defaultCar')} value={car} onChange={e => setCar(e.target.value)} style={{ marginBottom: '12px' }}>
                <option value="">{t('admin.noneDash')}</option>
                {VEHICLES.map(v => <option key={v.key} value={v.key}>{v.label}</option>)}
              </select>
            </>
          )}

          <div style={{
            display: 'flex', alignItems: 'center', justifyContent: 'space-between',
            flexWrap: 'wrap', gap: '8px',
            padding: '12px 14px', background: '#fff', borderRadius: '13px',
            marginBottom: '16px', boxShadow: '0 0 0 0.5px rgba(0,0,0,0.08)',
          }}>
            <div>
              <div style={{ fontSize: '13px', fontWeight: 600 }}>{t('admin.passwordStatus')}</div>
              <div style={{ fontSize: '12px', fontWeight: 500, marginTop: '2px', color: user.has_password ? '#25A244' : '#CC6600' }}>
                {user.has_password ? t('admin.passwordSet') : t('admin.passwordNotSet')}
              </div>
            </div>
            {!user.is_archived && (
              <button
                type="button"
                onClick={handlePasswordSetup}
                disabled={issuingCode || archiving || saving}
                style={{
                  background: 'var(--accent-light)', color: 'var(--accent)',
                  border: 'none', borderRadius: '8px', padding: '6px 12px',
                  fontSize: '12px', fontWeight: 600, cursor: 'pointer',
                  flexShrink: 0,
                }}
              >
                {t(issuingCode ? 'common.saving' : canOpenFirstPassword ? 'admin.openFirstPasswordSetup' : 'admin.createPasswordSetupLink')}
              </button>
            )}
          </div>
          {passwordSetupLink && (
            <div style={{ marginBottom: '16px' }}>
              <p style={{ fontSize: '13px', color: 'var(--text-secondary)', margin: '0 0 8px' }}>{t('admin.passwordSetupLinkHelp')}</p>
              <button type="button" className="ap-btn ap-btn-secondary" onClick={copyPasswordSetupLink}>
                {t('admin.copyPasswordSetupLink')}
              </button>
              {copyStatus === 'copied' && <p className="auth-hint" role="status">{t('admin.passwordSetupLinkCopied')}</p>}
              {copyStatus === 'manual' && (
                <input className="ap-input" aria-label={t('admin.passwordSetupLink')} readOnly value={passwordSetupLink}
                  onFocus={event => event.currentTarget.select()} />
              )}
            </div>
          )}

          <div className="ap-btn-group">
            <button className="ap-btn ap-btn-primary" onClick={handleSave} disabled={saving || archiving}>
              {saving ? t('common.saving') : t('admin.saveChanges')}
            </button>
            {!user.is_archived && !isCurrentUser && (
              <button
                className="ap-btn"
                style={{ background: 'rgba(88,86,214,0.1)', color: '#5856D6', fontWeight: 600 }}
                onClick={onImpersonate}
                disabled={saving || archiving}
              >
                {t('admin.impersonateUser')}
              </button>
            )}
            {!isCurrentUser && (
              <button
                type="button"
                className="ap-btn"
                style={{
                  background: user.is_archived ? 'rgba(52,199,89,0.12)' : confirmArchive ? 'rgba(255,59,48,0.14)' : 'rgba(255,149,0,0.12)',
                  color: user.is_archived ? '#25A244' : confirmArchive ? '#FF3B30' : '#CC6600',
                  fontWeight: 600,
                }}
                onClick={handleToggleArchive}
                disabled={saving || archiving}
              >
                {archiving
                  ? t('common.saving')
                  : user.is_archived
                  ? t('admin.unarchiveUser')
                  : confirmArchive
                  ? t('admin.confirmArchiveUser')
                  : t('admin.archiveUser')}
              </button>
            )}
            <button className="ap-btn ap-btn-danger" onClick={handleDelete} disabled={saving || archiving}>
              {confirmDelete ? t('admin.confirmDeleteUser') : t('admin.deleteUser')}
            </button>
            <button className="ap-btn ap-btn-secondary" onClick={onClose}>{t('common.close')}</button>
          </div>
        </div>
      </div>
    </div>
  );
}

function GroupModal({ group, onClose, onSave, onDelete }) {
  const { t } = useTranslation();
  const isNew = !group;
  const [name, setName] = useState(group?.name || '');
  const [color, setColor] = useState(group?.color || '#455a64');
  const [sortOrder, setSortOrder] = useState(group?.sort_order || 9999);
  const [saving, setSaving] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);

  const handleSave = async () => {
    if (!name.trim()) return;
    setSaving(true);
    await onSave({ id: group?.id, name: name.trim(), color, sort_order: parseInt(sortOrder, 10) || 9999 });
    setSaving(false);
  };

  const handleDelete = async () => {
    if (!confirmDelete) { setConfirmDelete(true); return; }
    setSaving(true);
    const res = await onDelete(group.id, group.name);
    setSaving(false);
    if (res?.error) {
      toastError(res.error);
    }
  };

  return (
    <div className="ap-overlay" style={{ display: 'flex' }} onClick={onClose}>
      <div className="ap-sheet" onClick={e => e.stopPropagation()}>
        <div className="ap-handle" />
        <div className="ap-content">
          <div style={{ display: 'flex', alignItems: 'center', gap: '12px', marginBottom: '20px' }}>
            <div style={{ width: '44px', height: '44px', borderRadius: '12px', background: `linear-gradient(145deg, ${color}, ${color}cc)`, display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: '20px', flexShrink: 0 }}>🏷️</div>
            <div className="ap-title" style={{ textAlign: 'left', fontSize: '19px' }}>{isNew ? t('admin.newGroup') : t('admin.editGroup')}</div>
          </div>

          <div style={LABEL_STYLE}>{t('admin.groupName')}</div>
          <input className="ap-input" aria-label={t('admin.groupName')} value={name} onChange={e => setName(e.target.value)} placeholder={t('admin.groupNamePlaceholder')} style={{ marginBottom: '12px' }} autoFocus />

          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '10px', marginBottom: '12px' }}>
            <div>
              <div style={LABEL_STYLE}>{t('admin.hexColor')}</div>
              <div style={{ display: 'flex', gap: '8px' }}>
                <input type="color" aria-label={t('admin.hexColor')} value={color} onChange={e => setColor(e.target.value)} style={{ width: '44px', height: '44px', padding: 0, border: 'none', borderRadius: '8px', cursor: 'pointer' }} />
                <input className="ap-input" aria-label={t('admin.hexColor')} value={color} onChange={e => setColor(e.target.value)} placeholder="#000000" />
              </div>
            </div>
            <div>
              <div style={LABEL_STYLE}>{t('admin.sortOrder')}</div>
              <input type="number" className="ap-input" aria-label={t('admin.sortOrder')} value={sortOrder} onChange={e => setSortOrder(e.target.value)} placeholder="10" />
            </div>
          </div>

          <div className="ap-btn-group" style={{ marginTop: '24px' }}>
            <button className="ap-btn ap-btn-primary" onClick={handleSave} disabled={saving || !name.trim()}>{saving ? t('common.saving') : t('common.save')}</button>
            {!isNew && <button className="ap-btn ap-btn-danger" onClick={handleDelete} disabled={saving}>{confirmDelete ? t('admin.confirmDelete') : t('common.delete')}</button>}
            <button className="ap-btn ap-btn-secondary" onClick={onClose} disabled={saving}>{t('common.cancel')}</button>
          </div>
        </div>
      </div>
    </div>
  );
}

function GroupsSection() {
  const { t } = useTranslation();
  const { sessionToken } = useAuth();
  const [groups, setGroups] = useState([]);
  const [loading, setLoading] = useState(true);
  const [modal, setModal] = useState(null);

  const fetch = useCallback(async () => {
    setLoading(true);
    try {
      const data = await getAdminGroups(sessionToken);
      setGroups(data?.groups || []);
    } catch (err) {
      toastError(t('common.error') + ': ' + err.message);
    } finally {
      setLoading(false);
    }
  }, [sessionToken, t]);

  useEffect(() => { fetch(); }, [fetch]);

  const handleSave = async ({ id, name, color, sort_order }) => {
    const args = {
      p_session_token: sessionToken,
      p_name: name,
      p_color: color,
      p_sort_order: sort_order,
    };
    const { data, error } = id
      ? await supabase.rpc('admin_update_group', { ...args, p_group_id: id })
      : await supabase.rpc('admin_create_group', args);
    if (error) {
      toastError(t('admin.errSaveGroup') + ' ' + error.message);
      return;
    }
    if (data?.error) {
      toastError(data.error);
      return;
    }
    setModal(null);
    fetch();
  };

  const handleDelete = async (id, groupName) => {
    const countData = await getAdminGroupEmployeeCount(sessionToken, groupName);
    const count = countData?.count || 0;
    if (count > 0) return { error: t('admin.groupHasEmployees', { count }) };
    
    const { data, error: deleteErr } = await supabase.rpc('admin_delete_group', {
      p_session_token: sessionToken,
      p_group_id: id,
    });
    if (deleteErr) return { error: deleteErr.message };
    if (data?.error) return { error: data.error };
    setModal(null);
    fetch();
    return { ok: true };
  };

  if (loading) return <div style={{ color: 'var(--text-tertiary)', fontSize: '13px', padding: '12px 0' }}>{t('admin.loadingGroups')}</div>;

  return (
    <div>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '16px' }}>
        <div style={{ fontSize: '17px', fontWeight: 700 }}>{t('admin.employeeGroups')}</div>
        <button onClick={() => setModal('new')} style={{ background: 'var(--accent)', color: '#fff', border: 'none', borderRadius: '10px', padding: '8px 14px', fontSize: '13px', fontWeight: 600, cursor: 'pointer' }}>{t('admin.addGroup')}</button>
      </div>

      <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
        {groups.map(g => (
          <div key={g.id} onClick={() => setModal(g)} style={{ display: 'flex', alignItems: 'center', gap: '12px', padding: '10px 14px', background: 'var(--bg-card)', borderRadius: '12px', border: '1px solid var(--border)', cursor: 'pointer' }}>
            <div style={{ width: '24px', height: '24px', borderRadius: '6px', background: g.color }} />
            <div style={{ flex: 1, fontWeight: 600, fontSize: '15px' }}>{g.name}</div>
            <div style={{ fontSize: '12px', color: 'var(--text-tertiary)' }}>{t('admin.sort')}: {g.sort_order}</div>
          </div>
        ))}
      </div>

      {(modal === 'new' || (modal && typeof modal === 'object')) && (
        <GroupModal
          group={modal === 'new' ? null : modal}
          onClose={() => setModal(null)}
          onSave={handleSave}
          onDelete={handleDelete}
        />
      )}
    </div>
  );
}

function RoleModal({ role, duplicateFrom, groups, onClose, onSave, onDelete }) {
  const { t } = useTranslation();
  const isNew = !role;
  // Przy duplikowaniu przejmujemy nazwę/kolor/grupę ze źródła, ale NIGDY kod
  // (musi być unikalny — admin świadomie wpisuje nowy, np. przy kopiowaniu
  // "Pranie" z ZD1 do ZD2).
  const seed = role || duplicateFrom || {};
  const [code, setCode] = useState(role?.code || '');
  const [namePl, setNamePl] = useState(seed.name_pl || '');
  const [nameDe, setNameDe] = useState(seed.name_de || '');
  const [groupId, setGroupId] = useState(seed.group_id || groups[0]?.id || '');
  const [color, setColor] = useState(seed.color || '#455a64');
  const [textColor, setTextColor] = useState(seed.text_color || '#ffffff');
  const [sortOrder, setSortOrder] = useState(seed.sort_order || 9999);
  const [includeInPerformance, setIncludeInPerformance] = useState(seed.include_in_performance !== false);
  const [saving, setSaving] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);

  const handleSave = async () => {
    if (!code.trim() || !namePl.trim() || !groupId) return;
    setSaving(true);
    await onSave({
      id: role?.id,
      code: code.trim(),
      name_pl: namePl.trim(),
      name_de: nameDe.trim(),
      group_id: groupId,
      color,
      text_color: textColor,
      sort_order: parseInt(sortOrder, 10) || 9999,
      include_in_performance: includeInPerformance,
    });
    setSaving(false);
  };

  const handleDelete = async () => {
    if (!confirmDelete) { setConfirmDelete(true); return; }
    setSaving(true);
    const res = await onDelete(role.id);
    setSaving(false);
    if (res?.error) {
      toastError(res.error);
    }
  };

  return (
    <div className="ap-overlay" style={{ display: 'flex' }} onClick={onClose}>
      <div className="ap-sheet" onClick={e => e.stopPropagation()}>
        <div className="ap-handle" />
        <div className="ap-content">
          <div style={{ display: 'flex', alignItems: 'center', gap: '12px', marginBottom: '20px' }}>
            <div style={{ width: '44px', height: '44px', borderRadius: '12px', background: `linear-gradient(145deg, ${color}, ${color}cc)`, display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: '20px', flexShrink: 0 }}>🧺</div>
            <div className="ap-title" style={{ textAlign: 'left', fontSize: '19px' }}>{isNew ? t('admin.newStation') : t('admin.editStation')}</div>
          </div>

          <div style={{ display: 'grid', gridTemplateColumns: '1fr 2fr', gap: '10px', marginBottom: '12px' }}>
            <div>
              <div style={LABEL_STYLE}>{t('admin.stationCode')}</div>
              <input className="ap-input" aria-label={t('admin.stationCode')} value={code} onChange={e => setCode(e.target.value.toUpperCase())} placeholder="PR" maxLength={6} autoFocus />
            </div>
            <div>
              <div style={LABEL_STYLE}>{t('admin.stationGroup')}</div>
              <select className="ap-input" aria-label={t('admin.stationGroup')} value={groupId} onChange={e => setGroupId(e.target.value)}>
                {groups.map(g => <option key={g.id} value={g.id}>{g.name}</option>)}
              </select>
            </div>
          </div>

          <div style={LABEL_STYLE}>{t('admin.stationNamePl')}</div>
          <input className="ap-input" aria-label={t('admin.stationNamePl')} value={namePl} onChange={e => setNamePl(e.target.value)} placeholder="Pranie" style={{ marginBottom: '12px' }} />

          <div style={LABEL_STYLE}>{t('admin.stationNameDe')}</div>
          <input className="ap-input" aria-label={t('admin.stationNameDe')} value={nameDe} onChange={e => setNameDe(e.target.value)} placeholder="Waschen" style={{ marginBottom: '12px' }} />

          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: '10px', marginBottom: '12px' }}>
            <div>
              <div style={LABEL_STYLE}>{t('admin.hexColor')}</div>
              <div style={{ display: 'flex', gap: '8px' }}>
                <input type="color" aria-label={t('admin.hexColor')} value={color} onChange={e => setColor(e.target.value)} style={{ width: '44px', height: '44px', padding: 0, border: 'none', borderRadius: '8px', cursor: 'pointer' }} />
                <input className="ap-input" aria-label={t('admin.hexColor')} value={color} onChange={e => setColor(e.target.value)} placeholder="#000000" />
              </div>
            </div>
            <div>
              <div style={LABEL_STYLE}>{t('admin.stationTextColor')}</div>
              <input type="color" aria-label={t('admin.stationTextColor')} value={textColor} onChange={e => setTextColor(e.target.value)} style={{ width: '44px', height: '44px', padding: 0, border: 'none', borderRadius: '8px', cursor: 'pointer' }} />
            </div>
            <div>
              <div style={LABEL_STYLE}>{t('admin.sortOrder')}</div>
              <input type="number" className="ap-input" aria-label={t('admin.sortOrder')} value={sortOrder} onChange={e => setSortOrder(e.target.value)} placeholder="10" />
            </div>
          </div>

          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '14px', padding: '12px', borderRadius: '12px', border: '1px solid var(--border)', background: 'var(--bg-secondary)' }}>
            <label htmlFor="station-include-in-performance" style={{ flex: 1, minWidth: 0, cursor: 'pointer' }}>
              <span id="station-performance-label" style={{ display: 'block', fontWeight: 650, fontSize: '13px' }}>{t('admin.stationIncludeInPerformance')}</span>
              <span id="station-performance-hint" style={{ display: 'block', marginTop: '4px', fontSize: '12px', lineHeight: 1.4, color: 'var(--text-secondary)' }}>{t('admin.stationPerformanceHint')}</span>
            </label>
            <Switch id="station-include-in-performance" type="button" checked={includeInPerformance} onCheckedChange={setIncludeInPerformance} disabled={saving} aria-labelledby="station-performance-label" aria-describedby="station-performance-hint" size={32} style={{ flexShrink: 0 }} />
          </div>

          <div className="ap-btn-group" style={{ marginTop: '24px' }}>
            <button className="ap-btn ap-btn-primary" onClick={handleSave} disabled={saving || !code.trim() || !namePl.trim() || !groupId}>{saving ? t('common.saving') : t('common.save')}</button>
            {!isNew && <button className="ap-btn ap-btn-danger" onClick={handleDelete} disabled={saving}>{confirmDelete ? t('admin.confirmDelete') : t('common.delete')}</button>}
            <button className="ap-btn ap-btn-secondary" onClick={onClose} disabled={saving}>{t('common.cancel')}</button>
          </div>
        </div>
      </div>
    </div>
  );
}

function RolesSection() {
  const { t } = useTranslation();
  const { sessionToken } = useAuth();
  const [roles, setRoles] = useState([]);
  const [groups, setGroups] = useState([]);
  const [loading, setLoading] = useState(true);
  const [modal, setModal] = useState(null);

  const fetch = useCallback(async () => {
    setLoading(true);
    try {
      const [rolesData, groupsData] = await Promise.all([
        getAdminRoles(sessionToken),
        getAdminGroups(sessionToken),
      ]);
      setRoles(rolesData?.roles || []);
      setGroups(groupsData?.groups || []);
    } catch (err) {
      toastError(t('common.error') + ': ' + err.message);
    } finally {
      setLoading(false);
    }
  }, [sessionToken, t]);

  useEffect(() => { fetch(); }, [fetch]);

  const handleSave = async ({ id, code, name_pl, name_de, group_id, color, text_color, sort_order, include_in_performance }) => {
    const args = {
      p_session_token: sessionToken,
      p_code: code,
      p_name_pl: name_pl,
      p_name_de: name_de,
      p_group_id: group_id,
      p_color: color,
      p_text_color: text_color,
      p_sort_order: sort_order,
      p_include_in_performance: include_in_performance,
      p_role_id: id ?? null,
    };
    const { data, error } = await supabase.rpc('admin_save_role_with_performance', args);
    if (error) {
      toastError(t('admin.errSaveStation') + ' ' + error.message);
      return;
    }
    if (data?.error) {
      toastError(data.error);
      return;
    }
    setModal(null);
    fetch();
  };

  const handleDelete = async (id) => {
    const { data, error: deleteErr } = await supabase.rpc('admin_delete_role', {
      p_session_token: sessionToken,
      p_role_id: id,
    });
    if (deleteErr) return { error: deleteErr.message };
    if (data?.error) return { error: data.error };
    setModal(null);
    fetch();
    return { ok: true };
  };

  // Stanowiska pogrupowane wg group_id — każda grupa to osobny Droppable, żeby
  // było od razu widać co należy do ZD1 a co do ZD2, i żeby dało się przeciągnąć
  // stanowisko z jednej grupy do drugiej (zamiast przez modal).
  const rolesByGroup = groups.map(g => ({
    ...g,
    items: roles.filter(r => r.group_id === g.id),
  }));

  const onDragEnd = async (result) => {
    const { source, destination } = result;
    if (!destination) return;
    if (source.droppableId === destination.droppableId && source.index === destination.index) return;

    const previous = roles;
    const bucket = (groupId) => roles.filter(r => r.group_id === groupId);

    const sourceList = bucket(source.droppableId);
    const [moved] = sourceList.splice(source.index, 1);
    const destList = source.droppableId === destination.droppableId ? sourceList : bucket(destination.droppableId);
    const destGroupName = groups.find(g => g.id === destination.droppableId)?.name;
    destList.splice(destination.index, 0, { ...moved, group_id: destination.droppableId, group_name: destGroupName });
    const destWithOrder = destList.map((r, i) => ({ ...r, sort_order: (i + 1) * 10 }));

    const untouched = roles.filter(r => r.group_id !== source.droppableId && r.group_id !== destination.droppableId);
    const updatedRoles = source.droppableId === destination.droppableId
      ? [...untouched, ...destWithOrder]
      : [...untouched, ...sourceList, ...destWithOrder];

    setRoles(updatedRoles);
    try {
      const { data, error } = await supabase.rpc('admin_reorder_roles', {
        p_session_token: sessionToken,
        p_updates: destWithOrder.map(r => ({ id: r.id, sort_order: r.sort_order, group_id: r.group_id })),
      });
      if (error) throw error;
      if (data?.error) throw new Error(data.error);
    } catch (err) {
      setRoles(previous);
      toastError(t('admin.errSaveOrder') + ' ' + err.message);
    }
  };

  if (loading) return <div style={{ color: 'var(--text-tertiary)', fontSize: '13px', padding: '12px 0' }}>{t('admin.loadingStations')}</div>;

  return (
    <div>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '16px' }}>
        <div style={{ fontSize: '17px', fontWeight: 700 }}>{t('admin.stations')}</div>
        <button onClick={() => setModal('new')} disabled={!groups.length} style={{ background: 'var(--accent)', color: '#fff', border: 'none', borderRadius: '10px', padding: '8px 14px', fontSize: '13px', fontWeight: 600, cursor: groups.length ? 'pointer' : 'not-allowed', opacity: groups.length ? 1 : 0.5 }}>{t('admin.addStation')}</button>
      </div>

      {!groups.length && (
        <div style={{ fontSize: '13px', color: 'var(--text-tertiary)', marginBottom: '12px' }}>{t('admin.stationsNeedGroupFirst')}</div>
      )}

      <DragDropContext onDragEnd={onDragEnd}>
        <div style={{ display: 'flex', flexDirection: 'column', gap: '20px' }}>
          {rolesByGroup.map(g => (
            <div key={g.id}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '8px', marginBottom: '8px' }}>
                <div style={{ width: '10px', height: '10px', borderRadius: '3px', background: g.color, flexShrink: 0 }} />
                <div style={{ fontSize: '12px', fontWeight: 800, color: g.color, textTransform: 'uppercase', letterSpacing: '0.4px' }}>{g.name}</div>
                <div style={{ fontSize: '11px', color: 'var(--text-quaternary)', fontWeight: 600 }}>({g.items.length})</div>
              </div>
              <Droppable droppableId={g.id}>
                {(droppableProvided, dropSnapshot) => (
                  <div
                    ref={droppableProvided.innerRef}
                    {...droppableProvided.droppableProps}
                    style={{
                      display: 'flex', flexDirection: 'column', gap: '8px', minHeight: '44px',
                      padding: '6px', borderRadius: '14px',
                      background: dropSnapshot.isDraggingOver ? `${g.color}12` : 'transparent',
                      outline: dropSnapshot.isDraggingOver ? `2px dashed ${g.color}55` : 'none',
                    }}
                  >
                    {g.items.length === 0 && !dropSnapshot.isDraggingOver && (
                      <div style={{ fontSize: '12px', color: 'var(--text-quaternary)', padding: '8px 10px' }}>{t('admin.noStationsInGroup')}</div>
                    )}
                    {g.items.map((r, index) => (
                      <Draggable key={r.id} draggableId={r.id} index={index}>
                        {(draggableProvided, snapshot) => (
                          <div
                            ref={draggableProvided.innerRef}
                            {...draggableProvided.draggableProps}
                            onClick={() => setModal(r)}
                            style={{
                              display: 'flex', alignItems: 'center', gap: '12px', padding: '10px 14px',
                              background: 'var(--bg-card)', borderRadius: '12px', border: '1px solid var(--border)', cursor: 'pointer',
                              boxShadow: snapshot.isDragging ? '0 5px 15px rgba(0,0,0,0.15)' : 'none',
                              ...draggableProvided.draggableProps.style,
                            }}
                          >
                            <span {...draggableProvided.dragHandleProps} onClick={(e) => e.stopPropagation()} style={{ cursor: 'grab', color: 'var(--text-quaternary)', fontSize: '15px', padding: '0 2px' }}>⠿</span>
                            <div style={{ width: '24px', height: '24px', borderRadius: '6px', background: r.color, color: r.text_color, display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: '10px', fontWeight: 800, flexShrink: 0 }}>{r.code}</div>
                            <div style={{ flex: 1, minWidth: 0 }}>
                              <div style={{ fontWeight: 600, fontSize: '15px' }}>{r.name_pl}</div>
                              <div style={{ fontSize: '12px', color: 'var(--text-tertiary)' }}>{r.name_de}</div>
                              {r.include_in_performance === false && (
                                <span style={{ display: 'inline-block', marginTop: '4px', padding: '2px 6px', borderRadius: '6px', fontSize: '11px', fontWeight: 600, color: 'var(--text-secondary)', background: 'var(--bg-secondary)' }}>{t('admin.stationExcludedFromPerformance')}</span>
                              )}
                            </div>
                            <button
                              type="button"
                              title={t('admin.duplicateStation')}
                              onClick={(e) => { e.stopPropagation(); setModal({ duplicateFrom: r }); }}
                              style={{ background: 'rgba(0,0,0,0.05)', color: 'var(--text-secondary)', border: 'none', borderRadius: '8px', padding: '6px 10px', fontSize: '12px', fontWeight: 600, cursor: 'pointer' }}
                            >
                              {t('admin.duplicate')}
                            </button>
                          </div>
                        )}
                      </Draggable>
                    ))}
                    {droppableProvided.placeholder}
                  </div>
                )}
              </Droppable>
            </div>
          ))}
        </div>
      </DragDropContext>

      {(modal === 'new' || (modal && typeof modal === 'object')) && (
        <RoleModal
          role={modal !== 'new' && modal?.id ? modal : null}
          duplicateFrom={modal?.duplicateFrom || null}
          groups={groups}
          onClose={() => setModal(null)}
          onSave={handleSave}
          onDelete={handleDelete}
        />
      )}
    </div>
  );
}

const CONTRACT_TYPES = ['UoP', 'UZ', 'UoD', 'B2B'];
const EMPLOYMENT_STATUS = {
  current: { label: 'employmentStatusCurrent', color: '#248A3D', background: 'rgba(52,199,89,0.1)' },
  planned: { label: 'employmentStatusPlanned', color: '#8A4B08', background: 'rgba(255,149,0,0.13)' },
  ended: { label: 'employmentStatusEnded', color: '#A52F27', background: 'rgba(255,59,48,0.09)' },
};
const isDriversGroup = (groupName) => String(groupName || '').trim().toLocaleUpperCase('pl-PL') === 'KIEROWCY';
const isZd2Group = (groupName) => /^ZD\s*2$/i.test(String(groupName || '').trim());
const formatEmployeeDate = (value) => {
  const match = String(value || '').match(/^(\d{4})-(\d{2})-(\d{2})$/);
  return match ? `${match[3]}.${match[2]}.${match[1]}` : value;
};

function EmployeeModal({ employee, groups, monthLabel, monthStart, onClose, onSave, onSaveProfile, onRehire }) {
  const { t } = useTranslation();
  const isNew = !employee;
  const isRehire = Boolean(employee?.__rehire);
  const isProfileOnly = Boolean(employee?.__profileOnly);
  const employmentToday = calendarTodayYmd();
  const previousLastWorkingOn = employee?.employment_last_working_on;
  const profileIsFormerEmployee = isProfileOnly && Boolean(previousLastWorkingOn && previousLastWorkingOn < employmentToday);
  const [name, setName] = useState(employee?.name || '');
  const [groupName, setGroupName] = useState(employee?.group_name || (groups[0]?.name || ''));
  const [contractType, setContractType] = useState(employee?.contract_type || 'UoP');
  const [defaultStart, setDefaultStart] = useState(employee?.default_start || '7');
  const [defaultEnd, setDefaultEnd] = useState(employee?.default_end || '15');
  const [active, setActive] = useState(employee?.active !== false);
  const [employmentStartedOn, setEmploymentStartedOn] = useState(isRehire ? monthStart : (employee?.employment_started_on || employmentToday));
  const [openEnded, setOpenEnded] = useState(isRehire || !previousLastWorkingOn);
  const [employmentLastWorkingOn, setEmploymentLastWorkingOn] = useState(isRehire ? '' : (employee?.employment_last_working_on || ''));
  const [driverCardRequired, setDriverCardRequired] = useState(Boolean(employee?.driver_card_required));
  const [driverCardLastDownloadedOn, setDriverCardLastDownloadedOn] = useState(employee?.driver_card_last_downloaded_on || '');
  const [saving, setSaving] = useState(false);
  const driverGroupSelected = isDriversGroup(groupName);
  const lastWorkingOn = openEnded ? null : employmentLastWorkingOn;
  const employmentDatesValid = Boolean(employmentStartedOn && (openEnded || (lastWorkingOn && lastWorkingOn >= employmentStartedOn)));
  const employmentStatus = employmentDatesValid && lastWorkingOn
    ? EMPLOYMENT_STATUS[lastWorkingOn < employmentToday ? 'ended' : 'planned']
    : EMPLOYMENT_STATUS.current;

  const handleSave = async () => {
    if (!name.trim() || !employmentDatesValid) return;
    setSaving(true);
    const payload = {
      id: employee?.id,
      name: name.trim(),
      group_name: groupName,
      contract_type: contractType,
      default_start: defaultStart,
      default_end: defaultEnd,
      active,
      employment_started_on: employmentStartedOn,
      currently_employed: openEnded,
      employment_last_working_on: lastWorkingOn,
      driver_card_required: driverGroupSelected && driverCardRequired,
      driver_card_last_downloaded_on: driverCardLastDownloadedOn,
    };
    if (isRehire) await onRehire(payload);
    else if (isProfileOnly) await onSaveProfile(payload);
    else await onSave(payload);
    setSaving(false);
  };

  const grpColor = groups.find(g => g.name === groupName)?.color || '#455a64';

  return (
    <div className="ap-overlay" style={{ display: 'flex' }} onClick={onClose}>
      <div className="ap-sheet" onClick={e => e.stopPropagation()}>
        <div className="ap-handle" />
        <div className="ap-content">
          <div style={{ display: 'flex', alignItems: 'center', gap: '12px', marginBottom: '6px' }}>
            <div style={{ width: '44px', height: '44px', borderRadius: '12px', background: `linear-gradient(145deg, ${grpColor}, ${grpColor}cc)`, display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: '20px', flexShrink: 0 }}>👤</div>
            <div className="ap-title" style={{ textAlign: 'left', fontSize: '19px' }}>{isNew ? t('admin.newEmployee') : isRehire ? t('admin.restoreEmployee') : t('admin.editEmployee')}</div>
          </div>
          <div style={{ fontSize: '12px', color: 'var(--text-tertiary)', marginBottom: '18px' }}>
            {isProfileOnly ? t('admin.employeeProfileHint') : t('admin.employeeMonthHint', { month: monthLabel })}
          </div>

          <div style={LABEL_STYLE}>{t('admin.employeeName')}</div>
          <input className="ap-input" aria-label={t('admin.employeeName')} value={name} onChange={e => setName(e.target.value)} placeholder={t('admin.employeeNamePlaceholder')} style={{ marginBottom: '12px' }} autoFocus />

          <div style={LABEL_STYLE}>{isProfileOnly ? t('admin.defaultGroup') : t('admin.groupThisMonth')}</div>
          <select className="ap-input" aria-label={t(isProfileOnly ? 'admin.defaultGroup' : 'admin.groupThisMonth')} value={groupName} onChange={e => setGroupName(e.target.value)} style={{ marginBottom: '12px' }}>
            {groups.map(g => <option key={g.id} value={g.name}>{g.name}</option>)}
          </select>

          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: '10px', marginBottom: '12px' }}>
            <div>
              <div style={LABEL_STYLE}>{t('admin.contract')}</div>
              <select className="ap-input" aria-label={t('admin.contract')} value={contractType} onChange={e => setContractType(e.target.value)}>
                {CONTRACT_TYPES.map(t => <option key={t} value={t}>{t}</option>)}
              </select>
            </div>
            <div>
              <div style={LABEL_STYLE}>{isProfileOnly ? t('admin.defaultStart') : t('admin.startThisMonth')}</div>
              <input className="ap-input" aria-label={t(isProfileOnly ? 'admin.defaultStart' : 'admin.startThisMonth')} value={defaultStart} onChange={e => setDefaultStart(e.target.value)} placeholder="7" />
            </div>
            <div>
              <div style={LABEL_STYLE}>{isProfileOnly ? t('admin.defaultEnd') : t('admin.endThisMonth')}</div>
              <input className="ap-input" aria-label={t(isProfileOnly ? 'admin.defaultEnd' : 'admin.endThisMonth')} value={defaultEnd} onChange={e => setDefaultEnd(e.target.value)} placeholder="15" />
            </div>
          </div>

          <fieldset style={{ border: '1px solid var(--border)', borderRadius: '12px', padding: '12px', margin: '0 0 18px', background: 'var(--bg-secondary)' }}>
            <legend style={{ padding: '0 6px', fontSize: '12px', fontWeight: 750, color: 'var(--text-primary)' }}>
              {t('admin.employmentPeriod')}
            </legend>
            <div
              role="status"
              style={{ display: 'inline-flex', alignItems: 'center', gap: '6px', minHeight: '28px', marginBottom: '10px', padding: '4px 9px', borderRadius: '999px', background: employmentStatus.background, color: employmentStatus.color, fontSize: '11px', fontWeight: 750 }}
            >
              <span aria-hidden="true" style={{ width: '7px', height: '7px', borderRadius: '50%', background: 'currentColor' }} />
              {t(`admin.${employmentStatus.label}`)}
            </div>
            <div style={{ display: 'grid', gridTemplateColumns: openEnded ? '1fr' : '1fr 1fr', gap: '10px' }}>
              <label style={{ display: 'block' }}>
                <span style={LABEL_STYLE}>{t('admin.employedSince')}</span>
                <input className="ap-input" type="date" value={employmentStartedOn} onChange={event => setEmploymentStartedOn(event.target.value)} />
              </label>
              {!openEnded && (
                <label style={{ display: 'block' }}>
                  <span style={LABEL_STYLE}>{t('admin.lastWorkingDay')}</span>
                  <input className="ap-input" type="date" min={employmentStartedOn || undefined} value={employmentLastWorkingOn} onChange={event => setEmploymentLastWorkingOn(event.target.value)} />
                </label>
              )}
            </div>
            <label style={{ display: 'flex', alignItems: 'center', gap: '10px', minHeight: '44px', marginTop: '8px', fontSize: '13px', fontWeight: 650, cursor: isRehire || profileIsFormerEmployee ? 'default' : 'pointer' }}>
              <input
                type="checkbox"
                checked={openEnded}
                disabled={isRehire || profileIsFormerEmployee}
                onChange={event => setOpenEnded(event.target.checked)}
                style={{ width: '18px', height: '18px' }}
              />
              <span>
                <span style={{ display: 'block', color: openEnded ? '#248A3D' : 'var(--text-primary)' }}>{t('admin.currentlyEmployed')}</span>
                <span style={{ display: 'block', marginTop: '2px', fontSize: '11px', fontWeight: 400, lineHeight: 1.35, color: 'var(--text-tertiary)' }}>
                  {profileIsFormerEmployee ? t('admin.restoreUsingActionHint') : openEnded ? t('admin.currentlyEmployedHint') : t('admin.endedEmploymentHint')}
                </span>
              </span>
            </label>
            {!employmentDatesValid && (
              <div role="alert" style={{ marginTop: '6px', fontSize: '11px', lineHeight: 1.35, color: '#A52F27' }}>{t('admin.invalidEmploymentDates')}</div>
            )}
          </fieldset>

          {isRehire ? (
            <div role="status" style={{ display: 'flex', alignItems: 'flex-start', gap: '10px', marginBottom: '18px', padding: '10px 12px', border: '1px solid rgba(52,199,89,0.28)', borderRadius: '10px', background: 'rgba(52,199,89,0.08)' }}>
              <CheckCircle2 size={18} style={{ color: '#248A3D', flexShrink: 0, marginTop: '1px' }} aria-hidden="true" />
              <span style={{ fontSize: '12px', lineHeight: 1.4, color: 'var(--text-secondary)' }}>{t('admin.restoreEmployeeHint', { month: monthLabel })}</span>
            </div>
          ) : !isProfileOnly ? (
            <fieldset style={{ border: '1px solid var(--border)', borderRadius: '12px', padding: '10px 12px', margin: '0 0 18px', background: 'var(--bg-secondary)' }}>
              <legend style={{ padding: '0 6px', fontSize: '12px', fontWeight: 750, color: 'var(--text-primary)' }}>
                {t('admin.monthSchedule', { month: monthLabel })}
              </legend>
              <label style={{ display: 'flex', alignItems: 'center', gap: '10px', minHeight: '44px', fontSize: '13px', fontWeight: 650, cursor: 'pointer' }}>
                <input type="checkbox" checked={active} onChange={e => setActive(e.target.checked)} style={{ width: '18px', height: '18px' }} />
                <span>
                  <span style={{ display: 'block', color: active ? '#248A3D' : 'var(--text-primary)' }}>{t('admin.activeThisMonth')}</span>
                  <span style={{ display: 'block', marginTop: '2px', fontSize: '11px', fontWeight: 400, lineHeight: 1.35, color: 'var(--text-tertiary)' }}>
                    {active ? t('admin.activeThisMonthHint') : t('admin.inactiveThisMonthHint')}
                  </span>
                </span>
              </label>
            </fieldset>
          ) : null}

          {driverGroupSelected && <fieldset style={{ border: '1px solid var(--border)', borderRadius: '12px', padding: '12px', margin: '0 0 18px', background: 'var(--bg-secondary)' }}>
            <legend style={{ padding: '0 6px', fontSize: '12px', fontWeight: 750, color: 'var(--text-primary)' }}>
              {t('admin.driverCard.title')}
            </legend>
            <div style={{ display: 'flex', alignItems: 'center', gap: '10px', marginBottom: driverCardRequired ? '12px' : 0 }}>
              <CreditCard size={18} style={{ color: driverCardRequired ? '#B45309' : 'var(--text-tertiary)', flexShrink: 0 }} aria-hidden="true" />
              <div style={{ flex: 1, minWidth: 0 }}>
                <div style={{ fontSize: '13px', fontWeight: 650, color: 'var(--text-primary)' }}>{t('admin.driverCard.usesCard')}</div>
                <div style={{ fontSize: '11px', color: 'var(--text-tertiary)', marginTop: '2px', lineHeight: 1.35 }}>{t('admin.driverCard.hint')}</div>
              </div>
              <div role="radiogroup" aria-label={t('admin.driverCard.usesCard')} style={{ display: 'inline-flex', padding: '2px', borderRadius: '9px', background: 'rgba(0,0,0,0.06)' }}>
                {[false, true].map(value => (
                  <button
                    key={String(value)}
                    type="button"
                    role="radio"
                    aria-checked={driverCardRequired === value}
                    onClick={() => setDriverCardRequired(value)}
                    style={{
                      minWidth: '44px', minHeight: '34px', padding: '6px 10px', border: 0, borderRadius: '7px', cursor: 'pointer',
                      background: driverCardRequired === value ? 'var(--bg-card-solid)' : 'transparent',
                      color: driverCardRequired === value ? 'var(--text-primary)' : 'var(--text-tertiary)',
                      boxShadow: driverCardRequired === value ? 'var(--shadow-sm)' : 'none', fontSize: '12px', fontWeight: 700,
                    }}
                  >
                    {value ? t('common.yes') : t('common.no')}
                  </button>
                ))}
              </div>
            </div>
            {driverCardRequired && (
              <label style={{ display: 'block' }}>
                <span style={LABEL_STYLE}>{t('admin.driverCard.lastDownload')}</span>
                <input
                  className="ap-input"
                  type="date"
                  max={todayKey()}
                  value={driverCardLastDownloadedOn}
                  onChange={event => setDriverCardLastDownloadedOn(event.target.value)}
                />
                <span style={{ display: 'block', marginTop: '6px', fontSize: '11px', lineHeight: 1.35, color: driverCardLastDownloadedOn ? 'var(--text-tertiary)' : '#B45309' }}>
                  {driverCardLastDownloadedOn ? t('admin.driverCard.reminderHint') : t('admin.driverCard.missingDate')}
                </span>
              </label>
            )}
          </fieldset>}

          <div className="ap-btn-group">
            <button className="ap-btn ap-btn-primary" onClick={handleSave} disabled={saving || !name.trim() || !employmentDatesValid}>{saving ? t('common.saving') : isRehire ? t('admin.restoreFromMonth') : t('common.save')}</button>
            <button className="ap-btn ap-btn-secondary" onClick={onClose} disabled={saving}>{t('common.cancel')}</button>
          </div>
        </div>
      </div>
    </div>
  );
}

function EmployeesSection() {
  const { t } = useTranslation();
  const { sessionToken } = useAuth();
  const [allEmployees, setAllEmployees] = useState([]); // globalna lista (do dodawania istniejących)
  const [roster, setRoster] = useState([]);             // skład wybranego miesiąca (z nieaktywnymi)
  const [groups, setGroups] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [modal, setModal] = useState(null);             // null | 'new' | employee obj
  const [showAdd, setShowAdd] = useState(false);
  const now = new Date();
  const [cur, setCur] = useState({ year: now.getFullYear(), month: now.getMonth() + 1 });

  const monthLabel = `${monthNames()[cur.month - 1]} ${cur.year}`;
  const atMinMonth = cur.year === 2026 && cur.month === 1; // start: styczeń 2026
  const shiftMonth = (delta) => setCur(c => {
    const m0 = c.month - 1 + delta;
    const ny = c.year + Math.floor(m0 / 12);
    const nm = ((m0 % 12) + 12) % 12 + 1;
    if (ny < 2026) return c; // nie cofamy przed styczeń 2026
    return { year: ny, month: nm };
  });

  const fetchAll = useCallback(async () => {
    setLoading(true);
    try {
      const data = await withRetry(
        () => getAdminEmployeesData(sessionToken, cur.year, cur.month),
        { label: t('admin.employees') }
      );
      const employees = data?.employees || [];
      const employeeById = new Map(employees.map(employee => [employee.id, employee]));
      setAllEmployees(employees);
      setGroups(data?.groups || []);
      setRoster((data?.roster || []).map(employee => ({ ...employeeById.get(employee.id), ...employee })));
      setError(null);
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  }, [cur.year, cur.month, sessionToken, t]);

  useEffect(() => { fetchAll(); }, [fetchAll]);

  const saveEmploymentProfile = async (employeeId, employmentStartedOn, currentlyEmployed, employmentLastWorkingOn) => {
    const { data, error } = await supabase.rpc('admin_save_employee_employment_profile', {
      p_session_token: sessionToken,
      p_employee_id: employeeId,
      p_started_on: employmentStartedOn,
      p_currently_employed: currentlyEmployed,
      p_last_working_on: employmentLastWorkingOn || null,
    });
    if (error || data?.error) throw new Error(error?.message || data.error);
  };

  const handleSave = async ({ id, name, group_name, contract_type, default_start, default_end, active, employment_started_on, currently_employed, employment_last_working_on, driver_card_required, driver_card_last_downloaded_on }) => {
    const maxOrder = allEmployees.length > 0 ? Math.max(...allEmployees.map(e => e.sort_order || 0)) : 0;
    const sort = id ? (roster.find(r => r.id === id)?.sort_order ?? 0) : maxOrder + 1;
    const { data, error } = await supabase.rpc('admin_save_employee', {
      p_session_token: sessionToken,
      p_employee_id: id || null,
      p_year: cur.year,
      p_month: cur.month,
      p_name: name,
      p_group_name: group_name,
      p_contract_type: contract_type,
      p_default_start: default_start,
      p_default_end: default_end,
      p_active: active,
      p_sort_order: sort,
    });
    if (error || data?.error) {
      toastError(t('admin.errSaveEmployee') + ' ' + (error?.message || data.error));
      return;
    }
    const savedEmployeeId = data?.id || id;
    try {
      await saveEmploymentProfile(
        savedEmployeeId,
        employment_started_on,
        currently_employed,
        employment_last_working_on
      );
      await saveDriverCardSettings(
        sessionToken,
        savedEmployeeId,
        driver_card_required,
        driver_card_last_downloaded_on,
        cur.year,
        cur.month
      );
    } catch (driverCardError) {
      toastError(t('admin.errSaveEmployee') + ' ' + driverCardError.message);
      setModal(null);
      fetchAll();
      return;
    }
    setModal(null);
    fetchAll();
  };

  const handleSaveProfile = async ({ id, name, group_name, contract_type, default_start, default_end, employment_started_on, currently_employed, employment_last_working_on, driver_card_required, driver_card_last_downloaded_on }) => {
    const { data, error } = await supabase.rpc('admin_update_employee_profile', {
      p_session_token: sessionToken,
      p_employee_id: id,
      p_name: name,
      p_group_name: group_name,
      p_contract_type: contract_type,
      p_default_start: default_start,
      p_default_end: default_end,
    });
    if (error || data?.error) {
      toastError(t('admin.errSaveEmployee') + ' ' + (error?.message || data.error));
      return;
    }
    try {
      await saveEmploymentProfile(
        id,
        employment_started_on,
        currently_employed,
        employment_last_working_on
      );
      await saveDriverCardSettings(
        sessionToken,
        id,
        driver_card_required,
        driver_card_last_downloaded_on,
        cur.year,
        cur.month
      );
    } catch (profileError) {
      toastError(t('admin.errSaveEmployee') + ' ' + profileError.message);
      return;
    }
    setModal(null);
    fetchAll();
  };

  // Dodaj istniejącego pracownika do tego miesiąca
  const handleAddExisting = async (emp) => {
    const maxOrder = roster.length > 0 ? Math.max(...roster.map(r => r.sort_order || 0)) : 0;
    const { data, error } = await supabase.rpc('admin_add_employee_to_month', {
      p_session_token: sessionToken,
      p_employee_id: emp.id,
      p_year: cur.year,
      p_month: cur.month,
      p_group_name: emp.group_name,
      p_sort_order: emp.sort_order ?? maxOrder + 1,
    });
    if (error || data?.error) {
      toastError(t('admin.errAddToMonth') + ' ' + (error?.message || data.error));
      return;
    }
    setShowAdd(false);
    fetchAll();
  };

  const handleRehire = async ({ id, group_name, default_start, default_end, employment_started_on, currently_employed, employment_last_working_on, driver_card_required, driver_card_last_downloaded_on }) => {
    const maxOrder = roster.length > 0 ? Math.max(...roster.map(employee => employee.sort_order || 0)) : 0;
    const { data, error } = await supabase.rpc('admin_rehire_employee_from_month', {
      p_session_token: sessionToken,
      p_employee_id: id,
      p_year: cur.year,
      p_month: cur.month,
      p_group_name: group_name,
      p_default_start: default_start,
      p_default_end: default_end,
      p_sort_order: maxOrder + 1,
    });
    if (error || data?.error) {
      toastError(t('admin.errRestoreEmployment') + ' ' + (error?.message || data.error));
      return;
    }
    try {
      await saveEmploymentProfile(
        id,
        employment_started_on,
        currently_employed,
        employment_last_working_on
      );
      await saveDriverCardSettings(
        sessionToken,
        id,
        driver_card_required,
        driver_card_last_downloaded_on,
        cur.year,
        cur.month
      );
    } catch (driverCardError) {
      toastError(t('admin.errSaveEmployee') + ' ' + driverCardError.message);
    }
    setModal(null);
    setShowAdd(false);
    fetchAll();
  };

  if (loading) return <div style={{ color: 'var(--text-tertiary)', fontSize: '13px', padding: '12px 0' }}>{t('common.loading')}</div>;
  if (error) return <DataError onRetry={fetchAll} error={error} />;

  const rosterIds = new Set(roster.map(r => r.id));
  const employmentToday = calendarTodayYmd();
  const selectedMonthStart = `${cur.year}-${String(cur.month).padStart(2, '0')}-01`;
  const nextMonthYear = cur.month === 12 ? cur.year + 1 : cur.year;
  const nextMonth = cur.month === 12 ? 1 : cur.month + 1;
  const selectedMonthEndExclusive = `${nextMonthYear}-${String(nextMonth).padStart(2, '0')}-01`;
  const notInMonth = allEmployees.filter(e => (
    !rosterIds.has(e.id)
    && (!e.employment_ended_on || e.employment_ended_on >= selectedMonthEndExclusive)
  ));
  const formerByMonthEnd = allEmployees.filter(e => (
    !rosterIds.has(e.id)
    && e.employment_ended_on
    && e.employment_ended_on < selectedMonthEndExclusive
  ));

  const groupedEmps = groups.map(g => ({ g: g.name, color: g.color, members: roster.filter(e => e.group_name === g.name) }))
    .filter(({ members }) => members.length > 0);
  const extraGroups = [...new Set(roster.map(e => e.group_name))].filter(name => !groups.find(g => g.name === name));
  extraGroups.forEach(name => groupedEmps.push({ g: name, color: '#455a64', members: roster.filter(e => e.group_name === name) }));
  const zd2Group = groupedEmps.find(({ g }) => isZd2Group(g));
  const otherEmployeeGroups = groupedEmps.filter(({ g }) => !isZd2Group(g));

  const renderEmployeeGroup = ({ g, color, members }) => (
    <section key={g} className="employee-group-card" aria-labelledby={`employee-group-${g.replace(/\s+/g, '-').toLowerCase()}`}>
      <div className="employee-group-header" style={{ background: color }}>
        <span id={`employee-group-${g.replace(/\s+/g, '-').toLowerCase()}`}>{g}</span>
        <span className="employee-group-count" aria-label={t('admin.groupEmployeeCount', { count: members.length })}>{members.length}</span>
      </div>
      <div className="employee-group-list" style={{ borderColor: `${color}40` }}>
        {members.map((employee) => (
          <button
            key={employee.id}
            type="button"
            className={`employee-group-row ${employee.active ? '' : 'is-inactive'}`}
            onClick={() => setModal(employee)}
          >
            <span className="employee-group-person">
              <span className="employee-group-name">{employee.name}</span>
              {!employee.active && <span className="employee-group-inactive">{t('admin.inactive')}</span>}
            </span>
            <span className={`employee-contract-badge ${employee.contract_type === 'UoP' ? 'is-uop' : 'is-other'}`}>{employee.contract_type}</span>
            {employee.driver_card_required && isDriversGroup(employee.group_name) && (
              <span title={t('admin.driverCard.enabled')} className="employee-driver-card-badge">
                <CreditCard size={12} aria-hidden="true" /> {t('admin.driverCard.short')}
              </span>
            )}
            <span className="employee-group-hours">{employee.default_start}–{employee.default_end}</span>
          </button>
        ))}
      </div>
    </section>
  );

  return (
    <div>
      {/* Wybór miesiąca */}
      <div style={{ display: 'flex', alignItems: 'center', gap: '10px', marginBottom: '14px', background: 'var(--bg-card)', border: '1px solid var(--border)', borderRadius: '12px', padding: '8px 10px' }}>
        <button onClick={() => shiftMonth(-1)} disabled={atMinMonth} style={{ background: 'var(--bg-secondary)', border: '1px solid var(--border)', borderRadius: '8px', padding: '6px 12px', cursor: atMinMonth ? 'not-allowed' : 'pointer', opacity: atMinMonth ? 0.4 : 1, fontWeight: 700 }}>‹</button>
        <div style={{ flex: 1, textAlign: 'center', fontWeight: 700, fontSize: '15px' }}>{monthLabel}</div>
        <button onClick={() => shiftMonth(1)} style={{ background: 'var(--bg-secondary)', border: '1px solid var(--border)', borderRadius: '8px', padding: '6px 12px', cursor: 'pointer', fontWeight: 700 }}>›</button>
      </div>

      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '16px' }}>
        <div style={{ fontSize: '17px', fontWeight: 700 }}>{t('admin.employeesInMonth', { count: roster.filter(e => e.active).length })}</div>
        <div style={{ display: 'flex', gap: '8px' }}>
          {(notInMonth.length > 0 || formerByMonthEnd.length > 0) && (
            <button onClick={() => setShowAdd(s => !s)} style={{ background: 'var(--bg-secondary)', color: 'var(--text-primary)', border: '1px solid var(--border)', borderRadius: '10px', padding: '8px 12px', fontSize: '13px', fontWeight: 600, cursor: 'pointer' }}>{t('admin.addExisting')}</button>
          )}
          <button onClick={() => setModal('new')} style={{ background: 'var(--accent)', color: '#fff', border: 'none', borderRadius: '10px', padding: '8px 14px', fontSize: '13px', fontWeight: 600, cursor: 'pointer' }}>{t('admin.addNew')}</button>
        </div>
      </div>

      {/* Dodaj istniejącego do miesiąca */}
      {showAdd && (
        <div style={{ marginBottom: '14px', border: '1px solid var(--border)', borderRadius: '12px', overflow: 'hidden' }}>
          <div style={{ padding: '8px 12px', fontSize: '12px', fontWeight: 700, color: 'var(--text-tertiary)', background: 'var(--bg-secondary)' }}>{t('admin.addToMonth', { month: monthLabel })}</div>
          {notInMonth.map((employee, index) => (
            <div key={employee.id} style={{ display: 'flex', alignItems: 'center', gap: '8px', padding: '5px 8px 5px 12px', background: index % 2 === 0 ? 'var(--bg-card)' : 'var(--bg-secondary)' }}>
              <button
                type="button"
                onClick={() => setModal({ ...employee, __profileOnly: true })}
                style={{ flex: 1, minWidth: 0, minHeight: '44px', display: 'flex', alignItems: 'center', gap: '8px', padding: 0, border: 0, background: 'transparent', color: 'var(--text-primary)', textAlign: 'left', cursor: 'pointer' }}
                aria-label={t('admin.openEmployeeSettings', { name: employee.name })}
              >
                <span style={{ flex: 1, fontSize: '14px', fontWeight: 600 }}>{employee.name}</span>
                <span style={{ fontSize: '11px', color: 'var(--text-tertiary)' }}>{employee.group_name}</span>
              </button>
              <button
                type="button"
                onClick={() => handleAddExisting(employee)}
                style={{ minHeight: '36px', padding: '6px 10px', border: '1px solid rgba(10,132,255,0.22)', borderRadius: '8px', background: 'rgba(10,132,255,0.08)', color: 'var(--accent)', fontSize: '12px', fontWeight: 750, cursor: 'pointer' }}
              >
                {t('admin.addSmall')}
              </button>
            </div>
          ))}
          {formerByMonthEnd.length > 0 && (
            <>
              <div style={{ padding: '8px 12px', fontSize: '11px', fontWeight: 750, color: 'var(--text-tertiary)', background: 'var(--bg-secondary)', borderTop: notInMonth.length > 0 ? '1px solid var(--border)' : 0 }}>{t('admin.formerEmployees')}</div>
              {formerByMonthEnd.map((employee, index) => (
                <div key={employee.id} style={{ display: 'flex', alignItems: 'center', gap: '8px', padding: '5px 8px 5px 12px', borderTop: index > 0 ? '1px solid var(--border)' : 0, background: 'var(--bg-card)' }}>
                  <button
                    type="button"
                    onClick={() => setModal({ ...employee, __profileOnly: true })}
                    style={{ flex: 1, minWidth: 0, minHeight: '44px', display: 'flex', alignItems: 'center', gap: '8px', padding: 0, border: 0, background: 'transparent', color: 'var(--text-primary)', textAlign: 'left', cursor: 'pointer' }}
                    aria-label={t('admin.openEmployeeSettings', { name: employee.name })}
                  >
                    <span style={{ flex: 1, fontSize: '14px', fontWeight: 600 }}>{employee.name}</span>
                    <span style={{ fontSize: '11px', color: '#A52F27', fontWeight: 650 }}>{t('admin.lastWorkedOn', { date: formatEmployeeDate(employee.employment_last_working_on) })}</span>
                  </button>
                  {employee.employment_last_working_on && employee.employment_last_working_on < employmentToday && (
                    <button
                      type="button"
                      onClick={() => setModal({ ...employee, __rehire: true })}
                      style={{ minHeight: '36px', padding: '6px 10px', border: '1px solid rgba(52,199,89,0.28)', borderRadius: '8px', background: 'rgba(52,199,89,0.08)', color: '#248A3D', fontSize: '12px', fontWeight: 750, cursor: 'pointer' }}
                    >
                      {t('admin.restoreSmall')}
                    </button>
                  )}
                </div>
              ))}
            </>
          )}
        </div>
      )}

      <div className={`employee-groups-layout ${zd2Group && otherEmployeeGroups.length > 0 ? 'has-zd2' : ''}`}>
        <div className="employee-groups-column employee-groups-secondary">
          {otherEmployeeGroups.map(renderEmployeeGroup)}
        </div>
        {zd2Group && (
          <div className="employee-groups-column employee-groups-zd2">
            {renderEmployeeGroup(zd2Group)}
          </div>
        )}
      </div>

      {(modal === 'new' || (modal && typeof modal === 'object')) && (
        <EmployeeModal
          employee={modal === 'new' ? null : modal}
          groups={groups}
          monthLabel={monthLabel}
          monthStart={selectedMonthStart}
          onClose={() => setModal(null)}
          onSave={handleSave}
          onSaveProfile={handleSaveProfile}
          onRehire={handleRehire}
        />
      )}
    </div>
  );
}

export function WorkScheduleSettings() {
  const { t } = useTranslation();
  const { isAdmin } = useAuth();
  const [tab, setTab] = useState('employees');

  if (!isAdmin) {
    return <div style={{ padding: '40px', textAlign: 'center' }}>{t('admin.noAccess')}</div>;
  }

  const tabs = [
    ['employees', t('admin.employees')],
    ['groups', t('admin.groups')],
    ['roles', t('admin.stations')],
  ];

  return (
    <div className="work-schedule-settings">
      <div className="work-schedule-settings-tabs" role="tablist" aria-label={t('workSchedule.settingsSelector')}>
        {tabs.map(([key, label]) => (
          <button
            key={key}
            type="button"
            role="tab"
            id={`work-schedule-settings-tab-${key}`}
            aria-controls="work-schedule-settings-content"
            aria-selected={tab === key}
            tabIndex={tab === key ? 0 : -1}
            className={tab === key ? 'active' : ''}
            onClick={() => setTab(key)}
          >
            {label}
          </button>
        ))}
      </div>

      <div
        id="work-schedule-settings-content"
        className="work-schedule-settings-content"
        role="tabpanel"
        aria-labelledby={`work-schedule-settings-tab-${tab}`}
      >
        {tab === 'employees' && <EmployeesSection />}
        {tab === 'groups' && <GroupsSection />}
        {tab === 'roles' && <RolesSection />}
      </div>
    </div>
  );
}

const ACTION_COLORS = {
  added: '#34C759',
  edited: '#FF9500',
  done: '#007AFF',
  undone: '#FF3B30',
  deleted: '#FF3B30',
  delivered: '#34C759',
  trip_start: '#5856D6',
  trip_end: '#5856D6',
  work_time_submitted: '#B45309',
  work_time_approved: '#15803D',
  work_time_rejected: '#C24135',
  login_success: '#15803D',
  login_failed: '#C24135',
  password_changed: '#B45309',
  session_revoked: '#C24135',
  impersonation_started: '#5856D6',
  client_merged: '#5856D6',
};

const LOGS_PAGE_SIZE = 50;

function formatAuditValue(value, redactedLabel) {
  if (value === undefined || value === null || value === '') return '—';
  if (value === '[REDACTED]') return redactedLabel;
  if (typeof value === 'boolean') return value ? '✓' : '✕';
  if (typeof value === 'object') return JSON.stringify(value);
  return String(value);
}

function AuditChanges({ metadata }) {
  const { t } = useTranslation();
  const [open, setOpen] = useState(false);
  const fields = Array.isArray(metadata?.changed_fields) ? metadata.changed_fields : [];
  if (fields.length === 0) return null;
  const before = metadata?.before || {};
  const after = metadata?.after || {};
  return (
    <div style={{ marginTop: '7px' }}>
      <button type="button" aria-expanded={open} onClick={() => setOpen(value => !value)} style={{ border: 0, background: 'transparent', color: 'var(--accent)', padding: 0, fontSize: '10px', fontWeight: 750, cursor: 'pointer' }}>
        {open ? t('admin.hideLogChanges') : t('admin.showLogChanges', { count: fields.length })}
      </button>
      {open && (
        <div style={{ marginTop: '6px', display: 'flex', flexDirection: 'column', gap: '4px' }}>
          {fields.map(field => {
            const isPassword = field === 'password';
            return (
              <div key={field} style={{ display: 'grid', gridTemplateColumns: 'minmax(90px,.8fr) minmax(70px,1fr) auto minmax(70px,1fr)', gap: '6px', alignItems: 'start', fontSize: '10px', padding: '5px 7px', borderRadius: '7px', background: 'var(--bg-tertiary)' }}>
                <span style={{ fontWeight: 700, color: 'var(--text-secondary)', overflowWrap: 'anywhere' }}>{t(`auditFields.${field}`, { defaultValue: field })}</span>
                <span style={{ color: 'var(--text-tertiary)', overflowWrap: 'anywhere' }}>{isPassword ? t('admin.redactedValue') : formatAuditValue(before[field], t('admin.redactedValue'))}</span>
                <span style={{ color: 'var(--text-quaternary)' }}>→</span>
                <span style={{ color: 'var(--text-primary)', fontWeight: 650, overflowWrap: 'anywhere' }}>{isPassword ? t('admin.changedSecurely') : formatAuditValue(after[field], t('admin.redactedValue'))}</span>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}

function auditActionLabel(t, i18n, action) {
  if (i18n.exists(`logActions.${action}`)) return t(`logActions.${action}`);
  const match = String(action || '').match(/^(.*)_(created|updated|deleted)$/);
  if (!match) return action || '—';
  return `${t(`auditOperations.${match[2]}`)} · ${t(`auditEntities.${match[1]}`, { defaultValue: match[1] })}`;
}

function LogsSection() {
  const { t, i18n } = useTranslation();
  const { sessionToken } = useAuth();
  const [logs, setLogs] = useState([]);
  const [loading, setLoading] = useState(true);
  const [page, setPage] = useState(0);
  const [total, setTotal] = useState(0);
  const [error, setError] = useState(null);
  const [category, setCategory] = useState('');
  const [draftSearch, setDraftSearch] = useState('');
  const [search, setSearch] = useState('');

  useEffect(() => {
    setLoading(true);
    const from = page * LOGS_PAGE_SIZE;
    getLogsPage(sessionToken, { limit: LOGS_PAGE_SIZE, offset: from, category, search })
      .then(data => {
        setError(null);
        setLogs(data.logs || []);
        if (typeof data.total === 'number') setTotal(data.total);
      })
      .catch(error => {
        setError(error.message);
        setLogs([]);
      })
      .finally(() => setLoading(false));
  }, [page, sessionToken, category, search]);

  const totalPages = Math.max(1, Math.ceil(total / LOGS_PAGE_SIZE));

  const fmt = (iso) => {
    if (!iso) return '';
    const d = new Date(iso);
    return d.toLocaleDateString(currentLocale(), { day: '2-digit', month: '2-digit' })
      + ' ' + d.toLocaleTimeString(currentLocale(), { hour: '2-digit', minute: '2-digit' });
  };

  const metadataSummary = (metadata) => {
    if (!metadata || typeof metadata !== 'object') return '';
    const parts = [];
    if (metadata.work_date) parts.push(metadata.work_date);
    if (metadata.work_start && metadata.work_end) parts.push(`${metadata.work_start}-${metadata.work_end}`);
    if (metadata.work_minutes) parts.push(`${Math.floor(metadata.work_minutes / 60)} h ${metadata.work_minutes % 60 ? `${metadata.work_minutes % 60} min` : ''}`.trim());
    if (metadata.note) parts.push(metadata.note);
    return parts.join(' · ');
  };

  if (loading) return <div style={{ color: 'var(--text-tertiary)', fontSize: '13px', padding: '12px 0' }}>{t('admin.loadingLogs')}</div>;
  if (error) return <div style={{ color: 'var(--accent-red)', fontSize: '13px', padding: '12px 0' }}>{t('admin.errLoadingLogs')} {error}</div>;
  return (
    <div>
      <form onSubmit={event => { event.preventDefault(); setPage(0); setSearch(draftSearch.trim()); }} style={{ display: 'flex', flexWrap: 'wrap', gap: '7px', marginBottom: '10px' }}>
        <select value={category} onChange={event => { setPage(0); setCategory(event.target.value); }} aria-label={t('admin.logCategoryFilter')} style={{ minWidth: '145px', padding: '7px 9px', border: '1px solid var(--border)', borderRadius: '9px', background: 'var(--bg-card-solid)', color: 'var(--text-primary)', fontSize: '12px' }}>
          <option value="">{t('admin.allLogCategories')}</option>
          {['security', 'schedule', 'routes', 'laundry', 'costs', 'settings', 'work_time', 'entries', 'general'].map(value => (
            <option key={value} value={value}>{t(`logCategories.${value}`, { defaultValue: value })}</option>
          ))}
        </select>
        <input value={draftSearch} onChange={event => setDraftSearch(event.target.value)} placeholder={t('admin.searchLogs')} aria-label={t('admin.searchLogs')} style={{ flex: '1 1 180px', minWidth: 0, padding: '7px 10px', border: '1px solid var(--border)', borderRadius: '9px', background: 'var(--bg-card-solid)', color: 'var(--text-primary)', fontSize: '12px' }} />
        <button type="submit" style={{ padding: '7px 12px', border: 0, borderRadius: '9px', background: 'var(--accent)', color: '#fff', fontWeight: 700, cursor: 'pointer', fontSize: '12px' }}>{t('common.search')}</button>
      </form>
      <div style={{ fontSize: '12px', color: 'var(--text-tertiary)', marginBottom: '8px' }}>
        {t('admin.logsCount', { count: total })}
      </div>
      {logs.length === 0 ? (
        <div style={{ color: 'var(--text-tertiary)', fontSize: '13px', padding: '12px 0' }}>{t('admin.noLogs')}</div>
      ) : <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
        {logs.map(log => {
          const color = ACTION_COLORS[log.action] || '#636366';
          const label = auditActionLabel(t, i18n, log.action);
          const category = t(`logCategories.${log.category || 'general'}`, { defaultValue: log.category || t('logCategories.general') });
          const structuredDetails = metadataSummary(log.metadata);
          return (
            <div key={log.id} style={{ background: 'var(--bg-card)', borderRadius: '10px', padding: '10px 14px', border: '1px solid var(--border)' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                <span style={{ fontSize: '11px', fontWeight: 700, color, background: color + '18', padding: '2px 7px', borderRadius: '6px', flexShrink: 0 }}>{label}</span>
                <span style={{ fontWeight: 600, fontSize: '13px', flex: 1 }}>{log.client_name || '—'}</span>
                <span style={{ fontSize: '12px', color: 'var(--text-tertiary)', flexShrink: 0 }}>{log.user_name}</span>
                <span style={{ fontSize: '11px', color: 'var(--text-quaternary)', flexShrink: 0 }}>{fmt(log.created_at)}</span>
              </div>
              {log.details && (
                <div style={{ marginTop: '5px', fontSize: '11px', color: 'var(--text-secondary)' }}>{log.details}</div>
              )}
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: '5px 10px', marginTop: '6px', fontSize: '10px', color: 'var(--text-tertiary)' }}>
                <span style={{ fontWeight: 700 }}>{category}</span>
                {log.actor_role && <span>{t('admin.logRole')}: {roleLabel(t, log.actor_role)}</span>}
                {log.entity_type && <span title={log.entity_id || undefined}>{t('admin.logObject')}: {log.entity_type}{log.entity_id ? ` #${String(log.entity_id).slice(0, 8)}` : ''}</span>}
                {log.device_label && <span>{t('admin.logDevice')}: {log.device_label}</span>}
              </div>
              {structuredDetails && <div style={{ marginTop: '4px', fontSize: '10px', color: 'var(--text-secondary)', fontFamily: 'ui-monospace, SFMono-Regular, Menlo, monospace' }}>{structuredDetails}</div>}
              <AuditChanges metadata={log.metadata} />
            </div>
          );
        })}
      </div>}
      {totalPages > 1 && (
        <div style={{ display: 'flex', gap: '8px', justifyContent: 'center', marginTop: '16px', alignItems: 'center' }}>
          <button
            onClick={() => setPage(p => Math.max(0, p - 1))}
            disabled={page === 0}
            style={{ padding: '6px 14px', borderRadius: '10px', border: '1px solid var(--border)', background: 'var(--bg-card)', cursor: page === 0 ? 'default' : 'pointer', fontWeight: 600, opacity: page === 0 ? 0.4 : 1 }}
          >‹</button>
          <span style={{ fontSize: '13px', color: 'var(--text-secondary)' }}>{page + 1} / {totalPages}</span>
          <button
            onClick={() => setPage(p => Math.min(totalPages - 1, p + 1))}
            disabled={page >= totalPages - 1}
            style={{ padding: '6px 14px', borderRadius: '10px', border: '1px solid var(--border)', background: 'var(--bg-card)', cursor: page >= totalPages - 1 ? 'default' : 'pointer', fontWeight: 600, opacity: page >= totalPages - 1 ? 0.4 : 1 }}
          >›</button>
        </div>
      )}
    </div>
  );
}

function SessionsSection() {
  const { t } = useTranslation();
  const { sessionToken } = useAuth();
  const [overview, setOverview] = useState(null);
  const [loading, setLoading] = useState(true);
  const [pruning, setPruning] = useState(false);
  const [revokingId, setRevokingId] = useState(null);
  const [error, setError] = useState(null);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const [summary, details] = await Promise.all([
        getAdminSessionOverview(sessionToken),
        getAdminSessionDetails(sessionToken),
      ]);
      setOverview({ ...summary, sessions: details?.sessions || [] });
      setError(null);
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  }, [sessionToken]);

  useEffect(() => { load(); }, [load]);

  const handlePrune = async () => {
    setPruning(true);
    try {
      const data = await pruneUserSessions(sessionToken, SESSION_KEEP_ACTIVE);
      const pruned = data?.pruned || {};
      const count = Number(pruned.expired_revoked || 0) + Number(pruned.old_active_revoked || 0);
      toastSuccess(t('admin.sessionsPruned', { count }));
      await load();
    } catch (err) {
      toastError(t('admin.errPruneSessions') + ' ' + err.message);
    } finally {
      setPruning(false);
    }
  };

  const handleRevoke = async (session) => {
    if (session.is_current_session) return;
    const label = session.name ? `${session.name} (@${session.username})` : `@${session.username}`;
    if (!window.confirm(t('admin.confirmRevokeSession', { name: label }))) return;

    setRevokingId(session.id);
    try {
      await revokeUserSession(sessionToken, session.id);
      toastSuccess(t('admin.sessionRevoked'));
      await load();
    } catch (err) {
      toastError(t('admin.errRevokeSession') + ' ' + err.message);
    } finally {
      setRevokingId(null);
    }
  };

  const fmt = (iso) => {
    if (!iso) return t('admin.neverSeen');
    const d = new Date(iso);
    return d.toLocaleDateString(currentLocale(), { day: '2-digit', month: '2-digit' })
      + ' ' + d.toLocaleTimeString(currentLocale(), { hour: '2-digit', minute: '2-digit' });
  };

  if (loading) return <div style={{ color: 'var(--text-tertiary)', fontSize: '13px', padding: '12px 0' }}>{t('admin.loadingSessions')}</div>;
  if (error) return <DataError onRetry={load} error={error} />;

  const users = overview?.users || [];
  const sessions = overview?.sessions || [];
  const sessionsByUser = sessions.reduce((acc, session) => {
    const rows = acc.get(session.user_id) || [];
    rows.push(session);
    acc.set(session.user_id, rows);
    return acc;
  }, new Map());

  const summaryItems = [
    { label: t('admin.activeSessions'), value: overview?.active_total ?? 0 },
    { label: t('admin.impersonationSessions'), value: overview?.impersonation_active_total ?? 0 },
    { label: t('admin.revokedSessions'), value: overview?.revoked_total ?? 0 },
    { label: t('admin.noPasswordUsers'), value: overview?.no_password_total ?? 0 },
    { label: t('admin.sessionLimit'), value: overview?.keep_active_per_user ?? SESSION_KEEP_ACTIVE },
  ];

  return (
    <div>
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '10px', marginBottom: '14px' }}>
        <div>
          <div style={{ fontSize: '17px', fontWeight: 700 }}>{t('admin.sessionOverview')}</div>
          <div style={{ fontSize: '12px', color: 'var(--text-tertiary)', marginTop: '2px' }}>
            {t('admin.sessionOverviewHint')}
          </div>
        </div>
        <div style={{ display: 'flex', gap: '8px', flexShrink: 0 }}>
          <button
            type="button"
            onClick={load}
            title={t('common.refresh')}
            style={{ width: '38px', height: '38px', borderRadius: '10px', border: '1px solid var(--border)', background: 'var(--bg-card)', color: 'var(--text-secondary)', display: 'grid', placeItems: 'center', cursor: 'pointer' }}
          >
            <RefreshCw size={16} />
          </button>
          <button
            type="button"
            onClick={handlePrune}
            disabled={pruning}
            style={{ height: '38px', borderRadius: '10px', border: 'none', background: 'var(--accent)', color: '#fff', display: 'flex', alignItems: 'center', gap: '7px', padding: '0 13px', fontSize: '13px', fontWeight: 700, cursor: pruning ? 'default' : 'pointer', opacity: pruning ? 0.7 : 1 }}
          >
            <ShieldCheck size={16} />
            {pruning ? t('admin.pruningSessions') : t('admin.pruneSessions')}
          </button>
        </div>
      </div>

      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(130px, 1fr))', gap: '8px', marginBottom: '14px' }}>
        {summaryItems.map(item => (
          <div key={item.label} style={{ background: 'var(--bg-card)', border: '1px solid var(--border)', borderRadius: '12px', padding: '12px 14px' }}>
            <div style={{ fontSize: '11px', color: 'var(--text-tertiary)', fontWeight: 700, textTransform: 'uppercase', letterSpacing: '0.3px' }}>{item.label}</div>
            <div style={{ fontSize: '22px', fontWeight: 800, marginTop: '4px', fontVariantNumeric: 'tabular-nums' }}>{item.value}</div>
          </div>
        ))}
      </div>

      {users.length === 0 ? (
        <div style={{ color: 'var(--text-tertiary)', fontSize: '13px', padding: '12px 0' }}>{t('admin.noActiveSessions')}</div>
      ) : (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
          {users.map(u => {
            const active = Number(u.active_sessions || 0);
            const overLimit = active > Number(overview?.keep_active_per_user || SESSION_KEEP_ACTIVE);
            const userSessions = sessionsByUser.get(u.id) || [];
            const impersonationCount = userSessions.filter(s => s.is_impersonation).length;
            const badgeBg = overLimit ? 'rgba(255,59,48,0.12)' : userSessions.length > 0 ? 'rgba(52,199,89,0.12)' : 'var(--bg-secondary)';
            const badgeColor = overLimit ? '#FF3B30' : userSessions.length > 0 ? '#25A244' : 'var(--text-tertiary)';
            return (
              <div key={u.id} style={{ background: 'var(--bg-card)', border: `1px solid ${overLimit ? 'rgba(255,59,48,0.35)' : 'var(--border)'}`, borderRadius: '14px', padding: '13px 15px' }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: '10px', justifyContent: 'space-between' }}>
                  <div style={{ minWidth: 0 }}>
                    <div style={{ fontSize: '15px', fontWeight: 700 }}>{u.name}</div>
                    <div style={{ fontSize: '12px', color: 'var(--text-tertiary)', marginTop: '2px' }}>
                      @{u.username} · {roleLabel(t, u.role)}
                      {!u.has_password && ` · ${t('admin.noPassword')}`}
                    </div>
                  </div>
                  <div style={{ fontSize: '12px', fontWeight: 800, padding: '4px 9px', borderRadius: '999px', background: badgeBg, color: badgeColor, flexShrink: 0 }}>
                    {active > 0 ? t('admin.sessionsCount', { count: active }) : t('admin.noSessionsShort')}
                    {impersonationCount > 0 && ` · ${t('admin.adminSessionsShort', { count: impersonationCount })}`}
                  </div>
                </div>

                {userSessions.length === 0 ? (
                  <div style={{ color: 'var(--text-tertiary)', fontSize: '12px', marginTop: '10px' }}>{t('admin.noUserActiveSessions')}</div>
                ) : (
                  <div style={{ display: 'flex', flexDirection: 'column', gap: '7px', marginTop: '11px' }}>
                    {userSessions.map(session => {
                      const isRevoking = revokingId === session.id;
                      const typeLabel = session.is_current_session
                        ? t('admin.currentSession')
                        : session.is_impersonation ? t('admin.impersonationSession') : t('admin.regularSession');
                      const typeColor = session.is_current_session
                        ? '#007AFF'
                        : session.is_impersonation ? '#5856D6' : '#25A244';
                      return (
                        <div key={session.id} style={{ background: 'var(--bg-secondary)', border: '1px solid var(--border)', borderRadius: '10px', padding: '10px 11px' }}>
                          <div style={{ display: 'flex', alignItems: 'center', gap: '8px', justifyContent: 'space-between' }}>
                            <div style={{ display: 'flex', alignItems: 'center', gap: '7px', flexWrap: 'wrap', minWidth: 0 }}>
                              <span style={{ fontSize: '11px', fontWeight: 800, padding: '3px 7px', borderRadius: '999px', background: `${typeColor}18`, color: typeColor }}>
                                {typeLabel}
                              </span>
                              {session.is_impersonation && (
                                <span style={{ fontSize: '11px', color: 'var(--text-tertiary)', fontWeight: 600 }}>
                                  {t('admin.impersonatedBy')}: {session.impersonated_by_name || session.impersonated_by_username || '—'}
                                </span>
                              )}
                              {session.is_current_session && (
                                <span style={{ fontSize: '11px', color: 'var(--text-tertiary)', fontWeight: 600 }}>
                                  {t('admin.currentSessionCannotRevoke')}
                                </span>
                              )}
                            </div>
                            <button
                              type="button"
                              onClick={() => handleRevoke(session)}
                              disabled={session.is_current_session || isRevoking}
                              title={session.is_current_session ? t('admin.currentSessionCannotRevoke') : t('admin.revokeSession')}
                              style={{ width: '32px', height: '32px', borderRadius: '9px', border: 'none', background: session.is_current_session ? 'rgba(0,0,0,0.05)' : 'rgba(255,59,48,0.1)', color: session.is_current_session ? 'var(--text-tertiary)' : '#FF3B30', display: 'grid', placeItems: 'center', cursor: session.is_current_session || isRevoking ? 'default' : 'pointer', opacity: isRevoking ? 0.7 : 1, flexShrink: 0 }}
                            >
                              {isRevoking ? '…' : <Trash2 size={15} />}
                            </button>
                          </div>
                          <div style={{ display: 'flex', flexWrap: 'wrap', gap: '5px 12px', marginTop: '8px', fontSize: '12px', color: 'var(--text-secondary)' }}>
                            <span><span style={{ color: 'var(--text-tertiary)', fontWeight: 600 }}>{t('admin.device')}:</span> {session.device_label || t('admin.unknownDevice')}</span>
                            <span><span style={{ color: 'var(--text-tertiary)', fontWeight: 600 }}>{t('admin.createdAt')}:</span> {fmt(session.created_at)}</span>
                            <span><span style={{ color: 'var(--text-tertiary)', fontWeight: 600 }}>{t('admin.lastSeen')}:</span> {fmt(session.last_seen_at || session.created_at)}</span>
                            <span><span style={{ color: 'var(--text-tertiary)', fontWeight: 600 }}>{t('admin.expiresAt')}:</span> {fmt(session.expires_at)}</span>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}

function SettingsSection() {
  const { t } = useTranslation();
  const { sessionToken } = useAuth();
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [trolleyCount, setTrolleyCount] = useState(25);
  const [draftCount, setDraftCount] = useState('25');
  const [activeTrolleyCount, setActiveTrolleyCount] = useState(0);
  const [kioskDevices, setKioskDevices] = useState([]);
  const [editingDeviceId, setEditingDeviceId] = useState(null);
  const [deviceNameDraft, setDeviceNameDraft] = useState('');
  const [busyDeviceId, setBusyDeviceId] = useState(null);
  const [error, setError] = useState('');

  const loadSettings = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const [data, kioskData] = await Promise.all([
        getLaundryWorkflow(sessionToken),
        getAdminKioskDevices(sessionToken),
      ]);
      const count = Math.max(1, Math.min(99, Number(data?.trolley_count) || 25));
      const active = (data?.trolleys || []).filter(cycle => !cycle.returned_at && cycle.status !== 'returned').length;
      setTrolleyCount(count);
      setDraftCount(String(count));
      setActiveTrolleyCount(active);
      setKioskDevices(Array.isArray(kioskData?.devices) ? kioskData.devices : []);
    } catch (err) {
      setError(err.message || t('admin.errLoadSettings'));
    } finally {
      setLoading(false);
    }
  }, [sessionToken, t]);

  useEffect(() => {
    if (sessionToken) loadSettings();
  }, [loadSettings, sessionToken]);

  const handleSaveTrolleyCount = async () => {
    const nextCount = Math.round(Number(draftCount));
    if (!Number.isFinite(nextCount) || nextCount < 1 || nextCount > 99) {
      toastError(t('admin.trolleyCountRange'));
      return;
    }
    if (nextCount < activeTrolleyCount) {
      toastError(t('admin.trolleyCountBelowActive', { count: activeTrolleyCount }));
      return;
    }

    setSaving(true);
    try {
      await saveLaundryTrolleyCount(sessionToken, nextCount);
      setTrolleyCount(nextCount);
      setDraftCount(String(nextCount));
      toastSuccess(t('admin.trolleyCountSaved', { count: nextCount }));
      await loadSettings();
    } catch (err) {
      toastError(err.message || t('admin.errSaveSettings'));
    } finally {
      setSaving(false);
    }
  };

  const formatDeviceDate = value => value
    ? new Intl.DateTimeFormat(currentLocale(), { dateStyle: 'medium', timeStyle: 'short' }).format(new Date(value))
    : t('admin.kioskNeverSeen');

  const startDeviceRename = device => {
    setEditingDeviceId(device.id);
    setDeviceNameDraft(device.name);
  };

  const handleRenameDevice = async device => {
    const nextName = deviceNameDraft.trim();
    if (!nextName) {
      toastError(t('admin.kioskNameRequired'));
      return;
    }
    setBusyDeviceId(device.id);
    try {
      await renameAdminKioskDevice(sessionToken, device.id, nextName);
      setEditingDeviceId(null);
      toastSuccess(t('admin.kioskRenamed'));
      await loadSettings();
    } catch (err) {
      toastError(err.message || t('admin.kioskRenameError'));
    } finally {
      setBusyDeviceId(null);
    }
  };

  const handleRevokeDevice = async device => {
    if (!window.confirm(t('admin.kioskRevokeConfirm', { name: device.name }))) return;
    setBusyDeviceId(device.id);
    try {
      await revokeAdminKioskDevice(sessionToken, device.id);
      toastSuccess(t('admin.kioskRevoked', { name: device.name }));
      await loadSettings();
    } catch (err) {
      toastError(err.message || t('admin.kioskRevokeError'));
    } finally {
      setBusyDeviceId(null);
    }
  };

  if (loading) return <div className="loader">{t('admin.loadingSettings')}</div>;
  if (error) return <DataError onRetry={loadSettings} error={error} />;

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
      <div style={{
        background: 'var(--bg-card)',
        border: '1px solid var(--border)',
        borderRadius: '14px',
        padding: '16px',
        boxShadow: 'var(--shadow-sm)',
      }}>
        <div style={{ display: 'flex', alignItems: 'flex-start', gap: '12px', marginBottom: '14px' }}>
          <div style={{
            width: '38px',
            height: '38px',
            borderRadius: '11px',
            background: 'rgba(88,86,214,.11)',
            color: 'var(--accent-indigo)',
            display: 'grid',
            placeItems: 'center',
            flexShrink: 0,
          }}>
            <Archive size={18} />
          </div>
          <div>
            <div style={{ fontSize: '17px', fontWeight: 800, color: 'var(--text-primary)' }}>{t('admin.laundrySettings')}</div>
            <div style={{ marginTop: '3px', fontSize: '12px', fontWeight: 650, color: 'var(--text-tertiary)' }}>
              {t('admin.trolleyCountHint', { active: activeTrolleyCount })}
            </div>
          </div>
        </div>

        <div className="laundry-trolley-count-control" style={{ width: '100%', justifyContent: 'space-between' }}>
          <label>
            <span>{t('admin.trolleyCount')}</span>
            <input
              type="number"
              min={Math.max(activeTrolleyCount, 1)}
              max="99"
              value={draftCount}
              onChange={e => setDraftCount(e.target.value)}
            />
          </label>
          <button
            type="button"
            onClick={handleSaveTrolleyCount}
            disabled={saving || Number(draftCount) === trolleyCount}
          >
            {saving ? t('common.saving') : t('common.save')}
          </button>
        </div>
      </div>

      <section className="kiosk-admin-panel" aria-labelledby="kiosk-admin-title">
        <div className="kiosk-admin-heading">
          <div className="kiosk-admin-heading-icon"><Monitor size={19} aria-hidden="true" /></div>
          <div>
            <h2 id="kiosk-admin-title">{t('admin.kioskDevicesTitle')}</h2>
            <p>{t('admin.kioskDevicesHint')}</p>
          </div>
          <button type="button" className="kiosk-admin-refresh" onClick={loadSettings} aria-label={t('common.refresh')}>
            <RefreshCw size={17} aria-hidden="true" />
          </button>
        </div>

        <div className="kiosk-admin-activation-note">
          <ShieldCheck size={18} aria-hidden="true" />
          <span>{t('admin.kioskActivationNote')}</span>
          <Link to="/kiosk">{t('admin.kioskOpenActivation')}</Link>
        </div>

        {kioskDevices.length === 0 ? (
          <div className="kiosk-admin-empty">
            <Monitor size={24} aria-hidden="true" />
            <strong>{t('admin.kioskNoDevices')}</strong>
            <span>{t('admin.kioskNoDevicesHint')}</span>
          </div>
        ) : (
          <div className="kiosk-admin-list">
            {kioskDevices.map(device => {
              const editing = editingDeviceId === device.id;
              const busy = busyDeviceId === device.id;
              return (
                <article key={device.id} className={`kiosk-admin-device ${device.is_active ? '' : 'is-revoked'}`}>
                  <div className="kiosk-admin-device-main">
                    <span className={`kiosk-admin-device-state ${device.is_active ? 'is-active' : 'is-inactive'}`} aria-hidden="true" />
                    <div className="kiosk-admin-device-copy">
                      {editing ? (
                        <div className="kiosk-admin-rename">
                          <label>
                            <span className="sr-only">{t('admin.kioskDeviceName')}</span>
                            <input
                              autoFocus
                              maxLength="120"
                              value={deviceNameDraft}
                              onChange={event => setDeviceNameDraft(event.target.value)}
                              onKeyDown={event => {
                                if (event.key === 'Enter') handleRenameDevice(device);
                                if (event.key === 'Escape') setEditingDeviceId(null);
                              }}
                            />
                          </label>
                          <button type="button" onClick={() => handleRenameDevice(device)} disabled={busy}>{t('common.save')}</button>
                          <button type="button" className="is-ghost" onClick={() => setEditingDeviceId(null)} aria-label={t('common.cancel')}><X size={16} /></button>
                        </div>
                      ) : (
                        <div className="kiosk-admin-device-title-row">
                          <h3>{device.name}</h3>
                          <span className={`kiosk-admin-badge ${device.is_active ? 'is-active' : 'is-inactive'}`}>
                            {device.is_active ? t('admin.kioskActive') : t('admin.kioskRevokedStatus')}
                          </span>
                        </div>
                      )}
                      <div className="kiosk-admin-device-meta">
                        <span><Clock3 size={14} /> {t('admin.kioskLastSeen')}: <strong>{formatDeviceDate(device.last_seen_at)}</strong></span>
                        <span><UserRound size={14} /> {t('admin.kioskCurrentDriver')}: <strong>{device.active_driver_name || t('admin.kioskNoDriver')}</strong></span>
                        <span><ShieldCheck size={14} /> {t('admin.kioskActivatedBy')}: <strong>{device.created_by_name || t('admin.unknownDevice')}</strong></span>
                      </div>
                    </div>
                  </div>
                  <div className="kiosk-admin-device-actions">
                    <button type="button" onClick={() => startDeviceRename(device)} disabled={busy || editing}>
                      <Pencil size={16} /> {t('admin.kioskRename')}
                    </button>
                    {device.is_active && (
                      <button type="button" className="is-danger" onClick={() => handleRevokeDevice(device)} disabled={busy}>
                        <ShieldOff size={16} /> {busy ? t('common.loading') : t('admin.kioskRevoke')}
                      </button>
                    )}
                  </div>
                </article>
              );
            })}
          </div>
        )}
      </section>
    </div>
  );
}

function PermissionsSection({ users }) {
  const { t } = useTranslation();
  const { sessionToken } = useAuth();
  const [permissionUsers, setPermissionUsers] = useState([]);
  const [selectedUserId, setSelectedUserId] = useState('');
  const [draft, setDraft] = useState({});
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);

  const selectUser = useCallback((userId, items = permissionUsers) => {
    const item = items.find(entry => entry.user_id === userId);
    setSelectedUserId(userId);
    setDraft({ ...(item?.module_access || {}) });
  }, [permissionUsers]);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const data = await getAdminUserModulePermissions(sessionToken);
      const items = data?.users || [];
      setPermissionUsers(items);
      const nextId = (items.find(item => item.role !== 'admin') || items[0])?.user_id || '';
      if (nextId) {
        const item = items.find(entry => entry.user_id === nextId);
        setSelectedUserId(nextId);
        setDraft({ ...(item?.module_access || {}) });
      }
    } catch (loadError) {
      toastError(loadError.message);
    } finally {
      setLoading(false);
    }
  }, [sessionToken]);

  useEffect(() => { load(); }, [load]);

  const selectedPermissions = permissionUsers.find(item => item.user_id === selectedUserId);
  const selectedUser = users.find(user => user.id === selectedUserId);
  const locked = selectedPermissions?.role === 'admin';

  const save = async () => {
    if (!selectedUserId || locked) return;
    setSaving(true);
    try {
      const result = await saveAdminUserModulePermissions(sessionToken, selectedUserId, draft);
      setPermissionUsers(current => current.map(item => (
        item.user_id === selectedUserId ? { ...item, module_access: result.module_access } : item
      )));
      setDraft({ ...(result.module_access || {}) });
      toastSuccess(t('permissions.saved'));
    } catch (saveError) {
      toastError(saveError.message);
    } finally {
      setSaving(false);
    }
  };

  if (loading) return <div className="loader">{t('common.loading')}</div>;

  return (
    <section className="permissions-panel">
      <header className="permissions-header">
        <div className="weekly-plan-kicker"><ShieldCheck size={14} /> {t('permissions.kicker')}</div>
        <h2>{t('permissions.title')}</h2>
        <p>{t('permissions.description')}</p>
      </header>

      <div className="permissions-layout">
        <aside className="permissions-users" aria-label={t('permissions.chooseUser')}>
          {users.filter(user => !user.is_archived).map(user => {
            const item = permissionUsers.find(entry => entry.user_id === user.id);
            const visibleCount = Object.values(item?.module_access || {}).filter(level => Number(level) > 0).length;
            return (
              <button type="button" className={user.id === selectedUserId ? 'is-active' : ''} key={user.id} onClick={() => selectUser(user.id)}>
                <span>{user.name}</span>
                <small>@{user.username} · {t('permissions.visibleCount', { count: visibleCount })}</small>
              </button>
            );
          })}
        </aside>

        <div className="permissions-editor">
          {selectedUser && <div className="permissions-editor-head">
            <div><strong>{selectedUser.name}</strong><span>@{selectedUser.username} · {roleLabel(t, selectedUser.role)}</span></div>
            {locked && <span className="permissions-lock"><ShieldCheck size={14} /> {t('permissions.adminProtected')}</span>}
          </div>}

          <div className="permissions-matrix">
            {APP_MODULES.map(module => {
              const maxAccess = Number(selectedPermissions?.max_access?.[module.key] || 0);
              const currentAccess = Number(draft[module.key] || 0);
              return (
                <div className="permissions-row" key={module.key}>
                  <div className="permissions-module">
                    <span aria-hidden="true">{module.icon}</span>
                    <div><strong>{t(`permissions.modules.${module.key}`)}</strong><small>{t(`permissions.moduleDescriptions.${module.key}`)}</small></div>
                  </div>
                  <div className="permissions-levels">
                    {ACCESS_LEVELS.map(level => (
                      <button
                        type="button"
                        className={currentAccess === level ? 'is-active' : ''}
                        key={level}
                        disabled={locked || level > maxAccess || (module.key === 'route' && level === 1)}
                        onClick={() => setDraft(current => ({ ...current, [module.key]: level }))}
                        title={module.key === 'route' && level === 1
                          ? t('permissions.routeRequiresEdit')
                          : (level > maxAccess ? t('permissions.roleLimit') : undefined)}
                      >
                        {t(`permissions.levels.${level}`)}
                      </button>
                    ))}
                  </div>
                </div>
              );
            })}
          </div>

          <div className="permissions-actions">
            <button type="button" className="ap-btn ap-btn-secondary" disabled={locked || saving} onClick={() => setDraft({ ...(selectedPermissions?.max_access || {}) })}>{t('permissions.restoreDefaults')}</button>
            <button type="button" className="ap-btn ap-btn-primary" disabled={locked || saving} onClick={save}>{saving ? t('common.saving') : t('common.save')}</button>
          </div>
        </div>
      </div>
    </section>
  );
}

export default function AdminDashboard() {
  const { t, i18n } = useTranslation();
  const { impersonate, isAdmin, sessionToken, user: currentUser } = useAuth();
  const [users, setUsers] = useState([]);
  const [employees, setEmployees] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [addUserOpen, setAddUserOpen] = useState(false);
  const [editUser, setEditUser] = useState(null);
  const [driverCars, setDriverCars] = useState({}); // { userId: carKey }
  const [tab, setTab] = useState('overview'); // 'overview' | 'users' | 'logs' | 'sessions' | 'settings' | 'barcodes'
  const [userFilter, setUserFilter] = useState('active'); // 'active' | 'archived'

  const activeUsers = useMemo(() => users.filter(u => !u.is_archived), [users]);
  const archivedUsers = useMemo(() => users.filter(u => u.is_archived), [users]);
  const displayedUsers = userFilter === 'active' ? activeUsers : archivedUsers;

  const fetchUsers = useCallback(async () => {
    if (!isAdmin) {
      setLoading(false);
      return;
    }
    setLoading(true);
    try {
      const data = await withRetry(() => getAdminUsersData(sessionToken), { label: t('admin.users') });
      setUsers(data?.users || []);
      setEmployees(data?.employees || []);
      setDriverCars(data?.driver_cars || {});
      setError(null);
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  }, [isAdmin, sessionToken, t]);

  useEffect(() => { fetchUsers(); }, [fetchUsers]);

  if (!isAdmin) return <div style={{ padding: '40px', textAlign: 'center' }}>{t('admin.noAccess')}</div>;

  const handleAddUser = async (username, name, role) => {
    const { data, error } = await supabase.rpc('admin_create_user_with_first_password_setup', {
      p_session_token: sessionToken,
      p_username: username,
      p_name: name,
      p_role: role,
    });
    if (error) return { error: error.message };
    if (data?.error) return { error: data.error };
    setAddUserOpen(false);
    fetchUsers();
    return { ok: true };
  };

  const handleSaveUser = async (userId, name, role, car, employeeId) => {
    try {
      await updateAdminUserProfile(sessionToken, userId, name, role, editUser?.routes ?? '', employeeId, car);
    } catch (saveError) {
      toastError(t('admin.errSaveRole') + ' ' + saveError.message);
      return;
    }
    const nextCars = { ...driverCars };
    if (car) nextCars[userId] = car; else delete nextCars[userId];
    setDriverCars(nextCars);
    setEditUser(null);
    toastSuccess(t('admin.saved'));
    fetchUsers();
  };

  const handleIssuePasswordCode = async (userId) => {
    const { data, error } = await supabase.rpc('admin_issue_password_setup_code', { p_session_token: sessionToken, p_user_id: userId });
    if (error || !data?.code) {
      toastError(t('admin.passwordSetupLinkFailed'));
      return null;
    }
    return data.code;
  };

  const handleOpenFirstPassword = async userId => {
    const { data, error } = await supabase.rpc('admin_open_first_password_setup', {
      p_session_token: sessionToken,
      p_user_id: userId,
    });
    if (error || !data?.ok) {
      toastError(t('admin.firstPasswordSetupFailed'));
      return;
    }
    toastSuccess(t('admin.firstPasswordSetupOpened'));
  };

  const handleDeleteUser = async (userId) => {
    const { data, error } = await supabase.rpc('admin_delete_user', { p_session_token: sessionToken, p_user_id: userId });
    if (error || data?.error) { toastError(t('admin.errDeleting') + ' ' + (error?.message || data?.error)); return; }
    setEditUser(null);
    toastSuccess(t('admin.userDeleted'));
    fetchUsers();
  };

  const handleArchiveUser = async (userId, shouldArchive) => {
    if (userId === currentUser?.id && shouldArchive) {
      toastError(t('admin.cannotArchiveSelf'));
      return;
    }
    try {
      await archiveAdminUser(sessionToken, userId, shouldArchive);
      toastSuccess(shouldArchive ? t('admin.userArchived') : t('admin.userUnarchived'));
      setEditUser(null);
      fetchUsers();
    } catch (err) {
      toastError((shouldArchive ? t('admin.errArchive') : t('admin.errUnarchive')) + ' ' + err.message);
    }
  };

  const handleImpersonate = async (userId) => {
    const result = await impersonate(userId);
    if (result?.error) { toastError(t('common.error') + ': ' + result.error); return; }
    setEditUser(null);
    // Przekieruj na stronę główną
    window.location.href = '/';
  };

  if (loading) return <div className="loader">{t('admin.loadingUsers')}</div>;
  if (error) return <DataError onRetry={fetchUsers} error={error} />;

  return (
    <div className="admin-shell-container">
      <div className="segmented-control admin-segmented-control" style={{ marginBottom: 0 }}>
        <button type="button" className={`seg-btn ${tab === 'overview' ? 'active' : ''}`} onClick={() => setTab('overview')}>{t('admin.overview')}</button>
        <button type="button" className={`seg-btn ${tab === 'users' ? 'active' : ''}`} onClick={() => setTab('users')}>{t('admin.users')}</button>
        <button type="button" className={`seg-btn ${tab === 'permissions' ? 'active' : ''}`} onClick={() => setTab('permissions')}>{t('permissions.tab')}</button>
        <button type="button" className={`seg-btn ${tab === 'logs' ? 'active' : ''}`} onClick={() => setTab('logs')}>{t('admin.logs')}</button>
        <button type="button" className={`seg-btn ${tab === 'sessions' ? 'active' : ''}`} onClick={() => setTab('sessions')}>{t('admin.sessions')}</button>
        <button type="button" className={`seg-btn ${tab === 'barcodes' ? 'active' : ''}`} onClick={() => setTab('barcodes')}>{t('admin.barcodes')}</button>
        <button type="button" className={`seg-btn ${tab === 'settings' ? 'active' : ''}`} onClick={() => setTab('settings')}>{t('admin.settings')}</button>
      </div>

      {tab === 'overview' && <AdminOverview users={users} driverCars={driverCars} onOpenTab={setTab} />}
      {tab === 'permissions' && <PermissionsSection users={users} />}
      {tab === 'logs' && <LogsSection />}
      {tab === 'sessions' && <SessionsSection />}
      {tab === 'barcodes' && <BarcodeGenerator />}
      {tab === 'settings' && <SettingsSection />}

      {tab === 'users' && <>
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '16px', flexWrap: 'wrap', gap: '12px' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: '12px', flexWrap: 'wrap' }}>
          <div style={{ fontSize: '18px', fontWeight: 700, color: 'var(--text-primary)', letterSpacing: '-0.02em' }}>{t('admin.users')}</div>
          <div className="segmented-control" style={{ margin: 0, borderRadius: '10px' }}>
            <button
              type="button"
              className={`seg-btn ${userFilter === 'active' ? 'active' : ''}`}
              onClick={() => setUserFilter('active')}
            >
              {t('admin.tabActiveUsers', { count: activeUsers.length })}
            </button>
            <button
              type="button"
              className={`seg-btn ${userFilter === 'archived' ? 'active' : ''}`}
              onClick={() => setUserFilter('archived')}
            >
              {t('admin.tabArchivedUsers', { count: archivedUsers.length })}
            </button>
          </div>
        </div>
        <button
          onClick={() => setAddUserOpen(true)}
          style={{
            background: 'var(--accent, #007AFF)', color: '#fff',
            border: 'none', borderRadius: '999px',
            padding: '8px 18px', fontSize: '13px', fontWeight: 600,
            cursor: 'pointer',
            boxShadow: '0 2px 8px rgba(0, 122, 255, 0.28)',
            transition: 'all 0.15s ease',
          }}
        >
          {t('admin.newUserBtn')}
        </button>
      </div>

      <Link to="/rodo" style={{ display: 'inline-flex', alignItems: 'center', gap: '6px', fontSize: '12px', color: 'var(--accent)', textDecoration: 'none', fontWeight: 600, marginBottom: '14px' }}>
        <ShieldCheck size={14} /> {t('admin.rodoFullLink')}
      </Link>

      <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
        {displayedUsers.map(u => (
          <button
            type="button"
            key={u.id}
            onClick={() => setEditUser(u)}
            className="admin-user-card"
            style={{
              background: 'var(--bg-card-solid, #FFFFFF)',
              border: '1px solid rgba(0, 0, 0, 0.06)',
              borderRadius: '16px',
              padding: '14px 18px',
              boxShadow: '0 1px 3px rgba(0, 0, 0, 0.02), 0 8px 24px rgba(0, 0, 0, 0.04)',
              display: 'flex', alignItems: 'center', justifyContent: 'space-between',
              cursor: 'pointer',
              textAlign: 'left',
              font: 'inherit',
              color: 'var(--text-primary)',
              opacity: u.is_archived ? 0.75 : 1,
            }}
          >
            <span>
              <span style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                <span style={{ fontWeight: 600, fontSize: '15px' }}>{u.name}</span>
                {u.is_archived && (
                  <span style={{
                    fontSize: '10px', fontWeight: 700, textTransform: 'uppercase',
                    padding: '2px 7px', borderRadius: '6px',
                    background: 'rgba(142, 142, 147, 0.18)', color: '#8E8E93',
                    letterSpacing: '0.03em',
                  }}>
                    {t('admin.archived')}
                  </span>
                )}
              </span>
              <span style={{ display: 'block', fontSize: '12px', color: 'var(--text-tertiary)', marginTop: '2px' }}>
                @{u.username} · {roleLabel(t, u.role)}
              </span>
              {u.is_archived && u.archived_at && (
                <span style={{ display: 'block', fontSize: '11px', color: 'var(--text-tertiary)', marginTop: '3px' }}>
                  {t('admin.archivedAt', { date: new Date(u.archived_at).toLocaleDateString(i18n.resolvedLanguage) })}
                  {u.archived_by ? ` · ${u.archived_by}` : ''}
                </span>
              )}
              {!u.is_archived && canAssignDriverSettings(u.role) && (
                <span style={{ display: 'block', fontSize: '11px', color: u.employee_id ? '#186A31' : '#9A4D00', marginTop: '4px', fontWeight: 600 }}>
                  {u.employee_id ? t('admin.linkedWithEmployee', { name: u.employee_name }) : t('admin.employeeLinkMissing')}
                </span>
              )}
              {!u.is_archived && (
                <span style={{ display: 'block', fontSize: '11px', color: u.privacy_notice_ack_version ? '#186A31' : '#9A4D00', marginTop: '4px', fontWeight: 600 }}>
                  {t('admin.rodo')}: {u.privacy_notice_ack_version ? t('admin.rodoConfirmed', { version: u.privacy_notice_ack_version }) : t('admin.rodoMissing')}
                </span>
              )}
            </span>
            <span style={{
              fontSize: '11px', fontWeight: 600, padding: '3px 8px', borderRadius: '6px',
              background: u.is_archived
                ? 'rgba(142,142,147,0.15)'
                : u.has_password ? 'rgba(52,199,89,0.12)' : 'rgba(255,149,0,0.12)',
              color: u.is_archived
                ? '#8E8E93'
                : u.has_password ? '#186A31' : '#9A4D00',
              flexShrink: 0,
            }}>
              {u.is_archived ? t('admin.archived') : u.has_password ? t('admin.active') : t('admin.noPassword')}
            </span>
          </button>
        ))}
        {displayedUsers.length === 0 && (
          <div style={{
            padding: '32px 16px', textAlign: 'center', color: 'var(--text-tertiary)',
            fontSize: '14px', background: 'var(--bg-card)', borderRadius: '14px',
            border: '1px solid var(--border)',
          }}>
            {userFilter === 'archived' ? t('admin.noArchivedUsers') : t('admin.noActiveUsers')}
          </div>
        )}
      </div>

      {addUserOpen && (
        <AddUserModal onClose={() => setAddUserOpen(false)} onSave={handleAddUser} />
      )}

      {editUser && (
        <EditUserModal
          user={editUser}
          employees={employees}
          defaultCar={driverCars[editUser.id] || ''}
          isCurrentUser={currentUser?.id === editUser.id}
          onClose={() => setEditUser(null)}
          onSave={handleSaveUser}
          onOpenFirstPassword={handleOpenFirstPassword}
          onIssuePasswordCode={handleIssuePasswordCode}
          onDelete={handleDeleteUser}
          onArchive={handleArchiveUser}
          onImpersonate={() => handleImpersonate(editUser.id)}
        />
      )}
      </>}
    </div>
  );
}
